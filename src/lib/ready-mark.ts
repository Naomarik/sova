// A branch's done mark as its rows say it (§chat.worktrees/ready-to-land): the chat's say-so apart from the code's
// facts. The Worktrees window, the session pane, the composer control's count and the Merge Queue tab read these
// lines. Pure: no Solid, no DOM.
import { checkedLine, reviewedLine } from "../../shared/mark-line";
import type { WorktreeReadiness } from "../../shared/protocol";
import { type BranchCaution, cautionLineWords } from "../../shared/ready-asks";

const short = (sha: string): string => sha.slice(0, 7);
const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

/** The chat's done mark on a branch, while it still holds (at the head, or carried across a catch-up merge). */
export type ReadinessMark = NonNullable<WorktreeReadiness["mark"]>;

/** The chat's other work: never a blocker, only a quiet note. */
export type ChatActivity = NonNullable<WorktreeReadiness["chat"]>;

/** What the mark's lines read off a branch's reading: its mark, its Done, its one blocker, its chat's other work and
    its code's facts. */
export type MarkReading = Pick<WorktreeReadiness, "state"> & Partial<Pick<WorktreeReadiness, "why" | "dirtyCount" | "landing" | "mark" | "done" | "notReady" | "chat" | "lastCheck" | "markHeld" | "caution" | "cautions" | "specFreshness">>;

/** A marked branch something real still holds, and one whose docs Sova is trying: the chip's words, everywhere. */
export const MARKED_HELD = "Marked done · can't land yet";
export const CHECKING_DOCS = "Marked done · checking its docs";

/** What holds a branch its chat marked done (§chat.worktrees/ready-to-land): the server's `markHeld`, set for every
    known thing that holds a mark (its docs being tried among them); else an older server's `notReady` words beside a
    mark. Undefined when nothing known holds it, or there is no mark: a marked branch Git can't read or count reads
    today's words. */
export function heldOf(r: MarkReading | undefined): NonNullable<WorktreeReadiness["markHeld"]> | undefined {
  if (!r?.mark || r.landing || r.done) return undefined;
  if (r.markHeld) return r.markHeld;
  if (r.state === "merged" || r.state === "stale" || r.state === "removed") return undefined;
  const why = r.notReady?.trim();
  return why ? { kind: r.dirtyCount ? "uncommitted" : "check", why } : undefined;
}

/** A lowercase reason as a line of its own: "2 uncommitted files" → "2 uncommitted files.". */
const asSentence = (s: string): string => {
  const t = s.trim();
  return t ? `${t[0]!.toUpperCase()}${t.slice(1)}${/[.!?]$/.test(t) ? "" : "."}` : t;
};

/** What is said beside the branch's word and holds nothing: the chat's failing check reading where it no longer holds
    the branch, then what each extension says of it. Never a state. An older server's reading has the first alone. */
export const cautionsOf = (r: Pick<MarkReading, "caution" | "cautions">): BranchCaution[] =>
  (r.cautions ?? (r.caution ? [{ state: "caution" as const, text: r.caution }] : [])).flatMap((c) => (c.state !== "caution" ? [c] : c.text.trim() ? [{ ...c, text: asSentence(c.text) }] : []));

/** The same lines as one run of text, for a chip's hover: Sova's own without its lead, as the hover is no caution line. */
export const cautionsTitle = (r: Pick<MarkReading, "caution" | "cautions">): string =>
  cautionsOf(r).map((c) => (c.state === "caution" ? c.text : asSentence(((w) => w.lead + w.rest)(cautionLineWords(c))))).join(" ");

/** The blocker when the chat hasn't marked the branch. */
export const NOT_MARKED = "its chat hasn't marked it done";

/** "Chat: marked done at abc1234" or "Chat: not marked done". */
export const chatLine = (r: Pick<MarkReading, "mark">): string => (r.mark ? `Chat: marked done at ${short(r.mark.commit)}` : "Chat: not marked done");

/** "Not checked: the Safari layout": what the chat said it didn't check. An older mark's "checked; …" line is shown as it
    was written; nothing is counted from it. None when it said nothing, or isn't marked. */
export function uncheckedLine(r: Pick<MarkReading, "mark">): string | undefined {
  const u = r.mark?.unchecked?.trim();
  return u ? (checkedLine(u) ?? `Not checked: ${u}`) : undefined;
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
  // Marked: never "Not ready". What holds it, said as its own line under "Marked done · can't land yet"; nothing more
  // while its docs are tried (the chip says it).
  const marked = heldOf(r);
  if (marked) return marked.kind === "docs" ? undefined : asSentence(marked.why);
  const held = r.state === "in-progress" || r.state === "blocked" ? r.why?.trim() : undefined;
  const code = held && !/^conflicts with /i.test(held) ? held : undefined;
  const why = r.notReady?.trim() || code || (!r.mark ? NOT_MARKED : undefined);
  return why ? `Not ready: ${why}` : undefined;
}

/** A serial list: "a", "a and b", "a, b, and c". */
const serial = (xs: string[]): string => (xs.length <= 2 ? xs.join(" and ") : `${xs.slice(0, -1).join(", ")}, and ${xs.at(-1)}`);

/** The quiet note on the chat's other work, never a blocker: "Its chat has 4 open questions". */
export function chatActivityNote(a: ChatActivity | undefined): string | undefined {
  if (!a) return undefined;
  const bits: string[] = [];
  if (a.running) bits.push("is working now");
  if (a.workers) bits.push(`has ${plural(a.workers, "worker")} running`);
  if (a.openQuestions) bits.push(`has ${plural(a.openQuestions, "open question")}`);
  return bits.length ? `Its chat ${serial(bits)}` : undefined;
}

/** A row's mark lines, in reading order. */
export interface MarkLines {
  chat: string;
  /** Sova's own counts of the review the mark needed, as they were when it was given. */
  reviewed?: string;
  unchecked?: string;
  code: string;
  /** Not Ready: the one reason; marked but held: what holds it ("2 uncommitted files."). */
  notReady?: string;
  /** What is said beside the word and holds nothing, Sova's own first (cautionsOf); Land's confirm repeats all but a
      passed one. */
  cautions?: BranchCaution[];
  /** Land's confirm, one line more (§chat.composer/land-confirm): the promises this branch's files carry that were
      checked before it, and those with no kept check. A caution only, never a hold. */
  spec?: string;
  /** The chat's other work, muted. */
  note?: string;
}

export function markLines(r: MarkReading, ahead: number | undefined): MarkLines {
  const unchecked = uncheckedLine(r), reviewed = r.mark?.reviewed;
  const notReady = notReadyLine(r);
  const note = chatActivityNote(r.chat);
  const cautions = cautionsOf(r);
  return { chat: chatLine(r), ...(reviewed ? { reviewed: reviewedLine(reviewed, true) } : {}), ...(unchecked ? { unchecked } : {}), code: codeLine(r, ahead), ...(notReady ? { notReady } : {}), ...(cautions.length ? { cautions } : {}), ...(note ? { note } : {}) };
}
