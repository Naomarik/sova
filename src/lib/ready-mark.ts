// A branch's done mark as its rows say it (§chat.worktrees/ready-to-land): the chat's say-so apart from the code's
// facts. The Worktrees window, the session pane, the composer control's count and the Merge Queue tab read these
// lines. Pure: no Solid, no DOM.
import type { WorktreeReadiness } from "../../shared/protocol";

const short = (sha: string): string => sha.slice(0, 7);
const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

/** The chat's done mark on a branch, while it still holds (at the head, or carried across a catch-up merge). */
export type ReadinessMark = NonNullable<WorktreeReadiness["mark"]>;

/** The chat's other work: never a blocker, only a quiet note. */
export type ChatActivity = NonNullable<WorktreeReadiness["chat"]>;

/** What the mark's lines read off a branch's reading: its mark, its Done, its one blocker, its chat's other work and
    its code's facts. */
export type MarkReading = Pick<WorktreeReadiness, "state"> & Partial<Pick<WorktreeReadiness, "why" | "dirtyCount" | "landing" | "mark" | "done" | "notReady" | "chat" | "lastCheck">>;

/** The blocker when the chat hasn't marked the branch. */
export const NOT_MARKED = "its chat hasn't marked it done";

/** "Chat: marked done at abc1234" or "Chat: not marked done". */
export const chatLine = (r: Pick<MarkReading, "mark">): string => (r.mark ? `Chat: marked done at ${short(r.mark.commit)}` : "Chat: not marked done");

/** "Not checked: the Safari layout": what the chat said it didn't check. None when it said nothing, or isn't marked. */
export function uncheckedLine(r: Pick<MarkReading, "mark">): string | undefined {
  const u = r.mark?.unchecked?.trim();
  return u ? `Not checked: ${u}` : undefined;
}

/** Its checks in a few words: passed, failing, or none run. Which one failed, and where, is the "Not ready" line's. */
export function checksWords(c: MarkReading["lastCheck"]): string {
  if (!c) return "no checks run";
  return c.ok ? "checks passed" : "checks failing";
}

/** "Code: nothing uncommitted · 3 commits ahead · checks passed": the branch's own facts, apart from the chat's say-so. */
export function codeLine(r: Pick<MarkReading, "dirtyCount" | "lastCheck">, ahead: number | undefined): string {
  const parts = [r.dirtyCount ? plural(r.dirtyCount, "uncommitted file") : "nothing uncommitted"];
  if (typeof ahead === "number") parts.push(`${plural(ahead, "commit")} ahead`);
  parts.push(checksWords(r.lastCheck));
  return `Code: ${parts.join(" · ")}`;
}

/** The one plain reason a branch isn't Ready to land: "Not ready: its chat hasn't marked it done". The server's
    blocker first; else a code fact its reading holds it on (a temporary commit, a failed check); else, with no mark,
    that. A conflict is never the reason: it never blocks Ready. */
export function notReadyLine(r: MarkReading): string | undefined {
  if (r.landing?.state === "ready" || r.done) return undefined;
  const held = r.state === "in-progress" || r.state === "blocked" ? r.why?.trim() : undefined;
  const code = held && !/^conflicts with /i.test(held) ? held : undefined;
  const why = r.notReady?.trim() || code || (!r.mark ? NOT_MARKED : undefined);
  return why ? `Not ready: ${why}` : undefined;
}

/** A serial list: "a", "a and b", "a, b, and c". */
const serial = (xs: string[]): string => (xs.length <= 2 ? xs.join(" and ") : `${xs.slice(0, -1).join(", ")}, and ${xs.at(-1)}`);

/** The quiet note on the chat's other work, never a blocker: "Its chat has 4 open questions on other work". */
export function chatActivityNote(a: ChatActivity | undefined): string | undefined {
  if (!a) return undefined;
  const bits: string[] = [];
  if (a.running) bits.push("is working now");
  if (a.workers) bits.push(`has ${plural(a.workers, "worker")} running`);
  if (a.openQuestions) bits.push(`has ${plural(a.openQuestions, "open question")} on other work`);
  return bits.length ? `Its chat ${serial(bits)}` : undefined;
}

/** A row's mark lines, in reading order. */
export interface MarkLines {
  chat: string;
  unchecked?: string;
  code: string;
  /** Not Ready: the one reason. */
  notReady?: string;
  /** The chat's other work, muted. */
  note?: string;
}

export function markLines(r: MarkReading, ahead: number | undefined): MarkLines {
  const unchecked = uncheckedLine(r);
  const notReady = notReadyLine(r);
  const note = chatActivityNote(r.chat);
  return { chat: chatLine(r), ...(unchecked ? { unchecked } : {}), code: codeLine(r, ahead), ...(notReady ? { notReady } : {}), ...(note ? { note } : {}) };
}
