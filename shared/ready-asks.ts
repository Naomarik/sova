/**
 * What an extension says of a finished branch (§app.extensions/ready-ask, extension contract v1.34), and the one list
 * of cautions a branch's row draws: Sova's own first, then each extension's, all of one kind. Nothing here ever holds a
 * branch. Types and pure words only; the server's half is server/ready-ask.ts.
 */

export const READY_STATES = ["pass", "running", "fail", "unsure", "couldnt-run"] as const;
export type ReadyState = (typeof READY_STATES)[number];

/** An extension has this long to answer about one branch. */
export const READY_ASK_MS = 2_000;
export const READY_SUMMARY_MAX = 300;

/** Why there is no answer to show, in the words of its line. */
export const READY_WHY = { slow: "it took too long", down: "it isn't answering", nonsense: "its answer made no sense", off: "it's off" } as const;
export type ReadyWhy = keyof typeof READY_WHY;

/** One line beside a finished branch's word. */
export interface BranchCaution {
  /** Who says it. Absent: Sova's own reading. */
  from?: { id: string; title: string };
  /** `caution`: Sova's; an extension's answer; `unchecked`: it gave none (`text` says why); `unsaid`: it hasn't
      answered for the commit the branch is at now (`text`, its short form). */
  state: "caution" | ReadyState | "unchecked" | "unsaid";
  text: string;
  /** An extension's own route, for Details, and the chat whose pane it opens in. */
  route?: string;
  chat?: { id: string; path: string };
}

const SAID: Record<ReadyState, string> = { pass: "passed", running: "still running", fail: "failed", unsure: "unsure", "couldnt-run": "couldn't run" };
const WARNS: ReadonlySet<BranchCaution["state"]> = new Set(["caution", "fail", "unsure", "couldnt-run"]);

/** A caution as its line reads: `lead`, in the warning tone when `warn`, then `rest`. */
export interface CautionWords {
  lead: string;
  rest: string;
  warn: boolean;
}
export function cautionLineWords(c: Pick<BranchCaution, "from" | "state" | "text">): CautionWords {
  const title = c.from?.title ?? "Sova";
  const warn = WARNS.has(c.state);
  if (c.state === "caution") return { lead: "Caution:", rest: ` ${c.text}`, warn };
  if (c.state === "unchecked") return { lead: `${title}:`, rest: ` not checked, ${c.text}.`, warn };
  if (c.state === "unsaid") return { lead: `${title}:`, rest: ` nothing said yet for ${c.text}.`, warn };
  return { lead: `${title}: ${SAID[c.state]}`, rest: ` · ${c.text}`, warn };
}

/** Land's confirm repeats every line but a passed one. */
export const cautionsForLand = <C extends Pick<BranchCaution, "state">>(all: readonly C[]): C[] => all.filter((c) => c.state !== "pass");
