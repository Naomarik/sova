// Run: pnpm test -- src/lib/themes-page-open.browser.test.ts
// Rule R4's client binding proof for Settings → Themes' already-open page (the six `page × opened` places: mode,
// both picks, both fonts and the text size): Solid's reactive (browser) build, a stand-in document and localStorage,
// no real browser. The client source (src/lib/theme.ts: its signals and its paint of the document root) is live before
// the save; a reactive read held before the save stands for the already-open page and is read again after a save
// through the screen's own immediate form (src/lib/settings-forms/themes.ts). A page that keeps its first read fails
// here. The pre-paint (next-reload) places are proven in server/settings-proof/themes.test.ts.
// Time (R6): under 0.2 s fresh (in-process signals and one form, no app or browser start).
import assert from "node:assert/strict";
import { test } from "node:test";
if (!import.meta.resolve("solid-js").endsWith("/dist/solid.js")) throw new Error("run with --conditions=browser (the *.browser.test.ts invocation)");

// The stand-in window, installed before the client source loads: its storage, its root's style and attributes.
const styles = new Map<string, string>();
const attrs = new Map<string, string>();
const store = new Map<string, string>();
const g = globalThis as Record<string, unknown>;
g.document = {
  documentElement: {
    style: {
      setProperty: (k: string, v: string) => void styles.set(k, v),
      removeProperty: (k: string) => void styles.delete(k),
    },
    setAttribute: (k: string, v: string) => void attrs.set(k, v),
    removeAttribute: (k: string) => void attrs.delete(k),
  },
  querySelector: () => null,
  addEventListener: () => {},
  removeEventListener: () => {},
};
g.localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
};
g.matchMedia = () => ({ matches: false, media: "(prefers-color-scheme: light)", addEventListener: () => {}, removeEventListener: () => {} });
if (typeof g.addEventListener !== "function") g.addEventListener = () => {};

const solid = await import("solid-js");
const theme = await import("./theme");
const { THEMES_FORM } = await import("./settings-forms/themes");
const { createForm } = await import("./settings-kit/form");
const { plainCells } = await import("./settings-kit/cells");
const { THEMES } = await import("../../shared/settings/themes");
const { knowDeclarations } = await import("./settings-kit/declarations");
knowDeclarations(THEMES);

const transport = async () => new Response("{}");
const form = createForm(THEMES_FORM, transport as never, plainCells);
const pick = (id: string, value: unknown) =>
  (form.field(id as never) as unknown as { pick(v: unknown): void }).pick(value);

/** Let Solid's effects and the immediate saves' microtasks land. */
const settle = async () => {
  for (let i = 0; i < 8; i++) await Promise.resolve();
};

/** What an already-open page shows: a reactive read over the client source's signals, held before the save. */
function openPage<T>(read: () => T): { seen: T[]; dispose: () => void } {
  const seen: T[] = [];
  const dispose = solid.createRoot((dispose) => {
    solid.createRenderEffect(() => {
      seen.push(read());
    });
    return dispose;
  });
  return { seen, dispose };
}

/** Back on the starting setup: Dark, both built-ins, the theme's fonts, Medium, nothing stored. */
function fresh() {
  theme.clearTheme();
  theme.clearTypography();
  theme.setTextSize("medium");
  store.clear();
  styles.clear();
  attrs.clear();
  form.reset();
}

test("an already-open page's theme takes the saved pick without a reload", async () => {
  fresh();
  await form.load();
  const page = openPage(() => ({ base: theme.shownBase(), theme: theme.activeThemeId() }));
  try {
    assert.deepEqual(page.seen.at(-1), { base: "dark", theme: "dark" }, "the open page starts on the built-in Dark");
    pick("themes.dark", { id: "proof-night", base: "dark", tokens: { bg: "#101018", surface: "#181820" } });
    assert.deepEqual(await form.save(), { status: "saved", notes: [] });
    await settle();
    assert.deepEqual(page.seen.at(-1), { base: "dark", theme: "proof-night" }, "the open page wears the saved pick, not its first read");
    assert.equal(styles.get("--color-surface"), "#181820", "the window's root takes the saved pick's tokens");
    assert.ok(
      page.seen.some((s) => s.theme === "dark") && page.seen.some((s) => s.theme === "proof-night"),
      "the same read held the built-in before the save and the pick after it",
    );
  } finally {
    page.dispose();
  }
});

test("an already-open page takes a saved mode, font pick and size at once", async () => {
  fresh();
  await form.load();
  const page = openPage(() => ({
    mode: theme.themeMode(),
    base: theme.shownBase(),
    text: theme.typography().text,
    mono: theme.typography().mono,
    size: theme.textSize(),
  }));
  try {
    assert.deepEqual(page.seen.at(-1), { mode: "dark", base: "dark", text: null, mono: null, size: "medium" });
    pick("themes.mode", "light");
    assert.deepEqual(await form.save(), { status: "saved", notes: [] });
    pick("themes.text-font", "inter");
    assert.deepEqual(await form.save(), { status: "saved", notes: [] });
    pick("themes.code-font", "fira-code");
    assert.deepEqual(await form.save(), { status: "saved", notes: [] });
    pick("themes.text-size", "large");
    assert.deepEqual(await form.save(), { status: "saved", notes: [] });
    await settle();
    assert.deepEqual(page.seen.at(-1), { mode: "light", base: "light", text: "inter", mono: "fira-code", size: "large" }, "the open page follows every saved value, with no reload");
    assert.equal(attrs.get("data-theme"), "light");
    assert.match(styles.get("--font-body") ?? "", /^"Inter"/);
    assert.match(styles.get("--font-mono") ?? "", /^"Fira Code"/);
    assert.equal(styles.get("--fs-body"), "15.5px");
    assert.ok(page.seen.some((s) => s.mode === "dark" && s.size === "medium"), "the same read held the earlier values before the saves");
  } finally {
    page.dispose();
  }
});

test("an already-open page's pick and notice follow the list read again when its file is gone", async () => {
  fresh();
  await form.load();
  pick("themes.dark", { id: "proof-gone", base: "dark", tokens: { surface: "#010203" } });
  assert.deepEqual(await form.save(), { status: "saved", notes: [] });
  const page = openPage(() => ({ theme: theme.activeThemeId(), dropped: theme.droppedTheme()?.id ?? null }));
  try {
    assert.deepEqual(page.seen.at(-1), { theme: "proof-gone", dropped: null });
    // The next list answer no longer has the picked file: the store falls back to the built-in Dark and says why.
    theme.reconcileTheme({ dir: "/themes", themes: [{ id: "dark", name: "Dark", source: "builtin", path: "/themes/dark.json", base: "dark", tokens: {}, warnings: [] }] });
    await settle();
    assert.deepEqual(page.seen.at(-1), { theme: "dark", dropped: "proof-gone" }, "the open page went back to the built-in and names the gone pick");
  } finally {
    page.dispose();
  }
});
