// A test-side helper module for R1's row drawers (item 138): the screen's `rowDrawers` export as a rebuilt screen's
// module passes it to PageView (its page draws a model row). Never imported at runtime; R1 compiles it for SSR only.
import { MODEL_ROW_DRAWER } from "../../components/form/model-row";

export const ROW_DRAWERS = { model: MODEL_ROW_DRAWER };
