/**
 * Settings → Themes, proven (shared/settings/themes.ts) at the page: saved through the page's own functions
 * (src/lib/theme.ts setThemeMode, pickTheme, setTypography, setTextSize: what the screen's controls call), on this
 * browser's storage (the proof's stand-in localStorage). The places are what the page puts on the document's root
 * element, on a stand-in document as small as the page needs (src/lib/theme.test.ts's): the attribute and the custom
 * properties it wears now (src/lib/theme.ts paint), and what a page loading next wears before its first frame
 * (src/lib/theme-prepaint.ts prepaintTheme, the script index.html runs first). The system asks for light, so Auto wears
 * light. Page modules are imported when a place first acts.
 */
import type { ActionBinding, EffectProof, ProofEnv, SettingBinding } from "../engine.test.helper";
import type { Transport } from "../../../shared/settings-kit";
import { FS_DEFAULT, fontById } from "../../../src/lib/typography";

/** One document's root, as the page writes it: its attribute and custom properties. */
interface Root {
  attributes: Map<string, string>;
  style: Map<string, string>;
}
function aDocument(): { doc: unknown; root: Root } {
  const root: Root = { attributes: new Map(), style: new Map() };
  const meta = { setAttribute: () => {} };
  const doc = {
    documentElement: {
      style: { setProperty: (k: string, v: string) => void root.style.set(k, v), removeProperty: (k: string) => void root.style.delete(k) },
      setAttribute: (k: string, v: string) => void root.attributes.set(k, v),
      removeAttribute: (k: string) => void root.attributes.delete(k),
    },
    querySelector: () => meta,
    addEventListener: () => {},
    removeEventListener: () => {},
  };
  return { doc, root };
}

/** This window: its document, the system asking for light, installed once before the page's modules load. */
let window_: Root | undefined;
function theWindow(): Root {
  if (window_) return window_;
  const g = globalThis as Record<string, unknown>;
  const { doc, root } = aDocument();
  g.document = doc;
  g.matchMedia = () => ({ matches: true, media: "(prefers-color-scheme: light)", addEventListener: () => {}, removeEventListener: () => {} });
  if (typeof g.addEventListener !== "function") g.addEventListener = () => {};
  // The page's address, with no ?theme= reset in it.
  if (!g.location) g.location = { search: "" };
  window_ = root;
  return root;
}
const page = async () => (theWindow(), import("../../../src/lib/theme"));

/** What this window wears now: its base (no attribute is the built-in Dark) and one custom property. */
async function worn(property?: string): Promise<{ base: string; value?: string }> {
  await page();
  const root = theWindow();
  return { base: root.attributes.get("data-theme") ?? "dark", ...(property && root.style.has(property) ? { value: root.style.get(property) } : {}) };
}
/** What a page loading now wears before its first frame: index.html's first script, on a document of its own. */
async function prepainted(property?: string): Promise<{ base: string; value?: string }> {
  await page();
  const { prepaintTheme, THEME_KEY } = await import("../../../src/lib/theme-prepaint");
  const { BASE_SURFACE, CSS_PROPERTY } = await import("../../../shared/theme");
  const g = globalThis as Record<string, unknown>;
  const was = g.document;
  const { doc, root } = aDocument();
  g.document = doc;
  try {
    prepaintTheme(CSS_PROPERTY, BASE_SURFACE, THEME_KEY);
  } finally {
    g.document = was;
  }
  return { base: root.attributes.get("data-theme") ?? "dark", ...(property && root.style.has(property) ? { value: root.style.get(property) } : {}) };
}
/** A page loaded before the save: what its pre-paint put on, kept. */
const loadedBefore = (property?: string) => ({ take: () => prepainted(property), observe: async (h: unknown) => h });
/**
 * A page already open (the `page × opened` places: mode, picks, fonts, size): its reactive reads follow the client
 * source's signals at once (src/lib/themes-page-open.browser.test.ts proves them held before the save and read again
 * after it); here the window's root, which the store repaints on every save, is taken before and read again after.
 */
const openPage = <O,>(observe: () => Promise<O>) => ({ take: observe, observe: () => observe() });

type Pick = { id: string; base: "light" | "dark"; tokens: Record<string, string> };
const SURFACE = "--color-surface";
const pick = (id: string, base: Pick["base"], surface: string): Pick => ({ id, base, tokens: { surface } });
/** The page back on its defaults (the ?theme=default reset, both faces the theme's, Medium), so only the setting decides. */
const fresh = async () => {
  const t = await page();
  t.clearTheme();
  t.clearTypography();
  t.setTextSize("medium");
};
const done = () => new Response("{}");

/** The base each mode wears, the system asking for light. */
const BASE = { light: "light", dark: "dark", auto: "light" } as const;
const atOnce = (seam: string, property: string | undefined, expect: (v: any) => unknown) => ({
  seam,
  observe: () => worn(property),
  expect,
  opened: openPage(() => worn(property)),
});
const beforeFirstPaint = (property: string | undefined, expect: (v: any) => unknown) => ({
  seam: "src/lib/theme-prepaint.ts prepaintTheme (index.html's first script): the next page's root before its first frame",
  observe: () => prepainted(property),
  expect,
  opened: loadedBefore(property),
});

export const THEMES_BINDINGS = {
  "themes.mode": {
    prepare: fresh,
    save: async (v: "light" | "dark" | "auto") => ((await page()).setThemeMode(v), done()),
    places: {
      page: [
        atOnce("src/lib/theme.ts setThemeMode → paint: this window's root", undefined, (v: keyof typeof BASE) => ({ base: BASE[v] })),
        beforeFirstPaint(undefined, (v: keyof typeof BASE) => ({ base: BASE[v] })),
      ],
    },
  },
  "themes.light": {
    // Light showing, so the light list's pick is what the window wears.
    prepare: async () => (await fresh(), (await page()).setThemeMode("light")),
    values: [pick("proof-light", "light", "#fafaf0"), pick("proof-paper", "light", "#f0f0e0")],
    save: async (v: Pick) => ((await page()).pickTheme(v), done()),
    places: {
      page: [
        atOnce("src/lib/theme.ts pickTheme → paint: this window's root", SURFACE, (v: Pick | null) => ({ base: "light", ...(v ? { value: v.tokens.surface } : {}) })),
        beforeFirstPaint(SURFACE, (v: Pick | null) => ({ base: "light", ...(v ? { value: v.tokens.surface } : {}) })),
      ],
    },
  },
  "themes.dark": {
    prepare: async () => (await fresh(), (await page()).setThemeMode("dark")),
    values: [pick("proof-night", "dark", "#101018"), pick("proof-ink", "dark", "#181820")],
    save: async (v: Pick) => ((await page()).pickTheme(v), done()),
    places: {
      page: [
        atOnce("src/lib/theme.ts pickTheme → paint: this window's root", SURFACE, (v: Pick | null) => ({ base: "dark", ...(v ? { value: v.tokens.surface } : {}) })),
        beforeFirstPaint(SURFACE, (v: Pick | null) => ({ base: "dark", ...(v ? { value: v.tokens.surface } : {}) })),
      ],
    },
  },
  "themes.text-font": {
    prepare: fresh,
    save: async (v: string | null) => ((await page()).setTypography({ text: v as never }), done()),
    places: { page: atOnce("src/lib/theme.ts setTypography → paint: this window's root", "--font-body", (v: string | null) => ({ base: "dark", ...(v ? { value: fontById("text", v)!.stack } : {}) })) },
  },
  "themes.code-font": {
    prepare: fresh,
    save: async (v: string | null) => ((await page()).setTypography({ mono: v as never }), done()),
    places: { page: atOnce("src/lib/theme.ts setTypography → paint: this window's root", "--font-mono", (v: string | null) => ({ base: "dark", ...(v ? { value: fontById("mono", v)!.stack } : {}) })) },
  },
  "themes.text-size": {
    prepare: fresh,
    save: async (v: "small" | "medium" | "large") => ((await page()).setTextSize(v), done()),
    places: {
      page: {
        seam: "src/lib/theme.ts setTextSize → paint: this window's root, its body text against the default scale",
        observe: () => wornSize(),
        expect: (v: "small" | "medium" | "large") => (v === "small" ? "smaller" : v === "large" ? "larger" : "the default scale"),
        opened: openPage(wornSize),
      },
    },
  },
} satisfies Record<string, SettingBinding>;

/** The body size on this window's root, against the default scale. */
async function wornSize(): Promise<string> {
  const w = await worn("--fs-body");
  const px = w.value === undefined ? undefined : parseFloat(w.value);
  return px === undefined ? "the default scale" : px < FS_DEFAULT.body! ? "smaller" : px > FS_DEFAULT.body! ? "larger" : "the same size, written";
}

/** What this window wears of one theme's tokens and faces, and the dropped-pick notice: the Refresh effect. */
async function wornRefresh(): Promise<{ surface: string; dropped: string | null }> {
  await page();
  const root = theWindow();
  return { surface: root.style.get("--color-surface") ?? "built-in", dropped: (await page()).droppedTheme()?.id ?? null };
}
let refreshFile = "";

/**
 * Themes' two declared buttons, pressed as the screen presses them:
 * - Refresh: GET /api/themes again (server/themes.ts listThemes) through src/lib/theme.ts refreshThemes and its
 *   reconcileTheme: a picked user theme whose file was removed falls back to the built-in Dark and the notice names it.
 * - Use Theme Fonts: src/lib/theme.ts clearTypography: both faces leave the window's root and the theme's own faces
 *   from the picked theme are back.
 */
export const THEMES_ACTIONS = {
  "themes.refresh": {
    press: async (env: ProofEnv) => {
      if (refreshFile) (await import("node:fs")).rmSync(refreshFile, { force: true });
      const { refreshThemes } = await import("../../../src/lib/theme");
      const t: Transport = (path, init) => env.request(path, init);
      await refreshThemes(t);
      return new Response("{}");
    },
    places: {
      page: {
        seam: "src/lib/theme.ts refreshThemes (GET /api/themes, the server/themes.ts listThemes answer, then reconcileTheme): the list read again, a pick whose file is gone back on its built-in, the notice naming it",
        arrange: async () => {
          await fresh();
          const { mkdirSync, writeFileSync } = await import("node:fs");
          const { join } = await import("node:path");
          const { userThemesDir } = await import("../../themes");
          const dir = userThemesDir();
          mkdirSync(dir, { recursive: true });
          refreshFile = join(dir, "proof-refresh.json");
          writeFileSync(refreshFile, JSON.stringify({ name: "Proof Refresh", extends: "dark", colors: { bg: "#123456", surface: "#123456" } }));
          const t = await page();
          t.pickTheme({ id: "proof-refresh", base: "dark", tokens: { surface: "#123456" } });
          return undefined;
        },
        observe: async () => wornRefresh(),
        before: { surface: "#123456", dropped: null },
        after: { surface: "built-in", dropped: "proof-refresh" },
      } satisfies EffectProof<{ surface: string; dropped: string | null }>,
    },
  },
  "themes.theme-fonts": {
    press: async () => {
      (await page()).clearTypography();
      return new Response("{}");
    },
    places: {
      page: {
        seam: "src/lib/theme.ts clearTypography (what Use Theme Fonts calls): both font overrides taken off the window's root, the picked theme's own faces back",
        arrange: async () => {
          await fresh();
          const t = await page();
          t.pickTheme({ id: "proof-fonts", base: "dark", tokens: { "font-body": '"Iosevka", sans-serif', "font-mono": '"Iosevka Mono", monospace' } });
          t.setTypography({ text: "inter", mono: "fira-code" });
          return undefined;
        },
        observe: async () => {
          await page();
          const root = theWindow();
          return { body: root.style.get("--font-body") ?? "", mono: root.style.get("--font-mono") ?? "" };
        },
        before: { body: fontById("text", "inter")!.stack, mono: fontById("mono", "fira-code")!.stack },
        after: { body: '"Iosevka", sans-serif', mono: '"Iosevka Mono", monospace' },
      } satisfies EffectProof<{ body: string; mono: string }>,
    },
  },
} satisfies Record<string, ActionBinding>;
