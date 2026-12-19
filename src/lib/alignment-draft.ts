import { createEffect, createRoot } from "solid-js";
import { getWebSettings } from "./api";
import { setAdversarialReview } from "./align-review";
import { joinFooter } from "./settings-draft";
import { ALIGNMENT_FORM } from "./settings-forms/alignment";
import { createForm } from "./settings-kit/form";
import { pageTransport, solidCells } from "./settings-kit/solid";

/**
 * Settings → Alignment's one form (§app.settings-dialog/alignment), made by the Settings kit from its FormSpec
 * (src/lib/settings-forms/alignment.ts): Eagerness, Writing style and Draw when it helps in the mode extension's
 * mode-align.json, Adversarial review in Sova's settings. It saves with the footer (staged), so it joins the footer
 * and the close-hold once, here.
 */
export const alignmentForm = createForm(ALIGNMENT_FORM, pageTransport, solidCells);
joinFooter(alignmentForm);

// What the server has for Adversarial review reaches what it gates in Settings (the Reviewer section) and, for a
// chat whose server doesn't say its own flag, the card (§chat.alignment-review/flag), whenever the form reads or saves.
createRoot(() =>
  createEffect(() => {
    const review = alignmentForm.field("alignment.review").saved();
    if (review !== undefined) setAdversarialReview(review === true);
  }),
);

/**
 * At startup: the saved review switch reaches what it gates in Settings (the Reviewer section) and,
 * for a chat whose server doesn't say its own flag, the card (§chat.alignment-review/flag).
 * Unreadable leaves it off.
 */
export function loadAlignment(): void {
  getWebSettings().then(
    (s) => setAdversarialReview(s.alignment?.review === true),
    () => setAdversarialReview(false),
  );
}
