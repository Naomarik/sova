import { createSignal } from "solid-js";
import type { DecisionKeyInfo, DecisionProbeResult, DecisionSettingsInfo, DecisionChainStatus, DelegateOptions } from "../../shared/protocol";
import type { ActionBinding, FormBinding, FormSpec, SaveFailure } from "../../shared/settings-kit";import { DECISIONS } from "../../shared/settings/decisions";
import { getDecisionOptions, getDecisionSettings } from "./api";
import { keyAfterProbe, keyInputIssue } from "./decision-form";
import { joinFooter } from "./settings-draft";
import { DECISIONS_FORM, DECISIONS_KEY_FORM, putKey } from "./settings-forms/decisions";
import { createAction } from "./settings-kit/actions";
import { createForm, type FormOptions } from "./settings-kit/form";
import { route } from "./settings-kit/http";
import { pageTransport, solidCells } from "./settings-kit/solid";
import { announce } from "./ui-state";

/** A reason as one sentence. */
const sentence = (text: string): string => (/[.?!]$/.test(text) ? text : `${text}.`);

/**
 * Settings → Decisions' forms, made by the Settings kit from the screen's FormSpecs
 * (src/lib/settings-forms/decisions.ts): the staged form over `decisions.json` (joins the footer) and the Jev key's
 * own immediate form, outside it (DEC-002). The key is never read back: the server sends only its last four.
 */
/** A screen's options for each of its forms (after Kit's ScreenFormOptions export lands on the trunk). */
type ScreenFormOptions = (spec: FormSpec<any>, forms: () => readonly FormBinding<any>[]) => FormOptions;

/**
 * The screen's form options, one function the page and R1 both use (kit-shapes-round2 item 31): while the staged
 * form saves (with the footer), the key area waits too: nothing leaves half-changed.
 */
export const DECISIONS_FORM_OPTIONS: ScreenFormOptions = (spec, forms) => {
  if (spec.label !== "Jev key") return {};
  return {
    locked: () => {
      const stagedForm = forms().find((f) => (f.spec.settings as readonly string[]).includes("decisions.jev"));
      return stagedForm?.saving() ? "Saving…" : null;
    },
  };
};

/** The screen's two forms, in page order; its options function reads this list lazily (one form's save locks another). */
let decisionForms: readonly FormBinding<any>[] = [];
export const decisionsForm = createForm(DECISIONS_FORM, pageTransport, solidCells, DECISIONS_FORM_OPTIONS(DECISIONS_FORM, () => decisionForms));
joinFooter(decisionsForm);
export const decisionsKeyForm = createForm(DECISIONS_KEY_FORM, pageTransport, solidCells, DECISIONS_FORM_OPTIONS(DECISIONS_KEY_FORM, () => decisionForms));
decisionForms = [decisionsForm, decisionsKeyForm];

// ---- What the server says about the key, the chain and the model lists ----

const [info, setInfo] = createSignal<DecisionSettingsInfo | null>(null);
const [options, setOptions] = createSignal<DelegateOptions | undefined>(undefined);
const [optionsFailed, setOptionsFailed] = createSignal(false);
const [probe, setProbe] = createSignal<DecisionProbeResult | null>(null);
const [probeError, setProbeError] = createSignal<string | null>(null);
/** The last successful staged save's notes; WAITING ON KIT for FormBinding's last-save notes to land. */
const [notes, setNotes] = createSignal<readonly string[]>([]);

export { info as decisionInfo, options as decisionOptions, optionsFailed as decisionOptionsFailed, probe as decisionProbe, probeError as decisionProbeError, notes as decisionNotes };

export function setDecisionNotes(next: readonly string[]): void {
  setNotes(next);
}

/** Read GET /api/settings/decisions afresh; a failed read leaves the last answer (the forms' banner says why). */
export async function readDecisionInfo(): Promise<void> {
  try {
    setInfo(await getDecisionSettings());
  } catch {
    // The staged form's own read fails beside this one and the page's load-error banner says it (DEC-003).
  }
}

/** Read the model list GET /api/settings/decisions/options; a failure is the fallback's "couldn't check" state. */
export async function readDecisionOptions(): Promise<void> {
  try {
    setOptions(await getDecisionOptions());
    setOptionsFailed(false);
  } catch {
    setOptions(undefined);
    setOptionsFailed(true);
  }
}

export function setDecisionInfo(next: DecisionSettingsInfo | null): void {
  setInfo(next);
}

/**
 * A named state of the screen, for rule R1's per-state render (kit-shapes-round2 item 6): plain data a state
 * snapshot can set in place of the live signals, so the page's views and editors draw that state. Null in the page.
 */
export interface DecisionOverride {
  forms?: readonly FormBinding<any>[];
  info?: DecisionSettingsInfo | null;
  options?: DelegateOptions | undefined;
  optionsFailed?: boolean;
  probe?: DecisionProbeResult | null;
  probeError?: string | null;
  notes?: readonly string[] | null;
  formError?: SaveFailure | null;
  keyEditing?: boolean;
  keyConfirm?: string | null;
  keyBusy?: "save" | "remove" | null;
  keyRefusal?: string | null;
  keyRemoveError?: string | null;
  testBusy?: boolean;
  testAction?: ActionBinding;
  saveKeyAction?: ActionBinding;
  removeKeyAction?: ActionBinding;
}

const [override, setOverride] = createSignal<DecisionOverride | null>(null);
export { override as decisionOverride };
export function setDecisionOverride(next: DecisionOverride | null): void {
  setOverride(next);
}

/** An overridden value when a named state sets it, else the live one. Reactive in the page (override is null). */
export function snapshotDecision<K extends keyof DecisionOverride>(key: K, live: DecisionOverride[K]): DecisionOverride[K] {
  const o = override();
  return o && Object.hasOwn(o, key) ? (o[key] as DecisionOverride[K]) : live;
}

export function clearDecisionProbe(): void {
  setProbe(null);
  setProbeError(null);
}

// ---- The three declared buttons: Test Decisions, Save Key, Remove Key ----

/** Test Decisions: one canned check through the saved chain (DEC-022, DEC-023). */
export const testDecisionAction = createAction(
  DECISIONS["decisions.test"],
  async (t) => {
    setProbeError(null);
    const a = await route<DecisionProbeResult>(t, "/api/settings/decisions/probe", { method: "POST" });
    if (!a.ok) {
      setProbe(null);
      setProbeError(a.message);
      return { status: a.outcome, message: a.message, partial: false, ...(a.status ? { http: a.status } : {}) };
    }
    setProbe(a.body);
    // The probe also checked the key: show that at once, then take the server's own status.
    setInfo((i) => (i ? { ...i, chain: a.body.chain, key: keyAfterProbe(i.key, a.body) } : i));
    void readDecisionInfo();
    return { status: "saved", notes: [] };
  },
  pageTransport,
  solidCells,
  {
    disabled: () => {
      const why = decisionsForm.field("decisions.jev").disabled() ?? decisionsKeyForm.field("decisions.jev-key").disabled();
      if (why) return why;
      const i = info();
      return i && !i.chain.ready ? "Nobody can answer right now." : null;
    },
  },
);

/** Save Key: checks the typed key with Jev, then stores it; announces "Jev key saved." (DEC-015). */
export const saveKeyAction = createAction(
  DECISIONS["decisions.save-key"],
  async (t) => {
    const field = decisionsKeyForm.field("decisions.jev-key");
    const key = field.text();
    const out = await putKey(t, key);
    if (!out.ok) return { status: out.outcome, message: out.message, partial: false, ...(out.status ? { http: out.status } : {}) };
    // The box is never shown the key again; the read is empty by design.
    decisionsKeyForm.reset();
    void decisionsKeyForm.load();
    setInfo((i) =>
      i
        ? {
            ...i,
            key: { ...i.key, present: true, source: "file", status: "ok", last4: key.trim().slice(-4), checkedAt: Date.now(), message: undefined },
          }
        : i,
    );
    announce("Jev key saved.");
    void readDecisionInfo();
    return { status: "saved", notes: [] };
  },
  pageTransport,
  solidCells,
  {
    disabled: () => keyInputIssue(decisionsKeyForm.field("decisions.jev-key").text()),
  },
);

/** Remove Key: deletes the stored key from this machine, after the declaration's own question (DEC-020, DEC-021). */
export const removeKeyAction = createAction(
  DECISIONS["decisions.remove-key"],
  async (t) => {
    const a = await route<DecisionKeyInfo>(t, "/api/settings/decisions/key", { method: "DELETE" });
    if (!a.ok) return { status: a.outcome, message: `${sentence(a.message)} The key is still stored.`, partial: false, ...(a.status ? { http: a.status } : {}) };
    setInfo((i) => (i ? { ...i, key: a.body } : i));
    announce("Jev key removed.");
    void readDecisionInfo();
    return { status: "saved", notes: [] };
  },
  pageTransport,
  solidCells,
);

/** The key's chip and fact line (DEC-010, DEC-011), from what the server last said. */
export function keyState(): { key: DecisionKeyInfo; chain: DecisionChainStatus | undefined } | null {
  const i = info();
  return i ? { key: i.key, chain: i.chain } : null;
}
