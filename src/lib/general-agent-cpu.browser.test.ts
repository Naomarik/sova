// Run: pnpm test -- src/lib/general-agent-cpu.browser.test.ts
// G4 / Kit item 133 in Solid's reactive build: the shipped AgentCpuEditor, drawn by Solid's DOM renderer over the
// form's Solid signals. Typing is a real input event dispatched on the rendered cores box, so Box's own onInput runs:
// before the save, typing 7 onto 5 makes the box read 57 and the draft takes 57; while the save of 5 is held, the box
// is readOnly and typing changes nothing visible — the box keeps 5 and the draft keeps 5; after the PUT is released the
// box keeps reading 5 and is editable again.
// Time (R6): ~2.5-3.0 s fresh: compiling GeneralSettings' static .tsx graph for Solid's DOM preset takes ~2 s once per
// run, and the two editors render and dispatch synchronously; the assertions themselves are milliseconds.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
if (!import.meta.resolve("solid-js").endsWith("/dist/solid.js")) throw new Error("run with --conditions=browser (the *.browser.test.ts invocation)");

// ---- A tiny DOM for this test only: template parsing, nodes, attributes, and delegated input events ----------------

type Listener = (e: any) => void;
const VOID = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr"]);

class FakeNode {
  nodeType: number;
  nodeName: string;
  tagName: string;
  localName: string;
  data: string;
  parentNode: FakeNode | null = null;
  childNodes: FakeNode[] = [];
  attributes = new Map<string, string>();
  listeners = new Map<string, Listener[]>();
  ownerDocument: FakeDocument;
  content: FakeNode | null = null;
  [key: string]: any;
  constructor(doc: FakeDocument, nodeType: number, nodeName: string, data = "") {
    this.ownerDocument = doc;
    this.nodeType = nodeType;
    this.nodeName = nodeName;
    this.tagName = nodeName;
    this.localName = nodeName.toLowerCase();
    this.data = data;
  }
  get firstChild(): FakeNode | null {
    return this.childNodes[0] ?? null;
  }
  get lastChild(): FakeNode | null {
    return this.childNodes[this.childNodes.length - 1] ?? null;
  }
  get nextSibling(): FakeNode | null {
    if (!this.parentNode) return null;
    const i = this.parentNode.childNodes.indexOf(this);
    return this.parentNode.childNodes[i + 1] ?? null;
  }
  get previousSibling(): FakeNode | null {
    if (!this.parentNode) return null;
    const i = this.parentNode.childNodes.indexOf(this);
    return i > 0 ? this.parentNode.childNodes[i - 1]! : null;
  }
  appendChild(child: FakeNode): FakeNode {
    return this.insertBefore(child, null);
  }
  insertBefore(child: FakeNode, ref: FakeNode | null): FakeNode {
    if (child.parentNode) child.parentNode.removeChild(child);
    const i = ref ? this.childNodes.indexOf(ref) : -1;
    if (i >= 0) this.childNodes.splice(i, 0, child);
    else this.childNodes.push(child);
    child.parentNode = this;
    return child;
  }
  removeChild(child: FakeNode): FakeNode {
    const i = this.childNodes.indexOf(child);
    if (i >= 0) this.childNodes.splice(i, 1);
    child.parentNode = null;
    return child;
  }
  replaceChild(newNode: FakeNode, oldNode: FakeNode): FakeNode {
    const i = this.childNodes.indexOf(oldNode);
    if (i < 0) throw new Error("replaceChild: not a child");
    if (newNode.parentNode) newNode.parentNode.removeChild(newNode);
    this.childNodes[i] = newNode;
    newNode.parentNode = this;
    oldNode.parentNode = null;
    return oldNode;
  }
  remove(): void {
    this.parentNode?.removeChild(this);
  }
  contains(other: FakeNode | null): boolean {
    for (let n = other; n; n = n.parentNode) if (n === this) return true;
    return false;
  }
  get textContent(): string {
    if (this.nodeType === 3) return this.data;
    if (this.nodeType === 8) return "";
    return this.childNodes.map((c) => c.textContent).join("");
  }
  set textContent(value: string) {
    if (this.nodeType === 3) {
      this.data = String(value);
      return;
    }
    this.childNodes = [];
    if (value !== undefined && value !== null && String(value) !== "") this.appendChild(this.ownerDocument.createTextNode(String(value)));
  }
  setAttribute(name: string, value: unknown): void {
    this.attributes.set(name, String(value));
    if (name === "class" || name === "className") this.className = String(value);
  }
  setAttributeNS(_ns: string, name: string, value: unknown): void {
    this.setAttribute(name, value);
  }
  getAttribute(name: string): string | null {
    return this.attributes.has(name) ? this.attributes.get(name)! : null;
  }
  hasAttribute(name: string): boolean {
    return this.attributes.has(name);
  }
  removeAttribute(name: string): void {
    this.attributes.delete(name);
  }
  addEventListener(type: string, fn: Listener): void {
    const list = this.listeners.get(type) ?? [];
    list.push(fn);
    this.listeners.set(type, list);
  }
  removeEventListener(type: string, fn: Listener): void {
    const list = this.listeners.get(type) ?? [];
    this.listeners.set(
      type,
      list.filter((f) => f !== fn),
    );
  }
  cloneNode(deep = false): FakeNode {
    const copy = new FakeNode(this.ownerDocument, this.nodeType, this.nodeName, this.data);
    copy.attributes = new Map(this.attributes);
    if (deep) for (const c of this.childNodes) copy.appendChild(c.cloneNode(true));
    return copy;
  }
  get className(): string {
    return this.attributes.get("class") ?? "";
  }
  set className(value: string) {
    this.attributes.set("class", String(value));
  }
  get classList() {
    const node = this;
    const names = () => (node.className.trim() ? node.className.trim().split(/\s+/) : []);
    const write = (list: string[]) => (node.className = list.join(" "));
    return {
      add: (...xs: string[]) => write([...new Set([...names(), ...xs])]),
      remove: (...xs: string[]) => write(names().filter((n) => !xs.includes(n))),
      contains: (x: string) => names().includes(x),
      toggle: (x: string, force?: boolean) => {
        const on = force === undefined ? !names().includes(x) : force;
        if (on) write([...new Set([...names(), x])]);
        else write(names().filter((n) => n !== x));
        return on;
      },
    };
  }
  get style() {
    const node = this;
    const css = new Map<string, string>();
    return {
      setProperty: (k: string, v: string) => void css.set(k, String(v)),
      removeProperty: (k: string) => void css.delete(k),
      get cssText() {
        return [...css].map(([k, v]) => `${k}:${v}`).join(";");
      },
      set cssText(v: string) {
        css.clear();
        for (const part of String(v).split(";")) {
          const i = part.indexOf(":");
          if (i > 0) css.set(part.slice(0, i).trim(), part.slice(i + 1).trim());
        }
        node.attributes.set("style", String(v));
      },
    };
  }
  get innerHTML(): string {
    return this.textContent;
  }
  set innerHTML(html: string) {
    const target = this.content ?? this;
    target.childNodes = [];
    parseHtmlInto(String(html), target, this.ownerDocument);
  }
}

function decodeEntities(text: string): string {
  return text
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&");
}

/** Parses the simple static HTML templates Solid's DOM compiler emits (tags, attributes, text). */
function parseHtmlInto(html: string, root: FakeNode, doc: FakeDocument): void {
  const stack: FakeNode[] = [root];
  let i = 0;
  while (i < html.length) {
    const lt = html.indexOf("<", i);
    if (lt < 0) {
      const text = html.slice(i);
      if (text) stack[stack.length - 1]!.appendChild(doc.createTextNode(decodeEntities(text)));
      break;
    }
    if (lt > i) stack[stack.length - 1]!.appendChild(doc.createTextNode(decodeEntities(html.slice(i, lt))));
    if (html.startsWith("<!--", lt)) {
      const end = html.indexOf("-->", lt + 4);
      stack[stack.length - 1]!.appendChild(doc.createComment(html.slice(lt + 4, end < 0 ? html.length : end)));
      i = end < 0 ? html.length : end + 3;
      continue;
    }
    let gt = lt + 1;
    let quote = "";
    for (; gt < html.length; gt++) {
      const ch = html[gt]!;
      if (quote) {
        if (ch === quote) quote = "";
      } else if (ch === '"' || ch === "'") quote = ch;
      else if (ch === ">") break;
    }
    const raw = html.slice(lt + 1, gt).trim();
    if (raw.startsWith("/")) {
      stack.pop();
    } else {
      const selfClose = raw.endsWith("/");
      const body = selfClose ? raw.slice(0, -1).trim() : raw;
      const m = /^([a-zA-Z][\w:-]*)([\s\S]*)$/.exec(body)!;
      const tag = m[1]!;
      const el = doc.createElement(tag);
      const attrRe = /([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g;
      let a: RegExpExecArray | null;
      while ((a = attrRe.exec(m[2] ?? ""))) el.setAttribute(a[1]!, decodeEntities(a[2] ?? a[3] ?? a[4] ?? ""));
      stack[stack.length - 1]!.appendChild(el);
      if (!selfClose && !VOID.has(tag.toLowerCase())) stack.push(el);
    }
    i = gt + 1;
  }
}

class FakeDocument extends FakeNode {
  constructor() {
    super(undefined as never, 9, "#document");
    this.ownerDocument = this;
  }
  createElement(tag: string): FakeNode {
    const el = new FakeNode(this, 1, String(tag).toUpperCase());
    el.tagName = el.nodeName;
    el.localName = String(tag).toLowerCase();
    if (String(tag).toLowerCase() === "template") el.content = new FakeNode(this, 11, "#document-fragment");
    return el;
  }
  createElementNS(_ns: string, tag: string): FakeNode {
    return this.createElement(tag);
  }
  createTextNode(text: string): FakeNode {
    return new FakeNode(this, 3, "#text", String(text));
  }
  createComment(text: string): FakeNode {
    return new FakeNode(this, 8, "#comment", String(text));
  }
  importNode(node: FakeNode, deep = false): FakeNode {
    return node.cloneNode(deep);
  }
}

const fakeDocument = new FakeDocument();
(globalThis as Record<string, unknown>).document = fakeDocument;
(globalThis as Record<string, unknown>).window = { document: fakeDocument, addEventListener() {}, removeEventListener() {} };

// ---- Compile GeneralSettings.tsx and its static .tsx graph with Solid's DOM preset (client build) -----------------

const req = createRequire(import.meta.url);
const esbuild = req(req.resolve("esbuild", { paths: [dirname(req.resolve("tsx"))] }));
const viteSolid = dirname(req.resolve("vite-plugin-solid"));
const babel = req(req.resolve("@babel/core", { paths: [viteSolid] }));
const solidPreset = req(req.resolve("babel-preset-solid", { paths: [viteSolid] }));
const SPECIFIER = /(\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)(["'])([^"'\s]+)\2/g;
const EXTS = ["", ".tsx", ".ts", ".mjs", ".js", "/index.tsx", "/index.ts"];

async function compileDom(entry: string): Promise<any> {
  const out = mkdtempSync(join(tmpdir(), "sova-g4-dom-"));
  const stub = join(out, "empty.mjs");
  writeFileSync(stub, "export default {};\n");
  const lazy = join(out, "lazy.mjs");
  writeFileSync(lazy, "export default function lazyPart() { throw new Error('lazy part drawn'); }\n");
  const done = new Map<string, string>();
  let n = 0;
  const compile = (file: string): string => {
    const known = done.get(file);
    if (known) return known;
    const target = join(out, `${n++}-${file.split("/").pop()!.replace(/\.tsx$/, "")}.mjs`);
    done.set(file, target);
    const src = readFileSync(file, "utf8");
    const matches = [...src.matchAll(SPECIFIER)];
    const statics = new Set(matches.filter((m) => !/^import\s*\(/.test(m[1]!)).map((m) => m[3]!));
    const ts = esbuild.transformSync(src, { loader: "tsx", jsx: "preserve", target: "es2022" });
    const code = String(babel.transformSync(ts.code, { sourceType: "module", presets: [[solidPreset, { generate: "dom" }]], filename: file }).code);
    const locate = (spec: string): string => {
      if (spec.endsWith(".css")) return pathToFileURL(stub).href;
      if (!spec.startsWith(".")) return import.meta.resolve(spec);
      const base = join(dirname(file), spec);
      const found = EXTS.map((e) => base + e).find((p) => {
        try {
          return readFileSync(p) !== null;
        } catch {
          return false;
        }
      });
      if (!found) throw new Error(`g4 dom compile: ${spec} from ${file} not found`);
      if (found.endsWith(".tsx")) {
        if (!statics.has(spec)) return pathToFileURL(lazy).href;
        return pathToFileURL(compile(found)).href;
      }
      return pathToFileURL(found).href;
    };
    const rewritten = code.replace(SPECIFIER, (_m: string, head: string, q: string, spec: string) => `${head}${q}${locate(spec)}${q}`);
    writeFileSync(target, rewritten);
    return target;
  };
  return import(pathToFileURL(compile(fileURLToPath(entry))).href);
}

const screen = await compileDom(fileURLToPath(new URL("../components/GeneralSettings.tsx", import.meta.url)));
const solidUrl = import.meta.resolve("solid-js");
const solidWebUrl = import.meta.resolve("solid-js/web");
const solid = await import(solidUrl);
const solidWeb = await import(solidWebUrl);
const { createForm } = await import("./settings-kit/form");
const { AGENT_CPU_FORM, GENERAL_FORM_OPTIONS } = await import("./settings-forms/general");

const cells = {
  cell<T>(initial: T) {
    const [get, set] = solid.createSignal(initial);
    return { get: () => get() as T, set: (v: T) => void set(() => v) };
  },
  untracked: <T,>(fn: () => T): T => solid.untrack(fn),
};

const CPU = (maxCores: number) => ({ available: true, why: null, cores: 64, maxCores, inForce: maxCores });

/** Every element under a node. */
function elements(node: FakeNode, out: FakeNode[] = []): FakeNode[] {
  if (node.nodeType === 1) out.push(node);
  for (const c of node.childNodes) elements(c, out);
  return out;
}

/** Dispatches a real input event on the box, as Solid's delegated input handler receives it. */
function typeInto(el: FakeNode, nextValue: string): void {
  el.value = nextValue;
  const path: FakeNode[] = [];
  for (let n: FakeNode | null = el; n; n = n.parentNode) path.push(n);
  const ev = {
    type: "input",
    target: el,
    cancelBubble: false,
    composedPath: () => [...path, fakeDocument, (globalThis as { window?: unknown }).window],
  };
  for (const fn of fakeDocument.listeners.get("input") ?? []) fn(ev);
}

/** Renders the shipped AgentCpuEditor over a reactive form; answers the box, the captured cores part and the controls. */
function renderEditor(form: any) {
  let cores: any = null;
  const props = {
    fields: { "general.agent-cpu": form.field("general.agent-cpu") },
    part: (_id: string, spec: { key: string }) => {
      const b = form.part("general.agent-cpu", spec);
      if (spec.key === "cores") cores = b;
      return b;
    },
  };
  const root = fakeDocument.createElement("div");
  const dispose = solidWeb.render(() => screen.AgentCpuEditor(props), root);
  const el = elements(root).find((e) => e.getAttribute("id") === "setting-general.agent-cpu#cores")!;
  assert.ok(el, "the cores box is drawn");
  return { root, dispose, el, cores: () => cores, enabled: () => elements(root).find((e) => e.getAttribute("id") === "setting-general.agent-cpu#enabled") };
}

const tick = async (n = 20) => {
  for (let i = 0; i < n; i++) await Promise.resolve();
};

test("normal edit before any save: the cores box reads 5, typing 7 makes it read 57 and the draft takes 57", async () => {
  let saved = CPU(5);
  const transport = async (path: string, init?: RequestInit) => {
    if (!path.endsWith("/api/settings/agent-cpu")) return Response.json({ error: "no route" }, { status: 404 });
    if ((init?.method ?? "GET") === "PUT") {
      const body = JSON.parse(String(init!.body)) as { maxCores: number | null };
      saved = CPU(body.maxCores ?? 0);
    }
    return Response.json(saved);
  };
  const form = createForm(AGENT_CPU_FORM, transport as never, cells, GENERAL_FORM_OPTIONS(AGENT_CPU_FORM, () => []));
  await form.load();
  const view = renderEditor(form);
  try {
    assert.equal(view.el.value, "5", "before typing, the box reads 5");
    assert.ok(!view.el.readOnly, "before any save, the box is editable");
    typeInto(view.el, "57");
    for (let i = 0; i < 80 && form.saving(); i++) await tick(1);
    await tick();
    assert.equal(view.el.value, "57", "normal edit: the box reads 57");
    assert.equal(view.cores()!.value(), 57, "normal edit: the draft takes 57");
    assert.equal(form.saving(), false, "the save landed");
  } finally {
    view.dispose();
  }
});

test("held save: the cores box is readOnly, typing 7 changes nothing visible — the box keeps 5 and the draft keeps 5", async () => {
  let releasePut!: (r: Response) => void;
  let held: Promise<Response> | null = null;
  let puts = 0;
  const transport = async (path: string, init?: RequestInit) => {
    if (!path.endsWith("/api/settings/agent-cpu")) return Response.json({ error: "no route" }, { status: 404 });
    if ((init?.method ?? "GET") === "PUT") {
      puts++;
      return (held ??= new Promise<Response>((r) => (releasePut = r)));
    }
    return Response.json(CPU(4));
  };
  const form = createForm(AGENT_CPU_FORM, transport as never, cells, GENERAL_FORM_OPTIONS(AGENT_CPU_FORM, () => []));
  await form.load();
  const view = renderEditor(form);
  try {
    assert.equal(view.el.value, "4", "before the save, the box reads the saved 4");
    // A normal edit to 5 starts the immediate save, held at the PUT that saves 5.
    typeInto(view.el, "5");
    for (let i = 0; i < 80 && (!puts || !form.saving()); i++) await tick(1);
    assert.equal(puts, 1, "the PUT is in flight");
    assert.equal(form.saving(), true, "the save of 5 is held");
    assert.equal(view.el.value, "5", "the box reads the pending value 5");
    assert.equal(view.el.readOnly, true, "the held box is readOnly");
    // Typing 7 onto 5 during the held save: a real input event on the box, as Box's own onInput receives it.
    typeInto(view.el, "57");
    assert.equal(view.el.value, "5", "typing while held changes nothing visible: the box keeps 5");
    assert.equal(view.cores()!.value(), 5, "typing while held: the draft keeps 5");
    await tick();
    assert.equal(view.el.value, "5", "still 5 after the reactive effects settle");
    assert.equal(view.cores()!.value(), 5, "still the draft 5");
    // Release the PUT that saves 5: the box still reads 5 and is editable again.
    releasePut(Response.json(CPU(5)));
    await held;
    for (let i = 0; i < 80 && form.saving(); i++) await tick(1);
    assert.equal(form.saving(), false, "the save landed");
    assert.equal(view.el.value, "5", "after the PUT is released the box reads 5");
    assert.ok(!view.el.readOnly, "the box is editable again after the save lands");
  } finally {
    view.dispose();
  }
});
