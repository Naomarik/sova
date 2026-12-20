// Test-side module for the number-row drawer (items 70, 71): its PageView, words and drawer in one compiled graph, so a
// page drawing a number row with copy.unlimited / copy.after renders with the same NUMBER_ROW_DRAWER instance.
// Never imported at runtime.
import type { JSX } from "solid-js";
import type { FieldBinding, FormBinding, RowCopy } from "../../../shared/settings-kit";
import { NUMBER_ROW_DRAWER } from "../../components/form/number-row";

export { PageView, endVisit } from "../../components/form/page";
export { NUMBER_ROW_DRAWER } from "../../components/form/number-row";

export const NUMBER_WORDS = { readFailed: "Couldn't read the test settings." };
export const NUMBER_DRAWERS = { number: NUMBER_ROW_DRAWER };

/** The drawer drawn directly over one field (a string render or a DOM mount fixture). */
export function DrawNumber(props: { field: FieldBinding<any>; copy?: RowCopy<any> }): JSX.Element {
  return NUMBER_ROW_DRAWER({ field: props.field, copy: props.copy as RowCopy<unknown> | undefined }) as JSX.Element;
}

/** A test after-view drawing Overseer's OVR-021 line under its fact mark, reading the form's draft value (item 71). */
export function RunningNow(ctx: { forms: readonly FormBinding<any>[] }) {
  const v = ctx.forms[0]?.field("overseer.running-at-once" as never).value();
  return <span data-item="overseer.running-now">Now: 3 of {String(v ?? "")} running.</span>;
}
export const NUMBER_VIEWS = { "running-now": RunningNow };
