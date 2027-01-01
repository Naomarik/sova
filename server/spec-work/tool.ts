// `spec_review` as it is served: which operation a caller may use, what it lacks, and how a refusal reads.
import type { HEntry, ToolCtx, ToolSpec } from "../../shared/harness";
import type { LedgerCaller, ReviewCall, ReviewOpName, ReviewSeat } from "../../shared/spec-ledger";
import { fieldsOf, OPS_OF, reviewToolWords } from "../review-tool-words";
import { SpecToolRefusal } from "../spec-coding-tool";
import { randomUUID } from "node:crypto";
import { placeOf, Refused } from "./desk";
import { answer, answered, intent, nobody, result, sent, shown, withdraw } from "./acts";
import { writeOpen } from "./open-lists";
import { again, begin, plan, release, report, secondLook, settles, status, take } from "./review-ops";
import { isUnread, LedgerBroken, unusable } from "./store";
import { ensureWork, store } from "./works";

export type ReviewWho = "chat" | "reviewer" | "review-coordinator" | "coordinator" | "worker";
const whoOf = (c: LedgerCaller): ReviewWho => (c.seat ? (c.seat.duty === "coordinator" ? "review-coordinator" : "reviewer") : c.kind === "chat" ? "chat" : c.coordinator ? "coordinator" : "worker");

/** The caller's conversation, read only by the operation that has to see what the user typed. */
type Branch = () => readonly HEntry[];
const RUN: { [K in ReviewOpName]?: (caller: LedgerCaller, call: Extract<ReviewCall, { op: K }>, branch: Branch) => Promise<string> } = {
  status, plan, settle: settles, again, second_look: secondLook, take, release, begin, report, result, nobody, question_answered: answered, withdraw, intent, sent, shown, answer, write_open: writeOpen,
};

/** One call of one caller. Throws what the agent is told where it is refused. */
export async function review(caller: LedgerCaller, call: ReviewCall, branch: Branch = () => []): Promise<string> {
  try {
    const run = RUN[call.op] as ((caller: LedgerCaller, call: ReviewCall, branch: Branch) => Promise<string>) | undefined, mine = OPS_OF[whoOf(caller)];
    if (!mine.includes(call.op)) throw new Refused(caller.seat ? `A reviewer's seat does nothing but review: ${mine.join(", ")}.` : `You can't use ${call.op}. Yours are ${mine.join(", ")}.`);
    for (const need of fieldsOf(call.op).needs) if ((call as unknown as Record<string, unknown>)[need] === undefined) throw new Refused(`${call.op} needs ${need}.`);
    if (!run) throw new Refused(`${call.op} isn't built yet.`);
    return await run(caller, call, branch);
  } catch (e) {
    if (e instanceof Refused) throw new SpecToolRefusal(`${e.message} Nothing was saved.`);
    if (e instanceof LedgerBroken) throw new SpecToolRefusal(`Sova can't use the record of this work: ${unusable(e.unread)}. Tell the user. Nothing was saved.`);
    throw new SpecToolRefusal(`It isn't known whether this was saved (${e instanceof Error ? e.message : String(e)}). Make the same call again: nothing is saved twice.`);
  }
}

export function reviewTool(callerOf: (call: { toolCallId: string; ctx: ToolCtx | undefined }) => Promise<LedgerCaller | { refused: string }>, who: ReviewWho): ToolSpec<ReviewCall> {
  return {
    name: "spec_review", label: "Spec review", ...reviewToolWords(who), exposure: "model-only", executionMode: "sequential",
    async execute(toolCallId, params, _signal, _update, ctx) {
      const caller = await callerOf({ toolCallId, ctx });
      if ("refused" in caller) throw new SpecToolRefusal(caller.refused);
      return { content: [{ type: "text", text: await review(caller, params, () => ctx?.branch() ?? []) }], details: undefined };
    },
  };
}

/** The place of a reviewer about to be started, or why it can't be: only a chat with the draft in one of its folders asks for one. */
export async function seatFor(chat: LedgerCaller, r: { draft: string; root?: string; duty: ReviewSeat["duty"] }): Promise<{ seat: ReviewSeat } | { refused: string }> {
  try {
    if (chat.kind !== "chat") return { refused: "Only a chat starts reviewers." };
    const { root, draft } = await placeOf(chat, r), got = await ensureWork(root, draft);
        if ("refused" in got) return got;
    // A reviewer that could save nothing isn't started. A work with nothing on record yet is no trouble.
    const there = store.read(got.work);
    const not = there && (isUnread(there) ? there : there.newer ? { read: "newer" as const, why: "from a newer version of Sova" } : undefined);
    if (not) return { refused: `Sova can't use the record of this work's review: ${unusable(not)}.` };
    return { seat: { id: randomUUID(), work: got.work, root, draft, duty: r.duty } };
  } catch (e) { return { refused: e instanceof Refused ? e.message : `The draft can't be read: ${e instanceof Error ? e.message : String(e)}.` }; }
}
