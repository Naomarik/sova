/**
 * Settings → Themes' live state and actions, DOM-free and Solid-free of JSX: the theme list source (This host,
 * read-only), the screen's banner words, and its three buttons made the one way (createAction over the declarations).
 * The screen's JSX views and editors and its tests both use this module; the browser keys themselves are opened only
 * by src/lib/theme.ts.
 */
import { createSignal, untrack } from "solid-js";
import type { ThemeInfo, ThemeList } from "../../shared/protocol";
import { THEMES } from "../../shared/settings/themes";
import type { ActionBinding, FactBinding, FormBinding, SaveOutcome, SettingIdsOf, Transport } from "../../shared/settings-kit";
import type { FormWords } from "../components/form/page";
import { createAction } from "./settings-kit/actions";
import type { Cells } from "./settings-kit/cells";
import { createFact } from "./settings-kit/facts";
import { pageTransport, solidCells } from "./settings-kit/solid";
import { clearTypography, refreshThemes } from "./theme";
import { fontById } from "./typography";
import { announce } from "./ui-state";

/** The screen's banner words: the list-load failure is what "Couldn't load the theme list" names. */
export const THEMES_WORDS: FormWords = {
  readFailed: "Couldn't load the theme list",
  readUnchanged: "The theme you're wearing is unchanged.",
};

/** The screen's declared setting ids: every field access is typed by this union. */
export type ThemeSettingId = SettingIdsOf<"themes">;
/** The screen's declared action ids: every action key is typed by this union. */
export type ThemeActionId = "themes.refresh" | "themes.theme-fonts";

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

/** Two token maps hold the same colours. */
const sameTokens = (a: Readonly<Record<string, string>>, b: Readonly<Record<string, string>>): boolean => {
  const ak = Object.keys(a);
  const bk = Object.keys(b);
  return ak.length === bk.length && ak.every((k) => Object.hasOwn(b, k) && a[k] === b[k]);
};

/** Whether two list entries are the same theme in every field the cards, counts and errors read. */
const sameTheme = (a: ThemeInfo, b: ThemeInfo): boolean =>
  a.id === b.id &&
  a.name === b.name &&
  a.source === b.source &&
  a.path === b.path &&
  a.base === b.base &&
  a.replacesBuiltin === b.replacesBuiltin &&
  a.error === b.error &&
  sameTokens(a.tokens, b.tokens) &&
  a.warnings.length === b.warnings.length &&
  a.warnings.every((w, i) => w === b.warnings[i]);

/**
 * One list answer landed: the cards, count, folder and failed files follow it; its error clears. An answer that
 * changed nothing keeps the previous list object (no signal write, no card redraw), and an answer that adds or
 * removes a theme reuses the previous entry for every theme whose fields are unchanged — createPoll's reconcile-by-id
 * guarantee — so a 2-second poll leaves the surviving cards' elements and keyboard focus in place.
 */
export function noteThemeList(list: ThemeList): void {
  const prev = untrack(() => themeList());
  const hadError = untrack(() => themeListError()) !== null;
  let next = list;
  if (prev !== null) {
    const byId = new Map(prev.themes.map((t) => [t.id, t]));
    const themes = list.themes.map((t) => {
      const old = byId.get(t.id);
      return old !== undefined && sameTheme(old, t) ? old : t;
    });
    const sameThemes = themes.length === prev.themes.length && themes.every((t, i) => t === prev.themes[i]);
    next = list.dir === prev.dir && list.error === prev.error && sameThemes ? prev : { ...list, themes };
  }
  if (next !== prev) setThemeList(next);
  setThemeListError(null);
  // Followers (the Theme files fact) reload when the list changes OR when a failed read's error clears: a retry
  // that returns the same list still recovers a fact row left failed by the earlier failure.
  if (next !== prev || hadError) for (const f of listWatchers) f();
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
export function themesFacts(t: Transport = pageTransport, cells: Cells = solidCells): Record<"themes.files", FactBinding> {
  const fact = createFact(
    THEMES["themes.files"],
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

// ---- Today's announcements: each choice says what it became, once the form has read; Use Theme Fonts says its own.

/** True while a Use Theme Fonts press clears both faces: the screen's effect skips the generic font-default lines. */
let themeFontResetPending = false;
export const themeFontResetIsPending = (): boolean => themeFontResetPending;
/** The cleared faces have landed and the reset's own line is about to be said. */
export function endThemeFontReset(): void {
  themeFontResetPending = false;
}

const MODE_WORDS: Readonly<Record<string, string>> = { light: "Light", dark: "Dark", auto: "Auto" };
const SIZE_WORDS: Readonly<Record<string, string>> = { small: "Small", medium: "Medium", large: "Large" };

export interface AnnouncedThemeValues {
  mode?: string;
  size?: string;
  text?: string | null;
  code?: string | null;
}

/**
 * The live region's lines for a change between two reads of the form (origin/master's announcements: Appearance is now
 * …, Text size is now …, Text/Code is now …, or "the theme's font" for Theme default). A Use Theme Fonts reset clears
 * both faces at once: its action says "Back to the theme's fonts." once after the cleared values land, and the
 * screen's effect skips these generic lines while the reset is pending.
 */
export function announcementsFor(prev: AnnouncedThemeValues, next: AnnouncedThemeValues): string[] {
  const out: string[] = [];
  if (prev.mode !== next.mode && next.mode !== undefined) out.push(`Appearance is now ${MODE_WORDS[next.mode] ?? next.mode}.`);
  if (prev.size !== next.size && next.size !== undefined) out.push(`Text size is now ${SIZE_WORDS[next.size] ?? next.size}.`);
  if (prev.text !== next.text && next.text !== undefined) out.push(`Text is now ${fontById("text", next.text)?.label ?? "the theme's font"}.`);
  if (prev.code !== next.code && next.code !== undefined) out.push(`Code is now ${fontById("mono", next.code)?.label ?? "the theme's font"}.`);
  return out;
}

/** Use Theme Fonts, as the screen's button presses it: both overrides off, back to the theme's own faces. */
export function useThemeFonts(): void {
  themeFontResetPending = true;
  clearTypography();
}

const messageOf = (err: unknown): string => (err instanceof Error ? err.message : String(err)).replace(/\.$/, "");
const done: SaveOutcome = { status: "saved", notes: [] };

export interface ScreenOverrides {
  actions?: Partial<Record<ThemeActionId, ActionBinding>>;
}

/**
 * The screen's declared buttons over one form: Refresh (the page's button row, after the Theme files view's count),
 * and Use Theme Fonts (off on Theme default). The list-error banner's Try Again and the folder-error banner's Retry
 * are placements of the same declared themes.refresh (Kit 82), so no declaration is copied and nothing is cast. The
 * one refresh run reads the list again, reconciles the picks and brings the row values along.
 */
export function themesActions(forms: readonly FormBinding<ThemeSettingId>[], t: Transport = pageTransport, o: ScreenOverrides = {}) {
  const form = (forms.find((f) => f.label === "Themes") ?? forms[0])!;
  const waits = (): string | null => (!form.loaded() ? (form.loadError() ?? "Not read yet.") : form.saving() ? "Saving…" : null);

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

  const refresh = o.actions?.["themes.refresh"] ?? createAction(THEMES["themes.refresh"], runRefresh, t, solidCells, { disabled: waits });
  const fontsAtDefault = (): boolean => form.field("themes.text-font").value() === null && form.field("themes.code-font").value() === null;
  const themeFonts =
    o.actions?.["themes.theme-fonts"] ??
    createAction(
      THEMES["themes.theme-fonts"],
      async (): Promise<SaveOutcome> => {
        useThemeFonts();
        try {
          if (!form.saving()) await form.load();
          // Let the screen's effect settle the cleared faces (suppressed while the reset is pending), then say the
          // one line today's screen says, once, after the reset landed.
          await Promise.resolve();
          endThemeFontReset();
          announce("Back to the theme's fonts.");
        } catch (err) {
          endThemeFontReset();
          throw err;
        }
        return done;
      },
      t,
      solidCells,
      { disabled: () => waits() ?? (fontsAtDefault() ? "" : null) },
    );

  const actions: Record<ThemeActionId, ActionBinding> = {
    "themes.refresh": refresh,
    "themes.theme-fonts": themeFonts,
  };
  return { actions, refresh, themeFonts };
}
