// Test-side module for the R1 render check (src/lib/settings-kit-r1-decisions.test.ts) and the screen's page tests:
// re-exports Decisions' words, form options, live views, editors and actions, and supplies the named states over
// stand-in snapshots (src/lib/decisions-states.test.helper.ts). Never shipped in the app chunk.
import type { ActionBinding, FormBinding } from "../../shared/settings-kit";
import { createDecisionsLive } from "../lib/decisions-draft";
import { announce } from "../lib/ui-state";
import { DECISION_SNAPSHOTS, snapshotSource, type DecisionSnapshot } from "../lib/decisions-states.test.helper";
import { setFormSource } from "../lib/decisions-screen";
import { plainCells } from "../lib/settings-kit/cells";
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
type DecisionsState = R1State;

/** The product's key-saved announcement: a key save through the live factory over a stand-in transport, speaking through the app's live region. */
async function keySavedThroughProduct(): Promise<void> {
  const info = DECISION_SNAPSHOTS["key-saved"]!.snapshot.info!;
  const live = createDecisionsLive({
    transport: async (path, req) => {
      if (path === "/api/settings/decisions/key" && req?.method === "PUT") return Response.json({ present: true, last4: "ab12", source: "file", status: "ok" });
      if (path === "/api/settings/decisions" && !req?.method) return Response.json(info);
      return new Response("no route", { status: 404 });
    },
    cells: plainCells,
    announce,
    readInfo: async () => info,
    readOptions: async () => ({ backends: [] }) as never,
  });
  await live.open();
  (live.keyForm.field("decisions.jev-key" as never) as unknown as { input(raw: string): void }).input(`ts_${"a".repeat(32)}`);
  await live.keyForm.save();
}

/** The product's key-removed announcement: Remove Key through the live factory over a stand-in transport, speaking through the app's live region. */
async function keyRemovedThroughProduct(): Promise<void> {
  const info = DECISION_SNAPSHOTS["key-removed"]!.snapshot.info!;
  const live = createDecisionsLive({
    transport: async (path, req) => {
      if (path === "/api/settings/decisions/key" && req?.method === "DELETE") return Response.json({ present: false, status: "absent" });
      if (path === "/api/settings/decisions" && !req?.method) return Response.json(info);
      return new Response("no route", { status: 404 });
    },
    cells: plainCells,
    announce,
    readInfo: async () => info,
    readOptions: async () => ({ backends: [] }) as never,
  });
  await live.open();
  await live.actions.removeKey.press(async () => true);
}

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
        const keyLive = name === "key-saved" || name === "key-removed";
        if (!state.save && !keyLive) return bindings;
        return (async (): Promise<DecisionsBindings> => {
          // The two announcements come from the product's own calls (the key form's save, Remove Key), over stand-ins.
          if (name === "key-saved") await keySavedThroughProduct();
          if (name === "key-removed") await keyRemovedThroughProduct();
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
