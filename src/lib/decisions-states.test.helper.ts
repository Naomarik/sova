import type {
  DecisionChainStatus,
  DecisionFailure,
  DecisionKeyInfo,
  DecisionProbeResult,
  DecisionSettings,
  DecisionSettingsInfo,
  DelegateOptions,
  WorkerChoice,
} from "../../shared/protocol";
import type { ActionBinding, FormBinding, Transport } from "../../shared/settings-kit";
import { noWarnings, type PlacedWarnings } from "./decision-form";
import { liveDecisionActions } from "./decisions-draft";
import type { DecisionSource } from "./decisions-screen";
import { createAction } from "./settings-kit/actions";
import { plainCells } from "./settings-kit/cells";

/**
 * Settings → Decisions' R1 fixtures (test helper only: never shipped in the app chunk): one snapshot per state a
 * parity item shows in, so the kit's render check draws the page in each and finds that state's mark and quoted
 * words. Pure, DOM- and Solid-free.
 */

/** What a named state's stand-in source answers, field by field: the live screen reads its own signals and actions. */
export interface DecisionSnapshot {
  info?: DecisionSettingsInfo | null;
  options?: DelegateOptions | undefined;
  optionsFailed?: boolean;
  probe?: DecisionProbeResult | null;
  probeError?: string | null;
  notes?: PlacedWarnings | null;
  formError?: { message: string; partial: boolean } | null;
  keyEditing?: boolean;
  /** Remove Key's confirm is open on the action binding (Kit item 65: press with an ask that waits). */
  keyConfirm?: boolean;
  keyBusy?: "save" | "remove" | null;
  keyRemoveError?: string | null;
  testBusy?: boolean;
}

const NO_TRANSPORT: Transport = async () => {
  throw new Error("decisions snapshot: no transport");
};

/** A button binding in a snapshot state: the live action's answers, with error or disabled overridden. */
function snapshotAction(base: ActionBinding, over: { error?: { message: string; partial: boolean }; disabled?: () => string | null }): ActionBinding {
  return {
    decl: base.decl,
    press: (ask) => base.press(ask),
    running: () => base.running(),
    error: () => (over.error !== undefined ? over.error : base.error()),
    disabled: () => (over.disabled !== undefined ? over.disabled() : base.disabled()),
    asking: () => base.asking(),
    typed: () => base.typed(),
    input: (raw: string) => base.input(raw),
  };
}

/** An action binding that is running now and says its busy words (createAction's `busy` look): R1's busy state. */
function runningAction(base: ActionBinding, busy: string): ActionBinding {
  const a = createAction(base.decl, () => new Promise<never>(() => {}), NO_TRANSPORT, plainCells, { busy });
  void a.press(() => Promise.resolve(true));
  return a;
}

/** An action binding whose confirm is open now, with an ask that waits (Kit item 65): R1's confirm state. */
function confirmingAction(base: ActionBinding): ActionBinding {
  const a = createAction(base.decl, () => new Promise<never>(() => {}), NO_TRANSPORT, plainCells);
  void a.press(() => new Promise<never>(() => {}));
  return a;
}

/**
 * The source the screen's views and editors draw a named state over: its snapshot's answers, the screen's forms
 * (already read), and the declared actions with the snapshot's busy/error overrides.
 */
export function snapshotSource(snap: DecisionSnapshot, forms: readonly FormBinding<any>[]): DecisionSource {
  const staged = () => forms.find((f) => (f.spec.settings as readonly string[]).includes("decisions.jev"));
  const test = snap.testBusy ? runningAction(liveDecisionActions.test, "Asking…") : liveDecisionActions.test;
  const saveKey = snap.keyBusy === "save"
    ? runningAction(liveDecisionActions.saveKey, "Checking…")
    : snapshotAction(liveDecisionActions.saveKey, { disabled: () => null });
  const removeKey = snap.keyBusy === "remove"
    ? runningAction(liveDecisionActions.removeKey, "Removing…")
    : snap.keyRemoveError
      ? snapshotAction(liveDecisionActions.removeKey, { error: { message: snap.keyRemoveError, partial: false }, disabled: () => null })
      : snap.keyConfirm
        ? confirmingAction(liveDecisionActions.removeKey)
        : snapshotAction(liveDecisionActions.removeKey, { disabled: () => null });
  return {
    forms: () => forms,
    info: () => snap.info ?? null,
    options: () => snap.options,
    optionsFailed: () => snap.optionsFailed ?? false,
    probe: () => snap.probe ?? null,
    probeError: () => snap.probeError ?? null,
    notes: () => snap.notes ?? null,
    formError: () => snap.formError ?? staged()?.error() ?? null,
    actions: () => ({ test, saveKey, removeKey }),
    keyEditing: () => snap.keyEditing === true,
  };
}

const HAIKU: WorkerChoice = { backend: "claude-code", model: "claude-haiku-5-5", effort: "low" };
const SONNET: WorkerChoice = { backend: "claude-code", model: "claude-sonnet-5-5", effort: "low" };

/** The settings a fresh Decisions file has: Jev on, no key, no fallback, both features off. */
const SETTINGS: DecisionSettings = {
  version: 1,
  jev: { enabled: true },
  fallback: null,
  features: { attention: false, tags: false, reconcile: true },
  exclusions: [],
  neverSendTui: false,
};

const NO_KEY: DecisionKeyInfo = { present: false, status: "absent" };
const KEY_UNVERIFIED: DecisionKeyInfo = { present: true, last4: "ab12", source: "file", status: "unverified" };
const KEY_OK: DecisionKeyInfo = { present: true, last4: "ab12", source: "file", status: "ok", checkedAt: 1 };
const KEY_ENV: DecisionKeyInfo = { present: true, last4: "ab12", source: "env", status: "unverified" };

const READY_CHAIN = (providers: DecisionChainStatus["providers"] = [{ id: "jev", label: "Jev", state: "ok" }]): DecisionChainStatus => ({ ready: true, providers });
const NO_CHAIN = (reason?: string): DecisionChainStatus => ({ ready: false, providers: [], ...(reason ? { reason } : {}) });

const info = (over: Partial<DecisionSettingsInfo> & { settings?: Partial<DecisionSettings> } = {}): DecisionSettingsInfo => ({
  settings: { ...SETTINGS, ...(over.settings ?? {}) },
  defaults: SETTINGS,
  key: NO_KEY,
  chain: NO_CHAIN(),
  suggestions: [SONNET, { backend: "pi", model: "ollama-cloud/deepseek-v4.1-flash", effort: "off" }],
  backends: [
    { id: "claude-code", label: "Claude Code", efforts: ["low", "medium", "high"] },
    { id: "pi", label: "pi", efforts: ["off", "low", "medium", "high"] },
  ],
  file: "/home/proof/.pi/agent/sova/decisions-data.json",
  ...over,
});

/** The model list the fallback row asks for: both backends answered. */
const OPTIONS: DelegateOptions = {
  backends: [
    {
      id: "claude-code",
      label: "Claude Code",
      models: [
        { id: "claude-haiku-5-5", name: "Haiku", efforts: ["low", "medium", "high"] },
        { id: "claude-sonnet-5-5", name: "Sonnet", efforts: ["low", "medium", "high"] },
      ],
    },
    {
      id: "pi",
      label: "pi",
      models: [{ id: "ollama-cloud/deepseek-v4.1-flash", name: "DeepSeek", efforts: ["off", "low"] }],
    },
  ],
};

export interface DecisionStateData {
  /** The parity targets this state is responsible for finding. */
  shows: readonly string[];
  snapshot: DecisionSnapshot;
  /** Edits the screen's forms (already read) before drawing: typed text, a pick, an invalid list. */
  edit?: (forms: readonly FormBinding<any>[]) => void;
  /** Puts the forms through a save before drawing (the saved-with-notes banner, DEC-006): the server's notes. */
  save?: readonly string[];
  /** Puts the key form through a failed save before drawing (DEC-016): the refusal is drawn once, under the box. */
  keyFail?: { outcome: "refused" | "failed"; message: string };
}

/** One section's notes: `placeWarnings`' own shape. */
const placed = (notes: Partial<PlacedWarnings>): PlacedWarnings => ({ ...noWarnings(), ...notes });

const staged = (forms: readonly FormBinding<any>[]) => forms.find((f) => (f.spec.settings as readonly string[]).includes("decisions.jev"));
const keyForm = (forms: readonly FormBinding<any>[]) => forms.find((f) => (f.spec.settings as readonly string[]).includes("decisions.jev-key"));

/** The kit field of a form, loosely: only what a snapshot edits (input, pick). */
interface LooseField {
  input(raw: string): void;
  pick(v: unknown): void;
}
const looseField = (form: FormBinding<any> | undefined, id: string): LooseField => (form as unknown as { field(id: string): LooseField }).field(id);

const pickFallback = (v: WorkerChoice | null) => (forms: readonly FormBinding<any>[]) => {
  looseField(staged(forms), "decisions.fallback").pick(v);
};
const typeKey = (raw: string) => (forms: readonly FormBinding<any>[]) => {
  looseField(keyForm(forms), "decisions.jev-key").input(raw);
};
const pickJev = (on: boolean) => (forms: readonly FormBinding<any>[]) => {
  looseField(staged(forms), "decisions.jev").pick(on);
};

/** One probe-result state per failure word DEC-023 lists, so every drawn failure phrase is covered. */
const FAILURE_STATES: readonly [string, DecisionProviderIdForProbe, DecisionFailure][] = [
  ["rate-limit", "jev", "rate-limit"],
  ["timeout", "jev", "timeout"],
  ["network", "jev", "network"],
  ["auth", "jev", "auth"],
  ["auth-other", "claude-code", "auth"],
  ["quota", "jev", "quota"],
  ["overloaded", "jev", "overloaded"],
  ["server", "jev", "server"],
  ["malformed-answer", "jev", "malformed-answer"],
  ["too-large", "jev", "too-large"],
  ["unavailable", "jev", "unavailable"],
  ["bad-request", "jev", "bad-request"],
];
type DecisionProviderIdForProbe = "jev" | "claude-code";
const failureProbe = (provider: DecisionProviderIdForProbe, failure: DecisionFailure): DecisionProbeResult => ({
  ok: false,
  provider,
  failure,
  message: "No answer in 8 s.",
  chain: READY_CHAIN(),
});

export const DECISION_SNAPSHOTS: Readonly<Record<string, DecisionStateData>> = {
  default: {
    shows: ["decisions.chain#unavailable", "decisions.fallback#suggested"],
    snapshot: { info: info(), options: OPTIONS, optionsFailed: false },
  },
  "saved-notes": {
    shows: ["frame:decisions#save-notes"],
    snapshot: { info: info(), options: OPTIONS, optionsFailed: false },
    save: ["Open chats pick the new choices up at their next message."],
  },
  answering: {
    shows: [],
    snapshot: { info: info({ key: KEY_OK, chain: READY_CHAIN(), settings: { ...SETTINGS, features: { attention: false, tags: false, reconcile: true } } }), options: OPTIONS, optionsFailed: false },
  },
  "jev-off": {
    shows: [],
    snapshot: { info: info({ settings: { ...SETTINGS, jev: { enabled: false } }, key: KEY_OK, chain: NO_CHAIN() }), options: OPTIONS, optionsFailed: false },
    edit: pickJev(false),
  },
  "jev-rejected": {
    shows: [],
    snapshot: { info: info({ key: { ...KEY_UNVERIFIED, status: "rejected" }, chain: NO_CHAIN() }), options: OPTIONS, optionsFailed: false },
  },
  "jev-out-of-credit": {
    shows: [],
    snapshot: {
      info: info({
        key: KEY_OK,
        chain: READY_CHAIN([{ id: "jev", label: "Jev", state: "skipped", until: Date.now() + 60_000, lastFailure: { failure: "quota", message: "", at: 1 } }]),
      }),
      options: OPTIONS,
      optionsFailed: false,
    },
  },
  "jev-paused": {
    shows: ["decisions.chain"],
    snapshot: {
      info: info({
        key: KEY_OK,
        chain: READY_CHAIN([
          { id: "jev", label: "Jev", state: "skipped", until: Date.now() + 30_000, lastFailure: { failure: "rate-limit", message: "", at: 1 } },
          { id: "claude-code", label: "Claude Code · haiku", state: "ok" },
        ]),
      }),
      options: OPTIONS,
      optionsFailed: false,
    },
  },
  "jev-key-error": {
    shows: [],
    snapshot: { info: info({ key: { ...KEY_UNVERIFIED, status: "error", message: "timed out." } }), options: OPTIONS, optionsFailed: false },
  },
  "jev-env": {
    shows: ["decisions.jev-key#from-env"],
    snapshot: { info: info({ key: KEY_ENV }), options: OPTIONS, optionsFailed: false },
  },
  "jev-checking": {
    shows: ["decisions.save-key"],
    snapshot: { info: info({ key: KEY_UNVERIFIED }), options: OPTIONS, optionsFailed: false, keyEditing: true, keyBusy: "save" },
  },
  "key-saved": {
    shows: ["decisions.jev-key#replace", "decisions.remove-key"],
    snapshot: { info: info({ key: KEY_OK, chain: READY_CHAIN() }), options: OPTIONS, optionsFailed: false },
  },
  "key-removed": {
    shows: ["decisions.jev-key#enter", "decisions.save-key"],
    snapshot: { info: info(), options: OPTIONS, optionsFailed: false },
  },
  "key-stored": {
    shows: ["decisions.jev-key#replace", "decisions.remove-key"],
    snapshot: { info: info({ key: KEY_UNVERIFIED }), options: OPTIONS, optionsFailed: false },
  },
  "key-replace": {
    shows: ["decisions.jev-key#enter", "decisions.jev-key#about", "decisions.jev-key#cancel", "decisions.save-key"],
    snapshot: { info: info({ key: KEY_UNVERIFIED }), options: OPTIONS, optionsFailed: false, keyEditing: true },
  },
  "key-empty": {
    shows: ["decisions.jev-key"],
    snapshot: { info: info(), options: OPTIONS, optionsFailed: false },
    edit: typeKey(""),
  },
  "key-invalid-space": {
    shows: ["decisions.jev-key"],
    snapshot: { info: info(), options: OPTIONS, optionsFailed: false },
    edit: typeKey("ts_abc def"),
  },
  "key-invalid-short": {
    shows: ["decisions.jev-key"],
    snapshot: { info: info(), options: OPTIONS, optionsFailed: false },
    edit: typeKey("short"),
  },
  "key-confirm": {
    shows: ["decisions.remove-key#confirm"],
    snapshot: { info: info({ key: KEY_UNVERIFIED }), options: OPTIONS, optionsFailed: false, keyConfirm: true },
  },
  "key-removing": {
    shows: ["decisions.remove-key"],
    snapshot: { info: info({ key: KEY_UNVERIFIED }), options: OPTIONS, optionsFailed: false, keyBusy: "remove" },
  },
  "key-remove-failed": {
    shows: ["decisions.remove-key"],
    snapshot: {
      info: info({ key: KEY_UNVERIFIED }),
      options: OPTIONS,
      optionsFailed: false,
      keyRemoveError: "The server isn't reachable. The key is still stored.",
    },
  },
  "key-refused": {
    shows: ["decisions.jev-key#refused"],
    snapshot: { info: info(), options: OPTIONS, optionsFailed: false },
    keyFail: { outcome: "refused", message: "Jev didn't accept that key, so it wasn't saved. That key was revoked." },
  },
  "key-not-saved": {
    shows: ["decisions.jev-key#refused"],
    snapshot: { info: info(), options: OPTIONS, optionsFailed: false },
    keyFail: { outcome: "refused", message: "Paste the whole key: 20 to 512 characters, no spaces. The key wasn't saved." },
  },
  "test-busy": {
    shows: ["decisions.test"],
    snapshot: { info: info({ key: KEY_OK, chain: READY_CHAIN() }), options: OPTIONS, optionsFailed: false, testBusy: true },
  },
  "test-ok": {
    shows: ["decisions.test#result"],
    snapshot: { info: info({ key: KEY_OK, chain: READY_CHAIN() }), options: OPTIONS, optionsFailed: false, probe: { ok: true, provider: "jev", latencyMs: 400, chain: READY_CHAIN() } },
  },
  "test-fellback": {
    shows: ["decisions.test#result"],
    snapshot: {
      info: info({ key: KEY_OK, chain: READY_CHAIN() }),
      options: OPTIONS,
      optionsFailed: false,
      probe: { ok: true, provider: "claude-code", model: "haiku", latencyMs: 4140, fellBackFrom: { provider: "jev", failure: "rate-limit", message: "429" }, chain: READY_CHAIN() },
    },
  },
  ...Object.fromEntries(
    FAILURE_STATES.map(([name, provider, failure]) => [
      `test-failure-${name}`,
      {
        shows: ["decisions.test#result"],
        snapshot: { info: info({ key: KEY_OK, chain: READY_CHAIN() }), options: OPTIONS, optionsFailed: false, probe: failureProbe(provider, failure) },
      },
    ]),
  ),
  "test-probe-error": {
    shows: ["decisions.test#result"],
    snapshot: { info: info({ key: KEY_OK, chain: READY_CHAIN() }), options: OPTIONS, optionsFailed: false, probe: null, probeError: "The Sova server isn't reachable" },
  },
  "fallback-options-unchecked": {
    shows: ["decisions.fallback#options-unchecked"],
    snapshot: { info: info({ key: KEY_OK, chain: READY_CHAIN() }), options: OPTIONS, optionsFailed: true },
    edit: pickFallback(HAIKU),
  },
  "fallback-refused": {
    shows: ["decisions.fallback#refused"],
    snapshot: {
      info: info({ key: KEY_OK, chain: READY_CHAIN() }),
      options: OPTIONS,
      optionsFailed: false,
      formError: { message: "Fallback model: Claude Code doesn't offer haiku.", partial: false },
    },
    edit: pickFallback(HAIKU),
  },
  "fallback-notes": {
    shows: ["decisions.fallback#notes"],
    snapshot: {
      info: info({ key: KEY_OK, chain: READY_CHAIN() }),
      options: OPTIONS,
      optionsFailed: false,
      notes: placed({ fallback: ["haiku is off by policy", "Not verified, because pi couldn't list its models (offline): Fallback model"] }),
    },
    edit: pickFallback(HAIKU),
  },
  "fallback-chain": {
    shows: ["decisions.chain"],
    snapshot: {
      info: info({
        settings: { ...SETTINGS, fallback: HAIKU },
        key: KEY_OK,
        chain: READY_CHAIN([
          { id: "jev", label: "Jev", state: "ok" },
          { id: "claude-code", label: "Claude Code · haiku", state: "ok" },
        ]),
      }),
      options: OPTIONS,
      optionsFailed: false,
    },
    edit: pickFallback(HAIKU),
  },
  "fallback-chain-none": {
    shows: ["decisions.chain"],
    snapshot: {
      info: info({
        settings: { ...SETTINGS, fallback: HAIKU },
        key: KEY_OK,
        chain: NO_CHAIN("Unavailable: nothing can answer right now. Nothing is checked."),
      }),
      options: OPTIONS,
      optionsFailed: false,
    },
    edit: pickFallback(HAIKU),
  },
  "features-notes": {
    shows: [],
    snapshot: {
      info: info({ key: KEY_OK, chain: READY_CHAIN() }),
      options: OPTIONS,
      optionsFailed: false,
      notes: placed({ features: ["Nothing can answer. The features stay unavailable and send nothing until one is."] }),
    },
  },
  "exclusions-invalid": {
    shows: ["decisions.exclusions"],
    snapshot: { info: info(), options: OPTIONS, optionsFailed: false },
    edit: (forms) => looseField(staged(forms), "decisions.exclusions").pick(["relative/path"]),
  },
  "exclusions-many": {
    shows: ["decisions.exclusions"],
    snapshot: { info: info(), options: OPTIONS, optionsFailed: false },
    edit: (forms) => looseField(staged(forms), "decisions.exclusions").pick(Array.from({ length: 101 }, (_, i) => `/srv/p${i}`)),
  },
};
