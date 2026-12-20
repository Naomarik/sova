// Run: pnpm test -- src/lib/themes-screen.browser.test.ts (Solid's reactive build).
// Settings → Themes' card-grid DOM cases in the unit tier (no new Chrome file; the slow forms group doesn't grow):
// the real page, editors and Kit 146 CompositeGrid are compiled for Solid's universal renderer over the shared unit
// DOM shim (src/lib/test-dom-shim.test.helper.ts; its header notes the limits) — shim unit tests under
// --conditions=browser, never real-browser or Chrome coverage — with a minimal documentElement for
// the theme painter. A click picks once (one `sova:theme` store write); Left/Right wrap over usable cards; Home/End
// reach the first and last usable card; broken cards stay listed disabled with their reason and are skipped; the body
// carries the 5 swatches and the Aa 0x1F sample in the theme's own faces; every THM mark is present. Up/Down step one
// rendered row and stop at the edges with no write — the cards' offsetTops are stubbed to lay out rows of 3 and, for
// the phone case, 1 column; the desk confirms real layout with its own Chrome probe and the screenshots.
// Time (R6): 2-4 s fresh — babel-preset-solid compiles the screen/kit .tsx graph for the universal renderer once per
// run (no browser, no real DOM, no socket; the tests themselves are milliseconds).
import assert from "node:assert/strict";
import { join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  byMark,
  createTestDom,
  createUniversalCompiler,
  findAll,
  fireBubble,
  handlerNames,
  installTestDom,
  keyDown,
  makeNode,
  mouseClick,
  textOf,
  type DomNode,
  type TestDom,
} from "./test-dom-shim.test.helper";
if (!import.meta.resolve("solid-js").endsWith("/dist/solid.js")) throw new Error("run with --conditions=browser (the *.browser.test.ts invocation)");

const ROOT = fileURLToPath(new URL("../..", import.meta.url));

// The shared shim captures `document` when its module is imported: install the document (with a minimal
// documentElement for theme.ts's paint) and browser storage before compiling/importing the screen's modules.
const doc = createTestDom();
const rootStyle = new Map<string, string>();
const rootAttrs = new Map<string, string>();
(doc as TestDom & { documentElement: unknown }).documentElement = {
  style: {
    setProperty: (k: string, v: string) => void rootStyle.set(k, v),
    removeProperty: (k: string) => void rootStyle.delete(k),
  },
  setAttribute: (k: string, v: string) => void rootAttrs.set(k, v),
  removeAttribute: (k: string) => void rootAttrs.delete(k),
};
const restoreDocument = installTestDom(doc);

const stored = new Map<string, string>();
let themeWrites = 0;
(globalThis as Record<string, unknown>).localStorage = {
  getItem: (k: string) => stored.get(k) ?? null,
  setItem: (k: string, v: string) => {
    if (k === "sova:theme") themeWrites++;
    stored.set(k, String(v));
  },
  removeItem: (k: string) => void stored.delete(k),
};

const compiler = createUniversalCompiler(ROOT);
after(() => {
  restoreDocument();
  compiler.dispose();
});
const shimMod = (await import(compiler.shimUrl)) as {
  insert: (parent: DomNode, accessor: () => unknown) => void;
  createComponent: (comp: (props: Record<string, unknown>) => unknown, props: Record<string, unknown>) => unknown;
};
const pageMod = (await import(pathToFileURL(compiler.compile(join(ROOT, "src/components/form/page.tsx"))).href)) as {
  PageView: (props: Record<string, unknown>) => unknown;
};
const screenMod = (await import(pathToFileURL(compiler.compile(join(ROOT, "src/lib/themes-screen.tsx"))).href)) as {
  themesScreen: (forms: readonly Form[], t?: Transport) => Record<string, unknown>;
  themesForm: Form;
};
const factRowMod = (await import(pathToFileURL(compiler.compile(join(ROOT, "src/components/form/fact-row.tsx"))).href)) as {
  FACT_ROW_DRAWER: (props: { fact: unknown; hint?: string }) => unknown;
};

import type { FormBinding as FormBindingOf, SettingIdsOf, Transport } from "../../shared/settings-kit";
type ThemeList = import("../../shared/protocol").ThemeList;
type Ids = SettingIdsOf<"themes">;
type Form = FormBindingOf<Ids>;

const solid = await import("solid-js");
const { solidCells } = await import("./settings-kit/solid");
const { createForm } = await import("./settings-kit/form");
const { THEMES_FORM } = await import("./settings-forms/themes");
const { PAGE } = await import("./settings-pages/themes");
const { followThemeList, noteThemeList, noteThemeListError, resetThemeList, themeList, THEMES_WORDS } = await import("./themes-source");
const { announcement, unannounce } = await import("./ui-state");
const { clearTheme, clearTypography, setTextSize } = await import("./theme");
const { DARK_BUILTIN, DRACULA, LIGHT_BUILTIN, listOf, NEON_BROKEN, SOLAR, THEMES_DIR } = await import("./themes-fixtures.test.helper");

/** A shim node with the extra fields the card grid and the tests read (layout stub, browser dataset, checked). */
type GridNode = DomNode & { offsetTop?: number; dataset?: { gridIndex?: string }; checked?: boolean };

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
const classOf = (n: DomNode): string => String(n.props?.class ?? n.props?.className ?? "");
const radioOf = (card: DomNode): DomNode | undefined => findAll(card, (x) => x.tag === "input" && x.props?.type === "radio")[0];
const hasClass = (n: DomNode, cls: string): boolean => classOf(n).split(/\s+/).includes(cls);
const hasCheck = (slot: "dark" | "light", key: string): boolean => {
  const card = byMark(root!, `themes.${slot}#${key}`)[0];
  return !!card && findAll(card, (x) => hasClass(x, "settings-theme-check")).length > 0;
};
/** The list's one tab stop (tabindex 0) is the checked card's radio; every other usable radio is -1. */
const assertTabStop = (slot: "dark" | "light", key: string): void => {
  const inputs = cardsOf(slot).map(radioOf).filter((x): x is DomNode => !!x);
  const stops = inputs.filter((x) => x.props?.tabindex === 0 || x.props?.tabindex === "0");
  assert.equal(stops.length, 1, `${slot}: one tab stop (got ${stops.length})`);
  assert.equal(stops[0], radioOf(byMark(root!, `themes.${slot}#${key}`)[0]!), `${slot}: the tab stop is the checked card ${key}`);
  assert.ok(
    inputs.filter((x) => x !== stops[0]).every((x) => x.props?.tabindex === -1 || x.props?.tabindex === "-1"),
    `${slot}: every other usable radio is -1`,
  );
};
const cardsOf = (slot: "dark" | "light"): DomNode[] =>
  findAll(root!, (x) => x.kind === "el" && typeof x.props?.["data-grid-option"] === "string" && String(x.props?.["data-item"] ?? "").startsWith(`themes.${slot}#`));
const keysOf = (slot: "dark" | "light"): string[] => cardsOf(slot).filter((c) => !!radioOf(c)).map((c) => String(c.props!["data-grid-option"]));
const storedTheme = (): { dark?: { id?: string } | null; light?: { id?: string } | null } | null => {
  const raw = stored.get("sova:theme");
  return raw ? (JSON.parse(raw) as { dark?: { id?: string } | null; light?: { id?: string } | null }) : null;
};
const darkId = (): string | null => storedTheme()?.dark?.id ?? null;
const lightId = (): string | null => storedTheme()?.light?.id ?? null;

let root: DomNode | null = null;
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

/** The shim's elements have no dataset; the grid reads the radio's data-grid-index through dataset.gridIndex. */
function stampDataset(): void {
  for (const input of findAll(root!, (n) => n.tag === "input" && n.props?.type === "radio"))
    (input as GridNode).dataset = { gridIndex: String(input.props?.["data-grid-index"] ?? "") };
}

/** Mount the real Themes page (PageView + themesScreen editors) over the list, with the form loaded. */
async function mount(list: ThemeList, opts: { theme?: string } = {}): Promise<{ root: DomNode; form: Form }> {
  fresh();
  if (opts.theme !== undefined) stored.set("sova:theme", opts.theme);
  const f = createForm(THEMES_FORM, transport, solidCells);
  await f.load();
  const sc = screenMod.themesScreen([f], transport);
  noteThemeList(list);
  const container = makeNode(doc, "root");
  doc.setRoot(container);
  doc.activeElement = null;
  disposeRoot = solid.createRoot((dispose) => {
    shimMod.insert(container, () =>
      shimMod.createComponent(pageMod.PageView, {
        page: PAGE,
        forms: [f],
        words: THEMES_WORDS,
        views: sc.views,
        editors: sc.editors,
        rowDrawers: sc.rowDrawers,
        facts: sc.facts,
        actions: sc.actions,
      }),
    );
    return dispose;
  });
  root = container;
  form = f;
  await until("dark cards drawn", () => byMark(container, "themes.dark#dark").length > 0);
  await until("light cards drawn", () => byMark(container, "themes.light#light").length > 0);
  await tick();
  stampDataset();
  writes = 0;
  return { root: container, form: f };
}
function unmount(): void {
  disposeRoot?.();
  disposeRoot = null;
  root = null;
  form = null;
}

/**
 * A card click with the real mouse focus order (the shared shim's mouseClick: pointerdown, focusout/focusin with
 * relatedTarget, focus, pointerup, click), then the radio's change (which picks through the field).
 */
function clickCard(slot: "dark" | "light", key: string): void {
  const card = byMark(root!, `themes.${slot}#${key}`)[0];
  assert.ok(card, `${slot} card ${key} exists`);
  const input = radioOf(card!);
  assert.ok(input, `${slot} card ${key} has a radio`);
  mouseClick(doc, input!);
  (input as GridNode).checked = true;
  fireBubble(input!, handlerNames("onChange"), { type: "change" });
}

/** A key press on the focused radio: keydown bubbles from the radio through its ancestors (the grid's list handler). */
function pressKey(key: string): { prevented: boolean } {
  const target = doc.activeElement;
  assert.ok(target && target.tag === "input", `a radio is focused before ${key}`);
  assert.equal(target!.props?.type, "radio");
  return { prevented: keyDown(target!, key).defaultPrevented };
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
    assert.equal(findAll(r, (x) => x.props?.["aria-readonly"] !== undefined).length, 0, "the cards are not aria-readonly");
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
    // The selected card shows its check mark (as today's screen and J); an unchecked card does not.
    assert.ok(findAll(darkCard, (x) => hasClass(x, "settings-theme-check")).length === 1, "the checked card carries the check mark");
    assert.ok(findAll(darkCard, (x) => hasClass(x, "icon")).length >= 1, "the check mark draws the check icon");
    assert.equal(hasCheck("dark", "dracula"), false, "an unchecked card carries no check mark");
    assert.equal(hasCheck("light", "light"), true, "the light list's checked card carries its check mark");
    assert.equal(hasCheck("light", "solar"), false);
    const body = byMark(darkCard, "themes.files#swatches")[0];
    assert.ok(body, "the body wrapper carries themes.files#swatches");
    assert.ok(byMark(body!, "themes.files#built-in").length > 0, "a built-in card's body carries the nested themes.files#built-in");
    const dots = findAll(body!, (x) => classOf(x).split(/\s+/).includes("settings-theme-swatch"));
    assert.equal(dots.length, 5, "five swatches");
    assert.deepEqual(
      dots.map((d) => String((d.props?.style as Record<string, string>)?.background ?? "")),
      ["#17171C", "#2C2C38", "#8E88FF", "#B8302B", "#17171C"],
      "the swatches are the theme's own colours",
    );
    assert.match(textOf(body!), /Aa\s*0x1F/);
    assert.match(textOf(body!), /Dark base · Built-in/);
    // A user file: nested #user-file mark, its path title, and the sample in the theme's own faces.
    const mineCard = byMark(r, "themes.dark#mine")[0]!;
    assert.match(String(mineCard.props!.title ?? ""), /mine\.json$/);
    const mineBody = byMark(mineCard, "themes.files#swatches")[0]!;
    assert.ok(byMark(mineBody, "themes.files#user-file").length > 0, "a user card's body carries the nested themes.files#user-file");
    const faceBox = findAll(mineBody, (x) => classOf(x).split(/\s+/).includes("settings-theme-card-body"))[0]!;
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
    assert.match(textOf(brokenMark), /neon\.json/);
    assert.match(textOf(brokenMark), /We couldn't read this theme\. Expected double-quoted property name/);
    assert.match(textOf(broken), /can't be used/);
    // One roving tab stop per list: the checked card's radio; every other usable radio -1.
    for (const slot of ["dark", "light"] as const) {
      const inputs = cardsOf(slot).map(radioOf).filter((x): x is DomNode => !!x);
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
    const checkedRadio = (slot: "dark" | "light") => findAll(byMark(r, `themes.${slot}`)[0]!, (x) => x.tag === "input" && x.props?.checked === true)[0];
    assert.ok(checkedRadio("dark"), "the built-in Dark is checked");
    assert.ok(checkedRadio("light"), "the built-in Light is checked");

    // A click picks through the field's own pick and saves exactly once.
    clickCard("dark", "dracula");
    await until("the click picks Dracula", () => darkId() === "dracula");
    assert.equal(themeWrites - writes, 1, "one save for the click");
    writes = themeWrites;
    await tick(15);
    assert.equal(themeWrites - writes, 0, "no second save after the click settled");
    assert.equal((f.field("themes.dark" as never).value() as { id?: string } | undefined)?.id, "dracula");
    assert.equal(checkedRadio("dark"), radioOf(byMark(r, "themes.dark#dracula")[0]!), "the clicked card is checked");
    assert.equal(doc.activeElement, radioOf(byMark(r, "themes.dark#dracula")[0]!), "the click focused the radio (real mouse order)");
    assertTabStop("dark", "dracula");
    assert.equal(hasCheck("dark", "dracula"), true, "the selected card shows its check mark after the click");
    assert.equal(hasCheck("dark", "dark"), false, "the previously selected card loses its check mark");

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
    await pressAndPick("ArrowLeft", "dark");
    await pressAndPick("ArrowLeft", "d4"); // Left at the first card wraps to the last usable, never the broken file
    assert.equal(doc.activeElement, radioOf(byMark(r, "themes.dark#d4")[0]!), "focus moved to the card Left landed on");
    await pressAndPick("Home", "dark");
    assertTabStop("dark", "dark");
    await pressAndPick("End", "d4");
    assert.equal(darkId(), "d4", "End lands on the last usable card, not the broken one");
    assertTabStop("dark", "d4");
    assert.equal(hasCheck("dark", "d4"), true);
    assert.equal(hasCheck("dark", "dark"), false);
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

test("Up/Down step one rendered row with stubbed card positions, stop at the edges with no write, and Kit 149 cancels the browser default", { timeout: 20_000 }, async () => {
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
        (card as GridNode).offsetTop = Math.floor(i / cols) * 100;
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
    // Down at the bottom row: stops, no pick, no write; Kit 149 cancels the browser default (no native radio move).
    before = themeWrites;
    res = pressKey("ArrowDown");
    await tick(15);
    assert.equal(res.prevented, true, "Down at the bottom row still cancels the browser default (Kit 149)");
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
    assert.equal(res.prevented, true, "Up at the top row still cancels the browser default (Kit 149)");
    assert.equal(darkId(), "dark");
    assert.equal(themeWrites - before, 0, "Up at the top row writes nothing");
    // One column (a phone): every card its own row, so Down steps one card.
    keys.forEach((key, i) => {
      (byMark(r, `themes.dark#${key}`)[0]! as GridNode).offsetTop = i * 100;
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

test("a 2-second poll with the same list keeps the same card elements and focus; adding or removing a theme keeps focus on a survivor", { timeout: 20_000 }, async () => {
  const darks = darkCards(5);
  const base = listOf([...darks, LIGHT_BUILTIN, SOLAR]);
  const { root: r } = await mount(base);
  try {
    clickCard("dark", "dracula");
    await until("the click picks Dracula", () => darkId() === "dracula");
    const radio = radioOf(byMark(r, "themes.dark#dracula")[0]!)!;
    assert.equal(doc.activeElement, radio);

    // A poll with the same list (fresh objects, as a fetch answers) keeps the card element and focus.
    noteThemeList(JSON.parse(JSON.stringify(base)) as ThemeList);
    await tick(10);
    assert.equal(byMark(r, "themes.dark#dracula").length, 1);
    assert.equal(radioOf(byMark(r, "themes.dark#dracula")[0]!), radio, "the same radio element survives a no-change poll");
    assert.equal(doc.activeElement, radio, "focus stays on the radio after a no-change poll");
    assert.equal(hasCheck("dark", "dracula"), true);
    // An Arrow key still moves the pick after the poll.
    let before = themeWrites;
    const moved = pressKey("ArrowRight");
    assert.equal(moved.prevented, true);
    await until("ArrowRight still picks after a poll", () => darkId() === "d1");
    assert.equal(themeWrites - before, 1, "one save for the arrow after the poll");
    const d1Radio = radioOf(byMark(r, "themes.dark#d1")[0]!)!;
    assert.equal(doc.activeElement, d1Radio, "focus moved with the arrow after the poll");

    // A poll that adds a theme keeps the surviving card's element and focus.
    const added = { ...DRACULA, id: "added", name: "Added", source: "user" as const, path: `${THEMES_DIR}/added.json` };
    noteThemeList(listOf([...darks, added, LIGHT_BUILTIN, SOLAR]));
    await tick(10);
    assert.equal(byMark(r, "themes.dark#added").length, 1, "the added theme is drawn");
    assert.equal(radioOf(byMark(r, "themes.dark#d1")[0]!), d1Radio, "the surviving card keeps its radio after a poll adds a theme");
    assert.equal(doc.activeElement, d1Radio, "focus stays on the surviving card after a poll adds a theme");
    assertTabStop("dark", "d1");

    // A poll that removes another theme keeps the surviving card's element and focus.
    noteThemeList(listOf([...darks.filter((t) => t.id !== "d3"), LIGHT_BUILTIN, SOLAR]));
    await tick(10);
    assert.equal(byMark(r, "themes.dark#d3").length, 0, "the removed theme is gone");
    assert.equal(radioOf(byMark(r, "themes.dark#d1")[0]!), d1Radio, "the surviving card keeps its radio after a poll removes a theme");
    assert.equal(doc.activeElement, d1Radio, "focus stays on the surviving card after a poll removes a theme");
    assertTabStop("dark", "d1");
  } finally {
    unmount();
  }
});

test("Use Theme Fonts announces Back to the theme's fonts. as the final line (the real two-step effect)", { timeout: 20_000 }, async () => {
  fresh();
  stored.set("sova:typography", JSON.stringify({ text: "ibm-plex-sans", mono: "ibm-plex-mono" }));
  stored.set("sova:theme", JSON.stringify({ v: 2, mode: "dark", light: null, dark: null }));
  const list = listOf([DARK_BUILTIN, LIGHT_BUILTIN]);
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.pathname : input.url;
    if (url.includes("/api/themes")) return Response.json(list);
    return new Response("no route", { status: 404 });
  }) as typeof fetch;
  (doc as TestDom & { hidden?: boolean }).hidden = false;
  const seen: string[] = [];
  const container = makeNode(doc, "root");
  doc.setRoot(container);
  doc.activeElement = null;
  const panelMod = (await import(pathToFileURL(compiler.compile(join(ROOT, "src/components/ThemesSettings.tsx"))).href)) as {
    ThemesPanel: (props: Record<string, unknown>) => unknown;
  };
  let dispose: (() => void) | null = null;
  try {
    dispose = solid.createRoot((d) => {
      solid.createEffect(() => {
        const line = announcement();
        if (line) seen.push(line);
      });
      shimMod.insert(container, () => shimMod.createComponent(panelMod.ThemesPanel, {}));
      return d;
    });
    await until("ThemesPanel draws its cards", () => byMark(container, "themes.dark#dark").length > 0);
    await until("the panel form read", () => screenMod.themesForm.loaded());
    await until("both font picks loaded", () => screenMod.themesForm.field("themes.text-font" as never).value() === "ibm-plex-sans");
    const row = byMark(container, "themes.theme-fonts")[0]!;
    const button = findAll(row, (n) => n.tag === "button")[0]!;
    assert.ok(button, "Use Theme Fonts button is drawn");
    const held = announcement();
    if (held) unannounce(held);
    await tick(5);
    seen.length = 0;
    // The real press: clears storage/root/selects, reloads the form, and the screen's effect announces in order.
    mouseClick(doc, button);
    await until("both faces cleared", () => screenMod.themesForm.field("themes.text-font" as never).value() === null);
    await until("the reset line lands", () => seen.length > 0);
    await tick(20);
    assert.equal(seen.at(-1), "Back to the theme's fonts.", `final announcement: ${JSON.stringify(seen)}`);
    assert.ok(!seen.some((l) => /is now the theme's font/.test(l)), `no font-default line is announced: ${JSON.stringify(seen)}`);
  } finally {
    dispose?.();
    globalThis.fetch = realFetch;
    delete (doc as TestDom & { hidden?: boolean }).hidden;
    resetThemeList();
    await tick();
  }
});

test("the roving tab stop follows the checked card, not the first card", { timeout: 20_000 }, async () => {
  const darks = darkCards(5);
  const seed = JSON.stringify({ v: 2, mode: "dark", light: null, dark: { id: "dracula", base: "dark", tokens: DRACULA.tokens } });
  const { root: r } = await mount(listOf([...darks, LIGHT_BUILTIN]), { theme: seed });
  try {
    assert.equal(darkId(), "dracula", "the list starts with a non-first card checked");
    assert.equal(radioOf(byMark(r, "themes.dark#dracula")[0]!)!.props?.tabindex, 0, "the checked (second) card is the tab stop");
    assert.equal(radioOf(byMark(r, "themes.dark#dark")[0]!)!.props?.tabindex, -1, "the first card is not the tab stop");
    assertTabStop("dark", "dracula");
    // Moving to another card moves the single tab stop with the check.
    const radio = radioOf(byMark(r, "themes.dark#dracula")[0]!)!;
    radio.focus!();
    pressKey("ArrowRight");
    await until("ArrowRight picks d1", () => darkId() === "d1");
    assertTabStop("dark", "d1");
    assert.equal(radioOf(byMark(r, "themes.dark#dracula")[0]!)!.props?.tabindex, -1, "the previously checked card is no longer the tab stop");
  } finally {
    unmount();
  }
});

test("an unchanged poll notifies no list watcher and the Theme files fact never flashes Reading…", { timeout: 20_000 }, async () => {
  const base = listOf([...darkCards(3), LIGHT_BUILTIN]);
  let notes = 0;
  const stop = followThemeList(() => notes++);
  const { root: r } = await mount(base);
  try {
    await until("fact row shows the count", () => textOf(byMark(r, "themes.files")[0]!).includes("4 themes loaded"));
    await tick(5);
    notes = 0;
    noteThemeList(JSON.parse(JSON.stringify(base)) as ThemeList);
    const rowText = () => textOf(byMark(r, "themes.files")[0]!);
    assert.equal(notes, 0, "a no-change poll notifies no follower of the list");
    assert.doesNotMatch(rowText(), /Reading…/, "the fact row does not flash Reading… on a no-change poll");
    await tick(10);
    assert.equal(notes, 0, "still no notification once the poll settles");
    assert.match(rowText(), /4 themes loaded/);
  } finally {
    stop();
    unmount();
  }
});

test("a failed fact row recovers when a retry clears the list error with the same list", { timeout: 20_000 }, async () => {
  fresh();
  const list = listOf([...darkCards(3), LIGHT_BUILTIN]);
  const { THEMES } = await import("../../shared/settings/themes");
  const { createFact } = await import("./settings-kit/facts");
  let failures = 2; // createFact reads once at creation; the first list answer reads again
  const fact = createFact(
    THEMES["themes.files"],
    async () => {
      if (failures > 0) {
        failures--;
        throw new Error("boom");
      }
      const current = themeList();
      return current ? `${current.themes.length} themes loaded` : null;
    },
    transport,
    solidCells,
    { failed: "Couldn't read the theme files." },
  );
  const stopList = followThemeList(() => void fact.reload());
  const container = makeNode(doc, "root");
  doc.setRoot(container);
  const dispose = solid.createRoot((d) => {
    shimMod.insert(container, () => shimMod.createComponent(factRowMod.FACT_ROW_DRAWER as (props: Record<string, unknown>) => unknown, { fact }));
    return d;
  });
  try {
    resetThemeList();
    // First answer: the fact's read fails, so its row shows the failed state.
    noteThemeList(list);
    await tick(10);
    const rowText = () => textOf(byMark(container, "themes.files")[0]!);
    assert.match(rowText(), /Couldn't read the theme files\./, "the fact row is failed after the failed read");
    // A poll fails; its retry returns the very same list, so only the error clears.
    noteThemeListError("Temporarily unavailable");
    noteThemeList(JSON.parse(JSON.stringify(list)) as ThemeList);
    await tick(10);
    assert.doesNotMatch(rowText(), /Couldn't read the theme files\./, "the failed state is gone once the error cleared");
    assert.match(rowText(), /4 themes loaded/, "the fact row shows the count again");
  } finally {
    dispose();
    stopList();
    resetThemeList();
    await tick();
  }
});
