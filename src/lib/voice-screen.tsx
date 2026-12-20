/**
 * Settings → Voice's one DOM-free factory: the screen's views, its two bespoke editors (the models list and the
 * calibration flow), the declared action bindings and every handler, so the component, the R1 named states and the
 * tests drive the same code. The state is kept by the form's binding (a WeakMap), so PageView's views and editors find
 * the same factory through the form they are handed, as Keyboard's factory does.
 *
 * Today's behaviour and words (src/components/VoiceSetup.tsx, VoiceModels.tsx, VoiceCalibration.tsx before the
 * rebuild): every action acts at once over the transport; declared action buttons are Kit ButtonRows over
 * createAction bindings (Kit 82 placement labels, the part marks wrapped around them); the four confirms are Kit's
 * own confirm (Kit 65 + 101): the declaration's template filled from the live status, its own yes label, asked once,
 * Cancel sends nothing; the views' view-only controls and the bespoke editors' own buttons are Kit 88 `data-local`
 * buttons listed in server/form-inventory.test.ts LOCAL_BUTTONS. Temporary per-item state (the setup log, the copied
 * mark, the mic result, the calibration flow, an opened compare row, a reverted result) resets when the active model
 * or device changes, when the screen is left and when Settings closes; the open confirm lives on its binding and
 * closes with it (Kit's clearActionConfirms).
 */
import { createSignal, For, Show, type Accessor, type JSX } from "solid-js";
import type { VoiceCalibrationRow, VoiceCalibrationRun, VoiceDeviceInfo, VoiceModelScore, VoiceModelState, VoiceStatus, VoiceStep } from "../../shared/protocol";
import type { ActionBinding, ActionPartBinding, ButtonBinding, ConfirmAnswer, EditorProps, FormBinding, SaveOutcome, Transport } from "../../shared/settings-kit";
import { VOICE, VOICE_MODEL_IDS } from "../../shared/settings/voice";
import { announce } from "./ui-state";
import { clearActionConfirms, clearActionErrors, createAction, type ActionRun } from "./settings-kit/actions";
import { createActionPart } from "./settings-kit/action-part";
import { clearFormSaveError } from "./settings-kit/form";
import type { Cells } from "./settings-kit/cells";
import { plainCells } from "./settings-kit/cells";
import { Banner, Chip, Icon } from "../components/ui";
import { ChangedMark, readLineId, rowBusy } from "../components/form/rows";
import { ButtonRow } from "../components/form/button-row";
import { PartPickButton } from "../components/form/part-pick";
import { captureSupported, startCapture, type Recorder } from "./voice/capture";
import { voiceDeviceInfo } from "./voice/device";
import {
  BACKEND_LABEL,
  clock,
  diskSize,
  ENGINE_LABEL,
  etaSentence,
  languagesWord,
  micErrorSentence,
  modelName,
  percentWer,
  perClip,
  readyLine,
  roughTime,
  settingsWords,
  STEP_LABEL,
  STEP_STATE_WORD,
  stepFigure,
  unsupportedReason,
  wordDiff,
} from "./voice/format";
import { SPEECH_RMS } from "./voice/wav";
import { UNREACHABLE } from "./settings-kit/action-state";

/** The words the screen's banners say (Kit's read-failed banner: today's title; no unchanged sentence, as today). */
export const VOICE_WORDS = { readFailed: "Couldn't read the voice status.", readUnchanged: "", saveFailed: "Couldn't save that.", saveUnchanged: "Nothing changed." } as const;

type MicKind = "heard" | "nothing" | "no-recording" | "blocked" | "timeout" | "other";
type ViewCtx = { forms?: readonly FormBinding<any>[]; reading?: () => boolean };

/** What a test or a named state may replace beside the forms and the transport. */
export interface VoiceOverrides {
  status?: () => VoiceStatus | null;
  statusError?: () => string | null;
  adopt?: (s: VoiceStatus) => void;
  refresh?: () => Promise<VoiceStatus | null>;
  device?: () => VoiceDeviceInfo;
  actions?: Partial<Record<string, ActionBinding>>;
  /** The clipboard write (tests pass a stand-in; the page uses navigator.clipboard). */
  copy?: (text: string) => Promise<void>;
  /** The setup log lines (the page passes the status module's log; a named state passes its own). */
  log?: () => { at: number; text: string }[];
}

const plainDevice = (): VoiceDeviceInfo =>
  typeof localStorage !== "undefined" && typeof navigator !== "undefined" ? voiceDeviceInfo() : { id: "00000000-0000-4000-8000-000000000000", label: "Linux · Chrome", app: false };

const deviceQuery = (d: VoiceDeviceInfo) => `device=${encodeURIComponent(d.id)}&label=${encodeURIComponent(d.label)}${d.app ? "&app=1" : ""}`;
const JSON_HEADERS = { "Content-Type": "application/json" };
const CHECKSUM = "The download didn't match its checksum and was deleted. Download it again.";
const pct = (p?: { done: number; total: number }) => (p ? Math.round((p.done / Math.max(1, p.total)) * 100) : 0);
const capSec = (long?: boolean) => (long ? 60 : 20);
const askAlready = () => Promise.resolve(true);
/** Why this browser cannot record, or null: no window in the server render (the kit's R1 states). */
const captureWhy = (): string | null => (typeof window === "undefined" ? null : unsupportedReason(captureSupported()));
const done: SaveOutcome = { status: "saved", notes: [] };

/** The room a download needs: the file, the engine on first use, and 50 MB to spare. */
const needBytes = (m: VoiceModelState) => m.bytes + (m.engineBytes ?? 0) + 50e6;
const modelsOnDisk = (s: VoiceStatus) => {
  const kept = (s.models ?? []).filter((m) => m.state === "ready" || m.state === "downloading" || m.state === "verifying" || m.state === "failed");
  const engine = kept.some((m) => m.engine === "transcribe") ? "transcribe.cpp, " : "";
  return `${engine}${kept.length === 1 ? "the model" : `${kept.length} models`}`;
};
const nameOf = (st: VoiceStatus, id: string) => {
  const m = st?.models?.find((x) => x.id === id);
  return m ? modelName(m) : id;
};
const runLabelOf = (st: VoiceStatus) => (st.models.find((m) => m.id === st.activeModel)?.tunable === false ? "Score This Model" : "Find Best Settings");

/** One sweep on this install: how many settings, and about how long on `clips` clips (today's estimate). */
function estimate(st: VoiceStatus, clips: number): { settings: number; sec: number } {
  const active = st.models.find((m) => m.id === st.activeModel);
  const settings = active && !active.tunable ? 1 : st.installed?.backend === "cpu" ? 4 : 12;
  const perInference = Math.max(0.3, ((active?.selftestMs ?? st.installed?.selftestMs ?? 500) / 1000) * 2);
  return { settings, sec: (settings + (settings > 1 ? 1 : 0)) * clips * perInference };
}

/** The model row's parity part: the id with dots and other marks as dashes (`ggml-distil-large-v3-5`). */
const modelPart = (id: string) => id.replace(/[^a-z0-9]+/gi, "-").toLowerCase();

/** The four declared confirms (Kit 65 + 101): today's words are the declaration's `{…}` template filled from live data. */
type ConfirmActionId = "voice.uninstall" | "voice.delete-model" | "voice.delete-clips" | "voice.forget-device";
type ConfirmTarget =
  | { kind: "voice.uninstall" }
  | { kind: "voice.delete-model"; id: string }
  | { kind: "voice.delete-clips" }
  | { kind: "voice.forget-device"; id: string; label: string };

/** The declaration's confirm template, by action id. */
function confirmTemplateOf(id: ConfirmActionId): string {
  switch (id) {
    case "voice.uninstall":
      return VOICE["voice.uninstall"].confirm ?? "";
    case "voice.delete-model":
      return VOICE["voice.delete-model"].confirm ?? "";
    case "voice.delete-clips":
      return VOICE["voice.delete-clips"].confirm ?? "";
    case "voice.forget-device":
      return VOICE["voice.forget-device"].confirm ?? "";
  }
}

/** Today's plain-data values for one confirm's placeholders, from the live status (safe defaults while it is unread). */
function confirmValuesOf(id: ConfirmActionId, target: ConfirmTarget, s: VoiceStatus | null): Record<string, string> {
  switch (id) {
    case "voice.uninstall":
      return {
        "The voice folder and its size": s && s.diskBytes !== undefined ? `The voice folder (${diskSize(s.diskBytes)})` : "The voice folder",
        "the models on disk": s ? modelsOnDisk(s) : "0 models",
      };
    case "voice.delete-model": {
      const modelId = (target as { id?: string }).id;
      const m = s?.models?.find((x) => x.id === modelId);
      return { model: m ? modelName(m) : "the model", size: m ? diskSize(m.bytes) : "0 MB" };
    }
    case "voice.delete-clips": {
      const n = s?.calibration?.clips.length ?? 0;
      return { count: String(n), sentences: n === 1 ? "sentence" : "sentences" };
    }
    case "voice.forget-device": {
      const t = target as { id?: string; label?: string };
      const d = s?.devices?.find((x) => x.id === t.id);
      return { device: d ? `${d.label}${d.app ? " (app)" : ""}` : (t.label ?? "this device") };
    }
  }
}

/** Fill the declaration's confirm template with these values (Kit 101's rule: exact placeholder text inside braces). */
function fillConfirm(id: ConfirmActionId, values: Readonly<Record<string, string>>): string {
  return confirmTemplateOf(id).replace(/\{([^{}]+)\}/g, (whole, key: string) => (typeof values[key] === "string" ? values[key]! : whole));
}

/**
 * A createAction binding whose confirm question is the declaration's template filled from live data at ask time: the
 * binding is made once (its running, error and confirm state stay put across polls) while its question follows the
 * status, so sizes, model counts and clip counts are today's when the confirm opens (Kit 101 fills values at creation).
 */
function withLiveConfirm(inner: ActionBinding, live: () => string): ActionBinding {
  return {
    ...inner,
    press: (ask) => inner.press((_question, options, gate) => ask(live(), options, gate)),
    asking: () => {
      const a = inner.asking();
      if (!a) return null;
      return {
        ...a,
        get question() {
          return live();
        },
      };
    },
  };
}

/** A binding made once and kept (a factory's cached placement or row binding). */
function cachedOnce<T>(make: () => T): () => T {
  let made = false;
  let value: T;
  return () => {
    if (!made) {
      made = true;
      value = make();
    }
    return value;
  };
}

/** Why a model row's Download/Retry is off now (today's words): a running download, or not enough disk space. */
function downloadBlockedNow(s: VoiceStatus | null, m: VoiceModelState): string | null {
  const job = s?.modelJob && !s.modelJob.outcome ? s.modelJob : undefined;
  if (job) return "Another download is running.";
  const free = s?.diskFree;
  if (free !== undefined && free < needBytes(m)) return `Needs ${diskSize(needBytes(m))}; this disk has ${diskSize(free)} free.`;
  return null;
}

interface JsonAnswer {
  ok: true;
  body: unknown;
}
interface FailedAnswer {
  ok: false;
  outcome: "refused" | "failed";
  message: string;
}
async function send(t: Transport, path: string, init?: RequestInit): Promise<JsonAnswer | FailedAnswer> {
  let res: Response;
  try {
    res = await t(path, init);
  } catch {
    return { ok: false, outcome: "failed", message: UNREACHABLE };
  }
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    body = null;
  }
  if (res.ok) return { ok: true, body };
  const said = body && typeof body === "object" && typeof (body as { error?: unknown }).error === "string" ? (body as { error: string }).error.trim() : "";
  return {
    ok: false,
    outcome: res.status >= 400 && res.status < 500 ? "refused" : "failed",
    message: said || (res.status >= 400 && res.status < 500 ? "That didn't work." : "The Sova server didn't answer."),
  };
}
const isStatus = (b: unknown): b is VoiceStatus => !!b && typeof b === "object" && typeof (b as { state?: unknown }).state === "string";

/** The factory's state and renderers, as its component, its named states and its tests see them. */
export interface VoiceState {
  words: typeof VOICE_WORDS;
  actions: Record<string, ButtonBinding>;
  /** Every binding the factory made (principals and per-row placements), for a visit's end and tests. */
  allActions(): ButtonBinding[];
  /** Every binding by a stable key, as PageView's actions map: a visit's end clears their errors and open confirms. */
  pageActions(): Record<string, ButtonBinding>;
  /** The row's Delete Model binding (cached per model id): what its ButtonRow draws and its confirm lives on. */
  deleteModelAction(id: string): ActionBinding;
  /** The row's Forget binding (cached per device id and label): what its ButtonRow draws and its confirm lives on. */
  forgetAction(id: string, label: string): ActionBinding;
  /** The row's Use These Settings part binding (Kit 121, voice.device-settings#entry), cached per result row key. */
  applyAction(key: string): ActionPartBinding;
  renderSetup(): JSX.Element;
  renderEngine(): JSX.Element;
  renderModels(field: EditorProps<"voice.model">["fields"]["voice.model"]): JSX.Element;
  renderThisDevice(field: EditorProps<"voice.device-settings">["fields"]["voice.device-settings"]): JSX.Element;
  renderOtherDevices(): JSX.Element;
  renderMaintenance(): JSX.Element;
  /** Called when the status changes (active model or device): per-item temporary state resets. */
  sync(): void;
  reset(): void;
  // Handlers (the views press these; tests press them or the action bindings).
  setup(kind: "gpu" | "resume" | "cpu"): Promise<SaveOutcome>;
  cancelSetup(): Promise<SaveOutcome>;
  repair(): Promise<SaveOutcome>;
  uninstall(): Promise<SaveOutcome>;
  toggleLog(): void;
  logOpen(): boolean;
  copySetupCommand(cmd: string): Promise<void>;
  copyModelCommand(id: string, cmd: string): Promise<void>;
  copyPath(id: string, path: string): Promise<void>;
  copied(): string | null;
  copyFailed(): string | null;
  micPress(): void;
  micPhase(): "idle" | "recording" | "working";
  micLeft(): number;
  micResult(): { kind: MicKind; text: string } | null;
  micSay(kind: MicKind, text: string | null): void;
  micSet(phase: "idle" | "recording" | "working", left?: number): void;
  transcribe(wav: Uint8Array): Promise<SaveOutcome>;
  transcript(): { text: string; ms: number } | null;
  uploadClip(n: number, wav: Uint8Array): Promise<SaveOutcome>;
  downloadModel(id: string): Promise<SaveOutcome>;
  checkModelPackages(id: string): Promise<SaveOutcome>;
  cancelDownload(): Promise<SaveOutcome>;
  deleteModel(id: string): Promise<SaveOutcome>;
  calOpen(): number | null;
  calIndex(): number;
  calPhase(): "idle" | "recording" | "uploading";
  calLine(): string | null;
  calSec(): number;
  calLevel(): number;
  openCalibration(): void;
  closeCalibration(): void;
  calGo(to: number): void;
  calPress(): void;
  calKeyDown(e: { key: string; stopPropagation?(): void; preventDefault?(): void }): void;
  calSet(phase: "idle" | "recording" | "uploading", line?: string | null, sec?: number): void;
  runFindBest(): Promise<SaveOutcome>;
  stopFindBest(): Promise<SaveOutcome>;
  compareOpen(): string | null;
  setCompareOpen(key: string | null): void;
  reverted(): boolean;
  setReverted(on: boolean): void;
  applyRow(key: string): Promise<void>;
  revert(): Promise<void>;
  deleteClips(): Promise<SaveOutcome>;
  forgetDevice(id: string, label: string): Promise<SaveOutcome>;
  /** True when the status is ready (the ready sections draw). */
  ready(): boolean;
}

/** Each form's state, by its binding: an editor is handed its fields only, and finds the screen's state here. */
const SCREENS = new WeakMap<object, VoiceState>();
export const screenFor = (form: FormBinding<any>): VoiceState => SCREENS.get(form) ?? voiceScreen([form], undefined, plainCells);

export function voiceScreen(forms: readonly FormBinding<any>[], t?: Transport, cells: Cells = plainCells, o: VoiceOverrides = {}): VoiceState {
  const form = forms.find((f) => (f.spec.settings as readonly string[]).includes("voice.model")) ?? forms[0]!;
  const transport: Transport = t ?? (async () => new Response("{}"));
  const liveStatus = (): VoiceStatus | null => o.status?.() ?? null;
  // One stable proxy over the live status: building a view reads none of it, while each JSX getter that reads a
  // property tracks the status signal (so a poll/refresh updates the drawn values in place instead of re-running the
  // view and replacing its DOM: a running ButtonRow keeps its element and focus).
  const statusProxy = new Proxy({} as VoiceStatus, {
    get: (_t, prop) => {
      const cur = liveStatus();
      return cur ? (cur as unknown as Record<PropertyKey, unknown>)[prop] : undefined;
    },
  });
  const status = (): VoiceStatus => statusProxy;
  const device = (): VoiceDeviceInfo => (o.device ?? plainDevice)();
  const adopt = (s: VoiceStatus) => o.adopt?.(s);
  const refresh = async (): Promise<VoiceStatus | null> => {
    if (o.refresh) return o.refresh();
    const a = await send(transport, "/api/voice");
    if (a.ok && isStatus(a.body)) {
      adopt(a.body);
      return a.body;
    }
    return null;
  };
  const clipCopy = async (text: string): Promise<void> => {
    if (o.copy) return o.copy(text);
    if (typeof navigator === "undefined" || !navigator.clipboard) throw new Error("no clipboard");
    await navigator.clipboard.writeText(text);
  };

  // ---- the bindings this factory makes (principal and per-placement), kept for errors, confirms and a visit's end ----
  const allBindings: ButtonBinding[] = [];
  /** Bindings a ButtonRow draws in this visit; their own inline error already says the reason, so the banner keeps its title alone. */
  const drawnBindings = new Set<ButtonBinding>();
  const drawn = <B extends ButtonBinding>(b: B): B => {
    drawnBindings.add(b);
    return b;
  };
  /** Bumped when a binding registers, so the action-error banner re-renders when a row binding (made during render) appears. */
  const [bindingsTick, setBindingsTick] = createSignal(0);
  /** The createAction binding behind a live-confirm wrapper (the kit's error/confirm clearers are keyed by the inner one). */
  const innerOf = new WeakMap<ButtonBinding, ButtonBinding>();
  const pageBindings = new Map<string, ButtonBinding>();
  const register = <B extends ButtonBinding>(key: string, b: B): B => {
    if (!allBindings.includes(b)) {
      allBindings.push(b);
      setBindingsTick((n) => n + 1);
    }
    if (![...pageBindings.values()].includes(b)) pageBindings.set(key, b);
    return b;
  };

  // ---- temporary per-item state ----
  const [logOpen, setLogOpen] = createSignal(false);
  const [copied, setCopied] = createSignal<string | null>(null);
  const [copyFailed, setCopyFailed] = createSignal<string | null>(null);
  const [setupMode, setSetupMode] = createSignal<"gpu" | "resume" | "cpu">("gpu");
  const [targetModel, setTargetModel] = createSignal<string | null>(null);
  const [targetLabel, setTargetLabel] = createSignal("");
  const [modelOp, setModelOp] = createSignal<"download" | "check" | "cancel">("download");
  const [clipUpload, setClipUpload] = createSignal<{ n: number; wav: Uint8Array } | null>(null);
  const [findOp, setFindOp] = createSignal<"run" | "stop">("run");
  const [pendingClip, setPendingClip] = createSignal<Uint8Array | null>(null);
  const [lastTranscript, setLastTranscript] = createSignal<{ text: string; ms: number } | null>(null);
  const [micPhase, setMicPhase] = createSignal<"idle" | "recording" | "working">("idle");
  const [micLeft, setMicLeft] = createSignal(3);
  const [micResult, setMicResult] = createSignal<{ kind: MicKind; text: string } | null>(null);
  const [calOpen, setCalOpen] = createSignal<number | null>(null);
  const [calIndex, setCalIndex] = createSignal(0);
  const [calPhase, setCalPhase] = createSignal<"idle" | "recording" | "uploading">("idle");
  const [calSec, setCalSec] = createSignal(0);
  const [calLevel, setCalLevel] = createSignal(0);
  const [calLine, setCalLine] = createSignal<string | null>(null);
  const [calHidden, setCalHidden] = createSignal<string | null>(null);
  const [reverted, setReverted] = createSignal(false);
  const [compareOpen, setCompareOpen] = createSignal<string | null>(null);
  let micRec: Recorder | null = null;
  let micTimer: ReturnType<typeof setInterval> | undefined;
  let calRec: Recorder | null = null;
  let calTimer: ReturnType<typeof setInterval> | undefined;

  const dropMic = () => {
    clearInterval(micTimer);
    micTimer = undefined;
    micRec?.cancel();
    micRec = null;
  };
  const dropCal = () => {
    clearInterval(calTimer);
    calTimer = undefined;
    calRec?.cancel();
    calRec = null;
  };
  const clearable = (b: ButtonBinding): ButtonBinding => innerOf.get(b) ?? b;
  const resetItemState = (): void => {
    dropMic();
    dropCal();
    clearActionConfirms(allBindings.map(clearable));
    setLogOpen(false);
    setCopied(null);
    setCopyFailed(null);
    setSetupMode("gpu");
    setTargetModel(null);
    setTargetLabel("");
    setModelOp("download");
    setFindOp("run");
    setClipUpload(null);
    setPendingClip(null);
    setLastTranscript(null);
    setMicPhase("idle");
    setMicLeft(3);
    setMicResult(null);
    setCalOpen(null);
    setCalIndex(0);
    setCalPhase("idle");
    setCalSec(0);
    setCalLevel(0);
    setCalLine(null);
    setCalHidden(null);
    setReverted(false);
    setCompareOpen(null);
  };
  let seenKey = "";
  const sync = (): void => {
    const s = status();
    const key = s ? `${s.state}|${s.activeModel}|${s.device?.id ?? ""}` : "";
    if (key !== seenKey) {
      seenKey = key;
      resetItemState();
    }
  };
  const reset = (): void => {
    resetItemState();
    clearActionErrors(allBindings.map(clearable));
    const s = status();
    seenKey = s ? `${s.state}|${s.activeModel}|${s.device?.id ?? ""}` : "";
  };

  // ---- the declared actions, through createAction (rules R2/R5) ----
  type ActionId = "voice.setup" | "voice.cancel-setup" | "voice.repair" | "voice.uninstall" | "voice.test-mic" | "voice.download-model" | "voice.delete-model" | "voice.calibrate" | "voice.find-best" | "voice.delete-clips" | "voice.forget-device";
  const notRead = (): string | null => (!form.loaded() ? (form.loadError() ?? "Not read yet.") : null);
  const busyNow = (): boolean => allBindings.some((a) => a.running());
  const busyOther = (self: ButtonBinding | null): boolean => allBindings.some((a) => a !== self && a.running());
  const off = (why?: string | null): boolean => busyNow() || !form.loaded() || !!why;
  const offWhyFor = (self: ButtonBinding | null, why?: string | null): string | null => notRead() ?? (busyOther(self) ? "Another action is running." : null) ?? (why ?? null);
  /** A binding whose own disabled reason leaves out its own run (Kit 119: its own write is aria-disabled, focus kept). */
  const selfOff = <B extends ButtonBinding>(make: (disabled: () => string | null) => B, why?: () => string | null): B => {
    let self: B | undefined;
    const b = make(() => offWhyFor(self ?? null, why?.() ?? null));
    self = b;
    return b;
  };
  /** Starting any action clears earlier action failures (today's one action error), and a failed run re-reads the status once. */
  const clearActionFailure = (): void => {
    clearActionErrors(allBindings.map(clearable));
    clearFormSaveError(form);
  };
  const wrapRun = (run: ActionRun): ActionRun => async (tr, chosen) => {
    clearActionFailure();
    try {
      const out = await run(tr, chosen);
      if (out.status === "failed" || out.status === "refused") void refresh().catch(() => {});
      return out;
    } catch (err) {
      void refresh().catch(() => {});
      throw err;
    }
  };
  const mk = (id: ActionId, run: ActionRun, why?: () => string | null): ActionBinding => {
    if (o.actions?.[id]) return register(id, o.actions[id]!);
    const wrapped = wrapRun(run);
    return register(id, selfOff((disabled) => createAction(VOICE[id], wrapped, transport, cells, { disabled }), why));
  };
  const mkPlacement = (key: string, id: ActionId, run: ActionRun, why?: () => string | null): ActionBinding =>
    register(key, selfOff((disabled) => createAction(VOICE[id], wrapRun(run), transport, cells, { disabled }), why));
  /** A templated confirm (Kit 65 + 101): filled from live data when it opens, its own labels and Cancel in the kit's group. */
  const mkConfirm = (key: string, id: ConfirmActionId, target: () => ConfirmTarget, run: ActionRun, why?: () => string | null): ActionBinding => {
    if (key === id && o.actions?.[id]) return register(id, o.actions[id]!);
    const values = () => confirmValuesOf(id, target(), liveStatus());
    const wrapped = wrapRun(run);
    let self: ActionBinding | undefined;
    const inner = createAction(VOICE[id], wrapped, transport, cells, { values: values(), disabled: () => offWhyFor(self ?? null, why?.() ?? null) });
    const b = register(key, withLiveConfirm(inner, () => fillConfirm(id, values())));
    innerOf.set(b, inner);
    self = b;
    return b;
  };

  // One route each, shared by a principal binding and the placements a view draws.
  const postSetup = async (tr: Transport, mode: "gpu" | "cpu"): Promise<SaveOutcome> => {
    const a = await send(tr, "/api/voice/install", { method: "POST", headers: JSON_HEADERS, body: JSON.stringify({ backend: mode }) });
    if (!a.ok) return { status: a.outcome, message: a.message, partial: false };
    if (isStatus(a.body)) adopt(a.body);
    return done;
  };
  const postDownload = async (tr: Transport, id: string): Promise<SaveOutcome> => {
    const a = await send(tr, `/api/voice/models/${encodeURIComponent(id)}/download`, { method: "POST", headers: JSON_HEADERS });
    if (!a.ok) return { status: a.outcome, message: a.message, partial: false };
    if (isStatus(a.body)) adopt(a.body);
    return done;
  };
  const postCancelDownload = async (tr: Transport): Promise<SaveOutcome> => {
    const a = await send(tr, "/api/voice/models/cancel", { method: "POST", headers: JSON_HEADERS });
    if (!a.ok) return { status: a.outcome, message: a.message, partial: false };
    if (isStatus(a.body)) adopt(a.body);
    return done;
  };
  const deleteModelDo = async (tr: Transport, id: string): Promise<SaveOutcome> => {
    const a = await send(tr, `/api/voice/models/${encodeURIComponent(id)}`, { method: "DELETE" });
    if (!a.ok) return { status: a.outcome, message: a.message, partial: false };
    await refresh();
    return done;
  };
  const forgetDo = async (tr: Transport, id: string): Promise<SaveOutcome> => {
    const a = await send(tr, `/api/voice/devices/${encodeURIComponent(id)}`, { method: "DELETE" });
    if (!a.ok) return { status: a.outcome, message: a.message, partial: false };
    if (isStatus(a.body)) adopt(a.body);
    return done;
  };
  const findBestDo = async (tr: Transport, op: "run" | "stop"): Promise<SaveOutcome> => {
    const info = device();
    if (op === "stop") {
      const a = await send(tr, `/api/voice/calibration/stop?device=${encodeURIComponent(info.id)}`, { method: "POST", headers: JSON_HEADERS });
      if (!a.ok) return { status: a.outcome, message: a.message, partial: false };
      if (isStatus(a.body)) adopt(a.body);
      return done;
    }
    const a = await send(tr, `/api/voice/calibration/run?device=${encodeURIComponent(info.id)}`, { method: "POST", headers: JSON_HEADERS, body: JSON.stringify({ device: info }) });
    if (!a.ok) return { status: a.outcome, message: a.message, partial: false };
    if (isStatus(a.body)) adopt(a.body);
    return done;
  };

  // Principal bindings (the declared actions' own ids; tests and named states press them).
  const setupRun: ActionRun = async (tr) => {
    const mode = setupMode() === "cpu" ? "cpu" : setupMode() === "resume" ? (status()?.install?.mode === "cpu" ? "cpu" : "gpu") : "gpu";
    const out = await postSetup(tr, mode);
    if (out.status === "saved") announce("Setting up voice.");
    return out;
  };
  const cancelSetupRun: ActionRun = async (tr) => {
    const a = await send(tr, "/api/voice/install/cancel", { method: "POST", headers: JSON_HEADERS });
    if (!a.ok) return { status: a.outcome, message: a.message, partial: false };
    if (isStatus(a.body)) adopt(a.body);
    announce("Setup cancelled.");
    return done;
  };
  const repairRun: ActionRun = async (tr) => {
    const a = await send(tr, "/api/voice/repair", { method: "POST", headers: JSON_HEADERS });
    if (!a.ok) return { status: a.outcome, message: a.message, partial: false };
    if (isStatus(a.body)) adopt(a.body);
    announce("Repairing voice.");
    return done;
  };
  const uninstallRun: ActionRun = async (tr) => {
    const a = await send(tr, "/api/voice", { method: "DELETE" });
    if (!a.ok) return { status: a.outcome, message: a.message, partial: false };
    await refresh();
    announce("Voice uninstalled.");
    return done;
  };
  const testMicRun: ActionRun = async (tr) => {
    const wav = pendingClip();
    if (!wav) return { status: "refused", message: "There's no recording to transcribe.", partial: false };
    const a = await send(tr, `/api/voice/transcribe?${deviceQuery(device())}`, { method: "POST", headers: { "Content-Type": "audio/wav" }, body: wav as unknown as BodyInit });
    if (!a.ok) return { status: a.outcome, message: a.message, partial: false };
    const t2 = a.body as { text?: string; ms?: number } | null;
    setLastTranscript({ text: typeof t2?.text === "string" ? t2.text : "", ms: typeof t2?.ms === "number" ? t2.ms : 0 });
    return done;
  };
  const downloadRun: ActionRun = async (tr) => {
    const op = modelOp();
    if (op === "cancel") {
      const out = await postCancelDownload(tr);
      if (out.status === "saved") announce("Download cancelled.");
      return out;
    }
    const id = targetModel();
    if (!id) return { status: "refused", message: "No model was chosen.", partial: false };
    const out = await postDownload(tr, id);
    if (out.status === "saved" && op !== "check") announce(`Downloading ${nameOf(status(), id)}.`);
    return out;
  };
  const deleteModelRun: ActionRun = async (tr) => {
    const id = targetModel();
    if (!id) return { status: "refused", message: "No model was chosen.", partial: false };
    const name = status() ? nameOf(status(), id) : id;
    const out = await deleteModelDo(tr, id);
    if (out.status === "saved") announce(`Deleted ${name}.`);
    return out;
  };
  const calibrateRun: ActionRun = async (tr) => {
    const c = clipUpload();
    if (!c) return { status: "refused", message: "There's no recording to keep.", partial: false };
    const a = await send(tr, `/api/voice/calibration/clips/${c.n}?${deviceQuery(device())}`, { method: "PUT", headers: { "Content-Type": "audio/wav" }, body: c.wav as unknown as BodyInit });
    if (!a.ok) return { status: a.outcome, message: a.message, partial: false };
    if (isStatus(a.body)) adopt(a.body);
    return done;
  };
  const findBestRun: ActionRun = async (tr) => {
    if (findOp() === "stop") {
      const out = await findBestDo(tr, "stop");
      if (out.status === "saved") announce("Calibration stopped.");
      return out;
    }
    setCalOpen(null);
    setCalHidden(null);
    const out = await findBestDo(tr, "run");
    if (out.status === "saved") announce("Finding the best settings.");
    return out;
  };
  const deleteClipsRun: ActionRun = async (tr) => {
    const a = await send(tr, `/api/voice/calibration/clips?device=${encodeURIComponent(device().id)}`, { method: "DELETE" });
    if (!a.ok) return { status: a.outcome, message: a.message, partial: false };
    if (isStatus(a.body)) adopt(a.body);
    announce("Clips deleted.");
    return done;
  };
  const forgetRun: ActionRun = async (tr) => {
    const id = targetModel();
    if (!id) return { status: "refused", message: "No device was chosen.", partial: false };
    const label = targetLabel() || id;
    const out = await forgetDo(tr, id);
    if (out.status === "saved") announce(`Forgot ${label}.`);
    return out;
  };

  // ---- Kit 121: voice.device-settings' declared parts (Use These Settings, Revert to Previous), through createActionPart ----
  const DEFAULT_DECODE = { beamSize: 1, temperatureInc: 0.2, prompt: "list" as const, vad: false, vadThreshold: 0.5, vadSpeechPadMs: 30 };
  const applyDo = async (tr: Transport, key: string): Promise<SaveOutcome> => {
    const info = device();
    const s = status();
    const row = s?.calibration?.run?.rows.find((r) => r.key === key);
    const a = await send(tr, `/api/voice/calibration/apply?device=${encodeURIComponent(info.id)}`, { method: "POST", headers: JSON_HEADERS, body: JSON.stringify({ device: info, key }) });
    if (!a.ok) return { status: a.outcome, message: a.message, partial: false };
    if (isStatus(a.body)) adopt(a.body);
    setReverted(false);
    announce(`Using ${settingsWords(row?.settings ?? DEFAULT_DECODE)}.`);
    return done;
  };
  const revertDo = async (tr: Transport): Promise<SaveOutcome> => {
    const info = device();
    const a = await send(tr, `/api/voice/calibration/revert?device=${encodeURIComponent(info.id)}`, { method: "POST", headers: JSON_HEADERS, body: JSON.stringify({ device: info }) });
    if (!a.ok) return { status: a.outcome, message: a.message, partial: false };
    if (isStatus(a.body)) adopt(a.body);
    setReverted(true);
    announce("Back to the previous settings.");
    return done;
  };
  const [applyTarget, setApplyTarget] = createSignal<string | null>(null);
  const applyPart = (key: () => string | null): ActionPartBinding =>
    selfOff((disabled) =>
      createActionPart(
        VOICE["voice.device-settings"],
        "entry",
        wrapRun(async (tr) => {
          const k = key();
          if (!k) return { status: "refused", message: "No setting was chosen.", partial: false };
          return applyDo(tr, k);
        }),
        transport,
        cells,
        { disabled },
      ),
    );
  const applyBindings = new Map<string, ActionPartBinding>();
  const applyAction = (key: string): ActionPartBinding => {
    let b = applyBindings.get(key);
    if (!b) {
      b = register(`voice.device-settings#entry:${key}`, applyPart(() => key));
      applyBindings.set(key, b);
    }
    return b;
  };
  const entryPart = register("voice.device-settings#entry", applyPart(() => applyTarget()));
  const revertPart = register(
    "voice.device-settings#revert",
    selfOff((disabled) => createActionPart(VOICE["voice.device-settings"], "revert", wrapRun((tr) => revertDo(tr)), transport, cells, { disabled })),
  );

  const actions: Record<string, ButtonBinding> = {
    "voice.setup": mk("voice.setup", setupRun),
    "voice.cancel-setup": mk("voice.cancel-setup", cancelSetupRun),
    "voice.repair": mk("voice.repair", repairRun),
    "voice.uninstall": mkConfirm("voice.uninstall", "voice.uninstall", () => ({ kind: "voice.uninstall" }), uninstallRun),
    "voice.test-mic": mk("voice.test-mic", testMicRun),
    "voice.download-model": mk("voice.download-model", downloadRun),
    "voice.delete-model": mkConfirm("voice.delete-model", "voice.delete-model", () => ({ kind: "voice.delete-model", id: targetModel() ?? "" }), deleteModelRun),
    "voice.calibrate": mk("voice.calibrate", calibrateRun),
    "voice.find-best": mk("voice.find-best", findBestRun),
    "voice.delete-clips": mkConfirm("voice.delete-clips", "voice.delete-clips", () => ({ kind: "voice.delete-clips" }), deleteClipsRun),
    "voice.forget-device": mkConfirm("voice.forget-device", "voice.forget-device", () => ({ kind: "voice.forget-device", id: targetModel() ?? "", label: targetLabel() }), forgetRun),
    "voice.device-settings#entry": entryPart,
    "voice.device-settings#revert": revertPart,
  };

  // Placements and row bindings the views draw (their own runs, no shared target signal).
  const setupBindings = new Map<string, ActionBinding>();
  const setupBinding = (kind: "gpu" | "resume" | "cpu"): ActionBinding => {
    let b = setupBindings.get(kind);
    if (!b) {
      b = mkPlacement(`voice.setup:${kind}`, "voice.setup", async (tr) => {
        const mode = kind === "cpu" ? "cpu" : kind === "resume" ? (liveStatus()?.install?.mode === "cpu" ? "cpu" : "gpu") : "gpu";
        const out = await postSetup(tr, mode);
        if (out.status === "saved") announce("Setting up voice.");
        return out;
      });
      setupBindings.set(kind, b);
    }
    return b;
  };
  const downloadBindings = new Map<string, ActionBinding>();
  const downloadBindingFor = (id: string): ActionBinding => {
    let b = downloadBindings.get(id);
    if (!b) {
      b = mkPlacement(`voice.download-model:${id}:download`, "voice.download-model", async (tr) => {
        const out = await postDownload(tr, id);
        if (out.status === "saved") announce(`Downloading ${nameOf(status(), id)}.`);
        return out;
      }, () => downloadBlocking(id));
      downloadBindings.set(id, b);
    }
    return b;
  };
  const checkAgainBindings = new Map<string, ActionBinding>();
  const checkAgainBindingFor = (id: string): ActionBinding => {
    let b = checkAgainBindings.get(id);
    if (!b) {
      b = mkPlacement(`voice.download-model:${id}:check-again`, "voice.download-model", (tr) => postDownload(tr, id));
      checkAgainBindings.set(id, b);
    }
    return b;
  };
  const cancelDownloadBinding = cachedOnce(() =>
    mkPlacement("voice.download-model:cancel", "voice.download-model", async (tr) => {
      const out = await postCancelDownload(tr);
      if (out.status === "saved") announce("Download cancelled.");
      return out;
    }),
  );
  const deleteModelBindings = new Map<string, ActionBinding>();
  const deleteModelAction = (id: string): ActionBinding => {
    let b = deleteModelBindings.get(id);
    if (!b) {
      b = mkConfirm(`voice.delete-model:${id}`, "voice.delete-model", () => ({ kind: "voice.delete-model", id }), async (tr) => {
        const name = status() ? nameOf(status(), id) : id;
        const out = await deleteModelDo(tr, id);
        if (out.status === "saved") announce(`Deleted ${name}.`);
        return out;
      }, () => (jobRunningNow() !== undefined ? "Another download is running." : null));
      deleteModelBindings.set(id, b);
    }
    return b;
  };
  const forgetBindings = new Map<string, ActionBinding>();
  const forgetAction = (id: string, label: string): ActionBinding => {
    const key = `${id}|${label}`;
    let b = forgetBindings.get(key);
    if (!b) {
      b = mkConfirm(`voice.forget-device:${key}`, "voice.forget-device", () => ({ kind: "voice.forget-device", id, label }), async (tr) => {
        const out = await forgetDo(tr, id);
        if (out.status === "saved") announce(`Forgot ${label}.`);
        return out;
      });
      forgetBindings.set(key, b);
    }
    return b;
  };
  const visibleTestMicBinding = cachedOnce(() =>
    mkPlacement("voice.test-mic:control", "voice.test-mic", async () => {
      if (micPhase() === "idle") {
        micPressStart();
        return done;
      }
      if (micPhase() === "recording") {
        await finishMic();
        return done;
      }
      return { status: "skipped", why: "busy" };
    }, () => (micPhase() === "working" ? "Transcribing…" : null)),
  );
  const recordBinding = cachedOnce(() =>
    mkPlacement("voice.calibrate:record", "voice.calibrate", async () => {
      if (calPhase() === "idle") {
        calPressStart();
        return done;
      }
      if (calPhase() === "recording") {
        await finishCal();
        return done;
      }
      return { status: "skipped", why: "busy" };
    }, () => (calPhase() === "uploading" ? "Saving the clip…" : null)),
  );
  const findBestStopBinding = cachedOnce(() =>
    mkPlacement("voice.find-best:stop", "voice.find-best", async (tr) => {
      const out = await findBestDo(tr, "stop");
      if (out.status === "saved") announce("Calibration stopped.");
      return out;
    }),
  );
  /** The Find Best Settings / Score This Model control: the run binding, off while busy or without enough clips. */
  const findBestRunBinding = cachedOnce(() =>
    mkPlacement("voice.find-best:run", "voice.find-best", async (tr) => {
      setCalOpen(null);
      setCalHidden(null);
      const out = await findBestDo(tr, "run");
      if (out.status === "saved") announce("Finding the best settings.");
      return out;
    }, () => findBestBlocked()),
  );
  const jobRunningNow = (): VoiceStatus["modelJob"] | undefined => {
    const j = liveStatus()?.modelJob;
    return j && !j.outcome ? j : undefined;
  };
  const downloadBlocking = (id: string): string | null => {
    const s = liveStatus();
    const m = s?.models?.find((x) => x.id === id);
    return m ? downloadBlockedNow(s, m) : null;
  };
  const findBestBlocked = (): string | null => {
    const s = liveStatus();
    const myId = s?.device?.id ?? device().id;
    if (s?.sweep && s.sweep.device !== myId) return `Calibration is running for ${s.sweep.deviceLabel}.`;
    if (jobRunningNow()) return "Another download is running.";
    const clips = s?.calibration?.clips.length ?? 0;
    if (clips < (s?.calibration?.minClips ?? 4)) return "At least 4 clips are needed.";
    return null;
  };
  const formFailure = () => {
    const at = form.field("voice.model").atOnce();
    return at?.state === "failed" ? at.failure : null;
  };
  const statusSwitchFailed = (): boolean => {
    const j = liveStatus()?.modelJob;
    return !!j && j.kind === "switch" && j.outcome === "failed";
  };
  /** Use This Model's refused press (not the self-test failure its row already draws): today's action-error banner. */
  const modelRefusal = (): string | null => {
    const f = formFailure();
    if (!f || f.setting !== "voice.model" || statusSwitchFailed()) return null;
    return f.message;
  };
  const actionError = (): { message: string; inline: boolean } | null => {
    bindingsTick();
    for (const a of allBindings) {
      const e = a.error();
      if (e) return { message: e.message, inline: drawnBindings.has(a) };
    }
    const m = modelRefusal();
    return m === null ? null : { message: m, inline: false };
  };
  const described = (...more: (string | false | null | undefined)[]): string | undefined => {
    const line = !form.loaded() && form.loadError() === null ? readLineId("voice") : undefined;
    return [line, ...more].filter(Boolean).join(" ") || undefined;
  };

  // ---- handlers ----
  const setup = async (kind: "gpu" | "resume" | "cpu"): Promise<SaveOutcome> => {
    setSetupMode(kind);
    return actions["voice.setup"]!.press(askAlready);
  };
  const cancelSetup = (): Promise<SaveOutcome> => actions["voice.cancel-setup"]!.press(askAlready);
  const repair = (): Promise<SaveOutcome> => actions["voice.repair"]!.press(askAlready);
  const uninstall = (): Promise<SaveOutcome> => actions["voice.uninstall"]!.press(askAlready);
  const copyText = async (text: string, key: string, onFail: "setup" | null): Promise<void> => {
    try {
      await clipCopy(text);
      setCopied(key);
      setCopyFailed(null);
      announce("Copied.");
      setTimeout(() => setCopied((c) => (c === key ? null : c)), 1500);
    } catch {
      if (onFail === "setup") setCopyFailed("setup");
    }
  };
  const copySetupCommand = (cmd: string) => copyText(cmd, "setup", "setup");
  const copyModelCommand = (id: string, cmd: string) => copyText(cmd, `model:${id}`, null);
  const copyPath = (id: string, path: string) => copyText(path, `path:${id}`, null);

  // ---- test microphone ----
  const micSay = (kind: MicKind, text: string | null): void => {
    setMicResult(text === null ? null : { kind, text });
  };
  const finishMic = async (): Promise<void> => {
    clearInterval(micTimer);
    micTimer = undefined;
    const r = micRec;
    micRec = null;
    if (!r) {
      setMicPhase("idle");
      return;
    }
    setMicPhase("working");
    const clip = await r.stop();
    if (clip.peakRms < SPEECH_RMS) {
      setMicResult({ kind: "nothing", text: "Heard nothing." });
      announce("Heard nothing.");
      setMicPhase("idle");
      return;
    }
    try {
      const out = await transcribe(clip.wav);
      if (out.status === "saved") {
        const tr = lastTranscript();
        if (tr && tr.text) {
          const text = `Heard: “${tr.text}” (${(tr.ms / 1000).toFixed(1)} s)`;
          setMicResult({ kind: "heard", text });
          announce(text);
        } else {
          setMicResult({ kind: "nothing", text: "Heard nothing." });
          announce("Heard nothing.");
        }
      } else if (out.status === "refused" || out.status === "failed") {
        setMicResult({ kind: "other", text: `Couldn't transcribe the clip. ${out.message}` });
      }
    } finally {
      setMicPhase("idle");
    }
  };
  /** Starts capture for Test Microphone (the idle half of a press; the visible binding runs it). */
  const micPressStart = (): void => {
    const why = captureWhy();
    if (why) return micSay("no-recording", why);
    setMicResult(null);
    setMicLeft(3);
    setMicPhase("recording");
    startCapture({ onLevel: () => {}, onInterrupt: () => void finishMic() }).then(
      (r) => {
        if (micPhase() !== "recording") return r.cancel();
        micRec = r;
        micTimer = setInterval(() => {
          const sec = r.seconds();
          setMicLeft(Math.max(0, Math.ceil(3 - sec)));
          if (sec >= 3) void finishMic();
        }, 200);
      },
      (err) => {
        const name = (err as { name?: string } | null)?.name ?? "";
        const kind: MicKind = name === "MicStartTimeout" ? "timeout" : ["NotAllowedError", "SecurityError", "NotFoundError", "OverconstrainedError", "NotReadableError"].includes(name) ? "blocked" : "other";
        setMicResult({ kind, text: micErrorSentence(err) });
        setMicPhase("idle");
      },
    );
  };
  /** The Test Microphone control's press (the visible ButtonRow binding runs it). */
  const micPress = (): void => {
    void visibleTestMicBinding().press(askAlready);
  };

  // ---- models ----
  /** Whether the host listed a declared catalog model id (the part-pick button's typed value). */
  const isVoiceModelId = (id: string): id is (typeof VOICE_MODEL_IDS)[number] => (VOICE_MODEL_IDS as readonly string[]).includes(id);
  const setOpModel = (op: "download" | "check" | "cancel", id: string | null): void => {
    setModelOp(op);
    setTargetModel(id);
  };
  const downloadModel = (id: string): Promise<SaveOutcome> => {
    setOpModel("download", id);
    return actions["voice.download-model"]!.press(askAlready);
  };
  const checkModelPackages = (id: string): Promise<SaveOutcome> => {
    setOpModel("check", id);
    return actions["voice.download-model"]!.press(askAlready);
  };
  const cancelDownload = (): Promise<SaveOutcome> => {
    setOpModel("cancel", null);
    return actions["voice.download-model"]!.press(askAlready);
  };
  const deleteModel = (id: string): Promise<SaveOutcome> => {
    setTargetModel(id);
    return actions["voice.delete-model"]!.press(askAlready);
  };

  const transcribe = async (wav: Uint8Array): Promise<SaveOutcome> => {
    setPendingClip(wav);
    try {
      return await actions["voice.test-mic"]!.press(askAlready);
    } finally {
      setPendingClip(null);
    }
  };

  // ---- calibration ----
  const uploadClip = async (n: number, wav: Uint8Array): Promise<SaveOutcome> => {
    setClipUpload({ n, wav });
    try {
      return await actions["voice.calibrate"]!.press(askAlready);
    } finally {
      setClipUpload(null);
    }
  };
  const openCalibration = (): void => {
    const s = status();
    const c = s?.calibration;
    if (!c) return;
    const first = c.sentences.findIndex((x) => !c.clips.some((k) => k.n === x.n));
    setCalLine(null);
    setCalPhase("idle");
    setCalIndex(first < 0 ? 0 : first);
    setCalOpen(first < 0 ? 0 : first);
  };
  const closeCalibration = (): void => {
    dropCal();
    setCalPhase("idle");
    setCalLine(null);
    setCalOpen(null);
  };
  const calGo = (to: number): void => {
    dropCal();
    setCalPhase("idle");
    setCalLine(null);
    setCalIndex(to);
  };
  const finishCal = async (): Promise<void> => {
    clearInterval(calTimer);
    calTimer = undefined;
    const r = calRec;
    calRec = null;
    const s = status();
    const sentence = s?.calibration?.sentences[calIndex()];
    if (!r || !sentence) {
      setCalPhase("idle");
      return;
    }
    setCalPhase("uploading");
    const clip = await r.stop();
    if (clip.peakRms < SPEECH_RMS) {
      setCalLine("Didn't catch any speech. Record it again.");
      announce("Didn't catch any speech. Record it again.");
    } else {
      const out = await uploadClip(sentence.n, clip.wav);
      if (out.status === "saved") {
        const line = `Got ${clip.sec.toFixed(1)} s.`;
        setCalLine(line);
        announce(line);
      } else if (out.status === "refused" || out.status === "failed") {
        setCalLine(out.message);
        announce(out.message);
      }
    }
    setCalPhase("idle");
  };
  /** Starts capture for a sentence (the idle half of a press; the visible record binding runs it). */
  const calPressStart = (): void => {
    const sentence = status()?.calibration?.sentences[calIndex()];
    const why = captureWhy();
    if (why) {
      setCalLine(why);
      return;
    }
    const cap = capSec(sentence?.long);
    setCalLine(null);
    setCalSec(0);
    setCalLevel(0);
    setCalPhase("recording");
    startCapture({
      onLevel: setCalLevel,
      onInterrupt: () => {
        if (calPhase() !== "recording") return;
        dropCal();
        setCalPhase("idle");
        setCalLine("Recording stopped when the app went to the background. Record this sentence again.");
      },
    }).then(
      (r) => {
        if (calPhase() !== "recording") return r.cancel();
        calRec = r;
        calTimer = setInterval(() => {
          const sec = r.seconds();
          setCalSec(sec);
          if (sec >= cap) void finishCal();
        }, 200);
      },
      (err) => {
        setCalLine(micErrorSentence(err));
        setCalPhase("idle");
      },
    );
  };
  /** The Record Sentence / Record Again control's press (the visible ButtonRow binding runs it). */
  const calPress = (): void => {
    void recordBinding().press(askAlready);
  };
  const calKeyDown = (e: { key: string; stopPropagation?(): void; preventDefault?(): void }): void => {
    if (e.key === "Escape" && calPhase() === "recording") {
      e.stopPropagation?.();
      e.preventDefault?.();
      calGo(calIndex());
    }
  };
  const calSet = (phase: "idle" | "recording" | "uploading", line: string | null = null, sec = 0): void => {
    setCalPhase(phase);
    setCalLine(line);
    setCalSec(sec);
  };
  const startFindBest = (): Promise<SaveOutcome> => {
    setFindOp("run");
    return actions["voice.find-best"]!.press(askAlready);
  };
  const stopFindBest = (): Promise<SaveOutcome> => {
    setFindOp("stop");
    return actions["voice.find-best"]!.press(askAlready);
  };
  const applyRow = async (key: string): Promise<void> => {
    setApplyTarget(key);
    await actions["voice.device-settings#entry"]!.press(askAlready);
  };
  const revert = async (): Promise<void> => {
    await actions["voice.device-settings#revert"]!.press(askAlready);
  };
  const deleteClips = (): Promise<SaveOutcome> => actions["voice.delete-clips"]!.press(askAlready);
  const forgetDevice = (id: string, label: string): Promise<SaveOutcome> => {
    setTargetModel(id);
    setTargetLabel(label);
    return actions["voice.forget-device"]!.press(askAlready);
  };

  // ---- views ----
  const StepList = (props: { steps: VoiceStep[] }): JSX.Element => (
    <ol class="voice-steps" aria-label="Setup steps" data-item="voice.setup#steps">
      <For each={props.steps}>
        {(step) => (
          <li class="voice-step" data-state={step.state}>
            <span class="voice-step-mark" aria-hidden="true">
              <Icon name={step.state === "done" || step.state === "skipped" ? "check" : step.state === "failed" ? "alert-circle" : "clock"} small />
            </span>
            <span class="voice-step-label">{STEP_LABEL[step.id]}</span>
            <span class="voice-step-state">{STEP_STATE_WORD[step.state]}</span>
            <Show when={(step.state === "running" && stepFigure(step)) || step.note}>
              {(detail) => <span class="voice-step-detail text-mono">{detail()}</span>}
            </Show>
          </li>
        )}
      </For>
    </ol>
  );

  const LogBlock = (): JSX.Element => (
    <div class="voice-log">
      <button type="button" class="button button-sm button-ghost" data-local="Show Log" data-item="voice.setup#log" aria-expanded={logOpen() ? "true" : "false"} aria-describedby={described()} disabled={!form.loaded()} onClick={() => setLogOpen(!logOpen())}>
        <Icon name={logOpen() ? "chevron-down" : "chevron-right"} small />
        {logOpen() ? "Hide Log" : "Show Log"}
      </button>
      <Show when={logOpen()}>
        <LogLines />
      </Show>
    </div>
  );
  // The log lines are provided by the component through `o.log` (the status module's log); the named states pass theirs.
  const log = () => o.log?.() ?? [];
  const LogLines = (): JSX.Element => (
    <pre class="voice-log-lines text-mono" tabindex="0" aria-label="Setup log">
      <Show when={log().length > 0} fallback={<span data-item="voice.setup#no-log">No log lines yet.</span>}>
        <For each={log()}>{(l) => `${new Date(l.at).toLocaleTimeString("en-GB", { hour12: false })} ${l.text}\n`}</For>
      </Show>
    </pre>
  );

  const ActionError = (): JSX.Element => (
    <Show when={actionError()}>
      {(e) => (
        <div data-item="voice.status#action-error">
          <Banner tone="error" title="That didn't work." body={e().inline ? undefined : e().message} />
        </div>
      )}
    </Show>
  );

  const renderSetup = (): JSX.Element => {
    const s = status();
    const failedStep = () => s.install?.steps.find((x) => x.state === "failed");
    const stepIndex = () => {
      const steps = s.install?.steps ?? [];
      const i = steps.findIndex((x) => x.state === "running");
      return i < 0 ? steps.filter((x) => x.state !== "pending").length : i + 1;
    };
    const offerCpu = () => !!s.cpuPrebuilt && s.gpu.backend !== "cpu" && s.install?.mode !== "cpu";
    const intro = (): string => {
      const model = Math.round(s.model.bytes / 1e6).toLocaleString("en-US");
      if (s.gpu.backend === "cpu") {
        const how = s.cpuPrebuilt ? "uses a prebuilt whisper.cpp for the CPU" : "builds whisper.cpp for the CPU (a few minutes)";
        return `Dictation runs on this Sova host, not in the browser. Setup ${how}, downloads the ${model} MB speech model, and tests it. No GPU backend was found, so each clip takes longer; the self-test shows how long. Audio never leaves this host.`;
      }
      const gpu = `${BACKEND_LABEL[s.gpu.backend]}${s.gpu.device ? ` · ${s.gpu.device}` : ""}`;
      return `Dictation runs on this Sova host, not in the browser. Setup builds whisper.cpp for ${gpu} (a few minutes), downloads the ${model} MB speech model, and tests it. Audio never leaves this host.`;
    };
    return (
      <>
        <Show when={s.state === "unsupported"}>
          <p class="settings-intro" data-item="voice.status#unsupported">
            {s.reason}
          </p>
        </Show>
        <Show when={s.state === "not-installed"}>
          <div data-item="voice.status#not-installed">
            <p class="settings-intro">{intro()}</p>
            <Show when={s.install?.outcome === "cancelled"}>
              <p class="settings-intro" data-item="voice.cancel-setup#cancelled">
                Setup cancelled. Everything done so far is kept; Set Up Voice picks up where it stopped.
              </p>
            </Show>
            <div class="voice-actions">
              <ButtonRow action={drawn(setupBinding("gpu"))} />
            </div>
          </div>
        </Show>
        <Show when={s.state === "installing"}>
          <div data-item="voice.setup#progress">
          <p class="voice-progress-line" aria-live="off">
            Setting up voice · step {stepIndex()} of {s.install?.steps.length ?? 7}
          </p>
          <StepList steps={s.install?.steps ?? []} />
          <div class="voice-actions">
            <ButtonRow action={drawn(actions["voice.cancel-setup"]!)} look="quiet" />
          </div>
          <LogBlock />
          </div>
        </Show>
        <Show when={s.state === "needs-packages" && s.missing}>
          {(m) => (
            <div data-item="voice.setup#needs-packages">
              <p class="voice-needs-title">
                This host needs {m().packages.length} {m().packages.length === 1 ? "package" : "packages"} to build whisper.cpp.
              </p>
              <Show when={m().command} fallback={<p class="settings-intro">Install these, then check again: {m().packages.join(", ")}.</p>}>
                {(cmd) => (
                  <>
                    <p class="settings-intro">Run this on the Sova host, then check again. Sova never runs sudo.</p>
                    <pre class="voice-command text-mono">{cmd()}</pre>
                  </>
                )}
              </Show>
              <div class="voice-actions">
                <div data-item="voice.setup#check-again">
                  <ButtonRow action={drawn(setupBinding("resume"))} label="Check Again" />
                </div>
                <Show when={m().command}>
                  {(cmd) => (
                    <button type="button" class="button" data-local="Copy Command" data-item="voice.setup#copy-command" aria-describedby={described()} disabled={!form.loaded()} onClick={() => void copySetupCommand(cmd())}>
                      <Icon name={copied() === "setup" ? "check" : "copy"} small />
                      {copied() === "setup" ? "Copied." : "Copy Command"}
                    </button>
                  )}
                </Show>
                <Show when={offerCpu()}>
                  <div data-item="voice.setup#cpu">
                    <ButtonRow action={drawn(setupBinding("cpu"))} label="Use CPU Instead" look="quiet" />
                  </div>
                </Show>
              </div>
              <Show when={copyFailed() === "setup"}>
                <div data-item="voice.setup#copy-failed">
                  <Banner tone="error" title="That didn't work." body="Couldn't copy. Select the command and copy it by hand." />
                </div>
              </Show>
            </div>
          )}
        </Show>
        <Show when={s.state === "failed"}>
          <div data-item="voice.setup#stopped">
            <Banner
              tone="error"
              title={`Setup stopped at ${failedStep() ? STEP_LABEL[failedStep()!.id].toLowerCase() : "a step"}.`}
              body={`${failedStep()?.error ?? "Unknown error"}. Everything before it is kept.`}
            />
          </div>
          <div class="voice-actions">
            <div data-item="voice.setup#retry">
              <ButtonRow action={drawn(setupBinding("resume"))} label="Retry" />
            </div>
            <Show when={offerCpu()}>
              <div data-item="voice.setup#cpu">
                <ButtonRow action={drawn(setupBinding("cpu"))} label="Use CPU Instead" look="quiet" />
              </div>
            </Show>
          </div>
          <Show when={(s.install?.steps ?? []).length > 0}>
            <StepList steps={s.install?.steps ?? []} />
          </Show>
          <LogBlock />
        </Show>
        <ActionError />
      </>
    );
  };

  const renderEngine = (): JSX.Element => {
    const s = status();
    const micTag = () => (micResult() ? `voice.test-mic#${micResult()!.kind === "heard" || micResult()!.kind === "nothing" ? "heard" : micResult()!.kind === "no-recording" ? "no-recording" : micResult()!.kind === "blocked" ? "blocked" : "timed-out"}` : "voice.test-mic#heard");
    return (
      <Show when={s.state === "ready"}>
        <div data-item="voice.status#ready">
          <span class="visually-hidden" data-item="voice.status" />
          <p class="voice-ready-line">
            <span class="chip chip-success">
              <span class="chip-dot" />
              Ready
            </span>{" "}
            <span>{readyLine(s).replace(/^Ready · /, "")}</span>
          </p>
          <Show when={s.runtime.crashedOut}>
            <div data-item="voice.status#stopped-server">
              <Banner tone="error" title="whisper-server stopped 3 times in a minute." body="Repair to try again." />
            </div>
          </Show>
          <div class="voice-test">
            <ButtonRow
              action={drawn(visibleTestMicBinding())}
              label={micPhase() === "recording" ? `Stop (${micLeft()} s)` : micPhase() === "working" ? "Transcribing…" : "Test Microphone"}
            />
            <Show when={micResult()}>
              {(r) => (
                <p class="voice-test-result" data-item={micTag()}>
                  {r().text}
                </p>
              )}
            </Show>
          </div>
        </div>
        <ActionError />
      </Show>
    );
  };

  const renderModels = (field: EditorProps<"voice.model">["fields"]["voice.model"]): JSX.Element => {
    const s = status();
    const fid = "setting-voice.model";
    const failure = (): string | null => {
      const f = formFailure();
      if (!f) return null;
      // Use This Model's failures show once: the self-test failure on its model row, the refused press in the
      // action-error banner. Every other immediate-form failure stays on the editor row under voice.model#failed.
      if (f.setting === "voice.model") return null;
      return f.message;
    };
    const job = () => (s?.modelJob && !s.modelJob.outcome ? s.modelJob : undefined);
    const models = () => [...(s?.models ?? [])].sort((a, b) => a.bytes - b.bytes);
    const activeModel = () => s?.models.find((m) => m.active);
    const downloadBlocked = (m: VoiceModelState): string | null => {
      if (job()) return "Another download is running.";
      const free = s.diskFree;
      if (free !== undefined && free < needBytes(m)) return `Needs ${diskSize(needBytes(m))}; this disk has ${diskSize(free)} free.`;
      return null;
    };
    const switchBlocked = (): string | null => {
      if (job()) return "Another download is running.";
      if (s?.sweep) return "Stop Calibration first.";
      return null;
    };
    const meta = (m: VoiceModelState): string => {
      const parts = [diskSize(m.bytes), languagesWord(m.languages)];
      if (m.engine === "transcribe") parts.push(ENGINE_LABEL.transcribe);
      if (!m.tunable) parts.push("No prompt or voice detection");
      if (m.active && m.selftestMs) parts.push(`self-test ${(m.selftestMs / 1000).toFixed(1)} s`);
      else if (m.state === "absent") parts.push("Not downloaded");
      else if (m.state === "ready") parts.push(m.importedFrom ? `Copied from ${m.importedFrom}` : "Downloaded");
      return parts.join(" · ");
    };
    const failureOf = (m: VoiceModelState): string | null => {
      const j = s?.modelJob;
      if (j && j.model === m.id && j.outcome === "failed" && j.kind === "switch")
        return `${modelName(m)} didn't pass the self-test (heard “${m.selftestText ?? ""}”). Still using ${activeModel() ? modelName(activeModel()!) : s.activeModel ?? ""}.`;
      if (m.state !== "failed" || !m.error) return null;
      return m.error === CHECKSUM ? CHECKSUM : `Couldn't download ${modelName(m)}. ${m.error.replace(/\.$/, "")}. Nothing else changed.`;
    };
    const testing = (m: VoiceModelState) => job()?.kind === "switch" && job()!.model === m.id;
    const showRow = () => s.state === "ready";
    return (
      <div class="voice-models-root" data-item="voice.model" aria-labelledby="voice-model-label" aria-busy={rowBusy(field)} aria-describedby={field.dirty() ? `${fid}-changed` : undefined}>
        <span class="field-label visually-hidden" id="voice-model-label">
          Model
        </span>
        <span class="visually-hidden" data-item="voice.models" />
        <Show when={field.dirty()}>
          <ChangedMark fid={fid} />
        </Show>
        <Show when={failure()}>
          {(m) => (
            <span class="field-error" role="alert" data-item="voice.model#failed">
              {/[.?!]$/.test(m()) ? m() : `${m()}.`}
            </span>
          )}
        </Show>
        <Show when={showRow()}>
          <p class="settings-intro" data-item="voice.model#one-per-host">
            One model runs for the whole host. Each device keeps its own settings for each model.
          </p>
          <ul class="list voice-models" aria-label="Models">
            <For each={models().map((m) => m.id)}>
              {(id) => {
                const m = () => models().find((x) => x.id === id)!;
                return (
                  <li class="list-row voice-model" data-item={`voice.model#${modelPart(id)}`} data-state={m().state}>
                    <div class="list-main">
                      <p class="voice-model-name">
                        <span>{modelName(m())}</span>
                        <span data-item="voice.model#in-use">
                          <Show when={m().active}>
                            <Chip tone="success" title="Switch to another model first.">
                              In Use
                            </Chip>
                          </Show>
                          <Show when={m().recommended && !m().active}>
                            <Chip tone="info">Recommended</Chip>
                          </Show>
                        </span>
                      </p>
                      <p class="voice-model-meta" data-item="voice.models#sizes">
                        {meta(m())}
                      </p>
                      <Show when={m().importedFrom}>
                        {(path) => (
                          <button type="button" class="button button-sm button-ghost" data-local="Copy Path" aria-describedby={described()} disabled={!form.loaded()} onClick={() => void copyPath(id, path())}>
                            <Icon name={copied() === `path:${id}` ? "check" : "copy"} small />
                            Copy Path
                          </button>
                        )}
                      </Show>
                      <Show when={m().state === "downloading" || m().state === "verifying"}>
                        <div class="meter voice-model-meter" data-item="voice.download-model#progress">
                          <p class="meter-head">
                            <span class="meter-label">{m().state === "verifying" ? `Checking the file… ${pct(m().progress)}%` : "Downloading"}</span>
                            <Show when={m().state === "downloading" && m().progress}>
                              {(pr) => (
                                <span class="meter-value">
                                  {Math.round(pr().done / 1e6).toLocaleString("en-US")} <span class="meter-of">of {diskSize(pr().total)}</span>
                                </span>
                              )}
                            </Show>
                          </p>
                          <div class="meter-track">
                            <span class="meter-fill" style={{ "--meter-pct": `${pct(m().progress)}%` }} />
                          </div>
                        </div>
                      </Show>
                      <Show when={testing(m())}>
                        <p class="voice-model-meta" data-item="voice.download-model#progress">
                          Testing…
                        </p>
                      </Show>
                      <Show when={failureOf(m())}>
                        {(e) => (
                          <p class="voice-model-error" data-item="voice.download-model#failed">
                            <Icon name="alert-circle" small />
                            <span>{e()}</span>
                          </p>
                        )}
                      </Show>
                      <Show when={m().state === "needs-packages" && m().missing}>
                        {(miss) => (
                          <div class="voice-needs" data-item="voice.download-model#needs-packages">
                            <p class="voice-needs-title">
                              Parakeet needs {miss().packages.length} {miss().packages.length === 1 ? "package" : "packages"} to build its engine.
                            </p>
                            <Show when={miss().command} fallback={<p class="settings-intro">Install these, then check again: {miss().packages.join(", ")}.</p>}>
                              {(cmd) => (
                                <>
                                  <p class="settings-intro">Run this on the Sova host, then check again.</p>
                                  <pre class="voice-command text-mono">{cmd()}</pre>
                                </>
                              )}
                            </Show>
                          </div>
                        )}
                      </Show>
                    </div>
                    <div class="voice-model-actions">
                      <Show when={m().state === "absent" || m().state === "failed"}>
                        <Show when={downloadBlocked(m())}>
                          {(why) => (
                            <span class="field-hint" data-item="voice.download-model#space">
                              {why()}
                            </span>
                          )}
                        </Show>
                        <ButtonRow
                          action={drawn(downloadBindingFor(m().id))}
                          label={m().state === "failed" ? "Retry" : "Download"}
                          name={`${m().state === "failed" ? "Retry" : "Download"} ${modelName(m())}`}
                          title={downloadBlocked(m()) ?? undefined}
                        />
                      </Show>
                      <Show when={m().state === "needs-packages"}>
                        <div class="cluster" data-item="voice.download-model#check-again">
                          <ButtonRow action={drawn(checkAgainBindingFor(m().id))} label="Check Again" name={`Check Again ${modelName(m())}`} />
                          <Show when={m().missing?.command}>
                            {(cmd) => (
                              <button type="button" class="button button-sm" data-local="Copy Command" aria-describedby={described()} disabled={!form.loaded()} onClick={() => void copyModelCommand(m().id, cmd())}>
                                <Icon name={copied() === `model:${m().id}` ? "check" : "copy"} small />
                                {copied() === `model:${m().id}` ? "Copied." : "Copy Command"}
                              </button>
                            )}
                          </Show>
                        </div>
                      </Show>
                      <Show when={m().state === "downloading" || m().state === "verifying"}>
                        <div data-item="voice.download-model#cancel">
                          <ButtonRow action={drawn(cancelDownloadBinding())} label="Cancel Download" name={`Cancel Download ${modelName(m())}`} look="quiet" />
                        </div>
                      </Show>
                      <Show when={m().state === "ready" && !m().active && !testing(m())}>
                        <Show when={isVoiceModelId(m().id) ? m().id : null}>
                          {(modelId) => (
                            <div onClick={() => clearActionErrors(allBindings.map(clearable))}>
                              <PartPickButton
                                field={field}
                                part="choose"
                                value={modelId()}
                                label={switchBlocked() ? `Use This Model · ${switchBlocked()}` : "Use This Model"}
                                name="Use This Model"
                                disabled={busyNow() ? "Another action is running." : switchBlocked()}
                              />
                            </div>
                          )}
                        </Show>
                        <ButtonRow
                          action={drawn(deleteModelAction(m().id))}
                          name={`Delete Model ${modelName(m())}`}
                          look="destructive"
                          confirmCopy={{ confirm: "Delete" }}
                        />
                      </Show>
                    </div>
                  </li>
                );
              }}
            </For>
          </ul>
          <p class="voice-caption" data-item="voice.models#sizes">
            {models().filter((m) => m.state === "ready").length === 1 ? "1 model" : `${models().filter((m) => m.state === "ready").length} models`} ·{" "}
            {diskSize(models().filter((m) => m.state === "ready").reduce((n, m) => n + m.bytes, 0))} on disk
            <Show when={s.diskFree !== undefined}> · {diskSize(s.diskFree!)} free on this disk</Show>
          </p>
        </Show>
      </div>
    );
  };

  const renderThisDevice = (field: EditorProps<"voice.device-settings">["fields"]["voice.device-settings"]): JSX.Element => {
    const s = status();
    const show = () => s.state === "ready";
    const cal = () => s.calibration;
    const run = () => cal()?.run;
    const active = () => s.models?.find((m) => m.id === s.activeModel);
    const clips = () => cal()?.clips.length ?? 0;
    const myId = () => s.device?.id ?? device().id;
    const label = () => {
      const d = s.device ?? device();
      return `${d.label}${d.app ? " (app)" : ""}`;
    };
    const others = () => (s?.devices ?? []).filter((d) => d.id !== myId() && d.calibrated.length > 0);
    const calibrated = () => (s?.device?.source !== "default" ? s?.device?.calibration : undefined);
    const job = () => (s.modelJob && !s.modelJob.outcome ? s.modelJob : undefined);
    const runBlocked = (): string | null => {
      if (s.sweep && s.sweep.device !== myId()) return `Calibration is running for ${s.sweep.deviceLabel}.`;
      if (job()) return "Another download is running.";
      return null;
    };
    const why = (): string | null => captureWhy();
    const parakeetScore = () => {
      const r = run();
      if (!r || r.engine !== "transcribe" || r.phase !== "done" || !r.rows[0]) return undefined;
      return { at: r.finishedAt ?? r.startedAt, clips: r.progress.clips, row: r.rows[0] };
    };
    const summary = (): string => {
      const c = calibrated();
      if (c) return `Calibrated ${shortDate(c.at)} on ${c.clips} clips · ${percentWer(c.wer)} word error · ${perClip(c.medianMs)} per clip.`;
      if (active() && !active()!.tunable) {
        const r = parakeetScore();
        return r ? `Scored ${shortDate(r.at)} on ${r.clips} clips · ${percentWer(r.row.wer)} word error · ${perClip(r.row.medianMs)} per clip.` : "Parakeet has no settings to tune. Calibrating scores it on your clips, to compare with the whisper models.";
      }
      const name = active() ? modelName(active()!) : s.activeModel ?? "";
      return `${name} uses the defaults on this device. Calibrating takes a few minutes: you read 6 sentences, then we try ${s.state === "ready" ? (estimate(s, 6).settings === 4 ? 4 : 12) : 12} settings on them.`;
    };
    const sentence = () => cal()?.sentences[calIndex()];
    const clipOf = (n: number) => cal()?.clips.find((c) => c.n === n);
    const enough = () => clips() >= (cal()?.minClips ?? 4);
    const est = () => (s.state === "ready" ? estimate(s, clips()) : { settings: 12, sec: 0 });
    const backend = () => BACKEND_LABEL[s.installed?.backend ?? s.gpu?.backend ?? "cpu"];
    const eyebrow = (): string => {
      const sn = sentence();
      if (!sn) return "";
      return sn.long ? "Passage" : `Sentence ${calIndex() + 1} of ${cal()!.sentences.filter((x) => !x.long).length}`;
    };
    const shown = () => {
      const r = run();
      if (!r) return [];
      const tunable = r.engine === "whisper" && r.grid !== "score";
      const top = r.rows.slice(0, 5);
      const cur = r.rows.find((x) => x.current);
      return tunable && cur && !top.includes(cur) ? [...top, cur] : top;
    };
    const tunableRun = () => {
      const r = run();
      return !!r && r.engine === "whisper" && r.grid !== "score";
    };
    const scores = () => (cal()?.scores ?? []).filter((x) => x.model !== run()?.model);
    const currentWon = () => {
      const r = run();
      return !!r && !!r.rows.find((x) => x.key === r.best)?.current;
    };
    const outcome = (): string | null => {
      const r = run();
      if (!r) return null;
      if (!tunableRun()) return "Parakeet has no settings, so nothing is saved.";
      if (r.phase === "stopped") return `Stopped after ${r.progress.setting} of ${r.progress.settings} settings. Nothing was saved; pick a row to use it.`;
      if (r.phase !== "done") return null;
      if (reverted()) return "Back to the previous settings.";
      if (currentWon()) return "No setting beat your current ones by 3 words or more. Nothing changed.";
      return r.applied === r.best ? `Saved the best settings for this device on ${nameOf(s, r.model)}.` : null;
    };
    const bestSoFar = (r: VoiceCalibrationRun) => {
      const most = Math.max(0, ...r.rows.map((x) => x.scored));
      return r.rows.filter((x) => x.scored === most && most > 0).sort((a, b) => a.errors - b.errors || a.medianMs - b.medianMs)[0];
    };
    return (
      <div class="voice-device-root" data-item="voice.device-settings" aria-labelledby="voice-device-settings-label" aria-busy={rowBusy(field)}>
        <span class="field-label visually-hidden" id="voice-device-settings-label">
          This device's settings
        </span>
        <Show when={show()}>
          <p class="settings-intro" data-item="voice.device-settings#this-device">
            This device: {label()}
          </p>
          <Show when={cal()} fallback={<p class="settings-intro">{summary()}</p>}>
            {(c) => (
              <>
                <Show when={calOpen() === null}>
                  <Show
                    when={run() && run()!.phase === "running" ? run() : undefined}
                    fallback={
                      <>
                        <p class="settings-intro" data-item={active() && !active()!.tunable ? "voice.device-settings#parakeet" : undefined}>
                          {summary()}
                        </p>
                        <Show when={runBlocked()}>
                          {(w) => (
                            <p class="field-hint" data-item="voice.calibrate#busy">
                              {w()}
                            </p>
                          )}
                        </Show>
                        <Show when={calibrated() || clips() > 0 || (active() && !active()!.tunable && parakeetScore())}>
                          <p class="voice-caption">
                            {calibrated()
                              ? `${calibrated()!.clips} clips · ${percentWer(calibrated()!.wer)} word error · ${perClip(calibrated()!.medianMs)} per clip`
                              : `${clips()} ${clips() === 1 ? "clip" : "clips"} recorded`}
                          </p>
                        </Show>
                        <div class="voice-actions">
                          <Show when={enough()}>
                            <ButtonRow action={drawn(findBestRunBinding())} label={s ? runLabelOf(s) : "Find Best Settings"} title={runBlocked() ?? undefined} />
                          </Show>
                          <button type="button" class="button" data-local="Calibrate" data-item="voice.calibrate" aria-describedby={described()} disabled={off(why())} title={why() ?? undefined} onClick={() => !why() && openCalibration()}>
                            <Icon name="mic" small />
                            {(active() && !active()!.tunable ? parakeetScore() : calibrated() || clips() > 0) ? "Calibrate Again" : "Calibrate This Device"}
                          </button>
                          <Show when={!enough()}>
                            <span class="field-hint" data-item="voice.find-best#needs-clips">
                              At least 4 clips are needed.
                            </span>
                          </Show>
                        </div>
                        <Show when={run() && run()!.id !== calHidden() && run()}>
                          {(r) => (
                            <>
                              <Show when={r().phase === "failed"}>
                                <div data-item="voice.find-best#stopped">
                                  <Banner
                                    tone="error"
                                    title={tunableRun() ? `Calibration stopped at setting ${r().progress.setting} of ${r().progress.settings}.` : `Scoring stopped at clip ${r().progress.clip} of ${r().progress.clips}.`}
                                    body={`${(r().error ?? "Unknown error").replace(/\.$/, "")}. Your clips are kept; ${tunableRun() ? "Find Best Settings" : "Score This Model"} tries again.`}
                                  />
                                </div>
                              </Show>
                              <Show when={r().hostBusy}>
                                <div data-item="voice.find-best#host-busy">
                                  <Banner tone="warn" title="The host was busy during calibration." body="Timings may be slower than usual; word error isn't affected. Run it again when the host is quiet for truer times." />
                                </div>
                              </Show>
                              <Show when={outcome()}>
                                {(o2) => (
                                  <p class="voice-cal-outcome" data-item="voice.device-settings#saved">
                                    {o2()}
                                  </p>
                                )}
                              </Show>
                              <Show when={tunableRun() && r().phase === "done" && !currentWon() && !reverted() && s?.device?.canRevert}>
                                <div class="voice-actions">
                                  <ButtonRow action={drawn(actions["voice.device-settings#revert"]!)} icon="undo" iconSmall />
                                </div>
                              </Show>
                              <Show when={tunableRun() && r().phase === "done" && currentWon()}>
                                <div class="voice-actions">
                                  <button type="button" class="button" data-local="Done" data-item="voice.device-settings#done" aria-describedby={described()} disabled={!form.loaded()} onClick={() => setCalHidden(r().id)}>
                                    Done
                                  </button>
                                </div>
                              </Show>
                              <Show when={r().vadSkipped}>
                                {(n) => (
                                  <p class="voice-caption" data-item="voice.find-best#no-vad">
                                    Couldn't get the voice-detection model, so the {n()} settings that use it were skipped.
                                  </p>
                                )}
                              </Show>
                              <Show when={shown().length > 0}>
                                <Show when={tunableRun()}>
                                  <p class="voice-caption">Sorted by word error, then jargon, then time.</p>
                                </Show>
                                <ul class="list voice-results" aria-label="Calibration results" data-item="voice.device-settings#results">
                                  <For each={shown().map((x) => x.key)}>
                                    {(key) => {
                                      const row = () => shown().find((x) => x.key === key)!;
                                      const textOf = (n: number) => c().sentences.find((x) => x.n === n)?.text ?? "";
                                      const tunable = () => tunableRun();
                                      return (
                                        <li class="list-row voice-result">
                                          <div class="list-main">
                                            <button type="button" class="voice-result-toggle" data-local="Compare Row" data-item="voice.device-settings#compare" aria-expanded={compareOpen() === key ? "true" : "false"} onClick={() => setCompareOpen(compareOpen() === key ? null : key)}>
                                              <Icon name={compareOpen() === key ? "chevron-down" : "chevron-right"} small />
                                              <span class="voice-result-name">{tunable() ? settingsWords(row().settings) : s ? nameOf(s, r().model) : r().model}</span>
                                            </button>
                                            <p class="voice-result-tags">
                                              <Show when={key === r().best && tunable()}>
                                                <Chip tone="success">Best</Chip>
                                              </Show>
                                              <Show when={row().current && tunable()}>
                                                <Chip>Current</Chip>
                                              </Show>
                                            </p>
                                            <p class="voice-model-meta">
                                              {percentWer(row().wer)} word error · {row().jargonHits} of {row().jargonTotal} jargon · {perClip(row().medianMs)} per clip
                                            </p>
                                            <Show when={compareOpen() === key}>
                                              <ol class="voice-result-clips">
                                                <For each={row().clips}>
                                                  {(cl) => (
                                                    <li class="voice-result-clip">
                                                      <p class="voice-result-ref">Read: {textOf(cl.n)}</p>
                                                      <p class="voice-diff">
                                                        {"Heard: "}
                                                        <For each={wordDiff(textOf(cl.n), cl.heard)}>
                                                          {(w) =>
                                                            w.op === "same" ? (
                                                              <span>{w.word} </span>
                                                            ) : w.op === "case" ? (
                                                              <span class="voice-diff-case" title="Heard in the wrong case">
                                                                ~{w.word}{" "}
                                                              </span>
                                                            ) : w.op === "missed" ? (
                                                              <del class="voice-diff-missed">−{w.word} </del>
                                                            ) : (
                                                              <ins class="voice-diff-extra">+{w.word} </ins>
                                                            )
                                                          }
                                                        </For>
                                                      </p>
                                                    </li>
                                                  )}
                                                </For>
                                              </ol>
                                            </Show>
                                          </div>
                                          <Show when={tunable() && !row().applied}>
                                            <div class="voice-model-actions">
                                              <ButtonRow action={drawn(applyAction(key))} size="sm" />
                                            </div>
                                          </Show>
                                        </li>
                                      );
                                    }}
                                  </For>
                                  <For each={scores()}>
                                    {(sc) => (
                                      <li class="list-row voice-result" data-item="voice.device-settings#other-models">
                                        <div class="list-main">
                                          <p class="voice-model-name">{s ? nameOf(s, sc.model) : sc.model}</p>
                                          <p class="voice-model-meta">
                                            {percentWer(sc.wer)} word error · {sc.jargonHits} of {sc.jargonTotal} jargon · {perClip(sc.medianMs)} per clip
                                          </p>
                                        </div>
                                      </li>
                                    )}
                                  </For>
                                </ul>
                              </Show>
                            </>
                          )}
                        </Show>
                        <Show when={clips() > 0}>
                          <div class="voice-actions">
                            <ButtonRow action={drawn(actions["voice.delete-clips"]!)} look="destructive" />
                          </div>
                        </Show>
                      </>
                    }
                  >
                    {(r) => (
                      <div class="voice-cal-flow" data-item={calPhase() === "recording" ? "voice.calibrate#escape" : undefined}>
                        <Show when={r().grid === "score"}>
                          <p class="settings-intro">Parakeet has no settings to try. Scoring it on your {r().progress.clips} clips.</p>
                        </Show>
                        <div class="meter" data-item="voice.find-best#progress">
                          <p class="meter-head">
                            <span class="meter-label">
                              {r().grid === "score" ? `Clip ${r().progress.clip} of ${r().progress.clips}` : `Trying setting ${r().progress.setting} of ${r().progress.settings} · clip ${r().progress.clip} of ${r().progress.clips}`}
                            </span>
                            <span class="meter-value">{pct({ done: r().progress.done, total: r().progress.total })}%</span>
                          </p>
                          <div class="meter-track">
                            <span class="meter-fill" style={{ "--meter-pct": `${pct({ done: r().progress.done, total: r().progress.total })}%` }} />
                          </div>
                          <Show when={r().progress.pausedForDictation || r().progress.etaSec !== undefined}>
                            <p class="meter-context">{r().progress.pausedForDictation ? "Paused for dictation." : etaSentence(r().progress.etaSec!)}</p>
                          </Show>
                        </div>
                        <Show when={r().grid !== "score" && bestSoFar(r())}>
                          {(b) => (
                            <p class="settings-intro" data-item="voice.find-best#best-so-far">
                              Best so far: {percentWer(b().wer)} word error · {perClip(b().medianMs)} per clip.
                            </p>
                          )}
                        </Show>
                        <p class="settings-intro">You can close Settings; the run keeps going on this host.</p>
                        <div class="voice-actions">
                          <div data-item="voice.find-best#stop">
                            <ButtonRow action={drawn(findBestStopBinding())} label="Stop Calibration" look="quiet" />
                          </div>
                        </div>
                      </div>
                    )}
                  </Show>
                </Show>
                <Show when={calOpen() !== null}>
                  <div class="voice-cal-flow" data-item={calPhase() === "recording" ? "voice.calibrate#escape" : undefined} onKeyDown={(e) => calKeyDown(e)}>
                    <div class="voice-cal-flow-head">
                      <span class="text-eyebrow" data-item="voice.calibrate#sentence">
                        {eyebrow()}
                      </span>
                      <button type="button" class="button button-sm button-ghost" data-local="Cancel Calibration" data-item="voice.calibrate#cancel" aria-describedby={described()} disabled={!form.loaded()} onClick={() => closeCalibration()}>
                        Cancel Calibration
                      </button>
                    </div>
                    <Show
                      when={sentence()}
                      fallback={
                        <>
                          <p class="settings-intro" data-item="voice.find-best#needs-clips">
                            {enough()
                              ? `${est().settings} ${est().settings === 1 ? "setting" : "settings"} × ${clips()} clips ≈ ${roughTime(est().sec)} on ${backend()}`
                              : "At least 4 clips are needed."}
                          </p>
                          <div class="voice-actions">
                            <ButtonRow action={drawn(findBestRunBinding())} label={s ? runLabelOf(s) : "Find Best Settings"} title={runBlocked() ?? (enough() ? undefined : "At least 4 clips are needed.")} />
                          </div>
                        </>
                      }
                    >
                      {(sn) => (
                        <>
                          <p class="voice-cal-sentence">{sn().text}</p>
                          <Show when={sn().long}>
                            <p class="settings-intro">Optional. About 35 seconds.</p>
                          </Show>
                          <Show when={calPhase() === "recording"}>
                            <div class="voice-cal-recording" aria-live="off">
                              <span>Recording {clock(calSec())}</span>
                              <span class="voice-level" aria-hidden="true">
                                <span class="voice-level-num text-num">{calLevel()}</span>
                                <span class="voice-level-track">
                                  <span class="voice-level-fill" style={{ width: `${calLevel()}%` }} />
                                </span>
                              </span>
                            </div>
                          </Show>
                          <Show when={calLine() ?? (calPhase() === "idle" && clipOf(sn().n) ? `Got ${clipOf(sn().n)!.sec.toFixed(1)} s.` : null)}>
                            {(l) => (
                              <p class="voice-test-result" data-item={calLine() === "Didn't catch any speech. Record it again." ? "voice.calibrate#no-speech" : calLine() === "Recording stopped when the app went to the background. Record this sentence again." ? "voice.calibrate#backgrounded" : "voice.calibrate#got"}>
                                {l()}
                              </p>
                            )}
                          </Show>
                          <div class="voice-actions">
                            <Show
                              when={calPhase() === "idle" && clipOf(sn().n)}
                              fallback={
                                <div data-item="voice.calibrate#record">
                                  <ButtonRow action={drawn(recordBinding())} label={calPhase() === "recording" ? "Stop Recording" : "Record Sentence"} />
                                </div>
                              }
                            >
                              <button type="button" class="button button-primary" data-local="Next Sentence" data-item="voice.calibrate#next" aria-describedby={described()} disabled={!form.loaded()} onClick={() => calGo(calIndex() + 1)}>
                                Next Sentence
                              </button>
                              <div data-item="voice.calibrate#record-again">
                                <ButtonRow action={drawn(recordBinding())} label="Record Again" />
                              </div>
                            </Show>
                            <Show when={calPhase() === "idle" && !clipOf(sn().n)}>
                              <button type="button" class="button button-ghost" data-local="Skip Sentence" data-item="voice.calibrate#skip" aria-describedby={described()} disabled={!form.loaded()} onClick={() => calGo(calIndex() + 1)}>
                                Skip Sentence
                              </button>
                            </Show>
                          </div>
                        </>
                      )}
                    </Show>
                  </div>
                </Show>
              </>
            )}
          </Show>
        </Show>
      </div>
    );
  };

  const renderOtherDevices = (): JSX.Element => {
    const s = status();
    const myId = () => s.device?.id ?? device().id;
    const others = () => (s.state === "ready" ? (s.devices ?? []) : []).filter((d) => d.id !== myId() && d.calibrated.length > 0);
    const labelOf = (d: { label: string; app: boolean }) => `${d.label}${d.app ? " (app)" : ""}`;
    return (
      <div data-item="voice.device-settings#other-devices">
        <Show when={others().length > 0} fallback={<p class="settings-intro">No other device has calibrated settings on this host.</p>}>
          <ul class="list voice-devices" aria-label="Other devices">
            <For each={others()}>
              {(d) => (
                <li class="list-row">
                  <div class="list-main">
                    <p class="voice-model-name">{labelOf(d)}</p>
                    <p class="voice-model-meta">
                      seen {relativeTime(d.lastSeenAt)} · calibrated for {d.calibrated.map((id) => nameOf(s, id)).join(", ")}
                    </p>
                  </div>
                  <div class="voice-model-actions">
                    <ButtonRow action={drawn(forgetAction(d.id, labelOf(d)))} name={`Forget ${labelOf(d)}`} look="destructive" />
                  </div>
                </li>
              )}
            </For>
          </ul>
        </Show>
      </div>
    );
  };

  const renderMaintenance = (): JSX.Element => {
    const s = status();
    const show = () => s.state === "ready";
    return (
      <div>
        <Show when={show()}>
          <div class="voice-actions" data-item="voice.uninstall#open">
            <ButtonRow action={drawn(actions["voice.repair"]!)} title="Checks every file again, every model included, and reruns the self-test." />
            <ButtonRow action={drawn(actions["voice.uninstall"]!)} part="open" look="destructive" confirmCopy={{ confirm: "Uninstall" }} />
          </div>
        </Show>
      </div>
    );
  };

  const state: VoiceState = {
    words: VOICE_WORDS,
    actions,
    allActions: () => [...allBindings].map(clearable),
    pageActions: () => Object.fromEntries([...pageBindings].map(([k, b]) => [k, clearable(b)])),
    deleteModelAction,
    forgetAction,
    applyAction,
    renderSetup,
    renderEngine,
    renderModels,
    renderThisDevice,
    renderOtherDevices,
    renderMaintenance,
    sync,
    reset,
    setup,
    cancelSetup,
    repair,
    uninstall,
    toggleLog: () => setLogOpen(!logOpen()),
    logOpen,
    copySetupCommand,
    copyModelCommand,
    copyPath,
    copied,
    copyFailed,
    micPress,
    micPhase,
    micLeft,
    micResult,
    micSay,
    micSet(phase, left = 3) {
      setMicPhase(phase);
      setMicLeft(left);
    },
    transcribe,
    transcript: lastTranscript,
    uploadClip,
    downloadModel,
    checkModelPackages,
    cancelDownload,
    deleteModel,
    calOpen,
    calIndex,
    calPhase,
    calLine,
    calSec,
    calLevel,
    openCalibration,
    closeCalibration,
    calGo,
    calPress,
    calKeyDown,
    calSet,
    runFindBest: startFindBest,
    stopFindBest,
    compareOpen,
    setCompareOpen,
    reverted,
    setReverted,
    applyRow,
    revert,
    deleteClips,
    forgetDevice,
    ready: () => status()?.state === "ready",
  };
  SCREENS.set(form, state);
  return state;
}

/** Today-style relative time ("just now", "5 min ago", "2 h ago", a date after a day). */
function relativeTime(at: number, now = Date.now()): string {
  const s = Math.max(0, Math.round((now - at) / 1000));
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return shortDate(at);
}
function shortDate(at: number): string {
  return new Date(at).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

/** The screen's own parts that save nothing, by the page's view names: each resolves the state of the form it is drawn over. */
export const VOICE_VIEWS = {
  setup: (ctx?: ViewCtx) => screenFor(ctx?.forms?.[0] ?? (undefined as never)).renderSetup(),
  engine: (ctx?: ViewCtx) => screenFor(ctx?.forms?.[0] ?? (undefined as never)).renderEngine(),
  "other-devices": (ctx?: ViewCtx) => screenFor(ctx?.forms?.[0] ?? (undefined as never)).renderOtherDevices(),
  maintenance: (ctx?: ViewCtx) => screenFor(ctx?.forms?.[0] ?? (undefined as never)).renderMaintenance(),
} satisfies Record<string, (ctx?: ViewCtx) => JSX.Element>;

/** The screen's bespoke editors, by the page's editor names: each over the form its fields come from. */
export const VOICE_EDITORS = {
  models: (p: EditorProps<"voice.model">) => screenFor(p.fields["voice.model"].form as FormBinding<any>).renderModels(p.fields["voice.model"]),
  "this-device": (p: EditorProps<"voice.device-settings">) => screenFor(p.fields["voice.device-settings"].form as FormBinding<any>).renderThisDevice(p.fields["voice.device-settings"]),
} satisfies Record<string, (p: EditorProps<any>) => JSX.Element>;
