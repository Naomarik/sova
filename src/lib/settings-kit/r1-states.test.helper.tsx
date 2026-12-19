// A screen module for the render check's named states (src/lib/settings-kit-r1-rules.test.ts): two states of
// Alignment's review switch, each put in place by its own enter(), as a screen's component exports them for
// r1Render's `states` part.
import type { FormRead, FormSpec, WriteAnswer } from "../../../shared/settings-kit";
import { ALIGNMENT } from "../../../shared/settings/alignment";
import { announce } from "../ui-state";
import type { R1States } from "./r1.test.helper";

import { TEST_BUTTON_DRAWER, TEST_FOLD_DRAWER } from "./r1-kit-drawers.test.helper";
export const STATE_WORDS = { readFailed: "Couldn't read the alignment settings." };
export const FOLD_STATES = {
  closed: { shows: [], enter: () => ({}) },
  open: { shows: [], enter: () => ({ folds: ["choices"] }) },
};
export const STATE_ROW_DRAWERS = { button: TEST_BUTTON_DRAWER, fold: TEST_FOLD_DRAWER };

/** Sova's own review setting, as one form: the states below pick it. */
export const STATE_SPECS: readonly FormSpec<any>[] = [
  {
    screen: "alignment",
    label: "Review",
    save: "staged",
    settings: ["alignment.review"],
    read: async (): Promise<FormRead<any>> => {
      throw new Error("r1 states fixture: the render check reads in memory");
    },
    write: async (): Promise<WriteAnswer<any>> => {
      throw new Error("r1 states fixture: the render check writes in memory");
    },
  },
];

const review = (on: boolean): R1States[string] => ({
  shows: ["alignment.review"],
  enter: ({ forms }) => {
    for (const f of forms) if ((f.spec.settings as readonly string[]).includes("alignment.review")) f.field("alignment.review" as never).pick(on as never);
    return {};
  },
});

export const STATE_STATES: R1States = { "alignment.review#on": review(true), "alignment.review#off": review(false) };

/**
 * A state with a button running: Alignment's reset, pressed and not answered yet. Its button is busy, the one thing a
 * read state may draw busy.
 */
export const STATE_RUNNING: R1States = {
  "alignment.reset#running": {
    shows: ["alignment.reset"],
    enter: () => ({
      actions: {
        "alignment.reset": {
          decl: ALIGNMENT["alignment.reset"],
          press: () => new Promise(() => {}),
          running: () => true,
          error: () => null,
          disabled: () => null,
          asking: () => null,
          typed: () => "",
          input: () => {},
        },
      },
    }),
  },
};

/**
 * A state that announces through the app's one live region (ui-state `announce()`, drawn by GlobalRegions), as
 * Decisions' key-saved state does, beside a quiet state that must not inherit its words (item 44).
 */
export const STATE_ANNOUNCE: R1States = {
  "alignment.review#announced": {
    shows: ["alignment.review"],
    enter: ({ forms }) => {
      for (const f of forms) if ((f.spec.settings as readonly string[]).includes("alignment.review")) f.field("alignment.review" as never).pick(true as never);
      announce("Review is on.");
      return {};
    },
  },
  "alignment.review#quiet": {
    shows: ["alignment.review"],
    enter: () => ({}),
  },
};
