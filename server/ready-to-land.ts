import type { Covered } from "./spec-review-needed";
import { MERGE_QUEUE_SENT_PREFIX } from "../shared/senders";
import { mkdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { checkedLine, reviewedLine } from "../shared/mark-line";
import type { MarkCounts } from "../shared/spec-ledger";
import { READY_STATES, type ReadyState } from "../shared/ready-asks";
import type { ReadinessState, WorktreeLanding, WorktreeLandingDocs, WorktreeReadiness } from "../shared/protocol";
import { writeJsonStore } from "./state-file";
import { stateRoot } from "./state-root";

/**
 * Ready to land (§chat.worktrees/ready-to-land): a branch its chat marked done (`worktree done`), at its head commit or
 * carried across catch-up merges of its target, whose own facts hold (`branchBlockers`: commits of its own, nothing
 * uncommitted, no temporary commit; drafts that would land, `landingOf`). The chat's own check runs, as Sova reads them,
 * hold it only where no merge queue whose checks run tests judges it after Land; there they are a caution line (al_1 q1).
 * Nothing about the chat's other work (a turn running, open questions, workers) and no model verdict counts. Where the merge queue
 * doesn't serve the repo the same mark reads Done. The store, `<state root>/ready-to-land.json`, keeps per session and
 * tree the mark (an older file's held commits read as marks), the once-per-commit notes and the requests Sova made of
 * the chat before any Land. Atomic tmp+rename; a damaged file reads as empty.
 */

/** The tree's facts the rule reads (merge-readiness TreeFacts, as far as it needs). */
export interface LandingTree {
  readable: boolean;
  merged?: boolean;
  dirty?: boolean;
  dirtyCount?: number;
  /** The uncommitted entries git lists (a folder ends in "/"), when known. */
  dirtyFiles?: string[];
  /** The branch it merges into. */
  base?: string;
  ahead?: number;
  conflicts?: number;
  tempCommit?: string;
  /** The full head sha. */
  head?: string;
}

/** The facts of the branch's own the rule reads besides git: its newest check runs as readiness placed them. */
export interface LandingSession {
  lastCheck?: LastCheck;
  /** The chat's check reading is a caution only, never a hold: the merge queue serves the repo and its checks run
   *  tests, so they judge after Land (§chat.worktrees/ready-to-land, al_1 q1). Absent: a failing reading holds it. */
  checkCaution?: boolean;
}

/** The chat's own check reading holds the branch: it failed, and no merge queue whose checks run tests judges it. */
export const checkHolds = (s: LandingSession): boolean => !!s.lastCheck && !s.lastCheck.ok && !s.checkCaution;

/** The chat's newest check run (test, typecheck, build): when, whether it passed, and for a failed one what kind of
    run it was and what it names as failing (checkFailureOf), when its output says. */
export interface LastCheck {
  at: number;
  ok: boolean;
  /** "test run" | "typecheck" | "build" | "check run". */
  what?: string;
  /** "1 failing file, server/a.test.ts"; absent when the output names nothing. */
  failed?: string;
  /** The branch head it ran at, when known (§chat.worktrees/newest-commit). */
  commit?: string;
  /** Its kind, by the command it ran ("test run", "typecheck", "build", "check run"): only a newer run of the same kind
   *  replaces it. Absent: read before it was kept (`what` stands for it). */
  kind?: string;
  /** Sova couldn't tell which tree it ran in: it stands for every tree of the chat (§chat.worktrees/newest-commit). */
  unplaced?: true;
}

const listed = (xs: readonly string[], n = 3) => `${xs.slice(0, n).join(", ")}${xs.length > n ? `, +${xs.length - n} more` : ""}`;

/**
 * What a failed check's output (its tail) says failed, in a few words: Sova's runner's "N failing files" and its
 * FAIL lines, a node:test or vitest count, or the type errors and their files. Pure; nothing found, `what` alone.
 */
export function checkFailureOf(output: string): { what: string; failed?: string } {
  const summary = [...output.matchAll(/\b(\d+) failing files?\b/g)].pop();
  const fails = [...new Set([...output.matchAll(/^\s*FAIL\s+(\S+\.[cm]?[jt]sx?)\b/gm)].map((m) => m[1]!.replace(/^\.\//, "")))];
  if (summary || fails.length) {
    const n = summary ? Number(summary[1]) : fails.length;
    if (n > 0) return { what: "test run", failed: `${plural(n, "failing file")}${fails.length ? `, ${listed(fails)}` : ""}` };
  }
  const tests = /(?:^|\n)\s*(?:#|ℹ)\s*fail\s+([1-9]\d*)|Tests?:\s+([1-9]\d*)\s+failed|\b([1-9]\d*)\s+(?:failed|failing)\b/.exec(output);
  if (tests) return { what: "test run", failed: plural(Number(tests[1] ?? tests[2] ?? tests[3]), "failing test") };
  const ts = [...output.matchAll(/^(\S+?)\(\d+,\d+\): error TS\d+/gm)];
  if (ts.length || /\berror TS\d+/.test(output)) {
    const files = [...new Set(ts.map((m) => m[1]!))];
    const n = ts.length || (output.match(/\berror TS\d+/g) ?? []).length;
    return { what: "typecheck", failed: `${plural(n, "type error")}${files.length ? `, ${listed(files)}` : ""}` };
  }
  return { what: "check run" };
}

export type CheckKind = "test run" | "typecheck" | "build" | "check run";
const KIND_RES: readonly [CheckKind, RegExp][] = [
  ["typecheck", /\b(?:pnpm|npm|yarn|bun)\s+(?:run\s+|exec\s+)?(?:typecheck|tsc)\b|\btsc\b/],
  ["test run", /\b(?:pnpm|npm|yarn|bun)\s+(?:run\s+)?(?:test|vitest)\b|\bvitest\b|\b(?:node|tsx)\b[^\n|;&]*\s--test\b|\bcargo\s+test\b|\bgo\s+test\b|\bpytest\b|\bmake\s+test\b/],
  ["build", /\b(?:pnpm|npm|yarn|bun)\s+(?:run\s+)?build\b|\bcargo\s+build\b|\bgo\s+build\b/],
];

/** A check command's kind, from what it runs (the same word whether it passes or fails): a typecheck, a build, a test
 *  run, or another check run; a command that runs several is the first of typecheck, test run, build. A newer run clears
 *  a failing one only when it is of the same kind (§chat.worktrees/newest-commit). Pure. */
export function checkKindOf(cmd: string): CheckKind {
  return checkKindsOf(cmd)[0]!;
}

/** Every check kind a command runs (`pnpm run typecheck && pnpm test`: typecheck and test run), in that order; one
 *  that runs none of them is a "check run". A combined command counts for each kind it runs. Pure. */
export function checkKindsOf(cmd: string): CheckKind[] {
  const kinds = KIND_RES.filter(([, re]) => re.test(cmd)).map(([k]) => k);
  return kinds.length ? kinds : ["check run"];
}

/** The kinds one check run files (§chat.worktrees/newest-commit): a passing one passes each kind its command runs; a
 *  failing one fails the kind its output names when the command runs it (the others are unknown: an earlier step may
 *  have stopped it, so none is filed), else each kind it runs. Pure. */
export function filedKindsOf(kinds: readonly string[], ok: boolean, failedWhat?: string): { kind: string; ok: boolean }[] {
  if (ok) return kinds.map((kind) => ({ kind, ok }));
  if (failedWhat && kinds.length > 1 && kinds.includes(failedWhat)) return [{ kind: failedWhat, ok }];
  return kinds.map((kind) => ({ kind, ok }));
}
/** Whose run failed and what it names: "this chat's last test run failed: 1 failing file, server/a.test.ts"; a run Sova
 *  couldn't place says so ("this chat's last test run, which Sova couldn't place in a worktree, failed: …"). */
export const lastCheckWords = (c: Pick<LastCheck, "what" | "failed" | "commit" | "unplaced" | "kind">): string =>
  `this chat's last ${runName(c)}${c.unplaced ? ", which Sova couldn't place in a worktree," : c.commit ? ` at ${c.commit.slice(0, 7)}` : ""} failed${c.failed ? `: ${c.failed}` : ""}`;
/** A run is named by the kind it is filed under; `what` for a run read before kinds were kept. */
const runName = (c: Pick<LastCheck, "what" | "kind">): string => c.kind ?? c.what ?? "check run";

/** The caution line of a failing check reading that holds nothing (al_1 q1): "Chat's last test run failed at 4f628f1:
 *  1 failing file, server/a.test.ts". Pure. */
export const cautionWords = (c: Pick<LastCheck, "what" | "failed" | "commit" | "unplaced" | "kind">): string =>
  `Chat's last ${runName(c)}${c.unplaced ? ", which Sova couldn't place in a worktree," : ""} failed${!c.unplaced && c.commit ? ` at ${c.commit.slice(0, 7)}` : ""}${c.failed ? `: ${c.failed}` : ""}`;

/** The branch's own facts hold (§chat.worktrees/ready-to-land): commits of its own to land, nothing uncommitted, no
 *  temporary commit, and its own checks not failing where they still hold it (checkHolds). Whatever its chat is doing.
 *  Pure. */
export const factsHold = (t: LandingTree, s: LandingSession): boolean => branchBlockers(t, s)?.length === 0;

/** The rows' readiness-state reading of the live conditions, kept for readers of a published tree: ready means its code
 *  facts hold with a head and nothing uncommitted. Pure. */
export const landingLive = (t: LandingTree, state: ReadinessState): boolean => !!t.head && !t.dirty && !t.dirtyCount && state === "ready";

/** One thing that keeps a finished branch from Ready to land, as Sova's note counts it, and what fixes it. */
export interface LandingBlocker {
  kind: "uncommitted" | "temp" | "check" | "trial";
  /** "1 uncommitted folder", "a temporary commit (…)". */
  text: string;
  /** What the session does about it. */
  fix: string;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/**
 * What of the branch's own keeps it from Ready to land (§chat.worktrees/ready-to-land), each counted, for the things
 * its chat can fix itself: uncommitted files, a temporary commit, its own failing check where it holds (checkHolds:
 * never where the queue's checks run tests). A conflict with its base is
 * none of them: it doesn't block the Land, and the merge thread judges it in line (al_3 q7), so the chat never resolves
 * it on its own. The chat's other work (a turn running, open questions, workers) is never one. undefined when there is
 * nothing to land (unreadable, merged, no head, no commit of its own counted). Pure.
 */
export function branchBlockers(t: LandingTree, s: LandingSession): LandingBlocker[] | undefined {
  if (!t.readable || t.merged || !t.head || !t.ahead) return undefined;
  const out: LandingBlocker[] = [];
  const dirty = t.dirtyCount ?? (t.dirty ? 1 : 0);
  if (dirty > 0) {
    const files = t.dirtyFiles?.length === dirty ? t.dirtyFiles : undefined;
    const folders = files?.filter((f) => f.endsWith("/")).length ?? 0;
    const what = files && folders === dirty ? plural(dirty, "uncommitted folder") : files && folders === 0 ? plural(dirty, "uncommitted file") : `${dirty} uncommitted ${dirty === 1 ? "file or folder" : "files and folders"}`;
    out.push({ kind: "uncommitted", text: what, fix: "commit or remove what is uncommitted" });
  }
  if (t.tempCommit) out.push({ kind: "temp", text: `a temporary commit ("${t.tempCommit.slice(0, 60)}")`, fix: "reword or squash the temporary commit" });
  if (s.lastCheck && checkHolds(s)) out.push({ kind: "check", text: lastCheckWords(s.lastCheck), fix: s.lastCheck.unplaced ? "fix what the check reports and run it again in the branch's worktree (cd into it first)" : "fix what the check reports and run it again" });
  return out;
}
/** The same list under its older name. */
export const landingBlockers = branchBlockers;

/** Why a branch with work of its own isn't Ready to land (or Done), in a few plain lowercase words: the one thing that
 *  keeps it, the first that holds of uncommitted files, a temporary commit, its own failing check, a mark that doesn't
 *  cover all the work there is, its drafts, a setup dry run, and no mark (§chat.worktrees/ready-to-land). Pure. */
export function notReadyWords(blockers: readonly LandingBlocker[], o: { marked: boolean; /** Why the mark there is doesn't stand. */ lost?: string; docs?: "unfit" | "pending"; setup?: boolean }): string | undefined {
  const first = blockers[0];
  if (first?.kind === "uncommitted") return first.text;
  if (first?.kind === "temp") return first.text;
  if (first?.kind === "check") return first.text.replace(/^this chat's last /, "its chat's last ");
  if (o.lost) return o.lost;
  if (o.docs === "unfit") return "its spec drafts don't fit";
  if (o.docs === "pending") return "Sova is still trying its spec drafts";
  if (o.setup) return "its setup change needs a dry run";
  if (!o.marked) return NOT_MARKED;
  return undefined;
}
/** The one reason a branch whose facts hold isn't Ready to land: its chat hasn't marked it. */
export const NOT_MARKED = "its chat hasn't marked it done";

/** The wake Sova sends a finished session whose branch can't be approved for landing yet (§chat.worktrees/ready-to-land),
    marked as the merge queue's (MERGE_QUEUE_SENT_PREFIX), never drawn as the user's message.
    It names what blocks the landing. Once nothing blocks it, the user's go-ahead lands it: Land, or "land it" typed in
    the chat, which the session records with `worktree land`. */
export function blockedNoteText(branch: string, commit: string, blockers: readonly LandingBlocker[], conflicts?: { base: string; files: number }): string {
  const list = blockers.map((b) => b.text).join(", ");
  const fixes = blockers.map((b) => b.fix).join("; ");
  // A conflict is no blocker and never the chat's to resolve before the Land: the merge thread judges it in line.
  const also = conflicts?.files ? ` It also conflicts with ${conflicts.base} in ${plural(conflicts.files, "file")}: don't resolve them yourself; once the user presses Land, the merge thread judges them.` : "";
  return `${MERGE_QUEUE_SENT_PREFIX} ${branch} is finished at ${commit.slice(0, 7)}, but it can't be queued to land yet: ${list}. On ${branch}, ${fixes}. Fix that; once nothing blocks it, the user presses Land (or types "land it" in this chat, which you record with the worktree tool's land action).${also} Nothing has been landed or approved yet.`;
}

/** A reply that tells the user to press Land or type "land it" (§chat.worktrees/ready-to-land, q5): a plain wording
 *  check, never a model's. Pure. */
const TELLS_LAND = /\bpress(?:es|ing)?\s+(?:the\s+)?[*_`"“']*land\b|\bclick(?:s|ing)?\s+(?:the\s+)?[*_`"“']*land\b|\b(?:type|say|send)s?\s+[*_`"“']*land it\b|["“'`]land it["”'`]/i;
export const tellsToLand = (reply: string): boolean => TELLS_LAND.test(reply);

/** Sova's message to a chat whose branch it marked done is held by something real (al_1 q3), once per head commit when
 *  the chat is idle, and in place of the mark reminder when its reply tells the user to land: what holds it and the fix,
 *  never "mark it" again (the mark stands). Marked as the merge queue's (MERGE_QUEUE_SENT_PREFIX). */
export function heldMarkText(branch: string, commit: string, blockers: readonly LandingBlocker[]): string {
  const list = blockers.map((b) => b.text).join(", ");
  const fixes = blockers.map((b) => b.fix).join("; ");
  const at = commit.slice(0, 7);
  return `${MERGE_QUEUE_SENT_PREFIX} You marked ${branch} done at ${at}, but it can't land yet: ${list}. On ${branch}, ${fixes}. Your mark stands at ${at}: don't mark it again for this commit. A fix that needs no commit (removing what is uncommitted) leaves it standing, and the branch reads Ready to land by itself; a fix that is a new commit of real work, or rewrites the commit, takes the mark back: mark it done again then. Until it reads Ready to land, don't tell the user it is ready; then the user lands it with Land (or by typing "land it" in this chat, which you record with the worktree tool's land action). Nothing has been landed or approved yet.`;
}

/** Sova's reminder to a chat that told the user to land a branch it hasn't marked done (q5), once per head commit,
 *  marked as the merge queue's (MERGE_QUEUE_SENT_PREFIX). */
export function markReminderText(branch: string, commit: string, path: string): string {
  return `${MERGE_QUEUE_SENT_PREFIX} Your reply tells the user they can land ${branch}, but you haven't marked it done at ${commit.slice(0, 7)}, so Sova doesn't show it as Ready to land. If its work is finished and committed, mark it with the worktree tool: action done, path ${path} (add unchecked: "…" for anything you didn't verify). If it isn't finished, tell the user so instead. Marking it approves nothing: Land stays the user's.`;
}

/**
 * Why a sent-back branch's newest commit `tip` isn't Ready to land, from the tree as readiness publishes it: its chat's
 * last check, a conflict, open questions, a running turn, drafts that don't fit. null: it is Ready to land at `tip`.
 * undefined: this reading can't say (none, the tree merged or gone, or Ready to land at another commit, so it predates
 * `tip`). Pure.
 */
export function newestBlockedOf(t: WorktreeReadiness | undefined, tip: string): string | null | undefined {
  if (!t || t.merged || t.state === "merged" || t.state === "removed") return undefined;
  if (t.landing) {
    if (t.landing.commit !== tip) return undefined;
    return t.landing.state === "ready" ? null : "its spec drafts don't fit";
  }
  if (t.state === "ready" || t.state === "waiting-approval") {
    if (t.dirtyCount) return `${plural(t.dirtyCount, "uncommitted file")} in its folder: commit or remove them first`;
    return t.notReady ?? NOT_MARKED;
  }
  return t.notReady ?? t.why ?? t.reason;
}

/** newestBlockedOf for a worktree, from its owning chat's last reading (never a fresh read). No owner, an archived one,
 *  a chat never read, or a reading without this tree: undefined. */
export async function newestReadingOf(worktree: string, tip: string, d: { owner(worktree: string): Promise<{ session: string; archived?: boolean } | null>; pathOf(session: string): Promise<string | undefined>; reading(path: string): { known: false } | { known: true; value?: { trees: WorktreeReadiness[] } }; canonical(path: string): string }): Promise<string | null | undefined> {
  const owner = await d.owner(worktree).catch(() => null);
  if (!owner || owner.archived) return undefined;
  const path = await d.pathOf(owner.session);
  const reading = path ? d.reading(path) : null;
  if (!reading?.known) return undefined;
  const tree = d.canonical(worktree);
  return newestBlockedOf(reading.value?.trees.find((t) => t.path === tree), tip);
}


/** Sova's try of a head's drafts the way the landing will (the draft tool's `land` without writing): what would land,
    or why it wouldn't. "pending" while it runs. */
export interface DocsPreview {
  drafts: string[];
  added: string[];
  changed: string[];
  /** Why they wouldn't land, one line each; empty when they would. */
  problems: string[];
}

/** A tree's drafts as readiness weighs them (§chat.worktrees/ready-to-land). */
export interface LandingDocs {
  /** The drafts not yet official, by name (the file-only count). */
  drafts: readonly string[];
  preview: DocsPreview | "pending";
}

const docsOf = (p: DocsPreview, extra: Partial<WorktreeLandingDocs> = {}): WorktreeLandingDocs => ({
  drafts: p.drafts.length,
  added: p.added.length,
  changed: p.changed.length,
  names: [...p.added, ...p.changed],
  ...(p.problems.length ? { problems: [...p.problems] } : {}),
  ...extra,
});

/**
 * A tree's landing, or undefined: only for a branch its chat marked done (`marked`: at this head, or carried across
 * catch-up merges) whose own facts hold. Drafts don't block it: they land with it, once Sova's try says they would
 * (until then the head isn't Ready to land yet); drafts that wouldn't make it Landing specs. Drafts changed since the
 * user approved the branch are the merge queue's to catch. Pure.
 */
export function landingOf(t: LandingTree, s: LandingSession, marked: boolean, docs?: LandingDocs, specsWhy?: string): WorktreeLanding | undefined {
  if (!marked || !factsHold(t, s)) return undefined;
  const commit = t.head!;
  if (!docs?.drafts.length) return { state: "ready", commit };
  const drafts = [...docs.drafts];
  const why = specsWhy ? { specsWhy } : {};
  if (docs.preview === "pending") return undefined;
  if (docs.preview.problems.length) return { state: "specs", commit, drafts, ...why, docs: docsOf(docs.preview) };
  if (!docs.preview.drafts.length) return { state: "ready", commit };
  return { state: "ready", commit, drafts, docs: docsOf(docs.preview) };
}

/** The docs part of a reason line: "docs: 2 new, 1 changed". */
export const docsWords = (d: WorktreeLandingDocs): string => `docs: ${[d.added ? `${d.added} new` : "", d.changed ? `${d.changed} changed` : ""].filter(Boolean).join(", ") || `${d.drafts} draft${d.drafts === 1 ? "" : "s"}`}`;

/** The reason line of a landing: "Ready to land · 3 commits ahead · docs: 2 new, 1 changed", "Landing specs · docs don't fit". */
export function landingReason(l: WorktreeLanding, ahead?: number): string {
  if (l.state === "ready") return ["Ready to land", ...(ahead ? [`${ahead} commit${ahead === 1 ? "" : "s"} ahead`] : []), ...(l.docs ? [docsWords(l.docs)] : [])].join(" · ");
  const what = l.docs?.problems?.length ? "docs don't fit" : `${l.drafts?.length ?? 0} draft${l.drafts?.length === 1 ? "" : "s"}`;
  return ["Landing specs", what, ...(l.specsWhy ? [`can't land them: ${l.specsWhy}`] : [])].join(" · ");
}

/** The reason line of a branch marked done where the merge queue doesn't serve the repo (or is switched off): "Done ·
 *  checks passed · 3 commits ahead". */
export function doneReason(ahead?: number, why?: string): string {
  const parts = ["Done", ...(why ? why.split(" · ") : [])];
  if (ahead) parts.splice(2, 0, `${ahead} commit${ahead === 1 ? "" : "s"} ahead`);
  return parts.join(" · ");
}

/**
 * The tool's answer at mark time (§chat.worktrees/tool, `done`): Ready to land with the user's Land (queue on), Done (no
 * queue), or what of the branch's own still keeps it, each with its fix. Branch facts only. Pure.
 */
export function markAnswerText(a: { branch: string; commit: string; served: boolean; landing?: WorktreeLanding; blockers: readonly LandingBlocker[]; notReady?: string; unchecked?: string; reviewed?: MarkCounts; caution?: string }): { state: "ready" | "done" | "blocked"; text: string } {
  const at = `${a.branch} at ${a.commit.slice(0, 7)}`;
  // The chat's own failing check reading holds nothing where the queue's checks run tests (al_1 q1): said, never a hold.
  const caution = a.caution ? ` Caution: ${a.caution.replace(/^Chat's /, "this chat's ")}. That doesn't hold it (the merge queue's checks run after Land), but if it is still true, take the mark back with the undone action and fix it first.` : "";
  const checked = a.unchecked ? checkedLine(a.unchecked) : undefined;
  const note = `${a.reviewed ? ` ${reviewedLine(a.reviewed)}` : ""}${checked ? ` Its row says: "${checked}".` : a.unchecked ? ` Its row says what you didn't check: "${a.unchecked}".` : ""}${caution}`;
  if (a.served && a.landing?.state === "ready")
    return { state: "ready", text: `Marked ${at} done. It reads Ready to land: the user lands it with Land, or by typing "land it" here (record that with the worktree tool's land action). The mark approves nothing.${note} A new commit of real work takes the mark back; mark it again when that work is finished, or take it back with the undone action if you find a problem.` };
  if (!a.served && !a.notReady && !a.blockers.length)
    return { state: "done", text: `Marked ${at} done. No merge queue serves this repo (or it is switched off), so it reads Done, with no Land: when the user asks, merge it with the worktree tool's merge action.${note} A new commit of real work takes the mark back.` };
  const what = a.blockers.length ? `${a.blockers.map((b) => b.text).join(", ")}. On ${a.branch}, ${a.blockers.map((b) => b.fix).join("; ")}` : a.notReady === "Sova is still trying its spec drafts" ? "Sova is still trying its spec drafts the way the landing will; its row shows the answer, and Sova tells you if they don't fit" : `${a.notReady ?? "Sova can't read it yet"}`;
  return { state: "blocked", text: `Marked ${at} done, but it isn't ${a.served ? "Ready to land" : "Done"} yet: ${what}. Fix that and the mark stands (a fix that is a new commit of real work takes it back: mark it done again then). Nothing has been landed or approved.${note}` };
}

// ---- the store ------------------------------------------------------------------------------------

/** The chat's mark that a branch's work is finished (§chat.worktrees/ready-to-land). */
export interface DoneMark {
  branch: string;
  /** The commit it was marked at. */
  commit: string;
  /** ms epoch it was marked. */
  at: number;
  /** What the chat didn't verify, one short line. */
  unchecked?: string;
  /** This mark in the record of each piece of work it covers, and Sova's own counts of their reviews
      (§tools.spec-agreed/check). Absent: work that needed no review. */
  id?: string;
  reviewed?: MarkCounts;
  /** The pieces of work it covers, each a draft's folder and its work; [] for none. Only where End review and Spec were both
      on when it was given: any other mark, and one from before this was kept, is never held against the drafts there are. */
  covers?: Covered[];
  /** Sova told the session its drafts wouldn't land at this commit. */
  nudged?: true;
  /** What each extension last said of the branch (§app.extensions/ready-ask), by its id. */
  said?: Record<string, ExtensionSaid>;
}
/** One extension's newest answer about a marked branch, or why there is none: it stands for `commit` alone. */
export type ExtensionSaid = { commit: string; at: number } & ({ state: ReadyState; summary: string; route?: string } | { why: "slow" | "down" | "nonsense" } | { none: true });
/** The older name: a held Ready to land commit, read as a mark. */
export type HeldLanding = DoneMark;

interface StoreFile {
  v: 1;
  trees: Record<string, DoneMark & { explicit?: true; nudgedAt?: string }>;
  /** Per session and tree, the head commit Sova last told the session what blocks its landing at. */
  told?: Record<string, string>;
  /** Per session and tree, the head commit Sova last reminded the session to mark (q5). */
  reminded?: Record<string, string>;
  /** The merge queue's requests Sova made of a finished branch's chat before any Land (its drafts that don't fit, what
   *  blocks it), by request id, and the chat's answer (merge.respond). */
  asks?: Record<string, LooseRequest>;
  /** The projects each extension last gave a state for, by its id (§app.extensions/ready-ask). */
  covers?: Record<string, string[]>;
  /** The failed answers that reached a chat, by session, tree, extension and commit. */
  toldFailed?: Record<string, number>;
  /** Hidden notes a chat's agent is still to read, by session (a failed answer where no queue serves the repo). */
  notes?: Record<string, ReadyNote[]>;
}

/** The failed answer a hidden note tells. What it says is written when it is given (server/ready-ask.ts notes). */
export interface FailedAt {
  ext: string;
  path: string;
  commit: string;
}
/** One such note. */
export interface ReadyNote extends FailedAt {
  id: string;
  /** When a card note last handed it to the chat, ms epoch: one written there since holds it. Absent: none did. */
  given?: number;
  /** It was queued into a running turn as a note of its own, which the transcript holds by its id once it got there. */
  run?: true;
}

/** A request made of a finished branch's chat before any Land (§chat.worktrees/ready-to-land), and its answer. */
export interface LooseRequest {
  session: string;
  path: string;
  commit: string;
  kind: "drafts" | "blocked";
  at: number;
  /** The chat it reached (a worker's: the chat running it), once delivered. */
  to?: string;
  answer?: { kind: "fixed" | "needs-you" | "cant"; text: string; at: number };
}
const ASKS_KEPT = 300;

export const readyToLandFile = () => join(stateRoot(), "ready-to-land.json");
const keyOf = (sessionId: string, path: string) => `${sessionId}\n${path}`;
const SHA = /^[0-9a-f]{40}([0-9a-f]{24})?$/;

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

const isCounts = (v: unknown): v is MarkCounts => isRecord(v) && [v.matches, v.differs, v.unchecked, v.open].every((n) => typeof n === "number");

/** A mark's own part of what extensions said, as stored. */
function saidFrom(v: Partial<DoneMark>): Pick<DoneMark, "said"> {
  const said: Record<string, ExtensionSaid> = {};
  for (const [ext, raw] of Object.entries(isRecord(v.said) ? v.said : {})) {
    const r = raw as unknown;
    if (!isRecord(r) || typeof r.commit !== "string" || !SHA.test(r.commit) || typeof r.at !== "number") continue;
    const at = { commit: r.commit, at: r.at };
    if (r.none === true) said[ext] = { ...at, none: true };
    else if (r.why === "slow" || r.why === "down" || r.why === "nonsense") said[ext] = { ...at, why: r.why };
    else if (READY_STATES.includes(r.state as ReadyState) && typeof r.summary === "string") said[ext] = { ...at, state: r.state as ReadyState, summary: r.summary, ...(typeof r.route === "string" ? { route: r.route } : {}) };
  }
  return Object.keys(said).length ? { said } : {};
}

/** The rest of the store that extensions' answers use. */
function extrasFrom(raw: Record<string, unknown>): Pick<StoreFile, "covers" | "toldFailed" | "notes"> {
  const covers = Object.fromEntries(Object.entries(isRecord(raw.covers) ? raw.covers : {}).flatMap(([k, v]) => (Array.isArray(v) ? [[k, v.filter((p): p is string => typeof p === "string")]] : [])));
  const toldFailed = Object.fromEntries(Object.entries(isRecord(raw.toldFailed) ? raw.toldFailed : {}).filter((e): e is [string, number] => typeof e[1] === "number"));
  const notes = Object.fromEntries(Object.entries(isRecord(raw.notes) ? raw.notes : {}).flatMap(([k, v]) => (Array.isArray(v) ? [[k, v.filter((n): n is ReadyNote => isRecord(n) && [n.id, n.ext, n.path, n.commit].every((x) => typeof x === "string") && (n.given === undefined || typeof n.given === "number") && (n.run === undefined || n.run === true))]] : [])));
  return { ...(Object.keys(covers).length ? { covers } : {}), ...(Object.keys(toldFailed).length ? { toldFailed } : {}), ...(Object.keys(notes).length ? { notes } : {}) };
}

function load(file: string): StoreFile {
  try {
    const raw = JSON.parse(readFileSync(file, "utf8")) as { v?: unknown; trees?: unknown };
    if (raw?.v !== 1 || !raw.trees || typeof raw.trees !== "object") return { v: 1, trees: {} };
    // Every record is a mark: an older file's held Ready to land commits (no `explicit`) read as marks at that commit.
    const trees: StoreFile["trees"] = {};
    for (const [k, v] of Object.entries(raw.trees as Record<string, Partial<DoneMark> & { explicit?: unknown; nudgedAt?: unknown }>)) {
      if (typeof v?.branch !== "string" || typeof v.commit !== "string" || !SHA.test(v.commit) || typeof v.at !== "number") continue;
      const unchecked = typeof v.unchecked === "string" && v.unchecked.trim() ? v.unchecked.slice(0, 300) : undefined;
      trees[k] = { branch: v.branch, commit: v.commit, at: v.at, ...(unchecked ? { unchecked } : {}), ...(typeof v.id === "string" ? { id: v.id } : {}), ...(isCounts(v.reviewed) ? { reviewed: v.reviewed } : {}), ...(Array.isArray(v.covers) ? { covers: v.covers.filter((c) => isRecord(c) && typeof c.draft === "string" && typeof c.work === "string") } : {}), ...(v.nudged === true ? { nudged: true as const } : {}), ...(typeof v.nudgedAt === "string" && SHA.test(v.nudgedAt) ? { nudgedAt: v.nudgedAt } : {}), ...(v.explicit === true ? { explicit: true as const } : {}), ...saidFrom(v) };
    }
    const shas = (o: unknown): Record<string, string> => {
      const out: Record<string, string> = {};
      if (o && typeof o === "object") for (const [k, v] of Object.entries(o as Record<string, unknown>)) if (typeof v === "string" && SHA.test(v)) out[k] = v;
      return out;
    };
    const told = shas((raw as { told?: unknown }).told);
    const reminded = shas((raw as { reminded?: unknown }).reminded);
    const asks: Record<string, LooseRequest> = {};
    const rawAsks = (raw as { asks?: unknown }).asks;
    if (rawAsks && typeof rawAsks === "object")
      for (const [k, v] of Object.entries(rawAsks as Record<string, Partial<LooseRequest>>)) {
        if (typeof v?.session !== "string" || typeof v.path !== "string" || typeof v.commit !== "string" || (v.kind !== "drafts" && v.kind !== "blocked") || typeof v.at !== "number") continue;
        const a = v.answer;
        asks[k] = { session: v.session, path: v.path, commit: v.commit, kind: v.kind, at: v.at, ...(typeof v.to === "string" ? { to: v.to } : {}), ...(a && typeof a.text === "string" && typeof a.at === "number" && (a.kind === "fixed" || a.kind === "needs-you" || a.kind === "cant") ? { answer: { kind: a.kind, text: a.text, at: a.at } } : {}) };
      }
    const more = extrasFrom(raw as Record<string, unknown>);
    return { v: 1, trees, ...more, ...(Object.keys(told).length ? { told } : {}), ...(Object.keys(reminded).length ? { reminded } : {}), ...(Object.keys(asks).length ? { asks } : {}) };
  } catch {
    return { v: 1, trees: {} };
  }
}

function save(file: string, data: StoreFile): void {
  try {
    mkdirSync(dirname(file), { recursive: true });
    writeJsonStore(file, data);
  } catch (err) {
    console.warn("[ready-to-land] write failed:", err instanceof Error ? err.message : String(err));
  }
}

const own = <V>(o: Record<string, V> | undefined, k: string): V | undefined => (o && Object.hasOwn(o, k) ? o[k] : undefined);

/** Keep `commit` as the newest one of a per-tree once-only map (the newest 500 trees); false when it was already. */
function once(map: Record<string, string> | undefined, k: string, commit: string): Record<string, string> | null {
  if (map?.[k] === commit) return null;
  return Object.fromEntries(Object.entries({ ...(map ?? {}), [k]: commit }).slice(-500));
}

export interface LandingStore {
  /** The chat's mark on this session's tree, if any (at whatever commit it was set). */
  mark(sessionId: string, path: string): DoneMark | undefined;
  /** Mark it done at this commit (a re-mark replaces the commit, the time and the "not checked" line). */
  setMark(sessionId: string, path: string, rec: Pick<DoneMark, "branch" | "commit" | "at" | "unchecked" | "id" | "reviewed" | "covers">): void;
  /** Take the mark back (the chat's undone, a real-work commit, a landing). False when there was none. */
  clearMark(sessionId: string, path: string): boolean;
  /** The older names of mark / clearMark. */
  held(sessionId: string, path: string): DoneMark | undefined;
  drop(sessionId: string, path: string): void;
  /** Whether the session is still to be told that its drafts wouldn't land at this commit: marked, and not told yet. */
  nudgeDue(sessionId: string, path: string, commit: string): boolean;
  /** Mark that Sova told the session its drafts wouldn't land at this commit; false when it already had. */
  nudge(sessionId: string, path: string, commit: string): boolean;
  /** Mark that Sova told the session what blocks its landing at this commit; false when it already had. */
  tell(sessionId: string, path: string, commit: string): boolean;
  /** Mark that Sova reminded the session to mark this commit done (q5); false when it already had. */
  remind(sessionId: string, path: string, commit: string): boolean;
  /** Record a request Sova made of the session before any Land (its id, from the chat queue). */
  asked(sessionId: string, path: string, commit: string, id: string, kind: LooseRequest["kind"]): void;
  /** The request `id`, if it is one of these. */
  ask(id: string): LooseRequest | undefined;
  /** The chat the request reached (a worker's: the chat running it). */
  delivered(id: string, to: string): void;
  /** The chat's answer to it (merge.respond): recorded once. */
  answer(id: string, answer: NonNullable<LooseRequest["answer"]>): void;
  /** The session's own reason it can't land its drafts at this commit: its Can't answer to the drafts request. */
  cantWhy(sessionId: string, path: string, commit: string): string | undefined;
  // What extensions say of a marked branch (§app.extensions/ready-ask), kept with the mark: gone when it goes.
  /** Every mark there is. */
  marks(): { sessionId: string; path: string; mark: DoneMark }[];
  /** Keep an extension's newest answer; false when the branch isn't marked any more. */
  say(sessionId: string, path: string, ext: string, said: ExtensionSaid): boolean;
  /** Whether this extension last gave a state for the project. */
  covers(ext: string, project: string): boolean;
  setCovers(ext: string, project: string, on: boolean): void;
  /** The session was told this answer failed, so no note of it waits any more; false when it already had been. */
  tellFailed(sessionId: string, of: FailedAt): boolean;
  /** Whether a request may tell the session: not once it was told, nor while a note or another request of it is on its
      way there. Until `tellFailed` or `releaseFailed`, a note of it that waits isn't given: the request tells it instead.
      The claim ends with this server; the note doesn't. */
  claimFailed(sessionId: string, of: FailedAt): boolean;
  /** The request couldn't be sent: a note that waits tells it after all. */
  releaseFailed(sessionId: string, of: FailedAt): void;
  /** Whether the session was told, or a request or note that will tell it is under way or waits. */
  failedKnown(sessionId: string, of: FailedAt): boolean;
  /** A hidden note for the session's agent, at its next turn. */
  addNote(sessionId: string, note: ReadyNote): void;
  /** This one was queued into its running turn. */
  noteInRun(sessionId: string, id: string): void;
  /** Its notes not yet there. `reached`: when its transcript's last card note was written; those handed over by then
      are in it, as are those it `holds` by id, so the session was told of them and they go. Without those a request is
      being sent for. */
  notesFor(sessionId: string, reached: number, holds?: readonly string[]): ReadyNote[];
  /** These notes were handed over at `at`; those of `drop` never will be, so the session wasn't told of them. */
  handNotes(sessionId: string, give: readonly string[], at: number, drop: readonly string[]): void;
  /** The extension was removed: nothing it said is kept. */
  forgetExtension(ext: string): void;
}

/** The failed answers whose requests are being sent, by store file: every store on one file sees them. Only in memory, so a
    server that stops before one is sent leaves it to the next reading, or to the note that waits. */
const claimed = new Set<string>();
/** Tests: a server that starts has none. */
export const resetFailedClaims = (): void => claimed.clear();

/** The file store (tests pass their own file). */
export function fileLandingStore(file: () => string = readyToLandFile): LandingStore {
  const asMark = ({ explicit: _e, nudgedAt: _n, ...rest }: StoreFile["trees"][string]): DoneMark => rest;
  const mark = (sid: string, path: string): DoneMark | undefined => {
    const r = load(file()).trees[keyOf(sid, path)];
    return r && asMark(r);
  };
  const setNotes = (d: StoreFile, sid: string, notes: ReadyNote[]): void => {
    d.notes = { ...d.notes, [sid]: notes };
    if (!notes.length) delete d.notes[sid];
    save(file(), d);
  };
  const failedKey = (sid: string, of: FailedAt): string => `${keyOf(sid, of.path)}\n${of.ext}\n${of.commit}`;
  const claimOf = (sid: string, of: FailedAt): string => `${file()}\n${failedKey(sid, of)}`;
  const toldOf = (d: StoreFile, sid: string, of: readonly FailedAt[]): void => {
    const now = Object.fromEntries(of.map((f) => [failedKey(sid, f), Date.now()]));
    d.toldFailed = Object.fromEntries(Object.entries({ ...d.toldFailed, ...now }).slice(-1000));
  };
  /** Once per head the drafts were tried at (a mark carried across a catch-up merge is nudged at its new head). */
  const nudgeOwed = (rec: StoreFile["trees"][string], commit: string): boolean => rec.nudgedAt !== commit && !(rec.nudged && rec.commit === commit);
  const clearMark = (sid: string, path: string): boolean => {
    const d = load(file());
    const k = keyOf(sid, path);
    if (!d.trees[k]) return false;
    delete d.trees[k];
    save(file(), d);
    return true;
  };
  return {
    mark,
    held: mark,
    setMark(sid, path, rec) {
      const d = load(file());
      const { said } = d.trees[keyOf(sid, path)] ?? {};
      d.trees[keyOf(sid, path)] = { ...(said ? { said } : {}), branch: rec.branch, commit: rec.commit, at: rec.at, ...(rec.unchecked ? { unchecked: rec.unchecked.slice(0, 300) } : {}), ...(rec.id ? { id: rec.id } : {}), ...(rec.reviewed ? { reviewed: rec.reviewed } : {}), ...(rec.covers ? { covers: rec.covers } : {}), explicit: true };
      // A mark the chat asked for that can't be kept is said, never assumed (the route answers the write's error).
      mkdirSync(dirname(file()), { recursive: true });
      writeJsonStore(file(), d);
    },
    clearMark,
    drop: (sid, path) => void clearMark(sid, path),
    nudgeDue: (sid, path, commit) => {
      const rec = load(file()).trees[keyOf(sid, path)];
      return !!rec && nudgeOwed(rec, commit);
    },
    nudge(sid, path, commit) {
      const d = load(file());
      const rec = d.trees[keyOf(sid, path)];
      if (!rec || !nudgeOwed(rec, commit)) return false;
      rec.nudgedAt = commit;
      delete rec.nudged;
      save(file(), d);
      return true;
    },
    tell(sid, path, commit) {
      const d = load(file());
      // Kept for the newest 500 trees: a told commit only ever stops a repeat.
      const told = once(d.told, keyOf(sid, path), commit);
      if (!told) return false;
      d.told = told;
      save(file(), d);
      return true;
    },
    remind(sid, path, commit) {
      const d = load(file());
      const reminded = once(d.reminded, keyOf(sid, path), commit);
      if (!reminded) return false;
      d.reminded = reminded;
      save(file(), d);
      return true;
    },
    asked(sid, path, commit, id, kind) {
      const d = load(file());
      if (d.asks?.[id]) return;
      d.asks = Object.fromEntries(Object.entries({ ...(d.asks ?? {}), [id]: { session: sid, path, commit, kind, at: Date.now() } }).slice(-ASKS_KEPT));
      save(file(), d);
    },
    ask: (id) => load(file()).asks?.[id],
    delivered(id, to) {
      const d = load(file());
      const r = d.asks?.[id];
      if (!r || r.to === to) return;
      r.to = to;
      save(file(), d);
    },
    answer(id, a) {
      const d = load(file());
      const r = d.asks?.[id];
      if (!r || r.answer) return;
      r.answer = { kind: a.kind, text: a.text.slice(0, 300), at: a.at };
      save(file(), d);
    },
    cantWhy(sid, path, commit) {
      const asks = Object.values(load(file()).asks ?? {}).filter((r) => r.session === sid && r.path === path && r.commit === commit && r.kind === "drafts" && r.answer?.kind === "cant");
      return asks.sort((a, b) => b.at - a.at)[0]?.answer?.text;
    },
    marks: () =>
      Object.entries(load(file()).trees).map(([k, r]) => {
        const cut = k.indexOf("\n");
        return { sessionId: k.slice(0, cut), path: k.slice(cut + 1), mark: asMark(r) };
      }),
    say(sid, path, ext, said) {
      const d = load(file());
      const rec = d.trees[keyOf(sid, path)];
      if (!rec) return false;
      rec.said = { ...rec.said, [ext]: said };
      save(file(), d);
      return true;
    },
    covers: (ext, project) => !!own(load(file()).covers, ext)?.includes(project),
    setCovers(ext, project, on) {
      const d = load(file());
      const had = own(d.covers, ext) ?? [];
      if (had.includes(project) === on) return;
      d.covers = { ...d.covers, [ext]: on ? [...had, project].slice(-500) : had.filter((p) => p !== project) };
      save(file(), d);
    },
    tellFailed(sid, of) {
      const d = load(file());
      const k = failedKey(sid, of);
      claimed.delete(claimOf(sid, of));
      if (own(d.toldFailed, k)) return false;
      toldOf(d, sid, [of]);
      // One write for both: told, and nothing left to tell it again.
      setNotes(d, sid, (own(d.notes, sid) ?? []).filter((n) => failedKey(sid, n) !== k));
      return true;
    },
    claimFailed(sid, of) {
      const d = load(file());
      const k = failedKey(sid, of);
      if (claimed.has(claimOf(sid, of)) || own(d.toldFailed, k)) return false;
      if ((own(d.notes, sid) ?? []).some((n) => failedKey(sid, n) === k && (n.given !== undefined || n.run))) return false;
      claimed.add(claimOf(sid, of));
      return true;
    },
    releaseFailed: (sid, of) => void claimed.delete(claimOf(sid, of)),
    failedKnown(sid, of) {
      const d = load(file());
      const k = failedKey(sid, of);
      return claimed.has(claimOf(sid, of)) || !!own(d.toldFailed, k) || (own(d.notes, sid) ?? []).some((n) => failedKey(sid, n) === k);
    },
    addNote(sid, note) {
      const d = load(file());
      setNotes(d, sid, [...(own(d.notes, sid) ?? []), note].slice(-20));
    },
    noteInRun(sid, id) {
      const d = load(file());
      setNotes(d, sid, (own(d.notes, sid) ?? []).map((n) => (n.id === id ? { ...n, run: true as const } : n)));
    },
    notesFor(sid, reached, holds = []) {
      const d = load(file());
      const all = own(d.notes, sid) ?? [];
      const there = (n: ReadyNote) => (n.given !== undefined && n.given <= reached) || holds.includes(n.id);
      const left = all.filter((n) => !there(n));
      if (left.length !== all.length) {
        toldOf(d, sid, all.filter(there));
        setNotes(d, sid, left);
      }
      return left.filter((n) => !claimed.has(claimOf(sid, n)));
    },
    handNotes(sid, give, at, drop) {
      const d = load(file());
      setNotes(d, sid, (own(d.notes, sid) ?? []).flatMap((n) => (drop.includes(n.id) ? [] : [give.includes(n.id) ? { ...n, given: at } : n])));
    },
    forgetExtension(ext) {
      const d = load(file());
      let any = !!own(d.covers, ext);
      if (any) delete d.covers![ext];
      for (const rec of Object.values(d.trees)) if (own(rec.said, ext)) any = delete rec.said![ext];
      if (any) save(file(), d);
    },
  };
}

/** The wake Sova sends a session whose finished branch's drafts wouldn't land with it (§chat.worktrees/ready-to-land),
    marked as the merge queue's (MERGE_QUEUE_SENT_PREFIX).
    It names each problem and that fixing a draft needs no commit. */
export function docsNudgeText(branch: string, commit: string, problems: readonly string[]): string {
  const shown = problems.slice(0, 8).join("; ") + (problems.length > 8 ? `; and ${problems.length - 8} more` : "");
  return (
    `${MERGE_QUEUE_SENT_PREFIX} ${branch} is finished at ${commit.slice(0, 7)}, but its spec drafts wouldn't land with it: ${shown}. ` +
    `Fix them in your drafts on ${branch}: that needs no commit (a promise with no note: record what you verified with the draft tool's evidence <draft> --id '<§id>' --by <you> --verification "<what you checked>" --note --write; a promise changed in the spec since the draft was made: run the draft tool's refresh <draft> --write and rewrite what it marks). ` +
    "Then answer this request with merge.respond: Fixed (drafts: true), or Can't with why. Once they fit, the user presses Land; nothing has been landed or approved yet."
  );
}
