import type { FormRead, FormSpec, ScreenForm, SettingIdsOf, Transport, Values, WriteAnswer } from "../../../shared/settings-kit";
import { THEMES } from "../../../shared/settings/themes";
import { MONO_FONT_IDS, TEXT_FONT_IDS } from "../../../shared/settings/themes";
import { same } from "../settings-kit/form";
import { knowDeclarations } from "../settings-kit/declarations";
import { setTextSize, setThemeMode, setThemePick, setTypography, textSizeInForce, themeInForce, typographyInForce } from "../theme";
import type { ThemeBase } from "../../../shared/theme";

// This screen's declarations, from its own file (never shared/settings/index: a screen's chunk carries only its own).
knowDeclarations(THEMES);

type Ids = SettingIdsOf<"themes">;
type Mode = Values<Ids>["themes.mode"];
const MODES: readonly Mode[] = ["light", "dark", "auto"];
const SIZES: readonly Values<Ids>["themes.text-size"][] = ["small", "medium", "large"];

/** The six stored values of this browser, read fresh from storage through each browser store's one read point
 * (never the signals, so a proof and the page agree). */
function valuesNow(): Values<Ids> {
  const theme = themeInForce();
  const fonts = typographyInForce();
  const size = textSizeInForce();
  return {
    "themes.mode": theme["themes.mode"].value,
    "themes.light": theme["themes.light"].value,
    "themes.dark": theme["themes.dark"].value,
    "themes.text-font": fonts["themes.text-font"].value,
    "themes.code-font": fonts["themes.code-font"].value,
    "themes.text-size": size["themes.text-size"].value,
  };
}

/** A plain JSON object (not null, not an array): the guard every stored shape is read through. */
const isRecord = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);

/** A pick as a stored theme, or why it isn't one. Null is that base's built-in. */
function pickProblem(id: "themes.light" | "themes.dark", slot: ThemeBase, value: unknown): string | null {
  if (value === null) return null;
  const label = slot === "light" ? "Light theme" : "Dark theme";
  if (!isRecord(value)) return `${label} must be a theme pick or the built-in.`;
  if (typeof value.id !== "string" || !value.id) return `${label} must name a theme.`;
  if (value.base !== slot) return `${label} must be a ${slot} theme.`;
  const tokens = value.tokens;
  if (!isRecord(tokens) || Object.values(tokens).some((v) => typeof v !== "string")) {
    return `${label}'s colours must be a map of colour values.`;
  }
  return null;
}

/** Why `next` can't be saved, in the screen's words, or null: every value is one the declaration can hold. */
function refused(next: Values<Ids>): { message: string; setting: Ids } | null {
  if (!MODES.includes(next["themes.mode"])) return { message: "Appearance must be Light, Dark, or Auto.", setting: "themes.mode" };
  const light = pickProblem("themes.light", "light", next["themes.light"]);
  if (light) return { message: light, setting: "themes.light" };
  const dark = pickProblem("themes.dark", "dark", next["themes.dark"]);
  if (dark) return { message: dark, setting: "themes.dark" };
  if (!TEXT_FONT_IDS.includes(next["themes.text-font"])) return { message: "Text must be one of the listed fonts.", setting: "themes.text-font" };
  if (!MONO_FONT_IDS.includes(next["themes.code-font"])) return { message: "Code must be one of the listed fonts.", setting: "themes.code-font" };
  if (!SIZES.includes(next["themes.text-size"])) return { message: "Text size must be Small, Medium, or Large.", setting: "themes.text-size" };
  return null;
}

/**
 * Settings → Themes' one immediate form over the three browser stores (browser-theme, browser-typography,
 * browser-text-size): each change saves at once through src/lib/theme.ts, the one module that opens those keys, and
 * paints the window (and this browser's other tabs). Only the values that changed are written, each through its own
 * setter, so another tab's pick is never overwritten. The read is storage alone, never the network: a pick works with
 * the theme list unreachable, and a failed theme-list fetch is the list's own banner, not the form's.
 */
export const THEMES_FORM: FormSpec<Ids> & { readonly screen: "themes" } = {
  screen: "themes",
  label: "Themes",
  save: "immediate",
  settings: ["themes.mode", "themes.light", "themes.dark", "themes.text-font", "themes.code-font", "themes.text-size"],
  async read(_t: Transport) {
    return { values: valuesNow() };
  },
  async write(_t: Transport, next: Values<Ids>, fresh: FormRead<Ids>): Promise<WriteAnswer<Ids>> {
    const bad = refused(next);
    if (bad) return { ok: false, outcome: "refused", message: bad.message, setting: bad.setting, partial: false };
    const was = fresh.values;
    if (next["themes.mode"] !== was["themes.mode"]) setThemeMode(next["themes.mode"]);
    if (!same(next["themes.light"], was["themes.light"])) setThemePick("light", next["themes.light"]);
    if (!same(next["themes.dark"], was["themes.dark"])) setThemePick("dark", next["themes.dark"]);
    const patch: { text?: string | null; mono?: string | null } = {};
    if (next["themes.text-font"] !== was["themes.text-font"]) patch.text = next["themes.text-font"];
    if (next["themes.code-font"] !== was["themes.code-font"]) patch.mono = next["themes.code-font"];
    if (patch.text !== undefined || patch.mono !== undefined) setTypography(patch);
    if (next["themes.text-size"] !== was["themes.text-size"]) setTextSize(next["themes.text-size"]);
    return { ok: true, read: { values: valuesNow() } };
  },
};

/** Settings → Themes' forms (shared/settings-kit/field.ts `ScreenForm`). */
export const FORMS: readonly ScreenForm<"themes">[] = [THEMES_FORM];
