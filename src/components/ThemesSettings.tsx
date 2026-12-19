import { createEffect, createMemo, createSignal, For, Show } from "solid-js";
import type { ThemeInfo } from "../../shared/protocol";
import type { ThemeBase } from "../../shared/theme";
import { getThemes } from "../lib/api";
import { tildePath } from "../lib/format";
import { createPoll } from "../lib/poll";
import { Choice } from "./form";
import {
  checkedThemeId,
  droppedNotice,
  droppedTheme,
  pickTheme,
  reconcileTheme,
  setThemeMode,
  shownBase,
  themeMode,
  type ThemeMode,
  typography,
} from "../lib/theme";
import { effectiveStack } from "../lib/typography";
import { announce, home } from "../lib/ui-state";
import { TypographySection } from "./TypographySection";
import { Banner, Icon } from "./ui";

/** The settings dialog spec: re-fetched every 2s while this tab is visible, so a file saved in another window shows
    up without a click. The panel unmounts with the tab, and the poll stops with it. */
const THEMES_POLL_MS = 2000;

/** The 5 swatches, in order: the theme's page, surface, accent, error, and text colors. */
const SWATCH_KEYS = ["bg", "surface", "accent", "status-error", "ink"] as const;

const fileName = (path: string) => path.slice(path.lastIndexOf("/") + 1);

/** How many cards share the first card's row — the grid's column count as rendered. 1 when
    nothing is rendered yet, so Up/Down still mean something. */
const columnsOf = (cards: (HTMLElement | null)[]): number => {
  const first = cards[0];
  if (!first) return 1;
  let n = 0;
  for (const c of cards) {
    if (c && c.offsetTop === first.offsetTop) n++;
    else break;
  }
  return Math.max(1, n);
};

/** `Dark base · Built-in`, plus the third clause a user file that took a built-in's id earns —
    a Dracula that isn't ours is the one surprise this folder can spring. */
const metaLine = (t: ThemeInfo) => {
  const base = t.base === "light" ? "Light base" : "Dark base";
  const source = t.source === "user" ? "User" : "Built-in";
  return t.replacesBuiltin ? `${base} · ${source} · replaces the built-in` : `${base} · ${source}`;
};

const MODES: { id: ThemeMode; label: string }[] = [
  { id: "light", label: "Light" },
  { id: "dark", label: "Dark" },
  { id: "auto", label: "Auto" },
];

/** Appearance: the form kit's radios in one fieldset, built like Text size, so the legend names the
    group and arrow keys move the choice with no ARIA of our own. */
function AppearanceField() {
  return (
    <fieldset class="field settings-type-size" aria-describedby="theme-mode-hint">
      <legend class="field-label">Appearance</legend>
      <Choice
        label="Appearance"
        class="settings-type-size-options"
        value={themeMode()}
        options={MODES.map((m) => ({ value: m.id, label: m.label }))}
        onChange={(id) => {
          const opt = MODES.find((m) => m.id === id)!;
          setThemeMode(opt.id);
          announce(`Appearance is now ${opt.label}.`);
        }}
      />
      <span class="field-hint" id="theme-mode-hint">
        Auto follows your system's light or dark setting.
      </span>
    </fieldset>
  );
}

const baseWord = (base: ThemeBase) => (base === "light" ? "Light" : "Dark");

/**
 * Settings → Themes. Appearance on top, then every theme the app can find, split by base into
 * a Dark theme section and then a Light theme section (Dark first, at every width), each a
 * radiogroup where the row IS the preview:
 * swatches and a font sample painted out of the theme's own values. Those values came off disk,
 * which is why the server checks them at read time rather than at apply time — by the time a row
 * draws there is nothing left to sanitize.
 *
 * Choosing writes localStorage, and in the section that's showing applies immediately; in the
 * other it waits there until that base shows. There is no Save, no preview mode, and no server
 * round-trip: the theme is this browser's.
 */
export function ThemesPanel() {
  const themes = createPoll(getThemes, THEMES_POLL_MS);
  const [refreshing, setRefreshing] = createSignal(false);
  const rows = () => themes.data()?.themes ?? [];
  /** Where a dropped-in theme goes, straight out of the payload with $HOME as `~`. Never a
      literal: the folder sits under PI_CODING_AGENT_DIR, which is a documented override, so the
      path in the copy deck is an example and `dir` is the only thing that knows the real one.
      Null until the first list lands — naming the wrong folder is worse than naming none. */
  const dir = () => {
    const d = themes.data()?.dir;
    return d ? tildePath(d, home()) : null;
  };

  /** One section's usable cards: its own base only (a broken file sits in the base it names,
      dark when it doesn't parse), never the broken ones, which can't be checked. */
  const usableOf = (slot: ThemeBase) => rows().filter((t) => t.base === slot && !t.error);
  const usable = { light: createMemo(() => usableOf("light")), dark: createMemo(() => usableOf("dark")) };
  const checkedId = (slot: ThemeBase) => checkedThemeId(slot, rows());
  /** Roving tabindex, one per section: the checked row is its group's one tab stop, or the first
      usable row when no card is checked (the pick was just deleted, and the next poll will say so;
      or the built-in is worn while a user file holds its id). */
  const tabStopId = (slot: ThemeBase) => {
    const list = usable[slot]();
    return list.find((t) => t.id === checkedId(slot))?.id ?? list[0]?.id;
  };
  const rowId = (t: ThemeInfo) => `theme-row-${t.base}-${t.id}`;
  /** When a section shows: now, in its mode, or under Auto while the system is its base. */
  const sectionNote = (slot: ThemeBase) =>
    slot === shownBase() ? "Showing now" : themeMode() === "auto" ? `Shows while your system is ${slot}` : `Shows in ${baseWord(slot)} mode`;

  // Every list the poll brings is also an answer about the picks: a file deleted or broken takes
  // its section back to its built-in, and one edited in another window re-applies. The check is
  // the boot one, so both paths agree on what "gone" means.
  createEffect(() => {
    const list = themes.data();
    if (list && list.themes.length > 0) reconcileTheme(list);
  });

  const choose = (t: ThemeInfo) => {
    if (t.error) return; // a broken theme is listed, never worn
    pickTheme({ id: t.id, base: t.base, tokens: t.tokens }); // the store clears that section's fallback notice
  };

  /**
   * Arrows move the choice, the way they do in the rail — across the grid, not down a list:
   * Left/Right step one card and wrap, Up/Down step one ROW and stop at the edges, Home/End go
   * to the first and last. The column count is read off the rendered cards (how many share the
   * first card's top edge) rather than restated from the CSS, so a panel of any width agrees
   * with itself. Broken cards are skipped: they can't be checked, so landing on one would be a
   * dead stop. Each section is a grid of its own: an arrow never leaves the section it is in.
   */
  const onRowKeyDown = (e: KeyboardEvent, t: ThemeInfo) => {
    const list = usable[t.base]();
    if (list.length === 0) return;
    const here = Math.max(0, list.findIndex((x) => x.id === t.id));
    let to: number;
    switch (e.key) {
      case "ArrowRight":
        to = (here + 1) % list.length;
        break;
      case "ArrowLeft":
        to = (here - 1 + list.length) % list.length;
        break;
      case "ArrowDown":
      case "ArrowUp": {
        const cols = columnsOf(list.map((x) => document.getElementById(rowId(x))));
        to = here + (e.key === "ArrowDown" ? cols : -cols);
        if (to < 0 || to >= list.length) to = here; // the edge: stay, don't wrap to another column
        break;
      }
      case "Home":
        to = 0;
        break;
      case "End":
        to = list.length - 1;
        break;
      default:
        return;
    }
    e.preventDefault();
    const next = list[to];
    if (!next) return;
    if (next.id !== t.id) choose(next);
    (document.getElementById(rowId(next)) as HTMLButtonElement | null)?.focus();
  };

  /** Refresh, for the moment you don't want to wait 2 seconds — and for the case where the poll
      is the thing that's broken. A failure hands back to the poll, which owns the error. */
  const refresh = async () => {
    setRefreshing(true);
    try {
      themes.set(await getThemes());
    } catch {
      themes.refetch();
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <>
      <p class="settings-intro">
        A pick in the list that's showing applies at once; the other list's pick shows when its mode does. The choice is remembered in this browser.
      </p>
      <AppearanceField />
      <Show when={droppedTheme()}>
        {(d) => {
          const notice = () => droppedNotice(d());
          return <Banner tone="info" title={<>{notice().lead}<code>{d().id}</code>{notice().tail}</>} />;
        }}
      </Show>
      <Show when={themes.data()?.error && dir()}>
        {(folder) => (
          <Banner
            tone="error"
            title={<>We couldn't read <code>{folder()}/</code>.</>}
            body="Your own themes aren't listed; the built-in ones still work. Retry or check the folder's permissions."
            action={
              <button type="button" class="button button-sm" onClick={() => void refresh()}>
                Retry
              </button>
            }
          />
        )}
      </Show>
      <Show when={themes.error() && !themes.data()}>
        {(message) => (
          <Banner
            tone="error"
            title="Couldn't load the theme list"
            body={`The theme you're wearing is unchanged. ${message()}`}
            action={
              <button type="button" class="button button-sm" onClick={() => void refresh()}>
                Retry
              </button>
            }
          />
        )}
      </Show>
      <Show
        when={!themes.pending()}
        fallback={
          <div class="settings-theme-list" aria-hidden="true">
            <For each={[0, 1, 2, 3, 4, 5]}>{() => <div class="skeleton settings-theme-skeleton" />}</For>
          </div>
        }
      >
        <For each={["dark", "light"] as const}>
          {(slot) => (
            <>
              <div class="settings-type-head">
                <h3 class="settings-type-title">{baseWord(slot)} theme</h3>
                <span class="settings-intro">{sectionNote(slot)}</span>
              </div>
              <div class="settings-theme-list" role="radiogroup" aria-label={`${baseWord(slot)} theme`}>
                <For each={rows().filter((t) => t.base === slot)}>
                  {(t) => (
                    <button
                      type="button"
                      role="radio"
                      id={rowId(t)}
                      class={`settings-theme-row${t.error ? " settings-theme-broken" : ""}`}
                      aria-checked={!t.error && checkedId(slot) === t.id}
                      disabled={!!t.error}
                      tabindex={t.error ? -1 : tabStopId(slot) === t.id ? 0 : -1}
                      title={t.source === "user" ? t.path : undefined}
                      aria-label={t.error ? undefined : `${t.name}, ${t.base} base, ${t.source === "user" ? "user" : "built-in"}`}
                      onClick={() => choose(t)}
                      onKeyDown={(e) => onRowKeyDown(e, t)}
                      style={
                        t.error
                          ? undefined
                          : {
                              // The faces this theme would actually render in: the font pick on top of
                              // the theme's own tokens. An undefined value leaves the
                              // property unset, and the sample falls through to the root's face.
                              "--theme-font-body": effectiveStack("text", t.tokens, typography()),
                              "--theme-font-mono": effectiveStack("mono", t.tokens, typography()),
                            }
                      }
                    >
                      <span class="settings-theme-name">{t.error ? fileName(t.path) : t.name}</span>
                      <Show when={!t.error}>
                        <span class="settings-theme-check" aria-hidden="true">
                          <Icon name="check" small />
                        </span>
                      </Show>
                      <span class="settings-theme-meta">
                        {t.error ? `We couldn't read this theme. ${t.error}` : metaLine(t)}
                      </span>
                      <Show when={!t.error}>
                        {/* The one place in the product that paints a color the current theme doesn't
                            own. The values are the file's own, verbatim — checked when it was read. */}
                        <span class="settings-theme-swatches" role="img" aria-label="Page, surface, accent, error, and text colors">
                          <For each={SWATCH_KEYS}>
                            {(key) => <span class="settings-theme-swatch" style={{ background: t.tokens[key] }} />}
                          </For>
                        </span>
                        <span class="settings-theme-font-sample">
                          Aa <span class="mono">0x1F</span>
                        </span>
                      </Show>
                      <Show when={t.error}>
                        <span class="visually-hidden">, can't be used</span>
                      </Show>
                    </button>
                  )}
                </For>
              </div>
            </>
          )}
        </For>
      </Show>
      <TypographySection />
      <div class="settings-theme-footer">
        <Show when={dir()} fallback={<span />}>
          {(folder) => (
            <span>
              Drop a <code>.json</code> file in <code>{folder()}/</code> and it shows up here.
            </span>
          )}
        </Show>
        <button type="button" class="button button-sm" onClick={() => void refresh()} aria-busy={refreshing()}>
          <Icon name="refresh" small />
          Refresh
        </button>
      </div>
    </>
  );
}
