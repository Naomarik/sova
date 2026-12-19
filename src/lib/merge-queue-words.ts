// Settings → Merge Queue's own copies of the word helpers its panel draws at first paint. The shared modules
// (merge-queue-settings.ts, queue-switch.ts) are bundled with the Merge Queue tab's code; importing them into the
// Settings panel would pull that bundle into the panel's chunk, so the panel carries these few pure helpers itself.
// A rule test holds every one of them equal to the shared original (src/lib/merge-queue-words.test.ts).
import type { MergeQueueSettings, MergeSettingsChange, ScanLevel } from "../../shared/merge-queue-settings";
import { settingsWaitingWords } from "../../shared/merge-queue-settings";
import { modelLabel } from "./format";
import { SCAN_LABEL } from "./merge-queue-scan";
import { pickLabel } from "./model-pick";

/** The off line's two sentences (queue-switch.ts offParts). */
export const offParts = (target: string): { title: string; body: string } => ({
  title: "The merge queue is off for this project.",
  body: `Its chats merge branches into ${target} themselves when you ask.`,
});

/** Change Setup's place on a project whose queue is off. */
export const OFF_SETUP_LINE = "Turn the queue on to change its setup.";

/** "2 in line, 1 checking": each part that isn't zero; "Nothing in line" when both are. */
export function inLineWords(n: { waiting: number; checking: number }): string {
  const parts = [...(n.waiting ? [`${n.waiting} in line`] : []), ...(n.checking ? [`${n.checking} checking`] : [])];
  return parts.length ? parts.join(", ") : "Nothing in line";
}

function requestsWords(open: readonly string[]): string | null {
  if (!open.length) return null;
  if (open.length === 1) return `${open[0]}'s request stays open on the host.`;
  const names = open.map((b) => `${b}'s`);
  const list = names.length === 2 ? names.join(" and ") : `${names.slice(0, -1).join(", ")}, and ${names[names.length - 1]}`;
  return `${list} requests stay open on the host.`;
}

/** The turn-off confirm: what goes away, then what stays. */
export function turnOffWords(n: { waiting: number; checking: number; branches: string[]; openRequests?: string[] }): { title: string; line: string; branches: string[]; requests: string | null; confirm: string } {
  const count = n.waiting + n.checking;
  const them = count === 1 ? "it" : "them";
  const stop = n.checking ? `stops the check running now and takes ${them} out of line` : `takes ${them} out of line`;
  return {
    title: "Turn off the merge queue?",
    line: `${inLineWords(n)}. Turning it off ${stop}. Their branches, commits and spec drafts stay, and turning it back on doesn't put ${them} back in line.`,
    branches: n.branches,
    requests: requestsWords(n.openRequests ?? []),
    confirm: "Turn Off Queue",
  };
}

/** "10 min", "1 min 30 s", "45 s". */
export function minutes(sec: number): string {
  if (sec < 60) return `${sec} s`;
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return s ? `${m} min ${s} s` : `${m} min`;
}

/** Delete branches when cleaning up: what it does, under its switch. */
export const deleteBranchesHint = (on: boolean): string =>
  on ? "Automatic cleanup removes a landed branch's folder, then the branch. Its last commit stays restorable." : "Automatic cleanup removes a landed branch's folder and keeps the branch.";

/** One commit per branch (merge.squash): what it does, under its switch (shown with Merge locally). */
export const squashHint = (on: boolean, target: string): string =>
  on ? `Each branch lands on ${target} as one commit holding its changes and their docs; the checks run on exactly that commit.` : `Each branch lands with a merge commit on ${target}, its own commits kept.`;

/** The Merge thread's "Fresh chat" row (thread.ts replaceReason). */
export function freshChatWords(f: Pick<MergeQueueSettings["fixed"], "threadMaxContext">): string {
  const share = f.threadMaxContext === 0.5 ? "half" : `${Math.round(f.threadMaxContext * 100)}%`;
  return `One endless thread with memory (UniiChat). A new one only when it's gone, open in a terminal, keeps refusing messages or past ${share} of its context, or when you press Start Fresh.`;
}

/** A model row: "Opus 5.5 · high", or "Same as new chats" with what that is today. */
export function modelWords(m: MergeQueueSettings["review"]["model"]): { value: string; today?: string; why?: string } {
  if (m.picked) return { value: pickLabel(m.picked as never) ?? m.picked.model, ...(m.fallbackWhy ? { why: m.fallbackWhy } : {}) };
  return { value: "Same as new chats", today: pickLabel(m.effective as never) ?? m.effective.model, ...(m.fallbackWhy ? { why: m.fallbackWhy } : {}) };
}

/** The confirm's list: one line per change, in the form's order. */
export function changeLines(ch: MergeSettingsChange, s: MergeQueueSettings): string[] {
  const lines: string[] = [];
  if (ch.push !== undefined) lines.push(ch.push ? "Push after each landing: on" : "Push after each landing: off");
  if (ch.deleteBranches !== undefined) lines.push(ch.deleteBranches ? "Delete branches when cleaning up: on" : "Delete branches when cleaning up: off");
  if (ch.squash !== undefined) lines.push(ch.squash ? "One commit per branch: on" : "One commit per branch: off");
  if (ch.review !== undefined) lines.push(ch.review ? "Review each landing: on" : "Review each landing: off");
  if (ch.reuse !== undefined) lines.push(ch.reuse ? "Reuse passes from identical code: on" : "Reuse passes from identical code: off");
  if (ch.scan !== undefined) lines.push(`Scan for private names and secrets: ${SCAN_LABEL[ch.scan as ScanLevel].toLowerCase()}`);
  for (const c of s.checks.list) {
    const x = ch.checks?.[c.id];
    if (!x) continue;
    const parts: string[] = [];
    if (x.timeoutSec !== undefined) parts.push(`time limit ${minutes(x.timeoutSec)}`);
    if (x.rerun !== undefined) parts.push(x.rerun ? "reruns failed files" : "no reruns");
    if (x.optional !== undefined) parts.push(x.optional ? "only when picked" : "runs every time");
    lines.push(`${c.label}: ${parts.join(", ")}`);
  }
  return lines;
}

/** The waiting save's banner title: why it waits, or that it failed. */
export const pendingSaveTitle = (p: { release?: string }, failed: boolean): string => (failed ? "The waiting save couldn't be applied." : `${settingsWaitingWords(p.release)}.`);

/** The merge thread's Instructions caption when it reads a project-folder copy that differs from the target, else null. */
export function threadFolderCaption(s: Pick<MergeQueueSettings, "thread" | "landing">): string | null {
  return s.thread.playbooks.some((p) => p.differsFromFolder) ? `The merge thread reads the project folder's copy, which differs from ${s.landing.target}.` : null;
}

// Re-exported for the test that holds these equal to the shared originals.
export { modelLabel };
