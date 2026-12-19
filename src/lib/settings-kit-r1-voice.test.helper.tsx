/**
 * Settings → Voice's named states for rule R1's render check (src/lib/settings-kit-r1-voice.test.ts). Test-only: the
 * app imports nothing from here. It re-exports the screen's live words, views and editors
 * (src/components/VoiceSettings.tsx) and adds the states the kit's own states do not reach: the setup faces (unsupported,
 * not installed, cancelled, installing, log open with no lines, needs packages with its command, copied, copy failed,
 * stopped), the engine's ready variants (loaded, loading, not loaded, stopped server), the microphone (recording,
 * transcribing, heard, nothing, blocked, no microphone, insecure, unsupported browser, timed out), the models list
 * (default, another active with a recommended and a copied model, downloading, verifying, testing, download failed,
 * checksum failed, switch failed, needs packages, needs space, Stop Calibration first), this device (defaults, calibrated
 * results, compare open, unchanged result, reverted, Parakeet, busy, find-best running/stopped, the sentence flow,
 * passage, recording, recorded, no speech, backgrounded, end, Delete Clips confirm), other devices and their Forget
 * confirm, maintenance with the Uninstall confirm, the model Delete confirm, and an action error banner.
 */
import type { VoiceCalibrationRow, VoiceCalibrationRun, VoiceCalibrationSentence, VoiceDeviceState, VoiceStatus } from "../../shared/protocol";
import type { ButtonBinding, FormBinding, Transport } from "../../shared/settings-kit";
import { VOICE_EDITORS, VOICE_PROBE, VOICE_VIEWS, VOICE_WORDS } from "../components/VoiceSettings";
import { voiceScreen, type VoiceOverrides, type VoiceState } from "./voice-screen";
import { plainCells } from "./settings-kit/cells";
import type { R1Bindings, R1State } from "./settings-kit/r1.test.helper";

export { endVisit } from "../components/form/page";

export { VOICE_EDITORS, VOICE_PROBE, VOICE_VIEWS, VOICE_WORDS, voiceScreen };
export type { VoiceState };

const DEFAULT_MODEL = "ggml-large-v3-turbo-q5_0";
const PARAKEET = "parakeet-tdt-0.6b-v2-q8_0";
const TURBO_Q8 = "ggml-large-v3-turbo-q8_0";
const LARGE_Q5 = "ggml-large-v3-q5_0";
const DISTIL = "ggml-distil-large-v3.5";
const TURBO_F16 = "ggml-large-v3-turbo";
const DEFAULT_DEVICE = { id: "dev-00000001", label: "Linux · Chrome", app: false };
const OTHER_DEVICE = { id: "dev-other-0001", label: "iPhone", app: true };
const DECODE = { beamSize: 1, temperatureInc: 0.2, prompt: "list" as const, vad: false, vadThreshold: 0.5, vadSpeechPadMs: 30 };

const SENTENCES: VoiceCalibrationSentence[] = [
  { n: 1, text: "The quick brown fox jumps over the lazy dog." },
  { n: 2, text: "Pack my box with five dozen liquor jugs." },
  { n: 3, text: "Sova keeps your notes on this host." },
  { n: 4, text: "How vexingly quick daft zebras jump." },
  { n: 5, text: "The five boxing wizards jump quickly." },
  { n: 6, text: "This is the optional passage. Read it at an easy pace for about thirty-five seconds so the calibration has more to hear.", long: true },
];

const MODEL_BASE: Record<string, { label: string; quant: string; bytes: number; languages: "en" | "multi"; engine: "whisper" | "transcribe"; recommended?: boolean }> = {
  [DEFAULT_MODEL]: { label: "large-v3-turbo", quant: "q5_0", bytes: 574_000_000, languages: "multi", engine: "whisper", recommended: true },
  [PARAKEET]: { label: "Parakeet TDT 0.6B v2", quant: "q8_0", bytes: 660_000_000, languages: "en", engine: "transcribe" },
  [TURBO_Q8]: { label: "large-v3-turbo", quant: "q8_0", bytes: 874_000_000, languages: "multi", engine: "whisper" },
  [LARGE_Q5]: { label: "large-v3", quant: "q5_0", bytes: 1_100_000_000, languages: "multi", engine: "whisper" },
  [DISTIL]: { label: "distil-large-v3.5", quant: "f16", bytes: 756_000_000, languages: "en", engine: "whisper" },
  [TURBO_F16]: { label: "large-v3-turbo", quant: "f16", bytes: 1_620_000_000, languages: "multi", engine: "whisper" },
};

function model(id: string, over: Partial<VoiceStatus["models"][number]> = {}): VoiceStatus["models"][number] {
  const b = MODEL_BASE[id]!;
  return { id, label: b.label, quant: b.quant, bytes: b.bytes, languages: b.languages, engine: b.engine, ...(b.recommended ? { recommended: true } : {}), state: "absent", active: false, tunable: b.engine === "whisper", ...over };
}
const models = (over: Record<string, Partial<VoiceStatus["models"][number]>> = {}, active = DEFAULT_MODEL): VoiceStatus["models"] =>
  Object.keys(MODEL_BASE).map((id) => model(id, { ...over[id], active: id === active }));

function job(over: Partial<NonNullable<VoiceStatus["install"]>> = {}): NonNullable<VoiceStatus["install"]> {
  const ids = ["detect", "packages", "source", "build", "model", "selftest", "finish"] as const;
  return {
    id: "install-1",
    mode: "gpu",
    repair: false,
    steps: ids.map((id, i) => ({ id, state: i < 2 ? "done" : i === 2 ? "running" : "pending", ...(i === 2 ? { progress: { done: 43, total: 100, unit: "percent" as const } } : {}) })),
    startedAt: 1,
    ...over,
  };
}

function row(key: string, over: Partial<VoiceCalibrationRow> = {}): VoiceCalibrationRow {
  const settings = DECODE;
  return { key, settings, wer: 0.05, errors: 2, words: 40, jargonHits: 1, jargonTotal: 1, medianMs: 430, scored: 4, current: false, applied: false, clips: [{ n: 1, heard: "The quick brown fox jumps over the lazy dog.", errors: 0, ms: 420 }], ...over };
}

function run(over: Partial<VoiceCalibrationRun> = {}): VoiceCalibrationRun {
  const rows = [row("p=list b=1 t=0.2 v=0"), row("p=none b=5 t=0.2 v=0", { current: true }), row("p=sentence b=1 t=0.2 v=0", { wer: 0.04 })];
  return {
    id: "run-1",
    model: DEFAULT_MODEL,
    engine: "whisper",
    grid: "full",
    phase: "done",
    progress: { setting: 12, settings: 12, clip: 4, clips: 4, done: 48, total: 48, pausedForDictation: false },
    rows,
    best: rows[0]!.key,
    applied: rows[0]!.key,
    startedAt: 1,
    finishedAt: 2,
    ...over,
  };
}

const clips = (ns: number[]) => ns.map((n) => ({ n, sec: 6, at: 1 }));

function status(over: Partial<VoiceStatus> = {}): VoiceStatus {
  return {
    state: "ready",
    platform: { os: "linux", arch: "x64" },
    gpu: { backend: "vulkan", device: "AMD Radeon 8060S Graphics" },
    cpuPrebuilt: false,
    runtime: { running: true, starting: false, crashedOut: false },
    model: { id: DEFAULT_MODEL, bytes: 574_000_000 },
    log: { seq: 0, lines: [] },
    models: models(),
    activeModel: DEFAULT_MODEL,
    devices: [],
    diskBytes: 1_200_000_000,
    diskFree: 8_000_000_000,
    installed: { backend: "vulkan", device: "AMD Radeon 8060S Graphics", whisper: "whisper-server", model: DEFAULT_MODEL, selftestMs: 1200, selftestText: "Sova worktree type check", installedAt: 1 },
    device: { ...DEFAULT_DEVICE, known: true, settings: DECODE, source: "default", canRevert: false },
    calibration: { sentences: SENTENCES, clips: [], minClips: 4, scores: [] },
    ...over,
  };
}

function devicesList(over: VoiceDeviceState[] = []): VoiceDeviceState[] {
  return [{ ...DEFAULT_DEVICE, lastSeenAt: Date.now(), calibrated: [] }, ...over];
}

const CALIBRATED = (): VoiceStatus =>
  status({
    device: {
      ...DEFAULT_DEVICE,
      known: true,
      settings: DECODE,
      source: "calibrated",
      canRevert: true,
      calibration: { at: 1_700_000_000_000, model: DEFAULT_MODEL, clips: 4, wer: 0.018, baselineWer: 0.06, jargonHits: 1, jargonTotal: 1, medianMs: 420, key: "p=list b=1 t=0.2 v=0" },
    },
    calibration: {
      sentences: SENTENCES,
      clips: clips([1, 2, 3, 4]),
      minClips: 4,
      run: run(),
      scores: [{ model: PARAKEET, at: 1_700_000_000_000, wer: 0.12, errors: 6, words: 50, jargonHits: 0, jargonTotal: 1, medianMs: 500 }],
    },
  });

const OK_TRANSPORT: Transport = async () => new Response("{}", { status: 200, headers: { "Content-Type": "application/json" } });
const FAILING_TRANSPORT: Transport = async () => new Response(JSON.stringify({ error: "Setup is running. Wait for it to finish." }), { status: 409, headers: { "Content-Type": "application/json" } });

function state(shows: readonly string[], enter: (sc: VoiceState, forms: readonly FormBinding<any>[]) => void | R1Bindings | Promise<void | R1Bindings>, st: VoiceStatus | null, extra: VoiceOverrides = {}): R1State {
  return {
    shows,
    async enter({ forms }) {
      const sc = voiceScreen(forms as FormBinding<any>[], OK_TRANSPORT, plainCells, { status: () => st, ...extra });
      const b = await enter(sc, forms);
      return { probe: (id: string) => (id === "voice.status" ? (st?.state ?? "not-installed") : undefined), ...(b ?? {}) };
    },
  };
}

/** Opens a Kit confirm on a binding (item 65): its ask waits, so asking() stays open for the render; the state returns it. */
function openConfirm(b: ButtonBinding): R1Bindings {
  void b.press(() => new Promise<never>(() => {}));
  return { actions: { [b.decl.id]: b } };
}

const NO_STATUS = null;

export const VOICE_STATES: Readonly<Record<string, R1State>> = {
  // ---- Setup ----
  "setup unsupported": state(["voice.status#unsupported"], () => {}, status({ state: "unsupported", reason: "Voice runs on Linux and macOS only." })),
  "setup not installed": state(["voice.status#not-installed", "voice.setup"], () => {}, status({ state: "not-installed", installed: undefined })),
  "setup cancelled": state(["voice.cancel-setup#cancelled", "voice.setup"], () => {}, status({ state: "not-installed", installed: undefined, install: job({ outcome: "cancelled" }) })),
  "setup installing": state(["voice.setup#progress", "voice.setup#steps", "voice.cancel-setup", "voice.setup#log"], () => {}, status({ state: "installing", installed: undefined, install: job() })),
  "setup log empty": state(
    ["voice.setup#log", "voice.setup#no-log"],
    (sc) => {
      sc.toggleLog();
    },
    status({ state: "installing", installed: undefined, install: job() }),
  ),
  "setup needs packages": state(["voice.setup#needs-packages", "voice.setup#check-again", "voice.setup#copy-command", "voice.setup#cpu"], () => {}, status({ state: "needs-packages", installed: undefined, cpuPrebuilt: true, missing: { packages: ["cmake", "build-essential"], command: "apt-get install -y cmake build-essential" } })),
  "setup command copied": state(
    ["voice.setup#copy-command"],
    async (sc) => {
      await sc.copySetupCommand("apt-get install -y cmake build-essential");
    },
    status({ state: "needs-packages", installed: undefined, missing: { packages: ["cmake"], command: "apt-get install -y cmake" } }),
    { copy: async () => {} },
  ),
  "setup copy failed": state(
    ["voice.setup#copy-failed"],
    async (sc) => {
      await sc.copySetupCommand("apt-get install -y cmake");
    },
    status({ state: "needs-packages", installed: undefined, missing: { packages: ["cmake"], command: "apt-get install -y cmake" } }),
    { copy: async () => Promise.reject(new Error("denied")) },
  ),
  "setup stopped": state(
    ["voice.setup#stopped", "voice.setup#retry", "voice.setup#cpu", "voice.setup#steps", "voice.setup#log"],
    () => {},
    status({
      state: "failed",
      installed: undefined,
      cpuPrebuilt: true,
      install: job({ outcome: "failed", steps: job().steps.map((s, i) => (i === 3 ? { ...s, state: "failed" as const, error: "cc: command not found" } : i < 3 ? { ...s, state: "done" as const } : s)) }),
    }),
  ),

  // ---- Engine on this host ----
  "engine ready": state(["voice.status#ready", "voice.test-mic"], () => {}, status()),
  "engine loading": state(["voice.status#ready"], () => {}, status({ runtime: { running: false, starting: true, crashedOut: false } })),
  "engine not loaded": state(["voice.status#ready"], () => {}, status({ runtime: { running: false, starting: false, crashedOut: false } })),
  "engine server stopped": state(["voice.status#stopped-server"], () => {}, status({ runtime: { running: false, starting: false, crashedOut: true } })),
  "mic recording": state(
    ["voice.test-mic"],
    (sc) => {
      sc.micSet("recording", 3);
    },
    status(),
  ),
  "mic transcribing": state(
    ["voice.test-mic"],
    (sc) => {
      sc.micSet("working");
    },
    status(),
  ),
  "mic heard": state(
    ["voice.test-mic#heard"],
    (sc) => {
      sc.micSay("heard", "Heard: “Sova worktree type check” (0.4 s)");
    },
    status(),
  ),
  "mic heard nothing": state(
    ["voice.test-mic#heard"],
    (sc) => {
      sc.micSay("nothing", "Heard nothing.");
    },
    status(),
  ),
  "mic blocked": state(
    ["voice.test-mic#blocked"],
    (sc) => {
      sc.micSay("blocked", "The browser blocked the microphone. Allow it for this site, then try again.");
    },
    status(),
  ),
  "mic no microphone": state(
    ["voice.test-mic#blocked"],
    (sc) => {
      sc.micSay("blocked", "No microphone found.");
    },
    status(),
  ),
  "mic insecure": state(
    ["voice.test-mic#no-recording"],
    (sc) => {
      sc.micSay("no-recording", "Voice needs HTTPS or localhost.");
    },
    status(),
  ),
  "mic unsupported browser": state(
    ["voice.test-mic#no-recording"],
    (sc) => {
      sc.micSay("no-recording", "This browser can't record audio.");
    },
    status(),
  ),
  "mic timed out": state(
    ["voice.test-mic#timed-out"],
    (sc) => {
      sc.micSay("timeout", "The microphone didn't start within 10 seconds. Quit and reopen Sova or your browser, then try again.");
    },
    status(),
  ),

  // ---- Models ----
  "models default list": state(
    ["voice.model#one-per-host", "voice.model#ggml-large-v3-turbo-q5-0", "voice.model#parakeet-tdt-0-6b-v2-q8-0", "voice.model#ggml-large-v3-turbo-q8-0", "voice.model#ggml-large-v3-q5-0", "voice.model#ggml-distil-large-v3-5", "voice.model#ggml-large-v3-turbo", "voice.model#in-use", "voice.models#sizes", "voice.download-model"],
    () => {},
    status({ models: models({ [DEFAULT_MODEL]: { state: "ready" } }) }),
  ),
  "models other active and downloaded": state(
    ["voice.model#in-use", "voice.models#sizes", "voice.model#choose", "voice.delete-model"],
    () => {},
    status({
      activeModel: PARAKEET,
      models: models({ [DEFAULT_MODEL]: { state: "ready" }, [PARAKEET]: { state: "ready", selftestMs: 900 }, [LARGE_Q5]: { state: "ready", importedFrom: "~/.cache/whisper/large-v3-q5_0.bin" } }, PARAKEET),
    }),
  ),
  "models downloading": state(
    ["voice.download-model#progress", "voice.download-model#cancel"],
    () => {},
    status({
      models: models({ [DEFAULT_MODEL]: { state: "ready" }, [TURBO_Q8]: { state: "downloading", progress: { done: 212_000_000, total: 874_000_000 } } }),
      modelJob: { id: "job-1", model: TURBO_Q8, kind: "download", step: "download", progress: { done: 212_000_000, total: 874_000_000 }, startedAt: 1 },
    }),
  ),
  "models verifying": state(
    ["voice.download-model#progress"],
    () => {},
    status({
      models: models({ [DEFAULT_MODEL]: { state: "ready" }, [TURBO_Q8]: { state: "verifying", progress: { done: 376_000_000, total: 874_000_000 } } }),
      modelJob: { id: "job-2", model: TURBO_Q8, kind: "download", step: "verify", progress: { done: 376_000_000, total: 874_000_000 }, startedAt: 1 },
    }),
  ),
  "model testing": state(
    ["voice.download-model#progress"],
    () => {},
    status({
      models: models({ [DEFAULT_MODEL]: { state: "ready" }, [LARGE_Q5]: { state: "ready" } }),
      modelJob: { id: "job-3", model: LARGE_Q5, kind: "switch", step: "selftest", startedAt: 1 },
    }),
  ),
  "model download failed": state(
    ["voice.download-model#failed", "voice.download-model"],
    () => {},
    status({ models: models({ [DEFAULT_MODEL]: { state: "ready" }, [TURBO_Q8]: { state: "failed", error: "The connection was reset" } }) }),
  ),
  "model checksum failed": state(
    ["voice.download-model#failed"],
    () => {},
    status({ models: models({ [DEFAULT_MODEL]: { state: "ready" }, [TURBO_Q8]: { state: "failed", error: "The download didn't match its checksum and was deleted. Download it again." } }) }),
  ),
  "model switch failed": state(
    ["voice.download-model#failed"],
    () => {},
    status({
      models: models({ [DEFAULT_MODEL]: { state: "ready" }, [LARGE_Q5]: { state: "ready", selftestText: "static" } }),
      modelJob: { id: "job-4", model: LARGE_Q5, kind: "switch", step: "selftest", startedAt: 1, finishedAt: 2, outcome: "failed", error: "large-v3 q5_0 didn't pass the self-test (heard “static”). Still using large-v3-turbo q5_0." },
    }),
  ),
  "model needs packages": state(
    ["voice.download-model#needs-packages", "voice.download-model#check-again"],
    () => {},
    status({ models: models({ [DEFAULT_MODEL]: { state: "ready" }, [PARAKEET]: { state: "needs-packages", missing: { packages: ["build-essential"], command: "apt-get install -y build-essential" } } }) }),
  ),
  "model needs space": state(
    ["voice.download-model#space"],
    () => {},
    status({ models: models({ [DEFAULT_MODEL]: { state: "ready" } }), diskFree: 50_000_000 }),
  ),
  "model stop calibration first": state(
    ["voice.model#choose"],
    () => {},
    status({
      models: models({ [DEFAULT_MODEL]: { state: "ready" }, [LARGE_Q5]: { state: "ready" } }),
      sweep: { device: OTHER_DEVICE.id, deviceLabel: OTHER_DEVICE.label, model: DEFAULT_MODEL },
    }),
  ),

  // ---- This device ----
  "device defaults": state(["voice.device-settings#this-device", "voice.calibrate", "voice.find-best#needs-clips"], () => {}, status({ models: models({ [DEFAULT_MODEL]: { state: "ready" } }) })),
  "device calibrated results": state(
    ["voice.device-settings#this-device", "voice.calibrate", "voice.find-best", "voice.device-settings#saved", "voice.device-settings#revert", "voice.device-settings#results", "voice.device-settings#compare", "voice.device-settings#entry", "voice.device-settings#other-models"],
    () => {},
    CALIBRATED(),
  ),
  "device results compare open": state(
    ["voice.device-settings#compare"],
    (sc) => {
      sc.setCompareOpen("p=list b=1 t=0.2 v=0");
    },
    CALIBRATED(),
  ),
  "device unchanged result": state(
    ["voice.device-settings#done", "voice.device-settings#saved"],
    () => {},
    (() => {
      const current = row("p=list b=1 t=0.2 v=0.2 v=0", { current: true });
      const r = run({ rows: [current, row("p=none b=5 t=0.2 v=0")], best: current.key, applied: current.key });
      return status({ models: models({ [DEFAULT_MODEL]: { state: "ready" } }), calibration: { sentences: SENTENCES, clips: clips([1, 2, 3, 4]), minClips: 4, run: r, scores: [] } });
    })(),
  ),
  "device reverted": state(
    ["voice.device-settings#saved"],
    async (sc) => {
      await sc.revert();
    },
    CALIBRATED(),
  ),
  "device parakeet": state(
    ["voice.device-settings#parakeet", "voice.find-best"],
    () => {},
    status({
      activeModel: PARAKEET,
      models: models({ [DEFAULT_MODEL]: { state: "ready" }, [PARAKEET]: { state: "ready", selftestMs: 800 } }, PARAKEET),
      calibration: { sentences: SENTENCES, clips: clips([1, 2, 3, 4]), minClips: 4, scores: [] },
    }),
  ),
  "device busy": state(
    ["voice.calibrate#busy"],
    () => {},
    status({ sweep: { device: OTHER_DEVICE.id, deviceLabel: OTHER_DEVICE.label, model: DEFAULT_MODEL } }),
  ),
  "device find best running": state(
    ["voice.find-best#progress", "voice.find-best#best-so-far", "voice.find-best#stop"],
    () => {},
    status({
      models: models({ [DEFAULT_MODEL]: { state: "ready" } }),
      calibration: {
        sentences: SENTENCES,
        clips: clips([1, 2, 3, 4]),
        minClips: 4,
        run: run({
          phase: "running",
          progress: { setting: 3, settings: 12, clip: 2, clips: 4, done: 11, total: 48, etaSec: 40, pausedForDictation: true },
          rows: [row("p=list b=1 t=0.2 v=0", { scored: 2, wer: 0.03 }), row("p=none b=5 t=0.2 v=0", { scored: 2, wer: 0.05 })],
          applied: undefined,
          finishedAt: undefined,
        }),
        scores: [],
      },
    }),
  ),
  "device find best stopped": state(
    ["voice.find-best#stopped", "voice.find-best#host-busy", "voice.find-best#no-vad"],
    () => {},
    status({
      models: models({ [DEFAULT_MODEL]: { state: "ready" } }),
      calibration: {
        sentences: SENTENCES,
        clips: clips([1, 2, 3, 4]),
        minClips: 4,
        run: run({ phase: "failed", rows: [], best: undefined, applied: undefined, error: "whisper-server stopped", hostBusy: true, vadSkipped: 2, progress: { setting: 4, settings: 12, clip: 2, clips: 4, done: 12, total: 48, pausedForDictation: false } }),
        scores: [],
      },
    }),
  ),
  "device calibration sentence": state(
    ["voice.calibrate#sentence", "voice.calibrate#record", "voice.calibrate#skip", "voice.calibrate#cancel"],
    (sc) => {
      sc.openCalibration();
    },
    status({ models: models({ [DEFAULT_MODEL]: { state: "ready" } }) }),
  ),
  "device calibration passage": state(
    ["voice.calibrate#sentence"],
    (sc) => {
      sc.openCalibration();
      sc.calGo(5);
    },
    status({ models: models({ [DEFAULT_MODEL]: { state: "ready" } }) }),
  ),
  "device calibration recording": state(
    ["voice.calibrate#record", "voice.calibrate#escape"],
    (sc) => {
      sc.openCalibration();
      sc.calSet("recording", null, 2);
    },
    status({ models: models({ [DEFAULT_MODEL]: { state: "ready" } }) }),
  ),
  "device calibration recorded": state(
    ["voice.calibrate#got", "voice.calibrate#next", "voice.calibrate#record-again"],
    (sc) => {
      sc.openCalibration();
      sc.calGo(0);
    },
    status({ models: models({ [DEFAULT_MODEL]: { state: "ready" } }), calibration: { sentences: SENTENCES, clips: clips([1]), minClips: 4, scores: [] } }),
  ),
  "device calibration no speech": state(
    ["voice.calibrate#no-speech"],
    (sc) => {
      sc.openCalibration();
      sc.calSet("idle", "Didn't catch any speech. Record it again.");
    },
    status({ models: models({ [DEFAULT_MODEL]: { state: "ready" } }) }),
  ),
  "device calibration backgrounded": state(
    ["voice.calibrate#backgrounded"],
    (sc) => {
      sc.openCalibration();
      sc.calSet("idle", "Recording stopped when the app went to the background. Record this sentence again.");
    },
    status({ models: models({ [DEFAULT_MODEL]: { state: "ready" } }) }),
  ),
  "device calibration end": state(
    ["voice.find-best#needs-clips", "voice.find-best"],
    (sc) => {
      sc.openCalibration();
      sc.calGo(6);
    },
    status({ models: models({ [DEFAULT_MODEL]: { state: "ready" } }), calibration: { sentences: SENTENCES, clips: clips([1, 2, 3, 4]), minClips: 4, scores: [] } }),
  ),
  "device delete clips confirm": state(
    ["voice.delete-clips", "voice.delete-clips#confirm"],
    (sc) => openConfirm(sc.actions["voice.delete-clips"]!),
    status({ models: models({ [DEFAULT_MODEL]: { state: "ready" } }), calibration: { sentences: SENTENCES, clips: clips([1, 2, 3, 4]), minClips: 4, scores: [] } }),
  ),
  "device other devices": state(
    ["voice.device-settings#other-devices", "voice.forget-device"],
    () => {},
    status({
      models: models({ [DEFAULT_MODEL]: { state: "ready" } }),
      devices: devicesList([{ ...OTHER_DEVICE, lastSeenAt: 1_700_000_000_000, calibrated: [DEFAULT_MODEL] }]),
    }),
  ),
  "other device forget confirm": state(
    ["voice.forget-device#confirm"],
    (sc) => openConfirm(sc.forgetAction(OTHER_DEVICE.id, `${OTHER_DEVICE.label} (app)`)),
    status({
      models: models({ [DEFAULT_MODEL]: { state: "ready" } }),
      devices: devicesList([{ ...OTHER_DEVICE, lastSeenAt: 1_700_000_000_000, calibrated: [DEFAULT_MODEL] }]),
    }),
  ),

  // ---- Maintenance ----
  "maintenance ready": state(["voice.repair", "voice.uninstall#open"], () => {}, status({ models: models({ [DEFAULT_MODEL]: { state: "ready" } }) })),
  "uninstall confirm": state(
    ["voice.uninstall#confirm", "voice.uninstall#open"],
    (sc) => openConfirm(sc.actions["voice.uninstall"]!),
    status({ models: models({ [DEFAULT_MODEL]: { state: "ready" } }) }),
  ),
  "model delete confirm": state(
    ["voice.delete-model#confirm"],
    (sc) => openConfirm(sc.deleteModelAction(TURBO_Q8)),
    status({ models: models({ [DEFAULT_MODEL]: { state: "ready" }, [TURBO_Q8]: { state: "ready" } }) }),
  ),

  // ---- The action-error banner ----
  "action error": {
    shows: ["voice.status#action-error"],
    async enter({ forms }) {
      const sc = voiceScreen(forms as FormBinding<any>[], FAILING_TRANSPORT, plainCells, { status: () => status({ models: models({ [DEFAULT_MODEL]: { state: "ready" } }) }) });
      await sc.actions["voice.repair"]!.press(() => Promise.resolve(true));
      return {};
    },
  },
  // A status-less read state keeps the editors' roots drawn (the kit's own read state renders status null).
  "status unread": state([], () => {}, NO_STATUS),
};
