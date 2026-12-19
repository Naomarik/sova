/**
 * Settings → Voice, proven (shared/settings/voice.ts). The host is the server's one voice service (server/voice/service.ts
 * voiceService), made here as Sova makes it but with its outer ports stood in: whisper-server's child and its HTTP
 * surface in-process (voice/fake-whisper-test-fixtures.ts fakeWhisper: what each child was started with and each
 * request it got), every catalog model's file placed (sparse, the right size), and a model switch's self-test answered
 * here (it would start a whisper-server of its own). Its folder is the scratch agent dir's voice folder, so the store the
 * proof reads and clears is the file the host keeps. Saved as Settings → Voice saves: Use This Model is
 * POST /api/voice/models/<id>/use, which answers at once and switches in the background; the save waits for the job as
 * the screen does (GET /api/voice) and answers with its error when it fails. Product modules are imported when a place
 * first acts, after the test file set the scratch agent dir (pins.ts, the catalog, reads nothing).
 */
import { existsSync, mkdirSync, readFileSync, rmSync, truncateSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { VoiceStatus } from "../../../shared/protocol";
import type { ActionBinding, ProofEnv, Route, SettingBinding } from "../engine.test.helper";
import type { fakeWhisper as FakeWhisper } from "../../voice/fake-whisper-test-fixtures";
import { catalogModel, HOTWORDS, PROMPT_SENTENCE } from "../../voice/pins";
import { json } from "../harness.test.helper";

type Fake = ReturnType<typeof FakeWhisper>;
interface Host {
  fake: Fake;
  service: import("../../voice/service").VoiceService;
  paths: ReturnType<typeof import("../../voice/install").voicePaths>;
}
let host: Host | null = null;
/** While set, a switch's self-test fails, heard as these words (a model that doesn't work on this host). */
let selfTestHears: string | null = null;

/** Every model file and stand-in the host needs, put back when gone (Uninstall removes the voice folder). */
async function ensureVoiceFiles(paths: Host["paths"]): Promise<void> {
  const { modelFileOf } = await import("../../voice/install");
  const { CATALOG, VAD_MODEL } = await import("../../voice/pins");
  mkdirSync(paths.models, { recursive: true });
  for (const m of [...CATALOG, VAD_MODEL]) {
    const f = modelFileOf(paths, m);
    if (!existsSync(f)) {
      writeFileSync(f, "");
      truncateSync(f, m.bytes);
    }
  }
  const transcribeBin = join(paths.dir, "fake-transcribe-host");
  if (!existsSync(transcribeBin)) writeFileSync(transcribeBin, "");
}

/** The host, made once: the server's one voice service on stand-ins, every model's file in place. */
async function voiceHost(): Promise<Host> {
  if (host) {
    await ensureVoiceFiles(host.paths);
    return host;
  }
  const { VoiceService, setVoiceServiceForTests } = await import("../../voice/service");
  const { voicePaths, modelFileOf } = await import("../../voice/install");
  const { CATALOG, VAD_MODEL } = await import("../../voice/pins");
  const { fakeWhisper, FAKE, ONE_WINNER } = await Promise.all([import("../../voice/fake-whisper-test-fixtures"), import("../../voice/voice-devices-test-fixtures")]).then(([a, b]) => ({ ...a, ...b }));
  const paths = voicePaths();
  mkdirSync(paths.models, { recursive: true });
  for (const m of [...CATALOG, VAD_MODEL]) {
    writeFileSync(modelFileOf(paths, m), "");
    truncateSync(modelFileOf(paths, m), m.bytes);
  }
  // The engines' programs as Sova finds stand-ins for them (only that they exist is read: the children are in-process).
  const transcribeBin = join(paths.dir, "fake-transcribe-host");
  writeFileSync(transcribeBin, "");
  // The speech servers hear what ONE_WINNER says (sentence 1 with one row's settings, nothing with any other): each child
  // takes the environment the service was made with.
  Object.assign(process.env, { SOVA_VOICE_WHISPER_BIN: FAKE, SOVA_VOICE_WHISPER_GPU: "1", SOVA_VOICE_TRANSCRIBE_BIN: transcribeBin }, ONE_WINNER);
  const fake = fakeWhisper();
  const service = new VoiceService({
    paths: () => paths,
    probe: () => ({ platform: "linux", arch: "x64", exists: () => false, readFile: () => "ID=arch\n", list: () => [], which: (c) => (c === "cc" ? "/usr/bin/cc" : null), glibc: () => "2.41", run: () => null, cores: () => 4 }),
    runtime: fake.deps,
    selfTest: async () => {
      if (selfTestHears !== null) throw new Error(`the self-test heard “${selfTestHears}”`);
      return { ms: 300, firstMs: 900, text: "Sova worktree type check", gpu: true };
    },
  });
  setVoiceServiceForTests(service);
  return (host = { fake, service, paths });
}

/** A 1 s clip of 16 kHz mono tone, as a recording sends it. */
async function aClip(): Promise<Uint8Array<ArrayBuffer>> {
  return (await import("../../voice/voice-devices-test-fixtures")).clip(10);
}

/** Until no model job runs (the screen polls GET /api/voice the same way); the job, if one ran. */
async function modelJobDone(env: { request(path: string, init?: RequestInit): Promise<Response> }): Promise<VoiceStatus["modelJob"]> {
  for (let i = 0; i < 400; i++) {
    const s = (await (await env.request("/api/voice")).json()) as VoiceStatus;
    if (!s.modelJob || s.modelJob.outcome) return s.modelJob;
    await new Promise((r) => setTimeout(r, 5));
  }
  throw new Error("the model switch never ended");
}

/** The model a dictation runs on: one recording dictated (POST /api/voice/transcribe), and the model file its speech server was started with. */
async function dictatedWith(env: { request(path: string, init?: RequestInit): Promise<Response> }): Promise<string> {
  const { fake } = await voiceHost();
  const before = fake.requests.length;
  const res = await env.request("/api/voice/transcribe", { method: "POST", body: await aClip(), headers: { "Content-Type": "audio/wav" } });
  if (!res.ok) return `refused (${res.status}): ${await res.text()}`;
  const req = fake.requests.slice(before).find((r) => r.path === "/inference");
  if (!req) return "no request reached a speech server";
  const at = req.argv.indexOf("-m");
  return at < 0 ? "a speech server started with no model" : req.argv[at + 1]!.split("/").pop()!;
}

/** Which catalog models the host refuses to delete, each delete tried as Delete Model sends it; a deleted file is put back. */
async function undeletable(env: { request(path: string, init?: RequestInit): Promise<Response> }): Promise<string[]> {
  const { paths } = await voiceHost();
  const { CATALOG } = await import("../../voice/pins");
  const { modelFileOf } = await import("../../voice/install");
  const kept: string[] = [];
  for (const m of CATALOG) {
    const res = await env.request(`/api/voice/models/${m.id}`, { method: "DELETE" });
    if (res.ok) {
      writeFileSync(modelFileOf(paths, m), "");
      truncateSync(modelFileOf(paths, m), m.bytes);
    } else kept.push(`${m.id}: ${((await res.json()) as { error: string }).error}`);
  }
  return kept;
}

/** The id the last save switched to: Use This Model's route is the model's own. */
let lastChosen = "";
const MODEL: SettingBinding<string> = {
  prepare: async () => {
    await voiceHost();
    selfTestHears = null;
  },
  save: async (id, env) => {
    lastChosen = id;
    const res = await env.request(`/api/voice/models/${encodeURIComponent(id)}/use`, { method: "POST" });
    if (!res.ok) return res;
    const job = await modelJobDone(env);
    return job?.outcome === "failed" ? Response.json({ error: job.error }, { status: 409 }) : res;
  },
  // Use This Model on a model whose self-test fails on this host: the switch is refused in its words, and every place
  // keeps the model in use before it.
  malformed: [
    {
      body: "ggml-large-v3-q5_0",
      error: /^\{"error":"large-v3 q5_0 didn't pass the self-test \(heard “static”\)\. Still using .+\."\}$/,
      send: async (id, env) => {
        selfTestHears = "static";
        try {
          return await MODEL.save(id as string, env);
        } finally {
          selfTestHears = null;
        }
      },
    },
  ],
  places: {
    voice: [
      {
        seam: "server/voice/service.ts VoiceService.transcribe → its runtime's whisper-server: the model file a dictation's speech server runs",
        observe: dictatedWith,
        expect: (id: string) => catalogModel(id)?.file ?? `no model called ${id}`,
        // The speech server already running before the switch: the switch stops it, and the next dictation starts one on the new model.
        opened: { take: async (env) => void (await dictatedWith(env)), observe: (_h, env) => dictatedWith(env) },
      },
      {
        seam: "server/voice/models.ts VoiceModels.delete: the model in use is the one Delete Model refuses, in its words",
        observe: undeletable,
        expect: (id: string) => [`${id}: Switch to another model first.`],
        opened: { none: "each Delete Model asks which model is in use at its press; nothing made before a save answers after it" },
      },
      { pending: "Set Up Voice and Repair fetch and self-test the model in use: the fetch reaches the network and the self-test starts whisper-server, so it needs the integration tier", by: "server/voice/install.ts" },
    ],
  },
  parts: {
    choose: {
      by: "save",
      get route() {
        return `POST /api/voice/models/${lastChosen}/use` as Route;
      },
      note: "Use This Model: every model proven was switched to through it",
    },
  },
};

/** The device whose settings are proven, as its page names itself on every request. */
const DEVICE = { id: "3f1c2d4e-0000-4000-8000-00000000000a", label: "Linux · Chrome", app: false };
/** Its calibration's winner on its four clips (the speech server hears sentence 1 with these settings, nothing with any other), and another row. */
const WINNER = "p=sentence b=1 t=0.2 v=0";
const OTHER_ROW = "p=none b=5 t=0.2 v=0";
type Env = { request(path: string, init?: RequestInit): Promise<Response> };

/** Until the device's calibration on the model in use has ended; its run. */
async function calibrated(env: Env): Promise<{ phase: string; applied?: string }> {
  for (let i = 0; i < 2000; i++) {
    const s = (await (await env.request(`/api/voice?device=${DEVICE.id}`)).json()) as VoiceStatus;
    const run = s.calibration?.run;
    if (run && run.phase !== "running") return run;
    await new Promise((r) => setTimeout(r, 5));
  }
  throw new Error("the calibration never ended");
}
/** Find Best Settings pressed for the device, as the screen sends it, and waited for. */
async function findBest(env: Env): Promise<{ phase: string; applied?: string }> {
  const res = await env.request("/api/voice/calibration/run", json("POST", { device: DEVICE }));
  if (!res.ok) throw new Error(`Find Best Settings was refused (${res.status}): ${await res.text()}`);
  return calibrated(env);
}

/** The /inference fields a dictation from the device sends its speech server (POST /api/voice/transcribe?device=…). */
async function decodedWith(env: Env): Promise<Record<string, string> | string> {
  const { fake } = await voiceHost();
  const before = fake.requests.length;
  const res = await env.request(`/api/voice/transcribe?device=${DEVICE.id}`, { method: "POST", body: await aClip(), headers: { "Content-Type": "audio/wav" } });
  if (!res.ok) return `refused (${res.status}): ${await res.text()}`;
  const fields = fake.requests.slice(before).find((r) => r.path === "/inference")?.fields;
  if (!fields) return "no request reached a speech server";
  // The decoding settings' own fields; the rest every request sends alike.
  return Object.fromEntries(Object.entries(fields).filter(([k]) => DECODE_FIELDS.includes(k)));
}
const DECODE_FIELDS = ["prompt", "beam_size", "temperature_inc", "vad", "vad_threshold", "vad_speech_pad_ms"];
/** What each row's settings send (only what differs from whisper-server's own defaults; the defaults' prompt is the word list). */
const FIELDS: Record<string, Record<string, string>> = {
  default: { prompt: `${HOTWORDS.join(", ")}.` },
  [WINNER]: { prompt: PROMPT_SENTENCE },
  [OTHER_ROW]: { beam_size: "5" },
};

/**
 * What a calibration does with its best row against the device's settings: Find Best Settings run on the device's
 * clips, and whether it saved its winner; the host's file is put back as it was after, so the proof's next save starts
 * from the saved value.
 */
async function calibrationKeeps(env: Env): Promise<string> {
  const { paths } = await voiceHost();
  const before = existsSync(paths.settingsFile) ? readFileSync(paths.settingsFile, "utf8") : null;
  const run = await findBest(env);
  if (before === null) rmSync(paths.settingsFile, { force: true });
  else writeFileSync(paths.settingsFile, before);
  return run.phase !== "done" ? `the calibration ${run.phase}` : run.applied ? `saved ${run.applied}` : "kept the device's settings";
}

/**
 * A device's settings for the model in use, as the row of its last calibration they are ({} : none saved, the defaults).
 * Use These Settings saves a row (POST /api/voice/calibration/apply); Revert to Previous after a device's first saved
 * settings puts it back on the defaults (POST /api/voice/calibration/revert), so the values are tried in that order.
 */
const DEVICE_SETTINGS: SettingBinding<Record<string, string>> = {
  values: [{ [DEVICE.id]: WINNER }, {}, { [DEVICE.id]: OTHER_ROW }],
  prepare: async (env) => {
    await voiceHost();
    const { clip } = await import("../../voice/voice-devices-test-fixtures");
    for (const n of [1, 2, 3, 4]) {
      const res = await env.request(`/api/voice/calibration/clips/${n}?device=${DEVICE.id}&label=${encodeURIComponent(DEVICE.label)}`, { method: "PUT", body: clip(n), headers: { "Content-Type": "audio/wav" } });
      if (!res.ok) throw new Error(`recording sentence ${n} was refused (${res.status}): ${await res.text()}`);
    }
    // The device's results, for Use These Settings to choose from (what it saves is cleared after: the proof starts from none).
    await findBest(env);
  },
  save: (v, env) =>
    v[DEVICE.id] === undefined
      ? env.request("/api/voice/calibration/revert", json("POST", { device: DEVICE }))
      : env.request("/api/voice/calibration/apply", json("POST", { device: DEVICE, key: v[DEVICE.id] })),
  malformed: [
    {
      body: "p=list b=16 t=0.2 v=0",
      error: "That results row isn't in this device's last run.",
      send: (key, env) => env.request("/api/voice/calibration/apply", json("POST", { device: DEVICE, key })),
    },
  ],
  places: {
    voice: [
      {
        seam: "server/voice/service.ts VoiceService.transcribe → decodeFor: the fields a dictation from the device sends its speech server",
        observe: decodedWith,
        expect: (v) => FIELDS[v[DEVICE.id] ?? "default"]!,
        // The speech server already running: the fields are the request's, so its next dictation follows.
        opened: { take: async (env) => void (await decodedWith(env)), observe: (_h, env) => decodedWith(env) },
      },
      {
        seam: "server/voice/calibration.ts Calibrator autoApply: a calibration's winner saved only when it beats the device's settings",
        observe: calibrationKeeps,
        expect: (v) => (v[DEVICE.id] === WINNER ? "kept the device's settings" : `saved ${WINNER}`),
        opened: { pending: "a calibration already running when Revert to Previous saves ranks against the settings it started with: needs a sweep held open" },
      },
    ],
  },
  parts: {
    entry: { by: "save", route: "POST /api/voice/calibration/apply", note: "Use These Settings: every row proven was saved through it" },
    revert: { by: "value", value: {}, route: "POST /api/voice/calibration/revert", note: "Revert to Previous after the device's first saved settings: back to the defaults" },
  },
};

// ---- the buttons ----

const ANOTHER_MODEL = "ggml-large-v3-turbo-q8_0";
const DEFAULT_MODEL = "ggml-large-v3-turbo-q5_0";
const notDownloaded = (id: string): string => `${catalogModel(id)!.label} ${catalogModel(id)!.quant} isn't downloaded.`;
/** Its file put back (sparse, the right size), as a download leaves it. */
async function placeModel(id: string): Promise<void> {
  const { paths } = await voiceHost();
  const { modelFileOf } = await import("../../voice/install");
  const m = catalogModel(id)!;
  writeFileSync(modelFileOf(paths, m), "");
  truncateSync(modelFileOf(paths, m), m.bytes);
}
/** Use This Model on `id`: refused in its words, or it switches (and the host is switched back to the default after). */
async function switchTo(id: string, env: Env): Promise<string> {
  const out = await MODEL.save(id, env as ProofEnv);
  if (!out.ok) return ((await out.json()) as { error: string }).error;
  await MODEL.save(DEFAULT_MODEL, env as ProofEnv);
  return "switches to it";
}
const errorOf = async (res: Response): Promise<string> => (res.ok ? "accepted" : ((await res.json()) as { error: string }).error);
/**
 * A banner's question as the screen shows it (src/lib/voice/format.ts: its title, then its body), for what GET /api/voice
 * says now; accepted, the press is sent.
 */
function askFirst(seam: string, question: (s: VoiceStatus) => Promise<{ title: string; body: string }>, press: (env: ProofEnv) => Promise<Response>): ActionBinding["confirm"] {
  return {
    seam,
    step: async (answer, env) => {
      const q = await question((await (await env.request(`/api/voice?device=${DEVICE.id}`)).json()) as VoiceStatus);
      if (answer) {
        const res = await press(env);
        if (!res.ok) throw new Error(`the press after the question: ${res.status} ${await res.text()}`);
      }
      return { asked: `${q.title} ${q.body}`, sent: answer };
    },
  };
}
const format = () => import("../../../src/lib/voice/format");

const DELETE_MODEL: ActionBinding = {
  prepare: async () => void (await voiceHost()),
  press: (env) => env.request(`/api/voice/models/${ANOTHER_MODEL}`, { method: "DELETE" }),
  refusals: [{ what: "deleting the model in use", send: (env) => env.request(`/api/voice/models/${DEFAULT_MODEL}`, { method: "DELETE" }), error: "Switch to another model first." }],
  places: {
    voice: {
      seam: "server/voice/models.ts VoiceModels.delete: Use This Model on the model after it",
      arrange: async (env) => {
        await placeModel(ANOTHER_MODEL);
        await placeModel(DEFAULT_MODEL);
        await MODEL.save(DEFAULT_MODEL, env);
      },
      observe: (_h, env) => switchTo(ANOTHER_MODEL, env),
      before: "switches to it",
      after: notDownloaded(ANOTHER_MODEL),
    },
  },
  confirm: askFirst(
    "src/lib/voice/format.ts deleteModelQuestion (src/components/VoiceModels.tsx's banner, for the model's row) → DELETE /api/voice/models/:id on Delete",
    async (st) => (await format()).deleteModelQuestion(st.models.find((m) => m.id === ANOTHER_MODEL)!),
    (env) => env.request(`/api/voice/models/${ANOTHER_MODEL}`, { method: "DELETE" }),
  ),
};

const deviceQuery = `device=${DEVICE.id}&label=${encodeURIComponent(DEVICE.label)}`;
/** Record Sentence for each of `ns`, as the calibration's page uploads a clip. */
async function recordClips(env: Env, ns: number[]): Promise<void> {
  const { clip } = await import("../../voice/voice-devices-test-fixtures");
  for (const n of ns) {
    const res = await env.request(`/api/voice/calibration/clips/${n}?${deviceQuery}`, { method: "PUT", body: clip(n), headers: { "Content-Type": "audio/wav" } });
    if (!res.ok) throw new Error(`recording sentence ${n} was refused (${res.status}): ${await res.text()}`);
  }
}
/** The device as new: no settings, no clips (Forget, as Settings → Voice sends it). */
const forgotten = async (env: Env): Promise<void> => void (await env.request(`/api/voice/devices/${DEVICE.id}`, { method: "DELETE" }));
/** Find Best Settings pressed: refused in its words, or it runs to its end (what it saves is the device's). */
async function findBestRuns(env: Env): Promise<string> {
  const res = await env.request("/api/voice/calibration/run", json("POST", { device: DEVICE }));
  if (!res.ok) return errorOf(res);
  const run = await calibrated(env);
  return `runs: ${run.phase}`;
}
const NO_DEVICE = "A voice device id is required (?device=<id>).";

const FORGET_DEVICE: ActionBinding = {
  prepare: async () => void (await voiceHost()),
  press: (env) => env.request(`/api/voice/devices/${DEVICE.id}`, { method: "DELETE" }),
  refusals: [{ what: "a device id that isn't one", send: (env) => env.request("/api/voice/devices/not_a_device", { method: "DELETE" }), error: "That isn't a voice device id." }],
  places: {
    voice: {
      seam: "server/voice/calibration.ts Calibrator.forget: the device's next dictation's decoding fields",
      // A device with its clips and the settings its calibration saved.
      arrange: async (env) => {
        await forgotten(env);
        await recordClips(env, [1, 2, 3, 4]);
        await findBest(env);
      },
      observe: (_h, env) => decodedWith(env),
      before: FIELDS[WINNER],
      after: FIELDS.default,
    },
  },
  confirm: askFirst(
    "src/lib/voice/format.ts forgetDeviceQuestion (src/components/VoiceCalibration.tsx's banner, for the device's row: its label, \" (app)\" for the app) → DELETE /api/voice/devices/:id on Forget",
    async (st) => {
      const d = st.devices.find((x) => x.id === DEVICE.id);
      if (!d) throw new Error("the device isn't listed");
      return (await format()).forgetDeviceQuestion(d.label + (d.app ? " (app)" : ""));
    },
    (env) => env.request(`/api/voice/devices/${DEVICE.id}`, { method: "DELETE" }),
  ),
};

const DELETE_CLIPS: ActionBinding = {
  prepare: async () => void (await voiceHost()),
  press: (env) => env.request(`/api/voice/calibration/clips?${deviceQuery}`, { method: "DELETE" }),
  refusals: [{ what: "a press naming no device", send: (env) => env.request("/api/voice/calibration/clips", { method: "DELETE" }), error: NO_DEVICE }],
  places: {
    voice: {
      seam: "server/voice/calibration.ts Calibrator.deleteAll: Find Best Settings on the device after it",
      arrange: async (env) => {
        await forgotten(env);
        await recordClips(env, [1, 2, 3, 4]);
      },
      observe: (_h, env) => findBestRuns(env),
      before: "runs: done",
      after: "Calibration needs at least 4 clips; this device has 0.",
    },
  },
  confirm: askFirst(
    "src/lib/voice/format.ts deleteClipsQuestion (src/components/VoiceCalibration.tsx's banner, with the device's clips counted) → DELETE /api/voice/calibration/clips on Delete Clips",
    async (st) => (await format()).deleteClipsQuestion(st.calibration?.clips.length ?? 0),
    (env) => env.request(`/api/voice/calibration/clips?${deviceQuery}`, { method: "DELETE" }),
  ),
};

/** Record Sentence's upload of the fourth sentence, the one a calibration still needs. */
const RECORD_FOURTH = (env: ProofEnv) => recordClips(env, [4]).then(() => new Response(null, { status: 200 }), (e: Error) => new Response(JSON.stringify({ error: e.message }), { status: 400 }));
const CALIBRATE: ActionBinding = {
  prepare: async () => void (await voiceHost()),
  press: RECORD_FOURTH,
  refusals: [
    {
      what: "a sentence that isn't one",
      send: async (env) => env.request(`/api/voice/calibration/clips/99?${deviceQuery}`, { method: "PUT", body: (await import("../../voice/voice-devices-test-fixtures")).clip(4), headers: { "Content-Type": "audio/wav" } }),
      error: "There is no sentence 99.",
    },
  ],
  places: {
    voice: {
      seam: "server/voice/calibration.ts Calibrator.putClip: Find Best Settings on the device after it",
      arrange: async (env) => {
        await forgotten(env);
        await recordClips(env, [1, 2, 3]);
      },
      observe: (_h, env) => findBestRuns(env),
      before: "Calibration needs at least 4 clips; this device has 3.",
      after: "runs: done",
    },
  },
  parts: {
    record: { by: "press", route: "PUT /api/voice/calibration/clips/4", note: "Record Sentence: its upload is the press" },
    "record-again": { by: "press", route: "PUT /api/voice/calibration/clips/4", note: "Record Again uploads the sentence's clip again, on the same route" },
  },
};

const FIND_BEST: ActionBinding = {
  prepare: async () => void (await voiceHost()),
  // Pressed, and waited for as the screen waits (its run's progress, until it ends).
  press: async (env) => {
    const res = await env.request("/api/voice/calibration/run", json("POST", { device: DEVICE }));
    if (res.ok) await calibrated(env);
    return res;
  },
  refusals: [{ what: "a press naming no device", send: (env) => env.request("/api/voice/calibration/run", json("POST", {})), error: NO_DEVICE }],
  places: {
    voice: {
      seam: "server/voice/calibration.ts Calibrator.start: the device's next dictation's decoding fields",
      arrange: async (env) => {
        await forgotten(env);
        await recordClips(env, [1, 2, 3, 4]);
      },
      observe: (_h, env) => decodedWith(env),
      before: FIELDS.default,
      after: FIELDS[WINNER],
    },
  },
  parts: { stop: { pending: "Stop Calibration ends a run part way: needs a sweep held open (the in-process speech server answers at once)" } },
};

const TEST_MIC: ActionBinding = {
  prepare: async () => void (await voiceHost()),
  press: async (env) => env.request(`/api/voice/transcribe?device=${DEVICE.id}`, { method: "POST", body: await aClip(), headers: { "Content-Type": "audio/wav" } }),
  places: {
    voice: {
      seam: "server/voice/runtime.ts WhisperRuntime.transcribe: the recordings the host's speech server heard since",
      arrange: async () => (await voiceHost()).fake.requests.length,
      observe: async (h) => (await voiceHost()).fake.requests.slice(h as number).filter((r) => r.path === "/inference").length,
      before: 0,
      after: 1,
    },
  },
};

const UNINSTALL: ActionBinding = {
  prepare: async () => void (await voiceHost()),
  press: (env) => env.request("/api/voice", { method: "DELETE" }),
  places: {
    voice: {
      seam: "server/voice/service.ts VoiceService.uninstall: the voice folder and its install record go",
      arrange: async () => {
        const { paths, service } = await voiceHost();
        mkdirSync(paths.dir, { recursive: true });
        writeFileSync(paths.settingsFile, JSON.stringify({ version: 1, models: {}, devices: {} }));
        writeFileSync(
          paths.installFile,
          JSON.stringify({ version: 1, backend: "cpu", whisper: "whisper-server", binary: "models/ggml-large-v3-turbo-q5_0.bin", model: "ggml-large-v3-turbo-q5_0", sha256: "", cpu: false, selftestMs: 0, selftestText: "", installedAt: 1 }),
        );
        return { paths, service };
      },
      observe: async (handle) => {
        const { paths, service } = handle as { paths: Host["paths"]; service: Host["service"] };
        return { folder: existsSync(paths.dir), installRecord: service.installed() !== null, settings: existsSync(paths.settingsFile) };
      },
      before: { folder: true, installRecord: true, settings: true },
      after: { folder: false, installRecord: false, settings: false },
    },
  },
  confirm: {
    seam: "src/lib/voice-screen.tsx (the declaration's confirm template filled from the live status: the voice folder and its size, the models on disk) → DELETE /api/voice on Uninstall",
    step: async (answer, env) => {
      const st = (await (await env.request(`/api/voice?device=${DEVICE.id}&size=1`)).json()) as VoiceStatus;
      const kept = st.models.filter((m) => m.state === "ready" || m.state === "downloading" || m.state === "verifying" || m.state === "failed");
      const engine = kept.some((m) => m.engine === "transcribe") ? "transcribe.cpp, " : "";
      const modelsWord = `${engine}${kept.length === 1 ? "the model" : `${kept.length} models`}`;
      const folder = st.diskBytes !== undefined ? `The voice folder (${(await format()).diskSize(st.diskBytes)})` : "The voice folder";
      const asked = `Uninstall voice? ${folder} goes away: whisper.cpp, ${modelsWord}, the calibration clips, and the logs. System packages stay installed.`;
      if (answer) {
        const res = await env.request("/api/voice", { method: "DELETE" });
        if (!res.ok) throw new Error(`the press after the question: ${res.status} ${await res.text()}`);
      }
      return { asked, sent: answer };
    },
  },
  parts: { confirm: { by: "confirm", note: "Uninstall in the confirm group is the press the question ends in" } },
};

export const VOICE_BINDINGS = {
  "voice.model": MODEL,
  "voice.uninstall": UNINSTALL,
  "voice.device-settings": DEVICE_SETTINGS,
  "voice.delete-model": DELETE_MODEL,
  "voice.forget-device": FORGET_DEVICE,
  "voice.delete-clips": DELETE_CLIPS,
  "voice.calibrate": CALIBRATE,
  "voice.find-best": FIND_BEST,
  "voice.test-mic": TEST_MIC,
};
