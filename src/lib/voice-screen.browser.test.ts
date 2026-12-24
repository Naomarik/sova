// Run: pnpm test -- src/lib/voice-screen.browser.test.ts (Solid's reactive build).
// Settings → Voice: a status update (a poll, or a failed action's re-read) updates the views in place. The running
// ButtonRow keeps the same element instead of the view being rebuilt (Desk 5 B3: the views read the live status
// reactively inside their elements, not while they are constructed). This test proves the button element's identity
// across a status update; keyboard focus itself is proven in Chrome (Frame's Kit 119 case), not here. DOM-free: the
// screen and the kit rows it draws are compiled for Solid's universal renderer over plain elements, mounted inside the
// same reactive child expression PageView draws a view in (a status change replaces a rebuilt element, keeps a stable one).
// This is a shim (universal-renderer) unit test under --conditions=browser, never real-browser or Chrome coverage; the
// compiler, plain-node shim and helpers come from src/lib/test-dom-shim.test.helper.ts.
// Time (R6): about 2.4 s fresh, under the 5 s ceiling: babel-preset-solid compiles the five screen/kit .tsx modules
// for the universal renderer once per run (no browser, no DOM, no socket; the test body itself is milliseconds).
import assert from "node:assert/strict";
import { join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
if (!import.meta.resolve("solid-js").endsWith("/dist/solid.js")) throw new Error("run with --conditions=browser (the *.browser.test.ts invocation)");

import type { VoiceCalibrationRun, VoiceStatus } from "../../shared/protocol";
import type { Transport } from "../../shared/settings-kit";
import type { VoiceState } from "./voice-screen";
import { createUniversalCompiler, findAll, textOf, type DomNode } from "./test-dom-shim.test.helper";

const solid = await import("solid-js");
const { solidCells } = await import("./settings-kit/solid");
const { makeVoiceForm } = await import("./settings-forms/voice");

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const compiler = createUniversalCompiler(ROOT);
after(() => compiler.dispose());

const screenMod = (await import(pathToFileURL(compiler.compile(join(ROOT, "src/lib/voice-screen.tsx"))).href)) as { voiceScreen: (forms: readonly unknown[], t?: Transport, cells?: unknown, o?: Record<string, unknown>) => VoiceState };
const shimMod = (await import(compiler.shimUrl)) as {
  insert: (parent: DomNode, accessor: () => unknown) => void;
};

const buttonNamed = (root: DomNode, label: string): DomNode | undefined =>
  findAll(root, (n) => n.kind === "el" && n.tag === "button" && textOf(n).trim() === label)[0];

const markOf = (root: DomNode, mark: string): DomNode | undefined =>
  findAll(root, (n) => n.kind === "el" && n.props?.["data-item"] === mark)[0];

const DEVICE = { id: "dev-00000001", label: "Linux · Chrome", app: false };
const MODEL = "ggml-large-v3-turbo-q5_0";
const DECODE = { beamSize: 1, temperatureInc: 0.2, prompt: "list" as const, vad: false, vadThreshold: 0.5, vadSpeechPadMs: 30 };
const baseStatus = (over: Partial<VoiceStatus> = {}): VoiceStatus => ({
  state: "ready",
  platform: { os: "linux", arch: "x64" },
  gpu: { backend: "cpu" },
  cpuPrebuilt: false,
  runtime: { running: true, starting: false, crashedOut: false },
  model: { id: MODEL, bytes: 574_000_000 },
  log: { seq: 0, lines: [] },
  models: [{ id: MODEL, label: "large-v3-turbo", quant: "q5_0", bytes: 574_000_000, languages: "multi", engine: "whisper", recommended: true, state: "ready", active: true, tunable: true }],
  activeModel: MODEL,
  devices: [],
  diskBytes: 1_200_000_000,
  diskFree: 8_000_000_000,
  installed: { backend: "cpu", whisper: "whisper-server", model: MODEL, selftestMs: 100, selftestText: "ok", installedAt: 1 },
  device: { ...DEVICE, known: true, settings: DECODE, source: "default", canRevert: false },
  calibration: { sentences: [], clips: [], minClips: 4, scores: [] },
  ...over,
});

test("B3: a running ButtonRow keeps the same element across a status update; the views still follow the status in place", async () => {
  const status = baseStatus();
  let release!: () => void;
  const held = new Promise<void>((r) => (release = r));
  let posts = 0;
  const transport: Transport = async (path, init) => {
    if (path === "/api/voice" && (!init?.method || init.method === "GET")) return Response.json(status);
    if (path === "/api/voice/repair" && init?.method === "POST") {
      posts++;
      await held;
      return Response.json({ error: "Repair refused." }, { status: 409 });
    }
    return new Response("no route", { status: 404 });
  };
  const form = makeVoiceForm(transport, solidCells);
  await form.load();
  const [st, setSt] = solid.createSignal(baseStatus());
  const sc = screenMod.voiceScreen([form], transport, solidCells, { status: () => st(), device: () => DEVICE });
  const running = sc.actions["voice.repair"]!.press(() => Promise.resolve(true));
  const container: DomNode = { kind: "el", tag: "root", props: {}, children: [], parent: null };
  const dispose = solid.createRoot((d) => {
    // PageView draws a view inside a reactive child expression (a dynamic child of the page's JSX).
    shimMod.insert(container as never, () => sc.renderMaintenance());
    return d;
  });
  try {
    await new Promise((r) => setTimeout(r, 0));
    assert.equal(posts, 1, "the Repair POST is held while it runs");
    const before = buttonNamed(container, "Repair");
    assert.ok(before, "the Repair ButtonRow is drawn while it runs");
    assert.equal(before!.props!.disabled, false, "its own run is not natively disabled");
    assert.equal(before!.props!["aria-disabled"], "true", "it is aria-disabled (focus kept)");
    assert.equal(before!.props!["aria-busy"], "true", "and busy");

    // A status poll/refresh lands while the action still runs: a new status object with the same state.
    setSt({ ...baseStatus(), diskFree: 9_000_000_000 });
    await new Promise((r) => setTimeout(r, 0));
    const after = buttonNamed(container, "Repair");
    assert.ok(after, "the Repair button is still drawn after the status update");
    assert.equal(after, before, "the same button element before and after the status update while it runs");
    assert.equal(after!.props!["aria-disabled"], "true");
    assert.equal(after!.props!["aria-busy"], "true");

    // The views still read the status reactively: a different state shows/hides the ready controls in place.
    setSt(baseStatus({ state: "not-installed" }));
    await new Promise((r) => setTimeout(r, 0));
    assert.equal(buttonNamed(container, "Repair"), undefined, "not installed: the Maintenance controls are hidden");
    setSt(baseStatus());
    await new Promise((r) => setTimeout(r, 0));
    assert.ok(buttonNamed(container, "Repair"), "ready again: the Maintenance controls come back");
  } finally {
    release();
    await running;
    dispose();
  }
});

test("W4: reset() clears calHidden — Done hides the calibration results, and reset shows them again", async () => {
  const run: VoiceCalibrationRun = {
    id: "run-1",
    model: MODEL,
    engine: "whisper",
    grid: "full",
    phase: "done",
    progress: { setting: 12, settings: 12, clip: 4, clips: 4, done: 48, total: 48, pausedForDictation: false },
    rows: [{ key: "p=list b=1 t=0.2 v=0", settings: DECODE, wer: 0.05, errors: 2, words: 40, jargonHits: 1, jargonTotal: 1, medianMs: 430, scored: 4, current: true, applied: true, clips: [] }],
    best: "p=list b=1 t=0.2 v=0",
    applied: "p=list b=1 t=0.2 v=0",
    startedAt: 1,
    finishedAt: 2,
  };
  const status = baseStatus({
    device: { ...DEVICE, known: true, settings: DECODE, source: "calibrated", canRevert: true },
    calibration: {
      sentences: [{ n: 1, text: "Read this." }],
      clips: [{ n: 1, sec: 1, at: 1 }, { n: 2, sec: 1, at: 2 }, { n: 3, sec: 1, at: 3 }, { n: 4, sec: 1, at: 4 }],
      minClips: 4,
      scores: [],
      run,
    },
  });
  const transport: Transport = async (path, init) => {
    if (path === "/api/voice" && (!init?.method || init.method === "GET")) return Response.json(status);
    return new Response("no route", { status: 404 });
  };
  const form = makeVoiceForm(transport, solidCells);
  await form.load();
  const [st] = solid.createSignal(status);
  const sc = screenMod.voiceScreen([form], transport, solidCells, { status: () => st(), device: () => DEVICE });
  const container: DomNode = { kind: "el", tag: "root", props: {}, children: [], parent: null };
  const dispose = solid.createRoot((d) => {
    const field = form.field("voice.device-settings" as never) as never;
    shimMod.insert(container as never, () => sc.renderThisDevice(field));
    return d;
  });
  try {
    await new Promise((r) => setTimeout(r, 0));
    assert.ok(markOf(container, "voice.device-settings#results"), "the calibration results are drawn");
    const done = markOf(container, "voice.device-settings#done");
    assert.ok(done, "the Done button is drawn");
    (done!.props!.onClick as () => void)();
    await new Promise((r) => setTimeout(r, 0));
    assert.equal(markOf(container, "voice.device-settings#results"), undefined, "Done hides the calibration results (calHidden set)");
    sc.reset();
    await new Promise((r) => setTimeout(r, 0));
    assert.ok(markOf(container, "voice.device-settings#results"), "reset clears calHidden: the results show again");
    assert.ok(markOf(container, "voice.device-settings#done"), "reset clears calHidden: Done is drawn again");
  } finally {
    dispose();
  }
});

test("Revert to Previous is offered for as long as there is something to revert to, whichever row was picked", async () => {
  const row = (key: string, over: object) => ({ key, settings: DECODE, wer: 0.05, errors: 2, words: 40, jargonHits: 1, jargonTotal: 1, medianMs: 430, scored: 4, current: false, applied: false, clips: [], ...over });
  const best = "p=list b=1 t=0.2 v=0";
  const other = "p=sentence b=5 t=0.2 v=0";
  /** The device's last run, with `applied` the row it dictates with now. */
  const drawn = async (applied: string, canRevert: boolean): Promise<{ says: string | undefined; revert: boolean }> => {
    const run: VoiceCalibrationRun = {
      id: "run-1",
      model: MODEL,
      engine: "whisper",
      grid: "full",
      phase: "done",
      progress: { setting: 12, settings: 12, clip: 4, clips: 4, done: 48, total: 48, pausedForDictation: false },
      rows: [best, other, "was"].map((key) => row(key, { applied: key === applied, current: key === "was" })),
      best,
      applied,
      startedAt: 1,
      finishedAt: 2,
    };
    const status = baseStatus({
      device: { ...DEVICE, known: true, settings: DECODE, source: "chosen", canRevert },
      calibration: { sentences: [], clips: [1, 2, 3, 4].map((n) => ({ n, sec: 1, at: n })), minClips: 4, scores: [], run },
    });
    const transport: Transport = async (path) => (path === "/api/voice" ? Response.json(status) : new Response("no route", { status: 404 }));
    const form = makeVoiceForm(transport, solidCells);
    await form.load();
    const sc = screenMod.voiceScreen([form], transport, solidCells, { status: () => status, device: () => DEVICE });
    const container: DomNode = { kind: "el", tag: "root", props: {}, children: [], parent: null };
    const dispose = solid.createRoot((d) => {
      shimMod.insert(container as never, () => sc.renderThisDevice(form.field("voice.device-settings" as never) as never));
      return d;
    });
    try {
      await new Promise((r) => setTimeout(r, 0));
      assert.ok(markOf(container, "voice.device-settings#results"), "the results are drawn");
      const says = markOf(container, "voice.device-settings#saved");
      return { says: says && textOf(says).trim(), revert: buttonNamed(container, "Revert to Previous") !== undefined };
    } finally {
      dispose();
    }
  };
  const model = "large-v3-turbo";
  const [ofBest, ofOther, nothing] = [await drawn(best, true), await drawn(other, true), await drawn(other, false)];
  assert.match(ofBest.says!, new RegExp(`^Saved the best settings for this device on .*${model}`));
  assert.equal(ofBest.revert, true);
  assert.equal(ofOther.revert, true, "another row than the best");
  assert.equal(ofOther.says, ofBest.says!.replace("the best settings", "the settings you picked"));
  assert.deepEqual(nothing, { says: undefined, revert: false }, "nothing to revert to: no row");
});
