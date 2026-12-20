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
 * The screen's .tsx graph is compiled ONCE per run, but each mount evaluates a fresh module graph in its own temp
 * context (new compiled file URLs), so module state, lazy caches, navigation signals and localStorage reset per
 * address and per click proof. Every relative dynamic `import()` in the compiled graph goes through the frozen
 * test-only loader hook `globalThis.__sovaLoadChunk(key, modUrl, directUrl)` (checked unchanged after each mount and
 * click); `key` is the target source module relative to the source root. The world fixture is a *.test.helper.ts(x)
 * module exporting WORLD with a fetch function (no default fallback), loaded fresh and installed as fetch per mount.
 * Click targets match exactly (a mark, or exact text/aria-label), must be enabled and visible, and any other
 * user-action chunk the click loads must be listed in its click.loads. A part that loads at a listed address is
 * proven there without a click. No DOM or browser is needed.
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { loadUserActionWorld, type ProofClick, type ProofSpec } from "../../../scripts/user-action-proofs";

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
  if (disabledOf(node)) return;
  const root = doc.root();
  if (root && !containsNode(root, node)) return;
  const fire = (names: string[], type: string): { defaultPrevented: boolean } => {
    let defaultPrevented = false;
    const ev: Record<string, unknown> = {
      type,
      target: node,
      get defaultPrevented() { return defaultPrevented; },
      preventDefault() { defaultPrevented = true; },
      stopPropagation() {},
    };
    for (let cur: DomNode | null | undefined = node; cur; cur = cur.parent ?? null) {
      ev.currentTarget = cur;
      for (const name of names) {
        const h = cur.props?.[name] as ((e: unknown) => void) | undefined;
        if (typeof h === "function") h(ev);
      }
    }
    return { defaultPrevented };
  };
  const down = fire(["onPointerDown", "onpointerdown"], "pointerdown");
  if (!down.defaultPrevented) node.focus?.();
  if (root && !containsNode(root, node)) return;
  fire(["onPointerUp", "onpointerup"], "pointerup");
  fire(["onClick", "onclick"], "click");
}

const CLICKABLE = new Set(["button", "a", "label", "summary", "input", "select", "textarea", "option"]);
const CLICKABLE_ROLES = new Set(["button", "tab", "radio", "checkbox", "option", "menuitem", "switch"]);
const isClickable = (n: DomNode): boolean =>
  n.kind === "el" && (CLICKABLE.has(n.tag ?? "") || CLICKABLE_ROLES.has(String(n.props?.role ?? "")) || typeof n.props?.onClick === "function");
const disabledOf = (node: DomNode): boolean => {
  for (let cur: DomNode | null | undefined = node; cur; cur = cur.parent ?? null) {
    if (cur.disabled === true || cur.props?.disabled === true || cur.props?.["aria-disabled"] === "true" || cur.props?.["aria-disabled"] === true) return true;
  }
  return false;
};
const hiddenOf = (node: DomNode): boolean => {
  for (let cur: DomNode | null | undefined = node; cur; cur = cur.parent ?? null) {
    const p = cur.props ?? {};
    if (p.hidden === true || p.hidden === "") return true;
    const style = typeof p.style === "string" ? p.style : "";
    if (/display\s*:\s*none|visibility\s*:\s*hidden/i.test(style)) return true;
  }
  return false;
};
const normText = (s: string): string => s.replace(/\s+/g, " ").trim();

/** Resolves a click target strictly: an exact declared mark, or exact visible/accessible text (never a substring or
    ancestor/descendant fallback), and it must be an enabled, visible control. */
const clickTargetOf = (root: DomNode, click: ProofClick): { node?: DomNode; error?: string } => {
  let node: DomNode | undefined;
  if (click.mark) {
    const matched = findAll(root, (n) => n.kind === "el" && n.props?.["data-item"] === click.mark);
    if (matched.length === 0) return { error: `no element with the declared mark "${click.mark}"` };
    if (matched.length > 1) return { error: `the declared mark "${click.mark}" matches ${matched.length} elements (ambiguous)` };
    node = matched[0]!;
    if (!isClickable(node)) return { error: `the element marked "${click.mark}" (<${node.tag}>) is not a clickable control` };
  } else {
    const want = normText(click.text ?? "");
    const matched = findAll(root, isClickable).filter((n) => normText(textOf(n)) === want || normText(String(n.props?.["aria-label"] ?? "")) === want);
    if (matched.length === 0) return { error: `no control with exact text or aria-label "${want}"` };
    if (matched.length > 1) return { error: `the declared text "${want}" matches ${matched.length} controls (ambiguous)` };
    node = matched[0]!;
  }
  if (disabledOf(node)) return { error: `the control ${JSON.stringify(click)} is disabled` };
  if (hiddenOf(node)) return { error: `the control ${JSON.stringify(click)} is hidden` };
  return { node };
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
  const keyOf = (file: string): string => relative(sourceRoot, file).split("\\").join("/");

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
    modules.set(file, { id, code: rewritten });
    return id;
  };

  compileFile(entryPath, entrySource);
  return {
    shimUrl,
    entryFile: entryPath,
    modules,
    instantiate() {
      const dir = mkdtempSync(join(tmpdir(), "sova-ua-mount-"));
      const written = new Set<number>();
      const flush = (): void => {
        for (const m of modules.values()) {
          if (written.has(m.id)) continue;
          writeFileSync(join(dir, `${m.id}.mjs`), m.code);
          written.add(m.id);
        }
      };
      flush();
      writeFileSync(join(dir, "empty.mjs"), "export default {};\n");
      const entryUrl = pathToFileURL(join(dir, `${byFile.get(entryPath)!}.mjs`)).href;
      return {
        dir,
        entryUrl,
        ensure(key: string): string {
          const target = pendingByKey.get(key);
          if (!target) throw new Error(`user-action proof: no dynamic target for "${key}" (was it compiled?)`);
          const id = compileFile(target);
          flush();
          return pathToFileURL(join(dir, `${id}.mjs`)).href;
        },
        dispose: () => rmSync(dir, { recursive: true, force: true }),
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

/** Runs the proof: mounts the screen at every address in `spec.addresses`, then proves each entry (at a listed
    address where it loads there without a click, else by performing its declared click). The screen graph is compiled
    ONCE per run, but every mount evaluates a FRESH module graph in its own temp context (fresh signals, stores,
    lazy caches, navigation and localStorage); the world fixture is validated and loaded fresh per mount, its fetch
    function installed as global fetch, and its optional reset/setup called. The test-only loader hook is frozen and
    checked unchanged after each mount/click. `entry` overrides the repo's screens.tsx bridge for unit tests. */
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
  // Validate the world fixture and the entries' click.loads references before mounting anything.
  try {
    await loadUserActionWorld(sourceRoot, spec.world);
  } catch (err) {
    throw new Error(`user-action proof for ${spec.screen} failed: ${err instanceof Error ? err.message : String(err)}`);
  }
  const entryByKey = new Map(spec.entries.map((e) => [e.key, e] as const));
  for (const entry of spec.entries) {
    for (const other of entry.click.loads ?? []) {
      if (!entryByKey.has(other)) throw new Error(`user-action proof for ${spec.screen} failed: entry "${entry.key}" click.loads names "${other}", which is not a user-action import in this proof`);
    }
  }
  const doc = createTestDom();
  const shim = (await import(compiler.shimUrl)) as { render: (code: () => unknown, node: DomNode) => () => void };
  const g = globalThis as Record<string, unknown>;
  const priorDocument = g.document;
  const priorFetch = g.fetch;
  const priorLocal = Object.getOwnPropertyDescriptor(g, "localStorage");
  const priorHook = Object.getOwnPropertyDescriptor(g, "__sovaLoadChunk");
  g.document = doc;
  let recorded = new Set<string>();
  let activeEnsure: ((key: string) => string) | null = null;
  const hook = (key: string, modUrl: string | null, directUrl: string | null) => {
    recorded.add(key);
    if (directUrl) return import(directUrl);
    if (!activeEnsure) throw new Error(`user-action proof: loader hook called for "${key}" outside a mount`);
    return import(activeEnsure(key));
  };
  Object.defineProperty(g, "__sovaLoadChunk", { value: hook, writable: false, configurable: true, enumerable: false });
  let currentWorld: Awaited<ReturnType<typeof loadUserActionWorld>> | null = null;
  g.fetch = (async (input: unknown, init?: unknown) => await currentWorld!.fetch(input, init)) as typeof fetch;
  const failures: string[] = [];
  let disposeActive: (() => Promise<void>) | null = null;
  const noteHook = (): void => {
    if (g.__sovaLoadChunk !== hook) failures.push(`the test-only loader hook globalThis.__sovaLoadChunk was replaced during the proof: a world or screen module must never replace it`);
  };
  const unmount = async (): Promise<void> => {
    const dispose = disposeActive;
    disposeActive = null;
    if (dispose) await dispose();
  };
  const mount = async (address: string): Promise<{ root: DomNode }> => {
    await unmount();
    const world = await loadUserActionWorld(sourceRoot, spec.world);
    await world.setup?.();
    await world.reset?.();
    currentWorld = world;
    const store = new Map<string, string>();
    Object.defineProperty(g, "localStorage", {
      value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, String(v)), removeItem: (k: string) => void store.delete(k) },
      writable: true,
      configurable: true,
      enumerable: false,
    });
    recorded = new Set<string>();
    const context = compiler.instantiate();
    activeEnsure = context.ensure;
    let disposeMount: (() => void) | undefined;
    const dispose = async (): Promise<void> => {
      disposeMount?.();
      disposeMount = undefined;
      await settle();
      noteHook();
      activeEnsure = null;
      context.dispose();
    };
    try {
      const root = makeNode(doc, "root");
      doc.setRoot(root);
      doc.activeElement = null;
      const mod = (await import(context.entryUrl)) as {
        nav?: Record<string, (...a: unknown[]) => unknown>;
        screens?: { screenChunks?: { load(screen: string): Promise<{ view(ctx: unknown): unknown }> } };
        mount?: (screen: string, address: string) => unknown;
      };
      const nav = mod.nav ?? {};
      const screens = mod.screens ?? {};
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
      noteHook();
      disposeActive = dispose;
      return { root };
    } catch (err) {
      await dispose();
      throw err;
    }
  };
  try {
    const loadedAt = new Map<string, Set<string>>();
    for (const address of spec.addresses) {
      try {
        await mount(address);
        for (const entry of spec.entries) {
          if (!recorded.has(entry.target)) continue;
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
      // A part legitimately loaded at one of its listed addresses is proven there, without a click.
      if (entry.addresses.length > 0 && (loadedAt.get(entry.key)?.size ?? 0) > 0) continue;
      const candidates = [plain, ...entry.addresses.filter((a) => a !== plain)];
      let proved = false;
      let lastDetail = "";
      for (const address of candidates) {
        try {
          const { root } = await mount(address);
          if (recorded.has(entry.target)) {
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
          const before = new Set(recorded);
          mouseClick(doc, found.node);
          for (let i = 0; i < 200; i++) {
            if (recorded.has(entry.target)) break;
            await micro();
            if (i % 20 === 19) await new Promise<void>((r) => (typeof setImmediate === "function" ? setImmediate(r) : setTimeout(r, 0)));
          }
          await settle();
          noteHook();
          const loaded = recorded.has(entry.target);
          if (!loaded) {
            lastDetail = `clicking ${JSON.stringify(entry.click)} at ${address} did not load ${entry.target}`;
            await unmount();
            continue;
          }
          const newly = [...recorded].filter((k) => !before.has(k));
          const allowedTargets = new Set((entry.click.loads ?? []).map((k) => entryByKey.get(k)?.target).filter((t): t is string => !!t));
          const unexpected = newly.filter((k) => k !== entry.target && !allowedTargets.has(k));
          if (unexpected.length) {
            const named = unexpected
              .map((k) => {
                const owners = spec.entries.filter((e) => e.target === k);
                return owners.length ? `"${owners[0]!.key}" (${k})` : k;
              })
              .join(", ");
            lastDetail = `clicking ${JSON.stringify(entry.click)} at ${address} also loaded user-action chunk(s) ${named}, which are not in its click.loads: list them in "click": {"loads": [...]} if this click legitimately loads them, or fix the click target`;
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
    g.document = priorDocument;
    g.fetch = priorFetch;
    if (priorLocal) Object.defineProperty(g, "localStorage", priorLocal);
    else delete g.localStorage;
    if (priorHook) Object.defineProperty(g, "__sovaLoadChunk", priorHook);
    else delete g.__sovaLoadChunk;
    void relative;
  }
}
