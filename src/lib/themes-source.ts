/**
 * Settings → Themes' live state and actions, DOM-free and Solid-free of JSX: the theme list source (This host,
 * read-only), the screen's banner words, and its three buttons made the one way (createAction over the declarations).
 * The screen's JSX views and editors and its tests both use this module; the browser keys themselves are opened only
 * by src/lib/theme.ts.
 */
import { createSignal } from "solid-js";
import type { ThemeList } from "../../shared/protocol";
import type { Action } from "../../shared/settings/declare";
import { THEMES } from "../../shared/settings/themes";
import type { ActionBinding, FactBinding, FormBinding, SaveOutcome, Transport } from "../../shared/settings-kit";
import type { FormWords } from "../components/form/page";
import { createAction } from "./settings-kit/actions";
import type { Cells } from "./settings-kit/cells";
import { createFact } from "./settings-kit/facts";
import { pageTransport, solidCells } from "./settings-kit/solid";
import { clearTypography, refreshThemes } from "./theme";
import { announce } from "./ui-state";

/** The screen's banner words: the list-load failure is what "Couldn't load the theme list" names. */
export const THEMES_WORDS: FormWords = {
  readFailed: "Couldn't load the theme list",
  readUnchanged: "The theme you're wearing is unchanged.",
};

// ---- The theme list source (This host, read-only): one answer at a time, read by the cards, the count and the errors.

const [themeList, setThemeList] = createSignal<ThemeList | null>(null);
const [themeListError, setThemeListError] = createSignal<string | null>(null);
export { themeList, themeListError };

/** Listeners told when a list answer lands (the "Theme files" fact reads its count from the list). */
const listWatchers = new Set<() => void>();
export function followThemeList(f: () => void): () => void {
  listWatchers.add(f);
  return () => listWatchers.delete(f);
}

/** One list answer landed: the cards, count, folder and failed files follow it; its error clears. */
export function noteThemeList(list: ThemeList): void {
  setThemeList(list);
  setThemeListError(null);
  for (const f of listWatchers) f();
}

/** The list could not be fetched: the list-error banner says why (the worn theme is untouched). */
export function noteThemeListError(message: string | null): void {
  setThemeListError(message);
}

/** Back to no list yet (tests and named states start from here). */
export function resetThemeList(): void {
  setThemeList(null);
  setThemeListError(null);
}

/**
 * The "Theme files" fact: the count line ("N themes loaded") from the list answer, read-only on this host. It is the
 * one declared fact this screen places, so a find hit on "Theme files" lands in the Theme files section. Its one
 * failure sentence is the screen's own; the server's text is never drawn.
 */
export function themesFacts(t: Transport = pageTransport, cells: Cells = solidCells): Record<string, FactBinding> {
  const fact = createFact(
    THEMES["themes.files"] as never,
    async () => {
      const list = themeList();
      return list ? `${list.themes.length} themes loaded` : null;
    },
    t,
    cells,
    { failed: "Couldn't read the theme files." },
  );
  followThemeList(() => void fact.reload());
  return { "themes.files": fact };
}

/** Use Theme Fonts, as the screen's button presses it: both overrides off, back to the theme's own faces. */
export function useThemeFonts(): void {
  clearTypography();
  announce("Back to the theme's fonts.");
}

const messageOf = (err: unknown): string => (err instanceof Error ? err.message : String(err)).replace(/\.$/, "");
const done: SaveOutcome = { status: "saved", notes: [] };

export interface ScreenOverrides {
  actions?: Partial<Record<string, ActionBinding>>;
}

/**
 * The screen's declared buttons over one form: Refresh (the page's button row, after the Theme files view's count),
 * Try Again (the list-error banner) and Use Theme Fonts (off on Theme default). The one refresh run reads the list
 * again, reconciles the picks and brings the row values along.
 */
export function themesActions(forms: readonly FormBinding<any>[], t: Transport = pageTransport, o: ScreenOverrides = {}) {
  const form = (forms.find((f) => f.label === "Themes") ?? forms[0])!;
  const field = <T,>(id: string) => form.field(id as never) as unknown as { value(): T | undefined };
  const waits = (): string | null => (!form.loaded() ? (form.loadError() ?? "Not read yet.") : form.saving() ? "Saving…" : null);

  const refreshDecl = THEMES["themes.refresh"] as Action;
  const tryAgainDecl = { ...refreshDecl, id: "themes.refresh#try-again", label: "Try Again" } as unknown as Action;
  const fontsDecl = THEMES["themes.theme-fonts"] as Action;

  const runRefresh = async (tr: Transport): Promise<SaveOutcome> => {
    try {
      const list = await refreshThemes(tr);
      noteThemeList(list);
      if (!form.saving()) await form.load();
    } catch (err) {
      noteThemeListError(messageOf(err));
    }
    return done;
  };

  const refresh = o.actions?.["themes.refresh"] ?? createAction(refreshDecl, runRefresh, t, solidCells, { disabled: waits });
  const tryAgain = createAction(tryAgainDecl, runRefresh, t, solidCells, { disabled: waits });
  const fontsAtDefault = (): boolean => field<string | null>("themes.text-font").value() === null && field<string | null>("themes.code-font").value() === null;
  const themeFonts =
    o.actions?.["themes.theme-fonts"] ??
    createAction(
      fontsDecl,
      async (): Promise<SaveOutcome> => {
        useThemeFonts();
        if (!form.saving()) await form.load();
        return done;
      },
      t,
      solidCells,
      { disabled: () => waits() ?? (fontsAtDefault() ? "" : null) },
    );

  const actions: Record<string, ActionBinding> = {
    "themes.refresh": refresh,
    "themes.theme-fonts": themeFonts,
  };
  return { actions, refresh, tryAgain, themeFonts };
}
