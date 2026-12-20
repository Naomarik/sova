// A screen module for the render check's form options (src/lib/settings-kit-r1-rules.test.ts): two forms of one
// screen, where the first one's save locks the second, as a screen's component exports them for r1Render's `options`
// part. No rebuilt screen has two forms yet.
import type { FormBinding, FormRead, FormSpec, FormStatus, WriteAnswer } from "../../../shared/settings-kit";
import type { ScreenFormOptions } from "./form";

import { TEST_BUTTON_DRAWER, TEST_GROUP_DRAWER, TEST_NEEDS_WRITE_DRAWER, TEST_RESET_DRAWER } from "./r1-kit-drawers.test.helper";
export const OPTIONS_WORDS = { readFailed: "Couldn't read the alignment settings." };
export const OPTION_ROW_DRAWERS = { button: TEST_BUTTON_DRAWER };

/** A screen saying every banner sentence its own way (page.tsx FormWords), for R1's banner check. */
export const OWN_WORDS = {
  readFailed: "Couldn't read the alignment settings.",
  readUnchanged: "Your alignment is unchanged.",
  saveFailed: "Couldn't save the alignment settings.",
  saveUnchanged: "Your alignment settings are unchanged.",
};

/** A screen whose form says what a save that landed in part left saved (item 72, Overseer's OVR-007). */
export const PARTIAL_WORDS = { ...OWN_WORDS, savePartial: "Your other changes were saved." };

/**
 * Each of the two forms says its own banners (page.tsx PageWords as a function), as Public links and Visitor logging
 * do; the page with two forms also names its one failed-read banner title (`readFailedPage`).
 */
export const PER_FORM_WORDS = Object.assign(
  (form: FormStatus) =>
    form.label === "Review"
      ? { readFailed: "Couldn't read the review setting.", saveFailed: "Couldn't save the review setting.", saveUnchanged: "Your review setting is unchanged." }
      : { readFailed: "Couldn't read the align file.", saveFailed: "Couldn't save the align file.", saveUnchanged: "Your align file is unchanged." },
  { readFailedPage: "Couldn't read the alignment settings." },
);

export const OPTIONS_LOCKED = "The align file is being saved: wait for it.";

const unread = async (): Promise<FormRead<any>> => {
  throw new Error("r1 options fixture: the render check reads in memory");
};
const unwritten = async (): Promise<WriteAnswer<any>> => {
  throw new Error("r1 options fixture: the render check writes in memory");
};

/** The align file's form and Sova's own: two forms where the screen's one page has one. */
export const OPTIONS_SPECS: readonly FormSpec<any>[] = [
  { screen: "alignment", label: "Align file", save: "staged", settings: ["alignment.eagerness", "alignment.style", "alignment.visuals"], read: unread, write: unwritten },
  { screen: "alignment", label: "Review", save: "staged", settings: ["alignment.review"], read: unread, write: unwritten },
];

/** The Review form is locked while the align file's form saves. */
export const OPTIONS_FORM_OPTIONS: ScreenFormOptions = (spec, forms) => {
  if (spec.label !== "Review") return {};
  const file = (): FormBinding<any> | undefined => forms().find((f) => f.spec.label === "Align file");
  return { locked: () => (file()?.saving() ? OPTIONS_LOCKED : null) };
};

/** An immediate form of another screen: its failed change is said on its row only. */
export const IMMEDIATE_SPECS: readonly FormSpec<any>[] = [
  { screen: "general", label: "Summary line", save: "immediate", settings: ["general.summary-line"], read: unread, write: unwritten },
];

// Item 107: a screen's live offer read, with named states driving its failure (the "couldn't check" banners follow it).
const [offerFailed, setOfferFailed] = (await import("solid-js")).createSignal(false);
export const OFFER_WORDS = { readFailed: "Couldn't read the test settings." };
export const OFFER = { failed: () => offerFailed(), retry: () => undefined };
export const OFFER_STATES = {
  "offer-failed": {
    shows: [],
    enter: async () => {
      setOfferFailed(true);
      return {};
    },
  },
  "offer-working": {
    shows: [],
    enter: async () => {
      setOfferFailed(false);
      return {};
    },
  },
};

// Item 111: named states for the visit-end race: the second state holds an action error while the first does not.
import { createAction } from "./actions";
import { plainCells } from "./cells";
import { GENERAL } from "../../../shared/settings/general";
const VISIT_TRANSPORT = async () => new Response("{}");
export const VISIT_ACTION = createAction(
  GENERAL["general.check-now"],
  async () => ({ status: "failed", message: "r1: the press failed", partial: false }),
  VISIT_TRANSPORT,
  plainCells,
);
export const VISIT_WORDS = { readFailed: "Couldn't read the test settings." };
export const VISIT_ACTIONS = { "general.check-now": VISIT_ACTION };
export const VISIT_STATES = {
  "visit-first": { shows: [], enter: async () => ({}) },
  "visit-held": {
    shows: [],
    enter: async () => {
      await VISIT_ACTION.press(async () => true);
      return {};
    },
  },
};

// Desk 2 (c): a view registers an onCleanup; the next named state's enter() prepares something that must survive the
// previous render's deferred SSR cleanup (which must run before enter, not after it). No JSX here: this fixture is also
// loaded directly by the main test pass.
const cleanupLog: string[] = [];
const { onCleanup } = await import("solid-js");
export const CLEANUP_WORDS = { readFailed: "Couldn't read the test settings." };
export const CLEANUP_STATES = {
  "cleanup-first": {
    shows: [],
    enter: async () => {
      cleanupLog.length = 0;
      return {
        views: {
          probe: () => {
            onCleanup(() => void cleanupLog.push("disposed"));
            return "first";
          },
        },
      };
    },
  },
  "cleanup-held": {
    shows: [],
    enter: async () => {
      cleanupLog.push("prepared");
      return { views: { probe: () => cleanupLog.join(",") } };
    },
  },
};

// Item 115: a page-level condition over a probe fact, with named states driving the fact's answer.
export const PROBE_WORDS = { readFailed: "Couldn't read the test settings." };
let probeAnswer: unknown = "ready";
export const PROBE = (id: string) => (id === "voice.status" ? probeAnswer : undefined);
export const PROBE_STATES = {
  "probe-ready": {
    shows: [],
    enter: async () => {
      probeAnswer = "ready";
      return {};
    },
  },
  "probe-not-installed": {
    shows: [],
    enter: async () => {
      probeAnswer = "not-installed";
      return {};
    },
  },
};

/** Item 153: per-form words where only the Review form (the second of two) declares a savePartial sentence. */
export const PARTIAL_PER_FORM = Object.assign(
  (form: FormStatus) =>
    form.label === "Review"
      ? { readFailed: "Couldn't read the review setting.", saveFailed: "Couldn't save the review setting.", saveUnchanged: "Your review setting is unchanged.", savePartial: "Your review changes were saved." }
      : { readFailed: "Couldn't read the align file.", saveFailed: "Couldn't save the align file.", saveUnchanged: "Your align file is unchanged." },
  { readFailedPage: "Couldn't read the alignment settings." },
);

/** Item 153: per-form words where both forms declare their own savePartial sentence. */
export const PARTIAL_BOTH_WORDS = Object.assign(
  (form: FormStatus) =>
    form.label === "Review"
      ? { readFailed: "Couldn't read the review setting.", saveFailed: "Couldn't save the review setting.", saveUnchanged: "Your review setting is unchanged.", savePartial: "Review was saved in part." }
      : { readFailed: "Couldn't read the align file.", saveFailed: "Couldn't save the align file.", saveUnchanged: "Your align file is unchanged.", savePartial: "Align file was saved in part." },
  { readFailedPage: "Couldn't read the alignment settings." },
);

/** Item 49(1): a named state whose read says a secret is stored (the form's read patch, R1State.reads). */
export const STORED_STATES = {
  "secret-stored": {
    shows: ["mcp-servers.secrets#stored"],
    reads: { "MCP servers": { stored: ["mcp-servers.secrets"] } },
    enter: async () => ({}),
  },
};

/** Item 50: a named state whose read says the form needs a write (R1State.reads.needsWrite). */
export const NEEDS_WRITE_STATES = {
  "needs-write": {
    shows: [],
    reads: { "Align file": { needsWrite: "Your align file can't be read. Fix it or save it again." } },
    enter: async () => ({}),
  },
};

/** Item 50(b): the drawers R1's needs-write state passes (needs-write banner drawer + alignment's reset/group drawers). */
export const NEEDS_WRITE_ROW_DRAWERS = { reset: TEST_RESET_DRAWER, group: TEST_GROUP_DRAWER, needsWrite: TEST_NEEDS_WRITE_DRAWER };
