/**
 * Test-only fixtures for Settings → Themes: a stand-in document and browser storage for the client source's paint and
 * persistence (Node tests drive src/lib/theme.ts against them), and sample theme lists and cards. No product module
 * imports this file.
 */
import type { ThemeInfo, ThemeList } from "../../shared/protocol";

/** The folder this host reads themes from (the answer's `dir`, written as the page shows it). */
export const THEMES_DIR = "/home/u/.pi/agent/sova/themes";

/** This browser's storage, as the tests' stand-in localStorage holds it. */
export const store = new Map<string, string>();
/** The stand-in root's inline properties and attributes (the client source's paint writes them). */
export const styles = new Map<string, string>();
export const attrs = new Map<string, string>();

/** A stand-in document, storage and system preference, installed once if the process has none. */
export function installThemesTestDom(): void {
  const g = globalThis as Record<string, unknown>;
  if (typeof g.document === "undefined")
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
  if (typeof g.localStorage === "undefined")
    g.localStorage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    };
  if (typeof g.matchMedia !== "function") g.matchMedia = () => ({ matches: false, media: "(prefers-color-scheme: light)", addEventListener: () => {}, removeEventListener: () => {} });
  if (typeof g.addEventListener !== "function") g.addEventListener = () => {};
}

const tokens = (bg: string, surface: string, accent: string) => ({ bg, surface, accent, "status-error": "#B8302B", ink: "#17171C" });

export const DARK_BUILTIN: ThemeInfo = {
  id: "dark",
  name: "Dark",
  source: "builtin",
  path: "/app/themes/dark.json",
  base: "dark",
  tokens: tokens("#17171C", "#2C2C38", "#8E88FF"),
  warnings: [],
};
export const LIGHT_BUILTIN: ThemeInfo = {
  id: "light",
  name: "Light",
  source: "builtin",
  path: "/app/themes/light.json",
  base: "light",
  tokens: tokens("#F2F2F7", "#FFFFFF", "#4A43D8"),
  warnings: [],
};
export const DRACULA: ThemeInfo = {
  id: "dracula",
  name: "Dracula",
  source: "builtin",
  path: "/app/themes/dracula.json",
  base: "dark",
  tokens: tokens("#282a36", "#44475a", "#bd93f9"),
  warnings: [],
};
export const SOLAR: ThemeInfo = {
  id: "solar",
  name: "Solar",
  source: "user",
  path: `${THEMES_DIR}/solar.json`,
  base: "light",
  tokens: tokens("#fdf6e3", "#eee8d5", "#268bd2"),
  warnings: [],
};
export const NEON_BROKEN: ThemeInfo = {
  id: "neon",
  name: "",
  source: "user",
  path: `${THEMES_DIR}/neon.json`,
  base: "dark",
  tokens: {},
  warnings: [],
  error: "Expected double-quoted property name in JSON at position 15 (line 3 column 1).",
};

export const listOf = (themes: readonly ThemeInfo[], error?: string): ThemeList => ({
  dir: THEMES_DIR,
  themes: [...themes],
  ...(error ? { error } : {}),
});
