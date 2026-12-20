/**
 * Settings → Themes: this browser's look, all of it kept in this browser alone (localStorage; no server write, by the
 * ground rules): the mode (Light, Dark or Auto), the pick of each base's list, the two font overrides and the text size,
 * each applied the moment it changes, followed by this browser's other open tabs and worn again before the next page's
 * first paint. The theme files themselves are this computer's (the themes folder), listed by the server.
 */
import { action, fact, screen, setting } from "./decl-runtime";
import type { Followers } from "./declare";

/** A theme pick as it is kept: the theme's id, its base, and its resolved tokens (a cache, so the pre-paint script can wear it). */
export interface ThemePick {
  id: string;
  base: "light" | "dark";
  tokens: Record<string, string>;
}

/** The window's colours: painted at once, in this browser's other tabs too, and again before the next page's first paint. */
const worn = (what: string): Followers => [
  { context: "page", when: "at-once", note: `${what}: this window and this browser's other tabs repaint`, by: ["src/lib/theme.ts"] },
  { context: "page", when: "next-reload", note: `${what}: worn before the next page's first paint`, by: ["src/lib/theme-prepaint.ts"] },
];
/** Faces and sizes: written over the theme's at once, in this browser's other tabs too, and at the next page's start. */
const typed = (what: string): Followers => [{ context: "page", when: "at-once", note: `${what}: every page text, over whichever theme is on, in this browser's other tabs too`, by: ["src/lib/theme.ts"] }];

/** The text faces and code faces a font may be set to (src/lib/typography.ts TEXT_FONTS, MONO_FONTS); null: the theme's own. */
export const TEXT_FONT_IDS = [null, "inter", "source-sans-3", "atkinson-hyperlegible-next", "ibm-plex-sans", "noto-sans"] as const;
export const MONO_FONT_IDS = [null, "jetbrains-mono", "fira-code", "ibm-plex-mono", "source-code-pro"] as const;

export const THEMES = screen("themes", {
  "themes.mode": setting<"light" | "dark" | "auto">({
    id: "themes.mode",
    kind: "choice",
    label: "Appearance",
    words: ["light", "dark", "auto", "system", "mode"],
    choices: ["light", "dark", "auto"],
    default: "dark",
    // The record is read whole by its owner (src/lib/theme.ts parseStoredThemes): an older single theme's base is its mode.
    ownerParse: true,
    store: "browser-theme",
    key: "mode",
    oldKeys: [{ key: "base" }],
    save: "immediate",
    followers: worn("which list's pick the window wears (under Auto, the system's light or dark setting)"),
  }),
  "themes.light": setting<ThemePick | null>({
    id: "themes.light",
    kind: "composite",
    label: "Light theme",
    words: ["themes", "light list", "colours", "colors"],
    // The built-in Light.
    default: null,
    ownerParse: true,
    store: "browser-theme",
    key: "light",
    // The single theme stored before there were two picks is the record itself.
    oldKeys: [{ key: "id" }],
    save: "immediate",
    followers: worn("the light list's pick, worn while the window shows light"),
  }),
  "themes.dark": setting<ThemePick | null>({
    id: "themes.dark",
    kind: "composite",
    label: "Dark theme",
    words: ["themes", "dark list", "colours", "colors"],
    // The built-in Dark.
    default: null,
    ownerParse: true,
    store: "browser-theme",
    key: "dark",
    oldKeys: [{ key: "id" }],
    save: "immediate",
    followers: worn("the dark list's pick, worn while the window shows dark"),
  }),
  "themes.text-font": setting<(typeof TEXT_FONT_IDS)[number]>({
    id: "themes.text-font",
    kind: "choice",
    label: "Text",
    words: ["typography", "font", "face", "theme default"],
    choices: TEXT_FONT_IDS,
    default: null,
    store: "browser-typography",
    key: "text",
    save: "immediate",
    followers: typed("the text face: the sidebar, messages and headings"),
  }),
  "themes.code-font": setting<(typeof MONO_FONT_IDS)[number]>({
    id: "themes.code-font",
    kind: "choice",
    label: "Code",
    words: ["typography", "font", "monospace", "mono", "theme default"],
    choices: MONO_FONT_IDS,
    default: null,
    store: "browser-typography",
    key: "mono",
    save: "immediate",
    followers: typed("the code face: paths, ids, diffs and code blocks"),
  }),
  "themes.text-size": setting<"small" | "medium" | "large">({
    id: "themes.text-size",
    kind: "choice",
    label: "Text size",
    words: ["typography", "small", "medium", "large", "zoom"],
    choices: ["small", "medium", "large"],
    default: "medium",
    store: "browser-text-size",
    key: "",
    save: "immediate",
    followers: typed("the size of every text step"),
  }),
  "themes.theme-fonts": action({
    id: "themes.theme-fonts",
    label: "Use Theme Fonts",
    words: ["typography", "reset fonts"],
    store: "browser-typography",
    effects: [{ context: "page", when: "at-once", note: "both faces back to the theme's own, here and in this browser's other tabs", by: ["src/components/TypographySection.tsx", "src/lib/theme.ts"] }],
  }),
  "themes.refresh": action({
    id: "themes.refresh",
    label: "Refresh",
    words: ["themes folder", "reload themes"],
    effects: [{ context: "page", when: "at-once", note: "the theme list read again; a pick whose file is gone, broken or on the other base goes back to its built-in", by: ["src/components/SettingsDialog.tsx", "src/lib/theme.ts"] }],
  }),
  "themes.files": fact({ id: "themes.files", label: "Theme files", words: ["themes folder", ".json", "swatches", "built-in"], source: "probe" }),
});
