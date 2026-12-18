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
import { mkdirSync, truncateSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { VoiceStatus } from "../../../shared/protocol";
import type { Route, SettingBinding } from "../engine.test.helper";
import type { fakeWhisper as FakeWhisper } from "../../voice/fake-whisper-test-fixtures";
import { catalogModel } from "../../voice/pins";

type Fake = ReturnType<typeof FakeWhisper>;
interface Host {
  fake: Fake;
  paths: ReturnType<typeof import("../../voice/install").voicePaths>;
}
let host: Host | null = null;
/** While set, a switch's self-test fails, heard as these words (a model that doesn't work on this host). */
let selfTestHears: string | null = null;

/** The host, made once: the server's one voice service on stand-ins, every model's file in place. */
async function voiceHost(): Promise<Host> {
  if (host) return host;
  const { VoiceService, setVoiceServiceForTests } = await import("../../voice/service");
  const { voicePaths, modelFileOf } = await import("../../voice/install");
  const { CATALOG, VAD_MODEL } = await import("../../voice/pins");
  const { fakeWhisper, FAKE } = await Promise.all([import("../../voice/fake-whisper-test-fixtures"), import("../../voice/voice-devices-test-fixtures")]).then(([a, b]) => ({ ...a, ...b }));
  const paths = voicePaths();
  mkdirSync(paths.models, { recursive: true });
  for (const m of [...CATALOG, VAD_MODEL]) {
    writeFileSync(modelFileOf(paths, m), "");
    truncateSync(modelFileOf(paths, m), m.bytes);
  }
  // The engines' programs as Sova finds stand-ins for them (only that they exist is read: the children are in-process).
  const transcribeBin = join(paths.dir, "fake-transcribe-host");
  writeFileSync(transcribeBin, "");
  Object.assign(process.env, { SOVA_VOICE_WHISPER_BIN: FAKE, SOVA_VOICE_WHISPER_GPU: "1", SOVA_VOICE_TRANSCRIBE_BIN: transcribeBin });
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
  return (host = { fake, paths });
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

export const VOICE_BINDINGS = { "voice.model": MODEL };
