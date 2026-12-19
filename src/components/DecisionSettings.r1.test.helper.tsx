// Test-side module for the R1 render check (src/lib/settings-kit-r1-decisions.test.ts) and the screen's page tests:
// re-exports Decisions' words, form options, live views, editors and actions, and supplies the named states over
// stand-in snapshots (src/lib/decisions-states.test.helper.ts). Never shipped in the app chunk.
import type { ActionBinding, FormBinding } from "../../shared/settings-kit";
import { announce } from "../lib/ui-state";
import { DECISION_SNAPSHOTS, snapshotSource, type DecisionSnapshot } from "../lib/decisions-states.test.helper";
import { setFormSource } from "../lib/decisions-screen";
import type { R1State } from "../lib/settings-kit/r1.test.helper";
import {
  DECISIONS_ACTIONS,
  DECISIONS_EDITORS,
  DECISIONS_FORM_OPTIONS,
  DECISIONS_VIEWS,
  DECISIONS_WORDS,
  DecisionSettingsSection,
  makeDecisionsEditors,
  makeDecisionsViews,
} from "./DecisionSettings";

export {
  DECISIONS_ACTIONS,
  DECISIONS_EDITORS,
  DECISIONS_FORM_OPTIONS,
  DECISIONS_VIEWS,
  DECISIONS_WORDS,
  DecisionSettingsSection,
  makeDecisionsEditors,
  makeDecisionsViews,
};

type DecisionsBindings = { actions?: Readonly<Record<string, ActionBinding>>; views?: Readonly<Record<string, (ctx?: unknown) => unknown>> };
type DecisionsState = R1State & { announce?: string };

/**
 * The screen's named states (rule R1's per-state render): one snapshot per state a parity item shows in. Each state
 * draws the screen's own views factory over its snapshot source, binds its forms to that source (the editors read it
 * through `sourceOfForm`), and answers the actions it has running (the only buttons that may be busy).
 */
export const DECISIONS_STATES: Readonly<Record<string, DecisionsState>> = Object.fromEntries(
  Object.entries(DECISION_SNAPSHOTS).map(([name, state]) => [
    name,
    {
      shows: state.shows,
      ...(state.announce ? { announce: state.announce } : {}),
      enter(ctx: { forms: readonly FormBinding<any>[] }): DecisionsBindings | Promise<DecisionsBindings> {
        const snap: DecisionSnapshot = state.snapshot;
        const source = snapshotSource(snap, ctx.forms);
        for (const form of ctx.forms) setFormSource(form, source);
        // The actions this state has running: the only buttons it may draw busy (R1's named states, item 42).
        const acts = source.actions();
        const running: Record<string, ActionBinding> = {};
        if (snap.testBusy) running["decisions.test"] = acts.test;
        if (snap.keyBusy === "save") running["decisions.save-key"] = acts.saveKey;
        if (snap.keyBusy === "remove") running["decisions.remove-key"] = acts.removeKey;
        state.edit?.(ctx.forms);
        const bindings: DecisionsBindings = { views: makeDecisionsViews(source), ...(Object.keys(running).length ? { actions: running } : {}) };
        if (!state.save && !state.announce) return bindings;
        return (async (): Promise<DecisionsBindings> => {
          if (state.announce) {
            announce(state.announce);
            // The live region's polite announcement lands a microtask after announce().
            await new Promise((r) => setTimeout(r, 0));
          }
          if (!state.save) return bindings;
          // The saved-with-notes banner (DEC-006): a staged save whose write answers with the server's notes.
          const form = ctx.forms.find((f) => (f.spec.settings as readonly string[]).includes("decisions.jev"));
          if (!form) return bindings;
          const values = Object.fromEntries((form.spec.settings as readonly string[]).map((id) => [id, form.field(id as never).saved()]));
          (form.spec as { write: unknown }).write = async () => ({ ok: true, read: { values, tags: false }, notes: state.save });
          (form.field("decisions.attention" as never) as unknown as { pick(v: unknown): void }).pick(true);
          await form.save();
          return bindings;
        })();
      },
    },
  ]),
);
