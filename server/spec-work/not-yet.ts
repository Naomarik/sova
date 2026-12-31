// What isn't built yet of index.ts, so that the server around it runs. Each goes when its own is there; then this file.
import type { AlignDocument } from "../../pi-config/extensions/mode/align.ts";
import type { ToolCtx, ToolSpec } from "../../shared/harness";
import type { FindingId, LedgerCaller, ReviewSeat, WorkId } from "../../shared/spec-ledger";

const NOT_YET = "The review record isn't built yet.";
export type ReviewWho = "chat" | "reviewer" | "review-coordinator" | "coordinator" | "worker";
export function reviewTool(callerOf: (call: { toolCallId: string; ctx: ToolCtx | undefined }) => Promise<LedgerCaller | { refused: string }>, who: ReviewWho): ToolSpec {
  return {
    name: "spec_review",
    label: "Spec review",
    description: `${NOT_YET} (${who})`,
    parameters: { type: "object", properties: { op: { type: "string" } }, required: ["op"] },
    exposure: "model-only",
    executionMode: "sequential",
    async execute(toolCallId, _params, _signal, _update, ctx) {
      const caller = await callerOf({ toolCallId, ctx });
      throw new Error("refused" in caller ? caller.refused : NOT_YET);
    },
  };
}
export async function seatFor(_chat: LedgerCaller, _r: { draft: string; root?: string; duty: ReviewSeat["duty"] }): Promise<{ seat: ReviewSeat } | { refused: string }> {
  return { refused: NOT_YET };
}
export async function releaseSeat(_seat: ReviewSeat): Promise<void> {}
export async function putCard(_caller: LedgerCaller, _r: { doc: AlignDocument }): Promise<{ work: WorkId; findings: Record<FindingId, { line?: string; agreed: string }>; sent: Record<string, { to: string; name: string }>; mistaken?: Record<string, string> } | { refused: string } | { unrecorded: string }> {
  return { unrecorded: NOT_YET };
}
export async function saveSnapshot(_chat: LedgerCaller, _why: "turn-end" | "removal"): Promise<void> {}
