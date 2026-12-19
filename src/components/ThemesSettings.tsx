import { createEffect, on, onMount } from "solid-js";
import { PAGE } from "../lib/settings-pages/themes";
import { createPoll } from "../lib/poll";
import { pageTransport } from "../lib/settings-kit/solid";
import { announcementsFor, noteThemeList, noteThemeListError, THEMES_WORDS, themeFontResetIsPending, type AnnouncedThemeValues } from "../lib/themes-source";
import { THEMES_ACTIONS, THEMES_EDITORS, THEMES_FACTS, THEMES_ROW_DRAWERS, THEMES_VIEWS, themesForm } from "../lib/themes-screen";
import { refreshThemes } from "../lib/theme";
import { announce } from "../lib/ui-state";
import { PageView } from "./form/page";
import "./ThemesSettings.css";

/** The dialog spec: re-fetched every 2s while this tab is open and visible, so a file saved in another window shows
    up without a click. The panel unmounts with the tab, and the poll stops with it. */
const THEMES_POLL_MS = 2000;

/**
 * Settings → Themes (tab id `themes`, §app.settings-dialog/themes): this browser's look — the mode, the two lists of
 * theme cards, the theme files on this host, and the typography — drawn by the Settings kit from its page
 * (src/lib/settings-pages/themes.ts) over its one immediate form (src/lib/settings-forms/themes.ts), through the live
 * wiring in src/lib/themes-screen.tsx. Every setting is this browser's and saves at once; the list is read on mount
 * and polled while this tab is open and visible, and stops when it closes.
 */
export function ThemesPanel() {
  const poll = createPoll(async () => {
    try {
      const list = await refreshThemes(pageTransport);
      noteThemeList(list);
      return list;
    } catch (err) {
      noteThemeListError((err instanceof Error ? err.message : String(err)).replace(/\.$/, ""));
      throw err;
    }
  }, THEMES_POLL_MS);
  onMount(() => void themesForm.load());
  // The list answer may have reconciled a pick (a file edited or gone): the row values follow the store.
  createEffect(
    on(
      () => poll.data(),
      () => {
        if (!themesForm.saving()) void themesForm.load();
      },
      { defer: true },
    ),
  );
  // Today's announcements for every choice the screen changes (Appearance, the two font faces, Text size), once the
  // form has read. While a Use Theme Fonts reset is in flight the generic font-default lines are skipped; the action
  // itself says "Back to the theme's fonts." once the cleared values have landed.
  let last: AnnouncedThemeValues | null = null;
  createEffect(() => {
    const mode = themesForm.field("themes.mode").value() as string | undefined;
    const size = themesForm.field("themes.text-size").value() as string | undefined;
    const text = themesForm.field("themes.text-font").value() as string | null | undefined;
    const code = themesForm.field("themes.code-font").value() as string | null | undefined;
    if (!themesForm.loaded() || mode === undefined || size === undefined || text === undefined || code === undefined) {
      last = null;
      return;
    }
    const next: AnnouncedThemeValues = { mode, size, text, code };
    if (last && !themeFontResetIsPending()) for (const words of announcementsFor(last, next)) announce(words);
    last = next;
  });
  return <PageView page={PAGE} forms={[themesForm]} words={THEMES_WORDS} views={THEMES_VIEWS} editors={THEMES_EDITORS} rowDrawers={THEMES_ROW_DRAWERS} facts={THEMES_FACTS} actions={THEMES_ACTIONS} />;
}
