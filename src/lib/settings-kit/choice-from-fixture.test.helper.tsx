// Test-side module for item 67 (choicesFrom): the choice-from drawer, the PageView row it draws and the named
// states, in one compiled graph with PageView. Never imported at runtime.
import type { JSX } from "solid-js";
import type { DynamicChoice, FieldBinding, RowCopy, RowDrawerProps } from "../../../shared/settings-kit";
import { CHOICE_FROM_DRAWER } from "../../components/form/choice-from";
import type { ScreenFormOptions } from "./form";
import type { R1States } from "./r1.test.helper";

export { PageView, endVisit } from "../../components/form/page";
export { CHOICE_FROM_DRAWER } from "../../components/form/choice-from";

export const OFFERS: readonly DynamicChoice[] = [
  { value: "pm", label: "Project manager", hint: "Plans as a project manager." },
  { value: "simplified", label: "Simplified" },
];

export const FROM_WORDS = { readFailed: "Couldn't read the test settings." };
export const FROM_DRAWERS = { choicesFrom: CHOICE_FROM_DRAWER };

/** The page's view `offers` returning OFFERS; a named state overrides it (empty or shortened list). */
export const FROM_VIEWS = { offers: () => OFFERS };

/** The screen's form options: the live values of alignment.style's choices and general.update-source's tag part. */
export const FROM_OPTIONS: ScreenFormOptions = () => ({
  choicesNow: (id) => (id === "alignment.style" ? ["pm", "simplified"] : id === "general.update-source#tag" ? ["v0.19.0", "v0.18.2"] : undefined),
});

/** The drawer drawn directly over one field (a string render or a DOM mount fixture). */
export function DrawChoiceFrom(props: { field: FieldBinding<any>; copy?: RowCopy<any>; page?: RowDrawerProps["page"] }): JSX.Element {
  return CHOICE_FROM_DRAWER({ field: props.field, copy: props.copy as RowCopy<unknown> | undefined, page: props.page }) as JSX.Element;
}

/**
 * Named states: a loading/empty list (no list labels; the stored value outside it shows raw), and a list that no
 * longer holds the stored value ("pm" outside, shown raw and selected).
 */
export const FROM_STATES: R1States = {
  loading: { shows: ["alignment.style"], enter: () => ({ views: { offers: () => [] } }) },
  "outside value": { shows: ["alignment.style"], enter: () => ({ views: { offers: () => [{ value: "simplified", label: "Simplified" }] } }) },
};
