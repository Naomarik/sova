/**
 * Settings → Themes' named states for rule R1's render check (src/lib/settings-kit-r1-themes.test.ts). Test-only: the
 * app imports nothing from here. It re-exports the screen's live words, views, editors and actions
 * (src/lib/themes-screen.tsx) and adds the states that draw what the kit's own states do not: the theme cards
 * (built-in, user, broken), the dropped-pick notice, the folder error and failed files, the list-load error, Auto's
 * showing note, and each read-only font choice.
 */
import type { FormBinding } from "../../shared/settings-kit";
import type { R1State } from "./settings-kit/r1.test.helper";
import { clearTheme, clearTypography, pickTheme, reconcileTheme, setTextSize } from "./theme";
import { noteThemeList, noteThemeListError, resetThemeList } from "./themes-source";
import { THEMES_ACTIONS, THEMES_EDITORS, THEMES_FACTS, THEMES_ROW_DRAWERS, THEMES_VIEWS, THEMES_WORDS, themesScreen } from "./themes-screen";
import { DARK_BUILTIN, DRACULA, LIGHT_BUILTIN, listOf, NEON_BROKEN, installThemesTestDom, SOLAR, store, THEMES_DIR } from "./themes-fixtures.test.helper";
import { pageTransport } from "./settings-kit/solid";

export { THEMES_ACTIONS, THEMES_EDITORS, THEMES_FACTS, THEMES_ROW_DRAWERS, THEMES_VIEWS, THEMES_WORDS };

installThemesTestDom();

/** Back to a fresh screen: no list, no list error, both lists on their built-ins, the theme's fonts, Medium. */
function fresh(): void {
  resetThemeList();
  clearTheme();
  clearTypography();
  setTextSize("medium");
  store.clear();
}

/** Pick one form value and let its immediate fake save settle with it (the fake write echoes the picked values). */
async function pickValue(forms: readonly FormBinding<any>[], id: string, value: unknown): Promise<void> {
  const form = forms[0]!;
  (form.spec as unknown as { write: unknown }).write = async (_t: unknown, next: unknown) => ({ ok: true, read: { values: next } });
  const field = form.field(id as never) as unknown as { pick(v: unknown): void };
  field.pick(value);
  await form.save();
}

function state(shows: readonly string[], enter: (ctx: { forms: readonly FormBinding<any>[] }) => void | Promise<void> = () => {}) {
  return {
    shows,
    async enter({ forms }: { forms: readonly FormBinding<any>[] }) {
      fresh();
      await enter({ forms });
      const sc = themesScreen(forms, pageTransport);
      return { views: sc.views, facts: sc.facts, actions: sc.actions };
    },
  } satisfies R1State;
}

const BOTH_LISTS = listOf([DARK_BUILTIN, LIGHT_BUILTIN, DRACULA, { ...DRACULA, id: "nord", name: "Nord", source: "user" as const, path: `${THEMES_DIR}/nord.json` }, SOLAR]);

export const THEMES_STATES: Readonly<Record<string, R1State>> = {
  "dark and light lists": state(["themes.files#built-in", "themes.files#user-file", "themes.files#swatches", "themes.files#keys"], () => {
    noteThemeList(BOTH_LISTS);
  }),

  "broken card": state(["themes.files#broken"], () => {
    noteThemeList(listOf([DARK_BUILTIN, LIGHT_BUILTIN, NEON_BROKEN]));
  }),

  "dropped light pick": state(["themes.light#dropped"], () => {
    noteThemeList(BOTH_LISTS);
    pickTheme({ id: "solar", base: "light", tokens: SOLAR.tokens });
    // The next list answer no longer has the pick: it falls back to the built-in Light and says why.
    reconcileTheme(listOf([DARK_BUILTIN, LIGHT_BUILTIN]));
    noteThemeList(listOf([DARK_BUILTIN, LIGHT_BUILTIN]));
  }),

  "folder error": state(["themes.files#folder-error"], () => {
    noteThemeList(listOf([DARK_BUILTIN, LIGHT_BUILTIN, NEON_BROKEN], "EACCES: permission denied, scandir '/home/u/.pi/agent/sova/themes'"));
  }),

  "theme files": state(["themes.files#folder"], () => {
    noteThemeList(BOTH_LISTS);
  }),

  "list load error": state(["frame:themes#load-error"], () => {
    noteThemeListError("The Sova server isn't reachable");
  }),

  "auto mode": state(["themes.mode#showing"], async ({ forms }) => {
    noteThemeList(BOTH_LISTS);
    await pickValue(forms, "themes.mode", "auto");
  }),

  "font text inter": state(["themes.text-font#inter"], ({ forms }) => pickValue(forms, "themes.text-font", "inter")),
  "font text source sans 3": state(["themes.text-font#source-sans-3"], ({ forms }) => pickValue(forms, "themes.text-font", "source-sans-3")),
  "font text atkinson": state(["themes.text-font#atkinson-hyperlegible-next"], ({ forms }) => pickValue(forms, "themes.text-font", "atkinson-hyperlegible-next")),
  "font text plex sans": state(["themes.text-font#ibm-plex-sans"], ({ forms }) => pickValue(forms, "themes.text-font", "ibm-plex-sans")),
  "font text noto sans": state(["themes.text-font#noto-sans"], ({ forms }) => pickValue(forms, "themes.text-font", "noto-sans")),
  "font code jetbrains": state(["themes.code-font#jetbrains-mono"], ({ forms }) => pickValue(forms, "themes.code-font", "jetbrains-mono")),
  "font code fira": state(["themes.code-font#fira-code"], ({ forms }) => pickValue(forms, "themes.code-font", "fira-code")),
  "font code plex mono": state(["themes.code-font#ibm-plex-mono"], ({ forms }) => pickValue(forms, "themes.code-font", "ibm-plex-mono")),
  "font code source code pro": state(["themes.code-font#source-code-pro"], ({ forms }) => pickValue(forms, "themes.code-font", "source-code-pro")),

  // Last, so the state left behind for R1's later renders is the plain read one.
  reset: state([], () => {}),
};
