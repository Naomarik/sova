// Run: pnpm test -- src/lib/voice-screen.browser.test.ts (Solid's reactive build).
// Settings → Voice: a status update (a poll, or a failed action's re-read) updates the views in place. The running
// ButtonRow keeps the same element instead of the view being rebuilt (Desk 5 B3: the views read the live status
// reactively inside their elements, not while they are constructed). This test proves the button element's identity
// across a status update; keyboard focus itself is proven in Chrome (Frame's Kit 119 case), not here. DOM-free: the
// screen and the kit rows it draws are compiled for Solid's universal renderer over plain elements, mounted inside the
// same reactive child expression PageView draws a view in (a status change replaces a rebuilt element, keeps a stable one).
// Time (R6): about 2.4 s fresh, under the 5 s ceiling: babel-preset-solid compiles the five screen/kit .tsx modules
// for the universal renderer once per run (no browser, no DOM, no socket; the test body itself is milliseconds).
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
if (!import.meta.resolve("solid-js").endsWith("/dist/solid.js")) throw new Error("run with --conditions=browser (the *.browser.test.ts invocation)");

import type { VoiceCalibrationRun, VoiceStatus } from "../../shared/protocol";
import type { Transport } from "../../shared/settings-kit";
import type { VoiceState } from "./voice-screen";

const solid = await import("solid-js");
const { solidCells } = await import("./settings-kit/solid");
const { makeVoiceForm } = await import("./settings-forms/voice");

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const OUT = mkdtempSync(join(tmpdir(), "sova-voice-rx-"));
process.on("exit", () => rmSync(OUT, { recursive: true, force: true }));
after(() => rmSync(OUT, { recursive: true, force: true }));

const SPECIFIER = /(\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)(["'])([^"'\s]+)\2/g;
const EXTS = ["", ".tsx", ".ts", ".mjs", ".js", "/index.tsx", "/index.ts"];
const req = createRequire(import.meta.url);
const esbuild = req(req.resolve("esbuild", { paths: [dirname(req.resolve("tsx"))] }));
const viteSolid = dirname(req.resolve("vite-plugin-solid"));
const babel = req(req.resolve("@babel/core", { paths: [viteSolid] }));
const solidPreset = req(req.resolve("babel-preset-solid", { paths: [viteSolid] }));

const stub = join(OUT, "empty.mjs");
writeFileSync(stub, "export default {};\n");
const stubUrl = pathToFileURL(stub).href;

// The universal renderer over plain element objects: an element keeps its identity unless the code that created it
// runs again; a text node's text is replaced in place.
const shim = join(OUT, "universal-shim.mjs");
const universalUrl = import.meta.resolve("solid-js/universal");
const webUrl = import.meta.resolve("solid-js/web");
writeFileSync(
  shim,
  `import { createRenderer } from ${JSON.stringify(universalUrl)};
import * as web from ${JSON.stringify(webUrl)};
const remove = (node) => {
  if (!node.parent) return;
  const i = node.parent.children.indexOf(node);
  if (i >= 0) node.parent.children.splice(i, 1);
  node.parent = null;
};
const renderer = createRenderer({
  createElement: (tag) => ({ kind: "el", tag, props: {}, children: [], parent: null }),
  createTextNode: (text) => ({ kind: "text", text: String(text), parent: null }),
  isTextNode: (n) => n.kind === "text",
  replaceText: (n, v) => { n.text = String(v); },
  insertNode(parent, node, anchor) {
    if (node.parent) remove(node);
    node.parent = parent;
    if (anchor === undefined || anchor === null) parent.children.push(node);
    else {
      const i = parent.children.indexOf(anchor);
      if (i < 0) parent.children.push(node); else parent.children.splice(i, 0, node);
    }
  },
  removeNode(parent, node) {
    const i = parent.children.indexOf(node);
    if (i >= 0) parent.children.splice(i, 1);
    node.parent = null;
  },
  setProperty(node, name, value) { node.props[name] = value; },
  getParentNode: (n) => n.parent,
  getFirstChild: (n) => n.children[0] ?? null,
  getNextSibling(n) {
    const p = n.parent; if (!p) return null;
    const i = p.children.indexOf(n); return p.children[i + 1] ?? null;
  },
});
export const { render, insert, spread, createElement, createTextNode, insertNode, setProp, mergeProps, effect, memo, createComponent, use } = renderer;
export const Show = web.Show, For = web.For, Switch = web.Switch, Match = web.Match, Index = web.Index, Dynamic = web.Dynamic;
export const style = (node, value) => { node.props.style = value; };
export const className = (node, value) => { node.props.class = value; };
export const classList = (node, value) => { node.props.classList = value; };
export const setAttribute = (node, name, value) => { node.props[name] = value; };
export const setAttributeNS = (node, ns, name, value) => { node.props[name] = value; };
export const setBoolAttribute = (node, name, value) => { node.props[name] = value; };
`,
);
const shimUrl = pathToFileURL(shim).href;

const compiled = new Map<string, string>();
let n = 0;
const locate = (spec: string, from: string): string => {
  if (spec.endsWith(".css")) return stubUrl;
  if (spec === "solid-js/web") return webUrl;
  if (!spec.startsWith(".")) return import.meta.resolve(spec);
  const base = join(dirname(from), spec);
  const file = EXTS.map((e) => base + e).find((p) => existsSync(p) && statSync(p).isFile());
  if (!file) throw new Error(`voice-screen rx: ${spec} from ${from} not found`);
  return pathToFileURL(file.endsWith(".tsx") ? compile(file) : file).href;
};
const compile = (file: string): string => {
  const prior = compiled.get(file);
  if (prior) return prior;
  const out = join(OUT, `${n++}-${file.split("/").pop()!.replace(/\.tsx?$/, ".mjs")}`);
  compiled.set(file, out);
  const ts = esbuild.transformSync(readFileSync(file, "utf8"), { loader: file.endsWith(".tsx") ? "tsx" : "ts", jsx: "preserve", target: "es2022" });
  const code = String(babel.transformSync(ts.code, { sourceType: "module", presets: [[solidPreset, { generate: "universal", moduleName: shimUrl }]], filename: file }).code);
  writeFileSync(out, code.replace(SPECIFIER, (_m, head: string, q: string, spec: string) => `${head}${q}${locate(spec, file)}${q}`));
  return out;
};
const screenMod = (await import(pathToFileURL(compile(join(ROOT, "src/lib/voice-screen.tsx"))).href)) as { voiceScreen: (forms: readonly unknown[], t?: Transport, cells?: unknown, o?: Record<string, unknown>) => VoiceState };
const shimMod = (await import(shimUrl)) as {
  insert: (parent: Node, accessor: () => unknown) => void;
  render: (code: () => unknown, element: Node) => () => void;
};

interface Node {
  kind: "el" | "text";
  tag?: string;
  text?: string;
  props?: Record<string, unknown>;
  children?: Node[];
  parent?: Node | null;
}
const walk = (node: Node, f: (n: Node) => void): void => {
  f(node);
  for (const c of node.children ?? []) walk(c, f);
};
const buttonNamed = (root: Node, label: string): Node | undefined => {
  let found: Node | undefined;
  walk(root, (n) => {
    if (n.kind !== "el" || n.tag !== "button" || found) return;
    let text = "";
    walk(n, (x) => {
      if (x.kind === "text") text += x.text ?? "";
    });
    if (text.trim() === label) found = n;
  });
  return found;
};

const markOf = (root: Node, mark: string): Node | undefined => {
  let found: Node | undefined;
  walk(root, (n) => {
    if (!found && n.kind === "el" && n.props!["data-item"] === mark) found = n;
  });
  return found;
};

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
  const container: Node = { kind: "el", tag: "root", props: {}, children: [], parent: null };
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
  const container: Node = { kind: "el", tag: "root", props: {}, children: [], parent: null };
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
