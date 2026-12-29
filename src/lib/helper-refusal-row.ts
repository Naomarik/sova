// The id a page gives the line of a helper's refused edit (src/lib/edit-marks.ts): it never comes from the server.
// Apart from the marks so the list of row kinds stays free of Solid.
import type { TranscriptItem } from "../../shared/protocol";

export const REFUSAL_ROW = "edit-refusal:";
export const isHelperRefusalRow = (it: Pick<TranscriptItem, "id" | "kind">): boolean => it.kind === "info" && it.id.startsWith(REFUSAL_ROW);
