import { createHash, type Hash } from "node:crypto";
import { isQuietChat } from "../shared/quiet-chats";
import { existsSync, lstatSync, statSync } from "node:fs";
import { open, stat } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { HBlock } from "../shared/harness";
import type { AttentionItem, AttentionKind, AttentionTier, BranchStatus, ReadinessState, SessionBranchQueue, SessionBranchRow, SessionReadiness, SessionSummary, WorktreeReadiness } from "../shared/protocol";
import { MERGE_QUEUE_SENT_PREFIX } from "../shared/senders";
import { parseWakeNudge } from "../shared/wake";
import { isLinkMessage } from "../shared/link-message";
import { isMergeQueueBatch, isTopicBatch } from "../shared/topic-message";
import { canonical, normalizeMergeDetails, sharedWith, type TrackedWorktree, WORKTREE_MERGE_MESSAGE, WORKTREES_ENTRY_TYPE } from "../pi-config/extensions/worktrees/state.ts";
import { stateRoot } from "./state-root";
import { deferredOf, followUpFor, type FollowUpInput, type MergeFollowUps } from "./merge-followup";
import { type AskTree, asksUserOf, isGoAsk, readSignals } from "./signals-store";
import { removeOffered } from "./worktree-retire-gate";
import { removeGate } from "./cleanup-switch";
import { type AncestorCheck, draftProofVia, type DraftsHash, draftsHash, draftsLeft } from "./spec-drafts-state";
import { queueReadingAt } from "./nothing-left";
import { specFreshnessOf, type SpecFreshness } from "./spec-freshness";
import { previewDocs, previewOf } from "./docs-preview";
import { SETUP_UNREADABLE as UNREADABLE_SETUP, TRIAL_UNREADABLE as UNREADABLE_DRY_RUN } from "./merge-queue/setup-branch";
export { previewOf };
import { branchBlockers, cautionWords, checkHolds, type DoneMark, markAnswerText, checkFailureOf, checkKindOf, checkKindsOf, filedKindsOf, heldMarkText, type DocsPreview, docsNudgeText, doneReason, factsHold, type LastCheck, lastCheckWords, fileLandingStore, type LandingBlocker, type LandingDocs, landingOf, landingReason, type LandingStore, markReminderText, notReadyWords, resetFailedClaims, tellsToLand } from "./ready-to-land";
import { emitBranchMarked } from "./branch-marks";
import { projectOfCheckout } from "./edit-ask-paths";
import { extensionCautions, failedAnswerText, type FinishedBranch, type MarkedTree, type ReadyAsker, unanswered } from "./ready-ask";
import type { BranchCaution } from "../shared/ready-asks";
import { onlyFollowed } from "../pi-config/extensions/worktrees/followed.ts";
import { isWithin } from "../pi-config/extensions/worktrees/state.ts";
import { countUncommitted } from "../pi-config/extensions/spec/core/porcelain.mjs";
import { isAbsolute, resolve as resolvePath } from "node:path";
import { atLineStart, BranchScan, lineHead, lineMay, toHEntry } from "./harness/pi/reader";
import { READINESS_MARKER } from "./session-scan";
import { stateViewOf } from "./harness/pi/state";
import { WORKTREES } from "./harness/state-kinds";
import type { LedgerCaller, LedgerUnread, MarkCounts } from "../shared/spec-ledger";
import type { Covered, ReviewAsked } from "./spec-review-needed";
import { settleDraftsSoon } from "./settle-drafts";
import { commonDirOfTree, DIRTY_TTL_MS, execGit, gitInputsStamp, gitRefsStamp, gitRunOf, type GitRunner, linkedCheckoutOf, passToken, queueTargetOfTree, repoRefsToken, withSharedTokens, worktreeInsights, type WorktreeInsights } from "./worktrees";
import { besideGone, goneTreeState, ledgerFile, siblingFolders, type GonePass, type GoneState } from "./removed-worktrees";
import { sessionRowChanged, sessionsChanged } from "./list-generation";
import { opTrack } from "./stall-recorder";
import { needsRestart } from "./restart-paths";
import { isOldFile } from "./old-scans";
import { fsWork, idlePeriod, noteTimerWork } from "./idle-readout";

/**
 * Merge readiness (§chat.worktrees/readiness): for each worktree a session tracks and owns, whether
 * it is merged, ready, waiting for the user's go-ahead, in progress, blocked or stale — from git
 * and the session's own file, no model call — plus the routine follow-ups of its merges (restart
 * pending, not pushed, cleanup) and the one follow-up check per merge (server/merge-followup.ts).
 *
 * Git is read in the background (a listing never waits on it): `readinessOverlay` returns the last
 * answer for a row and queues a fresh read when the file or the row's state moved, or the answer is
 * older than READINESS_TTL_MS. An idle session whose trees' stamps read never ages: it is re-read at once when one
 * of them (or its newest merge's remote-tracking ref) moves, and on an inspection (`treeReadinessOf`,
 * `readinessChecksOf`), which is when a hand edit in its tree shows. An archived session nothing runs in and no TUI
 * holds ages only on an inspection too. Only files that ever
 * wrote a `worktrees` entry are read past a marker search. Unchanged file scans are retained; changed files are rescanned conservatively so a
 * rewrite cannot inherit compact entries from an older file generation.
 */

/** An answer stands this long while nothing about the row changes (a running or unpinned row's cadence). */
export const READINESS_TTL_MS = idlePeriod(20_000);
/** An idle session's merged, clean tree: its dirty reading stands this long (§chat.worktrees/dirty-freshness). */
export const IDLE_DIRTY_TTL_MS = 5 * 60_000;
/** The reply tail the merge-ask fallback reads. */
export const ASK_TAIL = 600;
/** The reply tail kept for the follow-up check, after its closing spec lines are cut. */
export const REPLY_KEEP = 1500;
/** A kept Deferred: line (the follow-up check's cue) is cut to this. */
const DEFERRED_KEEP = 500;
/** This many uncommitted files or more keep a branch in progress; fewer are a caveat on ready. */
export const DIRTY_MAX = 3;

// --- pure rules -------------------------------------------------------------------------------

/** One tracked worktree's facts: the record and git. */
export interface TreeFacts {
  path: string;
  branch: string;
  /** The session's recorded status. */
  tracked: "active" | "merged";
  /** The folder is there and git could read it. */
  readable: boolean;
  /** The folder is gone: what its branch came to (server/removed-worktrees.ts); absent while it is there. */
  gone?: GoneState;
  /** Git finds the branch in its base (ancestry or content) after at least one commit of its own. */
  merged?: boolean;
  dirty?: boolean;
  /** How many uncommitted files, and the first few (repo-relative); absent: unknown. */
  dirtyCount?: number;
  dirtyFiles?: string[];
  /** Commits past the base. */
  ahead?: number;
  /** The base branch's name, and the files a trial merge into it conflicts on. */
  base?: string;
  conflicts?: number;
  /** A TEMP / WIP / fixup! / squash! / amend! subject on the branch, the newest. */
  tempCommit?: string;
  /** When the newest commit was made (committer time, ms). */
  headAt?: number;
  /** The branch's head commit (full sha). */
  head?: string;
}

/** The facts besides git the rules read: the branch's own newest check runs, and for a merged tree with uncommitted
    files whether its chat works now. Nothing about the chat's other work decides a branch's readiness
    (§chat.worktrees/readiness): no running turn, open question or reply verdict. */
export interface SessionFacts {
  /** A turn runs, or subagents are working: only tells a merged tree being worked on from a stale one. */
  running?: boolean;
  /** The newest check run (test, typecheck, build) of the branch's own, as readiness placed it. */
  lastCheck?: LastCheck;
  /** A failing `lastCheck` is a caution, never in progress: the merge queue serves the repo and its checks run tests
      (§chat.worktrees/ready-to-land, al_1 q1). */
  checkCaution?: boolean;
}

/** "1 uncommitted file: NAIVE-RUN.txt", "4 uncommitted files: a.ts and 3 more": the first by its
    file name, and how many more. */
export function uncommittedWords(count: number, files: readonly string[] = []): string {
  const n = `${count} uncommitted file${count === 1 ? "" : "s"}`;
  const first = files[0]?.split("/").pop();
  if (!first) return n;
  return count > 1 ? `${n}: ${first} and ${count - 1} more` : `${n}: ${first}`;
}

const STATE_WORDS: Record<ReadinessState, string> = {
  merged: "Merged",
  stale: "Stale",
  "in-progress": "In progress",
  blocked: "Blocked",
  // A clean branch with commits of its own reads by its chat's mark (Ready to land, Done, or this); the word for the
  // state alone is the unmarked one (§chat.worktrees/readiness).
  ready: "Not marked done",
  "waiting-approval": "Not marked done",
  removed: "Removed",
};

/** Why a clean branch has no commit of its own: an empty leftover worktree once nothing runs. */
export const NO_COMMITS = "no commits yet";
/** A gone folder's whys (§chat.worktrees/readiness, removed). */
export const CLEANED_UP = "cleaned up";
export const REMOVED_EMPTY = "no commits";
/** A folder that is there and git can't read: never called gone (§chat.worktrees/readiness). */
export const UNREADABLE = "git can't read this worktree";

/** A worktree no one lands from: the repository's main checkout (its `.git` is a folder). Such a row is dropped at read. */
export const isMainCheckout = (path: string): boolean => {
  try {
    return statSync(join(path, ".git")).isDirectory();
  } catch {
    return false;
  }
};

/** Why a branch whose commits git couldn't count (no base found, or the count failed): never "no
    commits yet", which would claim zero, and never ready, which needs a commit ahead. */
export const COMMITS_UNCOUNTED = "commits not counted";

/** A readable branch git counted zero commits past its base: the fact NO_COMMITS says, and the one
    the Session tab hides a row's Review Changes on (§chat.changes/entry). An uncounted branch
    (`ahead` absent) is not one. Merged needs a commit of its own, so a merged branch is never empty. */
export const hasNoCommits = (t: Pick<TreeFacts, "readable" | "merged" | "ahead">): boolean => t.readable && !t.merged && t.ahead === 0;

/** An empty leftover worktree (clean, no commit of its own, nothing running, or gone with no commits): it hides no
    merged badge and holds no go-ahead ask, since there is no version in it to land. */
export const isEmptyLeftover = (t: Pick<WorktreeReadiness, "state" | "why" | "dirtyCount">): boolean =>
  (t.state === "in-progress" && t.why === NO_COMMITS && !t.dirtyCount) || (t.state === "removed" && t.why === REMOVED_EMPTY);

/**
 * One worktree's state, a few words why, and the line a person reads (§chat.worktrees/readiness):
 * "Ready to merge · checks passed · 19 commits ahead", "Conflicts with master · 17 files".
 */
export function treeReadiness(t: TreeFacts, s: SessionFacts): { state: ReadinessState; why?: string; reason: string } {
  const r = treeState(t, s);
  if (r.why === UNREADABLE) return { ...r, reason: "Git can't read this worktree" };
  if (r.why === CLEANED_UP && r.state === "merged") return { ...r, reason: "Landed · cleaned up" };
  if (t.conflicts && r.state === "in-progress" && r.why?.startsWith("conflicts"))
    return { ...r, reason: `Conflicts with ${t.base ?? "the base"} · ${t.conflicts} file${t.conflicts === 1 ? "" : "s"}` };
  const parts = [STATE_WORDS[r.state], ...(r.why ? r.why.split(" · ") : [])];
  if ((r.state === "ready" || r.state === "waiting-approval") && t.ahead) parts.splice(2, 0, `${t.ahead} commit${t.ahead === 1 ? "" : "s"} ahead`);
  return { ...r, reason: parts.join(" · ") };
}

function treeState(t: TreeFacts, s: SessionFacts): { state: ReadinessState; why?: string } {
  // A folder git can't read: the record is all there is.
  if (!t.readable) {
    // A gone folder says what its work came to: never in progress. A branch git finds decides first.
    if (t.gone !== undefined) {
      if (t.gone === "unmerged") return { state: "removed", why: "not merged" };
      if (t.gone === "merged" || t.tracked === "merged") return { state: "merged", why: CLEANED_UP };
      if (t.gone === "empty") return { state: "removed", why: REMOVED_EMPTY };
      return { state: "removed", why: "no record of a merge" };
    }
    return t.tracked === "merged" ? { state: "merged", why: UNREADABLE } : { state: "in-progress", why: UNREADABLE };
  }
  if (t.merged) {
    // Uncommitted work vetoes "merged": the tree is being worked on, or was left dirty.
    if (t.dirty) return s.running ? { state: "in-progress", why: "uncommitted changes" } : { state: "stale", why: "merged, with uncommitted changes" };
    return t.tracked === "active" ? { state: "merged", why: "still tracked active" } : { state: "merged" };
  }
  // Uncommitted files: DIRTY_MAX or more (or an unknown count) keep it in progress; fewer are a
  // caveat named on ready.
  const dirty = t.dirty ? (t.dirtyCount ?? DIRTY_MAX) : 0;
  if (dirty >= DIRTY_MAX) return { state: "in-progress", why: t.dirtyCount ? uncommittedWords(t.dirtyCount, t.dirtyFiles) : "uncommitted changes" };
  if (hasNoCommits(t)) return { state: "in-progress", why: NO_COMMITS };
  if (t.ahead === undefined) return { state: "in-progress", why: COMMITS_UNCOUNTED };
  if (t.conflicts) return { state: "in-progress", why: `conflicts with ${t.base ?? "the base"}: ${t.conflicts} file${t.conflicts === 1 ? "" : "s"}` };
  if (t.tempCommit) return { state: "in-progress", why: `temporary commit: ${t.tempCommit}` };
  if (s.lastCheck && checkHolds(s)) return { state: "in-progress", why: lastCheckWords(s.lastCheck) };
  const checks = s.lastCheck ? (s.lastCheck.ok ? "checks passed" : lastCheckWords(s.lastCheck)) : "no check run seen";
  const why = dirty > 0 ? `${checks} · ${uncommittedWords(dirty, t.dirtyFiles)}` : checks;
  return { state: "ready", why };
}

/** The reason line of a marked branch something real still holds (al_1 q2), wherever a reason is written: "Marked done ·
    can't land yet: 2 uncommitted files", "Marked done · checking its docs"; never In progress or Not marked done. */
export const markHeldReason = (h: NonNullable<WorktreeReadiness["markHeld"]>): string => (h.kind === "docs" ? "Marked done · checking its docs" : `Marked done · can't land yet: ${h.why}`);

/** A merged tree whose drafts aren't official: never plain Merged (§chat.worktrees/readiness). */
export const lostDraftsReason = (n: number): string => `Code landed · ${n} spec draft${n === 1 ? "" : "s"} not landed`;

const TEMP_RE = /^(?:temp|wip)\b|^(?:fixup|squash|amend)!/i;
/** The newest temporary commit subject, if any. */
export const tempCommitOf = (subjects: readonly string[]): string | undefined => subjects.find((s) => TEMP_RE.test(s.trim()));

/** A bash command that runs a check: tests, a typecheck or a build. */
export const CHECK_RE =
  /\b(?:pnpm|npm|yarn|bun)\s+(?:run\s+|exec\s+)?(?:test|typecheck|build|check|lint|tsc|vitest)\b|\btsc\b|\bvitest\b|\b(?:node|tsx)\b[^\n|;&]*\s--test\b|\bcargo\s+(?:test|build|check|clippy)\b|\bgo\s+(?:test|build|vet)\b|\bpytest\b|\bmake\s+(?:test|check)\b/;
export { checkKindOf };
/** Each check call's kind and the folder it names by its id, until its result is read (bounded: the oldest go first). */
const callKinds = new Map<string, { kind: string; kinds: string[]; cd?: string | null }>();

/**
 * The folder a check command moves into before it runs (§chat.worktrees/newest-commit): a leading `cd <dir> &&` (or `;`),
 * as written (relative to the chat's folder, `~/` for home). undefined: it names none, so it runs in the chat's folder;
 * null: it names one Sova can't read (a variable, a command substitution). Pure.
 */
export function checkFolderOf(cmd: string): string | null | undefined {
  // Any way of running somewhere else Sova can see: cd, pushd, a package manager's folder flag, a subshell.
  const MOVES = /(?:^|[\s;&|(])(?:cd|pushd)\s|\s(?:-C|--dir|--prefix|--cwd|--cd|--filter|-F)(?:[\s=]|$)|\(|\$\(|`/;
  // Quoted text moves nothing (a grep pattern's `\(`, a message): only what the shell runs is read. A double-quoted
  // command substitution may cd, but only inside its own subshell.
  const bare = (s: string) => s.replace(/'[^']*'|"(?:[^"\\$`]|\\.)*"/g, "''");
  const m = /^\s*cd\s+(?:"([^"]*)"|'([^']*)'|([^\s;&|()]+))\s*(?:&&|;)/.exec(cmd);
  if (!m) return MOVES.test(bare(cmd)) ? null : undefined;
  // One leading cd and no other move after it: that folder.
  if (MOVES.test(bare(cmd.slice(m[0].length)))) return null;
  const dir = m[1] ?? m[2] ?? m[3] ?? "";
  if (!dir || /[$`*?]/.test(dir) || (dir.startsWith("~") && !dir.startsWith("~/") && dir !== "~")) return null;
  return dir;
}

/** A check's output that says it failed even when the exit code was piped away. */
const CHECK_FAILED_RE = /(?:^|\n)\s*(?:#|ℹ)\s*fail\s+[1-9]|\b[1-9]\d*\s+(?:failed|failing)\b|\berror TS\d+|ELIFECYCLE|Tests?:\s+[1-9]\d*\s+failed|\bFAIL\b\s+\S/;
export const checkFailed = (isError: boolean, output: string): boolean => isError || CHECK_FAILED_RE.test(output);

/** The reply's end asking to merge (the fallback when no attention answer covers the reply). */
const MERGE_ASK_RE =
  /\b(?:shall|should|can|may)\s+i\s+(?:\S+\s+){0,6}?merge\b|\bwant\s+me\s+to\s+(?:\S+\s+){0,4}?merge\b|\b(?:ok|okay|good)\s+to\s+merge\b|\bready\s+to\s+merge\b|\bsay\s+["“'`]?merge\b|\bmerge\s+(?:it|this|the\s+branch)\b[^.?!\n]{0,80}\?/i;
/** The reply without its closing spec lines ("Also changes:", "Also updates", "Deferred:", "Plumbing:", "Spec check override:"). */
export const replyBody = (reply: string): string => reply.replace(/(?:\n\s*(?:(?:Also changes|Deferred|Plumbing|Spec check override):|Also updates\b)[^\n]*)+\s*$/i, "").trimEnd();
export const asksToMerge = (reply: string): boolean => MERGE_ASK_RE.test(replyBody(reply).slice(-ASK_TAIL));

/** A changed file that needs the server restarted (restart-paths.ts): server-side code, the src/ files the server
 *  imports, the packages and the toolchain; never the page alone, docs or tests. */
export { needsRestart };

/** The session's routine and judged follow-ups, as the badge and digest read them. */
export interface MergeFlags {
  /** Newest merge card: when, and its branch. */
  lastMerge?: { at: number; branch: string };
  restartPending?: boolean;
  pushPending?: boolean;
  followUp?: SessionReadiness["followUp"];
}

/** The session's readiness from its trees' states and its merges (§chat.worktrees/readiness). */
export function sessionReadinessOf(trees: WorktreeReadiness[], flags: MergeFlags, lastReplyAt: number): SessionReadiness | undefined {
  if (trees.length === 0) return undefined;
  const cleanup = trees.filter((t) => t.state === "merged" && t.why === "still tracked active").length;
  const out: SessionReadiness = {
    trees,
    since: lastReplyAt,
    ...(flags.restartPending ? { restartPending: true as const } : {}),
    ...(flags.pushPending ? { pushPending: true as const } : {}),
    ...(cleanup ? { cleanup } : {}),
    ...(flags.followUp ? { followUp: flags.followUp } : {}),
  };
  // Only a branch its chat marked done whose facts hold lights the badge: Ready to land, or Done where no queue serves it.
  const ready = trees.find((t) => t.landing?.state === "ready" || t.done);
  if (ready) return { ...out, badge: "ready", branch: ready.branch };
  const merged = trees.filter((t) => t.state === "merged");
  if (!merged.length || trees.some((t) => t.state !== "merged" && !isEmptyLeftover(t))) return out;
  const branch = flags.lastMerge?.branch ?? merged[merged.length - 1]!.branch;
  const since = flags.lastMerge?.at ?? lastReplyAt;
  if (flags.restartPending) return { ...out, badge: "restart", branch, since };
  // The count is the follow-up check's named work only: leftover worktrees (cleanup) are said in the title.
  const followUps = flags.followUp ? 1 : 0;
  return { ...out, badge: "merged", branch, since, ...(followUps ? { followUps } : {}) };
}

/**
 * The digest's merge items of one session (§app.overseer/attention-digest), all decide tier: a
 * worktree ready, or waiting for the go-ahead, is never a blocker (never Needs you, a brief or a
 * notification); nor is open work a merge left.
 */
export function readinessItems(s: SessionSummary): { tier: AttentionTier; kind: AttentionKind; since: number; detail: string }[] {
  const r = s.readiness;
  if (!r || s.archived) return [];
  const out: { tier: AttentionTier; kind: AttentionKind; since: number; detail: string }[] = [];
  // A branch its chat marked done: Ready to land or Landing specs where the queue serves it, Done elsewhere
  // (§chat.worktrees/ready-to-land), busy or idle. An unmarked branch is no decision of the user's.
  const tree = r.trees.find((t) => t.branch === r.branch && (t.landing || t.done)) ?? r.trees.find((t) => t.landing || t.done);
  if (tree) out.push({ tier: "decide", kind: "ready-to-merge", since: r.since, detail: `${tree.landing ? (tree.landing.state === "ready" ? "Ready to land" : "Landing specs") : "Done"}: ${tree.branch}` });
  if (r.followUp?.weight === "significant") out.push({ tier: "decide", kind: "merged-open-work", since: r.since, detail: `Merged with open work: ${r.followUp.cue}` });
  return out;
}

/** The one restart item of the whole server (no session), or none. */
export function restartItems(sessions: readonly SessionSummary[]): AttentionItem[] {
  const pending = sessions.filter((s) => s.readiness?.restartPending && !s.workerSession && !isQuietChat(s));
  if (pending.length === 0) return [];
  const newest = [...pending].sort((a, b) => (b.readiness!.since || 0) - (a.readiness!.since || 0))[0]!;
  const merges = pending.map((s) => s.readiness!.branch ?? s.title);
  const n = pending.length;
  return [
    {
      id: "restart-pending",
      path: "",
      title: "Server",
      where: "this server",
      tier: "decide",
      kind: "restart-pending",
      since: newest.readiness!.since,
      detail: `Restart pending: ${n} merge${n === 1 ? "" : "s"} changed the server since it started (${merges.join(", ")}).`,
      href: `#/s/${encodeURIComponent(newest.path)}`,
    },
  ];
}

// --- the file ---------------------------------------------------------------------------------

/** A merge card on the branch and the first reply that ends a turn after it. */
export interface MergeCard {
  id: string;
  at: number;
  path: string;
  branch: string;
  target: string;
  sha: string;
  commits: number;
  added: number;
  removed: number;
  fastForward: boolean;
  reply?: { id: string; at: number; text: string };
}

/** What the rules read from a session's active branch. */
export interface FileFacts {
  trees: TrackedWorktree[];
  merges: MergeCard[];
  lastCheck?: LastCheck;
  /** The newest check run of each kind ("test run", "typecheck", "build", "check run") per folder it named (`cd`),
      oldest first. Absent: read before it was kept; `lastCheck` alone then stands for its kind. */
  checks?: (LastCheck & { cd?: string | null })[];
  /** The branch's last word is this reply (no user prompt after it). */
  lastReply?: { id: string; at: number; text: string };
  /** The newest replies that ended a turn, oldest first (at most REPLIES_KEPT): a queue landing's follow-up check
      reads the one before its Land. */
  replies?: { id: string; at: number; text: string }[];
}

/** Replies kept per branch for the queue landings' follow-up check. */
export const REPLIES_KEPT = 30;

/** A branch the merge queue landed for a chat (its Landed card), as the follow-up check reads it. */
export interface QueueLandingFacts {
  /** The card's id: the follow-up record's key is `mq:<id>`. */
  id: string;
  /** When it landed and when the user approved it (Land, or a typed "land it"), ms. */
  at: number;
  approvedAt: number;
  branch: string;
  target: string;
  commits: number;
  added: number;
  removed: number;
}

/** The chat's last reply that ended a turn at or before `t` (a queue landing reads the one before its Land). */
export function replyBefore(replies: readonly { id: string; at: number; text: string }[] | undefined, t: number): { id: string; at: number; text: string } | undefined {
  let out: { id: string; at: number; text: string } | undefined;
  for (const r of replies ?? []) if (r.at <= t) out = r;
  return out;
}

/** One session entry, only as far as readiness needs it. */
interface ScanEntry {
  type: string;
  id?: string;
  parentId?: string | null;
  at?: number;
  customType?: string;
  data?: unknown;
  merge?: Omit<MergeCard, "id" | "at" | "reply">;
  /** An assistant message: whether it ended the turn, and its text's tail. */
  reply?: { stop: boolean; text: string };
  /** An assistant message's check-run tool calls. */
  checkCalls?: string[];
  /** A check run's result. */
  check?: { toolCallId: string; ok: boolean; what?: string; failed?: string; kind?: string; kinds?: string[]; cd?: string | null };
  userPrompt?: true;
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const textOf = (blocks: readonly HBlock[]): string => blocks.map((b) => (b.type === "text" && typeof b.text === "string" ? b.text : "")).join("\n");
const timeOf = (v: unknown): number | undefined => (typeof v === "string" ? Date.parse(v) || undefined : typeof v === "number" ? v : undefined);

/** A line as a ScanEntry. `checkIds` are the check calls seen so far (their results come after). */
export function scanLine(line: string, checkIds: Set<string>): ScanEntry | null {
  const head = lineHead(line);
  const wanted =
    lineMay(line, { state: WORKTREES_ENTRY_TYPE }) ||
    lineMay(line, { note: WORKTREE_MERGE_MESSAGE }) ||
    lineMay(line, "assistant") ||
    lineMay(line, "user") ||
    (lineMay(line, "toolResult") && [...checkIds].some((id) => line.includes(id)));
  if (head && !wanted) return { type: head.type, id: head.id, parentId: head.parentId };
  let v: unknown;
  try {
    v = JSON.parse(line);
  } catch {
    return null;
  }
  if (!isRecord(v) || typeof v.type !== "string") return null;
  const e: ScanEntry = { type: v.type };
  if (typeof v.id === "string") e.id = v.id;
  if (typeof v.parentId === "string" || v.parentId === null) e.parentId = v.parentId as string | null;
  const at = timeOf(v.timestamp);
  if (at !== undefined) e.at = at;
  const h = toHEntry(v);
  if (h?.kind === "state" && h.key === WORKTREES_ENTRY_TYPE) Object.assign(e, { customType: h.key, data: h.data });
  if (h?.kind === "note" && !h.inMessage && h.noteType === WORKTREE_MERGE_MESSAGE) {
    const d = normalizeMergeDetails(h.details);
    if (d) e.merge = { path: d.path, branch: d.branch, target: d.target, sha: d.sha, commits: d.commits, added: d.added, removed: d.removed, fastForward: d.fastForward };
  }
  if (h?.kind === "assistant") {
    // The closing spec lines go BEFORE the tail is kept, so a long one never crowds out the body;
    // a Deferred: line rides after the tail for the follow-up check's cue.
    const text = textOf(h.blocks);
    const body = replyBody(text);
    const kept = body.length > REPLY_KEEP ? body.slice(-REPLY_KEEP) : body;
    const deferred = body.length < text.trimEnd().length ? deferredOf(text.slice(body.length)) : undefined;
    // A fresh copy: a slice (and a template over one) can be a view that keeps the whole reply alive,
    // and the scan keeps this for every reply of the session for as long as the server runs.
    const tail = deferred ? `${kept}\n${deferred.slice(0, DEFERRED_KEEP)}` : kept;
    e.reply = { stop: h.stop === "stop", text: JSON.parse(JSON.stringify(tail)) as string };
    if (e.at === undefined) e.at = timeOf(h.sentAt);
    const calls: string[] = [];
    for (const b of h.blocks) {
      if (b.type !== "toolCall" || typeof b.id !== "string" || b.name !== "bash") continue;
      const cmd = isRecord(b.arguments) && typeof b.arguments.command === "string" ? b.arguments.command : "";
      if (CHECK_RE.test(cmd)) {
        calls.push(b.id);
        const cd = checkFolderOf(cmd);
        const kinds = checkKindsOf(cmd);
        callKinds.set(b.id, { kind: kinds[0]!, kinds, ...(cd !== undefined ? { cd } : {}) });
        if (callKinds.size > 5000) callKinds.delete(callKinds.keys().next().value!);
      }
    }
    if (calls.length) {
      e.checkCalls = calls;
      for (const c of calls) checkIds.add(c);
    }
  } else if (h?.kind === "tool-result" && typeof h.callId === "string" && checkIds.has(h.callId)) {
    const tail = textOf(h.blocks).slice(-4000);
    const ok = !checkFailed(h.isError === true, tail);
    // A failed run keeps what it names (a few words, a fresh copy: never a slice of the output).
    const call = callKinds.get(h.callId);
    e.check = { toolCallId: h.callId, ok, ...(call ? { kind: call.kind, ...(call.kinds.length > 1 ? { kinds: call.kinds } : {}) } : {}), ...(call && call.cd !== undefined ? { cd: call.cd } : {}), ...(ok ? {} : (JSON.parse(JSON.stringify(checkFailureOf(tail))) as ReturnType<typeof checkFailureOf>)) };
  } else if (h?.kind === "user") {
    const text = textOf(h.blocks);
    // A merge queue batch's turn reads as a prompt (§chat.merge-queue/requests): its reply is the latest.
    if (parseWakeNudge(text) === null && !isLinkMessage(text) && (!isTopicBatch(text) || isMergeQueueBatch(text))) e.userPrompt = true;
  }
  return e;
}

/** The facts of a branch (root first). */
export function factsOf(branch: readonly ScanEntry[]): FileFacts {
  const view = stateViewOf(branch);
  const set = view.latest(WORKTREES)?.data;
  const merges: MergeCard[] = [];
  let lastCheck: FileFacts["lastCheck"];
  const byKind = new Map<string, LastCheck & { cd?: string | null }>();
  let lastReply: FileFacts["lastReply"];
  const replies: NonNullable<FileFacts["replies"]> = [];
  for (const e of branch) {
    if (e.merge && e.id) merges.push({ ...e.merge, id: e.id, at: e.at ?? 0 });
    if (e.reply?.stop && e.id) {
      const reply = { id: e.id, at: e.at ?? 0, text: e.reply.text };
      lastReply = reply;
      replies.push(reply);
      if (replies.length > REPLIES_KEPT) replies.shift();
      for (const c of merges) c.reply ??= reply;
    }
    if (e.userPrompt) lastReply = undefined;
    if (e.check) {
      // Its kind is the command's, and it is named by it (a7): a combined command (`typecheck && test`) counts for each
      // kind it runs; a failed one fails the kind its output names, when the command runs it (filedKindsOf).
      const kinds = e.check.kinds?.length ? e.check.kinds : [e.check.kind ?? e.check.what ?? "check run"];
      for (const f of filedKindsOf(kinds, e.check.ok, e.check.what)) {
        lastCheck = { at: e.at ?? 0, ok: f.ok, what: f.kind, ...(e.check.failed ? { failed: e.check.failed } : {}), kind: f.kind };
        // Newest per kind and folder: a run in one worktree never replaces another's (placed per tree at read).
        const key = `${f.kind}\0${e.check.cd === undefined ? "" : e.check.cd === null ? "\0" : e.check.cd}`;
        byKind.delete(key);
        byKind.set(key, { ...lastCheck, ...(e.check.cd !== undefined ? { cd: e.check.cd } : {}) });
      }
    }
  }
  return { trees: set?.trees ?? [], merges, ...(lastCheck ? { lastCheck, checks: [...byKind.values()] } : {}), ...(lastReply ? { lastReply } : {}), ...(replies.length ? { replies } : {}) };
}

/** How far a file's read got (the marker search, then its compact entries). */
export interface ReadinessScan {
  size: number;
  found: boolean;
  entries?: ScanEntry[];
  checkIds?: Set<string>;
}
/** A scan's hash of the file's first `size` bytes: what lets a grown file carry on from it. */
const scanDigests = new WeakMap<ReadinessScan, string>();

/** The same bytes the session list's one read looks for (session-scan.ts), so its answer stands for this search. */
const MARKER = READINESS_MARKER;
const CHUNK = 256 * 1024;

async function hasMarker(path: string, from: number, size: number): Promise<boolean> {
  const fh = await open(path, "r");
  try {
    let pos = Math.max(0, from - MARKER.length);
    const buf = Buffer.alloc(CHUNK + MARKER.length);
    while (pos < size) {
      const want = Math.min(buf.length, size - pos);
      const { bytesRead } = await fh.read(buf, 0, want, pos);
      if (bytesRead <= 0) return false;
      if (buf.subarray(0, bytesRead).includes(MARKER)) return true;
      // The end, or a file that shrank since its size was read: a short read makes no progress.
      if (pos + bytesRead >= size || bytesRead < want) return false;
      pos += bytesRead - MARKER.length;
    }
    return false;
  } finally {
    await fh.close();
  }
}

/** Feed the file's bytes from `from` up to `to` into `hash`; false when the file ended before `to`. */
async function hashBytes(hash: Hash, path: string, from: number, to: number): Promise<boolean> {
  const fh = await open(path, "r");
  try {
    const buf = Buffer.alloc(CHUNK);
    let pos = from;
    while (pos < to) {
      const { bytesRead } = await fh.read(buf, 0, Math.min(CHUNK, to - pos), pos);
      if (bytesRead <= 0) return false;
      readinessScanWork.hashed += bytesRead;
      hash.update(buf.subarray(0, bytesRead));
      pos += bytesRead;
    }
    return true;
  } finally {
    await fh.close();
  }
}

/** Tests: lines scanned; marker searches made, and those answered from the session list's read instead. */
export const readinessScanWork = { lines: 0, searches: 0, hinted: 0, reads: 0, hashed: 0, restored: 0 };

/**
 * The session list's answer to the marker search (sessions-index.ts registers it): its one read of each file looks
 * for the same bytes (session-scan.ts READINESS_MARKER), and the list keeps the answer with the file's size and
 * mtime, saved across a restart. undefined: the list holds none for the file.
 */
export const readinessMarkers: { lookup: (path: string) => { size: number; mtimeMs: number; found: boolean } | undefined } = { lookup: () => undefined };

/** Whether [0, size) of the file holds the marker, from the list's answer when it was made for the file as it is now
    (the same size and mtime); null when it can't say. */
async function listedMarker(path: string, size: number): Promise<boolean | null> {
  const hint = readinessMarkers.lookup(path);
  if (!hint || hint.size !== size) return null;
  const st = await stat(path).catch(() => null);
  return st && st.size === hint.size && st.mtimeMs === hint.mtimeMs ? hint.found : null;
}

/**
 * A session file's readiness facts, read incrementally like the align read (server/align-state.ts):
 * a file that never wrote a `worktrees` entry is only searched for the marker; once one is seen,
 * its entries are kept compact and only lines appended since are parsed, when a hash of the bytes
 * already read proves them the same (`unchanged`: the caller knows the file hasn't moved). A rewrite
 * in place reads the file again from its start, however it grew. Never throws.
 */
export async function readReadinessScan(path: string, size: number, prev: ReadinessScan | null, unchanged = false): Promise<{ scan: ReadinessScan; facts: FileFacts | null }> {
  readinessScanWork.reads++;
  try {
    const grown = prev !== null && size >= prev.size;
    if (!(grown && prev.found)) {
      // The list's read of this very file answers it (the same size and mtime): no search of the file. Else searched as
      // before: from the start, or from where the last search stopped while the file only grew.
      const listed = await listedMarker(path, size);
      if (listed === null) readinessScanWork.searches++;
      else readinessScanWork.hinted++;
      const found = listed ?? (await hasMarker(path, grown ? prev.size : 0, size));
      if (!found) return { scan: { size, found: false }, facts: null };
    }
    // Carried on from a copy of the last read while it still ends at a line start and its bytes are the
    // same; else read again from the beginning, with no check ids carried.
    let hash = createHash("sha256");
    const digest = prev ? scanDigests.get(prev) : undefined;
    const same = async (p: ReadinessScan) => unchanged || (digest !== undefined && (await hashBytes(hash, path, 0, p.size)) && hash.copy().digest("hex") === digest);
    const resume = grown && prev.found && prev.entries && prev.checkIds && (await atLineStart(path, prev.size)) && (await same(prev));
    if (!resume) hash = createHash("sha256");
    const checkIds = new Set(resume ? prev.checkIds : []);
    const scan = new BranchScan<ScanEntry>((line) => {
      readinessScanWork.lines++;
      return scanLine(line, checkIds);
    });
    if (resume) {
      scan.size = prev.size;
      scan.items = [...prev.entries!];
    }
    await scan.grow(path, size);
    const kept = resume && scan.size === prev.size && unchanged ? digest : (await hashBytes(hash, path, resume && !unchanged ? prev.size : 0, scan.size)) ? hash.digest("hex") : undefined;
    const out: ReadinessScan = { size: scan.size, found: true, entries: scan.items, checkIds };
    if (kept) scanDigests.set(out, kept);
    return { scan: out, facts: factsOf(scan.branch()) };
  } catch {
    return { scan: { size, found: false }, facts: null };
  }
}

// --- git --------------------------------------------------------------------------------------

/** This server process's start: a merge after it isn't running here yet. */
export const PROCESS_START_MS = Date.now() - process.uptime() * 1000;

export interface ReviewRecord {
  /** The drafts in a worktree whose work needs its review before the chat at that file may mark it done, but for those `named`. */
  draftsToReview(chatPath: string | undefined, root: string, named?: readonly Covered[]): Promise<ReviewAsked>;
  prepareMark(o: { root: string; branch: string; commit: string; by: LedgerCaller; drafts: string[] }): Promise<{ id: string; counts: MarkCounts; covers: Covered[] } | { refused: string }>;
  /** What the review of these drafts still lacks, or `why` nobody can say. */
  reviewOwed(o: { root: string; by: LedgerCaller; drafts: readonly string[] }): Promise<{ owed?: string; why?: string }>;
  completeMark(id: string): Promise<boolean>;
  undoMark(id: string, why: "taken-back" | "new-commit" | "promise-changed" | "undone"): Promise<unknown>;
  openMarks(): Promise<{ id: string }[]>;
  markOf(id: string): Promise<{ state: "prepared" | "complete" | "undone"; changed: string[] } | LedgerUnread | null>;
}

export interface ReadinessDeps {
  insights: Pick<WorktreeInsights, "treeStatus"> & Partial<Pick<WorktreeInsights, "pushed" | "dirtyLifetime" | "forget">>;
  git: GitRunner;
  /** The folder this server's code runs from (its checkout). */
  serverDir: string;
  processStart: number;
  now: () => number;
  /** The one follow-up check per merge; absent = never asked. */
  followUps?: MergeFollowUps;
  /** Whether a session counts as a terminal one for the privacy gate. */
  terminal?: (s: SessionSummary) => boolean;
  /** The attention answer for the session's last classified reply. */
  asksUser?: (sessionId: string) => { turnId: string; asks: boolean } | undefined;
  /** A gone folder's branch, read from `dirs` (§chat.worktrees/readiness). */
  gone: (t: TrackedWorktree, dirs: readonly string[]) => Promise<GoneState>;
  /** What a tree's readiness rests on besides the session, read without Git (WorktreeInsights.quietStamp):
      "gone" for a missing folder, null when it can't be read. */
  treeStamp?: (dir: string, together?: Map<string, unknown>) => string | null;
  /** A gone tree's stamp is read from the folders its answer looks in (goneStamp); absent or false: a gone tree can't be
      pinned, and its session keeps the 20 s cadence. */
  goneStamps?: boolean;
  /** A served tree's conflict with its target, at `head`, is one the merge queue's regenerate step settles: every
      conflicted file (spec drafts aside) is one the target's definition regenerates (merge-queue/regenerate.ts). Such a
      tree reads as not conflicting (§app.merge-queue/regenerate). Absent: every conflict counts. */
  conflictSettles?: (dir: string, head: string) => Promise<boolean>;
  /** A served tree's branch at `head` that changes the project's setup without a passing dry run of that commit: why it
      can't land yet (server/merge-queue/setup-branch.ts); null when it isn't a setup branch or its trial passed. */
  setupUntried?: (dir: string, head: string) => Promise<string | null>;
  /** The promises a branch's changed files carry, as Land's confirm says them (§chat.composer/land-confirm): those a
      kept check no longer covers, and those with no kept check at all. Absent: read from the spec (server/spec-freshness). */
  specFreshness?: (dir: string, head: string, base?: string) => Promise<SpecFreshness | undefined>;
  /** A served tree's setup branch: its dry run state at `head` (never an older commit's), with Fix on a failure;
      null when it isn't a setup branch (server/merge-queue/queue.ts dryRunOf). */
  dryRunAt?: (dir: string, branch: string, head: string, session?: string) => Promise<import("../shared/merge-queue").BranchDryRun | null>;
  /** The commit a branch was at when (ms) a check ran: its newest commit made by then; null when Git can't tell. */
  commitAt?: (dir: string, at: number) => Promise<string | null>;
  /** A passing dry run or merge queue run of a later commit of `branch` than `commit` (newer evidence than a check
      run at `commit`, §chat.worktrees/newest-commit). */
  passedAfter?: (dir: string, branch: string, commit: string, kind: string) => Promise<boolean>;
  /** The Git inputs a tree's readiness reads, as stat stamps (worktrees.ts gitInputsStamp): the
      session feed's readiness watch compares them (checkReadinessInputs). `together`: one pass's shared reads. */
  inputsStamp?: (dir: string, baseBranch?: string, together?: Map<string, unknown>) => string | null;
  /** How many commits of real work a branch has past `from` up to `to` (its first-parent line, merges not counted, so
      a catch-up merge of its target is none); null when `from` isn't on `to`'s history (rewritten) or git can't say. A
      mark holds across a head reached with none (§chat.worktrees/ready-to-land). Absent: asked of `git`. */
  realWorkSince?: (dir: string, from: string, to: string) => Promise<number | null>;
  /** The spec drafts a tree holds not promoted, by name: neither official in the tree nor carrying a receipt of a
      landing that is on its target (spec-drafts-state draftsLeft). */
  drafts: (dir: string) => Promise<string[] | undefined> | string[] | undefined;
  /** A merged tree read again (each reading; throttled and deduped by the callee): its landed spec drafts are settled,
      set aside on the branch once its folder is at rest, put back when a catch-up deleted them (server/settle-drafts.ts,
      al_1 a15). Absent: nothing is settled. */
  settleDrafts?: (dir: string) => void;
  /** The user approved exactly this commit, and it is in line, waiting or landed: the queue's now, so no note to fix it
      (§chat.worktrees/ready-to-land). */
  approvedAt?: (path: string, branch: string, head: string) => boolean;
  /** The drafts' hash (spec-drafts-state draftsHash): Sova's try of the drafts runs once per head and hash. */
  draftsHash?: (dir: string) => DraftsHash | undefined;
  /** Sova's try of a tree's drafts at a head and drafts hash, the way the landing will (§chat.worktrees/ready-to-land):
      the answer once known, else "pending" (it is started, and `done` runs when it has answered). `again`: a new try,
      whatever is known already. */
  docsPreview?: (dir: string, head: string, hash: string, done: () => void, again?: true) => DocsPreview | "pending";
  /** The chats' done marks, and the once-per-commit notes. */
  landing: LandingStore;
  /** The reviews a mark waits for, and the mark in the work's own record (§tools.spec-agreed/check). */
  review: ReviewRecord;
  /** A served tree read Ready to land at a commit (each reading; the listener dedupes): the merge queue writes its
      branch summary (server/merge-queue/branch-summaries.ts). Absent: nothing is told. */
  readyToLand?: (t: { path: string; branch: string; commit: string }) => void;
  /** A tree the merge queue doesn't serve (its queue off or not set up, or no project at all) read finished at a
      commit, as Ready to land would read it there (each reading; the listener dedupes and asks whether the repo is a
      listed project): its branch summary is written all the same (al_1 q5). Absent: nothing is told. */
  finishedAt?: (t: { path: string; branch: string; commit: string }) => void;
  /** A served tree read with its chat idle (each reading; the listener dedupes): the merge queue's summaries sweep
      looks at its project again (server/merge-queue/summary-sweep.ts). Absent: nothing is told. */
  treeIdle?: (t: { path: string; branch: string; commit?: string; dirty?: boolean }) => void;
  /** Sova's message to a session (the specs nudge); absent: never sent. */
  nudge?: (sessionPath: string, text: string, info?: { kind?: string; branch?: string; place?: string }) => Promise<unknown>;
  /** The branches the merge queue landed for a chat (its Landed cards), by session id. */
  queueLandings?: (sessionId: string) => QueueLandingFacts[];
  /** Whether the merge queue serves a tree's repo (server/merge-queue/served.ts: on the Projects list and its merge
      setup done). Ready to land, Landing specs, the specs nudge and the blocked note are only for those; every
      other repo merges plainly (§chat.worktrees/ready-to-land). Absent: every repo is served (tests). */
  served?: (dir: string) => Promise<boolean>;
  /** Whether the checks of the merge queue serving a tree's repo run tests (served.ts ServedRule.servedWithTests, set by
      merge-queue/wire.ts): there the chat's own check reading is a caution, never a hold (al_1 q1). Absent: they do. */
  queueTests?: (dir: string) => Promise<boolean>;
  /** Git's "already merged" answer for an active tree (worktrees-state.ts mergedInto, the Session tab's own). */
  mergedInto?: (t: TrackedWorktree) => Promise<SessionBranchRow["mergedInto"] | undefined>;
  /** The refs a tree's "already merged" answer rests on, as stat stamps (worktrees.ts gitRefsStamp); absent or null:
      nothing pins it, git is asked each time. */
  refsStamp?: (dir: string, refs: readonly string[]) => string | null;
  /** A branch's queue fields as the Session tab reads them, cut for the list, with the root its entry joins by
      (merge-queue/wire.ts branchQueueFields). Absent: none. */
  branchFields?: (path: string, branch: string) => Promise<{ root?: string; fields: Pick<SessionBranchRow, "queue" | "mergeServed" | "mergeProject"> }>;
  /** A branch's place, read as a list row may (wire.ts branchPlaceRead). Absent: none. */
  branchPlace?: (path: string) => Promise<SessionBranchRow["place"]>;
  /** A branch's entry in its queue's newest view, read at listing time (wire.ts branchQueueNow): null when no view
      of that queue is known yet. Absent: the background read's answer stands. */
  queueNow?: (root: string, branch: string) => SessionBranchQueue | undefined | null;
  /** A queue's project facts in its newest view, read at listing time (wire.ts branchProjectNow): null when no view
      of that queue is known yet. Absent: the background read's answer stands. */
  projectNow?: (root: string) => SessionBranchRow["mergeProject"] | null;
  /** When a branch's newest queue entry was approved, read at listing time (wire.ts branchQueueBegan), ms epoch. */
  queueBegan?: (root: string, branch: string) => number | undefined;
  /** The installed extensions asked about finished branches, in the list's order (§app.extensions/ready-ask). What they
      say is lines beside the branch's word and never part of any reading here. Absent: none. */
  readyAskers?: () => ReadyAsker[];
  /** Ask them about a branch at the commit its mark holds at: all of them, for one just marked, or those a reading found
      no answer from (`missing`). Never awaited. */
  askReady?: (t: MarkedTree, commit: string, missing?: readonly string[]) => void;
  /** Tell a chat's agent of a failed answer, once, without starting a turn (where no queue serves the repo). */
  quietNote?: (sessionId: string, text: string, of: { ext: string; path: string; commit: string }) => void;
  /** The session's last classified reply, while it asks for a go-ahead not yet noted queued or landed
      (signals-store.ts isGoAsk): the only reply whose head commit is ever looked up. */
  goAsk?: (sessionId: string) => { turnId: string; replyAt: number } | undefined;
}

let wireMod: typeof import("./merge-queue/wire") | null = null;
let wireAsked = false;
/** The queue's Landed cards of a chat, as the follow-up check reads them; [] until the queue's module is loaded. */
function queueLandingsHere(sessionId: string): QueueLandingFacts[] {
  if (!wireMod && !wireAsked) {
    wireAsked = true;
    void import("./merge-queue/wire").then((m) => (wireMod = m)).catch(() => {});
  }
  return (wireMod?.mergeCardsOf(sessionId) ?? []).flatMap((c) => {
    if (!c.landed) return [];
    const approved = [...c.revisions].reverse().find((r) => r.kind === "approved");
    const at = Date.parse(c.landed.at) || 0;
    return [{ id: c.id, at, approvedAt: approved ? Date.parse(approved.at) || at : at, branch: c.branch, target: c.target, commits: c.stats?.commits ?? 0, added: c.stats?.added ?? 0, removed: c.stats?.removed ?? 0 }];
  });
}

/** wire.ts once loaded (queueLandingsHere starts the load): the listing's join never waits on an import. */
function loadWire(): typeof import("./merge-queue/wire") | null {
  if (!wireMod && !wireAsked) {
    wireAsked = true;
    void import("./merge-queue/wire").then((m) => (wireMod = m)).catch(() => {});
  }
  return wireMod;
}

const defaultDeps = (): ReadinessDeps => ({
  insights: worktreeInsights,
  git: execGit,
  serverDir: dirname(fileURLToPath(import.meta.url)),
  processStart: PROCESS_START_MS,
  now: Date.now,
  asksUser: (id) => asksUserOf(id),
  gone: (t, dirs) => goneTreeState(t, dirs),
  treeStamp: (dir, together) => worktreeInsights.quietStamp(dir, together),
  goneStamps: true,
  inputsStamp: gitInputsStamp,
  drafts: (dir) => draftsLeft(dir, ancestorVia(execGit), draftProofVia(execGit, queueTargetOfTree), queueTargetOfTree),
  specFreshness: (dir, head, base) => specFreshnessOf(dir, head, base),
  approvedAt: (path, branch, head) => {
    const root = linkedCheckoutOf(path);
    return !!root && !!queueReadingAt(root)?.approvedAt(branch, head);
  },
  draftsHash,
  docsPreview: previewDocs,
  settleDrafts: (dir) => settleDraftsSoon(dir),
  landing: fileLandingStore(),
  // Loaded when asked: they read chats through modules that read this one.
  review: {
    draftsToReview: async (...a) => (await import("./spec-review-needed")).draftsToReview(...a),
    prepareMark: async (o) => (await import("./spec-work/index")).prepareMark(o),
    reviewOwed: async (o) => (await import("./spec-work/index")).reviewOwed(o),
    completeMark: async (id) => (await import("./spec-work/index")).completeMark(id),
    undoMark: async (id, why) => (await import("./spec-work/index")).undoMark(id, why),
    openMarks: async () => (await import("./spec-work/index")).openMarks(),
    markOf: async (id) => (await import("./spec-work/index")).markOf(id),
  },
  // A marked wake, as the merge queue's own (server/merge-queue/wake.ts): never read as the user's word.
  // A request on the merge queue's chat queue in the chat (§chat.merge-queue/requests).
  nudge: async (path, text, info) => (await import("./merge-queue/wake")).sendQueueWake(path, text, undefined, info),
  queueLandings: (sessionId) => queueLandingsHere(sessionId),
  served: servedReader(
    async (dir) => {
      const linked = linkedCheckoutOf(dir);
      if (linked) return linked;
      const { projectOf } = await import("./project-root");
      const p = await projectOf(dir).catch(() => null);
      return p?.state === "ok" && p.git ? p.root : null;
    },
    async (root) => (await import("./merge-queue/served")).servedByQueue(root),
  ),
  mergedInto: async (t) => (await import("./worktrees-state")).mergedInto(t, Date.now(), true),
  conflictSettles: (dir, head) => conflictSettlesAt(dir, head),
  refsStamp: gitRefsStamp,
  branchFields: async (path, branch) => (await import("./merge-queue/wire")).branchQueueFields(path, branch),
  branchPlace: async (path) => (await import("./merge-queue/wire")).branchPlaceRead(path),
  queueNow: (root, branch) => {
    const w = loadWire();
    return w ? w.branchQueueNow(root, branch) : null;
  },
  projectNow: (root) => loadWire()?.branchProjectNow(root) ?? null,
  queueBegan: (root, branch) => loadWire()?.branchQueueBegan(root, branch),
  goAsk: (id) => {
    const t = readSignals().sessions[id];
    return t && !t.settled && isGoAsk(t) ? { turnId: t.turnId, replyAt: t.replyAt } : undefined;
  },
});

/** Kept answers of conflictSettlesAt, per main checkout, target head and branch head (each is settled for those). */
const settlesKept = new Map<string, Promise<boolean>>();
const SETTLES_KEPT_MAX = 500;

/** Whether a linked worktree's conflict with its queue's target, at `head`, is one the regenerate step settles: read
    from the target's own definition and one `git merge-tree` in the main checkout (merge-queue/regenerate.ts). */
async function conflictSettlesAt(dir: string, head: string): Promise<boolean> {
  const root = linkedCheckoutOf(dir);
  const target = root ? queueTargetOfTree(dir) : null;
  if (!root || !target) return false;
  const oid = await execGit(["rev-parse", "--verify", "-q", `refs/heads/${target}^{commit}`], { cwd: root });
  if (oid.code !== 0) return false;
  const at = oid.stdout.trim();
  const key = `${root}\0${at}\0${head}`;
  let kept = settlesKept.get(key);
  if (!kept) {
    kept = (async () => {
      const text = await execGit(["show", `${at}:.sova/project.json`], { cwd: root });
      if (text.code !== 0) return false;
      const { parseDefinition } = await import("../shared/project-contract");
      let def: import("../shared/project-contract").ProjectDef;
      try {
        def = parseDefinition(text.stdout);
      } catch {
        return false;
      }
      if (!def.merge?.regenerate) return false;
      const { regenerableBetween } = await import("./merge-queue/regenerate");
      return !!(await regenerableBetween(root, def, at, head).catch(() => null));
    })();
    if (settlesKept.size >= SETTLES_KEPT_MAX) settlesKept.delete(settlesKept.keys().next().value!);
    settlesKept.set(key, kept);
  }
  return kept;
}

/** How long one repository's served answer stands: the served rule keeps its merge setup this long, and Ready to land
    reads at most every READINESS_TTL_MS whatever this says. */
export const SERVED_TTL_MS = 2000;

/** The merge queue's served rule, asked once per repository however many of its trees a readiness pass reads, and
    never twice at once: the rule walks the Projects list on every call. A rejection isn't kept. */
/** Every servedReader's kept answers, so a flip of a queue's switch (forgetServedReads) drops them at once. */
const servedKept = new Set<Map<string, unknown>>();

/** Forget every kept served answer (a merge queue was switched on or off: wire.ts queueSwitched). */
export function forgetServedReads(): void {
  for (const m of servedKept) m.clear();
}

export function servedReader(rootOf: (dir: string) => Promise<string | null>, servedAt: (root: string) => Promise<boolean>, now: () => number = Date.now): (dir: string) => Promise<boolean> {
  const kept = new Map<string, { at: number; value: Promise<boolean> }>();
  servedKept.add(kept);
  return async (dir) => {
    const root = await rootOf(dir);
    if (!root) return false;
    const hit = kept.get(root);
    if (hit && now() - hit.at < SERVED_TTL_MS) return hit.value;
    const value = servedAt(root);
    kept.set(root, { at: now(), value });
    value.catch(() => kept.delete(root));
    return value;
  };
}

/**
 * The row's Remove, offered only where retirement is off for the install, or switched off (./cleanup-switch.ts): whether
 * it is, and whether its confirm says the branch stays.
 */
export async function removeFieldsOf(path: string, gate = removeGate(), keepsBranch?: (path: string) => Promise<boolean>): Promise<{ removable?: true; removeKeepsBranch?: true }> {
  if (!removeOffered("nothing", gate)) return {};
  // A setting that can't be read keeps the branch, as a removal would read it.
  const keeps = await (keepsBranch ?? (await import("./worktree-retire")).keepsBranchAt)(path).catch(() => true);
  return { removable: true, ...(keeps ? { removeKeepsBranch: true as const } : {}) };
}

const readinessListeners = new Set<(sessionPath: string) => void>();
/** Told when a chat's readiness reading changes (one of the wake-ups of §chat.worktrees/retirement). → unsubscribe. */
export function onReadinessMoved(fn: (sessionPath: string) => void): () => void {
  readinessListeners.add(fn);
  return () => readinessListeners.delete(fn);
}

/** Per session file, the served branches with work its latest reply tells the user to land without its mark (q5). */
const remindBySession = new Map<string, { path: string; branch: string; commit: string }[]>();
/** A served branch its chat marked done that something of its own still holds (al_1 q3), and whether the chat's latest
    reply tells the user to land it. */
interface HeldMark {
  path: string;
  branch: string;
  commit: string;
  blockers: LandingBlocker[];
  replied?: true;
}
/** Per session file, its marked, held branches as the last reading saw them. */
const heldBySession = new Map<string, HeldMark[]>();

/** An extension's failed answer on a marked branch, as the last reading of its chat saw it (§app.extensions/ready-ask). */
interface FailedAnswer {
  path: string;
  branch: string;
  commit: string;
  ext: string;
  title: string;
  summary: string;
  served: boolean;
}
const failedBySession = new Map<string, FailedAnswer[]>();

let deps: ReadinessDeps = defaultDeps();

/** The extensions asked about finished branches; none when they can't be read. */
function readyAskers(): ReadyAsker[] {
  try {
    return deps.readyAskers?.() ?? [];
  } catch (err) {
    console.warn(`[readiness] extensions asked about finished branches: ${(err as Error).message}`);
    return [];
  }
}

/** The commit a branch's own work starts from: where it leaves its base branch, else the commit it was made at. */
async function workStart(path: string, head: string, base: string | undefined, madeAt?: string): Promise<string | undefined> {
  if (base) {
    const r = await deps.git(["merge-base", head, base], { cwd: path }).catch(() => null);
    if (r?.code === 0 && r.stdout.trim()) return r.stdout.trim();
  }
  return madeAt;
}

/** Hand a marked branch to the extensions asked about it. Never awaited, never throws. */
function askAbout(t: MarkedTree, commit: string, missing?: readonly string[]): void {
  try {
    deps.askReady?.(t, commit, missing);
  } catch (err) {
    console.warn(`[readiness] asking about ${t.path}: ${(err as Error).message}`);
  }
}
/** Trees being marked now, by session and path: the mark asks about them itself once it is kept. */

/** Whether a mark made at `at` holds at `head`: the same commit, or one reached with no commit of real work. */
const markHoldsAt = async (dir: string, at: string, head: string): Promise<boolean> => at === head || (await realWorkPast(dir, at, head)) === 0;

/**
 * A branch its chat marked done, at the head its mark holds at, read now from the kept mark and git: so it answers right
 * after a start, before any chat was read. undefined: no mark, one that no longer holds, landed, or not readable.
 */
export async function markedBranch(t: MarkedTree): Promise<FinishedBranch | undefined> {
  const { mark } = await markStanding(t.session, t.path, undefined, false);
  if (!mark || !existsSync(join(t.path, ".git"))) return undefined;
  const st = await deps.insights.treeStatus(t.path).catch(() => null);
  if (!st?.exists || !st.head || (st.merged !== undefined && st.merged !== "no")) return undefined;
  if (!(await markHoldsAt(t.path, mark.commit, st.head))) return undefined;
  const base = await workStart(t.path, st.head, st.base, t.madeAt);
  return base ? { session: t.session, path: t.path, project: projectOfCheckout(t.path), branch: st.branch ?? mark.branch, commit: st.head, base } : undefined;
}

/** What extensions say of finished branches changed (an answer, or which of them are on): the chats whose rows show it
    are read again, `sessionId`'s or every one with a mark. */
export function rereadMarked(sessionId?: string): void {
  const marked = sessionId === undefined ? new Set(deps.landing.marks().map((m) => m.sessionId)) : new Set([sessionId]);
  // A chat in its first reading isn't in `cache` yet, and may have read the marks already.
  const rows = new Map([...cache].map(([path, c]) => [path, c.row] as const).concat([...active].map(([path, a]) => [path, a.row] as const)));
  for (const [path, row] of rows) if (marked.has(row.id)) answered.add(path);
  if (answered.size) void drain();
}

/** Each (from, to) pair's real-work count: commits never change, so an answer stands for good (bounded). */
const realWorkSeen = new Map<string, number | null>();
async function realWorkPast(dir: string, from: string, to: string): Promise<number | null> {
  if (from === to) return 0;
  const key = `${from}..${to}`;
  if (realWorkSeen.has(key)) return realWorkSeen.get(key)!;
  let n: number | null;
  if (deps.realWorkSince) n = await deps.realWorkSince(dir, from, to).catch(() => null);
  else {
    const anc = await deps.git(["merge-base", "--is-ancestor", from, to], { cwd: dir }).catch(() => ({ code: 2, stdout: "", stderr: "" }));
    if (anc.code !== 0) n = null;
    else {
      const r = await deps.git(["rev-list", "--count", "--first-parent", "--no-merges", to, `^${from}`], { cwd: dir }).catch(() => ({ code: 2, stdout: "", stderr: "" }));
      n = r.code === 0 ? Number(r.stdout.trim()) || 0 : null;
    }
  }
  // An answer git couldn't give isn't kept: the next read asks again.
  if (n !== null || deps.realWorkSince) {
    realWorkSeen.set(key, n);
    if (realWorkSeen.size > 5000) realWorkSeen.delete(realWorkSeen.keys().next().value!);
  }
  return n;
}

/** The tracked tree a check run belongs to (§chat.worktrees/newest-commit): the deepest tracked worktree holding the
    folder it ran in (its leading `cd`, else the chat's folder); null when none does or the folder can't be read. */
export function placeOfCheck(cd: string | null | undefined, cwd: string, trees: readonly string[], home = process.env.HOME ?? ""): string | null {
  if (cd === null) return null;
  let dir = cwd;
  if (cd !== undefined) {
    if (cd === "~" || cd.startsWith("~/")) {
      if (!home) return null;
      dir = resolvePath(home, cd.slice(2));
    } else dir = isAbsolute(cd) ? resolvePath(cd) : resolvePath(cwd, cd);
  }
  const at = canonical(dir);
  let best: string | null = null;
  for (const t of trees) if (isWithin(at, t) && (!best || t.length > best.length)) best = t;
  return best;
}

/** spec-drafts-state's ancestry question asked through a GitRunner. */
function ancestorVia(git: GitRunner): AncestorCheck {
  return async (commit, ref, cwd) => (await git(["merge-base", "--is-ancestor", commit, ref], { cwd }).catch(() => ({ code: 1 }))).code === 0;
}

/** The chats the merge queue starts itself (its merge thread and its review step) run as these profiles: they
    never own a branch, and their replies after a merge are about the queue's branches. */
/** Sova's own chats that never own a branch to land: the merge queue's, and the release chat (its release commit is
    queued by Sova itself). */
export const MERGE_QUEUE_PROFILES: readonly string[] = ["merge-thread", "merge-reviewer", "merge-reviewer-shell", "merge-reviewer-fix", "release-thread"];
const isMergeThread = (s: SessionSummary) => !!s.profile && MERGE_QUEUE_PROFILES.includes(s.profile.id);

/** index.ts wires the follow-up check and the privacy gate's terminal test; tests swap git. */
export function configureReadiness(over: Partial<ReadinessDeps>): void {
  deps = { ...deps, ...over };
}

let serverCheckout: Promise<{ top: string; branch: string } | null> | null = null;
function checkout(): Promise<{ top: string; branch: string } | null> {
  serverCheckout ??= (async () => {
    const top = await deps.git(["rev-parse", "--show-toplevel"], { cwd: deps.serverDir });
    const branch = await deps.git(["symbolic-ref", "--short", "-q", "HEAD"], { cwd: deps.serverDir });
    if (top.code !== 0 || branch.code !== 0) return null;
    return { top: top.stdout.trim(), branch: branch.stdout.trim() };
  })();
  return serverCheckout;
}

/** Per merge commit: did it change the server this process runs? Immutable once known. */
const restartBySha = new Map<string, boolean>();
async function mergeNeedsRestart(card: MergeCard): Promise<boolean> {
  if (card.at <= deps.processStart) return false;
  const known = restartBySha.get(card.sha);
  if (known !== undefined) return known;
  const co = await checkout();
  if (!co || co.branch !== card.target) return false;
  const inHead = await deps.git(["merge-base", "--is-ancestor", card.sha, "HEAD"], { cwd: co.top });
  if (inHead.code !== 0) return false;
  const from = card.fastForward ? `${card.sha}~${Math.max(1, card.commits)}` : `${card.sha}^1`;
  let diff = await deps.git(["diff", "--name-only", "--no-renames", from, card.sha], { cwd: co.top });
  if (diff.code !== 0) diff = await deps.git(["show", "--name-only", "--format=", card.sha], { cwd: co.top });
  if (diff.code !== 0) return false;
  const value = diff.stdout.split("\n").some((f) => needsRestart(f.trim()));
  restartBySha.set(card.sha, value);
  return value;
}

/** Whether the merge's commit is on the target's origin branch yet; undefined when unknown. */
async function mergePushed(card: MergeCard, cwd: string): Promise<boolean | undefined> {
  if (deps.insights.pushed) return deps.insights.pushed(cwd, card.target, card.sha);
  const ref = await deps.git(["rev-parse", "--verify", "-q", `refs/remotes/origin/${card.target}`], { cwd });
  if (ref.code !== 0) return undefined;
  const r = await deps.git(["merge-base", "--is-ancestor", card.sha, ref.stdout.trim()], { cwd });
  return r.code === 0 ? true : r.code === 1 ? false : undefined;
}

type TreeStatus = NonNullable<Awaited<ReturnType<ReadinessDeps["insights"]["treeStatus"]>>>;

/** Nothing of the branch is left to land (§chat.worktrees/nothing-left). */
const nothingLeftIn = (st: Pick<TreeStatus, "merged">): boolean => st.merged === "ancestor" || st.merged === "content" || st.merged === "catch-up";

/** A branch with no commit of its own, which ancestry alone would call merged: still at its base, or proved by its
    reflog to have only taken its target in (pi-config/extensions/worktrees/followed.ts, the one proof every reading
    shares). Reads the reflog only for a branch that moved and is in its target. */
async function isEmptyBranch(t: TrackedWorktree, st: Pick<TreeStatus, "head" | "branch" | "merged" | "base">): Promise<boolean> {
  if (!st.head) return false;
  if (st.head === t.base) return true;
  const commonDir = st.merged === "ancestor" ? commonDirOfTree(t.path) : undefined;
  if (!commonDir) return false;
  return onlyFollowed(gitRunOf(deps.git), { cwd: t.path, commonDir, branch: st.branch ?? t.branch, base: t.base, tip: st.head, targets: [t.baseBranch, st.base] }).catch(() => false);
}

async function treeFacts(t: TrackedWorktree, dirs: readonly string[]): Promise<TreeFacts> {
  const base = { path: t.path, branch: t.branch, tracked: t.status === "merged" ? ("merged" as const) : ("active" as const) };
  const st = await deps.insights.treeStatus(t.path).catch(() => null);
  if (!st || !st.exists || st.error && st.merged === undefined) {
    // Gone (not merely unreadable): what its branch came to decides (§chat.worktrees/readiness).
    // A folder with no `.git` left isn't a worktree: what a delete that stopped part way leaves counts as gone.
    if (!st?.exists && (!existsSync(t.path) || !existsSync(join(t.path, ".git")))) return { ...base, readable: false, gone: await goneWorkOf(t, dirs) };
    return { ...base, readable: false };
  }
  const merged = nothingLeftIn(st) && st.head !== undefined && !(await isEmptyBranch(t, st));
  return {
    ...base,
    branch: st.branch ?? t.branch,
    readable: true,
    merged,
    ...(st.dirty !== undefined ? { dirty: st.dirty } : {}),
    ...(st.ahead !== undefined ? { ahead: st.ahead } : {}),
    ...(st.dirtyCount !== undefined ? { dirtyCount: st.dirtyCount, dirtyFiles: st.dirtyFiles ?? [] } : {}),
    ...(st.base ? { base: st.base } : {}),
    ...(st.conflicts ? { conflicts: st.conflicts } : {}),
    ...(st.subjects ? { tempCommit: tempCommitOf(st.subjects) } : {}),
    ...(st.headAt ? { headAt: st.headAt } : {}),
    ...(st.head ? { head: st.head } : {}),
  };
}

/** Another session's file records this tree merged: that session's own record of the merge it
    made, which outlives the `git branch -d` of its clean-up (as far as readiness has read it). */
function mergedElsewhere(t: TrackedWorktree): boolean {
  for (const c of cache.values()) if (!excluded(c.row) && c.facts?.trees.some((o) => o.status === "merged" && o.path === t.path && o.branch === t.branch)) return true;
  return false;
}

/** What a gone folder's work came to (§chat.worktrees/readiness, removed): git or the ledger
    first, then another session's record of its merge. The pane asks the same (server/insights.ts). */
export async function goneWorkOf(t: TrackedWorktree, dirs: readonly string[]): Promise<GoneState> {
  return (await deps.gone(t, dirs).catch(() => null)) ?? (mergedElsewhere(t) ? "merged" : null);
}

/** A session's readiness now: git, the file's facts and the row. */
export function computeReadiness(s: SessionSummary, facts: FileFacts, publishChecks: () => boolean = () => true, fresh = false, marking?: BeingMarked): Promise<SessionReadiness | undefined> {
  return opTrack("computeReadiness", () => computeReadinessNow(s, facts, publishChecks, fresh, marking));
}

/** The mark a chat asks for, read as if it stood: it is kept only once the branch and its reviews allow it. */
interface BeingMarked { path: string; mark: DoneMark; weighed?: TreeLandingFacts }

/** What a reading weighed for one tree besides what it publishes: its own blockers and whether the queue serves it. */
export interface TreeLandingFacts {
  blockers?: LandingBlocker[];
  served: boolean;
  /** The chat's failing check reading, as a caution that holds nothing (al_1 q1). */
  caution?: string;
  head?: string;
  /** The branch it is weighed against. */
  base?: string;
  conflicts?: { base: string; files: number };
}

async function computeReadinessNow(s: SessionSummary, facts: FileFacts, publishChecks: () => boolean, fresh: boolean, marking?: BeingMarked): Promise<SessionReadiness | undefined> {
  const own = facts.trees.filter((t) => t.status !== "dropped" && t.session === s.id && !isMainCheckout(t.path));
  if (own.length === 0) {
    if (publishChecks()) { checksBySession.delete(s.path); remindBySession.delete(s.path); heldBySession.delete(s.path); failedBySession.delete(s.path); }
    return undefined;
  }
  const running = runningNow(s);
  const reply = facts.lastReply;
  // The chat's other work: a muted note on each row, never a blocker (§chat.worktrees/readiness).
  const workers = s.workers?.working ?? s.live?.workers?.working ?? 0;
  const openQuestions = s.align?.openQuestions ?? 0;
  const chat: WorktreeReadiness["chat"] | undefined = s.busy || s.activity?.state === "working" || workers || openQuestions ? { ...(openQuestions ? { openQuestions } : {}), ...(s.busy || s.activity?.state === "working" ? { running: true as const } : {}), ...(workers ? { workers } : {}) } : undefined;
  for (const t of own) deps.insights.dirtyLifetime?.(t.path, dirtyTtlFor(s, t.path, fresh));
  // Ready to land (§chat.worktrees/ready-to-land): never for the merge thread's own trees (a conflict's side worktree).
  const landingOn = !isMergeThread(s);
  const writes = publishChecks();
  const trees: WorktreeReadiness[] = [];
  const heads: Record<string, number> = {};
  const blockingByTree: Record<string, LastCheck> = {};
  const remind: { path: string; branch: string; commit: string }[] = [];
  const held: HeldMark[] = [];
  const askers = landingOn ? readyAskers() : [];
  const failed: FailedAnswer[] = [];
  // Each check run's tree, by the folder it ran in: every tracked tree places a run (an inherited one too), only the
  // chat's own are read here. A run no tree holds is unplaced and stands for every tree (§chat.worktrees/newest-commit).
  const placeable = facts.trees.filter((t) => t.status !== "dropped").map((t) => t.path);
  const runs = (facts.checks ?? (facts.lastCheck ? [facts.lastCheck] : [])).map((c: LastCheck & { cd?: string | null }) => ({ c, place: placeOfCheck(c.cd, s.cwd, placeable) }));
  for (const t of own) {
    let tf = await treeFacts(t, [s.cwd, ...own.map((o) => o.path).filter((p) => p !== t.path)]);
    if (tf.headAt) heads[t.path] = tf.headAt;
    // The branch's check runs: those that ran in its tree, and those Sova couldn't place; the newest of each kind
    // stands. A failing one keeps blocking until newer evidence: a newer run of the same kind here, or a passing dry
    // run or merge queue run of a later commit of the branch; commits alone prove nothing (§chat.worktrees/newest-commit).
    // Per kind: the newest run placed in this tree decides; a failing run Sova couldn't place blocks it until a newer
    // placed run of that kind here replaces it; a passing run it couldn't place clears nothing.
    const placedNewest = new Map<string, LastCheck>();
    const unplacedFail = new Map<string, LastCheck>();
    for (const { c, place } of runs) {
      if (place !== null && place !== t.path) continue;
      if (place === null && c.ok) continue;
      const kind = c.kind ?? c.what ?? "check run";
      const into = place === null ? unplacedFail : placedNewest;
      const prev = into.get(kind);
      if (prev && prev.at > c.at) continue;
      const { cd: _cd, ...run } = c;
      into.set(kind, { ...run, ...(place === null ? { unplaced: true as const } : {}) });
    }
    const byKind = new Map(placedNewest);
    for (const [kind, u] of unplacedFail) {
      const placed = byKind.get(kind);
      if (!placed || u.at > placed.at) byKind.set(kind, u);
    }
    const kinds = [...byKind.values()];
    let blocking: LastCheck | undefined;
    for (const c of kinds.filter((x) => !x.ok).sort((a, b) => b.at - a.at)) {
      const at = (await deps.commitAt?.(t.path, c.at).catch(() => null)) ?? undefined;
      const cleared = !!at && !!tf.head && at !== tf.head && !!tf.branch && !!(await deps.passedAfter?.(t.path, tf.branch, at, c.kind ?? c.what ?? "check run").catch(() => false));
      if (!cleared) {
        blocking = { ...c, ...(at ? { commit: at } : {}) };
        break;
      }
    }
    const newest = [...kinds].sort((a, b) => b.at - a.at)[0];
    const newestAt = newest && !blocking && newest.ok ? ((await deps.commitAt?.(t.path, newest.at).catch(() => null)) ?? undefined) : undefined;
    const lastCheck: LastCheck | undefined = blocking ?? (newest?.ok ? { ...newest, ...(newestAt ? { commit: newestAt } : {}) } : newest ? { at: newest.at, ok: true, ...(newest.what ? { what: newest.what } : {}) } : undefined);
    if (blocking) blockingByTree[t.path] = blocking;
    // Only where the merge queue serves the repo: elsewhere a marked branch reads Done and is merged by its chat (al_1).
    const servedHere = landingOn && (deps.served ? await deps.served(t.path).catch(() => false) : true);
    // A conflict confined to the files the target regenerates settles itself in the queue's run: not a conflict here.
    if (servedHere && tf.conflicts && tf.head && deps.conflictSettles && (await deps.conflictSettles(t.path, tf.head).catch(() => false))) {
      const { conflicts: _settles, ...rest } = tf;
      tf = rest;
    }
    // Where the queue's own checks run tests, they judge after Land: the chat's check reading is a caution, never a hold
    // (al_1 q1). Elsewhere a failing reading holds the branch as before.
    const checkCaution = servedHere && (deps.queueTests ? await deps.queueTests(t.path).catch(() => false) : true);
    const tsf: SessionFacts = { running, ...(lastCheck ? { lastCheck } : {}), ...(checkCaution ? { checkCaution } : {}) };
    const caution = checkCaution && blocking ? cautionWords(blocking) : undefined;
    const r = treeReadiness(tf, tsf);
    // The chat's mark: at the head, or carried across catch-up merges of the target (a head reached from it with no
    // commit of real work). A real-work commit or a rewrite takes it back, and so does a landing.
    const { mark, why: lost } = marking?.path === t.path ? { mark: marking.mark } : landingOn ? await markStanding(s.id, t.path, s.path, writes) : {} as Stands;
    let marked = false;
    let carried = false;
    if (mark && tf.readable && tf.head && !tf.merged) {
      if (mark.commit === tf.head) marked = true;
      else {
        const real = await realWorkPast(t.path, mark.commit, tf.head);
        marked = real === 0;
        carried = marked;
        if (real !== 0 && real !== null && writes) await endMark(s.id, t.path, "new-commit");
        // Not on the head's history (amended, rebased): no commit it was marked at is there any more.
        if (real === null && writes && !(await deps.git(["cat-file", "-e", `${mark.commit}^{commit}`], { cwd: t.path }).then((x) => x.code === 0).catch(() => true))) await endMark(s.id, t.path, "new-commit");
        else if (real === null && writes && (await deps.git(["merge-base", "--is-ancestor", mark.commit, tf.head], { cwd: t.path }).then((x) => x.code === 1).catch(() => false))) await endMark(s.id, t.path, "new-commit");
      }
    } else if (mark && tf.merged && writes) deps.landing.clearMark(s.id, t.path);
    const blockers = branchBlockers(tf, tsf);
    const holds = !!blockers && blockers.length === 0;
    let landing: WorktreeReadiness["landing"];
    let dryRun: WorktreeReadiness["dryRun"];
    let specFreshness: SpecFreshness | undefined;
    let docsState: "unfit" | "pending" | undefined;
    let setupWaits = false;
    // A merged tree whose landed drafts are still in Git, or were deleted by a catch-up: settled in the background.
    if (tf.merged && tf.readable && writes) deps.settleDrafts?.(t.path);
    // Drafts that aren't official: a landing's, or a merged tree's that didn't make it (§chat.worktrees/readiness).
    const unofficial = tf.readable && (landingOn || tf.merged) ? await deps.drafts(t.path) : undefined;
    if (servedHere) {
      const drafts = tf.merged ? undefined : unofficial;
      // Drafts land with the branch (§chat.worktrees/ready-to-land): Sova tries them once per head and set of drafts,
      // as soon as the branch's own facts hold, so the answer is there when its chat marks it.
      let docs: LandingDocs | undefined;
      if (drafts?.length && tf.head && holds) {
        const hashed = deps.draftsHash?.(t.path);
        const preview = deps.docsPreview ? deps.docsPreview(t.path, tf.head, hashed?.hash ?? "", () => requeue(s.path)) : ({ drafts, added: [], changed: [], problems: [] } as DocsPreview);
        docs = { drafts, preview };
        docsState = preview === "pending" ? "pending" : preview.problems.length ? "unfit" : undefined;
      }
      // The chat's own reason it can't land its drafts: its Can't answer to Sova's drafts request at this head.
      const specsWhy = tf.head ? deps.landing.cantWhy(s.id, t.path, tf.head) : undefined;
      landing = landingOf(tf, tsf, marked, docs, specsWhy);
      // A setup branch reads Ready to land with no passing dry run: Land runs it first (§app.project-setup/land-gate).
      // Only when Sova can't tell whether it is one does Land wait (fail closed).
      const untried = tf.head && holds && deps.setupUntried ? await deps.setupUntried(t.path, tf.head).catch(() => UNREADABLE_SETUP) : null;
      if (untried === UNREADABLE_SETUP || untried === UNREADABLE_DRY_RUN) {
        landing = undefined;
        setupWaits = true;
      }
      dryRun = tf.head && tf.branch && !tf.merged && deps.dryRunAt ? ((await deps.dryRunAt(t.path, tf.branch, tf.head, s.id).catch(() => null)) ?? undefined) : undefined;
      // Where Land is offered, its confirm says how many of the promises this branch's files carry were checked before
      // it: a caution line, never a hold (§chat.composer/land-confirm, §tools.spec/freshness).
      if (landing?.state === "ready" && tf.head) specFreshness = await deps.specFreshness?.(t.path, tf.head, tf.base).catch(() => undefined);
      // The commit the user approved is the queue's now: no note to its chat from here.
      const leaveAlone = !!tf.head && !!deps.approvedAt?.(t.path, tf.branch, tf.head);
      // Not marked, with work of its own: the reply may tell the user to land it all the same (q5).
      if (!marked && blockers && tf.head && !leaveAlone) remind.push({ path: t.path, branch: tf.branch, commit: tf.head });
      // Marked, and held by something of the branch's own its chat can clear: Sova tells the chat once per commit, when it
      // is idle or its reply tells the user to land (al_1 q3); never "mark it" again.
      if (marked && !landing && blockers?.length && tf.head && !leaveAlone) held.push({ path: t.path, branch: tf.branch, commit: tf.head, blockers });
      if (writes) {
        if (landing?.state === "ready") deps.readyToLand?.({ path: t.path, branch: tf.branch, commit: landing.commit });
        if (!running && tf.branch) deps.treeIdle?.({ path: t.path, branch: tf.branch, ...(tf.head ? { commit: tf.head } : {}), ...(tf.dirty !== undefined ? { dirty: tf.dirty } : {}) });
      }
    }
    // No queue here (or switched off): the same mark reads Done, with no Land, and its branch is summarised (al_1 q5).
    const done = landingOn && !servedHere && marked && holds;
    if (marking?.path === t.path) marking.weighed = { served: servedHere, ...(caution ? { caution } : {}), ...(blockers ? { blockers } : {}), ...(tf.head ? { head: tf.head } : {}), ...(tf.base ? { base: tf.base } : {}), ...(tf.conflicts ? { conflicts: { base: tf.base ?? "its base", files: tf.conflicts } } : {}) };
    if (done && writes && tf.branch && tf.head) deps.finishedAt?.({ path: t.path, branch: tf.branch, commit: tf.head });
    const notReady = landing?.state === "ready" || done || !blockers || !landingOn ? undefined : notReadyWords(blockers, { marked, ...(lost ? { lost } : {}), ...(docsState ? { docs: docsState } : {}), setup: setupWaits });
    // A marked branch something real still holds: one word of its own, never In progress or Not marked done (al_1 q2).
    const markHeld: WorktreeReadiness["markHeld"] = marked && !landing && !done && notReady ? { kind: blockers?.[0] && blockers[0].kind !== "trial" ? blockers[0].kind : docsState === "pending" ? "docs" : "setup", why: notReady } : undefined;
    const reason = landing ? landingReason(landing, tf.ahead) : done ? doneReason(tf.ahead, r.why) : markHeld ? markHeldReason(markHeld) : r.state === "merged" && unofficial?.length ? lostDraftsReason(unofficial.length) : r.reason;
    // What extensions say of the marked commit, after Sova's own caution: lines only, read by nothing above.
    const cautions: BranchCaution[] = caution ? [{ state: "caution", text: caution }] : [];
    if (askers.length && mark && marked && tf.head) try {
      const project = projectOfCheckout(t.path);
      const head = tf.head;
      const said = extensionCautions(askers, mark.said, head, (ext) => deps.landing.covers(ext, project), { id: s.id, path: s.path });
      cautions.push(...said);
      if (!(servedHere && deps.approvedAt?.(t.path, tf.branch, head)))
        for (const c of said) if (c.state === "fail") failed.push({ path: t.path, branch: tf.branch, commit: head, ext: c.from!.id, title: c.from!.title, summary: c.text, served: servedHere });
      const missing = writes ? unanswered(askers, mark.said, head) : [];
      if (missing.length) askAbout({ session: s.id, path: t.path, madeAt: t.base }, head, missing);
    } catch (err) {
      // Whatever goes wrong with an extension's lines, the branch reads as it does without them.
      console.warn(`[readiness] what extensions say of ${tf.branch}: ${(err as Error).message}`);
    }
    const markHere = mark && marked ? { commit: mark.commit, at: mark.at, ...(mark.unchecked ? { unchecked: mark.unchecked } : {}), ...(mark.reviewed ? { reviewed: mark.reviewed } : {}), ...(carried ? { carried: true as const } : {}) } : undefined;
    trees.push({
      path: t.path,
      branch: tf.branch,
      state: r.state,
      ...((tf.readable ? tf.merged : tf.gone !== "unmerged" && (tf.tracked === "merged" || tf.gone === "merged")) ? { merged: true as const } : {}),
      ...(r.why ? { why: r.why } : {}),
      // One word wherever the reason is written (§chat.worktrees/ready-to-land).
      reason,
      ...(tf.dirty && tf.dirtyCount ? { dirtyCount: tf.dirtyCount, dirtyFiles: tf.dirtyFiles ?? [] } : {}),
      ...(tf.conflicts ? { conflicts: tf.conflicts } : {}),
      ...(hasNoCommits(tf) ? { noCommits: true as const } : {}),
      ...(landing ? { landing } : {}),
      ...(markHere ? { mark: markHere } : {}),
      ...(done ? { done: true as const } : {}),
      ...(notReady ? { notReady } : {}),
      ...(markHeld ? { markHeld } : {}),
      ...(caution ? { caution } : {}),
      ...(cautions.length ? { cautions } : {}),
      ...(specFreshness ? { specFreshness } : {}),
      ...(chat && blockers ? { chat } : {}),
      ...(dryRun ? { dryRun } : {}),
      ...(lastCheck && (blocking || newest?.ok) ? { lastCheck: { ...(lastCheck.commit ? { commit: lastCheck.commit } : {}), at: lastCheck.at, ok: lastCheck.ok, ...(lastCheck.what ? { what: lastCheck.what } : {}), ...(lastCheck.failed ? { failed: lastCheck.failed } : {}), ...(lastCheck.unplaced ? { unplaced: true as const } : {}) } } : {}),
      ...(tf.readable && (tf.merged || hasNoCommits(tf)) ? (unofficial?.length ? { left: "drafts" as const, draftsLeft: unofficial.length } : { left: "nothing" as const, ...(await removeFieldsOf(t.path)) }) : {}),
    });
  }
  const cards = facts.merges;
  const newest = cards[cards.length - 1];
  let restartPending = false;
  for (const c of cards) if (await mergeNeedsRestart(c).catch(() => false)) restartPending = true;
  let pushPending = false;
  let pushed: boolean | undefined;
  if (newest) {
    const cwd = own.find((t) => t.path === newest.path)?.path ?? s.cwd;
    pushed = await mergePushed(newest, cwd).catch(() => undefined);
    pushPending = pushed === false;
  }
  // The newest merge, a card of the chat's own or a branch the queue landed for it: its follow-up check's answer.
  const queued = (deps.queueLandings?.(s.id) ?? []).at(-1);
  const followUp = queued && (!newest || queued.at > newest.at) ? followUpFor(s.id, `mq:${queued.id}`) : newest ? followUpFor(s.id, newest.id) : undefined;
  const lastReplyAt = reply?.at ?? (Date.parse(s.lastActiveAt) || 0);
  if (publishChecks()) {
    checksBySession.set(s.path, { ...(facts.lastCheck ? { lastCheck: facts.lastCheck } : {}), heads, blocking: blockingByTree });
    // The reply that tells the user to land: the branches it names, else every one it could mean.
    // The reply must name the branch, unless the chat has exactly one branch of real work it hasn't marked.
    const named = reply && tellsToLand(reply.text) ? remind.filter((b) => reply.text.includes(b.branch)) : [];
    remindBySession.set(s.path, !reply || !tellsToLand(reply.text) ? [] : named.length ? named : remind.length === 1 ? remind : []);
    // A marked, held branch: told when the chat is idle, or at once when its reply tells the user to land it (al_1 q3).
    const tells = !!reply && tellsToLand(reply.text);
    failedBySession.set(s.path, failed);
    heldBySession.set(s.path, held.map((h) => ({ ...h, ...(tells && (reply!.text.includes(h.branch) || held.length === 1) ? { replied: true as const } : {}) })));
  }
  const r = sessionReadinessOf(trees, { ...(newest ? { lastMerge: { at: newest.at, branch: newest.branch } } : {}), restartPending, pushPending, followUp }, lastReplyAt);
  if (!r || !newest) return r;
  // The branch status line (§chat.worktrees/readiness): code only, for the newest merge.
  const drafts = newest.path && existsSync(newest.path) ? (await draftsLeft(newest.path, ancestorVia(deps.git), draftProofVia(deps.git, queueTargetOfTree), queueTargetOfTree))?.length : undefined;
  const status: BranchStatus = {
    branch: newest.branch,
    commit: newest.sha.slice(0, 7),
    ...(pushed !== undefined ? { pushed } : {}),
    live: !restartPending,
    ...(drafts !== undefined ? { specDrafts: drafts } : {}),
  };
  return { ...r, status };
}

// ---- the chat's done mark (§chat.worktrees/tool, `done` / `undone`) ------------------------------------------------

/** The mark route's answer (pi-config/extensions/worktrees/mark.ts MarkAnswer), with its HTTP status. */
export type MarkResult = { status: 200; body: { ok: true; state: "ready" | "done" | "blocked" | "cleared" | "official"; text: string; covers?: string[] } } | { status: 400 | 403 | 404 | 409 | 500; body: { ok: false; error: string } };

const refuse = (status: 400 | 403 | 404 | 409 | 500, error: string): MarkResult => ({ status, body: { ok: false, error } });

const asSentence = (s: string): string => (/[.!?]$/.test(s) ? s : `${s}.`);
/**
 * Keeps a mark, with its counts where the work had to be reviewed (§tools.spec-agreed/check). The work's own record takes
 * it in two steps with Sova's own between them, so one cut short is finished or undone at the next start (settleMarks).
 * → why there is none, nothing kept.
 */
async function keepMark(s: SessionSummary, path: string, facts: FileFacts, mark: DoneMark, drafts: readonly string[] | undefined, call: string | undefined): Promise<string | undefined> {
  if (drafts) mark.covers = [];
  if (drafts?.length) {
    const { chatFolders } = await import("./review-callers");
    const by: LedgerCaller = { kind: "chat", session: s.id, chat: s.id, name: "Chat", roots: chatFolders(s.cwd, { version: 1, trees: facts.trees }), ...(call ? { call } : {}) };
    const r = await deps.review.prepareMark({ root: path, branch: mark.branch, commit: mark.commit, by, drafts: [...drafts] }).catch((err: unknown) => ({ refused: `The record of the review can't be read (${err instanceof Error ? err.message : String(err)})` }));
    if ("refused" in r) return asSentence(r.refused);
    mark.id = r.id;
    mark.reviewed = r.counts;
    mark.covers = r.covers;
  }
  const before = deps.landing.mark(s.id, path);
  let kept = false;
  try {
    deps.landing.setMark(s.id, path, mark);
    kept = true;
    if (mark.id && !(await deps.review.completeMark(mark.id))) throw new Error("the record of its review is gone");
  } catch (err) {
    if (kept) before ? deps.landing.setMark(s.id, path, before) : deps.landing.clearMark(s.id, path);
    if (mark.id) await deps.review.undoMark(mark.id, "undone").catch(() => {});
    return `Sova couldn't keep the mark (${err instanceof Error ? err.message : String(err)}).`;
  }
}

/** Takes a mark back, in the work's own record first. A record that can't take it holds nothing up: without Sova's own
 *  mark it counts for nothing. */
async function endMark(session: string, path: string, why: "taken-back" | "new-commit" | "promise-changed"): Promise<boolean> {
  const id = deps.landing.mark(session, path)?.id;
  if (id) await deps.review.undoMark(id, why).catch((err: unknown) => console.warn(`[readiness] the record of ${path} still has its done mark: ${err instanceof Error ? err.message : String(err)}`));
  return deps.landing.clearMark(session, path);
}

/** `why`: there is a mark, and it doesn't stand as the drafts are now. */
interface Stands { mark?: DoneMark; why?: string }
/** The mark on a tree while it still holds. One that covers reviewed work ends when a promise it covers was changed since.
 *  One given while reviews were asked for stands only while no draft there needs one that it doesn't cover; it is kept
 *  meanwhile, so what was there by mistake and goes again costs nothing. A record that can't be read now ends nothing.
 *  `writes`: a reading that may take it back. */
async function markStanding(session: string, path: string, chatPath: string | undefined, writes: boolean): Promise<Stands> {
  const mark = deps.landing.mark(session, path);
  if (!mark) return {};
  const on = mark.id ? await deps.review.markOf(mark.id).catch(() => null) : null;
  if (on && !("read" in on)) {
    if (on.state === "prepared") return {};
    if (on.state === "undone") { if (writes) deps.landing.clearMark(session, path); return {}; }
    if (on.changed.length) {
      const asked = await deps.review.draftsToReview(chatPath, path);
      if ("why" in asked) return { why: asked.why };
      if (!asked.off && asked.drafts.length) { if (writes) await endMark(session, path, "promise-changed"); return {}; }
    }
  }
  if (!mark.covers) return { mark };
  const more = await deps.review.draftsToReview(chatPath, path, mark.covers);
  if ("why" in more) return { why: more.why };
  if (more.off || !more.drafts.length) return { mark };
  const [one, ...rest] = more.drafts;
  return { why: `its done mark doesn't cover ${rest.length ? `the drafts ${more.drafts.join(", ")}, which need their` : `the draft ${one}, which needs its`} review` };
}

/** At the server's start: a mark cut off between its two steps is finished when Sova had kept it, else undone. */
export async function settleMarks(): Promise<void> {
  const kept = new Set(deps.landing.marks().map((m) => m.mark.id));
  for (const { id } of await deps.review.openMarks()) {
    await (kept.has(id) ? deps.review.completeMark(id) : deps.review.undoMark(id, "undone")).catch((err: unknown) => console.warn(`[readiness] a mark cut off by a stop stays so: ${err instanceof Error ? err.message : String(err)}`));
  }
}

/**
 * The chat `s` marks one of its branches done, or takes the mark back (§chat.worktrees/ready-to-land). Only the chat
 * that owns the branch: its own worktrees entry tracks the folder, and it is a chat readiness covers (never a worker,
 * an Overseer, a queue chat, a baton or a target). `done` pins exactly `commit`, the head the tool read, and is refused
 * when the head moved, the branch differs, anything is uncommitted, or there is nothing of its own to land. The answer
 * says at once what of the branch's own still keeps it from Ready to land (or Done). The mark approves nothing.
 */
export async function markBranch(s: SessionSummary | undefined, req: { action: "done" | "undone"; path: string; branch: string; commit: string; unchecked?: string; call?: string }): Promise<MarkResult> {
  const nothing = req.action === "done" ? "Nothing was marked." : "Nothing was changed.";
  if (!s) return refuse(403, `Only the chat that owns a branch can mark it, and Sova doesn't know this chat. ${nothing}`);
  if (excluded(s)) return refuse(403, `Only the chat that owns ${req.branch} can mark it done: a worker, an Overseer, a queue chat, a baton or a remote chat owns no branch. Tell the chat that owns it (or your lead) the work is finished instead. ${nothing}`);
  let size: number;
  try {
    size = statSync(s.path).size;
  } catch {
    return refuse(404, `This chat's conversation file can't be read. ${nothing}`);
  }
  const { facts } = await readReadinessScan(s.path, size, null);
  const want = canonical(req.path);
  const tree = facts?.trees.find((t) => t.status !== "dropped" && t.session === s.id && canonical(t.path) === want);
  if (!facts || !tree) return refuse(403, `${req.branch} (${req.path}) isn't a worktree this chat owns: only the chat that created or attached it marks it done. ${nothing}`);
  if (req.action === "undone") {
    let had: boolean;
    try {
      had = await endMark(s.id, tree.path, "taken-back");
    } catch (err) {
      return refuse(500, `Sova couldn't take the mark back (${err instanceof Error ? err.message : String(err)}). ${nothing}`);
    }
    requeue(s.path);
    return { status: 200, body: { ok: true, state: "cleared", text: had ? `Took back the done mark on ${req.branch}: it no longer reads Ready to land (or Done). Mark it done again with the worktree tool's done action once its work is finished.` : `${req.branch} had no done mark; nothing changed.` } };
  }
  const git = (args: string[]) => deps.git(args, { cwd: tree.path }).catch(() => ({ code: 1, stdout: "", stderr: "" }));
  const head = (await git(["rev-parse", "HEAD"])).stdout.trim();
  if (!head) return refuse(409, `Git can't read ${tree.path}. ${nothing}`);
  if (head !== req.commit) return refuse(409, `${req.branch}'s head moved: it is at ${head.slice(0, 7)} now, not ${req.commit.slice(0, 7)}. Call worktree done again to mark the newest commit. ${nothing}`);
  const branch = (await git(["symbolic-ref", "--short", "-q", "HEAD"])).stdout.trim();
  if (branch && branch !== req.branch) return refuse(409, `${tree.path} is on ${branch}, not ${req.branch}. ${nothing}`);
  const dirty = countUncommitted((await git(["status", "--porcelain"])).stdout, { cwd: tree.path });
  if (dirty) return refuse(409, `${req.branch} has ${dirty} uncommitted file${dirty === 1 ? "" : "s"}: a mark is for a commit. Commit or remove them, then call worktree done again. ${nothing}`);
  const asked = await deps.review.draftsToReview(s.path, tree.path);
  if ("why" in asked) return refuse(409, `${asked.why}. ${nothing}`);
  // The branch as it would read with this mark. Nothing is kept until all of it allows one.
  const marking: BeingMarked = { path: tree.path, mark: { branch: req.branch, commit: head, at: deps.now(), ...(req.unchecked ? { unchecked: req.unchecked } : {}) } };
  const value = await computeReadiness(s, facts, () => false, true, marking).catch(() => undefined);
  const t = value?.trees.find((x) => x.path === tree.path);
  const { mark, weighed } = marking;
  if (!t || !weighed) {
    return refuse(500, `Sova couldn't read ${req.branch} just now. ${nothing}`);
  }
  if (t.merged) {
    return refuse(409, `${req.branch} is already in its base branch: there is nothing to land. ${nothing}`);
  }
  if (t.noCommits || !weighed.blockers) {
    return refuse(409, `${req.branch} has no commits of its own past its base${t.noCommits ? "" : " that Sova could count"}: there is nothing to land. ${nothing}`);
  }
  // A temporary commit is no finished work: refused with nothing kept, as uncommitted files are (al_1 a4).
  const temp = weighed.blockers.find((b) => b.kind === "temp");
  if (temp) {
    return refuse(409, `${req.branch} has ${temp.text}: a mark is for finished work. ${temp.fix[0]!.toUpperCase()}${temp.fix.slice(1)}, then call worktree done again. ${nothing}`);
  }
  const refused = await keepMark(s, tree.path, facts, mark, asked.off ? undefined : asked.drafts, req.call);
  if (refused) return refuse(409, `${refused} ${nothing}`);
  const answer = markAnswerText({ branch: req.branch, commit: head, served: weighed.served, ...(t.landing ? { landing: t.landing } : {}), blockers: weighed.blockers, ...(t.notReady ? { notReady: t.notReady } : {}), ...(req.unchecked ? { unchecked: req.unchecked } : {}), ...(mark.reviewed ? { reviewed: mark.reviewed } : {}), ...(weighed.caution ? { caution: weighed.caution } : {}) });
  requeue(s.path);
  // Kept and answered: only now does anyone hear of it, and nothing waits for them.
  emitBranchMarked({ id: s.id, path: s.path, project: projectOfCheckout(tree.path), branch: req.branch, commit: head });
  askAbout({ session: s.id, path: tree.path, madeAt: tree.base }, head);
  return { status: 200, body: { ok: true, ...answer, ...(mark.covers ? { covers: mark.covers.map((c) => c.draft) } : {}) } };
}

/**
 * Whether a merge into a branch that isn't the default one may make this branch's spec drafts official there
 * (§chat.worktrees/tool): not while their review is owed, or nobody can say that it isn't. Marks and keeps nothing.
 */
export async function mayBeOfficial(s: SessionSummary | undefined, req: { path: string; branch: string }): Promise<MarkResult> {
  if (!s) return refuse(403, `Sova doesn't know this chat, so it can't say whether ${req.branch}'s spec drafts were reviewed.`);
  const root = canonical(req.path), asked = await deps.review.draftsToReview(s.path, root);
  if ("why" in asked) return refuse(409, `${asked.why}.`);
  const { owed, why } = asked.off || !asked.drafts.length ? {} : await deps.review.reviewOwed({ root, by: { kind: "chat", session: s.id, chat: s.id, name: "Chat", roots: [root] }, drafts: asked.drafts });
  const without = "Only when the user says so, merge without them: withoutDocs true.";
  if (why) return refuse(409, `${why} So it can't tell whether ${req.branch}'s spec drafts were reviewed, and they may not become official in another branch. Tell the user. ${without}`);
  return owed === undefined ? { status: 200, body: { ok: true, state: "official", text: "" } }
    : refuse(409, `this would make ${req.branch}'s spec drafts official in another branch before they were reviewed. ${owed} Have them reviewed first. ${without}`);
}

/** An "already merged" answer stands this long at most with its refs unmoved: all a failed read's "not merged" can last. */
export const MERGED_BACKSTOP_MS = 30 * 60_000;
/** With nothing to stamp (a folder with no `.git` left, a reftable repo), an "already merged" answer stands this long. */
export const MERGED_UNPINNED_MS = 5 * 60_000;
/** Each tree's "already merged" answer, while the refs it rests on stay put: sessions sharing a tree share it, and no
    idle row asks git again. Taken before git is read, so refs moving during the read are never certified. */
const mergedSeen = new Map<string, { stamp: string; at: number; v: Promise<SessionBranchRow["mergedInto"] | undefined> }>();
function mergedByStamp(t: TrackedWorktree): Promise<SessionBranchRow["mergedInto"] | undefined> {
  const ask = deps.mergedInto!;
  // Its reflog and the repository's configuration too: what proves a branch only followed its target (followed.ts).
  const stamp = deps.refsStamp?.(t.path, [...["master", "main", ...(t.baseBranch ? [t.baseBranch] : []), t.branch].map((b) => `refs/heads/${b}`), `logs/refs/heads/${t.branch}`, "config"]) ?? null;
  const key = `${t.path}\0${t.branch}\0${t.base}\0${t.baseBranch ?? ""}`;
  const hit = mergedSeen.get(key);
  if (hit && hit.stamp === (stamp ?? "") && deps.now() - hit.at < (stamp === null ? MERGED_UNPINNED_MS : MERGED_BACKSTOP_MS)) return hit.v;
  const v = ask(t);
  // A git that was killed said nothing: the next look asks again.
  v.catch(() => mergedSeen.get(key)?.v === v && mergedSeen.delete(key));
  mergedSeen.delete(key);
  mergedSeen.set(key, { stamp: stamp ?? "", at: deps.now(), v });
  if (mergedSeen.size > 5000) mergedSeen.delete(mergedSeen.keys().next().value!);
  return v;
}

/** One branch the chat counts, with the project root its queue entry is joined by at listing time. */
export interface BranchReading {
  row: SessionBranchRow;
  root?: string;
  /** No commit of its own and its folder read clean: an empty leftover (isEmptyLeftover), for a tree no readiness of this
      chat's covers. Absent with uncommitted files, or when they couldn't be read. Never sent. */
  leftover?: true;
}

/**
 * The branches the session's chat counts in its composer status row (SessionSummary.branches): every non-dropped
 * tracked worktree, its own and inherited ones alike, read as the Session tab's rows read them (worktrees-state.ts
 * describeWorktrees: the folder, git's "already merged", the queue fields where its folder exists). Their readiness
 * is the session's own (`readiness.trees`, joined by path), which holds no inherited tree: the chat has none for one
 * either. Undefined when it tracks none.
 */
export async function computeBranches(s: Pick<SessionSummary, "id">, facts: Pick<FileFacts, "trees">): Promise<BranchReading[] | undefined> {
  const trees = facts.trees.filter((t) => t.status !== "dropped" && !isMainCheckout(t.path));
  if (trees.length === 0) return undefined;
  return Promise.all(
    trees.map(async (t): Promise<BranchReading> => {
      const exists = existsSync(t.path);
      const shared = sharedWith(t, s.id);
      const merged = t.status === "active" && exists && deps.mergedInto ? await mergedByStamp(t).catch(() => undefined) : undefined;
      const q = exists && deps.branchFields ? await deps.branchFields(t.path, t.branch).catch(() => null) : null;
      // The shared answer, read as readiness reads it, for a row no readiness of this chat's covers too.
      const st = exists ? await deps.insights.treeStatus(t.path).catch(() => null) : null;
      const noneLeft = !!st && nothingLeftIn(st);
      // Said for a row no readiness of this chat's covers too: nothing left because nothing was ever its own.
      const empty = noneLeft && st!.ahead === 0 && t.status === "active" && (await isEmptyBranch(t, st!));
      const undrafted = noneLeft ? await Promise.resolve(deps.drafts(t.path)).catch(() => undefined) : undefined;
      const place = await deps.branchPlace?.(t.path).catch(() => undefined);
      const row: SessionBranchRow = {
        path: t.path,
        branch: t.branch,
        status: t.status === "merged" ? "merged" : "active",
        exists,
        ...(shared ? { sharedWith: shared } : {}),
        ...(merged ? { mergedInto: merged } : {}),
        ...(q?.fields ?? {}),
        ...(empty ? { noCommits: true as const } : {}),
        ...(noneLeft ? (undrafted?.length ? { left: "drafts" as const, draftsLeft: undrafted.length } : { left: "nothing" as const, ...(await removeFieldsOf(t.path)) }) : {}),
        ...(place ? { place } : {}),
      };
      return { row, ...(q?.root ? { root: q.root } : {}), ...(empty && st!.dirty === false ? { leftover: true as const } : {}) };
    }),
  );
}

/** A reading's branches with each served one's queue entry as its queue's newest view has it now. */
export function joinBranches(readings: readonly BranchReading[], now: ReadinessDeps["queueNow"], project?: ReadinessDeps["projectNow"]): SessionBranchRow[] {
  return readings.map(({ row, root }) => {
    if (!root) return row;
    const p = project?.(root) ?? null;
    const base = p ? { ...row, mergeProject: p } : row;
    const q = now ? now(root, row.branch) : null;
    if (q === null) return base;
    const { queue: _old, ...rest } = base;
    return q ? { ...rest, queue: q } : rest;
  });
}

/**
 * The session's branches for its list row (SessionSummary.branches): the last background read's, each served branch's
 * queue entry joined from the merge queue's newest view, so a landing, a send-back or a check starting shows at the
 * queue's own push, not at the next read. No Git, no file read: map lookups only.
 */
export function branchesOverlay(s: SessionSummary): SessionBranchRow[] | undefined {
  if (!branchesCovered(s)) return undefined;
  const b = cache.get(s.path)?.branches;
  return b?.length ? joinBranches(b, deps.queueNow, deps.projectNow) : undefined;
}

/**
 * Read the queue fields again of every row they went wrong for, parked ones too, without its readiness: with no root
 * the rows the queue's start found unjoined (no join would ever reach them), with `root` the rows of a queue gone from
 * service (the join keeps a read's fields while no view is known). After the reads under way, which may be such rows.
 */
export async function rereadBranches(root?: string): Promise<void> {
  await readsIn([...queued.keys(), ...active.keys()]);
  let moved = false;
  for (const [path, hit] of [...cache]) {
    const wrong = hit.branches?.some((b) => (root === undefined ? !b.root && b.row.exists : b.root === root));
    if (!wrong || !hit.facts) continue;
    const branches = await computeBranches(hit.row, hit.facts);
    if (cache.get(path) !== hit || JSON.stringify(branches ?? null) === JSON.stringify(hit.branches)) continue;
    cache.set(path, { ...hit, ...(branches ? { branches } : {}) });
    moved = true;
  }
  if (moved) sessionsChanged();
}

/** Ask the follow-up check for every merge card with a reply it hasn't answered. */
export async function checkFollowUps(s: SessionSummary, facts: FileFacts, r: SessionReadiness | undefined): Promise<boolean> {
  const f = deps.followUps;
  if (!f) return false;
  let stored = false;
  for (const c of facts.merges) {
    if (!c.reply) continue;
    const input: FollowUpInput = {
      sessionId: s.id,
      cardId: c.id,
      cwd: s.cwd,
      terminal: deps.terminal?.(s) ?? !!s.live,
      card: { branch: c.branch, target: c.target, commits: c.commits, added: c.added, removed: c.removed },
      reply: c.reply,
      routine: { restart_pending: !!r?.restartPending, push_pending: !!r?.pushPending, cleanup: r?.cleanup ?? 0 },
      // The merge thread's reply after a merge is about the queue's branches; an Overseer's isn't the work's.
      ...(isMergeThread(s) ? { skip: "merge-thread" as const } : s.overseer || s.projectOverseer ? { skip: "overseer" as const } : {}),
    };
    if (f.skipReason(input) !== null) continue;
    if (await f.check(input)) stored = true;
  }
  // A branch the merge queue landed: the reply the chat ended on before the user pressed Land (or typed "land it").
  for (const q of deps.queueLandings?.(s.id) ?? []) {
    const reply = replyBefore(facts.replies, q.approvedAt);
    if (!reply) continue;
    const input: FollowUpInput = {
      sessionId: s.id,
      cardId: `mq:${q.id}`,
      cwd: s.cwd,
      terminal: deps.terminal?.(s) ?? !!s.live,
      card: { branch: q.branch, target: q.target, commits: q.commits, added: q.added, removed: q.removed },
      reply,
      routine: { restart_pending: !!r?.restartPending, push_pending: !!r?.pushPending, cleanup: r?.cleanup ?? 0 },
      ...(isMergeThread(s) ? { skip: "merge-thread" as const } : s.overseer || s.projectOverseer ? { skip: "overseer" as const } : {}),
    };
    if (f.skipReason(input) !== null) continue;
    if (await f.check(input)) stored = true;
  }
  return stored;
}

// --- the background read ----------------------------------------------------------------------

interface Cached {
  scan: ReadinessScan | null;
  facts: FileFacts | null;
  value?: SessionReadiness;
  /** What the answer was computed from: the row's state (rowKey). */
  key: string;
  file: string;
  at: number;
  /** The row the answer was computed for: an explicit inspection re-reads with it. */
  row: SessionSummary;
  /** The branches its chat counts (computeBranches). */
  branches?: BranchReading[];
  /** A tree's dirty reading may have stood IDLE_DIRTY_TTL_MS: an inspection re-reads it. */
  longDirty?: boolean;
  /** Idle when computed (nothing running): its trees' stamps, which each listing compares to re-read
      at once on a commit, checkout, branch switch, base move or merge setup change. */
  stamps?: string;
  /** Its own trees' Git inputs (inputsStamp) as read before this answer's Git read: a commit there,
      with no session-file write, re-reads this row (checkReadinessInputs). */
  watch?: string;
  /** Its newest merge's remote-tracking ref as read before this answer's Git read (pushStampOf): a push or fetch
      moves it, and the row is read again (its "pushed" answer). Absent: no merge, or nothing pins it. */
  push?: string;
  /** Per tree, the branch's head when the session's go-ahead ask was written (headsAtReply). */
  replyHeads?: { turnId: string; heads: Record<string, string> };
}

interface RefreshInput { row: SessionSummary; key: string; file: string; size: number }
const fileInput = (s: SessionSummary): RefreshInput => {
  try {
    const st = statSync(s.path);
    return { row: s, key: rowKey(s), file: JSON.stringify([st.dev, st.ino, st.size, st.mtimeMs, st.ctimeMs]), size: st.size };
  } catch {
    return { row: s, key: rowKey(s), file: "missing", size: 0 };
  }
};
const sameInput = (a: RefreshInput, b: RefreshInput) => a.key === b.key && a.file === b.file;

/** Tests: session files readinessOverlay stat'ed (fileInput), and those answered from the list's own stamp instead. */
export const overlayStatWork = { stats: 0, listed: 0 };
/** Per session file: its last stat, kept while the session list's own stamp of the file (readinessMarkers) is the one
    that stat agreed with. */
const listedInputs = new Map<string, { size: number; mtimeMs: number; file: string; fileSize: number }>();
/** A row's input for readinessOverlay: its file's stat, or, while the session list's stamp of the file (its size and
    mtime, from its own read of it) stands where an earlier stat agreed with it, that stat with no new one: a list
    that keeps the row has found the file unchanged (idle CPU a8: a listing no longer stats every row that tracks a
    worktree). */
function overlayInput(s: SessionSummary): RefreshInput {
  const listed = readinessMarkers.lookup(s.path);
  const kept = listedInputs.get(s.path);
  if (listed && kept && kept.size === listed.size && kept.mtimeMs === listed.mtimeMs) {
    overlayStatWork.listed++;
    return { row: s, key: rowKey(s), file: kept.file, size: kept.fileSize };
  }
  overlayStatWork.stats++;
  try {
    const st = statSync(s.path);
    const input = { row: s, key: rowKey(s), file: JSON.stringify([st.dev, st.ino, st.size, st.mtimeMs, st.ctimeMs]), size: st.size };
    if (listed && listed.size === st.size && listed.mtimeMs === st.mtimeMs) listedInputs.set(s.path, { size: st.size, mtimeMs: st.mtimeMs, file: input.file, fileSize: st.size });
    else listedInputs.delete(s.path);
    return input;
  } catch {
    listedInputs.delete(s.path);
    return { row: s, key: rowKey(s), file: "missing", size: 0 };
  }
}
const sameInode = (a: string, b: string): boolean => {
  if (a === "missing" || b === "missing") return false;
  const [x, y] = [JSON.parse(a) as number[], JSON.parse(b) as number[]];
  return x[0] === y[0] && x[1] === y[1];
};
/** The tracked worktrees a reading carries, as one comparable string ("" for none). */
const treesKey = (c: Cached | undefined): string => (c?.facts?.trees ?? []).map((t) => `${t.path}\0${t.status}\0${t.how}`).join("\n");
/** The readings, with `version` moved whenever a session's tracked worktrees change (or a session with some
    goes), so a reader of who tracks what (trackedWorktrees) rebuilds only then. */
export class Readings extends Map<string, Cached> {
  version = 0;
  override set(k: string, v: Cached): this {
    if (treesKey(super.get(k)) !== treesKey(v)) this.version++;
    return super.set(k, v);
  }
  override delete(k: string): boolean {
    if (treesKey(super.get(k))) this.version++;
    return super.delete(k);
  }
  override clear(): void {
    if (this.size) this.version++;
    super.clear();
  }
}
const cache = new Readings();

/**
 * A file's reading as the session list's saved copy keeps it across a restart (sessions-index.ts,
 * §app.session-list/saved-listing): only for a file holding the marker, with its facts but not its compact entries
 * (tens of MB): an unchanged file is then neither parsed nor hashed after a restart, and a grown one is read again
 * from its start, as an old file's is (releaseOldReadinessScans). `file`: the reading's own stamp (fileInput).
 */
export interface SavedReadiness {
  file: string;
  size: number;
  facts: FileFacts;
}
/** Readings restored from the saved copy, each taken once, by the first read of its file (refresh). */
const restored = new Map<string, SavedReadiness>();

/** What the saved copy keeps of a file's reading now, or undefined (no marker, no reading, or a missing file). */
export function savedReadinessOf(path: string): SavedReadiness | undefined {
  const c = cache.get(path);
  if (!c?.scan?.found || !c.facts || c.file === "missing") return undefined;
  return { file: c.file, size: c.scan.size, facts: c.facts };
}

/** A reading from the saved copy, used by the first read of the file while the file's stamp is still `saved.file`. */
export function restoreReadiness(path: string, saved: SavedReadiness): void {
  if (!cache.has(path)) restored.set(path, saved);
}

/** What the saved copy keeps of one cached reading (savedReadinessOf's answer for it). */
function savedOf(c: { scan?: { found: boolean; size: number } | null; facts?: SavedReadiness["facts"] | null; file: string }): SavedReadiness | undefined {
  if (!c.scan?.found || !c.facts || c.file === "missing") return undefined;
  return { file: c.file, size: c.scan.size, facts: c.facts };
}

function sameSaved(a: SavedReadiness | undefined, b: SavedReadiness | undefined): boolean {
  if (!a || !b) return a === b;
  return a.file === b.file && a.size === b.size && (a.facts === b.facts || JSON.stringify(a.facts) === JSON.stringify(b.facts));
}

/** Told when a file's reading of the marker's facts is stored (the saved copy has something new to keep). */
export const readingsStored: { notify: () => void } = { notify: () => {} };

/**
 * Who tracks which worktree, from the background reads' own records (each read session's `worktrees`
 * entries, its file scanned incrementally as it grows): nothing is read here. `version` moves only when a
 * session's tracked set changes, so a reader keeps its own index until then (server/merge-queue/owners.ts).
 */
export function trackedWorktrees(): { version: number; each(): Iterable<[sessionPath: string, trees: readonly TrackedWorktree[]]> } {
  return {
    version: cache.version,
    *each() {
      // Only sessions readiness covers: a worker's or a baton's read (for its branches) never makes it an owner.
      for (const [path, c] of cache) if (c.facts?.trees.length && !excluded(c.row)) yield [path, c.facts.trees] as [string, readonly TrackedWorktree[]];
    },
  };
}
const queued = new Map<string, RefreshInput>();
/** Chats to read again because an extension answered (rereadMarked). Read only when nothing else waits, and never in
    place of a reading under way: however often it answers, what Sova itself says of a branch comes no later than one
    such reading. Any reading begun since does for them. */
const answered = new Set<string>();
/** Those waiting for some chats' readings (readsIn). */
const waitingFor = new Set<{ paths: Set<string>; go(): void }>();
const active = new Map<string, RefreshInput>();
/** Sessions an explicit inspection asked to re-read every tree's dirty state for. */
const forced = new Set<string>();
let draining: Promise<void> | null = null;
/** The drain's pass so far: what its reads have read once (§app/idle-git-cache). Every stamp the drain takes — a gone
    folder's folders, refs and removal ledger, and a live tree's quietStamp — shares it, so a repository's refs are read
    once for the whole drain. Null between drains, and from the moment a re-read is queued for something that moved: a
    session re-read must take its stamps after the move the listing that queued it found, never a reading older than that,
    or its old stamp would be stored again and the next listing would queue it again for as long as the drain lasts. */
let drainPass: Map<string, unknown> | null = null;
/** The pass a draining session's read shares: the drain's, or a new one after something moved. */
const drainTokens = (): Map<string, unknown> => (drainPass ??= new Map());
/** A fact outside a session moved (a ref, the removal ledger, a queue's switch): the readings the drain shares are older
    than it, so its next read starts a new pass. */
const forgetDrainPass = (): void => {
  drainPass = null;
};

/** How long a tree's dirty reading may stand in this refresh (§chat.worktrees/dirty-freshness):
    0 when the file or row moved or someone looked, 5 minutes for an idle session's merged, clean
    tree, else DIRTY_TTL_MS. */
/** The trees' stamps, or undefined when one can't be read: that session keeps the 20 s cadence. A gone folder's stamp is
    what its answer (goneTreeState) is read from: the folders it looks in (the session's other trees and the checkouts
    beside it), whether each is there and its repository's refs, and the removal ledger. */
function stampsOf(paths: readonly string[], together?: Map<string, unknown>): string | undefined {
  const parts = paths.map((p) => {
    const st = deps.treeStamp?.(p, together) ?? null;
    return st === "gone" ? goneStamp(p, paths.filter((x) => x !== p), together) : st;
  });
  return parts.some((p) => p === null) ? undefined : parts.join("\n");
}

/** What a gone tree's answer rests on, read without Git; null when a folder it looks in has refs that can't be read
    that way (the 20 s cadence then). The folder coming back changes its own stamp. `together`: the pass's shared tokens
    (a listing's, or a readiness drain's): every gone tree beside one repository reads its branch list once, and every
    gone tree under one parent folder lists it once, however many chats their trees belong to. */
function goneStamp(path: string, others: readonly string[], together?: Map<string, unknown>): string | null {
  if (!deps.goneStamps) return null;
  if (!together) return readGoneStamp(path, others);
  return withSharedTokens(together, () => readGoneStamp(path, others));
}

function readGoneStamp(path: string, others: readonly string[]): string | null {
  const parts = ["gone"];
  parts.push(passToken("gone-ledger", () => {
    try {
      // Not stamp-memo's stampOf: no ctime here, so a chmod or a link-count change alone reads nothing again.
      const st = statSync(ledgerFile(), { bigint: true });
      return `${st.ino}:${st.size}:${st.mtimeNs}`;
    } catch {
      return "absent";
    }
  }));
  const pass: GonePass = {
    // A parent folder's names are joined and sorted once for the pass, however many gone trees sit under it, and a
    // folder's presence is asked once.
    siblings: (parent) => passToken(`gone-siblings:${parent}`, () => {
      try {
        return siblingFolders(parent);
      } catch {
        return [];
      }
    }),
    there: (dir) => passToken(`gone-there:${dir}`, () => existsSync(dir)),
  };
  for (const cwd of [...new Set([...others, ...besideGone(path, 4, pass)])]) {
    if (!cwd || !pass.there(cwd)) {
      parts.push(`${cwd}=absent`);
      continue;
    }
    // Not a checkout: the read skips it (no base there) until a `.git` appears.
    if (!pass.there(join(cwd, ".git"))) {
      parts.push(`${cwd}=no-git`);
      continue;
    }
    const refs = repoRefsToken(cwd);
    if (refs === null) return null;
    parts.push(`${cwd}=${refs}`);
  }
  return parts.join("\0");
}

/** Nothing running: its answer stands while the trees' stamps hold (§app/idle-git-cache), with no re-read by age.
    A gone folder has no stamp that moves with its branch, so a session with one keeps the 20 s
    cadence unless every tree is merged (settled). */
function idleStamps(s: SessionSummary, value: SessionReadiness | undefined, stamps: string | undefined): string | undefined {
  if (!stamps || runningNow(s) || !value?.trees.length) return undefined;
  if (value.trees.every((t) => t.state === "merged")) return stamps;
  // A gone folder whose answer can't be pinned (no goneStamp): the 20 s cadence.
  return stamps.split("\n").includes("gone") ? undefined : stamps;
}

function dirtyTtlFor(s: SessionSummary, treePath: string, fresh: boolean): number {
  if (fresh) return 0;
  const before = cache.get(s.path)?.value?.trees.find((t) => t.path === treePath);
  return !runningNow(s) && before?.state === "merged" ? IDLE_DIRTY_TTL_MS : DIRTY_TTL_MS;
}

/** The row's state the answer depends on besides git: a change re-reads at once. */
const rowKey = (s: SessionSummary) =>
  JSON.stringify([s.lastActiveAt, s.busy, s.activity?.state ?? null, s.workers?.working ?? s.live?.workers?.working ?? 0, s.align?.openQuestions ?? 0, s.signals?.turnId ?? null, !!s.archived, !!s.live]);

const runningNow = (s: SessionSummary) => s.busy || s.activity?.state === "working" || (s.workers?.working ?? s.live?.workers?.working ?? 0) > 0;

/** Archived, not open in a TUI and nothing running: its answer stands until the file or row moves,
    or someone inspects its worktrees. */
const parked = (s: SessionSummary) => !!s.archived && !s.live && !runningNow(s);

/** Sessions readiness never covers. */
const excluded = (s: SessionSummary) => !!(s.workerSession || isQuietChat(s) || s.overseer || s.projectOverseer || s.baton || s.target);
/** Sessions whose list row carries its branches (SessionSummary.branches): every one whose chat shows the worktrees
    control, i.e. all but the Overseers (ChatView.tsx), and never a merge-queue chat (left out of every list).
    Readiness itself still covers fewer (`excluded`): a worker's, a baton's or a target's background read computes
    its branches only, and never makes it a branch's owner. */
const branchesCovered = (s: SessionSummary) => !(s.overseer || s.projectOverseer || isQuietChat(s));

/**
 * The session's readiness as it will read once its turn ends: its file read now, with nothing running
 * (an offer's conditions are asked mid-turn, §chat.offers/conditions). Publishes nothing and caches
 * nothing; undefined when readiness doesn't cover the session or it tracks no worktree.
 */
export async function idleReadinessOf(s: SessionSummary): Promise<SessionReadiness | undefined> {
  if (excluded(s)) return undefined;
  let size: number;
  try {
    size = statSync(s.path).size;
  } catch {
    return undefined;
  }
  const { facts } = await readReadinessScan(s.path, size, null);
  if (!facts) return undefined;
  const idle: SessionSummary = { ...s, busy: false, activity: undefined, workers: undefined, ...(s.live ? { live: { ...s.live, workers: undefined } } : {}) };
  return computeReadiness(idle, facts, () => false);
}

async function refresh(input: RefreshInput, together?: Map<string, unknown>): Promise<void> {
  const s = input.row;
  const current = () => {
    if (active.get(s.path) !== input || queued.has(s.path)) return false;
    const latest = fileInput(s);
    if (!sameInput(input, latest)) {
      queued.set(s.path, latest);
      return false;
    }
    return true;
  };
  if (input.file === "missing") {
    if (current()) { cache.delete(s.path); checksBySession.delete(s.path); remindBySession.delete(s.path); heldBySession.delete(s.path); failedBySession.delete(s.path); }
    return;
  }
  const prev = cache.get(s.path);
  // A reading the session list's saved copy kept from before a restart: it stands only for the very same file.
  const kept = prev ? undefined : restored.get(s.path);
  restored.delete(s.path);
  const seed = kept && kept.file === input.file ? kept : undefined;
  if (seed) readinessScanWork.restored++;
  // A rewrite/replacement must not reuse compact entries just because the byte count grew: the same
  // file may carry on only past bytes its scan's hash proves (readReadinessScan), a new inode never.
  const unchanged = prev?.file === input.file;
  const previousScan = unchanged || (prev?.scan?.found && sameInode(prev.file, input.file)) ? prev!.scan : null;
  // The same bytes: their facts stand, and an aged read costs no file read (it is here for Git's sake).
  const { scan, facts } = unchanged && prev.scan?.found && prev.facts
    ? { scan: prev.scan, facts: prev.facts }
    : seed
      ? { scan: { size: seed.size, found: true }, facts: seed.facts }
      : await readReadinessScan(s.path, input.size, previousScan, unchanged);
  if (!current()) return;
  const fresh = forced.delete(s.path) || !prev || prev.key !== input.key || prev.file !== input.file;
  const longDirty = !fresh && !!facts?.trees.some((t) => dirtyTtlFor(s, t.path, false) > DIRTY_TTL_MS);
  // Taken before Git is read: a commit landing during the read is never certified as seen.
  const before = facts ? stampsOf(facts.trees.filter((t) => t.status !== "dropped" && t.session === s.id).map((t) => t.path), together) : undefined;
  const watch = facts ? watchStamp(facts, s.id) : undefined;
  const pushAt = facts ? pushStampOf(s, facts) : null;
  // Readiness only for the sessions it covers; the others' reads are for their branches alone.
  const value = facts && !excluded(s) ? await computeReadiness(s, facts, current, fresh) : undefined;
  if (!current()) return;
  const branches = facts ? await computeBranches(s, facts) : undefined;
  if (!current()) return;
  // A push answer nothing pins can only age: such a session keeps the 20 s cadence while its push is pending.
  const stamps = pushAt === null && value?.pushPending ? undefined : idleStamps(s, value, before);
  const push = pushAt ?? undefined;
  const replyHeads = facts ? await headsAtReply(s, facts, prev?.replyHeads) : undefined;
  if (!current()) return;
  const heard = replyHeads ? { replyHeads } : {};
  cache.set(s.path, { scan, facts, ...(value ? { value } : {}), ...(branches ? { branches } : {}), key: input.key, file: input.file, at: deps.now(), row: s, longDirty, ...(stamps ? { stamps } : {}), ...(watch ? { watch } : {}), ...(push !== undefined ? { push } : {}), ...heard });
  // The saved copy keeps the reading of a file that holds the marker: told only when what it keeps of it moved (a
  // first read that took its seed from that copy, or found the same facts again, leaves it as it was).
  if (scan?.found && facts && (!prev || prev.file !== input.file) && !sameSaved(prev ? savedOf(prev) : kept, savedReadinessOf(s.path))) readingsStored.notify();
  if (value) await nudgeSpecs(s, value);
  if (value) await tellFailedAnswers(s);
  if (facts && value && (await checkFollowUps(s, facts, value).catch(() => false))) {
    if (!current()) return;
    const again = await computeReadiness(s, facts, current);
    if (current()) cache.set(s.path, { scan, facts, ...(again ? { value: again } : {}), ...(branches ? { branches } : {}), key: input.key, file: input.file, at: deps.now(), row: s, longDirty, ...(stamps ? { stamps } : {}), ...(watch ? { watch } : {}), ...(push !== undefined ? { push } : {}), ...heard });
  }
  // A new answer shows on the next listing: the session feed compares at once (§app.decisions/push)
  // instead of waiting for a listing that happens to come.
  const now = cache.get(s.path);
  if (JSON.stringify([now?.value ?? null, now?.branches ?? null, now?.replyHeads ?? null]) !== JSON.stringify([prev?.value ?? null, prev?.branches ?? null, prev?.replyHeads ?? null])) {
    // Only this row reads its answer: a listing that keeps rows builds this one again.
    sessionRowChanged(s.path);
    for (const fn of readinessListeners) {
      try {
        fn(s.path);
      } catch (err) {
        console.warn(`[readiness] a listener failed: ${(err as Error).message}`);
      }
    }
  }
}

/** Each tracked branch's head when the session's go-ahead ask was written: the newest commit at or
    before the reply. Asked only for such a reply, and once per reply and tree: a found head never moves. */
async function headsAtReply(s: SessionSummary, facts: FileFacts, before: Cached["replyHeads"]): Promise<Cached["replyHeads"]> {
  const ask = deps.goAsk?.(s.id);
  if (!ask) return undefined;
  const heads: Record<string, string> = before?.turnId === ask.turnId ? { ...before.heads } : {};
  for (const t of facts.trees) {
    if (t.status === "dropped" || heads[t.path] || !existsSync(t.path)) continue;
    const r = await deps.git(["rev-list", "-1", `--before=${Math.floor(ask.replyAt / 1000)}`, t.branch, "--"], { cwd: t.path }).catch(() => null);
    const sha = r?.code === 0 ? r.stdout.trim() : "";
    if (sha) heads[t.path] = sha;
  }
  return { turnId: ask.turnId, heads };
}

/**
 * What the go-ahead check reads for a listed row (signals-store.ts settleGoAsk): every worktree the
 * session tracks, inherited ones too, but for an empty leftover, from the last background read and the
 * queue's newest view. No Git, no file read. Undefined when it tracks none or hasn't been read yet;
 * empty when every tree is a leftover, which covers nothing.
 */
export function askTreesOf(s: Pick<SessionSummary, "id" | "path" | "readiness" | "signals">): AskTree[] | undefined {
  const hit = cache.get(s.path);
  const trees = hit?.facts?.trees.filter((t) => t.status !== "dropped");
  if (!trees?.length) return undefined;
  const heads = hit!.replyHeads?.turnId === s.signals?.turnId ? hit!.replyHeads?.heads : undefined;
  return trees.flatMap((t) => {
    const own = s.readiness?.trees.find((r) => r.path === t.path);
    if (own && isEmptyLeftover(own)) return [];
    const reading = hit!.branches?.find((b) => b.row.path === t.path);
    // Read, and left out of the rows: a main checkout, attached before that was refused.
    if (hit!.branches && !reading) return [];
    // An inherited empty leftover, by the same test: uncommitted files, or none read, still hold the ask.
    if (!own && reading?.leftover) return [];
    const row = reading ? joinBranches([reading], deps.queueNow)[0] : undefined;
    const began = reading?.root ? deps.queueBegan?.(reading.root, t.branch) : undefined;
    return [{
      merged: own ? !!own.merged : !!row?.mergedInto || row?.status === "merged",
      ...(heads?.[t.path] ? { headAtReply: heads[t.path] } : {}),
      ...(row?.queue ? { entry: { state: row.queue.state, commit: row.queue.commit, ...(began !== undefined ? { began } : {}) } } : {}),
    }];
  });
}

/** Whether the session list's row for a tree says it has no commit of its own, from the last background read. */
export const emptyBranchRow = (sessionPath: string, treePath: string): boolean => !!cache.get(sessionPath)?.branches?.some((b) => b.row.path === treePath && b.row.noCommits);

/** Trees whose Git inputs were stamped (the idle read-out's bound for the watch's file-system calls). */
let watchTrees = 0;

/** A session's own trees' Git inputs, or undefined when none can be read. */
function watchStamp(facts: FileFacts, sessionId: string, together?: Map<string, unknown>): string | undefined {
  const trees = facts.trees.filter((t) => t.status !== "dropped" && t.session === sessionId);
  if (!trees.length || !deps.inputsStamp) return undefined;
  watchTrees += trees.length;
  const parts = trees.map((t) => deps.inputsStamp!(t.path, t.baseBranch, together) ?? "unreadable");
  return parts.join("\n");
}

/** What a session's "pushed" answer rests on (mergePushed): its newest merge's `refs/remotes/origin/<target>`, with
    packed-refs and HEAD, as stat stamps (no Git). "" with no merge; null when nothing pins it (a reftable store, a
    folder gone, a target that isn't a plain ref name). */
function pushStampOf(s: SessionSummary, facts: FileFacts): string | null {
  const newest = facts.merges.at(-1);
  if (!newest) return "";
  if (!/^[\w./-]+$/.test(newest.target) || newest.target.includes("..")) return null;
  const own = facts.trees.some((t) => t.path === newest.path && t.status !== "dropped" && t.session === s.id && !isMainCheckout(t.path));
  return deps.refsStamp?.(own ? newest.path : s.cwd, [`refs/remotes/origin/${newest.target}`]) ?? null;
}

/**
 * The session feed's readiness watch (§app.decisions/push), every few seconds while the feed runs:
 * per row readiness tracks, its trees' Git inputs as stat stamps (no Git spawned). A row whose
 * stamps moved (a commit, add, checkout or base move made with no session-file write) is re-read
 * alone, at once; its new answer starts a listing (refresh). Parked rows, rows whose trees are all
 * merged, and rows already being read are skipped. Returns how many rows it queued.
 */
export function checkReadinessInputs(): number {
  const done = fsWork();
  const trees = watchTrees;
  try {
    return checkInputs();
  } finally {
    done("readiness watch", watchTrees - trees);
  }
}

function checkInputs(): number {
  let n = 0;
  // One pass, one synchronous run: what its rows' trees share (a repository's refs, its queue's target) is read once.
  const together = new Map<string, unknown>();
  for (const [path, hit] of cache) {
    if (!hit.facts || active.has(path) || queued.has(path) || parked(hit.row)) continue;
    // A merge waiting for its push: its remote-tracking ref moving (a push, a fetch) reads it again, merged or not.
    const pushed = !!hit.value?.pushPending && hit.push !== undefined && pushStampOf(hit.row, hit.facts) !== hit.push;
    if (!pushed) {
      if (!hit.watch) continue;
      if (hit.value?.trees.length && hit.value.trees.every((t) => t.state === "merged" || t.state === "removed")) continue;
      if (watchStamp(hit.facts, hit.row.id, together) === hit.watch) continue;
    }
    forced.add(path);
    forgetDrainPass();
    queued.set(path, fileInput(hit.row));
    n++;
  }
  if (n) void drain();
  return n;
}

/** The place a request to a branch's chat names it in (§chat.merge-queue/requests). */
const placeWords = async (path: string): Promise<{ place?: string }> => {
  const label = (await deps.branchPlace?.(path).catch(() => undefined))?.label;
  return label ? { place: label } : {};
};

/** Tries for a request about a tree's drafts under way (askAboutDrafts), by chat, tree, commit and the chat's file as it was. */
const draftAsks = new Set<string>();

/** Tell an idle chat once per head commit what doesn't fit in the drafts of a branch it finished
    (§chat.worktrees/landing-specs). An answer from while it worked may name what it has fixed since, or be of a try that
    failed by itself, so what is sent rests on a try begun now. Nothing is sent when a turn began meanwhile: the reading
    at its end asks for itself. The chat counts as told only once the request is sent. */
async function askAboutDrafts(s: SessionSummary, t: { path: string; branch: string }, commit: string): Promise<void> {
  const file = cache.get(s.path)?.file, key = [s.path, t.path, commit, file].join("\n");
  if (draftAsks.has(key)) return;
  draftAsks.add(key);
  const attempt = (done: () => void, again?: true) => deps.docsPreview!(t.path, commit, deps.draftsHash?.(t.path)?.hash ?? "", done, again);
  const stands = () => {
    const c = cache.get(s.path), row = (queued.get(s.path) ?? active.get(s.path))?.row ?? c?.row;
    return !!row && !runningNow(row) && !row.archived && !row.live && c?.file === file && fileInput(row).file === file && !deps.approvedAt?.(t.path, t.branch, commit) && deps.landing.nudgeDue(s.id, t.path, commit);
  };
  try {
    await new Promise<void>((done) => { if (attempt(done, true) !== "pending") done(); });
    const place = await placeWords(t.path);
    // As the drafts are now: changed since that try began, they are tried again, and that answer reads the chat again.
    const answer = attempt(() => requeue(s.path));
    if (answer === "pending") return;
    if (!answer.problems.length) return requeue(s.path); // its row said they don't fit
    if (!stands()) return;
    const id = await deps.nudge!(s.path, docsNudgeText(t.branch, commit, answer.problems), { kind: "drafts", branch: t.branch, ...place });
    deps.landing.nudge(s.id, t.path, commit);
    if (typeof id === "string") deps.landing.asked(s.id, t.path, commit, id, "drafts");
  } catch (err) {
    console.warn(`[readiness] docs nudge to ${s.path}: ${(err as Error).message}`);
  } finally {
    draftAsks.delete(key);
  }
}

/** Once per head commit, tell a session whose finished branch's drafts wouldn't land with it what doesn't fit, when it
    is idle (§chat.worktrees/landing-specs): never the user, never again for that commit. */
async function nudgeSpecs(s: SessionSummary, value: SessionReadiness): Promise<void> {
  const send = deps.nudge;
  if (!send || s.archived || s.live) return;
  const idle = !runningNow(s);
  for (const t of value.trees) {
    const l = t.landing;
    if (!idle || l?.state !== "specs" || l.specsWhy || !l.docs?.problems?.length || deps.approvedAt?.(t.path, t.branch, l.commit)) continue;
    if (deps.docsPreview && deps.landing.nudgeDue(s.id, t.path, l.commit)) void askAboutDrafts(s, t, l.commit);
  }
  // A branch the chat marked done that something of its own still holds: tell it once per head commit, when it is idle
  // or its reply tells the user to land it (al_1 q3). Never the mark reminder: the mark stands.
  for (const h of heldBySession.get(s.path) ?? []) {
    if (!idle && !h.replied) continue;
    if (!deps.landing.tell(s.id, h.path, h.commit)) continue;
    void (async () => {
      const id = await send(s.path, heldMarkText(h.branch, h.commit, h.blockers), { kind: "blocked", branch: h.branch, ...(await placeWords(h.path)) });
      if (typeof id === "string") deps.landing.asked(s.id, h.path, h.commit, id, "blocked");
    })().catch((err) => console.warn(`[readiness] held mark note to ${s.path}: ${(err as Error).message}`));
  }
  // The chat told the user to land a branch it hasn't marked done: remind it once per head commit (q5).
  for (const b of remindBySession.get(s.path) ?? []) {
    if (!deps.landing.remind(s.id, b.path, b.commit)) continue;
    void (async () => {
      const id = await send(s.path, markReminderText(b.branch, b.commit, b.path), { kind: "blocked", branch: b.branch, ...(await placeWords(b.path)) });
      if (typeof id === "string") deps.landing.asked(s.id, b.path, b.commit, id, "blocked");
    })().catch((err) => console.warn(`[readiness] mark reminder to ${s.path}: ${(err as Error).message}`));
  }
}

/** Tell the chat that marked a branch what an extension found failing there, once per commit and extension
    (§app.extensions/ready-ask): a request where the merge queue serves the repo, once the chat is idle; elsewhere a
    hidden note, which starts no turn. A request counts as told only once it is sent: a server that stops before that, or
    a send that fails, leaves it to the next reading, or to a note that waited already. */
async function tellFailedAnswers(s: SessionSummary): Promise<void> {
  if (s.archived || s.live) return;
  for (const f of failedBySession.get(s.path) ?? []) {
    if (f.served ? !deps.nudge || runningNow(s) : !deps.quietNote) continue;
    const of = { ext: f.ext, path: f.path, commit: f.commit };
    const text = failedAnswerText(f);
    if (!f.served) {
      deps.quietNote!(s.id, text, of);
      continue;
    }
    if (!deps.landing.claimFailed(s.id, of)) continue;
    const send = deps.nudge!;
    void (async () => {
      const id = await send(s.path, `${MERGE_QUEUE_SENT_PREFIX} ${text}`, { kind: "blocked", branch: f.branch, ...(await placeWords(f.path)) });
      deps.landing.tellFailed(s.id, of);
      if (typeof id === "string") deps.landing.asked(s.id, f.path, f.commit, id, "blocked");
    })()
      .catch((err) => {
        deps.landing.releaseFailed(s.id, of);
        console.warn(`[readiness] ${f.ext}'s failed answer to ${s.path}: ${(err as Error).message}`);
      });
  }
}

/**
 * A repo's merge queue was switched on or off (al_1 a6): every chat with a worktree of `root` reads its readiness
 * again now, so Ready to land, Land and the landing prompts follow the switch at once, never at the next slow read.
 * How many were asked.
 */
export function rereadRepo(root: string): number {
  forgetServedReads();
  let n = 0;
  for (const [path, c] of cache) {
    if (!c.facts?.trees.some((t) => t.path === root || linkedCheckoutOf(t.path) === root)) continue;
    requeue(path);
    n++;
  }
  return n;
}

/** Something read a worktree's uncommitted state at a look (Land, refused for its files): every chat tracking it reads
 * its readiness again now, dirty state included. How many were asked. */
export function rereadTree(path: string): number {
  const key = canonical(path);
  let n = 0;
  for (const [session, c] of cache) {
    if (!c.facts?.trees.some((t) => canonical(t.path) === key)) continue;
    requeue(session);
    n++;
  }
  return n;
}

/** Read a session's readiness again soon (Sova's try of its drafts has answered). */
/** Read a session's readiness again now (a fact outside Git moved: a dry run of its branch ended). */
export function rereadReadiness(path: string): void {
  requeue(path);
}

function requeue(path: string): void {
  const row = cache.get(path)?.row ?? active.get(path)?.row;
  if (!row) return;
  forgetDrainPass();
  forced.add(path);
  if (!queued.has(path)) queued.set(path, fileInput(row));
  void drain();
}

// ---- Sova's try of a head's drafts (§chat.worktrees/ready-to-land) --------------------------------------

// previewDocs and previewOf live in docs-preview.ts (the merge queue's sent-back entries use the same check).

function drain(): Promise<void> {
  draining ??= (async () => {
    while (queued.size || answered.size) {
      if (!queued.size) {
        const path = answered.values().next().value!;
        answered.delete(path);
        const row = cache.get(path)?.row;
        if (!row) continue;
        // Whole, as any reading asked for: this one moves the stamps later looks go by.
        forced.add(path);
        queued.set(path, fileInput(row));
      }
      const [path, input] = queued.entries().next().value as [string, RefreshInput];
      queued.delete(path);
      answered.delete(path);
      active.set(path, input);
      try {
        // Its file-system calls, as an upper bound (an awaited read: whatever ran meanwhile counts too).
        const done = fsWork();
        // One drain is one pass over the sessions due (§app.idle-git-cache): what their gone trees have in common (a
        // repository's branch list, a parent folder's entries, a gone folder's own folders, the removal ledger's stat) is
        // read once for them; forgetDrainPass starts it over once something has moved.
        await refresh(input, drainTokens()).catch((err) => console.warn(`[readiness] ${path}: ${(err as Error).message}`));
        done("readiness read", 1);
      } finally {
        if (active.get(path) === input) active.delete(path);
        if (!queued.has(path)) readIn(path);
      }
    }
  })().finally(() => {
    drainPass = null;
    draining = null;
    // Asked for between the last look and now.
    if (queued.size || answered.size) void drain();
  });
  return draining;
}

/** Resolves once none of these chats has a reading queued or under way that was asked for by now. Not when the drain
    ends: an extension's answers can keep that going (`answered`). */
function readsIn(paths: Iterable<string>): Promise<void> {
  const left = new Set([...paths].filter((p) => queued.has(p) || active.has(p)));
  if (!left.size) return Promise.resolve();
  void drain();
  return new Promise((go) => waitingFor.add({ paths: left, go }));
}
function readIn(path: string): void {
  for (const w of waitingFor) {
    w.paths.delete(path);
    if (w.paths.size) continue;
    waitingFor.delete(w);
    w.go();
  }
}

/** What one listing's rows have in common stat'ed once (WorktreeInsights.quietStamp): a listing checks its rows in one
    synchronous run, and this goes with it, so a listing's stamps are as old as its start and no older. */
let oneListing: Map<string, unknown> | null = null;
function listingStats(): Map<string, unknown> {
  if (!oneListing) {
    oneListing = new Map();
    queueMicrotask(() => { oneListing = null; });
  }
  return oneListing;
}

/**
 * A row's readiness as last computed; queues a fresh read when the file or the row's state moved,
 * or (for a file that tracks worktrees) the answer is older than READINESS_TTL_MS: git moves on
 * its own. A file that never wrote a `worktrees` entry is searched again only when it changed.
 */
export function readinessOverlay(s: SessionSummary): SessionReadiness | undefined {
  const done = fsWork();
  try {
    return overlayOf(s);
  } finally {
    // What a listing's look at the row went over: the row, and each tree its answer holds.
    done("readiness listing", 1 + (cache.get(s.path)?.value?.trees.length ?? 0));
  }
}

function overlayOf(s: SessionSummary): SessionReadiness | undefined {
  // A session readiness doesn't cover still has its branches read (branchesOverlay), never its readiness.
  if (!branchesCovered(s)) return undefined;
  const shown = (v: SessionReadiness | undefined) => (excluded(s) ? undefined : v);
  const hit = cache.get(s.path);
  // A file the list's own read of it (its stamp now) found no `worktrees` entry in, already read here as having none:
  // nothing to read and nothing to stat (idle CPU a8: most rows of a big list never tracked a worktree).
  const listed = readinessMarkers.lookup(s.path);
  if (listed && !listed.found && hit?.scan && !hit.scan.found && listed.size === hit.scan.size && !active.has(s.path) && !queued.has(s.path)) return shown(hit.value);
  const input = overlayInput(s);
  const flight = active.get(s.path);
  if (flight) {
    // The reading under way is this row's: what was queued for it goes, but never a re-read something asked for since
    // the reading began (it may have read that something before it changed). A re-read asked for before is `forced`
    // only until its reading takes it (refresh), so this keeps each at most once.
    if (!sameInput(flight, input) || (queued.has(s.path) && forced.has(s.path))) queued.set(s.path, input);
    else queued.delete(s.path);
    return shown(hit?.value);
  }
  // An idle answer stands while its trees' stamps and its push ref stay put: no re-read by age (§app/idle-git-cache).
  const idleHit = !!hit?.stamps && !runningNow(s);
  const treesMoved = idleHit && (stampsOf(hit!.value?.trees.map((t) => t.path) ?? [], listingStats()) !== hit!.stamps || (hit!.push !== undefined && !!hit!.facts && pushStampOf(s, hit!.facts) !== hit!.push));
  if (treesMoved) {
    forgetDrainPass();
    forced.add(s.path);
  }
  const moved = !hit || hit.key !== input.key || hit.file !== input.file || treesMoved;
  const aged = !parked(s) && !idleHit && !!hit?.scan?.found && deps.now() - hit.at >= READINESS_TTL_MS;
  if (moved || aged) {
    if (!moved) noteTimerWork("readiness re-read by age");
    queued.set(s.path, input);
    void drain();
  }
  return shown(hit?.value);
}

/**
 * For rows a listing keeps instead of building again (sessions-index.ts): what readinessOverlay
 * would queue for them, which with their file and row unchanged is a read due by age or by its
 * trees' Git stamps, or one with no answer yet (never read, or its read failed): only those rows are looked at.
 */
export function readinessDue(rows: readonly SessionSummary[]): void {
  for (const s of rows) {
    const hit = cache.get(s.path);
    // No answer yet (never read, or its read failed): asked again, as a build of the row would.
    if (!hit || hit.scan?.found || hit.stamps) readinessOverlay(s);
  }
}

/** Every listed session's readiness, and the follow-up store kept to listed sessions. */
export function pruneReadiness(listed: readonly SessionSummary[]): void {
  const paths = new Set(listed.map((s) => s.path));
  for (const k of cache.keys()) if (!paths.has(k)) cache.delete(k);
  for (const k of restored.keys()) if (!paths.has(k)) restored.delete(k);
  for (const k of listedInputs.keys()) if (!paths.has(k)) listedInputs.delete(k);
  for (const k of answered) if (!paths.has(k)) answered.delete(k);
  for (const k of queued.keys()) if (!paths.has(k)) (queued.delete(k), !active.has(k) && readIn(k));
  for (const k of active.keys()) if (!paths.has(k)) active.delete(k);
  for (const k of forced) if (!paths.has(k)) forced.delete(k);
  for (const k of checksBySession.keys()) if (!paths.has(k)) checksBySession.delete(k);
  for (const k of remindBySession.keys()) if (!paths.has(k)) remindBySession.delete(k);
  for (const k of heldBySession.keys()) if (!paths.has(k)) heldBySession.delete(k);
  for (const k of failedBySession.keys()) if (!paths.has(k)) failedBySession.delete(k);
  deps.followUps?.prune(new Set(listed.map((s) => s.id)));
}

/** A session's last check run and each tracked worktree's newest commit time, as the last
    readiness read saw them (sova_session's Merge line, §app.overseer/session-truth). */
export interface ReadinessChecks {
  lastCheck?: LastCheck;
  /** Tree path → the chat's check run that blocks it now (its failing run with no newer evidence), when one does. */
  blocking?: Record<string, LastCheck>;
  /** Tree path → its newest commit's time (ms). */
  heads: Record<string, number>;
}
const checksBySession = new Map<string, ReadinessChecks>();
export function readinessChecksOf(sessionPath: string): ReadinessChecks | undefined {
  inspected(sessionPath);
  return checksBySession.get(sessionPath);
}

/** The last background answer for a session, without queueing a read: `known` false while it was
    never read (right after a start), so a reader tells "not read yet" from "tracks nothing"
    (the Overseer's roundup and the schedules read it so). `at` is when it was computed. */
export function readinessReading(sessionPath: string): { known: false } | { known: true; at: number; value?: SessionReadiness } {
  const hit = cache.get(sessionPath);
  if (!hit) return { known: false };
  return { known: true, at: hit.at, ...(hit.value ? { value: hit.value } : {}) };
}

/**
 * Ask for a reading of every row readiness covers but has none for (or whose file or row moved), and
 * a fresh one of every parked row whose reading is older than READINESS_TTL_MS, whatever it found (as
 * an inspection would), then wait for those reads for at most `waitMs` (the roundup,
 * §app.overseer/roundup). It never waits past the bound. Returns the paths whose read is still queued
 * or running afterwards: their reading, if any, is the old one.
 */
export async function settleReadiness(rows: readonly SessionSummary[], waitMs: number): Promise<Set<string>> {
  const asked: string[] = [];
  for (const s of rows) {
    if (excluded(s)) continue;
    const hit = cache.get(s.path);
    if (hit && parked(s) && deps.now() - hit.at >= READINESS_TTL_MS && !active.has(s.path) && !queued.has(s.path)) {
      forced.add(s.path);
      queued.set(s.path, fileInput(s));
      asked.push(s.path);
      continue;
    }
    readinessOverlay(s);
    if (!hit || queued.has(s.path) || active.has(s.path)) asked.push(s.path);
  }
  const pending = () => new Set(asked.filter((p) => queued.has(p) || active.has(p)));
  if (!asked.length) return pending();
  if (queued.size) void drain();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const waited = new Promise<void>((done) => {
    timer = setTimeout(done, Math.max(0, waitMs));
  });
  try {
    await Promise.race([readsIn(asked), waited]);
  } finally {
    clearTimeout(timer);
  }
  return pending();
}

/** Archived, not open in a TUI and nothing running: a reading readiness refreshes only on inspection. */
export const readinessParked = (s: SessionSummary): boolean => parked(s);

/** Whether readiness ever covers this session (worker, Overseer, baton and remote sessions never). */
export const readinessCovers = (s: SessionSummary): boolean => !excluded(s);

/** A worktree's readiness from the session's cached answer (the Session tab's rows). */
export function treeReadinessOf(sessionPath: string, treePath: string): WorktreeReadiness | undefined {
  inspected(sessionPath);
  return cache.get(sessionPath)?.value?.trees.find((t) => t.path === treePath);
}

/** Old files (old-scans.ts) keep their scan as `{size, found}` and their facts: an unchanged file reuses
    them (refresh), and a grown one, with no entries to carry on from, is read again from its start. */
export function releaseOldReadinessScans(now: number = Date.now()): void {
  for (const [k, c] of cache) {
    if (!c.scan?.entries || c.file === "missing") continue;
    const mtimeMs = (JSON.parse(c.file) as number[])[3];
    if (typeof mtimeMs === "number" && isOldFile(mtimeMs, now)) cache.set(k, { ...c, scan: { size: c.scan.size, found: c.scan.found } });
  }
}

/** An explicit look: the cached answer stands for this call, and one fresh read of every tree,
    dirty state included, is queued (joining any queued or active one) for a parked session whose
    answer is older than READINESS_TTL_MS, a session whose trees' dirty readings may have stood
    IDLE_DIRTY_TTL_MS (§chat.worktrees/dirty-freshness), or an idle one whose answer is
    DIRTY_TTL_MS old (§app/idle-git-cache). */
function inspected(sessionPath: string): void {
  const hit = cache.get(sessionPath);
  if (!hit || !hit.scan?.found) return;
  const age = deps.now() - hit.at;
  if (parked(hit.row) ? age < READINESS_TTL_MS : !hit.longDirty && !(hit.stamps && age >= DIRTY_TTL_MS)) return;
  if (active.has(sessionPath) || queued.has(sessionPath)) return;
  forced.add(sessionPath);
  queued.set(sessionPath, fileInput(hit.row));
  void drain();
}

/** Sova's cleanup removed these worktrees (§chat.worktrees/cleanup): every session tracking one
    re-reads now, its dirty readings included, the way an index or HEAD change does, and a read in
    flight is superseded. Resolves once those reads are in, so the very next look is current. */
export async function worktreesRemoved(paths: readonly string[]): Promise<void> {
  if (paths.length === 0) return;
  for (const p of paths) deps.insights.forget?.(p);
  const gone = new Set(paths.map(canonical));
  forgetDrainPass();
  const reread = (path: string, input: RefreshInput) => {
    forced.add(path);
    queued.set(path, { ...input });
  };
  for (const [path, hit] of cache) if (hit.facts?.trees.some((t) => gone.has(canonical(t.path)))) reread(path, fileInput(hit.row));
  // A read in flight may have seen the folder before it went: it never installs.
  for (const [path, input] of active) if (!queued.has(path)) reread(path, input);
  await readsIn(queued.keys());
}

/** Tests: wait for the background reads, and start over. */
export const readinessIdle = (): Promise<void> => draining ?? Promise.resolve();
export function resetReadiness(): void {
  cache.clear();
  restored.clear();
  listedInputs.clear();
  queued.clear();
  answered.clear();
  resetFailedClaims();
  for (const w of waitingFor) w.go();
  waitingFor.clear();
  active.clear();
  forced.clear();
  checksBySession.clear();
  remindBySession.clear();
  heldBySession.clear();
  failedBySession.clear();
  draftAsks.clear();
  realWorkSeen.clear();
  restartBySha.clear();
  mergedSeen.clear();
  serverCheckout = null;
  deps = defaultDeps();
}
