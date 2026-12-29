// The project page's coding sessions (§app/project-overseer): what they start in, their
// worktrees and the operator's Merge and Remove, and the commit a promotion makes. Pure rules the
// panel renders, so they run under tsx --test.

import { settingsPath } from "../../shared/settings-screen-names";
import type { PromoteResult } from "../../shared/decisions";
import { codingModeWords, type CodingModeNow, type CodingSession, type CodingWorktree } from "../../shared/project-overseer";
import type { SessionSummary } from "../../shared/protocol";

/** The read-only line under "Coding sessions' mode": what a coding session started now gets (this computer's
    defaults) and how to change it, split so the mode words go in mono. */
export function codingModeHint(now: CodingModeNow): { before: string; mode: string; after: string } {
  const mode = codingModeWords(now);
  // An older server sends no profile: its default helpers' name stands in, as before. A profile that
  // names none (an older server's Off) gets no name: the line says the default profile instead.
  const profile = now.profile ?? (now.subagents ? { id: now.subagents.id, name: now.subagents.name } : null);
  return !profile || profile.id === "off"
    ? { before: "Coding sessions start on this computer's default profile, in ", mode, after: `. Make Default in ${settingsPath("profiles")} changes it.` }
    : { before: `Coding sessions start on ${profile.name}, in `, mode, after: `: this computer's default profile. Make Default in ${settingsPath("profiles")} changes it.` };
}

// ---- coding sessions and their worktrees ------------------------------------------------------------

type Row = Pick<CodingWorktree, "state" | "path" | "running" | "workers" | "merged" | "branchGone"> & Partial<Pick<CodingWorktree, "inTarget" | "ahead" | "uncounted" | "head" | "base">>;

/** Why a gesture can't run now (the disabled reason), or null when it can. */
export type Gate = string | null;

function busyGate(w: Row): Gate {
  if (w.path === null) return "On another host";
  if (w.running) return "Session working";
  if (w.workers > 0) return "Workers running";
  return null;
}

/** The merge line's words before its target (the caller adds the target and the last merge's time), or null:
    merged; merged before, with commits since (git, not the record, says it is merged). */
export function mergeNote(w: Pick<CodingWorktree, "state" | "merged" | "mergedAt" | "newSinceMerge">): string | null {
  if (w.merged) return w.state === "merged" || w.mergedAt ? "Merged into" : null;
  const n = w.newSinceMerge ?? 0;
  if (!w.mergedAt || n < 1) return null;
  return `${n} new commit${n === 1 ? "" : "s"} since the last merge into`;
}

/** Land is offered on a branch not yet in its target: open, or its folder gone (removed or missing) before a merge.
    Never on one that only took its target in: it is there already, with nothing to land; nor once that target is deleted
    or renamed, when git counts none of its own on a branch that moved. */
export const offersMerge = (w: Row): boolean => (w.state === "open" || w.state === "removed" || w.state === "missing") && !w.merged && !w.inTarget && !w.branchGone && !(w.ahead === 0 && !w.uncounted && !!w.head && w.head !== w.base);
/** Remove Worktree is offered while the worktree folder is there, and on one missing on this computer: git still lists it,
    and its build holds its gap until it is removed. */
export const offersRemove = (w: Row): boolean => w.state === "open" || w.state === "merged" || (w.state === "missing" && w.path !== null);

/** Remove Worktree's confirm, its folder and branch marked as code. The branch goes by git's ancestry (`inTarget`), not by
    the row's word: a merged one, and one that only took its target in, which has no commits of its own to keep. What is
    gone already is said so. */
export function removeSentence(w: Pick<CodingWorktree, "branch"> & Partial<Pick<CodingWorktree, "merged" | "inTarget" | "state" | "branchGone">>, folder: string): (string | { code: string })[] {
  const f = { code: folder };
  const b = { code: w.branch ?? "" };
  const stay = "The session and its transcript stay.";
  if (w.state === "missing") {
    if (w.branchGone) return [...(folder ? ["The folder ", f] : ["Its folder"]), " and the branch ", b, ` are already gone. ${stay}`];
    const fate = w.merged ? ["The merged branch ", b, " goes away. "] : w.inTarget ? ["The branch ", b, ", which has no commits of its own, goes away. "] : ["The branch ", b, " keeps its commits. "];
    // An older server doesn't send a missing folder's name.
    return [...(folder ? ["The folder ", f, " is already gone. "] : ["Its folder is already gone. "]), ...fate, stay];
  }
  if (w.branchGone) return ["The folder ", f, " goes away. The branch ", b, ` is already gone. ${stay}`];
  if (w.merged) return ["The folder ", f, " and the merged branch ", b, ` go away. ${stay}`];
  if (w.inTarget) return ["The folder ", f, " and the branch ", b, `, which has no commits of its own, go away. ${stay}`];
  return ["The folder ", f, " goes away. The branch ", b, " keeps its commits, and the session and its transcript stay."];
}

export const mergeGate = (w: Row): Gate => busyGate(w);
export const removeGate = (w: Row): Gate => busyGate(w);

/** The line about its worktree folder, or null: removed; on another host (its folder is there, not
    missing); missing only on the host that made it. */
export function folderNote(w: Pick<CodingWorktree, "state" | "path">): string | null {
  if (w.state === "removed") return "Worktree removed";
  if (w.state === "root") return null;
  if (w.path === null) return "On another host: its worktree is there.";
  return w.state === "missing" ? "Worktree folder missing" : null;
}

/** The row's meta line before its branch: "Started by you · idle · 2h ago" (time added by the caller). */
export const startedBy = (w: Pick<CodingWorktree, "startedBy" | "via" | "playbook">): string =>
  (w.playbook ? "Project verbs playbook run · " : "") +
  (w.startedBy === "overseer" ? "Started by the overseer" : w.via === "overseer" ? "Started by you, via the Overseer" : "Started by you");

/** Newest first. */
export const worktreeOrder = (ws: readonly CodingWorktree[]): CodingWorktree[] => [...ws].sort((a, b) => b.createdAt.localeCompare(a.createdAt));

// ---- the list first, git's facts after (§app.project-overseer/coding-worktrees, "Read in two steps") ----

/** A row as the page shows it: the recorded session, with git's facts once the branch read has them (`facts`). */
export type CodingRow = CodingSession & Partial<Omit<CodingWorktree, keyof CodingSession>> & { facts: boolean };

/** Before any read answers: the project's coding sessions this browser already holds from the session list. */
export function codingFromList(list: readonly SessionSummary[] | undefined, projectId: string): CodingSession[] {
  return (list ?? [])
    .filter((s) => s.project?.kind === "coding" && s.project.projectId === projectId)
    .map((s) => ({
      sessionId: s.id,
      path: s.path,
      title: s.title && s.title !== "Untitled" ? s.title : "",
      startedBy: s.project?.operator ? ("operator" as const) : ("overseer" as const),
      branch: null,
      base: null,
      target: null,
      running: !!s.busy,
      workers: (s.workers ?? s.live?.workers)?.working ?? 0,
      createdAt: s.createdAt,
    }));
}

/**
 * The rows the card lists, newest first: the recorded ones (the overseer read, else the session list's), each with
 * its branch read's facts once they arrive. The recorded row's working state and title are the fresher; the
 * branch read's own branch, target and adoption win once it has them (a `later` row adopts there); so is its archive
 * mark, set or gone. A row only the
 * branch read knows (started since) is listed too.
 */
export function codingRows(recorded: readonly CodingSession[] | undefined, fromList: readonly CodingSession[], trees: readonly CodingWorktree[] | undefined): CodingRow[] {
  const base = recorded ?? fromList;
  const byId = new Map((trees ?? []).map((t) => [t.sessionId, t]));
  const out: CodingRow[] = base.map((r) => {
    const t = byId.get(r.sessionId);
    byId.delete(r.sessionId);
    // The record's labels (the overseer read's, lib/label-show) ride along: the branch read carries none.
    return t ? { ...t, running: r.running, workers: r.workers, archived: r.archived, title: r.title || t.title, ...(r.labels ? { labels: r.labels } : {}), facts: true } : { ...r, facts: false };
  });
  if (recorded) for (const t of byId.values()) out.push({ ...t, facts: true });
  return out.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/** A branch gesture's reason while the row's branch facts haven't arrived. */
export const READING_BRANCH = "Reading its branch";

/** Land and Remove Worktree on a row: false when not offered, null when it can run, else the disabled reason.
    Before its branch facts arrive, a row with a recorded branch (not removed) offers both, disabled. `fresh`: the
    facts came from this page's own branch read; remembered ones (a reopened project, lib/page-cache) are shown but
    never acted on, so until the first fresh read lands both gestures are disabled too. */
export function rowGestures(r: CodingRow, fresh: boolean): { merge: Gate | false; remove: Gate | false } {
  if (!fresh || !r.facts || r.state === undefined) {
    const offered = !!r.branch && !r.removedAt;
    return { merge: offered ? READING_BRANCH : false, remove: offered ? READING_BRANCH : false };
  }
  const w = r as CodingRow & Row;
  return { merge: offersMerge(w) ? mergeGate(w) : false, remove: offersRemove(w) ? removeGate(w) : false };
}

// ---- the promotion's commit ----------------------------------------------------------------------

/**
 * What a promotion did to the project root's git history, as one line: the commit, or the
 * visible reason it made none. Null when the result carries no commit (a non-git root).
 */
export function promotionCommitLine(commit: PromoteResult["commit"]): { tone: "success" | "warn"; text: string; reason?: string } | null {
  if (!commit) return null;
  if ("skipped" in commit) {
    const reason = commit.skipped.trim();
    // The server words it as the claim does ("Not committed: …"); a bare reason gets the prefix.
    return { tone: "warn", text: /^Not committed/.test(reason) ? reason : `Not committed: ${reason.replace(/^[A-Z](?=[a-z\s])/, (c) => c.toLowerCase())}`, reason };
  }
  return { tone: "success", text: `Committed ${commit.sha.slice(0, 7)} on ${commit.branch}.` };
}
