// A screen module for the render check's named states (src/lib/settings-kit-r1-rules.test.ts): two states of
// Alignment's review switch, each put in place by its own enter(), as a screen's component exports them for
// r1Render's `states` part.
import type { FormRead, FormSpec, WriteAnswer } from "../../../shared/settings-kit";
import type { R1States } from "./r1.test.helper";

export const STATE_WORDS = { readFailed: "Couldn't read the alignment settings." };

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
