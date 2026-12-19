// Settings → Search's R1 module, test-side only (Kit item 60; the pattern is src/lib/settings-kit/r1-facts.test.helper.tsx):
// it re-exports the screen and its words and holds the R1 fixtures — snapshotSource, SEARCH_VIEWS, SEARCH_STATES and
// the snapshots they draw (src/lib/search-states.test.helper.ts) — so no fixture string ships in the app chunk.
// src/lib/settings-kit-r1-search.test.ts and src/lib/settings-kit-search.test.ts point R1 at this module.
import type { JSX } from "solid-js";
import type { FormBinding } from "../../shared/settings-kit";
import { SEARCH } from "../../shared/settings/search";
import { makeSearchViews, SearchSettings, SEARCH_WORDS } from "../components/SearchSettings";
import type { SearchViewSource } from "./search-screen";
import type { SearchSnapshot } from "./search-states.test.helper";
import { SEARCH_SNAPSHOTS } from "./search-states.test.helper";
import { createAction } from "./settings-kit/actions";
import { plainCells } from "./settings-kit/cells";

export { makeSearchViews, SearchSettings, SEARCH_WORDS };

const NO_TRANSPORT = async (): Promise<Response> => {
  throw new Error("search snapshot: no transport (a named state reads its snapshot)");
};

/** A static source for a named state (rule R1's per-state render, and the screen's own render tests). */
export function snapshotSource(snapshot: SearchSnapshot): SearchViewSource {
  const action = createAction(
    SEARCH["search.start"],
    async () => (snapshot.startError ? { status: "failed", message: snapshot.startError, partial: false } : { status: "saved", notes: [] }),
    NO_TRANSPORT,
    plainCells,
    { disabled: () => (snapshot.saving ? "Saving…" : null) },
  );
  if (snapshot.startError) void action.press(async () => true);
  return {
    info: () => snapshot.info,
    readError: () => snapshot.readError ?? null,
    action,
    copy: async () => true,
  };
}

type SearchR1Bindings = { views: Readonly<Record<string, () => JSX.Element>> };
type SearchR1State = { shows: readonly string[]; enter(ctx: { forms: readonly FormBinding<any>[] }): SearchR1Bindings | Promise<SearchR1Bindings> };

const stateViews = (name: string): SearchR1Bindings => ({ views: makeSearchViews(snapshotSource(SEARCH_SNAPSHOTS[name]!)) });

/**
 * The screen's named states (rule R1's per-state render, kit-shapes-round2 §6): keyed by parity target, each naming
 * the marks it draws and returning the bindings (views over its snapshot) to draw with. The default read state uses
 * SEARCH_VIEWS (the off state); these cover every state beyond it.
 */
export const SEARCH_STATES: Readonly<Record<string, SearchR1State>> = {
  "search.local-service#off": {
    shows: [
      "search.local-service",
      "search.local-service#off",
      "search.engine",
      "search.engine#found",
      "search.sources",
      "search.helpers",
      "frame:search#stored-in",
    ],
    enter: () => stateViews("off"),
  },
  "search.local-service#on": { shows: ["search.local-service#on"], enter: () => stateViews("on") },
  "search.local-service#checking": { shows: ["search.local-service#checking"], enter: () => stateViews("checking") },
  "search.local-service#building": { shows: ["search.local-service#building"], enter: () => stateViews("building") },
  "search.local-service#starting": { shows: ["search.local-service#starting"], enter: () => stateViews("starting") },
  "search.local-service#running": { shows: ["search.local-service#running"], enter: () => stateViews("running") },
  "search.local-service#cant-start": { shows: ["search.local-service#cant-start"], enter: () => stateViews("cant-start") },
  "search.local-service#failed": {
    shows: ["search.local-service#failed"],
    async enter({ forms }) {
      // The screen's own immediate write fails as a refusal does: the form goes back to off and the kit's row
      // draws the failure under search.local-service#failed.
      const form = forms[0]!;
      (form.spec as { write: unknown }).write = async () => ({
        ok: false,
        outcome: "failed",
        message: "Couldn't turn the local search service on. The disk is full.",
        setting: "search.local-service",
        partial: false,
      });
      const field = form.field("search.local-service" as never) as { pick(value: unknown): void };
      field.pick(true);
      await form.save();
      return stateViews("failed");
    },
  },
  "search.engine#not-checked": { shows: ["search.engine#not-checked"], enter: () => stateViews("engine-not-checked") },
  "search.engine#none": { shows: ["search.engine#none"], enter: () => stateViews("engine-none") },
  "search.engine#found": { shows: ["search.engine#found"], enter: () => stateViews("engine-found") },
  "search.start": { shows: ["search.start"], enter: () => stateViews("cant-start") },
  "search.start#failed": {
    shows: ["search.start#failed", "search.start"],
    async enter() {
      const bindings = stateViews("start-failed");
      // Try Again's action sets its error after its press settles (one turn of the microtask/timer queue).
      await new Promise((r) => setTimeout(r, 0));
      return bindings;
    },
  },
};

/**
 * Views for the R1 generator's read/reading/read-failed renders: no standing yet, so neither the stored-in Copy Path
 * nor Try Again is drawn while the page reads. SEARCH_STATES supplies every data state's marks and views.
 */
export const SEARCH_VIEWS = makeSearchViews(snapshotSource({}));
