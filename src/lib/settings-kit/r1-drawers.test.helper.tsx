// A test-side helper module for R1's row drawers and row values (items 138 and 24): the screen's `rowDrawers` and
// `values` exports as a rebuilt screen's module passes them to PageView. Never imported at runtime; R1 compiles it for
// SSR only.
import { MODEL_ROW_DRAWER } from "../../components/form/model-row";
import { CHOICE_OUTSIDE_DRAWER } from "../../components/form/choice-outside";
import { uniichatTokens } from "../memory-help";
import { sizeLabel } from "../memory-ui";

export const ROW_DRAWERS = { model: MODEL_ROW_DRAWER, select: CHOICE_OUTSIDE_DRAWER };
export const ROW_WORDS = { readFailed: "Couldn't read the memory settings." };
export const ROW_VALUES = {
  "memory.size-uniichat": (value: unknown) => ({ range: sizeLabel("uniichat", Number(value)), tokens: uniichatTokens(Number(value)) }),
};
