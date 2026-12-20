// Test-side module for item 66 (a number row's repair on blur + its live sentence): the number-row drawer's repair
// mark, its blur repair and the named states, in one compiled graph with PageView. Never imported at runtime.
import type { JSX } from "solid-js";
import type { FieldBinding, FormBinding, RowCopy } from "../../../shared/settings-kit";
import { NUMBER_ROW_DRAWER, repairNumberOnBlur } from "../../components/form/number-row";
import type { R1States } from "./r1.test.helper";

export { PageView, endVisit } from "../../components/form/page";
export { NUMBER_ROW_DRAWER } from "../../components/form/number-row";

export const REPAIR_WORDS = { readFailed: "Couldn't read the test settings.", readFailedPage: "Couldn't read the test settings." };
export const REPAIR_DRAWERS = { number: NUMBER_ROW_DRAWER };

/** General's Sessions in Recent sentence (GEN-004): the template with {n} filled by the repaired count. */
export const REPAIR_ANNOUNCE = "Recent shows {n} sessions.";

/** The drawer drawn directly over one field (a string render or a DOM mount fixture). */
export function DrawNumber(props: { field: FieldBinding<any>; copy?: RowCopy<any> }): JSX.Element {
  return NUMBER_ROW_DRAWER({ field: props.field, copy: props.copy as RowCopy<unknown> | undefined }) as JSX.Element;
}

const fieldIn = (forms: readonly FormBinding<any>[], id: string): FieldBinding<number> =>
  forms.find((f) => (f.spec.settings as readonly string[]).includes(id))!.field(id as never) as unknown as FieldBinding<number>;

/**
 * Named states of a page drawing `general.recent-count` (with copy.repairOnBlur) and `general.worker-priority` (without
 * it): "repaired" leaves the count box holding invalid text (the row's blur repair: 999 clamps to 20 and announces the
 * sentence); "raw" leaves the priority box holding invalid text with no repairOnBlur, so its raw text stays.
 */
export const REPAIR_STATES: R1States = {
  repaired: {
    shows: ["general.recent-count#repair"],
    enter: ({ forms }) => {
      const f = fieldIn(forms, "general.recent-count");
      f.input("999");
      repairNumberOnBlur(f, { repairOnBlur: { announce: REPAIR_ANNOUNCE } });
      return {};
    },
  },
  raw: {
    shows: ["general.worker-priority"],
    enter: ({ forms }) => {
      const f = fieldIn(forms, "general.worker-priority");
      f.input("999");
      repairNumberOnBlur(f, {});
      return {};
    },
  },
};
