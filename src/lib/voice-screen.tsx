/**
 * Settings → Voice's one DOM-free factory: the screen's views, its two bespoke editors (the models list and the
 * calibration flow), the declared action bindings and every handler, so the component, the R1 named states and the
 * tests drive the same code. The state is kept by the form's binding (a WeakMap), so PageView's views and editors find
 * the same factory through the form they are handed, as Keyboard's factory does.
 *
 * Today's behaviour and words (src/components/VoiceSetup.tsx, VoiceModels.tsx, VoiceCalibration.tsx before the
 * rebuild): every action acts at once over the transport; a confirm shows today's filled question once and its
 * confirm button presses the declared action binding (already answered), Cancel sends nothing. Temporary per-item
 * state (the setup log, the copied mark, an open confirm, the mic result, the calibration flow, an opened compare row,
 * a reverted result) resets when the active model or device changes, when the screen is left and when Settings closes.
 * Native buttons are the interim for Kit 88 (part buttons and view-only buttons), with the marked gaps Kit 88/101/65.
 */
import { createSignal, For, Show, type Accessor, type JSX } from "solid-js";
import type { VoiceCalibrationRow, VoiceCalibrationRun, VoiceDeviceInfo, VoiceModelScore, VoiceModelState, VoiceStatus, VoiceStep } from "../../shared/protocol";
import type { ActionBinding, EditorProps, FormBinding, SaveOutcome, Transport } from "../../shared/settings-kit";
import { VOICE } from "../../shared/settings/voice";
import { announce } from "./ui-state";
import { createAction, type ActionOptions, type ActionRun } from "./settings-kit/actions";
import type { Cells } from "./settings-kit/cells";
import { plainCells } from "./settings-kit/cells";
import { Banner, Chip, Icon } from "../components/ui";
import { ChangedMark, readLineId, rowBusy } from "../components/form/rows";
import { captureSupported, startCapture, type Recorder } from "./voice/capture";
import { voiceDeviceInfo } from "./voice/device";
import {
  BACKEND_LABEL,
  clock,
  deleteClipsQuestion,
  deleteModelQuestion,
  diskSize,
  ENGINE_LABEL,
  etaSentence,
  forgetDeviceQuestion,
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
import { UNREACHABLE } from "./settings-kit/http";

/** The words the screen's banners say (Kit's read-failed banner: today's title; no unchanged sentence, as today). */
export const VOICE_WORDS = { readFailed: "Couldn't read the voice status.", readUnchanged: "", saveFailed: "Couldn't save that.", saveUnchanged: "Nothing changed." } as const;

type Confirm = { kind: "uninstall" } | { kind: "delete-model"; id: string } | { kind: "delete-clips" } | { kind: "forget-device"; id: string; label: string };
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
  const kept = s.models.filter((m) => m.state === "ready" || m.state === "downloading" || m.state === "verifying" || m.state === "failed");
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
  actions: Record<string, ActionBinding>;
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
  openConfirm(c: Confirm): void;
  closeConfirm(): void;
  confirming(): Confirm | null;
  confirmQuestion(): { title: string; body: string } | null;
  confirmPress(): Promise<SaveOutcome | undefined>;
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
  useModel(id: string): Promise<SaveOutcome>;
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
  localError(): string | null;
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
  // A stable proxy over the live status, so a view that reads `const s = status()` at mount still tracks every
  // property through the page's signal (Solid's views run once; the poll's new status object updates the drawn rows).
  const status = (): VoiceStatus => {
    const target = liveStatus() ?? {};
    return new Proxy(target as VoiceStatus, {
      get: (_t, prop) => {
        const cur = liveStatus();
        return cur ? (cur as unknown as Record<PropertyKey, unknown>)[prop] : undefined;
      },
    });
  };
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

  // ---- temporary per-item state ----
  const [confirm, setConfirm] = createSignal<Confirm | null>(null);
  const [logOpen, setLogOpen] = createSignal(false);
  const [copied, setCopied] = createSignal<string | null>(null);
  const [copyFailed, setCopyFailed] = createSignal<string | null>(null);
  const [localError, setLocalError] = createSignal<string | null>(null);
  const [setupMode, setSetupMode] = createSignal<"gpu" | "resume" | "cpu">("gpu");
  const [targetModel, setTargetModel] = createSignal<string | null>(null);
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
  const resetItemState = (): void => {
    dropMic();
    dropCal();
    setConfirm(null);
    setLogOpen(false);
    setCopied(null);
    setCopyFailed(null);
    setLocalError(null);
    setSetupMode("gpu");
    setTargetModel(null);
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
    const s = status();
    seenKey = s ? `${s.state}|${s.activeModel}|${s.device?.id ?? ""}` : "";
  };

  // ---- the declared actions, through createAction (rule R2/R5) ----
  type ActionId = "voice.setup" | "voice.cancel-setup" | "voice.repair" | "voice.uninstall" | "voice.test-mic" | "voice.download-model" | "voice.delete-model" | "voice.calibrate" | "voice.find-best" | "voice.delete-clips" | "voice.forget-device";
  const mk = (id: ActionId, run: ActionRun, opts: ActionOptions = {}): ActionBinding => o.actions?.[id] ?? createAction(VOICE[id], run, transport, cells, opts);
  const notRead = (): string | null => (!form.loaded() ? (form.loadError() ?? "Not read yet.") : null);
  const busyNow = (): boolean => Object.values(actions).some((a) => a.running());

  const setupRun: ActionRun = async (tr) => {
    const mode = setupMode() === "cpu" ? "cpu" : setupMode() === "resume" ? (status()?.install?.mode ?? "gpu") : "gpu";
    const a = await send(tr, "/api/voice/install", { method: "POST", headers: JSON_HEADERS, body: JSON.stringify({ backend: mode }) });
    if (!a.ok) return { status: a.outcome, message: a.message, partial: false };
    if (isStatus(a.body)) adopt(a.body);
    return done;
  };
  const cancelSetupRun: ActionRun = async (tr) => {
    const a = await send(tr, "/api/voice/install/cancel", { method: "POST", headers: JSON_HEADERS });
    if (!a.ok) return { status: a.outcome, message: a.message, partial: false };
    if (isStatus(a.body)) adopt(a.body);
    return done;
  };
  const repairRun: ActionRun = async (tr) => {
    const a = await send(tr, "/api/voice/repair", { method: "POST", headers: JSON_HEADERS });
    if (!a.ok) return { status: a.outcome, message: a.message, partial: false };
    if (isStatus(a.body)) adopt(a.body);
    return done;
  };
  const uninstallRun: ActionRun = async (tr) => {
    const a = await send(tr, "/api/voice", { method: "DELETE" });
    if (!a.ok) return { status: a.outcome, message: a.message, partial: false };
    await refresh();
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
      const a = await send(tr, "/api/voice/models/cancel", { method: "POST", headers: JSON_HEADERS });
      if (!a.ok) return { status: a.outcome, message: a.message, partial: false };
      if (isStatus(a.body)) adopt(a.body);
      return done;
    }
    const id = targetModel();
    if (!id) return { status: "refused", message: "No model was chosen.", partial: false };
    const a = await send(tr, `/api/voice/models/${encodeURIComponent(id)}/download`, { method: "POST", headers: JSON_HEADERS });
    if (!a.ok) return { status: a.outcome, message: a.message, partial: false };
    if (isStatus(a.body)) adopt(a.body);
    return done;
  };
  const deleteModelRun: ActionRun = async (tr) => {
    const id = targetModel();
    if (!id) return { status: "refused", message: "No model was chosen.", partial: false };
    const a = await send(tr, `/api/voice/models/${encodeURIComponent(id)}`, { method: "DELETE" });
    if (!a.ok) return { status: a.outcome, message: a.message, partial: false };
    await refresh();
    return done;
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
    const info = device();
    if (findOp() === "stop") {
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
  const deleteClipsRun: ActionRun = async (tr) => {
    const a = await send(tr, `/api/voice/calibration/clips?device=${encodeURIComponent(device().id)}`, { method: "DELETE" });
    if (!a.ok) return { status: a.outcome, message: a.message, partial: false };
    if (isStatus(a.body)) adopt(a.body);
    return done;
  };
  const forgetRun: ActionRun = async (tr) => {
    const id = targetModel();
    if (!id) return { status: "refused", message: "No device was chosen.", partial: false };
    const a = await send(tr, `/api/voice/devices/${encodeURIComponent(id)}`, { method: "DELETE" });
    if (!a.ok) return { status: a.outcome, message: a.message, partial: false };
    if (isStatus(a.body)) adopt(a.body);
    return done;
  };

  const actions: Record<string, ActionBinding> = {
    "voice.setup": mk("voice.setup", setupRun, { disabled: notRead }),
    "voice.cancel-setup": mk("voice.cancel-setup", cancelSetupRun, { disabled: notRead }),
    "voice.repair": mk("voice.repair", repairRun, { disabled: notRead }),
    "voice.uninstall": mk("voice.uninstall", uninstallRun, { disabled: notRead }),
    "voice.test-mic": mk("voice.test-mic", testMicRun, { disabled: notRead }),
    "voice.download-model": mk("voice.download-model", downloadRun, { disabled: notRead }),
    "voice.delete-model": mk("voice.delete-model", deleteModelRun, { disabled: notRead }),
    "voice.calibrate": mk("voice.calibrate", calibrateRun, { disabled: notRead }),
    "voice.find-best": mk("voice.find-best", findBestRun, { disabled: notRead }),
    "voice.delete-clips": mk("voice.delete-clips", deleteClipsRun, { disabled: notRead }),
    "voice.forget-device": mk("voice.forget-device", forgetRun, { disabled: notRead }),
  };
  const actionError = (): string | null => {
    for (const a of Object.values(actions)) {
      const e = a.error();
      if (e) return e.message;
    }
    return localError();
  };
  const described = (...more: (string | false | null | undefined)[]): string | undefined => {
    const line = !form.loaded() && form.loadError() === null ? readLineId("voice") : undefined;
    return [line, ...more].filter(Boolean).join(" ") || undefined;
  };
  const off = (why?: string | null): boolean => busyNow() || !form.loaded() || !!why;

  // ---- handlers ----
  const setup = async (kind: "gpu" | "resume" | "cpu"): Promise<SaveOutcome> => {
    setSetupMode(kind);
    const out = await actions["voice.setup"]!.press(askAlready);
    if (out.status === "saved") announce("Setting up voice.");
    return out;
  };
  const cancelSetup = async (): Promise<SaveOutcome> => {
    const out = await actions["voice.cancel-setup"]!.press(askAlready);
    if (out.status === "saved") announce("Setup cancelled.");
    return out;
  };
  const repair = async (): Promise<SaveOutcome> => {
    const out = await actions["voice.repair"]!.press(askAlready);
    if (out.status === "saved") announce("Repairing voice.");
    return out;
  };
  const uninstall = async (): Promise<SaveOutcome> => {
    const out = await actions["voice.uninstall"]!.press(askAlready);
    if (out.status === "saved") {
      setConfirm(null);
      announce("Voice uninstalled.");
    }
    return out;
  };
  const openConfirm = (c: Confirm): void => {
    setConfirm(c);
  };
  const closeConfirm = (): void => {
    setConfirm(null);
  };
  const confirmQuestion = (): { title: string; body: string } | null => {
    const c = confirm();
    const s = status();
    if (!c || !s) return null;
    if (c.kind === "uninstall") {
      return {
        title: "Uninstall voice?",
        body: `The voice folder${s.diskBytes !== undefined ? ` (${diskSize(s.diskBytes)})` : ""} goes away: whisper.cpp, ${modelsOnDisk(s)}, the calibration clips, and the logs. System packages stay installed.`,
      };
    }
    if (c.kind === "delete-model") {
      const m = s.models.find((x) => x.id === c.id);
      return m ? deleteModelQuestion(m) : null;
    }
    if (c.kind === "delete-clips") return deleteClipsQuestion(s.calibration?.clips.length ?? 0);
    return forgetDeviceQuestion(c.label);
  };
  const confirmPress = async (): Promise<SaveOutcome | undefined> => {
    const c = confirm();
    if (!c) return undefined;
    if (c.kind === "uninstall") return uninstall();
    if (c.kind === "delete-model") {
      const out = await deleteModel(c.id);
      if (out.status === "saved") setConfirm(null);
      return out;
    }
    if (c.kind === "delete-clips") {
      const out = await deleteClips();
      if (out.status === "saved") setConfirm(null);
      return out;
    }
    const out = await forgetDevice(c.id, c.label);
    if (out.status === "saved") setConfirm(null);
    return out;
  };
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
  const micPress = (): void => {
    if (micPhase() === "recording") return void finishMic();
    if (micPhase() !== "idle") return;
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

  // ---- models ----
  const useModel = async (id: string): Promise<SaveOutcome> => {
    const field = form.field("voice.model") as unknown as { pick(v: string): void };
    setTargetModel(id);
    field.pick(id);
    const out = await form.save();
    return out;
  };
  const setOpModel = (op: "download" | "check" | "cancel", id: string | null): void => {
    setModelOp(op);
    setTargetModel(id);
  };
  const downloadModel = async (id: string): Promise<SaveOutcome> => {
    setOpModel("download", id);
    const out = await actions["voice.download-model"]!.press(askAlready);
    if (out.status === "saved") announce(`Downloading ${nameOf(status()!, id)}.`);
    return out;
  };
  const checkModelPackages = async (id: string): Promise<SaveOutcome> => {
    setOpModel("check", id);
    return actions["voice.download-model"]!.press(askAlready);
  };
  const cancelDownload = async (): Promise<SaveOutcome> => {
    setOpModel("cancel", null);
    const out = await actions["voice.download-model"]!.press(askAlready);
    if (out.status === "saved") announce("Download cancelled.");
    return out;
  };
  const deleteModel = async (id: string): Promise<SaveOutcome> => {
    setTargetModel(id);
    const name = status() ? nameOf(status()!, id) : id;
    const out = await actions["voice.delete-model"]!.press(askAlready);
    if (out.status === "saved") {
      setConfirm(null);
      announce(`Deleted ${name}.`);
    }
    return out;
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
  const calPress = (): void => {
    if (calPhase() === "recording") return void finishCal();
    if (calPhase() !== "idle") return;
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
  const startFindBest = async (): Promise<SaveOutcome> => {
    setFindOp("run");
    setCalOpen(null);
    setCalHidden(null);
    const out = await actions["voice.find-best"]!.press(askAlready);
    if (out.status === "saved") announce("Finding the best settings.");
    return out;
  };
  const stopFindBest = async (): Promise<SaveOutcome> => {
    setFindOp("stop");
    const out = await actions["voice.find-best"]!.press(askAlready);
    if (out.status === "saved") announce("Calibration stopped.");
    return out;
  };
  const applyRow = async (key: string): Promise<void> => {
    const info = device();
    const s = status();
    const row = s?.calibration?.run?.rows.find((r) => r.key === key);
    const a = await send(transport, `/api/voice/calibration/apply?device=${encodeURIComponent(info.id)}`, { method: "POST", headers: JSON_HEADERS, body: JSON.stringify({ device: info, key }) });
    if (!a.ok) return void setLocalError(a.message);
    setLocalError(null);
    if (isStatus(a.body)) adopt(a.body);
    setReverted(false);
    announce(`Using ${settingsWords(row?.settings ?? { beamSize: 1, temperatureInc: 0.2, prompt: "list", vad: false, vadThreshold: 0.5, vadSpeechPadMs: 30 })}.`);
  };
  const revert = async (): Promise<void> => {
    const info = device();
    const a = await send(transport, `/api/voice/calibration/revert?device=${encodeURIComponent(info.id)}`, { method: "POST", headers: JSON_HEADERS, body: JSON.stringify({ device: info }) });
    if (!a.ok) return void setLocalError(a.message);
    setLocalError(null);
    if (isStatus(a.body)) adopt(a.body);
    setReverted(true);
    announce("Back to the previous settings.");
  };
  const deleteClips = async (): Promise<SaveOutcome> => {
    const out = await actions["voice.delete-clips"]!.press(askAlready);
    if (out.status === "saved") {
      setConfirm(null);
      announce("Clips deleted.");
    }
    return out;
  };
  const forgetDevice = async (id: string, label: string): Promise<SaveOutcome> => {
    setTargetModel(id);
    const out = await actions["voice.forget-device"]!.press(askAlready);
    if (out.status === "saved") {
      setConfirm(null);
      announce(`Forgot ${label}.`);
    }
    return out;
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
      <button type="button" class="button button-sm button-ghost" data-item="voice.setup#log" aria-expanded={logOpen() ? "true" : "false"} aria-describedby={described()} disabled={!form.loaded()} onClick={() => setLogOpen(!logOpen())}>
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
          <Banner tone="error" title="That didn't work." body={e()} />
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
              <button type="button" class="button button-primary" data-item="voice.setup" aria-describedby={described()} disabled={off()} onClick={() => void setup("gpu")}>
                <Icon name="mic" small />
                Set Up Voice
              </button>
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
            <button type="button" class="button button-ghost" data-item="voice.cancel-setup" aria-describedby={described()} disabled={off()} onClick={() => void cancelSetup()}>
              Cancel Setup
            </button>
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
                <button type="button" class="button button-primary" data-item="voice.setup#check-again" aria-describedby={described()} disabled={off()} onClick={() => void setup("resume")}>
                  <Icon name="refresh" small />
                  Check Again
                </button>
                <Show when={m().command}>
                  {(cmd) => (
                    <button type="button" class="button" data-item="voice.setup#copy-command" aria-describedby={described()} disabled={!form.loaded()} onClick={() => void copySetupCommand(cmd())}>
                      <Icon name={copied() === "setup" ? "check" : "copy"} small />
                      {copied() === "setup" ? "Copied." : "Copy Command"}
                    </button>
                  )}
                </Show>
                <Show when={offerCpu()}>
                  <button type="button" class="button button-ghost" data-item="voice.setup#cpu" aria-describedby={described()} disabled={off()} onClick={() => void setup("cpu")}>
                    Use CPU Instead
                  </button>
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
            <button type="button" class="button button-primary" data-item="voice.setup#retry" aria-describedby={described()} disabled={off()} onClick={() => void setup("resume")}>
              Retry
            </button>
            <Show when={offerCpu()}>
              <button type="button" class="button button-ghost" data-item="voice.setup#cpu" aria-describedby={described()} disabled={off()} onClick={() => void setup("cpu")}>
                Use CPU Instead
              </button>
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
            <button
              type="button"
              class="button"
              data-item="voice.test-mic"
              aria-describedby={described()}
              disabled={!form.loaded() || micPhase() === "working"}
              aria-busy={actions["voice.test-mic"]!.running() ? "true" : undefined}
              onClick={() => micPress()}
            >
              <Icon name={micPhase() === "recording" ? "stop" : "mic"} small />
              {micPhase() === "recording" ? `Stop (${micLeft()} s)` : micPhase() === "working" ? "Transcribing…" : "Test Microphone"}
            </button>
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
      const a = field.atOnce();
      return a?.state === "failed" ? a.failure.message : null;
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
                          <button type="button" class="button button-sm button-ghost" aria-describedby={described()} disabled={!form.loaded()} onClick={() => void copyPath(id, path())}>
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
                        <button
                          type="button"
                          class="button button-sm"
                          data-item="voice.download-model"
                          aria-describedby={described()}
                          disabled={off(downloadBlocked(m()))}
                          title={downloadBlocked(m()) ?? undefined}
                          onClick={() => void downloadModel(m().id)}
                        >
                          {m().state === "failed" ? "Retry" : "Download"}
                        </button>
                      </Show>
                      <Show when={m().state === "needs-packages"}>
                        <span class="cluster" data-item="voice.download-model#check-again">
                          <button type="button" class="button button-sm" aria-describedby={described()} disabled={off()} onClick={() => void checkModelPackages(m().id)}>
                            Check Again
                          </button>
                          <Show when={m().missing?.command}>
                            {(cmd) => (
                              <button type="button" class="button button-sm" aria-describedby={described()} disabled={!form.loaded()} onClick={() => void copyModelCommand(m().id, cmd())}>
                                <Icon name={copied() === `model:${m().id}` ? "check" : "copy"} small />
                                {copied() === `model:${m().id}` ? "Copied." : "Copy Command"}
                              </button>
                            )}
                          </Show>
                        </span>
                      </Show>
                      <Show when={m().state === "downloading" || m().state === "verifying"}>
                        <button type="button" class="button button-sm button-ghost" data-item="voice.download-model#cancel" aria-describedby={described()} disabled={off()} onClick={() => void cancelDownload()}>
                          Cancel Download
                        </button>
                      </Show>
                      <Show when={m().state === "ready" && !m().active && !testing(m())}>
                        <div data-item="voice.model#choose">
                          <button
                            type="button"
                            class="button button-sm"
                            aria-describedby={described()}
                            disabled={off(switchBlocked())}
                            title={switchBlocked() ?? undefined}
                            onClick={() => void useModel(m().id)}
                          >
                            Use This Model
                          </button>
                          <Show when={switchBlocked()}>
                            {(why) => <span class="field-hint">{why()}</span>}
                          </Show>
                        </div>
                        <button type="button" class="button button-sm button-destructive" data-item="voice.delete-model" aria-describedby={described()} disabled={off(job() ? "Another download is running." : null)} onClick={() => setConfirm({ kind: "delete-model", id: m().id })}>
                          Delete Model
                        </button>
                      </Show>
                    </div>
                  </li>
                );
              }}
            </For>
          </ul>
          <Show when={confirm()?.kind === "delete-model" && confirmQuestion()}>
            {(() => {
              const q = confirmQuestion();
              const c = confirm();
              if (!q || c?.kind !== "delete-model") return <></>;
              return (
                <div data-item="voice.delete-model#confirm">
                  <Banner
                    tone="warn"
                    title={q.title}
                    body={q.body}
                    action={
                      <span class="cluster">
                        <button type="button" class="button button-sm button-ghost" aria-describedby={described()} disabled={!form.loaded()} onClick={() => closeConfirm()}>
                          Cancel
                        </button>
                        <button type="button" class="button button-sm button-destructive" aria-describedby={described()} disabled={off()} onClick={() => void confirmPress()}>
                          Delete
                        </button>
                      </span>
                    }
                  />
                </div>
              );
            })()}
          </Show>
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
                            <button type="button" class="button button-primary" data-item="voice.find-best" aria-describedby={described()} disabled={off(runBlocked())} title={runBlocked() ?? undefined} onClick={() => void startFindBest()}>
                              {s ? runLabelOf(s) : "Find Best Settings"}
                            </button>
                          </Show>
                          <button type="button" class="button" data-item="voice.calibrate" aria-describedby={described()} disabled={off(why())} title={why() ?? undefined} onClick={() => !why() && openCalibration()}>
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
                                  <p class="voice-cal-outcome" data-item={reverted() ? "voice.device-settings#revert" : "voice.device-settings#saved"}>
                                    {o2()}
                                  </p>
                                )}
                              </Show>
                              <Show when={tunableRun() && r().phase === "done" && !currentWon() && !reverted() && s?.device?.canRevert}>
                                <div class="voice-actions">
                                  <button type="button" class="button" data-item="voice.device-settings#revert" aria-describedby={described()} disabled={off()} onClick={() => void revert()}>
                                    <Icon name="undo" small />
                                    Revert to Previous
                                  </button>
                                </div>
                              </Show>
                              <Show when={tunableRun() && r().phase === "done" && currentWon()}>
                                <div class="voice-actions">
                                  <button type="button" class="button" data-item="voice.device-settings#done" aria-describedby={described()} disabled={!form.loaded()} onClick={() => setCalHidden(r().id)}>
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
                                            <button type="button" class="voice-result-toggle" data-item="voice.device-settings#compare" aria-expanded={compareOpen() === key ? "true" : "false"} onClick={() => setCompareOpen(compareOpen() === key ? null : key)}>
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
                                            <div class="voice-model-actions" data-item="voice.device-settings#entry">
                                              <button type="button" class="button button-sm" aria-describedby={described()} disabled={off()} onClick={() => void applyRow(key)}>
                                                Use These Settings
                                              </button>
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
                            <button type="button" class="button button-destructive" data-item="voice.delete-clips" aria-describedby={described()} disabled={!form.loaded()} onClick={() => setConfirm({ kind: "delete-clips" })}>
                              Delete Clips
                            </button>
                          </div>
                        </Show>
                        <Show when={confirm()?.kind === "delete-clips" && confirmQuestion()}>
                          {(() => {
                            const q = confirmQuestion();
                            if (!q || confirm()?.kind !== "delete-clips") return <></>;
                            return (
                              <div data-item="voice.delete-clips#confirm">
                                <Banner
                                  tone="warn"
                                  title={q.title}
                                  body={q.body}
                                  action={
                                    <span class="cluster">
                                      <button type="button" class="button button-sm button-ghost" aria-describedby={described()} disabled={!form.loaded()} onClick={() => closeConfirm()}>
                                        Cancel
                                      </button>
                                      <button type="button" class="button button-sm button-destructive" aria-describedby={described()} disabled={off()} onClick={() => void confirmPress()}>
                                        Delete Clips
                                      </button>
                                    </span>
                                  }
                                />
                              </div>
                            );
                          })()}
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
                          <button type="button" class="button button-ghost" data-item="voice.find-best#stop" aria-describedby={described()} disabled={off()} onClick={() => void stopFindBest()}>
                            Stop Calibration
                          </button>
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
                      <button type="button" class="button button-sm button-ghost" data-item="voice.calibrate#cancel" aria-describedby={described()} disabled={!form.loaded()} onClick={() => closeCalibration()}>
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
                            <button type="button" class="button button-primary" data-item="voice.find-best" aria-describedby={described()} disabled={off(runBlocked() || (enough() ? null : "At least 4 clips are needed."))} title={runBlocked() ?? (enough() ? undefined : "At least 4 clips are needed.")} onClick={() => enough() && !runBlocked() && void startFindBest()}>
                              {s ? runLabelOf(s) : "Find Best Settings"}
                            </button>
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
                                <button
                                  type="button"
                                  class="button"
                                  classList={{ "button-primary": calPhase() !== "recording" }}
                                  data-item="voice.calibrate#record"
                                  aria-describedby={described()}
                                  disabled={!form.loaded() || calPhase() === "uploading"}
                                  onClick={() => calPress()}
                                >
                                  <Icon name={calPhase() === "recording" ? "stop" : "mic"} small />
                                  {calPhase() === "recording" ? "Stop Recording" : "Record Sentence"}
                                </button>
                              }
                            >
                              <button type="button" class="button button-primary" data-item="voice.calibrate#next" aria-describedby={described()} disabled={!form.loaded()} onClick={() => calGo(calIndex() + 1)}>
                                Next Sentence
                              </button>
                              <button type="button" class="button" data-item="voice.calibrate#record-again" aria-describedby={described()} disabled={!form.loaded()} onClick={() => calPress()}>
                                <Icon name="mic" small />
                                Record Again
                              </button>
                            </Show>
                            <Show when={calPhase() === "idle" && !clipOf(sn().n)}>
                              <button type="button" class="button button-ghost" data-item="voice.calibrate#skip" aria-describedby={described()} disabled={!form.loaded()} onClick={() => calGo(calIndex() + 1)}>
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
    const myId = s.device?.id ?? device().id;
    const others = () => (s.state === "ready" ? (s.devices ?? []) : []).filter((d) => d.id !== myId && d.calibrated.length > 0);
    return (
      <div data-item="voice.device-settings#other-devices">
        <Show when={others().length > 0} fallback={<p class="settings-intro">No other device has calibrated settings on this host.</p>}>
          <ul class="list voice-devices" aria-label="Other devices">
            <For each={others()}>
              {(d) => (
                <li class="list-row">
                  <div class="list-main">
                    <p class="voice-model-name">
                      {d.label}
                      {d.app ? " (app)" : ""}
                    </p>
                    <p class="voice-model-meta">
                      seen {relativeTime(d.lastSeenAt)} · calibrated for {d.calibrated.map((id) => nameOf(s, id)).join(", ")}
                    </p>
                  </div>
                  <div class="voice-model-actions">
                    <button type="button" class="button button-sm button-destructive" data-item="voice.forget-device" aria-describedby={described()} disabled={!form.loaded()} onClick={() => setConfirm({ kind: "forget-device", id: d.id, label: d.label + (d.app ? " (app)" : "") })}>
                      Forget
                    </button>
                  </div>
                </li>
              )}
            </For>
          </ul>
        </Show>
        <Show when={confirm()?.kind === "forget-device" && confirmQuestion()}>
          {(() => {
            const q = confirmQuestion();
            if (!q) return <></>;
            return (
          <div data-item="voice.forget-device#confirm">
            <Banner
              tone="warn"
              title={q.title}
              body={q.body}
              action={
                <span class="cluster">
                  <button type="button" class="button button-sm button-ghost" aria-describedby={described()} disabled={!form.loaded()} onClick={() => closeConfirm()}>
                    Cancel
                  </button>
                  <button type="button" class="button button-sm button-destructive" aria-describedby={described()} disabled={off()} onClick={() => void confirmPress()}>
                    Forget
                  </button>
                </span>
              }
            />
          </div>
            );
          })()}
        </Show>
      </div>
    );
  };

  const renderMaintenance = (): JSX.Element => {
    const s = status();
    const show = () => s.state === "ready";
    const isUninstall = () => confirm()?.kind === "uninstall";
    return (
      <div>
        <Show when={show()}>
          <div class="voice-actions" data-item="voice.uninstall#open">
            <button type="button" class="button" data-item="voice.repair" aria-describedby={described()} disabled={off()} title="Checks every file again, every model included, and reruns the self-test." onClick={() => void repair()}>
              <Icon name="wrench" small />
              Repair
            </button>
            <button type="button" class="button button-destructive" aria-describedby={described()} disabled={!form.loaded()} onClick={() => openConfirm({ kind: "uninstall" })}>
              Uninstall Voice
            </button>
          </div>
          <Show when={isUninstall() ? confirmQuestion() : null}>
            {(q) => (
            <div data-item="voice.uninstall#confirm">
              <Banner
                tone="warn"
                title={q().title}
                body={q().body}
                action={
                  <span class="cluster" data-item="voice.uninstall">
                    <button type="button" class="button button-sm button-ghost" aria-describedby={described()} disabled={!form.loaded()} onClick={() => closeConfirm()}>
                      Cancel
                    </button>
                    <button type="button" class="button button-sm button-destructive" aria-describedby={described()} disabled={off()} onClick={() => void confirmPress()}>
                      Uninstall
                    </button>
                  </span>
                }
              />
            </div>
            )}
          </Show>
        </Show>
      </div>
    );
  };

  const state: VoiceState = {
    words: VOICE_WORDS,
    actions,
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
    openConfirm,
    closeConfirm,
    confirming: confirm,
    confirmQuestion,
    confirmPress,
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
    useModel,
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
    localError,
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
