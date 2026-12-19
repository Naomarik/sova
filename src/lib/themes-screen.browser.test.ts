// Run: pnpm test -- src/lib/themes-screen.browser.test.ts (Solid's reactive build).
// Settings → Themes' card-grid DOM cases in the unit tier (no new Chrome file; the slow forms group doesn't grow):
// the real page, editors and Kit 146 CompositeGrid are compiled for Solid's universal renderer over plain elements,
// with a minimal document that records activeElement. A click picks once (one `sova:theme` store write); Left/Right
// wrap over usable cards; Home/End reach the first and last usable card; broken cards stay listed disabled with their
// reason and are skipped; the body carries the 5 swatches and the Aa 0x1F sample in the theme's own faces; every THM
// mark is present. Up/Down step one rendered row and stop at the edges with no write — the cards' offsetTops are
// stubbed to lay out rows of 3 and, for the phone case, 1 column; the desk confirms real layout with its own Chrome
// probe and the screenshots. Time (R6): 2-4 s fresh — babel-preset-solid compiles the screen/kit .tsx graph for the
// universal renderer once per run (no browser, no DOM, no socket; the tests themselves are milliseconds).
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
if (!import.meta.resolve("solid-js").endsWith("/dist/solid.js")) throw new Error("run with --conditions=browser (the *.browser.test.ts invocation)");

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const OUT = mkdtempSync(join(tmpdir(), "sova-themes-rx-"));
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
    kind: "el", tag, props: {}, children: [], parent: null, id: "", value: "", disabled: false, checked: false,
    offsetTop: 0,
    get dataset() {
      const d = {};
      for (const k of Object.keys(this.props)) if (k.startsWith("data-")) d[k.slice(5).replace(/-([a-z])/g, (_m, c) => c.toUpperCase())] = String(this.props[k]);
      return d;
    },
    setAttribute(name, value) { this.props[name] = value; if (name === "id") this.id = String(value); },
    getAttribute(name) { return this.props[name] ?? null; },
    focus() { if (this.disabled) return; if (doc) doc.activeElement = this; },
    querySelector() { return null; },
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
    if (name === "ref") { if (typeof value === "function") value(node); return; }
    node.props[name] = value;
    if (name === "id") node.id = value == null ? "" : String(value);
    if (name === "value") node.value = value == null ? "" : String(value);
    if (name === "disabled") node.disabled = !!value;
    if (name === "checked") node.checked = !!value;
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
  if (!file) throw new Error(`themes-screen rx: ${spec} from ${from} not found`);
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
  checked?: boolean;
  offsetTop?: number;
  focus?: () => void;
  setAttribute?: (name: string, value: unknown) => void;
  getAttribute?: (name: string) => unknown;
  querySelector?: (sel: string) => El | null;
}
const walkEl = (node: El, f: (n: El) => void): void => {
  f(node);
  for (const c of node.children ?? []) walkEl(c, f);
};
const mkDoc = () => {
  let root: El | null = null;
  const style = new Map<string, string>();
  const attrs = new Map<string, string>();
  const doc = {
    activeElement: null as El | null,
    hidden: false,
    documentElement: {
      style: {
        setProperty: (k: string, v: string) => void style.set(k, v),
        removeProperty: (k: string) => void style.delete(k),
      },
      setAttribute: (k: string, v: string) => void attrs.set(k, v),
      removeAttribute: (k: string) => void attrs.delete(k),
    },
    style,
    attrs,
    setRoot(r: El) { root = r; },
    querySelector(): El | null { return null; },
    addEventListener(): void {},
    removeEventListener(): void {},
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

// Browser storage, counting the theme store's writes (one per pick).
const stored = new Map<string, string>();
let themeWrites = 0;
(globalThis as Record<string, unknown>).localStorage = {
  getItem: (k: string) => stored.get(k) ?? null,
  setItem: (k: string, v: string) => { if (k === "sova:theme") themeWrites++; stored.set(k, String(v)); },
  removeItem: (k: string) => void stored.delete(k),
};

const solid = await import("solid-js");
const { solidCells } = await import("./settings-kit/solid");
const { createForm } = await import("./settings-kit/form");
const { THEMES_FORM } = await import("./settings-forms/themes");
const { PAGE } = await import("./settings-pages/themes");
const { noteThemeList, resetThemeList, THEMES_WORDS } = await import("./themes-source");
const { clearTheme, clearTypography, setTextSize } = await import("./theme");
const { DARK_BUILTIN, DRACULA, LIGHT_BUILTIN, listOf, NEON_BROKEN, SOLAR, THEMES_DIR } = await import("./themes-fixtures.test.helper");
import type { FormBinding as FormBindingOf, SettingIdsOf, Transport } from "../../shared/settings-kit";
type ThemeList = import("../../shared/protocol").ThemeList;
type Ids = SettingIdsOf<"themes">;
type Form = FormBindingOf<Ids>;

const shimMod = (await import(shimUrl)) as {
  insert: (parent: El, accessor: () => unknown) => void;
  createComponent: (comp: (props: Record<string, unknown>) => unknown, props: Record<string, unknown>) => unknown;
};
const pageMod = (await import(pathToFileURL(compile(join(ROOT, "src/components/form/page.tsx"))).href)) as {
  PageView: (props: Record<string, unknown>) => unknown;
};
const screenMod = (await import(pathToFileURL(compile(join(ROOT, "src/lib/themes-screen.tsx"))).href)) as {
  themesScreen: (forms: readonly Form[], t?: Transport) => Record<string, unknown>;
};

const transport: Transport = async () => new Response("{}");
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
const classOf = (n: El): string => String(n.props?.class ?? n.props?.className ?? "");
const textOfNode = (node: El): string => {
  let t = "";
  walkEl(node, (x) => { if (x.kind === "text") t += x.text ?? ""; });
  return t;
};
const radioOf = (card: El): El | undefined => all(card, (x) => x.tag === "input" && x.props?.type === "radio")[0];
const cardsOf = (slot: "dark" | "light"): El[] => all(root!, (x) => x.kind === "el" && typeof x.props?.["data-grid-option"] === "string" && (x.props!["data-item"] as string | undefined)?.startsWith(`themes.${slot}#`) === true);
const keysOf = (slot: "dark" | "light"): string[] => cardsOf(slot).filter((c) => !!radioOf(c)).map((c) => String(c.props!["data-grid-option"]));
const storedTheme = (): { dark?: { id?: string } | null; light?: { id?: string } | null } | null => {
  const raw = stored.get("sova:theme");
  return raw ? (JSON.parse(raw) as { dark?: { id?: string } | null; light?: { id?: string } | null }) : null;
};
const darkId = (): string | null => storedTheme()?.dark?.id ?? null;
const lightId = (): string | null => storedTheme()?.light?.id ?? null;

let root: El | null = null;
let disposeRoot: (() => void) | null = null;
let form: Form | null = null;
let writes = 0;

/** Back to a fresh browser: no stored theme or fonts, Medium, no list. */
function fresh(): void {
  stored.clear();
  themeWrites = 0;
  clearTheme();
  clearTypography();
  setTextSize("medium");
  resetThemeList();
  stored.clear();
  themeWrites = 0;
}

/** Mount the real Themes page (PageView + themesScreen editors) over the list, with the form loaded. */
async function mount(list: ThemeList): Promise<{ root: El; form: Form }> {
  fresh();
  const f = createForm(THEMES_FORM, transport, solidCells);
  await f.load();
  const sc = screenMod.themesScreen([f], transport);
  noteThemeList(list);
  const container: El = { kind: "el", tag: "root", props: {}, children: [], parent: null, id: "", offsetTop: 0 };
  doc.setRoot(container);
  doc.activeElement = null;
  disposeRoot = solid.createRoot((dispose) => {
    shimMod.insert(container, () =>
      shimMod.createComponent(pageMod.PageView, { page: PAGE, forms: [f], words: THEMES_WORDS, views: sc.views, editors: sc.editors, rowDrawers: sc.rowDrawers, facts: sc.facts, actions: sc.actions }),
    );
    return dispose;
  });
  root = container;
  form = f;
  await until("dark cards drawn", () => byMark(container, "themes.dark#dark").length > 0);
  await until("light cards drawn", () => byMark(container, "themes.light#light").length > 0);
  await tick();
  writes = 0;
  return { root: container, form: f };
}
function unmount(): void {
  disposeRoot?.();
  disposeRoot = null;
  root = null;
  form = null;
}

/** Fires an event on `node` and bubbles it up the shim tree, calling every matching `on<Type>` handler. */
function fire(node: El, type: string, init: Record<string, unknown> = {}): { prevented: boolean } {
  const prop = `on${type[0]!.toUpperCase()}${type.slice(1)}`;
  const low = prop.toLowerCase();
  let prevented = false;
  const ev: Record<string, unknown> = { target: node, relatedTarget: null, ...init, preventDefault: () => (prevented = true), stopPropagation: () => {} };
  for (let p: El | null | undefined = node; p; p = p.parent) {
    ev.currentTarget = p;
    const h = (p.props?.[prop] ?? p.props?.[low]) as ((e: unknown) => void) | undefined;
    h?.(ev);
  }
  return { prevented };
}

/**
 * A card click with the real mouse focus order (desk 6): pointerdown, then the focus move (focusout on the previous
 * focused element and focusin on the radio with relatedTarget set), then the radio's focus, then click, then change
 * (which picks through the field).
 */
function clickCard(slot: "dark" | "light", key: string): void {
  const card = byMark(root!, `themes.${slot}#${key}`)[0];
  assert.ok(card, `${slot} card ${key} exists`);
  const input = radioOf(card!);
  assert.ok(input, `${slot} card ${key} has a radio`);
  const prev = doc.activeElement;
  fire(card!, "pointerdown", { button: 0, pointerType: "mouse" });
  if (prev && prev !== input) fire(prev, "focusout", { relatedTarget: input });
  if (prev !== input) fire(input!, "focusin", { relatedTarget: prev });
  if (doc.activeElement !== input) input!.focus!();
  fire(input!, "click", { detail: 1 });
  input!.checked = true;
  fire(input!, "change");
}

/** A key press on the focused radio: the grid's list handler first, then the wrapper's (bubbling). */
function pressKey(key: string): { prevented: boolean } {
  const target = doc.activeElement;
  assert.ok(target && target.tag === "input", `a radio is focused before ${key}`);
  assert.equal(target!.props?.type, "radio");
  const chain: El[] = [];
  for (let p = target!.parent; p; p = p.parent) chain.push(p);
  const list = chain.find((n) => typeof n.props?.["data-grid-choice"] === "string");
  assert.ok(list, "the radio sits in a data-grid-choice list");
  const wrapper = chain.find((n) => classOf(n).includes("settings-theme-grid"));
  assert.ok(wrapper, "the grid sits in the screen's wrapper");
  let prevented = false;
  const ev = { key, target, currentTarget: list, preventDefault: () => (prevented = true), stopPropagation() {} };
  const onKeyDown = (list!.props!.onKeyDown ?? list!.props!.onkeydown) as ((e: unknown) => void) | undefined;
  assert.ok(onKeyDown, "the grid list has onKeyDown");
  onKeyDown!(ev);
  const wrapKeyDown = (wrapper!.props!.onKeyDown ?? wrapper!.props!.onkeydown) as ((e: unknown) => void) | undefined;
  assert.ok(wrapKeyDown, "the wrapper has onKeyDown");
  wrapKeyDown!({ ...ev, currentTarget: wrapper });
  return { prevented };
}

const darkCards = (count: number) => [
  DARK_BUILTIN,
  DRACULA,
  ...Array.from({ length: count - 2 }, (_, i) => ({
    ...DRACULA,
    id: `d${i + 1}`,
    name: `Dark ${i + 1}`,
    source: "user" as const,
    path: `${THEMES_DIR}/d${i + 1}.json`,
  })),
];

test("the cards carry today's marks, swatches, the Aa 0x1F sample in the theme's own faces and the listed broken file", { timeout: 20_000 }, async () => {
  const mine = {
    ...DRACULA,
    id: "mine",
    name: "Mine",
    source: "user" as const,
    path: `${THEMES_DIR}/mine.json`,
    tokens: { ...DRACULA.tokens, "font-body": '"Georgia", serif', "font-mono": '"Courier New", monospace' },
  };
  const { root: r } = await mount(listOf([DARK_BUILTIN, LIGHT_BUILTIN, DRACULA, SOLAR, mine, NEON_BROKEN]));
  try {
    assert.equal(all(r, (x) => x.props?.["aria-readonly"] !== undefined).length, 0, "the cards are not aria-readonly");
    // The two lists: labelled radiogroups carrying the keys mark and the field's grid choice.
    const lists = byMark(r, "themes.files#keys");
    assert.equal(lists.length, 2, "one grid list per section");
    const darkList = lists.find((x) => x.props?.["data-grid-choice"] === "themes.dark")!;
    assert.ok(darkList, "the dark list carries data-grid-choice=themes.dark");
    assert.equal(darkList.props!.role, "radiogroup");
    assert.equal(darkList.props!["aria-label"], "Dark theme");
    assert.ok(byMark(r, "themes.dark").some((x) => x.tag === "fieldset"), "the dark grid root is the composite fieldset marked themes.dark");
    // A usable built-in card: option mark, #swatches body wrapper, nested #built-in mark, 5 swatches, Aa 0x1F.
    const darkCard = byMark(r, "themes.dark#dark")[0]!;
    assert.ok(darkCard, "the dark card is marked themes.dark#dark");
    assert.equal(darkCard.props!["data-grid-option"], "dark");
    const body = byMark(darkCard, "themes.files#swatches")[0];
    assert.ok(body, "the body wrapper carries themes.files#swatches");
    assert.ok(byMark(body!, "themes.files#built-in").length > 0, "a built-in card's body carries the nested themes.files#built-in");
    const dots = all(body!, (x) => classOf(x).split(/\s+/).includes("settings-theme-swatch"));
    assert.equal(dots.length, 5, "five swatches");
    assert.deepEqual(
      dots.map((d) => String((d.props?.style as Record<string, string>)?.background ?? "")),
      ["#17171C", "#2C2C38", "#8E88FF", "#B8302B", "#17171C"],
      "the swatches are the theme's own colours",
    );
    assert.match(textOfNode(body!), /Aa\s*0x1F/);
    assert.match(textOfNode(body!), /Dark base · Built-in/);
    // A user file: nested #user-file mark, its path title, and the sample in the theme's own faces.
    const mineCard = byMark(r, "themes.dark#mine")[0]!;
    assert.match(String(mineCard.props!.title ?? ""), /mine\.json$/);
    const mineBody = byMark(mineCard, "themes.files#swatches")[0]!;
    assert.ok(byMark(mineBody, "themes.files#user-file").length > 0, "a user card's body carries the nested themes.files#user-file");
    const faceBox = all(mineBody, (x) => classOf(x).split(/\s+/).includes("settings-theme-card-body"))[0]!;
    const style = (faceBox.props?.style ?? {}) as Record<string, string>;
    assert.match(String(style["--theme-font-body"] ?? ""), /Georgia/, "the text sample face is the theme's own");
    assert.match(String(style["--theme-font-mono"] ?? ""), /Courier New/, "the mono sample face is the theme's own");
    // The broken file stays listed, disabled, with its reason and spoken suffix, and no radio.
    const broken = byMark(r, "themes.dark#neon")[0]!;
    assert.equal(broken.props!["data-disabled"], "true");
    assert.equal(radioOf(broken), undefined, "a broken card has no radio");
    assert.match(String(broken.props!.title ?? ""), /neon\.json$/);
    const brokenMark = byMark(broken, "themes.files#broken")[0]!;
    assert.ok(brokenMark, "the disabled card carries themes.files#broken");
    assert.match(textOfNode(brokenMark), /neon\.json/);
    assert.match(textOfNode(brokenMark), /We couldn't read this theme\. Expected double-quoted property name/);
    assert.match(textOfNode(broken), /can't be used/);
    // One roving tab stop per list: the checked card's radio; every other usable radio -1.
    for (const slot of ["dark", "light"] as const) {
      const inputs = cardsOf(slot).map(radioOf).filter((x): x is El => !!x);
      assert.equal(inputs.filter((x) => x.props?.tabindex === 0 || x.props?.tabindex === "0").length, 1, `${slot}: one tab stop`);
      assert.equal(inputs.filter((x) => x.props?.tabindex === -1 || x.props?.tabindex === "-1").length, inputs.length - 1, `${slot}: the rest are -1`);
    }
    assert.equal(byMark(r, "themes.light#solar").length, 1, "the light list's user card is drawn too");
  } finally {
    unmount();
  }
});

test("a click picks once; Left/Right wrap; Home/End reach the first and last usable card; broken cards are skipped", { timeout: 20_000 }, async () => {
  const darks = darkCards(6);
  const broken = { ...NEON_BROKEN, id: "zz-broken", path: `${THEMES_DIR}/zz-broken.json` };
  const { root: r, form: f } = await mount(listOf([...darks, broken, LIGHT_BUILTIN, SOLAR]));
  try {
    const keys = keysOf("dark");
    assert.deepEqual(keys, ["dark", "dracula", "d1", "d2", "d3", "d4"], "six usable dark cards; the broken file is not one");
    assert.equal(darkId(), null, "nothing stored yet");
    const checkedRadio = (slot: "dark" | "light") => all(byMark(r, `themes.${slot}`)[0]!, (x) => x.tag === "input" && !!x.checked)[0];
    assert.ok(checkedRadio("dark"), "the built-in Dark is checked");
    assert.ok(checkedRadio("light"), "the built-in Light is checked");

    // A click picks through the field's own pick and saves exactly once.
    clickCard("dark", "dracula");
    await until("the click picks Dracula", () => darkId() === "dracula");
    assert.equal(themeWrites - writes, 1, "one save for the click");
    writes = themeWrites;
    await tick(15);
    assert.equal(themeWrites - writes, 0, "no second save after the click settled");
    assert.equal(f.field("themes.dark" as never).value() && (f.field("themes.dark" as never).value() as { id?: string }).id, "dracula");
    assert.equal(checkedRadio("dark"), radioOf(byMark(r, "themes.dark#dracula")[0]!), "the clicked card is checked");

    // Arrows move the focused radio: each real move picks and saves once, and focus follows.
    const focusKey = (key: string) => radioOf(byMark(r, `themes.dark#${key}`)[0]!)!.focus!();
    focusKey("dracula");
    const pressAndPick = async (key: string, want: string): Promise<void> => {
      const before = themeWrites;
      const { prevented } = pressKey(key);
      assert.equal(prevented, true, `${key} is handled`);
      await until(`${key} picks ${want}`, () => darkId() === want);
      assert.equal(themeWrites - before, 1, `one save for ${key}`);
      writes = themeWrites;
      await tick(10);
      assert.equal(themeWrites - writes, 0, `${key}: no second save`);
    };
    await pressAndPick("ArrowRight", "d1");
    await pressAndPick("ArrowRight", "d2");
    await pressAndPick("ArrowLeft", "d1");
    await pressAndPick("ArrowLeft", "dracula");
    await pressAndPick("ArrowLeft", "dark"); // wraps from the first card? no: dracula is index 1, so left reaches dark (index 0)
    await pressAndPick("ArrowLeft", "d4"); // Left at the first card wraps to the last usable, never the broken file
    assert.equal(doc.activeElement, radioOf(byMark(r, "themes.dark#d4")[0]!), "focus moved to the card Left landed on");
    await pressAndPick("Home", "dark");
    await pressAndPick("End", "d4");
    assert.equal(darkId(), "d4", "End lands on the last usable card, not the broken one");
    await pressAndPick("ArrowRight", "dark"); // Right at the last card wraps to the first
    // The broken card is no radio and no tab stop; it was never picked.
    assert.equal(radioOf(byMark(r, "themes.dark#zz-broken")[0]!), undefined);
    assert.equal(byMark(r, "themes.dark#zz-broken")[0]!.props!["tabindex"], undefined);
    // The light list is its own single choice.
    const beforeLight = themeWrites;
    clickCard("light", "solar");
    await until("the click picks Solar in the light list", () => lightId() === "solar");
    assert.equal(themeWrites - beforeLight, 1, "one save for the light click");
    assert.equal(darkId(), "dark", "the dark pick is untouched");
  } finally {
    unmount();
  }
});

test("Up/Down step one rendered row with stubbed card positions, stop at the edges with no write, and cancel the browser default", { timeout: 20_000 }, async () => {
  const darks = darkCards(6);
  const broken = { ...NEON_BROKEN, id: "zz-broken", path: `${THEMES_DIR}/zz-broken.json` };
  const { root: r } = await mount(listOf([...darks, broken, LIGHT_BUILTIN]));
  try {
    const keys = keysOf("dark");
    assert.deepEqual(keys, ["dark", "dracula", "d1", "d2", "d3", "d4"]);
    const setRows = (rows: number) => {
      const cols = 6 / rows;
      keys.forEach((key, i) => {
        const card = byMark(r, `themes.dark#${key}`)[0]!;
        card.offsetTop = Math.floor(i / cols) * 100;
      });
    };
    const focusKey = (key: string) => radioOf(byMark(r, `themes.dark#${key}`)[0]!)!.focus!();

    // Rows of 3: 0 1 2 / 3 4 5.
    setRows(2);
    focusKey("dark");
    let before = themeWrites;
    let res = pressKey("ArrowDown");
    assert.equal(res.prevented, true, "Down in range is handled");
    await until("Down steps one rendered row", () => darkId() === "d2");
    assert.equal(themeWrites - before, 1, "one save for Down");
    assert.equal(doc.activeElement, radioOf(byMark(r, "themes.dark#d2")[0]!), "focus moved one row down");
    // Down at the bottom row: stops, no pick, no write, and the browser default is cancelled.
    before = themeWrites;
    res = pressKey("ArrowDown");
    await tick(15);
    assert.equal(res.prevented, true, "Down at the bottom row still cancels the browser default");
    assert.equal(darkId(), "d2", "Down at the bottom row keeps the pick");
    assert.equal(themeWrites - before, 0, "Down at the bottom row writes nothing");
    // Up: one row back, then Up at the top row stops with no write and the default cancelled.
    before = themeWrites;
    res = pressKey("ArrowUp");
    assert.equal(res.prevented, true);
    await until("Up steps one rendered row", () => darkId() === "dark");
    assert.equal(themeWrites - before, 1, "one save for Up");
    before = themeWrites;
    res = pressKey("ArrowUp");
    await tick(15);
    assert.equal(res.prevented, true, "Up at the top row still cancels the browser default");
    assert.equal(darkId(), "dark");
    assert.equal(themeWrites - before, 0, "Up at the top row writes nothing");
    // One column (a phone): every card its own row, so Down steps one card.
    keys.forEach((key, i) => {
      byMark(r, `themes.dark#${key}`)[0]!.offsetTop = i * 100;
    });
    focusKey("dark");
    before = themeWrites;
    pressKey("ArrowDown");
    await until("Down steps one card in one column", () => darkId() === "dracula");
    assert.equal(themeWrites - before, 1, "one save for the one-column row step");
    // Down at the bottom in one column stops too.
    focusKey("d4");
    before = themeWrites;
    res = pressKey("ArrowDown");
    await tick(15);
    assert.equal(res.prevented, true);
    assert.equal(themeWrites - before, 0, "Down at the last card writes nothing");
  } finally {
    unmount();
  }
});
