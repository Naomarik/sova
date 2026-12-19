// Run: pnpm test -- src/lib/keyboard-screen.browser.test.ts (Solid's reactive build).
// Settings → Keyboard desk 6 DOM cases moved out of Chrome (the slow forms group doesn't grow): K1 the naming
// form opens focused with its text selected, typing works, Enter only submits from the box, Enter on Cancel creates
// nothing, Escape cancels; S3 Reset All Keys focuses its kit confirm on open and Undo after confirming, and Cancel
// returns focus to its opener; K2 key rows keep the same element across a search keystroke and a key save. The screen
// and the kit rows it draws are compiled for Solid's universal renderer over plain elements; a minimal document
// records activeElement and an input's selection, so focus/select moves are observable without a browser. Frame's
// Kit 119 Chrome case proves a real browser keeps focus; desk 6's Chrome probe confirms S2's real layout.
// Time (R6): 2-4 s fresh (about 3 s quiet): babel-preset-solid compiles the screen/kit .tsx graph for the universal
// renderer once per run (no browser, no DOM, no socket; the tests themselves are milliseconds).
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
if (!import.meta.resolve("solid-js").endsWith("/dist/solid.js")) throw new Error("run with --conditions=browser (the *.browser.test.ts invocation)");

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const OUT = mkdtempSync(join(tmpdir(), "sova-keyboard-rx-"));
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

const shim = join(OUT, "universal-shim.mjs");
const universalUrl = import.meta.resolve("solid-js/universal");
const webUrl = import.meta.resolve("solid-js/web");
const solidUrl = import.meta.resolve("solid-js");
writeFileSync(
  shim,
  `import { createRenderer } from ${JSON.stringify(universalUrl)};
import { createMemo } from ${JSON.stringify(solidUrl)};
import * as web from ${JSON.stringify(webUrl)};
const doc = globalThis.document;
const mk = (tag) => {
  const n = {
    kind: "el", tag, props: {}, children: [], parent: null, id: "", value: "", disabled: false,
    selectionStart: 0, selectionEnd: 0,
    setAttribute(name, value) { this.props[name] = value; if (name === "id") this.id = String(value); },
    getAttribute(name) { return this.props[name] ?? null; },
    focus() { if (this.disabled) return; if (doc) doc.activeElement = this; },
    select() { if (doc) doc.activeElement = this; this.selectionStart = 0; this.selectionEnd = String(this.value ?? "").length; },
    querySelector(sel) { return find(this, sel); },
    scrollIntoView() {},
  };
  return n;
};
const remove = (node) => {
  if (!node.parent) return;
  const i = node.parent.children.indexOf(node);
  if (i >= 0) node.parent.children.splice(i, 1);
  node.parent = null;
};
const walk = (n, f) => { f(n); for (const c of n.children ?? []) walk(c, f); };
const matchSel = (n, sel) => {
  if (n.kind !== "el") return false;
  const m = /^\\[data-item="([^"]+)"\\](?:\\s+([a-z]+))?$/.exec(sel.trim());
  if (m) return n.props["data-item"] === m[1] && (!m[2] || n.tag === m[2]);
  if (sel.startsWith("#")) return n.id === sel.slice(1);
  return n.tag === sel.trim();
};
const find = (root, sel) => {
  const parts = sel.trim().split(/\\s+/);
  let scope = [root];
  for (const part of parts) {
    const next = [];
    for (const s of scope) walk(s, (n) => { if (n !== s && matchSel(n, part)) next.push(n); });
    if (!next.length) return null;
    scope = next;
  }
  return scope[0] ?? null;
};
const renderer = createRenderer({
  createElement: (tag) => mk(tag),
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
  setProperty(node, name, value) {
    node.props[name] = value;
    if (name === "id") node.id = value == null ? "" : String(value);
    if (name === "value") node.value = value == null ? "" : String(value);
    if (name === "disabled") node.disabled = !!value;
  },
  getParentNode: (n) => n.parent,
  getFirstChild: (n) => n.children[0] ?? null,
  getNextSibling(n) {
    const p = n.parent; if (!p) return null;
    const i = p.children.indexOf(n); return p.children[i + 1] ?? null;
  },
});
export const { render, insert, spread, createElement, createTextNode, insertNode, setProp, mergeProps, effect, memo, createComponent, use } = renderer;
export const Show = web.Show, For = web.For, Switch = web.Switch, Match = web.Match, Index = web.Index;
export const Dynamic = (props) => createMemo(() => {
  const rest = {};
  for (const k in props) if (k !== "component") rest[k] = props[k];
  const c = props.component;
  if (typeof c === "function") return createComponent(c, rest);
  const el = createElement(c);
  spread(el, rest, false);
  return el;
});
export const isServer = false;
export const style = (node, value) => { node.props.style = value; };
export const className = (node, value) => { node.props.class = value; };
export const classList = (node, value) => { node.props.classList = value; };
export const setAttribute = (node, name, value) => { node.props[name] = value; if (name === "id") node.id = String(value); };
export const setAttributeNS = (node, ns, name, value) => { node.props[name] = value; };
export const setBoolAttribute = (node, name, value) => { node.props[name] = value; };
`,
);
const shimUrl = pathToFileURL(shim).href;

const compiled = new Map<string, string>();
let n = 0;
const locate = (spec: string, from: string): string => {
  if (spec.endsWith(".css")) return stubUrl;
  if (spec === "solid-js/web") return shimUrl;
  if (!spec.startsWith(".")) return import.meta.resolve(spec);
  const base = join(dirname(from), spec);
  const file = EXTS.map((e) => base + e).find((p) => existsSync(p) && statSync(p).isFile());
  if (!file) throw new Error(`keyboard-screen rx: ${spec} from ${from} not found`);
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

interface El {
  kind: "el" | "text";
  tag?: string;
  text?: string;
  props?: Record<string, unknown>;
  children?: El[];
  parent?: El | null;
  id?: string;
  value?: string;
  disabled?: boolean;
  selectionStart?: number;
  selectionEnd?: number;
  focus?: () => void;
  select?: () => void;
  querySelector?: (sel: string) => El | null;
  setAttribute?: (name: string, value: unknown) => void;
  getAttribute?: (name: string) => unknown;
}
const walkEl = (node: El, f: (n: El) => void): void => {
  f(node);
  for (const c of node.children ?? []) walkEl(c, f);
};
const mkDoc = () => {
  let root: El | null = null;
  const doc = {
    activeElement: null as El | null,
    setRoot(r: El) { root = r; },
    querySelector(sel: string): El | null {
      if (!root) return null;
      const match = (n: El, part: string): boolean => {
        if (n.kind !== "el") return false;
        const m = /^\[data-item="([^"]+)"\](?:\s+([a-z]+))?$/.exec(part);
        if (m) return n.props!["data-item"] === m[1] && (!m[2] || n.tag === m[2]);
        if (part.startsWith("#")) return n.id === part.slice(1);
        return n.tag === part.trim();
      };
      const parts = sel.trim().split(/\s+/);
      let scope: El[] = [root];
      for (const part of parts) {
        const next: El[] = [];
        for (const s of scope) walkEl(s, (node) => { if (node !== s && match(node, part)) next.push(node); });
        if (!next.length) return null;
        scope = next;
      }
      return scope[0] ?? null;
    },
    getElementById(id: string): El | null {
      if (!root) return null;
      let found: El | null = null;
      walkEl(root, (node) => { if (!found && node.id === id) found = node; });
      return found;
    },
  };
  return doc;
};
const doc = mkDoc();
(globalThis as Record<string, unknown>).document = doc;

// Browser storage and the route, before the screen modules load.
const stored = new Map<string, string>();
(globalThis as Record<string, unknown>).localStorage = {
  getItem: (k: string) => stored.get(k) ?? null,
  setItem: (k: string, v: string) => void stored.set(k, String(v)),
  removeItem: (k: string) => void stored.delete(k),
};
type KSet = { id: string; name: string; defaults: Record<string, unknown>; overrides: Record<string, string | null> };
let serverSets: KSet[] = [];
let revision = 0;
let puts = 0;
let failPut = false;
const realFetch = globalThis.fetch;
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = typeof input === "string" ? input : input instanceof URL ? input.pathname : input.url;
  if (url.includes("/api/settings/keybindings")) {
    if (!init?.method || init.method === "GET") return Response.json({ state: "ok", revision, document: { sets: serverSets } });
    if (init.method === "PUT") {
      puts++;
      if (failPut) return Response.json({ error: "disk full." }, { status: 500 });
      const body = JSON.parse(String(init.body)) as { document: { sets: KSet[] } };
      serverSets = body.document.sets;
      revision++;
      return Response.json({ state: "ok", revision, document: { sets: serverSets } });
    }
  }
  return new Response("no route", { status: 404 });
}) as typeof fetch;
after(() => void (globalThis.fetch = realFetch));

const solid = await import("solid-js");
const { solidCells } = await import("./settings-kit/solid");
const { makeKeyboardForm } = await import("./settings-forms/keyboard");

const shimMod = (await import(shimUrl)) as {
  insert: (parent: El, accessor: () => unknown) => void;
  createComponent: (comp: (props: Record<string, unknown>) => unknown, props: Record<string, unknown>) => unknown;
};
const screenMod = (await import(pathToFileURL(compile(join(ROOT, "src/lib/keyboard-screen.tsx"))).href)) as {
  keyboardScreen: (forms: readonly unknown[], t?: unknown, cells?: unknown, o?: Record<string, unknown>) => Record<string, any>;
};
const componentPath = await import(pathToFileURL(compile(join(ROOT, "src/components/KeyboardSettings.tsx"))).href);
const componentMod = componentPath as { KeyboardSettingsSection: (props: Record<string, unknown>) => unknown };

const DEFAULT_SET: KSet = { id: "default", name: "Default", defaults: {}, overrides: { "session.new": "Alt+Y" } };
const LAPTOP_SET: KSet = { id: "laptop", name: "Laptop", defaults: {}, overrides: { "session.new": "Alt+Y" } };
const tick = async (ms = 0) => {
  await new Promise((r) => setTimeout(r, ms));
  await Promise.resolve();
  await new Promise((r) => setTimeout(r, 0));
};
const until = async (what: string, cond: () => boolean, ms = 3000): Promise<void> => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (cond()) return;
    await tick(2);
  }
  assert.fail(`${what}: never happened`);
};
const all = (root: El, pred: (n: El) => boolean): El[] => {
  const out: El[] = [];
  walkEl(root, (n) => { if (pred(n)) out.push(n); });
  return out;
};
const byMark = (root: El, mark: string): El[] => all(root, (n) => n.kind === "el" && n.props!["data-item"] === mark);
const byText = (root: El, tag: string, text: string): El | undefined => all(root, (n) => n.kind === "el" && n.tag === tag && textOfNode(n).trim() === text)[0];
const textOfNode = (node: El): string => {
  let t = "";
  walkEl(node, (x) => { if (x.kind === "text") t += x.text ?? ""; });
  return t;
};
const click = (node: El | undefined, what: string): void => {
  assert.ok(node, `${what}: node exists`);
  const h = (node!.props!.onClick ?? node!.props!.onclick) as ((e: unknown) => void) | undefined;
  assert.ok(h, `${what}: has onClick`);
  h!({ currentTarget: node, target: node, preventDefault() {}, stopPropagation() {}, relatedTarget: null });
};
const inputText = (node: El, text: string): void => {
  node.value = text;
  const h = (node.props!.onInput ?? node.props!.oninput) as ((e: unknown) => void) | undefined;
  assert.ok(h, "input has onInput");
  h!({ currentTarget: node, target: node });
};
const keydownOnForm = (form: El, key: string, target: El): { prevented: boolean } => {
  const h = (form.props!.onKeyDown ?? form.props!.onkeydown) as ((e: unknown) => void) | undefined;
  assert.ok(h, "form has onKeyDown");
  let prevented = false;
  h!({ key, target, currentTarget: form, preventDefault: () => (prevented = true), stopPropagation() {} });
  return { prevented };
};

let container: El;
let disposeRoot: (() => void) | null = null;
let componentRoot: El;
async function mountScreen(sets: KSet[]): Promise<{ root: El; rerender: () => Promise<void> }> {
  serverSets = sets.map((s) => ({ ...s, overrides: { ...s.overrides } }));
  revision = 0;
  puts = 0;
  failPut = false;
  stored.clear();
  const { makeKeyboardForm: mk } = await import("./settings-forms/keyboard");
  void mk;
  container = { kind: "el", tag: "root", props: {}, children: [], parent: null, id: "", value: "" };
  doc.setRoot(container);
  doc.activeElement = null;
  disposeRoot = solid.createRoot((dispose) => {
    shimMod.insert(container, () => shimMod.createComponent(componentMod.KeyboardSettingsSection, {}));
    return dispose;
  });
  componentRoot = container;
  await until("Keyboard screen read", () => byMark(componentRoot, "keyboard.set").length > 0);
  await until("Keyboard rows read", () => byMark(componentRoot, "keyboard.sets#session.new").length > 0);
  await tick();
  return {
    root: componentRoot,
    rerender: async () => {
      await tick();
    },
  };
}

test("K1 + S3 on the mounted screen: naming focuses/selects its box, Enter only submits from the box, Enter on Cancel creates nothing, Escape cancels; Reset All Keys focuses its confirm and Undo, Cancel returns focus to its opener", { timeout: 20_000 }, async () => {
  const { root } = await mountScreen([DEFAULT_SET, LAPTOP_SET]);
  try {
    // K1: New Set opens focused with an empty selected box; typing without clicking lands in it.
    click(byMark(root, "keyboard.new-set#start")[0], "New Set");
    await until("naming form drawn", () => !!doc.getElementById("kb-set-name"));
    await until("name box focused", () => doc.activeElement === doc.getElementById("kb-set-name"));
    const nameBox = doc.getElementById("kb-set-name")!;
    assert.deepEqual([nameBox.selectionStart, nameBox.selectionEnd], [0, 0], "the new-name box is focused with its text selected");
    inputText(nameBox, "Desk K1");
    await tick();
    assert.equal(nameBox.value, "Desk K1", "typing lands in the focused box without clicking it");
    click(byText(root, "button", "Cancel"), "naming Cancel");
    await until("Cancel closes naming", () => !doc.getElementById("kb-set-name"));

    // Rename Set: the existing name is focused and selected.
    click(byMark(root, "keyboard.rename-set")[0], "Rename Set");
    await until("rename box drawn", () => !!doc.getElementById("kb-set-name"));
    await until("rename box focused", () => doc.activeElement === doc.getElementById("kb-set-name"));
    const renameBox = doc.getElementById("kb-set-name")!;
    assert.equal(renameBox.value, "Default");
    assert.deepEqual([renameBox.selectionStart, renameBox.selectionEnd], [0, "Default".length], "opening the naming form selects the existing name");
    const form = byMark(root, "keyboard.new-set")[0]!;
    keydownOnForm(form, "Escape", renameBox);
    await until("Escape closes naming", () => !doc.getElementById("kb-set-name"));

    // Enter on the focused Cancel button creates nothing and sends no request.
    click(byMark(root, "keyboard.new-set#start")[0], "New Set");
    await until("naming form drawn again", () => !!doc.getElementById("kb-set-name"));
    inputText(doc.getElementById("kb-set-name")!, "Never Made");
    await tick();
    const cancel = byMark(root, "keyboard.new-set#cancel")[0]!;
    cancel.focus!();
    assert.equal(doc.activeElement, cancel);
    const before = puts;
    const form2 = byMark(root, "keyboard.new-set")[0]!;
    const { prevented } = keydownOnForm(form2, "Enter", cancel);
    if (!prevented) click(cancel, "Cancel activation from Enter");
    await tick(10);
    assert.equal(prevented, false, "Enter on Cancel is not the form's submit");
    assert.equal(puts, before, "Enter on Cancel sends no request");
    assert.equal(doc.getElementById("kb-set-name"), null, "Enter on Cancel activates Cancel and closes naming");
    assert.ok(!all(root, (n) => n.tag === "option" && textOfNode(n) === "Never Made").length, "Enter on Cancel creates no set");

    // Enter in the name box submits and creates the set.
    click(byMark(root, "keyboard.new-set#start")[0], "New Set");
    await until("naming form drawn for submit", () => !!doc.getElementById("kb-set-name"));
    const box = doc.getElementById("kb-set-name")!;
    inputText(box, "Desk K1");
    await tick();
    const form3 = byMark(root, "keyboard.new-set")[0]!;
    const submitted = keydownOnForm(form3, "Enter", box);
    assert.equal(submitted.prevented, true, "Enter in the name box submits");
    await until("Create Set saves", () => puts > before);
    await until("the new set is an option", () => all(root, (n) => n.tag === "option" && textOfNode(n) === "Desk K1").length > 0);

    // S3: Reset All Keys focuses its confirm, Cancel returns focus to its opener, confirming focuses Undo.
    const opener = byMark(root, "keyboard.reset-all")[0]!;
    const openerBtn = all(opener, (n) => n.tag === "button")[0]!;
    click(openerBtn, "Reset All Keys opener");
    await until("Reset confirm drawn", () => byMark(root, "keyboard.reset-all#confirm").length > 0);
    const confirm = byMark(root, "keyboard.reset-all#confirm")[0]!;
    await until("opening Reset All Keys focuses its confirm", () => doc.activeElement === confirm);
    assert.equal(confirm.id, "kb-reset-all");
    assert.equal(confirm.props!["tabindex"], "-1");
    assert.equal(confirm.props!["aria-describedby"], "kb-reset-all-why");
    click(byText(confirm, "button", "Cancel"), "Reset Cancel");
    await until("Cancel returns focus to the Reset All Keys opener", () => doc.activeElement === openerBtn);
    click(openerBtn, "Reset All Keys opener again");
    await until("Reset confirm drawn again", () => byMark(root, "keyboard.reset-all#confirm").length > 0);
    const confirm2 = byMark(root, "keyboard.reset-all#confirm")[0]!;
    click(byText(confirm2, "button", "Reset All Keys"), "Reset confirm");
    await until("Undo drawn", () => byMark(root, "keyboard.reset-all#undo").length > 0);
    await until("a successful reset focuses Undo", () => !!doc.activeElement && all(byMark(root, "keyboard.reset-all#undo")[0]!, (n) => n === doc.activeElement).length === 1);
  } finally {
    disposeRoot?.();
    disposeRoot = null;
    await tick();
    if (componentRoot) componentRoot.children = [];
  }
});

test("K2 on the mounted key rows: the same row element stays across a search keystroke and a key save, and search keeps its focus", { timeout: 20_000 }, async () => {
  // A factory over its own form and route (no component), mounted in a reactive root.
  serverSets = [{ id: "default", name: "Default", defaults: {}, overrides: {} }];
  revision = 0;
  puts = 0;
  stored.clear();
  const transport = ((path: string, init?: RequestInit) => globalThis.fetch(path, init)) as import("../../shared/settings-kit").Transport;
  const form = makeKeyboardForm(transport, solidCells);
  await form.load();
  const sc = screenMod.keyboardScreen([form], transport, solidCells, {});
  const root: El = { kind: "el", tag: "root", props: {}, children: [], parent: null, id: "", value: "" };
  const dispose = solid.createRoot((d) => {
    shimMod.insert(root, () =>
      sc.renderKeyRows(
        form.field("keyboard.sets" as never),
        (id: string, spec: unknown) => form.part(id as never, spec as never),
      ),
    );
    return d;
  });
  try {
    await tick();
    const rowBefore = byMark(root, "keyboard.sets#session.new")[0]!;
    assert.ok(rowBefore, "the New session row is drawn");
    const search = all(root, (n) => n.tag === "input" && n.id === "kb-search")[0]!;
    assert.ok(search, "the search box is drawn");
    search.focus!();
    inputText(search, "new");
    await tick();
    const rowAfterSearch = byMark(root, "keyboard.sets#session.new")[0];
    assert.equal(rowAfterSearch, rowBefore, "a search keystroke keeps the same row element");
    assert.equal(doc.activeElement, search, "typing in search keeps focus in the search box");

    // A key save redraws the row's key, not the row element.
    (form.field("keyboard.sets" as never) as unknown as { pick(v: unknown): void }).pick([
      { id: "default", name: "Default", defaults: {}, overrides: { "session.new": "Alt+J" } },
    ]);
    const out = await form.save();
    assert.equal(out.status, "saved");
    await tick();
    const rowAfterSave = byMark(root, "keyboard.sets#session.new")[0];
    assert.equal(rowAfterSave, rowBefore, "a key save keeps the same row element");
    assert.ok(textOfNode(rowAfterSave!).includes("Alt+J"), "and the row's key follows the save");
  } finally {
    dispose();
  }
});
