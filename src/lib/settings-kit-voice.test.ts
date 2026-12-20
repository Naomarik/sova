// Run: pnpm test -- src/lib/settings-kit-voice.test.ts
// Settings → Voice on the Settings kit: the screen's one immediate form (src/lib/settings-forms/voice.ts), the live
// factory the screen and these tests share (src/lib/voice-screen.tsx: views, editors, the declared action bindings and
// every handler), and the page string-rendered by the kit's PageView. Every action is pressed through its real binding
// over a stand-in transport: the route, method, body, one question, and Cancel sending nothing are checked. Request
// counts are today's, read from the old code at a2524a6c6: VoiceSetup.tsx/VoiceModels.tsx/VoiceCalibration.tsx all read
// the status through status.ts watchVoice (on mount one GET /api/voice; jobRunning → every 1 s; idle → every 10 s), and
// each screen action is one POST/PUT/DELETE whose answer is adopted with no GET after it — except Uninstall and Delete
// Model, which answer {freed} and read the status once; a failed action reads the status once. voicePollMs is that
// watchVoice interval extracted unchanged (a2524a6c6 src/lib/voice/status.ts: jobRunning(status()) ? 1000 : 10_000). The model
// switch's route is the declared voice.model save (POST /api/voice/models/<id>/use), the form's fresh read before a
// save is the last status read (no GET).
// Time (R6): 0.5-1.3 s fresh on a quiet machine, 2.0-2.3 s under load 85: the screen's TSX compiled for Solid's SSR
// build (cached by content in .cache/settings-kit-ssr) and a few string renders; the stand-in routes are in-process.
import assert from "node:assert/strict";
import { fileURLToPath, pathToFileURL } from "node:url";
import { test } from "node:test";
import type { VoiceStatus } from "../../shared/protocol";
import type { ButtonBinding, ConfirmAnswer, Transport } from "../../shared/settings-kit";
import { PAGE } from "./settings-pages/voice";
import { VOICE_FORM, VOICE_READ_FAILED, makeVoiceForm, voiceStatusPort } from "./settings-forms/voice";
import { plainCells } from "./settings-kit/cells";
import { UNREACHABLE } from "./settings-kit/http";
import { diskSize, modelName } from "./voice/format";
import { findSettings } from "./settings/find-index";

const { compileSsr, loadR1Screen, textOf } = await import("./settings-kit/r1.test.helper");
const helperUrl = new URL("./settings-kit-r1-voice.test.helper.tsx", import.meta.url);
const graph = (await import(pathToFileURL(compileSsr(fileURLToPath(helperUrl))).href)) as {
  voiceScreen: (forms: readonly unknown[], t?: unknown, cells?: unknown, o?: Record<string, unknown>) => import("./voice-screen").VoiceState;
};
const screen = await loadR1Screen("voice", {
  component: helperUrl,
  words: "VOICE_WORDS",
  views: "VOICE_VIEWS",
  editors: "VOICE_EDITORS",
});
const { renderToString } = await import("solid-js/web");
const html = (forms: readonly unknown[], views = screen.views, editors = screen.editors, statusState: string = "ready"): string =>
  renderToString(
    (() =>
      screen.PageView({
        page: PAGE,
        forms,
        words: screen.words,
        views,
        editors,
        probe: (id: string) => (id === "voice.status" ? statusState : undefined),
      } as never)) as never,
  )
    .replace(/ data-hk="[^"]*"/g, "")
    .replace(/<!--[\s\S]*?-->/g, "");

const DEFAULT_MODEL = "ggml-large-v3-turbo-q5_0";
const OTHER_MODEL = "ggml-large-v3-turbo-q8_0";
const DEVICE = { id: "dev-00000001", label: "Linux · Chrome", app: false };
const DECODE = { beamSize: 1, temperatureInc: 0.2, prompt: "list" as const, vad: false, vadThreshold: 0.5, vadSpeechPadMs: 30 };

function baseStatus(over: Partial<VoiceStatus> = {}): VoiceStatus {
  return {
    state: "ready",
    platform: { os: "linux", arch: "x64" },
    gpu: { backend: "vulkan", device: "AMD Radeon" },
    cpuPrebuilt: false,
    runtime: { running: true, starting: false, crashedOut: false },
    model: { id: DEFAULT_MODEL, bytes: 574_000_000 },
    log: { seq: 0, lines: [] },
    models: [
      { id: DEFAULT_MODEL, label: "large-v3-turbo", quant: "q5_0", bytes: 574_000_000, languages: "multi", engine: "whisper", recommended: true, state: "ready", active: true, tunable: true, selftestMs: 1200 },
      { id: OTHER_MODEL, label: "large-v3-turbo", quant: "q8_0", bytes: 874_000_000, languages: "multi", engine: "whisper", state: "ready", active: false, tunable: true },
    ],
    activeModel: DEFAULT_MODEL,
    devices: [{ ...DEVICE, lastSeenAt: 1, calibrated: [] }, { id: "dev-other-0001", label: "iPhone", app: true, lastSeenAt: 1, calibrated: [DEFAULT_MODEL] }],
    diskBytes: 1_200_000_000,
    diskFree: 8_000_000_000,
    installed: { backend: "vulkan", device: "AMD Radeon", whisper: "whisper-server", model: DEFAULT_MODEL, selftestMs: 1200, selftestText: "ok", installedAt: 1 },
    device: { ...DEVICE, known: true, settings: DECODE, source: "default", canRevert: false },
    calibration: { sentences: [{ n: 1, text: "Read this." }], clips: [{ n: 1, sec: 1, at: 1 }], minClips: 4, scores: [] },
    ...over,
  };
}

interface Call {
  path: string;
  method: string;
  body: unknown;
  headers: Record<string, string>;
}
/** A stand-in transport: records every request and answers from `answer`. */
function standIn(answer: (path: string, init: RequestInit | undefined) => Response | Promise<Response>) {
  const calls: Call[] = [];
  const t: Transport = async (path, init) => {
    const headers: Record<string, string> = {};
    new Headers(init?.headers).forEach((v, k) => (headers[k] = v));
    calls.push({ path, method: init?.method ?? "GET", body: init?.body, headers });
    return answer(path, init);
  };
  return { calls, t };
}
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

test("the model list saves through voice.model's immediate form: one GET on open, no GET before the save, one POST use, the picked model read back", async () => {
  let status = baseStatus();
  const { calls, t } = standIn((path, init) => {
    if (path === "/api/voice" && (!init?.method || init.method === "GET")) return json(status);
    if (path === `/api/voice/models/${OTHER_MODEL}/use` && init?.method === "POST") {
      status = baseStatus({ activeModel: OTHER_MODEL, model: { id: OTHER_MODEL, bytes: 874_000_000 } });
      return json({ ...status, modelJob: { id: "j", model: OTHER_MODEL, kind: "switch", step: "switch", startedAt: 1, finishedAt: 2, outcome: "ok" } }, 202);
    }
    return new Response("no route", { status: 404 });
  });
  const port = {
    status: () => (calls.some((c) => c.path === "/api/voice") ? status : null),
    async readStatus() {
      const r = await t("/api/voice");
      return (await r.json()) as VoiceStatus;
    },
    adopt: (s: VoiceStatus) => {
      status = s;
    },
    waitJob: async () => status,
  };
  const form = makeVoiceForm(t, plainCells, port);
  await form.load();
  assert.equal(calls.length, 1, "open reads the status once");
  assert.deepEqual(calls[0], { path: "/api/voice", method: "GET", body: undefined, headers: {} });
  await form.load();
  assert.equal(calls.length, 1, "a sync over the read form sends nothing");
  const field = form.field("voice.model" as never) as unknown as { pick(v: string): void; value(): unknown; saved(): unknown; dirty(): boolean };
  field.pick(OTHER_MODEL);
  const out = await form.save();
  assert.equal(out.status, "saved");
  assert.equal(calls.length, 2, "the save sends one POST and no GET before it (the fresh read is the last status)");
  assert.deepEqual(calls[1], { path: `/api/voice/models/${OTHER_MODEL}/use`, method: "POST", body: undefined, headers: {} });
  assert.equal(field.saved(), OTHER_MODEL);
  assert.equal(field.dirty(), false);
});

test("the model choice refuses a value outside the six in its own words and sends nothing", async () => {
  const { calls, t } = standIn(() => json({}));
  const fresh = { values: { "voice.model": DEFAULT_MODEL, "voice.device-settings": {} } } as never;
  const answer = await VOICE_FORM.write(t, { "voice.model": "__not_a_model__", "voice.device-settings": {} } as never, fresh);
  assert.equal(answer.ok, false);
  if (!answer.ok) {
    assert.equal(answer.outcome, "refused");
    assert.equal(answer.setting, "voice.model");
    assert.equal(answer.message, "That isn't one of the speech models this host offers.");
  }
  assert.equal(calls.length, 0, "nothing was sent");
});

test("setup, maintenance and model-download actions send today's routes and bodies once; their answer is adopted with no GET", async () => {
  let status = baseStatus({ install: { id: "i", mode: "gpu", repair: false, steps: [], startedAt: 1 } });
  const adopted: VoiceStatus[] = [];
  const { calls, t } = standIn((path, init) => {
    if (path === "/api/voice/repair" && init?.method === "POST") return json(baseStatus());
    if (path === "/api/voice/install" && init?.method === "POST") return json(baseStatus({ state: "installing" }), 202);
    if (path === "/api/voice/install/cancel" && init?.method === "POST") return json(baseStatus({ state: "not-installed" }));
    if (path === `/api/voice/models/${OTHER_MODEL}/download` && init?.method === "POST") return json(baseStatus({ modelJob: { id: "d", model: OTHER_MODEL, kind: "download", step: "download", startedAt: 1 } }), 202);
    if (path === "/api/voice/models/cancel" && init?.method === "POST") return json(baseStatus());
    return new Response("no route", { status: 404 });
  });
  const form = makeVoiceForm(t, plainCells);
  await form.load().catch(() => {});
  calls.length = 0;
  const sc = graph.voiceScreen([form], t, plainCells, { status: () => status, adopt: (s: VoiceStatus) => adopted.push(s) });
  await sc.setup("gpu");
  assert.deepEqual(calls.at(-1), { path: "/api/voice/install", method: "POST", body: JSON.stringify({ backend: "gpu" }), headers: { "content-type": "application/json" } });
  await sc.setup("cpu");
  assert.equal(calls.at(-1)!.body, JSON.stringify({ backend: "cpu" }));
  status = baseStatus({ install: { id: "i", mode: "cpu", repair: false, steps: [], startedAt: 1 } });
  await sc.setup("resume");
  assert.equal(calls.at(-1)!.body, JSON.stringify({ backend: "cpu" }), "Check Again / Retry resume the job's own mode");
  await sc.cancelSetup();
  assert.deepEqual(calls.at(-1), { path: "/api/voice/install/cancel", method: "POST", body: undefined, headers: { "content-type": "application/json" } });
  await sc.repair();
  assert.deepEqual(calls.at(-1), { path: "/api/voice/repair", method: "POST", body: undefined, headers: { "content-type": "application/json" } });
  await sc.downloadModel(OTHER_MODEL);
  assert.deepEqual(calls.at(-1), { path: `/api/voice/models/${OTHER_MODEL}/download`, method: "POST", body: undefined, headers: { "content-type": "application/json" } });
  await sc.checkModelPackages(OTHER_MODEL);
  assert.equal(calls.at(-1)!.path, `/api/voice/models/${OTHER_MODEL}/download`, "Check Again asks for the same download");
  await sc.cancelDownload();
  assert.deepEqual(calls.at(-1), { path: "/api/voice/models/cancel", method: "POST", body: undefined, headers: { "content-type": "application/json" } });
  assert.equal(calls.filter((c) => c.method === "GET").length, 0, "a successful action adopts its answer and sends no GET");
  assert.ok(adopted.length >= 5, "each answer was adopted as the live status");
});

test("calibration's routes: Run, Stop, a clip upload, Use These Settings and Revert to Previous send today's request once and adopt the answer", async () => {
  const status = baseStatus();
  const { calls, t } = standIn((path, init) => {
    if (path.startsWith("/api/voice/calibration/run") && init?.method === "POST") return json(status, 202);
    if (path.startsWith("/api/voice/calibration/stop") && init?.method === "POST") return json(status);
    if (path.startsWith("/api/voice/calibration/clips/") && init?.method === "PUT") return json(status);
    if (path.startsWith("/api/voice/calibration/apply") && init?.method === "POST") return json(status);
    if (path.startsWith("/api/voice/calibration/revert") && init?.method === "POST") return json(status);
    return new Response("no route", { status: 404 });
  });
  const form = makeVoiceForm(t, plainCells);
  const adopted: VoiceStatus[] = [];
  const sc = graph.voiceScreen([form], t, plainCells, { status: () => status, adopt: (s: VoiceStatus) => adopted.push(s), device: () => DEVICE });
  const wav = new Uint8Array([1, 2, 3]);
  await sc.uploadClip(4, wav);
  assert.equal(calls.at(-1)!.path, `/api/voice/calibration/clips/4?device=${DEVICE.id}&label=${encodeURIComponent(DEVICE.label)}`);
  assert.equal(calls.at(-1)!.method, "PUT");
  assert.equal(calls.at(-1)!.headers["content-type"], "audio/wav");
  assert.equal(calls.at(-1)!.body, wav);
  calls.length = 0;
  await sc.runFindBest();
  assert.equal(calls.at(-1)!.path, `/api/voice/calibration/run?device=${DEVICE.id}`);
  assert.equal(calls.at(-1)!.method, "POST");
  assert.equal(calls.at(-1)!.body, JSON.stringify({ device: DEVICE }));
  await sc.stopFindBest();
  assert.equal(calls.at(-1)!.path, `/api/voice/calibration/stop?device=${DEVICE.id}`);
  await sc.applyRow("p=list b=1 t=0.2 v=0");
  assert.equal(calls.at(-1)!.path, `/api/voice/calibration/apply?device=${DEVICE.id}`);
  assert.equal(calls.at(-1)!.body, JSON.stringify({ device: DEVICE, key: "p=list b=1 t=0.2 v=0" }));
  await sc.revert();
  assert.equal(calls.at(-1)!.path, `/api/voice/calibration/revert?device=${DEVICE.id}`);
  assert.equal(calls.at(-1)!.body, JSON.stringify({ device: DEVICE }));
  assert.equal(sc.reverted(), true, "Revert to Previous shows Back to the previous settings.");
  assert.ok(adopted.length >= 4);
});

test("Test Microphone posts the clip to transcribe and keeps the transcript for Heard:", async () => {
  const { calls, t } = standIn((path, init) => {
    if (path.startsWith("/api/voice/transcribe") && init?.method === "POST") return json({ text: "Sova worktree type check", ms: 420, audioSec: 1 });
    return new Response("no route", { status: 404 });
  });
  const form = makeVoiceForm(t, plainCells);
  const sc = graph.voiceScreen([form], t, plainCells, { status: () => baseStatus(), device: () => DEVICE });
  const wav = new Uint8Array([4, 5]);
  const out = await sc.transcribe(wav);
  assert.equal(out.status, "saved");
  assert.equal(calls.length, 1);
  assert.equal(calls[0]!.path, `/api/voice/transcribe?device=${DEVICE.id}&label=${encodeURIComponent(DEVICE.label)}`);
  assert.equal(calls[0]!.method, "POST");
  assert.equal(calls[0]!.headers["content-type"], "audio/wav");
  assert.deepEqual(sc.transcript(), { text: "Sova worktree type check", ms: 420 });
});

test("the four confirms are Kit's own (65 + 101): today's filled question from the declaration's template, asked once, their own labels, Cancel sends nothing", async () => {
  const status = baseStatus({ diskBytes: 1_200_000_000 });
  const { calls, t } = standIn((path, init) => {
    if (path === "/api/voice" && init?.method === "DELETE") return json({ freed: 1000 });
    if (path === "/api/voice" && (!init?.method || init.method === "GET")) return json(status);
    if (path.startsWith("/api/voice/models/") && init?.method === "DELETE") return json({ freed: 1000 });
    if (path.startsWith("/api/voice/calibration/clips") && init?.method === "DELETE") return json(status);
    if (path.startsWith("/api/voice/devices/") && init?.method === "DELETE") return json(status);
    return new Response("no route", { status: 404 });
  });
  const form = makeVoiceForm(t, plainCells);
  const sc = graph.voiceScreen([form], t, plainCells, { status: () => status, device: () => DEVICE });
  const model = status.models.find((m) => m.id === OTHER_MODEL)!;
  const bindings: [string, ButtonBinding][] = [
    ["voice.uninstall", sc.actions["voice.uninstall"]!],
    ["voice.delete-model", sc.deleteModelAction(OTHER_MODEL)],
    ["voice.delete-clips", sc.actions["voice.delete-clips"]!],
    ["voice.forget-device", sc.forgetAction("dev-other-0001", "iPhone (app)")],
  ];
  const expected: Record<string, string> = {
    "voice.uninstall": "Uninstall voice? The voice folder (1.2 GB) goes away: whisper.cpp, 2 models, the calibration clips, and the logs. System packages stay installed.",
    "voice.delete-model": `Delete ${modelName(model)}? Its ${diskSize(model.bytes)} file goes away. Its calibration results stay, in case you download it again.`,
    "voice.delete-clips": "Delete this device's clips? Its 1 recorded sentence and their results go. Its saved settings stay.",
    "voice.forget-device": "Forget iPhone (app)? Its settings and calibration clips go. It dictates with the defaults until it's calibrated again.",
  };
  for (const [id, b] of bindings) {
    const asked: string[] = [];
    const out = await b.press((q) => {
      asked.push(typeof q === "string" ? q : q.join(" "));
      return Promise.resolve(false);
    });
    assert.equal(out.status, "skipped", `${id}: Cancel skips the run`);
    assert.equal(asked.length, 1, `${id}: asks once`);
    assert.equal(asked[0], expected[id], `${id}: today's filled question from the declaration's template`);
  }
  assert.equal(calls.length, 0, "Cancel sends nothing for any confirm");
  // The open confirm is the kit's own group: today's question once, its own yes and Cancel marks (own yes labels).
  const yesLabels: Record<string, string> = { "voice.uninstall": "Uninstall", "voice.delete-model": "Delete", "voice.delete-clips": "Delete Clips", "voice.forget-device": "Forget" };
  for (const [id, b] of bindings) {
    let answer: ((a: ConfirmAnswer) => void) | undefined;
    const pressed = b.press(
      () =>
        new Promise<ConfirmAnswer>((res) => {
          answer = res;
        }),
    );
    const shown = html([form]);
    assert.equal(textOf(shown).split(expected[id]!).length - 1, 1, `${id}: the filled question shows once`);
    assert.ok(shown.includes(`data-item="${id}#confirm"`), `${id}: kit's confirm group`);
    assert.ok(shown.includes(`data-item="${id}#now"`), `${id}: its own yes mark`);
    assert.ok(shown.includes(`data-item="${id}#cancel"`), `${id}: its cancel mark`);
    const group = shown.slice(shown.indexOf(`data-item="${id}#confirm"`));
    assert.ok(group.includes(`>${yesLabels[id]}</button>`), `${id}: its own yes label ${yesLabels[id]}`);
    answer!(false);
    await pressed;
  }
  assert.equal(calls.length, 0, "a Cancel in the open confirm sends nothing");
  // Confirming Delete Model on its row binding sends one DELETE and reads the status once after the answer.
  const b = sc.deleteModelAction(OTHER_MODEL);
  let answer!: (a: ConfirmAnswer) => void;
  const pressed = b.press(
    () =>
      new Promise<ConfirmAnswer>((res) => {
        answer = res;
      }),
  );
  assert.equal(html([form]).split("Delete large-v3-turbo · q8_0?").length - 1, 1, "the filled question shows once");
  answer({ yes: true, options: {} });
  await pressed;
  assert.deepEqual(
    calls.filter((c) => c.method === "DELETE").map((c) => c.path),
    [`/api/voice/models/${OTHER_MODEL}`],
    "one DELETE",
  );
  assert.equal(calls.filter((c) => c.path === "/api/voice" && c.method === "GET").length, 1, "Delete Model reads the status once after its answer");
  assert.equal(b.asking(), null, "the confirm closes after it lands");
});

test("Uninstall, Delete Model, Delete Clips and Forget send their one request and read the status as today", async () => {
  const status = baseStatus();
  const { calls, t } = standIn((path, init) => {
    if (path === "/api/voice" && init?.method === "DELETE") return json({ freed: 1000 });
    if (path === "/api/voice" && (!init?.method || init.method === "GET")) return json(status);
    if (path === `/api/voice/models/${OTHER_MODEL}` && init?.method === "DELETE") return json({ freed: 1000 });
    if (path.startsWith("/api/voice/calibration/clips") && init?.method === "DELETE") return json(status);
    if (path === "/api/voice/devices/dev-other-0001" && init?.method === "DELETE") return json(status);
    return new Response("no route", { status: 404 });
  });
  const form = makeVoiceForm(t, plainCells);
  const sc = graph.voiceScreen([form], t, plainCells, { status: () => status, device: () => DEVICE });
  await sc.deleteModel(OTHER_MODEL);
  assert.deepEqual(calls.filter((c) => c.method === "DELETE").map((c) => c.path), [`/api/voice/models/${OTHER_MODEL}`]);
  assert.deepEqual(calls.filter((c) => c.method === "GET").map((c) => c.path), ["/api/voice"], "Delete Model answers {freed} and refreshes the status once");
  calls.length = 0;
  await sc.deleteClips();
  assert.deepEqual(calls.map((c) => `${c.method} ${c.path}`), [`DELETE /api/voice/calibration/clips?device=${DEVICE.id}`]);
  calls.length = 0;
  await sc.forgetDevice("dev-other-0001", "iPhone (app)");
  assert.deepEqual(calls.map((c) => `${c.method} ${c.path}`), ["DELETE /api/voice/devices/dev-other-0001"]);
  calls.length = 0;
  await sc.uninstall();
  assert.deepEqual(calls.map((c) => `${c.method} ${c.path}`), ["DELETE /api/voice", "GET /api/voice"], "Uninstall answers {freed} and refreshes the status once");
});

test("a long job's progress is the host's, not the screen's: a download or a setup keeps showing after the screen is left and reopened", async () => {
  const jobStatus = baseStatus({
    models: baseStatus().models.map((m) => (m.id === OTHER_MODEL ? { ...m, state: "downloading" as const, progress: { done: 212_000_000, total: 874_000_000 } } : m)),
    modelJob: { id: "job-9", model: OTHER_MODEL, kind: "download", step: "download", progress: { done: 212_000_000, total: 874_000_000 }, startedAt: 1 },
  });
  const { t } = standIn(() => json(jobStatus));
  const form = makeVoiceForm(t, plainCells);
  const sc = graph.voiceScreen([form], t, plainCells, { status: () => jobStatus });
  assert.ok(textOf(html([form])).includes("Downloading"), "the running download shows its progress");
  sc.reset();
  assert.ok(textOf(html([form])).includes("Downloading"), "leaving clears temporary UI state only: the host's job still shows its progress");
  assert.ok(html([form]).includes("Cancel Download"));
  const setupStatus = baseStatus({
    state: "installing",
    installed: undefined,
    install: { id: "i-9", mode: "gpu", repair: false, steps: [{ id: "detect", state: "done" }, { id: "packages", state: "running", progress: { done: 43, total: 100, unit: "percent" } }], startedAt: 1 },
  });
  const form2 = makeVoiceForm(t, plainCells);
  const sc2 = graph.voiceScreen([form2], t, plainCells, { status: () => setupStatus });
  assert.ok(textOf(html([form2], screen.views, screen.editors, "installing")).includes("Setting up voice · step 2 of 2"), "a reopened screen shows the running setup's step");
  sc2.reset();
  assert.ok(textOf(html([form2], screen.views, screen.editors, "installing")).includes("Setting up voice · step 2 of 2"), "leaving does not cancel the setup");
});

test("temporary per-item state resets when the active model changes, when the screen is left and when it closes", async () => {
  let status = baseStatus();
  const { t } = standIn(() => json(status));
  const form = makeVoiceForm(t, plainCells);
  const sc = graph.voiceScreen([form], t, plainCells, { status: () => status, device: () => DEVICE });
  sc.sync();
  const uninstall = sc.actions["voice.uninstall"]!;
  const dirty = () => {
    sc.toggleLog();
    void uninstall.press(() => new Promise<never>(() => {}));
    sc.micSay("heard", "Heard: “x” (0.4 s)");
    sc.setCompareOpen("k");
    sc.setReverted(true);
    sc.openCalibration();
  };
  dirty();
  assert.equal(sc.logOpen(), true);
  assert.ok(uninstall.asking() !== null, "the kit confirm is open on its binding");
  assert.ok(sc.micResult() !== null);
  assert.equal(sc.compareOpen(), "k");
  assert.equal(sc.reverted(), true);
  assert.ok(sc.calOpen() !== null);
  sc.sync();
  assert.equal(sc.logOpen(), true, "an unchanged status keeps the state");
  assert.ok(uninstall.asking() !== null, "an unchanged status keeps the open confirm");
  status = baseStatus({ activeModel: OTHER_MODEL });
  sc.sync();
  assert.equal(sc.logOpen(), false, "a model change clears setLogOpen (resets the log's fold)");
  assert.equal(uninstall.asking(), null, "a model change calls clearActionConfirms (closes an open confirm)");
  assert.equal(sc.micResult(), null, "a model change clears micResult (setMicResult)");
  assert.equal(sc.compareOpen(), null, "a model change clears compareOpen (closes a compare row)");
  assert.equal(sc.reverted(), false, "a model change clears reverted (setReverted)");
  assert.equal(sc.calOpen(), null, "a model change clears calOpen (leaves the recording flow)");
  dirty();
  sc.reset();
  assert.equal(sc.logOpen(), false, "leaving clears setLogOpen (resets the log's fold)");
  assert.equal(uninstall.asking(), null, "leaving calls clearActionConfirms (closes an open confirm)");
  assert.equal(sc.micResult(), null, "leaving clears micResult (setMicResult)");
  assert.equal(sc.calOpen(), null, "leaving clears calOpen (leaves the recording flow)");
  assert.equal(sc.compareOpen(), null);
  assert.equal(sc.reverted(), false);
});

test("W3/W4: reset() clears action errors, the copied state and setupMode", async () => {
  const status = baseStatus();
  const installs: string[] = [];
  const { t } = standIn((path, init) => {
    if (path === "/api/voice" && (!init?.method || init.method === "GET")) return json(status);
    if (path === "/api/voice/repair" && init?.method === "POST") return json({ error: "Repair refused." }, 409);
    if (path === "/api/voice/install" && init?.method === "POST") {
      installs.push(String(init.body));
      return json(status);
    }
    return new Response("no route", { status: 404 });
  });
  const form = makeVoiceForm(t, plainCells);
  await form.load();
  let failCopy = false;
  const sc = graph.voiceScreen([form], t, plainCells, {
    status: () => status,
    device: () => DEVICE,
    copy: async () => {
      if (failCopy) throw new Error("no clipboard");
    },
  });
  await sc.repair();
  assert.equal(sc.actions["voice.repair"]!.error()?.message, "Repair refused.");
  sc.reset();
  assert.equal(sc.actions["voice.repair"]!.error(), null, "reset clears action errors");
  assert.equal(textOf(html([form])).includes("Repair refused."), false, "the cleared action error is gone from the screen");
  await sc.copySetupCommand("sudo apt-get install -y cmake");
  assert.equal(sc.copied(), "setup", "a copied command is marked");
  failCopy = true;
  await sc.copySetupCommand("sudo apt-get install -y cmake");
  assert.equal(sc.copyFailed(), "setup", "a failed copy is marked");
  sc.reset();
  assert.equal(sc.copied(), null, "reset clears copied (the copied mark)");
  assert.equal(sc.copyFailed(), null, "reset clears copyFailed (the copy failure)");
  await sc.setup("cpu");
  assert.deepEqual(installs.at(-1), JSON.stringify({ backend: "cpu" }), "setup(\"cpu\") chose the CPU mode");
  sc.reset();
  installs.length = 0;
  await sc.actions["voice.setup"]!.press(() => Promise.resolve(true));
  assert.deepEqual(installs, [JSON.stringify({ backend: "gpu" })], "reset clears setupMode (restores the default GPU setup mode)");
});

test("W4: reset() clears every other per-item field (targetModel, targetLabel, modelOp, findOp, transcript, mic, calibration, captures)", async () => {
  const status = baseStatus();
  const installs: string[] = [];
  const calls: string[] = [];
  const { t } = standIn((path, init) => {
    const method = init?.method ?? "GET";
    calls.push(`${method} ${path}`);
    if (path === "/api/voice" && method === "GET") return json(status);
    if (path === "/api/voice/models/cancel" && method === "POST") return json(status);
    if (path.startsWith("/api/voice/models/") && method === "DELETE") return json({ freed: 1 });
    if (path.startsWith("/api/voice/models/") && method === "POST") return json(status, 202);
    if (path === "/api/voice/install" && method === "POST") {
      installs.push(String(init!.body));
      return json(status);
    }
    if (path === "/api/voice/repair" && method === "POST") return json({ error: "Repair refused." }, 409);
    if (path.startsWith("/api/voice/calibration/stop") && method === "POST") return json(status);
    if (path.startsWith("/api/voice/calibration/run") && method === "POST") return json(status, 202);
    if (path.startsWith("/api/voice/devices/") && method === "DELETE") return json(status);
    if (path.startsWith("/api/voice/transcribe") && method === "POST") return json({ text: "Sova worktree", ms: 420 });
    return new Response("no route", { status: 404 });
  });
  const form = makeVoiceForm(t, plainCells);
  await form.load();
  let failCopy = false;

  // A stand-in microphone/AudioContext: resolves capture at once and lets the test drive a level batch and count stops.
  const g = globalThis as Record<string, unknown>;
  const saved = {
    window: Object.getOwnPropertyDescriptor(g, "window"),
    document: Object.getOwnPropertyDescriptor(g, "document"),
    navigator: Object.getOwnPropertyDescriptor(g, "navigator"),
  };
  const streams: { stops: number }[] = [];
  const processors: { onaudioprocess: ((e: unknown) => void) | null }[] = [];
  class FakeCtx {
    state = "running";
    sampleRate = 16000;
    destination = {};
    audioWorklet = undefined;
    resume() {
      return Promise.resolve();
    }
    close() {
      return Promise.resolve();
    }
    createMediaStreamSource() {
      return { connect() {} };
    }
    createGain() {
      return { gain: { value: 0 }, connect() {} };
    }
    createScriptProcessor() {
      const sp = { connect() {}, onaudioprocess: null as ((e: unknown) => void) | null };
      processors.push(sp);
      return sp;
    }
    addEventListener() {}
    removeEventListener() {}
  }
  g.window = { isSecureContext: true, AudioContext: FakeCtx, addEventListener() {}, removeEventListener() {} };
  g.document = { addEventListener() {}, removeEventListener() {}, visibilityState: "visible" };
  Object.defineProperty(g, "navigator", {
    configurable: true,
    writable: true,
    enumerable: true,
    value: {
      mediaDevices: {
        getUserMedia: async () => {
          const rec = { stops: 0 };
          streams.push(rec);
          const track = { addEventListener() {}, removeEventListener() {}, stop: () => void rec.stops++ };
          return { getTracks: () => [track], getAudioTracks: () => [track] };
        },
      },
    },
  });
  const settle = async (cond: () => boolean): Promise<void> => {
    for (let i = 0; i < 100 && !cond(); i++) await new Promise((r) => setTimeout(r, 2));
    assert.ok(cond(), "the stand-in capture started");
  };
  try {
    const sc = graph.voiceScreen([form], t, plainCells, {
      status: () => status,
      device: () => DEVICE,
      copy: async () => {
        if (failCopy) throw new Error("no clipboard");
      },
    });
    sc.sync();
    sc.toggleLog();
    await sc.copySetupCommand("sudo apt-get install -y cmake");
    failCopy = true;
    await sc.copySetupCommand("sudo apt-get install -y cmake");
    sc.setCompareOpen("k");
    sc.setReverted(true);
    sc.openCalibration();
    sc.calGo(3);
    await sc.stopFindBest();
    await sc.cancelDownload();
    await sc.setup("cpu");
    await sc.forgetDevice("dev-other-0001", "My Phone");
    await sc.deleteModel(OTHER_MODEL);
    await sc.transcribe(new Uint8Array([1, 2]));
    // Calibration capture: a level batch sets calLevel, then a line/second/phase are set; the mic capture starts after.
    sc.calPress();
    await settle(() => streams.length === 1 && processors.length === 1);
    processors[0]!.onaudioprocess!({ inputBuffer: { getChannelData: () => new Float32Array(2048).fill(0.5) } });
    sc.calSet("recording", "Didn't catch any speech. Record it again.", 5);
    sc.micPress();
    await settle(() => streams.length === 2 && processors.length === 2);
    sc.micSet("recording", 1);
    sc.micSay("heard", "Heard: “x” (0.4 s)");
    // The action error last: starting any action (the captures above) clears earlier action failures.
    await sc.repair();
    assert.equal(sc.logOpen(), true);
    assert.equal(sc.copied(), "setup");
    assert.equal(sc.copyFailed(), "setup");
    assert.equal(sc.compareOpen(), "k");
    assert.equal(sc.reverted(), true);
    assert.equal(sc.calOpen(), 0);
    assert.equal(sc.calIndex(), 3);
    assert.equal(sc.calPhase(), "recording");
    assert.equal(sc.calSec(), 5);
    assert.ok(sc.calLevel() > 0, "the level batch set calLevel");
    assert.equal(sc.calLine(), "Didn't catch any speech. Record it again.");
    assert.equal(sc.micPhase(), "recording");
    assert.equal(sc.micLeft(), 1);
    assert.ok(sc.micResult() !== null);
    assert.equal(sc.transcript()?.text, "Sova worktree");
    assert.equal(sc.actions["voice.repair"]!.error()?.message, "Repair refused.");
    sc.reset();
    // The state getters first (each assertion names its setter).
    assert.equal(sc.logOpen(), false, "reset clears logOpen");
    assert.equal(sc.copied(), null, "reset clears copied");
    assert.equal(sc.copyFailed(), null, "reset clears copyFailed");
    assert.equal(sc.actions["voice.repair"]!.error(), null, "reset clears the action error");
    assert.equal(sc.transcript(), null, "reset clears lastTranscript");
    assert.equal(sc.micPhase(), "idle", "reset clears micPhase (setMicPhase)");
    assert.equal(sc.micLeft(), 3, "reset clears micLeft (setMicLeft)");
    assert.equal(sc.micResult(), null, "reset clears micResult");
    assert.equal(sc.calOpen(), null, "reset clears calOpen");
    assert.equal(sc.calIndex(), 0, "reset clears calIndex");
    assert.equal(sc.calPhase(), "idle", "reset clears calPhase (setCalPhase)");
    assert.equal(sc.calSec(), 0, "reset clears calSec");
    assert.equal(sc.calLevel(), 0, "reset clears calLevel");
    assert.equal(sc.calLine(), null, "reset clears calLine");
    assert.equal(sc.compareOpen(), null, "reset clears compareOpen");
    assert.equal(sc.reverted(), false, "reset clears reverted");
    assert.equal(streams[0]?.stops, 1, "reset drops the calibration capture (dropCal)");
    assert.equal(streams[1]?.stops, 1, "reset drops the microphone capture (dropMic)");
    // targetModel: the Delete Model confirm names no model, falling back to "the model" with an empty size.
    let deleteAsked: string | null = null;
    const deleted = await sc.actions["voice.delete-model"]!.press((q) => {
      deleteAsked = typeof q === "string" ? q : q.join(" ");
      return Promise.resolve(false);
    });
    assert.equal(deleted.status, "skipped");
    assert.equal(deleteAsked, "Delete the model? Its 0 MB file goes away. Its calibration results stay, in case you download it again.", "reset clears targetModel");
    // targetLabel: the Forget confirm falls back to the empty label, naming no device.
    let asked: string | null = null;
    const forgotten = await sc.actions["voice.forget-device"]!.press((q) => {
      asked = typeof q === "string" ? q : q.join(" ");
      return Promise.resolve(false);
    });
    assert.equal(forgotten.status, "skipped");
    assert.equal(asked, "Forget ? Its settings and calibration clips go. It dictates with the defaults until it's calibrated again.", "reset clears targetLabel");
    // modelOp: after choosing a model again, the default download op runs (not the cancelled op).
    await sc.deleteModel(OTHER_MODEL);
    const dl = await sc.actions["voice.download-model"]!.press(() => Promise.resolve(true));
    assert.equal(dl.status, "saved");
    assert.equal(calls.at(-1), `POST /api/voice/models/${OTHER_MODEL}/download`, "reset clears modelOp: the default download op runs, not cancel");
    // findOp: the default run op posts to the run route, not stop.
    const fb = await sc.actions["voice.find-best"]!.press(() => Promise.resolve(true));
    assert.equal(fb.status, "saved");
    assert.equal(calls.at(-1), `POST /api/voice/calibration/run?device=${DEVICE.id}`, "reset clears findOp: the run op posts to run, not stop");
    // setupMode: the next default Setup press sends the GPU mode, not the CPU mode chosen before.
    await sc.actions["voice.setup"]!.press(() => Promise.resolve(true));
    assert.equal(installs.at(-1), JSON.stringify({ backend: "gpu" }), "reset clears setupMode: the default GPU mode is used");
    // clipUpload and pendingClip are cleared: with no clip kept, Test Microphone and Calibrate refuse and write nothing.
    const beforeClipPresses = calls.length;
    assert.equal((await sc.actions["voice.test-mic"]!.press(() => Promise.resolve(true))).status, "refused");
    assert.equal((await sc.actions["voice.calibrate"]!.press(() => Promise.resolve(true))).status, "refused");
    assert.deepEqual(
      calls.slice(beforeClipPresses).filter((c) => c.startsWith("POST /api/voice/transcribe") || c.startsWith("PUT /api/voice/calibration/clips/")),
      [],
      "no pending clip is transcribed or uploaded after a reset",
    );
  } finally {
    for (const [k, d] of Object.entries(saved)) {
      if (d) Object.defineProperty(g, k, d);
      else delete g[k];
    }
  }
});

test("a failed action says That didn't work. and its reason, survives a re-read, and a visit's end clears it", async () => {
  let fail = true;
  const status = baseStatus();
  const { calls, t } = standIn((path, init) => {
    if (path === "/api/voice" && (!init?.method || init.method === "GET")) return json(status);
    if (path === "/api/voice/repair" && init?.method === "POST") return json({ error: "A model download or switch is running. Cancel it first." }, fail ? 409 : 200);
    return new Response("no route", { status: 404 });
  });
  const { createForm } = await import("./settings-kit/form");
  const form = createForm(VOICE_FORM, t, plainCells);
  await form.load();
  const sc = graph.voiceScreen([form], t, plainCells, { status: () => status });
  await sc.repair();
  assert.equal(sc.actions["voice.repair"]!.error()?.message, "A model download or switch is running. Cancel it first.");
  const before = html([form]);
  assert.ok(textOf(before).includes("That didn't work."));
  assert.ok(textOf(before).includes("A model download or switch is running. Cancel it first."));
  // A re-read (a successful load, as a poll or Try Again does) leaves the action's reason standing.
  const gets = calls.filter((c) => c.method === "GET").length;
  await form.load();
  assert.equal(calls.filter((c) => c.method === "GET").length, gets + 1);
  assert.ok(textOf(html([form])).includes("A model download or switch is running. Cancel it first."), "the reason survives a re-read");
  fail = false;
  (graph as unknown as { endVisit: (f: unknown[], actions: unknown[]) => void }).endVisit([form], sc.allActions());
  assert.equal(sc.actions["voice.repair"]!.error(), null, "leaving clears the action's error");
  assert.equal(textOf(html([form])).includes("That didn't work."), false);
});

test("a failed read says the screen's own words, never the server's text; Try Again reads again", async () => {
  let fail = true;
  const status = baseStatus();
  const { calls, t } = standIn((path, init) => {
    if (path === "/api/voice" && (!init?.method || init.method === "GET")) return fail ? json({ error: "EACCES: permission denied, open '/secret/voice.json'" }, 500) : json(status);
    return new Response("no route", { status: 404 });
  });
  const form = makeVoiceForm(t, plainCells);
  await form.load();
  assert.equal(form.loaded(), false);
  assert.equal(form.loadError(), VOICE_READ_FAILED);
  assert.equal(form.loadError(), "Sova couldn't read the voice status right now.");
  assert.ok(!form.loadError()!.includes("EACCES"));
  const sc = graph.voiceScreen([form], t, plainCells, { status: () => null });
  const out = html([form]);
  const text = textOf(out);
  assert.ok(text.includes("Couldn't read the voice status."), "today's banner title");
  assert.equal(out.split("Try Again").length - 1, 1, "one Try Again");
  assert.ok(!out.includes("EACCES"), "the server's text is never drawn");
  fail = false;
  screen.tryAgain(form)();
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(calls.filter((c) => c.method === "GET").length, 2, "Try Again reads again");
  assert.equal(form.loadError(), null);
  assert.equal(form.loaded(), true);
  assert.ok(sc.ready() === false);
});

test("a network failure reads as The Sova server isn't reachable.", async () => {
  const t: Transport = async () => {
    throw new TypeError("Failed to fetch");
  };
  const form = makeVoiceForm(t, plainCells);
  await form.load();
  assert.equal(form.loadError(), UNREACHABLE);
});

test("request counts and polling are today's (old status.ts watchVoice at a2524a6c6: jobRunning ? 1000 : 10_000; old VoiceSetup/VoiceModels/VoiceCalibration: on open one GET /api/voice, each action one request): one status GET on open, 1 s while a job runs, 10 s idle", async () => {
  const { voicePollMs, jobRunning, waitVoiceJob, voiceStatus, adoptVoice } = await import("./voice/status");
  const ready = baseStatus();
  assert.equal(voicePollMs(ready), 10_000, "idle: every 10 s");
  assert.equal(voicePollMs(baseStatus({ state: "installing" })), 1000, "setup: every 1 s");
  assert.equal(voicePollMs(baseStatus({ modelJob: { id: "j", model: OTHER_MODEL, kind: "download", step: "download", startedAt: 1 } })), 1000, "model job: every 1 s");
  assert.equal(voicePollMs(baseStatus({ sweep: { device: DEVICE.id, deviceLabel: DEVICE.label, model: DEFAULT_MODEL } })), 1000, "calibration sweep: every 1 s");
  assert.equal(voicePollMs(baseStatus({ calibration: { sentences: [], clips: [], minClips: 4, scores: [], run: { id: "r", model: DEFAULT_MODEL, engine: "whisper", grid: "full", phase: "running", progress: { setting: 1, settings: 12, clip: 1, clips: 4, done: 1, total: 48, pausedForDictation: false }, rows: [], startedAt: 1 } } })), 1000);
  assert.equal(jobRunning(ready), false);
  // Wait for a model switch to end: the status module settles when a poll says the job ended.
  adoptVoice(baseStatus({ modelJob: { id: "j", model: OTHER_MODEL, kind: "switch", step: "selftest", startedAt: 1 } }));
  const waited = waitVoiceJob(OTHER_MODEL);
  assert.ok(voiceStatus()!.modelJob && !voiceStatus()!.modelJob!.outcome);
  adoptVoice(baseStatus({ activeModel: OTHER_MODEL, modelJob: { id: "j", model: OTHER_MODEL, kind: "switch", step: "switch", startedAt: 1, finishedAt: 2, outcome: "ok" } }));
  assert.equal((await waited)?.activeModel, OTHER_MODEL);
});

test("Kit 115: the page's conditions show one face — Setup while Voice is not Ready (or unread), the ready tools only when Ready", async () => {
  const { t } = standIn(() => json({}));
  const form = makeVoiceForm(t, plainCells);
  graph.voiceScreen([form], t, plainCells, { status: () => null });
  const draw = (state: unknown) =>
    renderToString(
      (() =>
        screen.PageView({
          page: PAGE,
          forms: [form],
          words: screen.words,
          views: screen.views,
          editors: screen.editors,
          probe: (id: string) => (id === "voice.status" ? (state ?? "not-installed") : undefined),
        } as never)) as never,
    )
      .replace(/ data-hk="[^"]*"/g, "")
      .replace(/<!--[\s\S]*?-->/g, "");
  const readySections = ["engine", "models", "this-device", "other-devices", "maintenance"];
  for (const st of ["unsupported", "not-installed", "needs-packages", "installing", "failed"]) {
    const out = draw(st);
    assert.ok(out.includes('data-item="frame:voice#section-setup"'), `${st}: Setup is drawn`);
    for (const id of readySections) assert.ok(!out.includes(`data-item="frame:voice#section-${id}"`), `${st}: the ready section ${id} is hidden`);
  }
  const ready = draw("ready");
  assert.ok(ready.includes('data-item="frame:voice#section-setup"') === false, "ready: Setup is hidden");
  for (const id of readySections) assert.ok(ready.includes(`data-item="frame:voice#section-${id}"`), `ready: the ready section ${id} is drawn`);
  // A status the probe hasn't answered (unread) draws Setup, as the face did.
  const unread = draw(undefined);
  assert.ok(unread.includes('data-item="frame:voice#section-setup"'), "unread: Setup is drawn");
  for (const id of readySections) assert.ok(!unread.includes(`data-item="frame:voice#section-${id}"`), `unread: the ready section ${id} is hidden`);
});

test("Kit 115: Find a setting hides the inactive face — Setup only while Voice is not Ready, the ready sections only when it is", () => {
  const facts = (state: string) => ({ values: { "voice.status": state }, holds: {} });
  for (const st of ["unsupported", "not-installed", "needs-packages", "installing", "failed"]) {
    assert.deepEqual(findSettings("Engine on this host", facts(st)).filter((e) => e.screen === "voice"), [], `${st}: no ready-face hit in Find a setting`);
    assert.ok(findSettings("Setup", facts(st)).some((e) => e.screen === "voice" && e.kind === "section" && e.section === "setup"), `${st}: the Setup section is found`);
  }
  assert.ok(findSettings("Engine on this host", facts("ready")).some((e) => e.screen === "voice" && e.kind === "section" && e.section === "engine"), "ready: the Engine on this host section is found");
  assert.deepEqual(findSettings("Setup", facts("ready")).filter((e) => e.screen === "voice" && e.section === "setup"), [], "ready: no Setup-section hit in Find a setting");
  // Unknown facts hold nothing: neither face is offered.
  assert.deepEqual(findSettings("Engine on this host", { values: {}, holds: {} }).filter((e) => e.screen === "voice" && e.section === "engine"), [], "unknown status: no ready-face hit");
  assert.deepEqual(findSettings("Setup", { values: {}, holds: {} }).filter((e) => e.screen === "voice" && e.section === "setup"), [], "unknown status: no Setup hit");
});

test("Kit 120: Use This Model is the kit's part-pick button (data-part-pick voice.model), marked voice.model#choose and named by the page's editor copy word", async () => {
  const status = baseStatus();
  const { t } = standIn((path, init) => {
    if (path === "/api/voice" && (!init?.method || init.method === "GET")) return json(status);
    return new Response("no route", { status: 404 });
  });
  const form = makeVoiceForm(t, plainCells, {
    status: () => status,
    async readStatus() {
      return status;
    },
    adopt: () => {},
    waitJob: async () => status,
  });
  await form.load();
  graph.voiceScreen([form], t, plainCells, { status: () => status });
  const out = html([form]);
  const btn = /<button\b[^>]*data-part-pick="voice\.model"[^>]*>Use This Model<\/button>/.exec(out);
  assert.ok(btn, "Use This Model is drawn as PartPickButton (data-part-pick=\"voice.model\")");
  assert.ok(/\sdata-item="voice\.model#choose"/.test(btn![0]), "the parity mark voice.model#choose is on the button");
  const editors = PAGE.sections.flatMap((s) => s.items as readonly unknown[]).filter((it): it is { editor: string; copy?: Record<string, string> } => typeof it === "object" && it !== null && "editor" in it);
  const models = editors.find((it) => it.editor === "models");
  assert.equal(models?.copy?.choose, "Use This Model", "the page gives the part-pick button its plain-data copy word (R1)");
});

test("Kit 121: Use These Settings and Revert to Previous are declared parts of voice.device-settings drawn as Kit ButtonRows (row root marks, declaration labels) over createActionPart bindings", async () => {
  const status = baseStatus({
    device: { ...DEVICE, known: true, settings: DECODE, source: "calibrated", canRevert: true },
    calibration: {
      sentences: [{ n: 1, text: "Read this." }],
      clips: [{ n: 1, sec: 1, at: 1 }, { n: 2, sec: 1, at: 2 }, { n: 3, sec: 1, at: 3 }, { n: 4, sec: 1, at: 4 }],
      minClips: 4,
      scores: [],
      run: {
        id: "run-1",
        model: DEFAULT_MODEL,
        engine: "whisper",
        grid: "full",
        phase: "done",
        progress: { setting: 12, settings: 12, clip: 4, clips: 4, done: 48, total: 48, pausedForDictation: false },
        rows: [{ key: "p=list b=1 t=0.2 v=0", settings: DECODE, wer: 0.05, errors: 2, words: 40, jargonHits: 1, jargonTotal: 1, medianMs: 430, scored: 4, current: false, applied: false, clips: [] }],
        best: "p=list b=1 t=0.2 v=0",
        applied: "p=list b=1 t=0.2 v=0",
        startedAt: 1,
        finishedAt: 2,
      },
    },
  });
  const { t } = standIn((path, init) => {
    if (path === "/api/voice" && (!init?.method || init.method === "GET")) return json(status);
    return new Response("no route", { status: 404 });
  });
  const form = makeVoiceForm(t, plainCells, { status: () => status, async readStatus() { return status; }, adopt: () => {}, waitJob: async () => status });
  await form.load();
  const sc = graph.voiceScreen([form], t, plainCells, { status: () => status, device: () => DEVICE });
  for (const id of ["voice.device-settings#entry", "voice.device-settings#revert"]) {
    const b = sc.actions[id];
    assert.ok(b, `${id} is in the actions map R1 reads`);
    assert.equal(b!.decl.id, id);
  }
  const out = html([form]);
  assert.match(out, /<div[^>]*class="[^"]*row-button[^"]*"[^>]*data-row="voice\.device-settings#entry"[^>]*>[\s\S]*?<button[^>]*>Use These Settings<\/button>/, "Use These Settings is a Kit ButtonRow carrying voice.device-settings#entry on its root");
  assert.match(out, /<div[^>]*class="[^"]*row-button[^"]*"[^>]*data-row="voice\.device-settings#revert"[^>]*>[\s\S]*?<button[^>]*>[\s\S]*?Revert to Previous<\/button>/, "Revert to Previous is a Kit ButtonRow carrying voice.device-settings#revert on its root");
  // Kit 139: today's look through the Kit's plain-data props (the undo icon small; Use These Settings button-sm).
  const entryRow = /data-item="voice\.device-settings#entry"[^>]*>[\s\S]*?<\/div>/.exec(out)?.[0] ?? "";
  const entryBtn = /<button\b[^>]*>/.exec(entryRow)?.[0] ?? "";
  assert.match(entryBtn, /class="[^"]*\bbutton-sm\b/, "Use These Settings keeps today's small look (button-sm)");
  const revertRow = /data-item="voice\.device-settings#revert"[^>]*>[\s\S]*?<\/div>/.exec(out)?.[0] ?? "";
  const revertBtn = /<button\b[^>]*>[\s\S]*?<\/button>/.exec(revertRow)?.[0] ?? "";
  assert.match(revertBtn, /<span class="icon icon-sm"[^>]*aria-hidden="true"><\/span>[\s\S]*Revert to Previous/, "Revert to Previous keeps today's small undo icon before its label");
  assert.match(revertBtn, /\/icons\/undo\.svg/, "the undo icon is the undo one");
});

test("Kit 121: a failed Use These Settings or Revert to Previous sets the part binding's error: That didn't work. and its reason show, survive a re-read, and a visit's end clears them", async () => {
  const status = baseStatus({ device: { ...DEVICE, known: true, settings: DECODE, source: "calibrated", canRevert: true } });
  const { t } = standIn((path, init) => {
    if (path === "/api/voice" && (!init?.method || init.method === "GET")) return json(status);
    if (path.includes("/api/voice/calibration/apply") || path.includes("/api/voice/calibration/revert")) return json({ error: "The host is busy calibrating." }, 409);
    return new Response("no route", { status: 404 });
  });
  const form = makeVoiceForm(t, plainCells, { status: () => status, async readStatus() { return status; }, adopt: () => {}, waitJob: async () => status });
  await form.load();
  const sc = graph.voiceScreen([form], t, plainCells, { status: () => status, device: () => DEVICE });
  await sc.applyRow("p=list b=1 t=0.2 v=0");
  assert.equal(sc.actions["voice.device-settings#entry"]!.error()?.message, "The host is busy calibrating.");
  let out = html([form]);
  assert.ok(textOf(out).includes("That didn't work.") && textOf(out).includes("The host is busy calibrating."), "the apply failure is the screen's action error");
  await form.load();
  assert.equal(sc.actions["voice.device-settings#entry"]!.error()?.message, "The host is busy calibrating.", "survives a re-read");
  out = html([form]);
  assert.ok(textOf(out).includes("The host is busy calibrating."));
  await sc.revert();
  assert.equal(sc.actions["voice.device-settings#revert"]!.error()?.message, "The host is busy calibrating.");
  (graph as unknown as { endVisit: (f: unknown[], actions: unknown[]) => void }).endVisit([form], sc.allActions());
  assert.equal(sc.actions["voice.device-settings#entry"]!.error(), null, "leaving clears the part's error");
  assert.equal(sc.actions["voice.device-settings#revert"]!.error(), null, "leaving clears the part's error");
});

test("B2: a failed action re-reads the status exactly once (Repair 409: one POST and one GET, its reason kept)", async () => {
  const status = baseStatus();
  const { calls, t } = standIn((path, init) => {
    if (path === "/api/voice" && (!init?.method || init.method === "GET")) return json(status);
    if (path === "/api/voice/repair" && init?.method === "POST") return json({ error: "A model download or switch is running. Cancel it first." }, 409);
    return new Response("no route", { status: 404 });
  });
  const form = makeVoiceForm(t, plainCells);
  await form.load();
  const sc = graph.voiceScreen([form], t, plainCells, { status: () => status });
  const before = calls.length;
  await sc.repair();
  assert.deepEqual(
    calls.slice(before).map((c) => `${c.method} ${c.path}`),
    ["POST /api/voice/repair", "GET /api/voice"],
    "a failed action sends its one POST and one status GET as today",
  );
  assert.equal(sc.actions["voice.repair"]!.error()?.message, "A model download or switch is running. Cancel it first.");
  assert.ok(textOf(html([form])).includes("A model download or switch is running. Cancel it first."));
});

test("B2: a refused Use This Model (409 on the use POST) re-reads the status exactly once, and its reason stays", async () => {
  let status = baseStatus();
  const reason = "A model switch is running.";
  const { calls, t } = standIn((path, init) => {
    if (path === "/api/voice" && (!init?.method || init.method === "GET")) return json(status);
    if (path === `/api/voice/models/${OTHER_MODEL}/use` && init?.method === "POST") return json({ error: reason }, 409);
    return new Response("no route", { status: 404 });
  });
  const port = voiceStatusPort({
    status: () => ({ ...status }),
    error: () => null,
    async refresh() {
      const r = await t("/api/voice");
      status = (await r.json()) as VoiceStatus;
      return status;
    },
    adopt: (s: VoiceStatus) => {
      status = s;
    },
    waitJob: async () => status,
  });
  const form = makeVoiceForm(t, plainCells, port);
  await form.load();
  calls.length = 0;
  const sc = graph.voiceScreen([form], t, plainCells, { status: () => status, device: () => DEVICE });
  const field = form.field("voice.model" as never) as unknown as { pick(v: string): void };
  field.pick(OTHER_MODEL);
  const outSave = await form.save();
  assert.equal(outSave.status, "refused");
  assert.deepEqual(
    calls.map((c) => `${c.method} ${c.path}`),
    [`POST /api/voice/models/${OTHER_MODEL}/use`, "GET /api/voice"],
    "one use POST, then one status GET after the refusal, as today's failed action",
  );
  const out = html([form]);
  const text = textOf(out);
  assert.ok(text.includes("That didn't work."), "the refusal keeps today's banner title");
  assert.equal(text.split(reason).length - 1, 1, "the reason appears exactly once after the re-read");
  assert.ok(out.includes('data-item="voice.status#action-error"'), "drawn in the action-error banner");
  assert.ok(sc.ready());
});

test("B3: a running ButtonRow is aria-disabled and busy (never natively disabled), so focus stays on its button", async () => {
  const status = baseStatus();
  let release!: () => void;
  const held = new Promise<void>((r) => (release = r));
  const { t } = standIn(async (path, init) => {
    if (path === "/api/voice" && (!init?.method || init.method === "GET")) return json(status);
    if (path === "/api/voice/repair" && init?.method === "POST") {
      await held;
      return json({ error: "Repair refused." }, 409);
    }
    return new Response("no route", { status: 404 });
  });
  const form = makeVoiceForm(t, plainCells);
  await form.load();
  const sc = graph.voiceScreen([form], t, plainCells, { status: () => status });
  const running = sc.actions["voice.repair"]!.press(() => Promise.resolve(true));
  const out = html([form]);
  const btn = [...out.matchAll(/<button\b[^>]*>[\s\S]*?<\/button>/g)].map((m) => m[0]).find((s) => />Repair</.test(s));
  assert.ok(btn, "the Repair ButtonRow is drawn while it runs");
  const tag = /^<button\b[^>]*>/.exec(btn!)![0];
  assert.match(tag, /\saria-disabled="true"/, "its own run is aria-disabled (focus kept)");
  assert.match(tag, /\saria-busy="true"/, "its own run is busy");
  assert.doesNotMatch(tag, /\sdisabled(?:=""|\s|>)/, "never natively disabled while it runs");
  release();
  await running;
});

test("B4: starting another action clears the previous failure, and two failures name the latest reason", async () => {
  const status = baseStatus();
  let release!: () => void;
  const held = new Promise<void>((r) => (release = r));
  const { t } = standIn(async (path, init) => {
    if (path === "/api/voice" && (!init?.method || init.method === "GET")) return json(status);
    if (path === "/api/voice/repair" && init?.method === "POST") return json({ error: "Repair refused: download running." }, 409);
    if (path === "/api/voice/install" && init?.method === "POST") {
      await held;
      return json({ error: "Setup refused: packages missing." }, 409);
    }
    return new Response("no route", { status: 404 });
  });
  const form = makeVoiceForm(t, plainCells);
  await form.load();
  const sc = graph.voiceScreen([form], t, plainCells, { status: () => status });
  await sc.repair();
  assert.equal(sc.actions["voice.repair"]!.error()?.message, "Repair refused: download running.");
  const before = textOf(html([form]));
  assert.ok(before.includes("Repair refused: download running."));
  // Action B starts (held); action A's failure is gone at once.
  const b = sc.actions["voice.setup"]!.press(() => Promise.resolve(true));
  assert.equal(sc.actions["voice.repair"]!.error(), null, "starting another action clears the old failure");
  assert.equal(textOf(html([form])).includes("Repair refused: download running."), false, "the old reason is gone from the screen");
  release();
  await b;
  assert.equal(sc.actions["voice.setup"]!.error()?.message, "Setup refused: packages missing.");
  const after = textOf(html([form]));
  assert.ok(after.includes("That didn't work."));
  assert.ok(after.includes("Setup refused: packages missing."));
  assert.equal(after.includes("Repair refused: download running."), false, "two failures name only the latest reason");
});

test("B5: a refused Use This Model (409) shows That didn't work. and its reason exactly once", async () => {
  const status = baseStatus();
  const reason = "A model switch is running.";
  const { t } = standIn((path, init) => {
    if (path === "/api/voice" && (!init?.method || init.method === "GET")) return json(status);
    if (path === `/api/voice/models/${OTHER_MODEL}/use` && init?.method === "POST") return json({ error: reason }, 409);
    return new Response("no route", { status: 404 });
  });
  const form = makeVoiceForm(t, plainCells, {
    status: () => status,
    async readStatus() {
      return status;
    },
    adopt: () => {},
    waitJob: async () => status,
  });
  await form.load();
  const sc = graph.voiceScreen([form], t, plainCells, { status: () => status, device: () => DEVICE });
  const field = form.field("voice.model" as never) as unknown as { pick(v: string): void };
  field.pick(OTHER_MODEL);
  const outSave = await form.save();
  assert.equal(outSave.status, "refused");
  const out = html([form]);
  const text = textOf(out);
  assert.ok(text.includes("That didn't work."), "the refused press keeps today's action-error banner title");
  assert.equal(text.split(reason).length - 1, 1, "the reason appears exactly once");
  assert.ok(out.includes('data-item="voice.status#action-error"'), "drawn in the action-error banner");
  assert.equal(out.includes('data-item="voice.model#failed"'), false, "not also drawn on the form row");
  assert.ok(sc.ready());
});

test("B5: a failed switch self-test draws the sentence once on the model row (no dupe, no That didn't work.)", async () => {
  const before = baseStatus();
  const other = before.models.find((m) => m.id === OTHER_MODEL)!;
  const active = before.models.find((m) => m.id === DEFAULT_MODEL)!;
  const sentence = `${modelName(other)} didn't pass the self-test (heard “static”). Still using ${modelName(active)}.`;
  let status: VoiceStatus = {
    ...before,
    models: before.models.map((m) => (m.id === OTHER_MODEL ? { ...m, selftestText: "static" } : m)),
    modelJob: { id: "j", model: OTHER_MODEL, kind: "switch", step: "selftest", startedAt: 1, finishedAt: 2, outcome: "failed", error: sentence },
  };
  const { t } = standIn((path, init) => {
    if (path === "/api/voice" && (!init?.method || init.method === "GET")) return json(status);
    if (path === `/api/voice/models/${OTHER_MODEL}/use` && init?.method === "POST") return json(status, 202);
    return new Response("no route", { status: 404 });
  });
  const port = { status: () => status, async readStatus() { return status; }, adopt: (s: VoiceStatus) => { status = s; }, waitJob: async () => status };
  const form = makeVoiceForm(t, plainCells, port);
  await form.load();
  graph.voiceScreen([form], t, plainCells, { status: () => status, device: () => DEVICE });
  const field = form.field("voice.model" as never) as unknown as { pick(v: string): void };
  field.pick(OTHER_MODEL);
  const outSave = await form.save();
  assert.equal(outSave.status, "refused");
  const out = html([form]);
  const text = textOf(out);
  assert.equal(text.toLocaleLowerCase().split(sentence.toLocaleLowerCase()).length - 1, 1, "the failed switch sentence is drawn exactly once");
  assert.ok(out.includes('data-item="voice.download-model#failed"'), "on the model row's failure mark");
  assert.equal(out.includes('data-item="voice.model#failed"'), false, "not duplicated at the editor level");
  assert.equal(text.includes("That didn't work."), false, "the self-test failure is the row failure, not an action banner");
});

test("W: each Use This Model mark appears once (on the PartPickButton button, no duplicate wrapper), and its blocked reason is inside the mark", async () => {
  const draw = async (status: VoiceStatus) => {
    const { t } = standIn((path, init) => {
      if (path === "/api/voice" && (!init?.method || init.method === "GET")) return json(status);
      return new Response("no route", { status: 404 });
    });
    const form = makeVoiceForm(t, plainCells, { status: () => status, async readStatus() { return status; }, adopt: () => {}, waitJob: async () => status });
    await form.load();
    graph.voiceScreen([form], t, plainCells, { status: () => status, device: () => DEVICE });
    return html([form]);
  };
  const ready = await draw(baseStatus());
  assert.equal(ready.split('data-item="voice.model#choose"').length - 1, 1, "ready: the choose mark appears once");
  const blocked = await draw(baseStatus({ sweep: { device: "dev-other-0001", deviceLabel: "iPhone", model: DEFAULT_MODEL } }));
  assert.equal(blocked.split('data-item="voice.model#choose"').length - 1, 1, "blocked: the choose mark appears once");
  const marked = /<button\b[^>]*data-item="voice\.model#choose"[^>]*>[\s\S]*?<\/button>/.exec(blocked)?.[0] ?? "";
  assert.ok(marked.includes("Stop Calibration first."), "the blocked reason is inside the marked button (VOI-048 quotes it)");
});
