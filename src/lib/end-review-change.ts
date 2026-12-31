// End review switched in this window (§app.settings-dialog/end-review): what the Spec tab reads again on. Apart from the
// Settings form that saves it, so a screen that only listens never loads Settings.
import { createSignal } from "solid-js";

const [changed, setChanged] = createSignal(0);
/** Bumped after each save of End review here. A change made elsewhere shows at the next read. */
export const endReviewChanged = changed;
export const noteEndReviewChanged = (): void => void setChanged(n => n + 1);
