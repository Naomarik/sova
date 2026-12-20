import type { DecisionKeyInfo, DecisionProbeResult, DecisionSettingsInfo, DecisionChainStatus, DelegateOptions } from "../../shared/protocol";
import type { ActionBinding, FormBinding, FormSpec, Transport } from "../../shared/settings-kit";
import { DECISIONS } from "../../shared/settings/decisions";
import { getDecisionOptions, getDecisionSettings } from "./api";
import { keyAfterProbe, keyInputIssue } from "./decision-form";
import type { DecisionSource } from "./decisions-screen";
import { joinFooter } from "./settings-draft";
import { clearDecisionWarnings, DECISIONS_FORM, DECISIONS_KEY_FORM, decisionWarnings } from "./settings-forms/decisions";
import { createAction } from "./settings-kit/actions";
import type { Cells } from "./settings-kit/cells";
import { createForm, type ScreenFormOptions } from "./settings-kit/form";
import { route } from "./settings-kit/http";
import { pageTransport, solidCells } from "./settings-kit/solid";
import { announce } from "./ui-state";

/** A reason as one sentence. */
const sentence = (text: string): string => (/[.?!]$/.test(text) ? text : `${text}.`);

/**
 * Makes the screen's form options for both forms, one function the page and R1 both use (kit-shapes-round2 item 31):
 * while the staged form saves (with the footer), the key area waits too: nothing leaves half-changed; and
 * `decisions.jev-key` is available only while the key isn't from SOVA_JEV_KEY (`keyFromEnv`), the declaration's own
 * `available` condition (Kit contract change 28).
 */
export function decisionsFormOptions(keyFromEnv: () => boolean = () => false): ScreenFormOptions {
  return (spec, forms) => {
    if (spec.label !== "Jev key") return {};
    return {
      locked: () => {
        const stagedForm = forms().find((f) => (f.spec.settings as readonly string[]).includes("decisions.jev"));
        return stagedForm?.saving() ? "Saving…" : null;
      },
      available: (when) => when !== "jev-key-not-from-env" || !keyFromEnv(),
    };
  };
}

/** The screen's own form options as the page's render check makes its forms (no key from the environment). */
export const DECISIONS_FORM_OPTIONS: ScreenFormOptions = decisionsFormOptions();

/** What the screen's live wiring is given: the page passes the real transport, cells, announce and reads; tests pass stand-ins. */
export interface DecisionsLiveOptions {
  transport: Transport;
  cells: Cells;
  announce: (words: string) => void;
  /** GET /api/settings/decisions and GET /api/settings/decisions/options (the page's api calls). */
  readInfo: () => Promise<DecisionSettingsInfo>;
  readOptions: () => Promise<DelegateOptions>;
}

/** Settings → Decisions' one live wiring: both forms, the server signals, the source the views/editors read and the three declared actions. */
export interface DecisionsLive {
  staged: FormBinding<any>;
  keyForm: FormBinding<any>;
  forms: readonly FormBinding<any>[];
  source: DecisionSource;
  actions: { readonly test: ActionBinding; readonly saveKey: ActionBinding; readonly removeKey: ActionBinding };
  /** Read on open: the last save's notes and the probe cleared, both forms loaded, the info and model list read. */
  open(): Promise<void>;
  /** Leaving the screen: the probe, notes and the key box's typed text are forgotten (the staged draft stays). */
  close(): void;
}

/**
 * The screen's live wiring, made once for the page and over stand-ins in tests and R1's named states: both forms
 * (the staged form over the decisions file, the key's own immediate form), what the server says about the key, the
 * chain and the model lists, the three declared actions (Test Decisions, Save Key, Remove Key), and the source the
 * views and editors read.
 */
export function createDecisionsLive(opts: DecisionsLiveOptions): DecisionsLive {
  const { transport, cells, announce: say } = opts;

  // Per-instance cells: the live page uses Solid's; a test's are plain.
  const info = cells.cell<DecisionSettingsInfo | null>(null);
  const options = cells.cell<DelegateOptions | undefined>(undefined);
  const optionsFailed = cells.cell(false);
  const probe = cells.cell<DecisionProbeResult | null>(null);
  const probeError = cells.cell<string | null>(null);
  const keyEditing = cells.cell(false);

  const refreshInfo = async (): Promise<void> => {
    try {
      info.set(await opts.readInfo());
    } catch {
      // The key row and views keep the last server answer; the actions' own results are what the person acted on.
    }
  };
  const readOptions = async (): Promise<void> => {
    try {
      options.set(await opts.readOptions());
      optionsFailed.set(false);
    } catch {
      options.set(undefined);
      optionsFailed.set(true);
    }
  };

  // A successful key save takes the server's own status again (the chip, the chain line); a staged save's PUT
  // response already carries the info, so it sends no GET after (today's request counts, W5).
  const withRefresh = (write: FormSpec<any>["write"], after?: () => void): FormSpec<any>["write"] =>
    async (t, next, fresh) => {
      const out = await write(t, next, fresh);
      if (out.ok) {
        after?.();
        void refreshInfo();
      }
      return out;
    };

  let stagedBinding: FormBinding<any> | undefined;
  /**
   * The staged form's read is the screen's one GET decisions on open and on Try Again: it hands its info to the source
   * (the key row, chain, path and status chip), and if the model list's own read failed it reads that again too (W3).
   */
  const stagedSpec: FormSpec<any> = {
    ...DECISIONS_FORM,
    read: async (t) => {
      const retryOptions = optionsFailed.get() && stagedBinding?.saving() !== true;
      try {
        const out = (await DECISIONS_FORM.read(t)) as Awaited<ReturnType<typeof DECISIONS_FORM.read>> & { info?: DecisionSettingsInfo };
        info.set(out.info ?? null);
        if (retryOptions) await readOptions();
        return out;
      } catch (err) {
        info.set(null);
        throw err;
      }
    },
    write: async (t, next, fresh) => {
      const out = (await DECISIONS_FORM.write(t, next, fresh)) as Awaited<ReturnType<typeof DECISIONS_FORM.write>> & { info?: DecisionSettingsInfo };
      if (out.ok) {
        if (out.info) info.set(out.info);
        else await refreshInfo();
      }
      return out;
    },
  };
  const keySpec: FormSpec<any> = {
    ...DECISIONS_KEY_FORM,
    write: withRefresh(DECISIONS_KEY_FORM.write, () => {
      // A key that saved closes the Replace Key box and leaves the saved state (master :114 setKeyEditing(false)).
      keyEditing.set(false);
      say("Jev key saved.");
    }),
  };

  const forms: FormBinding<any>[] = [];
  const formOptions = decisionsFormOptions(() => info.get()?.key.source === "env");
  const staged = createForm(stagedSpec, transport, cells, formOptions(DECISIONS_FORM, () => forms));
  stagedBinding = staged;
  const keyForm = createForm(keySpec, transport, cells, formOptions(DECISIONS_KEY_FORM, () => forms));
  forms.push(staged, keyForm);

  /** Test Decisions: one canned check through the saved chain (DEC-022, DEC-023). */
  const test = createAction(
    DECISIONS["decisions.test"],
    async (t) => {
      probeError.set(null);
      const a = await route<DecisionProbeResult>(t, "/api/settings/decisions/probe", { method: "POST" });
      if (!a.ok) {
        // The result line says the route's failure once; the action stays without an error of its own.
        probe.set(null);
        probeError.set(a.message);
        return { status: "skipped", why: "clean" };
      }
      probe.set(a.body);
      // The probe also checked the key: show that at once, then take the server's own status.
      info.set(info.get() ? { ...info.get()!, chain: a.body.chain, key: keyAfterProbe(info.get()!.key, a.body) } : info.get());
      void refreshInfo();
      return { status: "saved", notes: [] };
    },
    transport,
    cells,
    {
      disabled: () => {
        // A failed read says nothing of its own, never the server's words; the page banner says why (V1).
        if (staged.loadError() !== null || keyForm.loadError() !== null) return "";
        const stagedWhy = staged.field("decisions.jev").disabled();
        // The key's own availability (the key comes from SOVA_JEV_KEY) keeps the key box off, never Test Decisions.
        const availableWhy = DECISIONS["decisions.jev-key"].available?.because;
        const keyWhy = keyForm.field("decisions.jev-key").disabled();
        const why = stagedWhy ?? (keyWhy !== null && keyWhy !== availableWhy ? keyWhy : null);
        if (why) return why;
        const i = info.get();
        return i && !i.chain.ready ? "Nobody can answer right now." : null;
      },
      busy: "Asking…",
    },
  );

  /**
   * Save Key: commits what is typed in the key box through the key form's own save (DEC-015): checks with Jev, then
   * stores. The form's write is the one save path Enter in the box also commits through (DEC-014); a refusal or
   * failure lands on the form (its row says it, `decisions.jev-key#failed`) and on this action.
   */
  const saveKey = createAction(
    DECISIONS["decisions.save-key"],
    async () => {
      const out = await keyForm.save();
      // A refused or failed key is already said once under the box by the key row (decisions.jev-key#failed, DEC-016):
      // the action keeps no second copy for ButtonRow to draw (W4).
      if (out.status === "refused" || out.status === "failed") return { status: "skipped", why: "clean" };
      return out;
    },
    transport,
    cells,
    {
      disabled: () => keyInputIssue(keyForm.field("decisions.jev-key").text()),
      busy: "Checking…",
    },
  );

  /** Remove Key: deletes the stored key from this machine, after the declaration's own question (DEC-020, DEC-021). */
  const removeKey = createAction(
    DECISIONS["decisions.remove-key"],
    async (t) => {
      const a = await route<DecisionKeyInfo>(t, "/api/settings/decisions/key", { method: "DELETE" });
      if (!a.ok) return { status: a.outcome, message: `${sentence(a.message)} The key is still stored.`, partial: false, ...(a.status ? { http: a.status } : {}) };
      info.set(info.get() ? { ...info.get()!, key: a.body } : info.get());
      // The box comes back empty after a removal: the earlier save's "Saved." (atOnce) goes with it.
      keyForm.discard();
      say("Jev key removed.");
      void refreshInfo();
      return { status: "saved", notes: [] };
    },
    transport,
    cells,
    {
      busy: "Removing…",
      // The key row's own off reason (staged save lock, not read yet, the key from the environment) holds it too.
      disabled: () => keyForm.field("decisions.jev-key").disabled(),
    },
  );

  const actions = { test, saveKey, removeKey };
  const source: DecisionSource = {
    forms: () => forms,
    info: () => info.get(),
    options: () => options.get(),
    optionsFailed: () => optionsFailed.get(),
    probe: () => probe.get(),
    probeError: () => probeError.get(),
    notes: () => {
      const w = staged.said() !== null ? decisionWarnings() : null;
      return w && (w.fallback.length > 0 || w.features.length > 0 || w.other.length > 0) ? w : null;
    },
    formError: () => staged.error(),
    actions: () => actions,
    keyEditing: () => keyEditing.get(),
    setKeyEditing: (next) => keyEditing.set(next),
    readOptions,
  };

  const clearTemporary = (): void => {
    probe.set(null);
    probeError.set(null);
    clearDecisionWarnings();
    keyEditing.set(false);
    // The key box's typed text (and its own save state) is per visit, never carried into the next one.
    keyForm.reset();
  };
  const open = async (): Promise<void> => {
    clearTemporary();
    await Promise.all([staged.load(), keyForm.load(), readOptions()]);
  };
  const close = (): void => clearTemporary();

  return { staged, keyForm, forms, source, actions, open, close };
}

/** The page's three declared actions, handed to PageView so Kit's endVisit clears their errors and open confirms (W1). */
export function decisionsPageActions(actions: DecisionsLive["actions"]): Readonly<Record<string, ActionBinding>> {
  return { "decisions.test": actions.test, "decisions.save-key": actions.saveKey, "decisions.remove-key": actions.removeKey };
}

// ---- The live page's one instance: the page, R1's render tests and the screen's tests use the export below ----

export const decisionsLive = createDecisionsLive({
  transport: pageTransport,
  cells: solidCells,
  announce,
  readInfo: getDecisionSettings,
  readOptions: getDecisionOptions,
});

export const decisionsForm = decisionsLive.staged;
joinFooter(decisionsForm);
export const decisionsKeyForm = decisionsLive.keyForm;
export const liveDecisionSource = decisionsLive.source;
export const liveDecisionActions = decisionsLive.actions;
export const openDecisionsLive = decisionsLive.open;
export const closeDecisionsLive = decisionsLive.close;

/** The last save's notes by section (DEC-030, DEC-037), from the staged form's own write. */
export { clearDecisionWarnings, decisionWarnings };

/** The key's chip and fact line (DEC-010, DEC-011), from what the server last said. */
export function keyState(): { key: DecisionKeyInfo; chain: DecisionChainStatus | undefined } | null {
  const i = liveDecisionSource.info();
  return i ? { key: i.key, chain: i.chain } : null;
}
