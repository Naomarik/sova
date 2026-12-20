/**
 * The generated user-action proof tests' runner (test-only). It mounts a Settings screen at every openable address
 * the size guard lists, records which lazy chunks load through the frozen test-only loader hook in its chunk loader,
 * and checks the registry's contract:
 *   - no user-action chunk loads at an address its entry does not list (and none loads before its click when
 *     addresses is []);
 *   - a part that loads at a listed address is proven there without a click; otherwise the registry's declared click
 *     target must load it;
 *   - click targets resolve exactly (accessible name precedence: aria-labelledby, then aria-label, then text), must be
 *     real enabled, visible controls, and the other user-action chunks the click loads must equal click.loads exactly.
 *
 * Each mount runs in its own node:vm realm with fresh globals, document (and document listeners), localStorage,
 * timer queue and a freshly evaluated world module and screen module graph; compiled CJS/vm.Script code is cached
 * once per run. Timers drain in due order through a 60 s virtual horizon: intervals fire every due tick, a timer
 * left pending/active past the horizon after unmount cleanup fails closed, and timers/loads after unmount fail.
 * KNOWN LIMIT (R9, out of scope): host objects/modules shared by reference across realms (Response, solid-js
 * exports such as sharedConfig) can carry state and hide a load; isolating them needs a deliberate host-surface change.
 * KNOWN LIMIT (FR4-R1 Y2, out of scope): a world fixture that directly calls the test-only loader hook
 * (globalThis.__sovaLoadChunk) with an existing target key is deliberate plumbing; world import graphs reaching a
 * user-action target are rejected statically, and the hook records only after the target module evaluates successfully.
 * No DOM or browser is needed.
 */
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import vm from "node:vm";
import { sameClickTarget, validateUserActionWorld, type ProofClick, type ProofSpec } from "../../../scripts/user-action-proofs";
import { validateSaveEdit } from "../../../scripts/save-trigger";
import type { Decl } from "../../../shared/settings/declare";
import { sourceDynamicImports } from "../../../scripts/source-dynamic-imports";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const EXTS = ["", ".tsx", ".ts", ".mjs", ".js", ".json", "/index.tsx", "/index.ts"];
const req = createRequire(import.meta.url);
const esbuild = req(req.resolve("esbuild", { paths: [dirname(req.resolve("tsx"))] })) as { transformSync(src: string, opts: Record<string, unknown>): { code: string } };
const viteSolid = dirname(req.resolve("vite-plugin-solid"));
const babel = req(req.resolve("@babel/core", { paths: [viteSolid] })) as { transformSync(src: string, opts: Record<string, unknown>): { code: string | null } };
const solidPreset = req(req.resolve("babel-preset-solid", { paths: [viteSolid] }));

// ---------------------------------------------------------------------------------------------------------------
// The shimmed DOM (adapted from src/lib/test-dom-shim.test.helper.ts; test-only, no layout or real browser APIs).
// ---------------------------------------------------------------------------------------------------------------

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
  contains?: (other: DomNode | null) => boolean;
  querySelector?: (sel: string) => DomNode | null;
  scrollIntoView?: () => void;
  setAttribute?: (name: string, value: unknown) => void;
  getAttribute?: (name: string) => unknown;
}

export interface TestDom {
  activeElement: DomNode | null;
  body: DomNode;
  documentElement?: DomNode;
  visibilityState: "visible" | "hidden";
  title?: string;
  addEventListener(type: string, fn: unknown): void;
  removeEventListener(type: string, fn: unknown): void;
  setRoot(root: DomNode): void;
  root(): DomNode | null;
  createElement(tag: string): DomNode;
  createTextNode(text: string): DomNode;
  querySelector(sel: string): DomNode | null;
  querySelectorAll(sel: string): DomNode[];
  getElementById(id: string): DomNode | null;
}

const containsNode = (root: DomNode | null | undefined, node: DomNode | null | undefined): boolean => {
  for (let cur = node ?? null; cur; cur = cur.parent ?? null) if (cur === root) return true;
  return false;
};
const walkDom = (node: DomNode, f: (n: DomNode) => void): void => {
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
const queryIn = (root: DomNode, sel: string): DomNode[] => {
  const parts = sel.trim().split(/\s+/);
  let scope: DomNode[] = [root];
  for (const part of parts) {
    const next: DomNode[] = [];
    for (const s of scope) walkDom(s, (node) => { if (node !== s && matchPart(node, part)) next.push(node); });
    if (!next.length) return [];
    scope = next;
  }
  return scope;
};

const listenersOf = new WeakMap<TestDom, Map<string, Set<unknown>>>();

export function createTestDom(): TestDom {
  let root: DomNode | null = null;
  const body: DomNode = { kind: "el", tag: "body", props: {}, children: [], parent: null, id: "" };
  const doc: TestDom = {
    activeElement: null,
    body,
    documentElement: { kind: "el", tag: "html", props: {}, children: [body], parent: null, id: "" },
    visibilityState: "visible",
    title: "",
    addEventListener(type, fn) {
      let map = listenersOf.get(doc);
      if (!map) listenersOf.set(doc, (map = new Map()));
      let set = map.get(type);
      if (!set) map.set(type, (set = new Set()));
      set.add(fn);
    },
    removeEventListener(type, fn) {
      listenersOf.get(doc)?.get(type)?.delete(fn);
    },
    setRoot(r) {
      root = r;
    },
    root: () => root,
    createElement(tag) {
      return makeNode(doc, tag);
    },
    createTextNode(text) {
      return { kind: "text", text: String(text), parent: null };
    },
    querySelector(sel) {
      return root ? (queryIn(root, sel)[0] ?? null) : null;
    },
    querySelectorAll(sel) {
      return root ? queryIn(root, sel) : [];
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
      doc.activeElement = n;
    },
    select() {
      n.selectionStart = 0;
      n.selectionEnd = String(n.value ?? "").length;
    },
    contains(other) {
      return containsNode(n, other);
    },
    querySelector(sel) {
      return queryIn(n, sel)[0] ?? null;
    },
    scrollIntoView() {},
  };
  return n;
}

export function findAll(root: DomNode, pred: (n: DomNode) => boolean): DomNode[] {
  const out: DomNode[] = [];
  walkDom(root, (n) => { if (pred(n)) out.push(n); });
  return out;
}
export const textOf = (node: DomNode): string => (node.kind === "text" ? node.text ?? "" : (node.children ?? []).map(textOf).join(""));
const normText = (s: string): string => s.replace(/\s+/g, " ").trim();

// Visibility and enabled rules (FR1-R5): style strings/objects/arrays, hidden, inert, aria-hidden; disabled in any
// present/truthy form, aria-disabled, disabled fieldset outside its first legend.
function styleText(style: unknown): string {
  if (style == null) return "";
  if (typeof style === "string") return style;
  if (Array.isArray(style)) return style.map(styleText).join(";");
  if (typeof style === "object") {
    return Object.entries(style as Record<string, unknown>)
      .map(([k, v]) => `${k.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`)}:${typeof v === "string" || typeof v === "number" ? v : ""}`)
      .join(";");
  }
  return "";
}
const hiddenOf = (node: DomNode): boolean => {
  for (let cur: DomNode | null | undefined = node; cur; cur = cur.parent ?? null) {
    const p = cur.props ?? {};
    if (Object.hasOwn(p, "hidden") && p.hidden !== false && p.hidden !== undefined) return true;
    if (Object.hasOwn(p, "inert") && p.inert !== false && p.inert !== undefined) return true;
    const aria = p["aria-hidden"] ?? p.ariaHidden;
    if (aria === true || String(aria ?? "").toLowerCase() === "true") return true;
    const st = styleText(p.style).replace(/\s+/g, "").toLowerCase();
    if (st.includes("display:none") || st.includes("visibility:hidden")) return true;
    if (/(?:^|;)opacity:0(?:[;.]|$)/.test(st) || st.endsWith("opacity:0")) return true;
  }
  return false;
};
const presentTruthy = (v: unknown): boolean => v !== undefined && v !== null && v !== false;
const ownDisabled = (n: DomNode): boolean => {
  if (n.disabled === true) return true;
  const p = n.props ?? {};
  if (Object.hasOwn(p, "disabled") && presentTruthy(p.disabled)) return true;
  const aria = p["aria-disabled"] ?? p.ariaDisabled;
  return aria === true || String(aria ?? "").toLowerCase() === "true";
};
const disabledOf = (node: DomNode): boolean => {
  if (ownDisabled(node)) return true;
  for (let cur: DomNode | null | undefined = node; cur; cur = cur.parent ?? null) {
    const p = cur.props ?? {};
    const aria = p["aria-disabled"] ?? p.ariaDisabled;
    if (aria === true || String(aria ?? "").toLowerCase() === "true") return true;
    if (cur.tag === "fieldset" && (cur.disabled === true || (Object.hasOwn(p, "disabled") && presentTruthy(p.disabled)))) {
      const legend = (cur.children ?? []).find((c) => c.kind === "el" && c.tag === "legend");
      if (!legend || !containsNode(legend, node)) return true;
    }
  }
  return false;
};

const CLICKABLE_ROLES = new Set(["button", "tab", "radio", "checkbox", "option", "menuitem", "switch"]);
const isClickable = (n: DomNode): boolean =>
  n.kind === "el" && ((n.tag === "button" || n.tag === "a" || n.tag === "label" || n.tag === "summary" || n.tag === "option") || ["input", "select", "textarea"].includes(n.tag ?? "") || CLICKABLE_ROLES.has(String(n.props?.role ?? "")));

/** A real click target (FR1-R6): button, a[href], non-hidden input, or a keyboard-reachable role=button with a key handler. */
const isRealControl = (n: DomNode): boolean => {
  if (n.kind !== "el") return false;
  const p = n.props ?? {};
  if (n.tag === "button") return true;
  if (n.tag === "a") return p.href !== undefined && p.href !== null && String(p.href).length > 0;
  if (n.tag === "input") return String(p.type ?? "text").toLowerCase() !== "hidden";
  // FR-6: a native <summary> is keyboard-operable only as the direct child of its <details>.
  if (n.tag === "summary") return n.parent?.kind === "el" && n.parent.tag === "details";
  if (String(p.role ?? "") === "button") {
    const raw = p.tabindex ?? p.tabIndex;
    const ti = typeof raw === "number" ? raw : Number(raw);
    if (!Number.isFinite(ti) || ti < 0) return false;
    return typeof p.onKeyDown === "function" || typeof p.onkeydown === "function" || typeof p.onKeyUp === "function" || typeof p.onkeyup === "function" || typeof p.onKeyPress === "function" || typeof p.onkeypress === "function";
  }
  return false;
};

/** The accessible name (FR1-R6): aria-labelledby, then aria-label, then wrapping label, then text content. */
const accessibleName = (root: DomNode, node: DomNode): string => {
  const p = node.props ?? {};
  const labelledby = p["aria-labelledby"] ?? p.ariaLabelledby;
  if (typeof labelledby === "string" && labelledby.trim()) {
    const ids = labelledby.trim().split(/\s+/);
    const refs = findAll(root, (n) => n.kind === "el" && !!n.id && ids.includes(n.id));
    if (refs.length) return normText(refs.map(textOf).join(" "));
  }
  const label = p["aria-label"] ?? p.ariaLabel;
  if (typeof label === "string" && label.trim()) return normText(label);
  const own = normText(textOf(node));
  if (own) return own;
  for (let cur: DomNode | null | undefined = node.parent; cur; cur = cur.parent ?? null) {
    if (cur.kind === "el" && cur.tag === "label") return normText(textOf(cur));
  }
  return "";
};

export function mouseClick(doc: TestDom, node: DomNode): void {
  if (disabledOf(node)) return;
  const root = doc.root();
  if (root && !containsNode(root, node)) return;
  const fire = (names: string[], type: string): { defaultPrevented: boolean; stopped: boolean } => {
    let defaultPrevented = false;
    let stopped = false;
    const ev: Record<string, unknown> = {
      type,
      target: node,
      get defaultPrevented() { return defaultPrevented; },
      preventDefault() { defaultPrevented = true; },
      stopPropagation() { stopped = true; },
      stopImmediatePropagation() { stopped = true; },
    };
    for (let cur: DomNode | null | undefined = node; cur && !stopped; cur = cur.parent ?? null) {
      ev.currentTarget = cur;
      for (const name of names) {
        const h = cur.props?.[name] as ((e: unknown) => void) | undefined;
        if (typeof h === "function") h(ev);
        if (stopped) break;
      }
    }
    if (!stopped) {
      const set = listenersOf.get(doc)?.get(type);
      if (set) {
        ev.currentTarget = doc;
        for (const fn of [...set]) (fn as (e: unknown) => void)(ev);
      }
    }
    return { defaultPrevented, stopped };
  };
  const down = fire(["onPointerDown", "onpointerdown"], "pointerdown");
  if (!down.defaultPrevented) node.focus?.();
  if (root && !containsNode(root, node)) return;
  fire(["onPointerUp", "onpointerup"], "pointerup");
  const click = fire(["onClick", "onclick"], "click");
  // Native checkbox/radio activation: the click toggles the box and fires change/input unless prevented (the rows'
  // aria-disabled click calls preventDefault, so nothing flips or saves).
  const type = String(node.props?.type ?? "").toLowerCase();
  if (node.tag === "input" && (type === "checkbox" || type === "radio") && !click.defaultPrevented) {
    const box = node as DomNode & { checked?: boolean };
    box.checked = type === "checkbox" ? !box.checked : true;
    fire(["onChange", "onchange"], "change");
    fire(["onInput", "oninput"], "input");
  }
}

/** Fires a DOM event's handlers from `node` upward, with currentTarget set at each node (test DOM only). */
function fireDomEvent(node: DomNode, names: readonly string[], extra: Record<string, unknown> = {}): void {
  let stopped = false;
  const ev: Record<string, unknown> = {
    type: names[names.length - 1],
    target: node,
    ...extra,
    defaultPrevented: false,
    preventDefault() {},
    stopPropagation() {
      stopped = true;
    },
    stopImmediatePropagation() {
      stopped = true;
    },
  };
  for (let cur: DomNode | null | undefined = node; cur && !stopped; cur = cur.parent ?? null) {
    ev.currentTarget = cur;
    for (const name of names) {
      const h = cur.props?.[name] as ((e: unknown) => void) | undefined;
      if (typeof h === "function") h(ev);
      if (stopped) break;
    }
  }
}

const rowKeyOf = (value: unknown): string => (value === null ? "null" : String(value));

/** Edits a declared setting through its row's own real control handler (the page's form binding), never a store write. */
function editRowValue(root: DomNode, setting: string, decl: Decl, value: unknown): { ok: true } | { ok: false; error: string } {
  if (decl.kind === "action" || decl.kind === "fact") return { ok: false, error: `setting "${setting}" is a ${decl.kind}, not an editable setting` };
  const rows = findAll(root, (n) => n.kind === "el" && n.props?.["data-item"] === setting);
  const row = rows.find((r) =>
    findAll(r, (n) => n.kind === "el" && ["input", "select", "textarea", "button"].includes(n.tag ?? "")).length > 0,
  );
  if (!row) return { ok: false, error: `no row with data-item "${setting}" carrying a control` };
  if (hiddenOf(row)) return { ok: false, error: `the row for "${setting}" is hidden` };
  const controls = findAll(row, (n) => n.kind === "el" && ["input", "select", "textarea"].includes(n.tag ?? "") && !hiddenOf(n));
  if (!controls.length) {
    const buttons = findAll(row, (n) => n.kind === "el" && n.tag === "button" && !hiddenOf(n) && !disabledOf(n));
    if (buttons.length === 1) {
      const button = buttons[0]!;
      fireDomEvent(button, ["onClick", "onclick"], { target: button });
      return { ok: true };
    }
    return { ok: false, error: `the row for "${setting}" draws no control${buttons.length ? ` (${buttons.length} buttons, ambiguous)` : ""}` };
  }
  const enabled = controls.filter((n) => !disabledOf(n));
  if (!enabled.length) return { ok: false, error: `the control for "${setting}" is disabled or hidden` };
  const setChecked = (node: DomNode, checked: boolean) => {
    (node as unknown as Record<string, unknown>).checked = checked;
    fireDomEvent(node, ["onChange", "onchange"], { checked });
  };
  if (decl.kind === "switch") {
    const boxes = enabled.filter((n) => n.tag === "input" && (String(n.props?.type ?? "").toLowerCase() === "checkbox" || String(n.props?.role ?? "") === "switch"));
    if (boxes.length !== 1) return { ok: false, error: `the row for "${setting}" draws ${boxes.length} switch controls` };
    if (typeof value !== "boolean") return { ok: false, error: `switch edit value for "${setting}" must be true or false` };
    setChecked(boxes[0]!, value);
    return { ok: true };
  }
  if (decl.kind === "choice") {
    const key = rowKeyOf(value);
    const radios = enabled.filter((n) => n.tag === "input" && String(n.props?.type ?? "").toLowerCase() === "radio");
    if (radios.length) {
      const match = radios.find((n) => String(n.props?.value ?? n.value ?? "") === key);
      if (!match) return { ok: false, error: `no choice control for value ${JSON.stringify(value)} in row "${setting}"` };
      setChecked(match, true);
      return { ok: true };
    }
    const select = enabled.find((n) => n.tag === "select");
    if (select) {
      select.value = key;
      fireDomEvent(select, ["onChange", "onchange"], { value: key });
      return { ok: true };
    }
    return { ok: false, error: `the row for "${setting}" draws no choice control` };
  }
  if (decl.kind === "number" || decl.kind === "text") {
    const box = enabled.find((n) => n.tag === "input" || n.tag === "textarea");
    if (!box) return { ok: false, error: `the row for "${setting}" draws no box` };
    const scale = "scale" in decl && typeof (decl as { scale?: unknown }).scale === "number" ? (decl as { scale: number }).scale : 1;
    const raw = decl.kind === "number" ? (typeof value === "number" ? String(value / scale) : String(value)) : value === null ? "" : String(value);
    box.value = raw;
    fireDomEvent(box, ["onInput", "oninput"], { value: raw });
    return { ok: true };
  }
  const control = enabled[0]!;
  if (control.tag === "select") {
    control.value = rowKeyOf(value);
    fireDomEvent(control, ["onChange", "onchange"], { value: control.value });
    return { ok: true };
  }
  if (control.tag === "input" && ["checkbox", "radio"].includes(String(control.props?.type ?? "").toLowerCase())) {
    setChecked(control, Boolean(value));
    return { ok: true };
  }
  const raw = value === null || value === undefined ? "" : String(value);
  control.value = raw;
  fireDomEvent(control, ["onInput", "oninput"], { value: raw });
  return { ok: true };
}

/** Resolves a click target strictly (FR1-R5/R6): exact mark or exact accessible name, a real control, enabled and visible. */
const clickTargetOf = (root: DomNode, click: ProofClick): { node?: DomNode; error?: string } => {
  let matched: DomNode[];
  if (click.mark) {
    matched = findAll(root, (n) => n.kind === "el" && n.props?.["data-item"] === click.mark);
    if (matched.length === 0) return { error: `no element with the declared mark "${click.mark}"` };
    if (matched.length > 1) return { error: `the declared mark "${click.mark}" matches ${matched.length} elements (ambiguous)` };
  } else {
    const want = normText(click.text ?? "");
    const named = findAll(root, isClickable).filter((n) => accessibleName(root, n) === want);
    if (named.length === 0) return { error: `no control with accessible name "${want}"` };
    matched = named.filter(isRealControl);
    if (matched.length === 0) return { error: `the element ${JSON.stringify(click)} is not a real control (button, a[href], non-hidden input, or role=button with tabindex >= 0 and a key handler)` };
    if (matched.length > 1) return { error: `the declared accessible name "${want}" matches ${matched.length} controls (ambiguous)` };
  }
  const node = matched[0]!;
  if (!isRealControl(node)) return { error: `the element ${JSON.stringify(click)} is not a real control (button, a[href], non-hidden input, role=button with tabindex >= 0 and a key handler, or summary directly inside details)` };
  if (disabledOf(node)) return { error: `the control ${JSON.stringify(click)} is disabled` };
  if (hiddenOf(node)) return { error: `the control ${JSON.stringify(click)} is hidden` };
  return { node };
};

// ---------------------------------------------------------------------------------------------------------------
// The CJS compiler: esbuild + Babel once per source module, transformed to CJS and wrapped in a cached vm.Script.
// ---------------------------------------------------------------------------------------------------------------

let sharedShim: { out: string; shimUrl: string } | null = null;
function shimDir(): { out: string; shimUrl: string } {
  if (sharedShim) return sharedShim;
  const OUT = mkdtempSync(join(tmpdir(), "sova-ua-shim-"));
  process.on("exit", () => rmSync(OUT, { recursive: true, force: true }));
  const solidUrl = new URL("./solid.js", import.meta.resolve("solid-js")).href;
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
import { createMemo, untrack, Show as SShow, For as SFor, Switch as SSwitch, Match as SMatch, Index as SIndex } from ${JSON.stringify(solidUrl)};
const g = globalThis;
const contains = (root, node) => { for (let c = node; c; c = c.parent) if (c === root) return true; return false; };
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
const mk = (tag) => ({
  kind: "el", tag, props: {}, children: [], parent: null, id: "", value: "", disabled: false,
  selectionStart: 0, selectionEnd: 0,
  setAttribute(name, value) { this.props[name] = value; if (name === "id") this.id = String(value); },
  getAttribute(name) { return this.props[name] ?? null; },
  focus() { if (this.disabled) return; const doc = g.document; if (doc) doc.activeElement = this; },
  select() { this.selectionStart = 0; this.selectionEnd = String(this.value ?? "").length; },
  contains(other) { return contains(this, other); },
  querySelector(sel) { return find(this, sel); },
  scrollIntoView() {},
});
const remove = (node) => {
  const doc = g.document;
  if (doc && doc.activeElement && contains(node, doc.activeElement)) doc.activeElement = null;
  if (!node.parent) return;
  const i = node.parent.children.indexOf(node);
  if (i >= 0) node.parent.children.splice(i, 1);
  node.parent = null;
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
  removeNode: (parent, node) => remove(node),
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
export const Show = SShow, For = SFor, Switch = SSwitch, Match = SMatch, Index = SIndex;
export const Dynamic = (props) => {
  const component = createMemo(() => props.component);
  return createMemo(() => {
    const c = component();
    if (typeof c === "function") return untrack(() => c(props));
    const el = createElement(c);
    spread(el, () => { const rest = {}; for (const k in props) if (k !== "component") rest[k] = props[k]; return rest; }, false);
    return el;
  });
};
export const isServer = false;
export const style = (node, value) => { node.props.style = value; };
export const className = (node, value) => { node.props.class = value; };
export const classList = (node, value) => { node.props.classList = value; };
export const setAttribute = (node, name, value) => { node.props[name] = value; if (name === "id") node.id = String(value); };
export const setAttributeNS = (node, name, value) => { node.props[name] = value; };
export const setBoolAttribute = (node, name, value) => { node.props[name] = value; };
`,
  );
  sharedShim = { out: OUT, shimUrl: pathToFileURL(shim).href };
  return sharedShim;
}

interface HostModules {
  solid: Record<string, unknown>;
  shim: Record<string, unknown>;
  store: Record<string, unknown>;
}

interface Compiler {
  readonly shimUrl: string;
  readonly pendingByKey: Map<string, string>;
  script(file: string): vm.Script;
}

function createCompiler(sourceRoot: string): Compiler {
  const { shimUrl } = shimDir();
  const pendingByKey = new Map<string, string>();
  const scripts = new Map<string, vm.Script>();
  const keyOf = (file: string): string => relative(sourceRoot, file).split("\\").join("/");
  const resolveStatic = (from: string, spec: string): string | null => {
    const clean = spec.split("?")[0]!;
    if (!clean.startsWith(".") && !clean.startsWith("/") && !clean.startsWith("file://")) return null;
    const base = clean.startsWith("file://") ? fileURLToPath(clean) : clean.startsWith("/") ? clean : join(dirname(from), clean);
    for (const ext of EXTS) {
      const file = base + ext;
      if (existsSync(file) && statSync(file).isFile()) return file;
    }
    return null;
  };

  const compileCjs = (file: string): string => {
    const src = file.endsWith(".json") ? readFileSync(file, "utf8") : readFileSync(file, "utf8");
    if (file.endsWith(".json")) return `module.exports = ${JSON.stringify(JSON.parse(src))};`;
    const isTsx = /\.(tsx|jsx)$/.test(file);
    let raw: string;
    try {
      const ts = esbuild.transformSync(src, { loader: isTsx ? "tsx" : "ts", jsx: "preserve", target: "es2022", sourcefile: file }).code;
      raw = isTsx ? String(babel.transformSync(ts, { sourceType: "module", presets: [[solidPreset, { generate: "universal", moduleName: shimUrl }]], filename: file }).code) : ts;
      raw = raw.replace(/\s+with\s*\{\s*type:\s*["']json["']\s*\}/g, "");
    } catch (err) {
      throw new Error(`user-action proof: could not compile ${file}: ${err instanceof Error ? err.message : String(err)}`);
    }
    // Dynamic imports call the frozen loader hook; their targets are loaded fresh inside each mount's realm.
    const rewritten = raw.replace(/import\s*\(\s*(?:\/\*[\s\S]*?\*\/\s*)?["']([^"']+)["']\s*\)/g, (_m, spec: string) => {
      if (spec.startsWith(".")) {
        const target = resolveStatic(file, spec);
        if (!target) throw new Error(`user-action proof: dynamic import "${spec}" from ${file} not found`);
        pendingByKey.set(keyOf(target), target);
        return `globalThis.__sovaLoadChunk(${JSON.stringify(keyOf(target))})`;
      }
      pendingByKey.set(keyOf(spec), keyOf(spec));
      return `globalThis.__sovaLoadChunk(${JSON.stringify(spec)})`;
    });
    try {
      return esbuild.transformSync(rewritten, { loader: "js", format: "cjs", target: "es2022", sourcefile: file }).code;
    } catch (err) {
      throw new Error(`user-action proof: could not make CJS of ${file}: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const scriptOf = (file: string): vm.Script => {
    const held = scripts.get(file);
    if (held) return held;
    const code = compileCjs(file);
    const script = new vm.Script(`(function(exports, require, module, __filename, __dirname){${code}\n})`, { filename: file });
    scripts.set(file, script);
    return script;
  };
  return { shimUrl, pendingByKey, script: scriptOf };
}

// ---------------------------------------------------------------------------------------------------------------
// One mount's realm: fresh globals, document, localStorage, timer queue, world module and screen module graph.
// ---------------------------------------------------------------------------------------------------------------

const solidUrl = new URL("./solid.js", import.meta.resolve("solid-js")).href;
const storeUrl = new URL("./store.js", import.meta.resolve("solid-js/store")).href;

class RealmResponse {
  ok: boolean;
  status: number;
  statusText: string;
  private body: unknown;
  constructor(body: unknown, init: { status?: number; statusText?: string } = {}) {
    this.body = body;
    this.status = init.status ?? 200;
    this.ok = this.status >= 200 && this.status < 300;
    this.statusText = init.statusText ?? "";
  }
  async json(): Promise<unknown> {
    return typeof this.body === "string" ? JSON.parse(this.body) : this.body;
  }
  async text(): Promise<string> {
    return typeof this.body === "string" ? this.body : JSON.stringify(this.body);
  }
  clone(): RealmResponse {
    return new RealmResponse(this.body, { status: this.status, statusText: this.statusText });
  }
  static json(value: unknown, init?: { status?: number }): RealmResponse {
    return new RealmResponse(value, init);
  }
}

interface RealmTimers {
  schedule(fn: (...args: unknown[]) => void, delay: unknown, args: unknown[], interval?: number): number;
  clear(id: unknown): void;
  drain(): Promise<void>;
  pending(): number;
  beginCleanup(): void;
  endCleanup(): void;
  cleanupScheduled(): string[];
  horizonProblems(): string[];
}

function createTimers(): RealmTimers {
  interface Timer {
    id: number;
    fn: (...args: unknown[]) => void;
    args: unknown[];
    due: number;
    delay: number;
    interval?: number;
    desc: string;
  }
  const horizon = 60_000;
  const maxCallbacks = 300;
  const timers = new Map<number, Timer>();
  let nextId = 1;
  let now = 0;
  let phase: "mount" | "cleanup" | "afterUnmount" = "mount";
  const cleanupTimers: string[] = [];
  const callerLocation = (): string => {
    const stack = new Error().stack ?? "";
    const frames = stack
      .split(/\r?\n/)
      .slice(1)
      .map((line) => line.trim())
      .filter((line) => line.startsWith("at "));
    const user = frames.find((line) => !line.includes("user-action-proof.test.helper.ts") && !line.includes("node:internal") && !line.includes("node:vm"));
    return user ?? "";
  };
  const describe = (fn: (...a: unknown[]) => void, delay: number, interval?: number, where?: string): string => {
    const name = typeof fn === "function" && fn.name ? fn.name : "<anonymous>";
    const loc = where === undefined ? callerLocation() : where;
    const timing = interval !== undefined ? `every ${delay} ms` : `delay ${delay} ms`;
    return `${interval !== undefined ? "interval" : "one-shot"} timer (${timing}, callback "${name}"${loc ? `, scheduled at ${loc}` : ""})`;
  };
  const schedule = (fn: (...args: unknown[]) => void, delay: unknown, args: unknown[], interval?: number): number => {
    const id = nextId++;
    const ms = Math.max(0, Number(delay) || 0);
    const desc = describe(fn, ms, interval);
    if (phase === "cleanup") cleanupTimers.push(desc);
    timers.set(id, { id, fn, args, due: now + ms, delay: ms, desc, ...(interval !== undefined ? { interval: Math.max(1, ms) } : {}) });
    return id;
  };
  const clear = (id: unknown): void => {
    timers.delete(Number(id));
  };
  const drain = async (): Promise<void> => {
    let ran = 0;
    for (;;) {
      let next: Timer | null = null;
      for (const t of timers.values()) {
        if (!next || t.due < next.due || (t.due === next.due && t.id < next.id)) next = t;
      }
      if (!next || next.due > horizon) break;
      if (++ran > maxCallbacks) {
        throw new Error(`the mounted realm's timers did not settle after ${maxCallbacks} callbacks within ${horizon} ms: next is ${next.desc} (${timers.size} still pending)`);
      }
      now = Math.max(now, next.due);
      if (next.interval !== undefined) next.due += next.interval;
      else timers.delete(next.id);
      next.fn(...next.args);
      for (let i = 0; i < 8; i++) await Promise.resolve();
    }
  };
  const pending = (): number => {
    let n = 0;
    for (const t of timers.values()) if (t.due <= horizon) n++;
    return n;
  };
  const beginCleanup = (): void => {
    phase = "cleanup";
  };
  const endCleanup = (): void => {
    phase = "afterUnmount";
  };
  const cleanupScheduled = (): string[] => [...cleanupTimers];
  const horizonProblems = (): string[] => {
    const out: string[] = [];
    const oneShots = [...timers.values()].filter((t) => t.interval === undefined);
    const intervals = [...timers.values()].filter((t) => t.interval !== undefined);
    if (oneShots.length) {
      out.push(`${oneShots.length} one-shot timer${oneShots.length === 1 ? "" : "s"} still pending past the ${horizon} ms horizon: ${oneShots.map((t) => t.desc).join("; ")}`);
    }
    if (intervals.length) {
      out.push(`${intervals.length} interval timer${intervals.length === 1 ? "" : "s"} still active past the ${horizon} ms horizon: ${intervals.map((t) => t.desc).join("; ")}`);
    }
    return out;
  };
  return { schedule, clear, drain, pending, beginCleanup, endCleanup, cleanupScheduled, horizonProblems };
}

interface Realm {
  readonly context: vm.Context;
  readonly document: TestDom;
  readonly recorded: Set<string>;
  readonly hook: (key: string, ...rest: unknown[]) => Promise<unknown>;
  readonly errors: string[];
  readonly timers: RealmTimers;
  readonly world: Record<string, unknown>;
  readonly sandbox: Record<string, unknown>;
  run(file: string): Record<string, unknown>;
  hasModule(file: string): boolean;
  loadedExports(): Record<string, unknown>[];
  beginWrite(): void;
  endWrite(): void;
  writeLoads(): ReadonlySet<string>;
  dispose(): void;
}

function createRealm(args: { compiler: Compiler; host: HostModules; sourceRoot: string; worldFile: string; worldLabel: string }): Realm {
  const { compiler, host, worldFile, worldLabel } = args;
  const doc = createTestDom();
  const timers = createTimers();
  const errors: string[] = [];
  const recorded = new Set<string>();
  const sandbox: Record<string, unknown> = {};
  let worldObj: { fetch: (...a: unknown[]) => unknown; reset?: () => unknown; setup?: () => unknown } | null = null;
  let writeDepth = 0;
  const writeLoads = new Set<string>();
  const hook = (key: string): Promise<unknown> => {
    const record = (loadedKey: string) => {
      recorded.add(loadedKey);
      if (writeDepth > 0) writeLoads.add(loadedKey);
    };
    try {
      const target = compiler.pendingByKey.get(key);
      if (!target) throw new Error(`no dynamic target for "${key}"`);
      if (target.endsWith(".css")) {
        record(key);
        return Promise.resolve({});
      }
      if (!target.startsWith("/") && !target.startsWith("file://")) {
        if (target === "solid-js") {
          record(key);
          return Promise.resolve(host.solid);
        }
        if (target === "solid-js/web") {
          record(key);
          return Promise.resolve(host.shim);
        }
        if (target === "solid-js/store") {
          record(key);
          return Promise.resolve(host.store);
        }
        return Promise.reject(new Error(`user-action proof: unsupported dynamic import "${key}"`));
      }
      // FR4-R1: record only after the module actually resolves and evaluates; a throwing module is no load.
      const exports = realm.run(target);
      record(key);
      return Promise.resolve(exports);
    } catch (err) {
      return Promise.reject(err);
    }
  };
  Object.defineProperty(sandbox, "__sovaLoadChunk", { value: hook, writable: false, configurable: true, enumerable: false });
  const store = new Map<string, string>();
  const localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, String(v)),
    removeItem: (k: string) => void store.delete(k),
    clear: () => store.clear(),
    key: (i: number) => [...store.keys()][i] ?? null,
    get length() { return store.size; },
  };
  const fetchGlobal = async (input: unknown, init?: unknown): Promise<unknown> => {
    if (!worldObj || typeof worldObj.fetch !== "function") throw new Error("the world has no fetch function");
    return await worldObj.fetch(input, init);
  };
  const timerFns = {
    setTimeout: (fn: (...a: unknown[]) => void, ms?: unknown, ...a: unknown[]) => timers.schedule(fn, ms, a),
    clearTimeout: (id: unknown) => timers.clear(id),
    setInterval: (fn: (...a: unknown[]) => void, ms?: unknown, ...a: unknown[]) => timers.schedule(fn, ms, a, 1),
    clearInterval: (id: unknown) => timers.clear(id),
    requestAnimationFrame: (fn: (t: number) => void) => timers.schedule((t: unknown) => fn(Number(t)), 16, []),
    cancelAnimationFrame: (id: unknown) => timers.clear(id),
    queueMicrotask: (fn: () => void) => void Promise.resolve().then(fn),
  };
  const win: Record<string, unknown> = {
    document: doc,
    localStorage,
    location: { hash: "", href: "http://localhost/", pathname: "/", search: "" },
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    navigator: { clipboard: { writeText: async () => undefined, readText: async () => "" }, userAgent: "user-action-proof" },
    ...timerFns,
    fetch: fetchGlobal,
    addEventListener: (type: string, fn: unknown) => doc.addEventListener(type, fn),
    removeEventListener: (type: string, fn: unknown) => doc.removeEventListener(type, fn),
  };
  win.window = win;
  win.self = win;
  Object.assign(sandbox, {
    document: doc,
    window: win,
    self: win,
    localStorage,
    fetch: fetchGlobal,
    ...timerFns,
    console,
    URL,
    URLSearchParams,
    Response: RealmResponse,
    Request: globalThis.Request,
    Headers: globalThis.Headers,
    TextEncoder,
    TextDecoder,
    AbortController,
    AbortSignal,
    crypto: globalThis.crypto,
    performance: globalThis.performance,
    structuredClone: globalThis.structuredClone,
    navigator: win.navigator,
  });
  const context = vm.createContext(sandbox);
  const modules = new Map<string, { exports: Record<string, unknown> }>();
  const realm: Realm = {
    context,
    document: doc,
    recorded,
    hook,
    errors,
    timers,
    get world() {
      return worldObj as Record<string, unknown>;
    },
    sandbox,
    hasModule(file: string): boolean {
      return modules.has(file);
    },
    loadedExports(): Record<string, unknown>[] {
      return [...modules.values()].map((m) => m.exports);
    },
    beginWrite(): void {
      writeDepth++;
    },
    endWrite(): void {
      writeDepth = Math.max(0, writeDepth - 1);
    },
    writeLoads(): ReadonlySet<string> {
      return writeLoads;
    },
    run(file: string): Record<string, unknown> {
      const held = modules.get(file);
      if (held) return held.exports;
      const module = { exports: {} };
      modules.set(file, module);
      if (file.endsWith(".css")) return module.exports;
      const factory = compiler.script(file).runInContext(context) as (exports: unknown, require: (spec: string) => unknown, module: { exports: Record<string, unknown> }, filename: string, dirname: string) => void;
      const requireFrom = (from: string) => (spec: string): unknown => {
        if (spec === "solid-js" || spec === solidUrl) return host.solid;
        if (spec === "solid-js/web" || spec === compiler.shimUrl) return host.shim;
        if (spec === "solid-js/store" || spec === storeUrl) return host.store;
        if (spec.endsWith(".css")) return {};
        const clean = spec.split("?")[0]!;
        let target: string | null = null;
        if (clean.startsWith("file://")) {
          const path = fileURLToPath(clean);
          if (path === fileURLToPath(compiler.shimUrl) || path === fileURLToPath(solidUrl)) return path === fileURLToPath(solidUrl) ? host.solid : host.shim;
          if (path === fileURLToPath(storeUrl)) return host.store;
          target = path;
          if (!existsSync(target)) target = null;
        } else if (clean.startsWith(".") || clean.startsWith("/")) {
          const base = clean.startsWith("/") ? clean : join(dirname(from), clean);
          for (const ext of EXTS) {
            const f = base + ext;
            if (existsSync(f) && statSync(f).isFile()) {
              target = f;
              break;
            }
          }
        } else {
          // A bare package import (a user-action chunk's own dependency, e.g. markdown-it in FolderViewer): load the
          // installed module from the host, as Node/Bun resolves it.
          try {
            return req(clean);
          } catch (err) {
            throw new Error(`user-action proof: cannot resolve package import "${spec}" from ${from}: ${err instanceof Error ? err.message : String(err)}`);
          }
        }
        if (!target) throw new Error(`user-action proof: cannot resolve import "${spec}" from ${from}`);
        if (target.endsWith(".css")) return {};
        return realm.run(target);
      };
      try {
        factory.call(module.exports, module.exports, requireFrom(file), module, file, dirname(file));
      } catch (err) {
        modules.delete(file);
        throw err;
      }
      return module.exports;
    },
    dispose() {
      modules.clear();
    },
  };
  const worldExports = realm.run(worldFile);
  worldObj = validateUserActionWorld(worldExports.WORLD, worldLabel);
  return realm;
}

/** Every footer form a settings-draft module holds: real settings-draft exposes gatedForms(); test fixtures expose
    their joined list through dirtyForms(). Used to forbid world-registered forms and to check the footer registry. */
function footerFormsOf(mod: Record<string, unknown>): unknown[] {
  try {
    if (typeof mod.gatedForms === "function") {
      const forms = (mod.gatedForms as () => unknown)();
      if (Array.isArray(forms)) return forms;
    }
    if (typeof mod.dirtyForms === "function") {
      const forms = (mod.dirtyForms as () => unknown)();
      if (Array.isArray(forms)) return forms;
    }
  } catch {
    // A module throwing here is reported by the caller's own checks.
  }
  return [];
}

function footerFormName(form: unknown): string {
  if (!form || typeof form !== "object") return "unnamed form";
  const f = form as Record<string, unknown>;
  const label = f.label ?? (f.spec as Record<string, unknown> | undefined)?.label;
  const tab = f.tab ?? (f.spec as Record<string, unknown> | undefined)?.screen;
  return `${typeof label === "string" && label ? label : "unnamed form"}${typeof tab === "string" && tab ? ` (${tab})` : ""}`;
}

function sameDeep(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  if (Array.isArray(a) || Array.isArray(b)) return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((v, i) => sameDeep(v, b[i]));
  const ka = Object.keys(a as Record<string, unknown>);
  const kb = Object.keys(b as Record<string, unknown>);
  return ka.length === kb.length && ka.every((k) => Object.hasOwn(b, k) && sameDeep((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
}

const WORLD_STATIC_IMPORT = /(?:^|[\n;])\s*(?:import|export)\s+(?!type\b)(?:[^;"']*?\sfrom\s+)?["']([^"']+)["']/g;

/** FR4-R1: the path from a world fixture to any user-action target its import graph reaches (static or dynamic),
    or null. Worlds may not import user-action targets; only product code may load them. */
function worldTargetPath(sourceRoot: string, worldRel: string, targets: ReadonlySet<string>): string | null {
  const rel = (file: string) => relative(sourceRoot, file).replace(/\\/g, "/");
  const targetFiles = new Set([...targets].map((t) => resolve(sourceRoot, t)));
  const start = resolve(sourceRoot, worldRel);
  if (targetFiles.has(start)) return rel(start);
  const resolveFrom = (from: string, spec: string): string | null => {
    const clean = spec.split("?")[0]!;
    if (!clean.startsWith(".")) return null;
    const base = resolve(dirname(from), clean);
    const candidates = [base, `${base}.tsx`, `${base}.ts`, `${base}.mjs`, `${base}.js`, `${base}/index.tsx`, `${base}/index.ts`];
    for (const file of candidates) {
      if (existsSync(file) && statSync(file).isFile() && /\.(tsx?|mjs|cjs|jsx?)$/.test(file)) return file;
    }
    return null;
  };
  const prev = new Map<string, string | null>([[start, null]]);
  const queue: string[] = [start];
  while (queue.length) {
    const cur = queue.shift()!;
    if (targetFiles.has(cur)) {
      const chain: string[] = [];
      for (let c: string | null | undefined = cur; c; c = prev.get(c) ?? null) chain.push(rel(c));
      return chain.reverse().join(" -> ");
    }
    let text = "";
    try {
      text = readFileSync(cur, "utf8");
    } catch {
      continue;
    }
    const specs = new Set<string>();
    for (const match of text.matchAll(WORLD_STATIC_IMPORT)) if (match[1]) specs.add(match[1]);
    for (const imp of sourceDynamicImports(cur, text)) specs.add(imp.spec);
    for (const spec of specs) {
      const next = resolveFrom(cur, spec);
      if (next && !prev.has(next)) {
        prev.set(next, cur);
        queue.push(next);
      }
    }
  }
  return null;
}

const micro = () => new Promise<void>((r) => queueMicrotask(r));
/** Settles a realm: flushes realm microtasks and drains every timer due within its 60 s virtual horizon (each
    one-shot once, each interval on every due tick), bounded with a clear failure. A host tick lets host-side
    fetch/Response promises land first. Timers left pending past the horizon are checked after unmount cleanup. */
async function settleRealm(realm: Realm): Promise<void> {
  for (let round = 0; round < 3; round++) {
    for (let i = 0; i < 8; i++) await micro();
    await new Promise<void>((r) => (typeof setImmediate === "function" ? setImmediate(r) : setTimeout(r, 0)));
    for (let i = 0; i < 8; i++) await micro();
    await realm.timers.drain();
    for (let i = 0; i < 8; i++) await micro();
    if (round >= 1 && realm.timers.pending() === 0) break;
  }
  if (realm.timers.pending() > 0) await realm.timers.drain();
}

function openAddress(nav: Record<string, (...a: unknown[]) => unknown>, screen: string, address: string): void {
  nav.closeSettings!();
  const base = `#/settings/${screen}`;
  if (address === base) {
    nav.openSettings!(screen);
    return;
  }
  if (address.startsWith(`${base}/section/`)) {
    const id = address.slice(`${base}/section/`.length);
    if (screen === "profiles" && id === "spec") {
      nav.openProfiles!({ section: "spec" });
      return;
    }
    nav.openSettings!(screen, id);
    return;
  }
  if (screen === "accounts" && address.startsWith("#/settings/accounts/")) {
    nav.openSettings!("accounts", null, { account: address.slice("#/settings/accounts/".length) });
    return;
  }
  if (screen === "merge-queue" && address.startsWith("#/settings/merge-queue/")) {
    const seg = address.slice("#/settings/merge-queue/".length);
    nav.openSettings!("merge-queue", null, { project: /^prj_/.test(seg) ? seg : "prj_0" });
    return;
  }
  nav.openSettings!(screen);
}

/** Runs the proof: mounts the screen at every address in `spec.addresses`, then proves each entry (at a listed
    address where it loads there without a click, else by performing its declared click). Each mount gets a fresh
    realm/module graph/document/timers/world; the compiled scripts are cached once per run. */
export async function proveUserActions(
  spec: ProofSpec,
  opts: { sourceRoot?: string; entry?: { source: string; path: string } } = {},
): Promise<void> {
  const sourceRoot = opts.sourceRoot ?? REPO_ROOT;
  const entryPath = opts.entry?.path ?? join(REPO_ROOT, "src/components/settings/screens.tsx");
  const bridgePath = join(REPO_ROOT, "src/lib/settings/__user_action_entry__.ts");
  const bridgeSource =
    opts.entry?.source ??
    `export * as nav from ${JSON.stringify(pathToFileURL(join(sourceRoot, "src/lib/settings-nav.ts")).href)};\nexport * as screens from ${JSON.stringify(pathToFileURL(join(sourceRoot, "src/components/settings/screens.tsx")).href)};\n`;
  const compiler = createCompiler(sourceRoot);
  const host: HostModules = {
    solid: (await import(solidUrl)) as Record<string, unknown>,
    shim: (await import(compiler.shimUrl)) as Record<string, unknown>,
    store: (await import(storeUrl)) as Record<string, unknown>,
  };
  // The entry bridge is a virtual source module (not a file on disk).
  const bridgeFile = opts.entry ? entryPath : bridgePath;
  const originalScript = compiler.script;
  const scriptCache = new Map<string, vm.Script>();
  const scriptFor = (file: string): vm.Script => {
    if (file !== bridgeFile) return originalScript(file);
    let script = scriptCache.get(file);
    if (!script) {
      const code = compileBridge(compiler, bridgeSource, file, opts.entry !== undefined);
      script = new vm.Script(`(function(exports, require, module, __filename, __dirname){${code}\n})`, { filename: file });
      scriptCache.set(file, script);
    }
    return script;
  };
  const patched: Compiler = { shimUrl: compiler.shimUrl, pendingByKey: compiler.pendingByKey, script: scriptFor };
  // Validate the registry's click.loads relations before mounting anything.
  const entryByKey = new Map(spec.entries.map((e) => [e.key, e] as const));
  for (const entry of spec.entries) {
    for (const other of entry.click.loads ?? []) {
      const otherEntry = entryByKey.get(other);
      if (!otherEntry) throw new Error(`user-action proof for ${spec.screen} failed: entry "${entry.key}" click.loads names "${other}", which is not a user-action import in this proof`);
      if (!sameClickTarget(entry.click, otherEntry.click)) {
        throw new Error(`user-action proof for ${spec.screen} failed: entry "${entry.key}" click.loads names "${other}", whose click target differs: list only entries sharing this click target`);
      }
    }
  }
  const worldFile = join(sourceRoot, spec.world);
  if (!existsSync(worldFile)) throw new Error(`user-action proof for ${spec.screen} failed: user-action world fixture "${spec.world}" does not exist under the source root`);
  const worldReach = worldTargetPath(sourceRoot, spec.world, new Set(spec.entries.map((e) => e.target)));
  if (worldReach) throw new Error(`user-action proof for ${spec.screen} failed: world fixture "${spec.world}" imports a user-action target through ${worldReach}: only product code may load a user-action chunk`);
  const draftFile = existsSync(join(sourceRoot, "src/lib/settings-draft.ts")) ? join(sourceRoot, "src/lib/settings-draft.ts") : join(REPO_ROOT, "src/lib/settings-draft.ts");
  const priorDocument = (globalThis as Record<string, unknown>).document;
  const failures: string[] = [];
  let activeRealm: Realm | null = null;
  let activeAddress: string | null = null;
  let disposeMount: ((realm: Realm) => void) | null = null;
  const noteHook = (realm: Realm): void => {
    const actual = vm.runInContext("globalThis.__sovaLoadChunk", realm.context);
    if (actual !== realm.hook) failures.push(`the test-only loader hook globalThis.__sovaLoadChunk was replaced during the proof: a world or screen module must never replace it`);
  };
  const unmount = async (): Promise<void> => {
    const realm = activeRealm;
    const address = activeAddress;
    activeRealm = null;
    activeAddress = null;
    if (!realm) return;
    const where = address ? `at ${address}: ` : "";
    const beforeCleanup = new Set(realm.recorded);
    const errorsBefore = realm.errors.length;
    realm.timers.beginCleanup();
    try {
      disposeMount?.(realm);
    } catch (err) {
      failures.push(`${where}unmount cleanup threw: ${err instanceof Error ? err.message : String(err)}`);
    }
    disposeMount = null;
    realm.timers.endCleanup();
    try {
      await settleRealm(realm);
    } catch (err) {
      failures.push(`${where}${err instanceof Error ? err.message : String(err)}`);
    }
    noteHook(realm);
    const afterCleanup = [...realm.recorded].filter((key) => !beforeCleanup.has(key));
    if (afterCleanup.length) {
      failures.push(`${where}user-action chunk${afterCleanup.length === 1 ? "" : "s"} ${afterCleanup.map((key) => `"${key}"`).join(", ")} loaded during unmount cleanup or by a timer after unmount`);
    }
    const cleanupTimers = realm.timers.cleanupScheduled();
    if (cleanupTimers.length) {
      failures.push(`${where}timer${cleanupTimers.length === 1 ? "" : "s"} scheduled during unmount cleanup: ${cleanupTimers.join("; ")}`);
    }
    for (const problem of realm.timers.horizonProblems()) failures.push(`${where}${problem}`);
    if (realm.errors.length > errorsBefore) {
      for (const error of realm.errors.slice(errorsBefore)) failures.push(`${where}realm error during unmount: ${error}`);
    }
    realm.dispose();
  };
  const mount = async (address: string): Promise<{ realm: Realm; root: DomNode; decls: readonly Decl[] }> => {
    await unmount();
    const realm = createRealm({ compiler: patched, host, sourceRoot, worldFile, worldLabel: spec.world });
    activeRealm = realm;
    activeAddress = address;
    (globalThis as Record<string, unknown>).document = realm.document;
    try {
      await (realm.world.setup as (() => unknown) | undefined)?.();
      await (realm.world.reset as (() => unknown) | undefined)?.();
      // FR4-4: the world runs before the screen loads; it must not have loaded settings-draft or registered a
      // footer form for the screen to save.
      const draftLoadedByWorld = realm.hasModule(draftFile);
      const preDraft = realm.run(draftFile) as Record<string, unknown>;
      const preForms = footerFormsOf(preDraft);
      if (preForms.length || (draftLoadedByWorld && typeof preDraft.gatedForms !== "function")) {
        const extra = [...new Set(preForms.map(footerFormName))];
        throw new Error(
          extra.length
            ? `world fixture "${spec.world}" registered footer form(s) ${extra.map((n) => `"${n}"`).join(", ")} before the screen loaded: a world must not register footer forms`
            : `world fixture "${spec.world}" loaded settings-draft before the screen: a world must not touch the footer registry`,
        );
      }
      const root = makeNode(realm.document, "root");
      realm.document.setRoot(root);
      realm.document.activeElement = null;
      const mod = realm.run(bridgeFile) as {
        nav?: Record<string, (...a: unknown[]) => unknown>;
        screens?: { screenChunks?: { load(screen: string): Promise<{ view(ctx: unknown): unknown }> } };
        mount?: (screen: string, address: string) => unknown;
      };
      const nav = mod.nav ?? {};
      const screens = mod.screens ?? {};
      openAddress(nav, spec.screen, address);
      const render = host.shim.render as (code: () => unknown, node: DomNode) => () => void;
      let decls: readonly Decl[] = [];
      if (screens.screenChunks?.load) {
        const chunk = (await screens.screenChunks.load(spec.screen)) as { view(ctx: unknown): unknown; decls?: readonly Decl[] };
        decls = Array.isArray(chunk.decls) ? chunk.decls : [];
        disposeMount = (r) => render(() => chunk.view({ cwd: null, chatPath: null, openGeneralServer() {} }), root);
        // Render on the realm's document; render itself is the host universal renderer.
        disposeMount = (() => {
          const dispose = render(() => chunk.view({ cwd: null, chatPath: null, openGeneralServer() {} }), root);
          return () => dispose();
        })();
      } else if (typeof mod.mount === "function") {
        const dispose = render(() => mod.mount!(spec.screen, address), root);
        disposeMount = () => dispose();
      } else {
        throw new Error(`the entry module exports neither screens.screenChunks nor mount`);
      }
      await settleRealm(realm);
      noteHook(realm);
      if (realm.errors.length) failures.push(...realm.errors.map((e) => `realm error at ${address}: ${e}`));
      return { realm, root, decls };
    } catch (err) {
      realm.errors.push(err instanceof Error ? err.message : String(err));
      await unmount();
      throw err;
    }
  };
  type FormBindingLike = {
    spec: { settings: readonly string[]; screen?: string; label?: string; write?: (...args: unknown[]) => unknown };
    field(id: string): { value(): unknown; dirty(): boolean };
    dirty(): boolean;
  };
  const isFormBinding = (v: unknown): v is FormBindingLike =>
    !!v && (typeof v === "object" || typeof v === "function") && typeof (v as FormBindingLike).field === "function" && !!v && typeof (v as FormBindingLike).spec === "object" && Array.isArray((v as FormBindingLike).spec.settings);
  const collectFormBindings = (realm: Realm, extras: readonly unknown[]): FormBindingLike[] => {
    const seen = new Set<unknown>();
    const out: FormBindingLike[] = [];
    const consider = (v: unknown) => {
      if (seen.has(v)) return;
      seen.add(v);
      if (isFormBinding(v)) out.push(v);
    };
    for (const d of extras) consider(d);
    for (const exp of realm.loadedExports()) for (const v of Object.values(exp)) consider(v);
    return out;
  };
  const findFormBindings = (realm: Realm, setting: string, dirty: readonly unknown[]): FormBindingLike[] =>
    collectFormBindings(realm, dirty).filter((f) => f.spec.settings.includes(setting));
  const snapshotForms = (forms: readonly FormBindingLike[]): Map<FormBindingLike, Map<string, unknown>> => {
    const out = new Map<FormBindingLike, Map<string, unknown>>();
    for (const f of forms) {
      const values = new Map<string, unknown>();
      for (const id of f.spec.settings) {
        try {
          values.set(id, f.field(id).value());
        } catch {
          // A field missing from its own form's spec is caught by the footer checks.
        }
      }
      out.set(f, values);
    }
    return out;
  };
  try {
    const loadedAt = new Map<string, Set<string>>();
    for (const address of spec.addresses) {
      try {
        const { realm } = await mount(address);
        for (const entry of spec.entries) {
          if (!realm.recorded.has(entry.target)) continue;
          if (!entry.addresses.includes(address)) {
            failures.push(`user-action chunk "${entry.key}" (${entry.target}) loaded when mounted at ${address}, which is not in its addresses list (${entry.addresses.length ? entry.addresses.join(", ") : "[]: only its click may load it"})`);
          } else {
            let set = loadedAt.get(entry.key);
            if (!set) loadedAt.set(entry.key, (set = new Set()));
            set.add(address);
          }
        }
        await unmount();
      } catch (err) {
        failures.push(`mounting ${spec.screen} at ${address} failed: ${err instanceof Error ? err.message : String(err)}`);
        await unmount();
      }
    }
    const plain = `#/settings/${spec.screen}`;
    for (const entry of spec.entries) {
      if (entry.click.save) {
        const edit = entry.click.save.edit;
        const candidates = [plain, ...entry.addresses.filter((a) => a !== plain)];
        let proved = false;
        let lastDetail = "";
        for (const address of candidates) {
          try {
            const { realm, root, decls } = await mount(address);
            const validation = validateSaveEdit(spec.screen, edit, decls);
            if (validation) {
              lastDetail = validation;
              await unmount();
              continue;
            }
            if (realm.recorded.has(entry.target)) {
              lastDetail = `user-action chunk "${entry.key}" (${entry.target}) loaded at ${address} before Save Changes`;
              await unmount();
              continue;
            }
            const draftMod = realm.run(draftFile) as Record<string, unknown>;
            const dirtyFn = draftMod.dirtyForms as (() => unknown) | undefined;
            const saveFn = draftMod.saveAllDrafts as (() => Promise<unknown>) | undefined;
            if (typeof dirtyFn !== "function" || typeof saveFn !== "function") {
              lastDetail = `settings-draft (${draftFile}) does not export dirtyForms and saveAllDrafts for the footer's Save Changes`;
              await unmount();
              continue;
            }
            const dirtyBefore = dirtyFn();
            const gatedBefore = footerFormsOf(draftMod).filter((f) => {
              const d = f && typeof f === "object" ? (f as Record<string, unknown>).dirty : undefined;
              return typeof d === "function" && (d as () => boolean).call(f) === true;
            });
            const dirtyBeforeForms = [...new Set([...(Array.isArray(dirtyBefore) ? dirtyBefore : []), ...gatedBefore])];
            const decl = decls.find((d) => d.id === edit.setting)!;
            const edited = editRowValue(root, edit.setting, decl, edit.value);
            if (!edited.ok) {
              lastDetail = `editing ${JSON.stringify(edit)} at ${address}: ${edited.error}`;
              await unmount();
              continue;
            }
            // FR4-2: settle the realm's timers after the edit; a chunk loaded by a timer (or anything else) before
            // Save Changes fails. Then FR4-1 reads the edited field through the page's own form binding.
            const recordedBeforeSettle = new Set(realm.recorded);
            await settleRealm(realm);
            noteHook(realm);
            if (realm.recorded.has(entry.target)) {
              lastDetail = `user-action chunk "${entry.key}" (${entry.target}) loaded after the edit at ${address} before Save Changes`;
              await unmount();
              continue;
            }
            const premature = [...realm.recorded].filter((k) => !recordedBeforeSettle.has(k));
            if (premature.length) {
              lastDetail = `user-action chunk(s) ${premature.map((k) => `"${k}"`).join(", ")} loaded after editing ${JSON.stringify(edit)} at ${address} before Save Changes`;
              await unmount();
              continue;
            }
            const dirty = dirtyFn();
            const gatedDirty = footerFormsOf(draftMod).filter((f) => {
              const d = f && typeof f === "object" ? (f as Record<string, unknown>).dirty : undefined;
              return typeof d === "function" && (d as () => boolean).call(f) === true;
            });
            if (!Array.isArray(dirty) || dirty.length !== 1 || gatedDirty.length > 1) {
              const names = [...new Set([...(Array.isArray(dirty) ? dirty : []), ...gatedDirty].map(footerFormName))];
              lastDetail = `editing ${JSON.stringify(edit)} at ${address} must leave exactly one dirty footer form, found ${names.length ? names.join(", ") : "none"}`;
              await unmount();
              continue;
            }
            const forms = findFormBindings(realm, edit.setting, dirty);
            if (forms.length !== 1) {
              lastDetail = `editing ${JSON.stringify(edit)} at ${address} did not take the edit: ${forms.length === 0 ? `no form binding holding "${edit.setting}" was found` : `found ${forms.length} form bindings holding "${edit.setting}"`}`;
              await unmount();
              continue;
            }
            const form = forms[0]!;
            const wasDirtyBefore = dirtyBeforeForms.some((f) => {
              if (f === form) return true;
              if (isFormBinding(f)) return false;
              const w = f && typeof f === "object" ? (f as Record<string, unknown>) : {};
              return w.tab === form.spec.screen && w.label === form.spec.label;
            });
            if (wasDirtyBefore) {
              lastDetail = `editing ${JSON.stringify(edit)} at ${address} requires the form holding "${edit.setting}" clean before the edit, but it was already dirty`;
              await unmount();
              continue;
            }
            const field = form.field(edit.setting);
            if (!sameDeep(field.value(), edit.value)) {
              lastDetail = `editing ${JSON.stringify(edit)} at ${address} did not take the edit: "${edit.setting}" holds ${JSON.stringify(field.value())} in its form binding`;
              await unmount();
              continue;
            }
            if (!field.dirty()) {
              lastDetail = `editing ${JSON.stringify(edit)} at ${address} did not take the edit: "${edit.setting}" is not dirty in its form binding`;
              await unmount();
              continue;
            }
            const dirtyFields = form.spec.settings.filter((id) => form.field(id).dirty());
            if (dirtyFields.length !== 1 || dirtyFields[0] !== edit.setting || form.dirty() !== true) {
              lastDetail = `editing ${JSON.stringify(edit)} at ${address} must leave exactly one dirty field, "${edit.setting}", across the footer's forms (dirty fields: ${dirtyFields.map((id) => `"${id}"`).join(", ") || "none"})`;
              await unmount();
              continue;
            }
            const wrapper = dirty[0];
            if (!isFormBinding(wrapper)) {
              const w = wrapper && typeof wrapper === "object" ? (wrapper as Record<string, unknown>) : {};
              if (w.tab !== form.spec.screen || w.label !== form.spec.label) {
                lastDetail = `editing ${JSON.stringify(edit)} at ${address} did dirty the footer form ${JSON.stringify(w.label ?? "unnamed")}, not the form holding "${edit.setting}"`;
                await unmount();
                continue;
              }
            }
            // FR4-2: wrap the edited form's own write so only loads recorded while that write runs count as "at Save".
            const originalWrite = form.spec.write;
            if (typeof originalWrite !== "function") {
              lastDetail = `the form holding "${edit.setting}" has no write function for Save Changes`;
              await unmount();
              continue;
            }
            let writeCalls = 0;
            try {
              form.spec.write = function (this: unknown, ...args: unknown[]) {
                writeCalls++;
                realm.beginWrite();
                let out: unknown;
                try {
                  out = originalWrite.apply(this, args);
                } catch (err) {
                  realm.endWrite();
                  throw err;
                }
                if (out && typeof (out as PromiseLike<unknown>).then === "function") return Promise.resolve(out).finally(() => realm.endWrite());
                realm.endWrite();
                return out;
              } as FormBindingLike["spec"]["write"];
            } catch (err) {
              lastDetail = `could not wrap ${JSON.stringify(edit.setting)}'s form write to prove the save path: ${err instanceof Error ? err.message : String(err)}`;
              await unmount();
              continue;
            }
            const allFormsBefore = collectFormBindings(realm, [...dirty, ...footerFormsOf(draftMod)]);
            const valuesBeforeSave = snapshotForms(allFormsBefore);
            const beforeSave = new Set(realm.recorded);
            const saveOutcome = (await saveFn.call(draftMod)) as { saved?: unknown[]; failed?: unknown[] } | undefined;
            const saveSucceeded = !Array.isArray(saveOutcome?.failed) || saveOutcome!.failed.length === 0;
            const afterSave = new Set(realm.recorded);
            const writeLoads = realm.writeLoads();
            if (writeCalls === 0) {
              lastDetail = `pressing Save Changes at ${address} did not call the edited form's own write`;
              await unmount();
              continue;
            }
            const newlySave = [...afterSave].filter((k) => !beforeSave.has(k));
            const outsideWrite = newlySave.filter((k) => !writeLoads.has(k));
            if (!writeLoads.has(entry.target)) {
              lastDetail = afterSave.has(entry.target)
                ? `pressing Save Changes at ${address} after editing ${JSON.stringify(edit)} loaded ${entry.target} outside the edited form's write`
                : `pressing Save Changes at ${address} after editing ${JSON.stringify(edit)} did not load ${entry.target} during the edited form's write`;
              await unmount();
              continue;
            }
            if (outsideWrite.length) {
              lastDetail = `pressing Save Changes at ${address} after editing ${JSON.stringify(edit)} loaded user-action chunk(s) ${outsideWrite.map((k) => `"${k}"`).join(", ")} outside the edited form's write`;
              await unmount();
              continue;
            }
            await settleRealm(realm);
            noteHook(realm);
            const afterSettle = [...realm.recorded].filter((k) => !afterSave.has(k));
            if (afterSettle.length) {
              lastDetail = `user-action chunk(s) ${afterSettle.map((k) => `"${k}"`).join(", ")} loaded after the edited form's write returned at ${address}`;
              await unmount();
              continue;
            }
            // FR4-R2: after Save settles, no field other than the edited one may have changed or become dirty,
            // and a successful save leaves no footer form dirty.
            const dirtyAfter = dirtyFn();
            const gatedAfter = footerFormsOf(draftMod).filter((f) => {
              const d = f && typeof f === "object" ? (f as Record<string, unknown>).dirty : undefined;
              return typeof d === "function" && (d as () => boolean).call(f) === true;
            });
            const allFormsAfter = collectFormBindings(realm, [...(Array.isArray(dirtyAfter) ? dirtyAfter : []), ...footerFormsOf(draftMod)]);
            const formsToCheck = [...new Set([...allFormsBefore, ...allFormsAfter])];
            const badFields: string[] = [];
            for (const f of formsToCheck) {
              const before = valuesBeforeSave.get(f);
              for (const id of f.spec.settings) {
                const field = f.field(id);
                const now = field.value();
                if (id !== edit.setting && (!before || !before.has(id) || !sameDeep(now, before.get(id)))) {
                  badFields.push(`"${id}" changed`);
                }
                if (field.dirty() && id !== edit.setting) badFields.push(`"${id}" is dirty`);
                else if (field.dirty() && id === edit.setting && saveSucceeded) badFields.push(`"${edit.setting}" is still dirty after Save`);
              }
            }
            const stillDirty = [...new Set([...(Array.isArray(dirtyAfter) ? dirtyAfter : []), ...gatedAfter])];
            if (badFields.length || stillDirty.length) {
              const names = stillDirty.map(footerFormName);
              const details = [...new Set([...badFields, ...(saveSucceeded && names.length ? [names.join(", ")] : [])])];
              lastDetail = `after Save Changes at ${address} editing ${JSON.stringify(edit)}, fields or footer forms changed or remained dirty: ${details.join("; ") || names.join(", ")}`;
              await unmount();
              continue;
            }
            const extraTargets = new Set(newlySave.filter((k) => k !== entry.target));
            const listedKeys = entry.click.loads ?? [];
            const listedTargets = new Map(listedKeys.map((k) => [entryByKey.get(k)!.target, k] as const));
            const unexpected = [...extraTargets].filter((t) => !listedTargets.has(t));
            const notLoaded = [...listedTargets.entries()].filter(([t]) => !extraTargets.has(t));
            if (unexpected.length || notLoaded.length) {
              const parts: string[] = [];
              if (unexpected.length) {
                const named = unexpected
                  .map((k) => {
                    const owners = spec.entries.filter((e) => e.target === k);
                    return owners.length ? `"${owners[0]!.key}" (${k})` : k;
                  })
                  .join(", ");
                parts.push(`also loaded user-action chunk(s) ${named} not listed in click.loads`);
              }
              if (notLoaded.length) {
                parts.push(`click.loads listed ${notLoaded.map(([, key]) => `"${key}"`).join(", ")} but the save did not load ${notLoaded.length === 1 ? "it" : "them"}`);
              }
              lastDetail = `pressing Save Changes at ${address} after editing ${JSON.stringify(edit)}: ${parts.join("; ")} (click.loads must equal exactly the extra entries the save loads)`;
              await unmount();
              continue;
            }
            proved = true;
            await unmount();
            break;
          } catch (err) {
            lastDetail = `pressing Save Changes after editing ${JSON.stringify(edit)} at ${address} failed: ${err instanceof Error ? err.message : String(err)}`;
            await unmount();
          }
        }
        if (!proved) failures.push(`user-action import "${entry.key}": ${lastDetail}`);
        continue;
      }
      // A part legitimately loaded at one of its listed addresses is proven there, without a click.
      if (entry.addresses.length > 0 && (loadedAt.get(entry.key)?.size ?? 0) > 0) continue;
      const candidates = [plain, ...entry.addresses.filter((a) => a !== plain)];
      let proved = false;
      let lastDetail = "";
      for (const address of candidates) {
        try {
          const { realm, root } = await mount(address);
          if (realm.recorded.has(entry.target)) {
            if (entry.addresses.includes(address)) {
              proved = true;
              await unmount();
              break;
            }
            lastDetail = `it loaded at ${address} before any click, which is not in its addresses list (${entry.addresses.length ? entry.addresses.join(", ") : "[]: only its click may load it"})`;
            await unmount();
            continue;
          }
          const found = clickTargetOf(root, entry.click);
          if (!found.node) {
            lastDetail = `declared click target ${JSON.stringify(entry.click)} not usable when mounted at ${address}: ${found.error}`;
            await unmount();
            continue;
          }
          const before = new Set(realm.recorded);
          mouseClick(realm.document, found.node);
          for (let i = 0; i < 200; i++) {
            if (realm.recorded.has(entry.target)) break;
            await micro();
            if (i % 20 === 19) await new Promise<void>((r) => (typeof setImmediate === "function" ? setImmediate(r) : setTimeout(r, 0)));
          }
          await settleRealm(realm);
          noteHook(realm);
          const loaded = realm.recorded.has(entry.target);
          if (!loaded) {
            lastDetail = `clicking ${JSON.stringify(entry.click)} at ${address} did not load ${entry.target}`;
            await unmount();
            continue;
          }
          const newly = [...realm.recorded].filter((k) => !before.has(k));
          const extraTargets = new Set(newly.filter((k) => k !== entry.target));
          const listedKeys = entry.click.loads ?? [];
          const listedTargets = new Map(listedKeys.map((k) => [entryByKey.get(k)!.target, k] as const));
          const unexpected = [...extraTargets].filter((t) => !listedTargets.has(t));
          const notLoaded = [...listedTargets.entries()].filter(([t]) => !extraTargets.has(t));
          if (unexpected.length || notLoaded.length) {
            const parts: string[] = [];
            if (unexpected.length) {
              const named = unexpected
                .map((k) => {
                  const owners = spec.entries.filter((e) => e.target === k);
                  return owners.length ? `"${owners[0]!.key}" (${k})` : k;
                })
                .join(", ");
              parts.push(`also loaded user-action chunk(s) ${named} not listed in click.loads`);
            }
            if (notLoaded.length) {
              parts.push(`click.loads listed ${notLoaded.map(([, key]) => `"${key}"`).join(", ")} but the click did not load ${notLoaded.length === 1 ? "it" : "them"}`);
            }
            lastDetail = `clicking ${JSON.stringify(entry.click)} at ${address}: ${parts.join("; ")} (click.loads must equal exactly the extra entries the click loads)`;
            await unmount();
            continue;
          }
          proved = true;
          await unmount();
          break;
        } catch (err) {
          lastDetail = `clicking ${JSON.stringify(entry.click)} at ${address} failed: ${err instanceof Error ? err.message : String(err)}`;
          await unmount();
        }
      }
      if (!proved) failures.push(`user-action import "${entry.key}": ${lastDetail}`);
    }
    await unmount();
    if (failures.length) throw new Error(`user-action proof for ${spec.screen} failed:\n- ${failures.join("\n- ")}`);
  } finally {
    await unmount().catch(() => undefined);
    (globalThis as Record<string, unknown>).document = priorDocument;
  }
}

/** Compiles the virtual bridge entry source to CJS (imports of repo files stay relative/absolute and resolve in the realm). */
function compileBridge(compiler: Compiler, source: string, file: string, isFixture: boolean): string {
  const ts = esbuild.transformSync(source, { loader: "ts", target: "es2022", sourcefile: file }).code;
  const rewritten = ts.replace(/import\s*\(\s*(?:\/\*[\s\S]*?\*\/\s*)?["']([^"']+)["']\s*\)/g, (_m, spec: string) => `globalThis.__sovaLoadChunk(${JSON.stringify(spec)})`);
  void compiler;
  void file;
  void isFixture;
  return esbuild.transformSync(rewritten, { loader: "js", format: "cjs", target: "es2022", sourcefile: file }).code;
}
