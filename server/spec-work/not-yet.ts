// What isn't built yet of index.ts, so that the server around it runs. Each goes when its own is there; then this file.
import type { AlignDocument } from "../../pi-config/extensions/mode/align.ts";
import type { FindingId, LedgerCaller, WorkId } from "../../shared/spec-ledger";

const NOT_YET = "The review record isn't built yet.";
export async function putCard(_caller: LedgerCaller, _r: { doc: AlignDocument }): Promise<{ work: WorkId; findings: Record<FindingId, { line?: string; agreed: string }>; sent: Record<string, { to: string; name: string }>; mistaken?: Record<string, string> } | { refused: string } | { unrecorded: string }> {
  return { unrecorded: NOT_YET };
}
export async function saveSnapshot(_chat: LedgerCaller, _why: "turn-end" | "removal"): Promise<void> {}
