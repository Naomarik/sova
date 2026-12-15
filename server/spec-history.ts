import type { SessionStateWriter, StateView } from "../shared/harness";
import { SPEC_HISTORY, type SpecHistoryEvent } from "./harness/state-kinds";

export type { SpecHistoryEvent, SpecReview } from "./harness/state-kinds";

export function saveSpecHistory(writer: SessionStateWriter, event: SpecHistoryEvent): void {
  writer.append(SPEC_HISTORY, event);
}

/** Pass the active branch's view. Order is the branch's, never sorted by a clock. */
export function readSpecHistory(state: StateView): SpecHistoryEvent[] {
  return state.list(SPEC_HISTORY).map((r) => r.data);
}
