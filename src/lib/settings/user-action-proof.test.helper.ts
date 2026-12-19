/**
 * The generated user-action proof tests' runner (test-only). It mounts a Settings screen at every openable address
 * the size guard lists, records which lazy chunks load through a loader hook in its chunk loader, and checks the
 * registry's contract:
 *   - no user-action chunk loads at an address its entry does not list (and none loads before its click when
 *     addresses is []);
 *   - performing the registry's declared click loads the chunk;
 *   - a marked import at module scope or one that runs at mount is caught by the mount pass (it loads at the plain
 *     open address, which no entry may list).
 *
 * The screen's .tsx graph is compiled for Solid's universal (client) renderer into a fresh temp context per mount,
 * so module state, lazy caches and the navigation signals reset per address. Every relative dynamic `import()` in the
 * compiled graph goes through `globalThis.__sovaLoadChunk(key, url)`, the test-only loader hook; `key` is the target
 * source module relative to the source root. No DOM or browser is needed.
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import type { ProofClick, ProofEntry, ProofSpec } from "../../../scripts/user-action-proofs";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const SPECIFIER = /(\bfrom\s*|\bimport\s*\(\s*(?:\/\*[\s\S]*?\*\/\s*)?|\bimport\s+)(["'])([^"'\s]+)\2/g;
const EXTS = ["", ".tsx", ".ts", ".mjs", ".js", "/index.tsx", "/index.ts"];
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
  visibilityState: "visible" | "hidden";
  addEventListener(type: string, fn: unknown): void;
  removeEventListener(type: string, fn: unknown): void;
  setRoot(root: DomNode): void;
  root(): DomNode | null;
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

export function createTestDom(): TestDom {
  let root: DomNode | null = null;
  const body: DomNode = { kind: "el", tag: "body", props: {}, children: [], parent: null, id: "" };
  return {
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

export function mouseClick(doc: TestDom, node: DomNode): void {
  const root = doc.root();
  if (root && !containsNode(root, node)) return;
  const fire = (names: string[], type: string) => {
    const ev: Record<string, unknown> = { type, target: node, preventDefault() {}, stopPropagation() {} };
    for (let cur: DomNode | null | undefined = node; cur; cur = cur.parent ?? null) {
      ev.currentTarget = cur;
      for (const name of names) {
        const h = cur.props?.[name] as ((e: unknown) => void) | undefined;
        if (typeof h === "function") h(ev);
      }
    }
  };
  fire(["onPointerDown", "onpointerdown"], "pointerdown");
  node.focus?.();
  fire(["onPointerUp", "onpointerup"], "pointerup");
  fire(["onClick", "onclick"], "click");
}

const CLICKABLE = new Set(["button", "a", "label", "summary", "input", "select", "textarea", "option"]);
const isClickable = (n: DomNode): boolean => n.kind === "el" && (CLICKABLE.has(n.tag ?? "") || ["button", "tab", "radio", "checkbox", "option", "menuitem"].includes(String(n.props?.role ?? "")));
const clickTargetOf = (root: DomNode, click: ProofClick): DomNode | null => {
  if (click.mark) {
    const marked = findAll(root, (n) => n.kind === "el" && n.props?.["data-item"] === click.mark);
    for (const m of marked) {
      if (isClickable(m)) return m;
      const inner = findAll(m, isClickable)[0];
      if (inner) return inner;
      for (let cur = m.parent; cur; cur = cur.parent ?? null) if (isClickable(cur)) return cur;
    }
    return null;
  }
  const want = click.text ?? "";
  for (const n of findAll(root, isClickable)) {
    const text = textOf(n).replace(/\s+/g, " ").trim();
    if (text === want || String(n.props?.["aria-label"] ?? "").trim() === want) return n;
  }
  // A marked element whose own text holds the label (e.g. a label wrapping a switch).
  for (const n of findAll(root, isClickable)) {
    const text = textOf(n).replace(/\s+/g, " ").trim();
    if (text.includes(want)) return n;
  }
  return null;
};

// ---------------------------------------------------------------------------------------------------------------
// The universal-renderer compiler with the test-only chunk loader hook.
// ---------------------------------------------------------------------------------------------------------------

interface CompiledModule {
  id: number;
  code: string;
}

interface ChunkCompiler {
  shimUrl: string;
  entryFile: string;
  modules: Map<string, CompiledModule>;
  instantiate(): { dir: string; entryUrl: string; ensure(key: string): string; dispose(): void };
  dispose(): void;
}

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

/** Compiles an entry bridge's static graph once and writes it into one temp context; relative dynamic imports are
    compiled lazily on first load through `ensure(key)` and call the test-only loader hook
    `globalThis.__sovaLoadChunk(key, fromUrl, directUrl)`. The screen's graph is therefore compiled once per run and
    reused across all addresses. */
function createChunkCompiler(entrySource: string, entryPath: string, sourceRoot: string): ChunkCompiler {
  const { out: SHIM_OUT, shimUrl } = shimDir();
  const solidUrl = new URL("./solid.js", import.meta.resolve("solid-js")).href;
  const storeUrl = new URL("./store.js", import.meta.resolve("solid-js/store")).href;
  const stub = join(SHIM_OUT, "empty.mjs");
  if (!existsSync(stub)) writeFileSync(stub, "export default {};\n");
  const stubUrl = pathToFileURL(stub).href;
  const sharedShimBase = pathToFileURL(SHIM_OUT).href;
  const modules = new Map<string, CompiledModule>();
  const byFile = new Map<string, number>();
  const pendingByKey = new Map<string, string>();
  let nextId = 0;
  let activeDir: string | null = null;
  let written = new Set<number>();
  const keyOf = (file: string): string => relative(sourceRoot, file).split("\\").join("/");
  const writeModule = (m: CompiledModule) => {
    if (!activeDir || written.has(m.id)) return;
    writeFileSync(join(activeDir, `${m.id}.mjs`), m.code);
    written.add(m.id);
  };

  const locate = (spec: string, from: string, dynamic: boolean): { id?: number; url?: string; key: string } => {
    if (spec.endsWith(".css")) return { url: stubUrl, key: spec };
    // The universal shim, the client Solid builds and the compiler itself are shared modules, never copied into a context.
    if (spec.startsWith(sharedShimBase) || spec === solidUrl || spec === storeUrl) return { url: spec, key: spec };
    if (spec === "solid-js/web") return { url: shimUrl, key: spec };
    if (spec === "solid-js") return { url: solidUrl, key: spec };
    if (spec === "solid-js/store") return { url: storeUrl, key: spec };
    if (!spec.startsWith(".") && !spec.startsWith("/") && !spec.startsWith("file://")) return { url: import.meta.resolve(spec), key: spec };
    let target: string | null = null;
    if (spec.startsWith("file://")) target = fileURLToPath(spec);
    else {
      const base = spec.startsWith("/") ? spec : join(dirname(from), spec);
      target = EXTS.map((e) => base + e).find((p) => existsSync(p) && statSync(p).isFile()) ?? null;
    }
    if (!target) throw new Error(`user-action proof: ${spec} from ${from} not found`);
    const key = keyOf(target);
    if (dynamic) {
      pendingByKey.set(key, target);
      return { key };
    }
    return { id: compileFile(target), key };
  };

  const compileSource = (file: string, src: string): string => {
    const isTsx = /\.(tsx|jsx)$/.test(file);
    const ts = esbuild.transformSync(src, { loader: isTsx ? "tsx" : "ts", jsx: "preserve", target: "es2022" }).code;
    const code = isTsx ? String(babel.transformSync(ts, { sourceType: "module", presets: [[solidPreset, { generate: "universal", moduleName: shimUrl }]], filename: file }).code) : ts;
    return code;
  };

  const compileFile = (file: string, virtualSource?: string): number => {
    const held = byFile.get(file);
    if (held !== undefined) return held;
    const id = nextId++;
    byFile.set(file, id);
    const src = virtualSource ?? (file.endsWith(".json") ? `export default ${JSON.stringify(JSON.parse(readFileSync(file, "utf8")))};` : readFileSync(file, "utf8"));
    let raw: string;
    try {
      raw = file.endsWith(".json") || virtualSource !== undefined ? compileSource(file.replace(/\.json$/, ".ts"), src) : compileSource(file, src);
      raw = raw.replace(/\s+with\s*\{\s*type:\s*["']json["']\s*\}/g, "");
    } catch (err) {
      throw new Error(`user-action proof: could not compile ${file}: ${err instanceof Error ? err.message : String(err)}`);
    }
    const rewritten = raw.replace(new RegExp(SPECIFIER.source, "g"), (match, head: string, quote: string, spec: string) => {
      const isDynamic = /^import\s*\(/.test(head);
      const target = locate(spec, file, isDynamic);
      if (isDynamic) {
        if (target.id !== undefined) {
          const urlExpr = `new URL(${JSON.stringify(`./${target.id}.mjs`)}, import.meta.url).href`;
          return `globalThis.__sovaLoadChunk(${JSON.stringify(target.key)}, ${urlExpr}, null`;
        }
        if (target.url!) return `globalThis.__sovaLoadChunk(${JSON.stringify(target.key)}, null, ${JSON.stringify(target.url)}`;
        return `globalThis.__sovaLoadChunk(${JSON.stringify(target.key)}, import.meta.url, null`;
      }
      if (target.id !== undefined) return `${head}${quote}${`./${target.id}.mjs`}${quote}`;
      return `${head}${quote}${target.url!}${quote}`;
    });
    const compiled: CompiledModule = { id, code: rewritten };
    modules.set(file, compiled);
    writeModule(compiled);
    return id;
  };

  compileFile(entryPath, entrySource);
  return {
    shimUrl,
    entryFile: entryPath,
    modules,
    instantiate() {
      const dir = mkdtempSync(join(tmpdir(), "sova-ua-mount-"));
      activeDir = dir;
      written = new Set<number>();
      for (const m of modules.values()) writeModule(m);
      writeFileSync(join(dir, "empty.mjs"), "export default {};\n");
      const entryUrl = pathToFileURL(join(dir, `${byFile.get(entryPath)!}.mjs`)).href;
      return {
        dir,
        entryUrl,
        ensure(key: string): string {
          const target = pendingByKey.get(key);
          if (!target) throw new Error(`user-action proof: no dynamic target for "${key}" (was it compiled?)`);
          const id = compileFile(target);
          if (!activeDir) throw new Error("user-action proof: context disposed");
          return pathToFileURL(join(activeDir, `${id}.mjs`)).href;
        },
        dispose: () => {
          rmSync(dir, { recursive: true, force: true });
          activeDir = null;
        },
      };
    },
    dispose() {},
  };
}

const tick = () => new Promise<void>((r) => setTimeout(r, 0));
const micro = () => new Promise<void>((r) => queueMicrotask(r));
async function settle(): Promise<void> {
  for (let i = 0; i < 4; i++) await micro();
  await new Promise<void>((r) => (typeof setImmediate === "function" ? setImmediate(r) : setTimeout(r, 0)));
  for (let i = 0; i < 4; i++) await micro();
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

/** Runs the proof: mounts the screen at every address in `spec.addresses`, then clicks each entry's declared target
    and checks its chunk loads. The screen graph is compiled and imported ONCE per run; each mount gets a fresh DOM root,
    a cleared loader record, reset navigation signals and the world fixture's reset (if it exports one). The world
    fixture (spec.world, repo-relative) exports WORLD: its fetch stub, optional reset and optional setup. `entry`
    overrides the repo's screens.tsx bridge for unit tests. */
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
  const compiler = createChunkCompiler(bridgeSource, opts.entry ? opts.entry.path : bridgePath, sourceRoot);
  const worldPath = join(sourceRoot, spec.world);
  const worldMod = (await import(pathToFileURL(worldPath).href)) as {
    WORLD?: { fetch?: (input: unknown, init?: unknown) => Promise<Response> | Response; reset?: () => void | Promise<void>; setup?: () => void | Promise<void> };
    default?: { fetch?: (input: unknown, init?: unknown) => Promise<Response> | Response; reset?: () => void | Promise<void>; setup?: () => void | Promise<void> };
  };
  const world = worldMod.WORLD ?? worldMod.default ?? {};
  const doc = createTestDom();
  const g = globalThis as Record<string, unknown>;
  const priorDocument = g.document;
  const priorHook = g.__sovaLoadChunk;
  const priorFetch = g.fetch;
  g.document = doc;
  const stubs: (() => void)[] = [];
  if (!g.localStorage) {
    const store = new Map<string, string>();
    g.localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, String(v)), removeItem: (k: string) => void store.delete(k) };
    stubs.push(() => delete g.localStorage);
  }
  const fetchWorld = world.fetch ?? (async () => Response.json({}));
  g.fetch = (async (input: unknown, init?: unknown) => await fetchWorld(input, init)) as typeof fetch;
  stubs.push(() => { g.fetch = priorFetch; });
  let recorded = new Set<string>();
  let activeEnsure: ((key: string) => string) | null = null;
  g.__sovaLoadChunk = (key: string, modUrl: string | null, directUrl: string | null) => {
    recorded.add(key);
    if (directUrl) return import(directUrl);
    if (!activeEnsure) throw new Error(`user-action proof: loader hook called for "${key}" outside a context`);
    return import(activeEnsure(key));
  };
  const failures: string[] = [];
  let disposeMount: (() => void) | undefined;
  const unmount = async () => {
    disposeMount?.();
    disposeMount = undefined;
    await settle();
  };
  try {
    const context = compiler.instantiate();
    activeEnsure = context.ensure;
    try {
      const mod = (await import(context.entryUrl)) as {
        nav?: Record<string, (...a: unknown[]) => unknown>;
        screens?: { screenChunks?: { load(screen: string): Promise<{ view(ctx: unknown): unknown }> } };
        mount?: (screen: string, address: string) => unknown;
      };
      const shim = (await import(compiler.shimUrl)) as { render: (code: () => unknown, node: DomNode) => () => void };
      for (const entry of spec.entries) {
        if (recorded.has(entry.target)) {
          failures.push(`user-action chunk "${entry.key}" (${entry.target}) loaded at module load when the screen's graph was imported: a marked import at module scope must not run until its click or a listed address`);
        }
      }
      const nav = mod.nav ?? {};
      const screens = mod.screens ?? {};
      await world.setup?.();
      const mount = async (address: string): Promise<DomNode> => {
        await unmount();
        recorded = new Set<string>();
        await world.reset?.();
        const root = makeNode(doc, "root");
        doc.setRoot(root);
        doc.activeElement = null;
        openAddress(nav, spec.screen, address);
        if (screens.screenChunks?.load) {
          const chunk = await screens.screenChunks.load(spec.screen);
          disposeMount = shim.render(() => chunk.view({ cwd: null, chatPath: null, openGeneralServer() {} }), root);
        } else if (typeof mod.mount === "function") {
          disposeMount = shim.render(() => mod.mount!(spec.screen, address), root);
        } else {
          throw new Error(`the entry module exports neither screens.screenChunks nor mount`);
        }
        await settle();
        return root;
      };
      // Address pass: at every openable address, no user-action chunk may load unless its entry lists that address.
      for (const address of spec.addresses) {
        try {
          await mount(address);
          for (const entry of spec.entries) {
            if (recorded.has(entry.target) && !entry.addresses.includes(address)) {
              failures.push(`user-action chunk "${entry.key}" (${entry.target}) loaded when mounted at ${address}, which is not in its addresses list (${entry.addresses.length ? entry.addresses.join(", ") : "[]: only its click may load it"})`);
            }
          }
        } catch (err) {
          failures.push(`mounting ${spec.screen} at ${address} failed: ${err instanceof Error ? err.message : String(err)}`);
        }
      }
      await unmount();
      // Click proof per entry, on a fresh mount of the screen's plain address (falling back to a listed address when
      // the declared target is drawn only there).
      const plain = `#/settings/${spec.screen}`;
      for (const entry of spec.entries) {
        const candidates = [plain, ...entry.addresses.filter((a) => a !== plain)];
        let proved = false;
        let lastDetail = "";
        for (const address of candidates) {
          try {
            const root = await mount(address);
            if (recorded.has(entry.target)) {
              lastDetail = `it already loaded at ${address} before any click`;
              continue;
            }
            const target = clickTargetOf(root, entry.click);
            if (!target) {
              lastDetail = `declared click target ${JSON.stringify(entry.click)} was not found when mounted at ${address}`;
              continue;
            }
            mouseClick(doc, target);
            let loaded = false;
            for (let i = 0; i < 200; i++) {
              if (recorded.has(entry.target)) {
                loaded = true;
                break;
              }
              await micro();
              if (i % 20 === 19) await new Promise<void>((r) => (typeof setImmediate === "function" ? setImmediate(r) : setTimeout(r, 0)));
            }
            if (loaded) {
              proved = true;
              break;
            }
            lastDetail = `clicking ${JSON.stringify(entry.click)} at ${address} did not load ${entry.target}`;
          } catch (err) {
            lastDetail = `clicking ${JSON.stringify(entry.click)} at ${address} failed: ${err instanceof Error ? err.message : String(err)}`;
          }
        }
        if (!proved) failures.push(`user-action import "${entry.key}": ${lastDetail}`);
      }
      await unmount();
    } finally {
      activeEnsure = null;
      context.dispose();
    }
    if (failures.length) throw new Error(`user-action proof for ${spec.screen} failed:\n- ${failures.join("\n- ")}`);
  } finally {
    disposeMount?.();
    g.document = priorDocument;
    g.__sovaLoadChunk = priorHook;
    for (const undo of stubs.splice(0).reverse()) undo();
    void relative;
  }
}
