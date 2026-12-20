/**
 * A minimal DOM + focus/selection shim over Solid's universal renderer, for unit-tier DOM tests (no browser, no
 * layout). It is generic: tests compile their screen's .tsx graph with `createUniversalCompiler`, mount it in a
 * `createRoot` through the returned shim, and drive the real props/events with the helpers here.
 *
 * Limits (plain data nodes, not a browser):
 * - No layout, no CSS, no real DOM APIs beyond what the screen uses: elements carry `tag`, `props`, `children`,
 *   `parent`, `id`, `value`, `disabled`, `selectionStart`/`selectionEnd`, and methods `focus()`, `select()`, `click()`,
 *   `contains()`, `querySelector()`, `querySelectorAll()`, `setAttribute()`, `getAttribute()`, `hasAttribute()`,
 *   `removeAttribute()`, `addEventListener()`, `removeEventListener()`, `scrollIntoView()`.
 * - `querySelector`/`querySelectorAll` support only `[data-item="…"]`, `[data-item="…"] <tag>`, `#id` and `<tag>`
 *   selectors (descendant parts, no classes or pseudo-selectors); they search descendants, never the node itself,
 *   and `querySelectorAll` does not de-duplicate a node reached through nested matches of an earlier part.
 * - `hasAttribute`/`removeAttribute` read and write the `props` bag (false, null and undefined count as absent;
 *   removing `id` also clears `node.id`), not a separate attribute store.
 * - `addEventListener`/`removeEventListener` on nodes and `document` are no-ops: they store nothing and never
 *   dispatch; tests drive handlers through props (`onClick`, `onKeyDown`, …) with `mouseClick`, `keyDown`,
 *   `typeText` and `fireBubble`.
 * - `Portal` renders its children inline in the same tree, with no separate mount target or ordering.
 * - The focus order is only what the test fires: `mouseClick` fires the real order — `pointerdown`, then `focus()`
 *   (which bubbles `focusout` on the old node with relatedTarget new, sets `activeElement`, then bubbles `focusin` on
 *   the new node with relatedTarget old), then pointerup and `click` — and respects a cancelled `pointerdown` (no
 *   focus move). A programmatic `node.focus()` fires the same focusout/focusin pair. `tabTo` models the browser's Tab
 *   order: the Tab keydown (through the test's press callback), then a microtask checkpoint, then the focus move
 *   (unless the keydown was cancelled). It does NOT dispatch
 *   `mousedown`/`mouseup`/`focus`/`blur` events (only pointerdown/pointerup/click and focusout/focusin), clicks a
 *   disabled node if `click` is called on it (a browser would not), and focuses any element that is not `disabled` —
 *   it does not enforce native focusability or tab order (the screen's own checks are what tests pin). No capture
 *   listeners, no event delegation beyond bubbling, and disabled controls take no focus.
 * - `select()` sets `selectionStart`/`selectionEnd` only and does NOT change `activeElement` (a browser's
 *   `input.select()` focuses too; leaving it out keeps an explicit `focus()` call pinned by the tests).
 * - `removeNode`/`remove()` clear `activeElement` when it points inside the removed subtree.
 * - Globals: tests install `document` with `installTestDom` and restore it with the returned cleanup; the shim module
 *   captures `globalThis.document` when it is imported, so install the document before importing compiled screens.
 */
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";

/** A plain element or text node of the shimmed DOM. */
export interface DomNode {
  kind: "el" | "text";
  tag?: string;
  text?: string;
  props?: Record<string, unknown>;
  children?: DomNode[];
  parent?: DomNode | null;
  id?: string;
  value?: string;
  disabled?: boolean;
  selectionStart?: number;
  selectionEnd?: number;
  focus?: () => void;
  select?: () => void;
  click?: () => void;
  contains?: (other: DomNode | null) => boolean;
  querySelector?: (sel: string) => DomNode | null;
  scrollIntoView?: () => void;
  setAttribute?: (name: string, value: unknown) => void;
  getAttribute?: (name: string) => unknown;
}

/** The document object the shimmed nodes and the compiled screen see as `document`. */
export interface TestDom {
  activeElement: DomNode | null;
  body: DomNode;
  visibilityState: "visible" | "hidden";
  addEventListener(type: string, fn: unknown): void;
  removeEventListener(type: string, fn: unknown): void;
  setRoot(root: DomNode): void;
  root(): DomNode | null;
  querySelector(sel: string): DomNode | null;
  querySelectorAll(sel: string): DomNode[];
  getElementById(id: string): DomNode | null;
}

/** Whether `root` is `node` or one of its ancestors. */
export const contains = (root: DomNode | null | undefined, node: DomNode | null | undefined): boolean => {
  for (let cur = node ?? null; cur; cur = cur.parent ?? null) if (cur === root) return true;
  return false;
};

/** Visits a node and every descendant. */
export const walkDom = (node: DomNode, f: (n: DomNode) => void): void => {
  f(node);
  for (const c of node.children ?? []) walkDom(c, f);
};

const matchPart = (n: DomNode, part: string): boolean => {
  if (n.kind !== "el") return false;
  const m = /^\[data-item="([^"]+)"\](?:\s+([a-z]+))?$/.exec(part.trim());
  if (m) return n.props?.["data-item"] === m[1] && (!m[2] || n.tag === m[2]);
  if (part.startsWith("#")) return n.id === part.slice(1);
  return n.tag === part.trim();
};

/** Builds the shim document and the node factory it hands the universal renderer. */
export function createTestDom(): TestDom {
  let root: DomNode | null = null;
  const body: DomNode = { kind: "el", tag: "body", props: {}, children: [], parent: null, id: "" };
  const doc: TestDom = {
    activeElement: null,
    body,
    visibilityState: "visible",
    addEventListener() {},
    removeEventListener() {},
    setRoot(r) {
      root = r;
    },
    root: () => root,
    querySelector(sel) {
      if (!root) return null;
      const parts = sel.trim().split(/\s+/);
      let scope: DomNode[] = [root];
      for (const part of parts) {
        const next: DomNode[] = [];
        for (const s of scope) walkDom(s, (node) => { if (node !== s && matchPart(node, part)) next.push(node); });
        if (!next.length) return null;
        scope = next;
      }
      return scope[0] ?? null;
    },
    querySelectorAll(sel) {
      if (!root) return [];
      const parts = sel.trim().split(/\s+/);
      let scope: DomNode[] = [root];
      for (const part of parts) {
        const next: DomNode[] = [];
        for (const s of scope) walkDom(s, (node) => { if (node !== s && matchPart(node, part)) next.push(node); });
        scope = next;
      }
      return scope;
    },
    getElementById(id) {
      if (!root) return null;
      let found: DomNode | null = null;
      walkDom(root, (n) => { if (!found && n.id === id) found = n; });
      return found;
    },
  };
  return doc;
}

/** Makes one element node bound to `doc` (`focus` sets activeElement unless disabled; `select` sets selection only). */
export function makeNode(doc: TestDom, tag: string): DomNode {
  const n: DomNode = {
    kind: "el",
    tag,
    props: {},
    children: [],
    parent: null,
    id: "",
    value: "",
    disabled: false,
    selectionStart: 0,
    selectionEnd: 0,
    setAttribute(name, value) {
      n.props![name] = value;
      if (name === "id") n.id = String(value);
    },
    getAttribute(name) {
      return n.props?.[name] ?? null;
    },
    focus() {
      if (n.disabled) return;
      const prev = doc.activeElement;
      if (prev === n) return;
      if (prev) fireBubble(prev, handlerNames("onFocusOut"), { type: "focusout", relatedTarget: n });
      doc.activeElement = n;
      fireBubble(n, handlerNames("onFocusIn"), { type: "focusin", relatedTarget: prev });
    },
    select() {
      n.selectionStart = 0;
      n.selectionEnd = String(n.value ?? "").length;
    },
    click() {
      if (n.disabled) return;
      fireBubble(n, handlerNames("onClick"), { type: "click", button: 0 });
    },
    contains(other) {
      return contains(n, other);
    },
    querySelector(sel) {
      const parts = sel.trim().split(/\s+/);
      let scope: DomNode[] = [n];
      for (const part of parts) {
        const next: DomNode[] = [];
        for (const s of scope) walkDom(s, (node) => { if (node !== s && matchPart(node, part)) next.push(node); });
        scope = next;
      }
      return scope[0] ?? null;
    },
    scrollIntoView() {},
  };
  return n;
}

/** Removes `node` from its parent, clearing `doc.activeElement` when it points inside `node`. */
export function removeNode(doc: TestDom, node: DomNode): void {
  if (doc.activeElement && contains(node, doc.activeElement)) doc.activeElement = null;
  const parent = node.parent;
  if (!parent?.children) return;
  const i = parent.children.indexOf(node);
  if (i >= 0) parent.children.splice(i, 1);
  node.parent = null;
}

/** Installs `doc` as `globalThis.document`; answers the cleanup that restores the previous value. */
export function installTestDom(doc: TestDom): () => void {
  const g = globalThis as Record<string, unknown>;
  const prior = g.document;
  g.document = doc;
  return () => {
    if (prior === undefined) delete g.document;
    else g.document = prior;
  };
}

export interface TestEvent {
  type?: string;
  target?: DomNode | null;
  relatedTarget?: DomNode | null;
  key?: string;
  code?: string;
  defaultPrevented?: boolean;
  stopPropagation?(): void;
  stopImmediatePropagation?(): void;
  immediateStopped?: boolean;
  preventDefault?(): void;
  [k: string]: unknown;
}

/** Fires an event from `node` up its ancestors, calling each handler named in `names` with `currentTarget` set. */
export function fireBubble(node: DomNode, names: readonly string[], init: Omit<TestEvent, "target">): { defaultPrevented: boolean; stopped: boolean } {
  const ev: TestEvent = { ...init, target: node };
  let stopped = false;
  let defaultPrevented = false;
  ev.preventDefault = () => {
    defaultPrevented = true;
    ev.defaultPrevented = true;
  };
  ev.stopPropagation = () => {
    stopped = true;
  };
  for (let cur: DomNode | null | undefined = node; cur && !stopped; cur = cur.parent ?? null) {
    ev.currentTarget = cur;
    for (const name of names) {
      const h = cur.props?.[name] as ((e: TestEvent) => void) | undefined;
      if (typeof h === "function") h(ev);
      if (stopped) break;
    }
  }
  return { defaultPrevented, stopped };
}

/** One handler prop's event names (Solid JSX keeps the given casing; lowercase is accepted too). */
export const handlerNames = (prop: string): readonly string[] => [prop, prop.toLowerCase()];

/** Fires pointerdown, focusout/focusin with relatedTarget, focus, pointerup and click — the real mouse order. */
export function mouseClick(doc: TestDom, node: DomNode): void {
  const root = doc.root();
  if (root && !contains(root, node)) return; // the node is not in the document: no click reaches it
  const down = fireBubble(node, handlerNames("onPointerDown"), { type: "pointerdown", pointerId: 1, button: 0 });
  if (!down.defaultPrevented) node.focus?.(); // focus fires focusout (old, relatedTarget new), sets activeElement, fires focusin (new)
  if (root && !contains(root, node)) return; // removed by the focus change: a real browser never clicks it
  fireBubble(node, handlerNames("onPointerUp"), { type: "pointerup", pointerId: 1, button: 0 });
  fireBubble(node, handlerNames("onClick"), { type: "click", button: 0 });
}

/**
 * The browser's Tab order: fires its Tab keydown through `press` (so a test can deliver the event to window
 * listeners), waits a microtask checkpoint (Chrome runs microtasks queued by the keydown handler before the default
 * Tab focus move), then moves focus to `target` unless the keydown was cancelled. Answers whether focus moved.
 */
export async function tabTo(doc: TestDom, target: DomNode, press?: (ev: TestEvent) => void): Promise<boolean> {
  let prevented = false;
  const ev: TestEvent = {
    type: "keydown",
    key: "Tab",
    code: "Tab",
    target: doc.activeElement,
    relatedTarget: null,
    defaultPrevented: false,
    immediateStopped: false,
    preventDefault() {
      prevented = true;
      ev.defaultPrevented = true;
    },
    stopPropagation() {},
    stopImmediatePropagation() {
      ev.immediateStopped = true;
    },
  };
  press?.(ev);
  await new Promise<void>((r) => queueMicrotask(r));
  if (prevented) return false;
  target.focus?.();
  return doc.activeElement === target;
}

/** Fires a click without pointer/focus events (programmatic activation: Enter on a focused button). */
export function click(node: DomNode): void {
  fireBubble(node, handlerNames("onClick"), { type: "click", button: 0 });
}

/** Fires pointerdown only and reports whether its handler cancelled the default (no focus move then). */
export function pointerDown(node: DomNode): { defaultPrevented: boolean } {
  const r = fireBubble(node, handlerNames("onPointerDown"), { type: "pointerdown", pointerId: 1, button: 0 });
  return { defaultPrevented: r.defaultPrevented };
}

/** Fires keydown on the nearest ancestor (bubbles) with `key` and `target`. */
export function keyDown(target: DomNode, key: string): { defaultPrevented: boolean } {
  const r = fireBubble(target, handlerNames("onKeyDown"), { type: "keydown", key, relatedTarget: null });
  return { defaultPrevented: r.defaultPrevented };
}

/** Fires input on an input node after setting its value, calling its onInput handler with the real event shape. */
export function typeText(node: DomNode, text: string): void {
  node.value = text;
  fireBubble(node, handlerNames("onInput"), { type: "input", currentTarget: node });
}

/** Every element matching a predicate under `root`. */
export const findAll = (root: DomNode, pred: (n: DomNode) => boolean): DomNode[] => {
  const out: DomNode[] = [];
  walkDom(root, (n) => { if (pred(n)) out.push(n); });
  return out;
};

/** Elements carrying `data-item="<mark>"`. */
export const byMark = (root: DomNode, mark: string): DomNode[] => findAll(root, (n) => n.kind === "el" && n.props?.["data-item"] === mark);

/** The text content of a node. */
export const textOf = (node: DomNode): string => {
  let t = "";
  walkDom(node, (n) => { if (n.kind === "text") t += n.text ?? ""; });
  return t;
};

/** Elements of one tag whose trimmed text equals `text`. */
export const byText = (root: DomNode, tag: string, text: string): DomNode | undefined =>
  findAll(root, (n) => n.kind === "el" && n.tag === tag && textOf(n).trim() === text)[0];

/** A temporary universal-renderer compiler for a tree's .tsx modules; dispose removes its temp directory. */
export function createUniversalCompiler(rootDir: string): { out: string; shimUrl: string; compile(file: string): string; dispose(): void } {
  void rootDir;
  const OUT = mkdtempSync(join(tmpdir(), "sova-universal-dom-"));
  const cleanup = () => rmSync(OUT, { recursive: true, force: true });
  process.on("exit", cleanup);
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
  // Under Node/Bun's "node" condition these resolve to the server builds; the universal renderer needs the
  // client builds for effects and signals to react.
  const solidUrl = new URL("./solid.js", import.meta.resolve("solid-js")).href;
  const webUrl = new URL("./web.js", import.meta.resolve("solid-js/web")).href;
  const universalSrc = readFileSync(new URL("./universal.js", import.meta.resolve("solid-js/universal")), "utf8").replace(
    /from ['"]solid-js['"]/g,
    `from ${JSON.stringify(solidUrl)}`,
  );
  const universalUrl = pathToFileURL(join(OUT, "universal-client.mjs")).href;
  writeFileSync(join(OUT, "universal-client.mjs"), universalSrc);
  const shim = join(OUT, "universal-shim.mjs");
  writeFileSync(
    shim,
    `import { createRenderer } from ${JSON.stringify(universalUrl)};
import { createMemo, untrack } from ${JSON.stringify(solidUrl)};
import * as web from ${JSON.stringify(webUrl)};
const doc = globalThis.document;
const fire = (node, names, init) => {
  const ev = { ...init, target: node, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; }, stopPropagation() { ev.stopped = true; } };
  for (let cur = node; cur && !ev.stopped; cur = cur.parent) {
    ev.currentTarget = cur;
    for (const name of names) {
      const h = cur.props && cur.props[name];
      if (typeof h === "function") h(ev);
      if (ev.stopped) break;
    }
  }
  return ev;
};
const mk = (tag) => {
  const n = {
    kind: "el", tag, props: {}, children: [], parent: null, id: "", value: "", disabled: false,
    selectionStart: 0, selectionEnd: 0,
    setAttribute(name, value) { this.props[name] = value; if (name === "id") this.id = String(value); },
    getAttribute(name) { return this.props[name] ?? null; },
    hasAttribute(name) { const v = this.props[name]; return v !== undefined && v !== null && v !== false; },
    removeAttribute(name) { delete this.props[name]; if (name === "id") this.id = ""; },
    addEventListener() {},
    removeEventListener() {},
    focus() {
      if (this.disabled) return;
      const prev = doc ? doc.activeElement : null;
      if (prev === this) return;
      if (prev) fire(prev, ["onFocusOut", "onfocusout"], { type: "focusout", relatedTarget: this });
      if (doc) doc.activeElement = this;
      fire(this, ["onFocusIn", "onfocusin"], { type: "focusin", relatedTarget: prev });
    },
    select() { this.selectionStart = 0; this.selectionEnd = String(this.value ?? "").length; },
    click() { if (this.disabled) return; fire(this, ["onClick", "onclick"], { type: "click", button: 0 }); },
    contains(other) { for (let c = other; c; c = c.parent) if (c === this) return true; return false; },
    querySelector(sel) { return find(this, sel); },
    querySelectorAll(sel) { return findAll(this, sel); },
    scrollIntoView() {},
  };
  return n;
};
const contains = (root, node) => { for (let c = node; c; c = c.parent) if (c === root) return true; return false; };
const remove = (node) => {
  if (doc && doc.activeElement && contains(node, doc.activeElement)) doc.activeElement = null;
  if (!node.parent) return;
  const i = node.parent.children.indexOf(node);
  if (i >= 0) node.parent.children.splice(i, 1);
  node.parent = null;
};
const walk = (n, f) => { f(n); for (const c of n.children ?? []) walk(c, f); };
const matchSel = (n, part) => {
  if (n.kind !== "el") return false;
  const m = /^\\[data-item="([^"]+)"\\](?:\\s+([a-z]+))?$/.exec(part.trim());
  if (m) return n.props["data-item"] === m[1] && (!m[2] || n.tag === m[2]);
  if (part.startsWith("#")) return n.id === part.slice(1);
  return n.tag === part.trim();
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
const findAll = (root, sel) => {
  const parts = sel.trim().split(/\\s+/);
  let scope = [root];
  for (const part of parts) {
    const next = [];
    for (const s of scope) walk(s, (n) => { if (n !== s && matchSel(n, part)) next.push(n); });
    if (!next.length) return [];
    scope = next;
  }
  return scope;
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
    // A select's value is its selected option's value (as a browser's select.value is).
    if (node.tag === "option" && node.props.selected === true && parent.tag === "select") parent.value = String(node.props.value ?? "");
  },
  removeNode: (parent, node) => remove(node),
  setProperty(node, name, value) {
    node.props[name] = value;
    if (name === "id") node.id = value == null ? "" : String(value);
    if (name === "value") node.value = value == null ? "" : String(value);
    if (name === "disabled") node.disabled = !!value;
    if (name === "selected" && node.tag === "option" && node.parent?.tag === "select") {
      if (value === true) node.parent.value = String(node.props.value ?? "");
      else if (node.parent.value === String(node.props.value ?? "")) {
        const picked = node.parent.children.find((c) => c.tag === "option" && c.props.selected === true);
        node.parent.value = picked ? String(picked.props.value ?? "") : "";
      }
    }
  },
  getParentNode: (n) => n.parent,
  getFirstChild: (n) => n.children[0] ?? null,
  getNextSibling(n) {
    const p = n.parent; if (!p) return null;
    const i = p.children.indexOf(n); return p.children[i + 1] ?? null;
  },
});
const baseRender = renderer.render;
// Rendering into a root replaces what was drawn there before (so a disposed fixture's nodes don't linger under a new one).
export const render = (code, element) => {
  for (const c of [...(element.children ?? [])]) if (c.parent === element) remove(c);
  return baseRender(code, element);
};
export const { insert, spread, createElement, createTextNode, insertNode, setProp, mergeProps, effect, memo, createComponent, use } = renderer;
export const Show = web.Show, For = web.For, Switch = web.Switch, Match = web.Match, Index = web.Index;
export const Dynamic = (props) => {
  const component = createMemo(() => props.component);
  return createMemo(() => {
    const c = component();
    if (typeof c === "function") return untrack(() => c(props));
    const el = createElement(c);
    spread(el, () => {
      const rest = {};
      for (const k in props) if (k !== "component") rest[k] = props[k];
      return rest;
    }, false);
    return el;
  });
};
export const isServer = false;
export const Portal = (props) => props.children;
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
  const compile = (file: string): string => {
    const prior = compiled.get(file);
    if (prior) return prior;
    const locate = (spec: string, from: string): string => {
      if (spec.endsWith(".css")) return stubUrl;
      if (spec === "solid-js/web") return shimUrl;
      if (spec === "solid-js") return solidUrl;
      if (spec === "solid-js/store") return new URL("./store.js", import.meta.resolve("solid-js/store")).href;
      if (!spec.startsWith(".")) return import.meta.resolve(spec);
      const base = join(dirname(from), spec);
      const found = EXTS.map((e) => base + e).find((p) => existsSync(p) && statSync(p).isFile());
      if (!found) throw new Error(`universal-dom: ${spec} from ${from} not found`);
      // A .ts module that creates Solid roots or resources (createRoot/createResource: the shared read and the live
      // delegate options) must run on the client build for them to fetch and update; other .ts modules stay raw so
      // their caches are the very ones a test seeds (one module instance).
      const clientSolidNeeded = (file: string): boolean => /\b(?:createRoot|createResource)\s*\(/.test(readFileSync(file, "utf8"));
      return pathToFileURL(found.endsWith(".tsx") || (found.endsWith(".ts") && clientSolidNeeded(found)) ? compile(found) : found).href;
    };
    const out = join(OUT, `${n++}-${file.split("/").pop()!.replace(/\.tsx?$/, ".mjs")}`);
    compiled.set(file, out);
    const ts = esbuild.transformSync(readFileSync(file, "utf8"), { loader: file.endsWith(".tsx") ? "tsx" : "ts", jsx: "preserve", target: "es2022" });
    const code = String(babel.transformSync(ts.code, { sourceType: "module", presets: [[solidPreset, { generate: "universal", moduleName: shimUrl }]], filename: file }).code);
    writeFileSync(out, code.replace(SPECIFIER, (_m, head: string, q: string, spec: string) => `${head}${q}${locate(spec, file)}${q}`));
    return out;
  };
  return { out: OUT, shimUrl, compile, dispose: cleanup };
}
