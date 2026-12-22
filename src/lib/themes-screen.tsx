/**
 * Settings → Themes' live wiring: the one factory the screen and its tests both use, over the list source and the
 * declared action bindings of src/lib/themes-source.ts and the DOM-free form of src/lib/settings-forms/themes.ts.
 * No document or localStorage here: the browser keys are read and written only by src/lib/theme.ts.
 *
 * The theme cards are Kit 146's card grid (CompositeGrid, CompositeChoice's grid mode): one radio card per usable
 * theme with today's swatches and Aa 0x1F sample in the theme's own faces through its body slot, broken files listed
 * disabled with their reason, and today's grid keyboard. The buttons are createAction + ButtonRow over the declared
 * actions, and the font rows are Kit 24 native selects drawn by the page.
 */
import { createMemo, For, Show, type JSX } from "solid-js";
import type { ThemeInfo } from "../../shared/protocol";
import type { ThemeBase } from "../../shared/theme";
import type { ActionBinding, CompositeGridCopy, EditorCopy, EditorProps, FieldBinding, FormBinding, Transport, ValueOf } from "../../shared/settings-kit";
import type { CompositeOption } from "../components/form/composite-choice";
import { CHOICE_SELECT_DRAWER } from "../components/form/choice-select";
import { CompositeGrid } from "../components/form/composite-grid";
import { FACT_ROW_DRAWER } from "../components/form/fact-row";
import { BUTTON_ITEM_DRAWER } from "../components/form/button-item";
import type { FormWords } from "../components/form/page";
import { ButtonRow } from "../components/form/button-row";
import { TypographyPreview } from "../components/TypographySection";
import { Banner, Chip, CopyButton, Icon } from "../components/ui";
import { tildePath } from "./format";
import { createForm } from "./settings-kit/form";
import { pageTransport, solidCells } from "./settings-kit/solid";
import { THEMES_FORM } from "./settings-forms/themes";
import { themeList, themeListError, THEMES_WORDS, themesActions, themesFacts, type ScreenOverrides, type ThemeActionId, type ThemeSettingId } from "./themes-source";
import { droppedNotice, droppedTheme, systemPrefersLight, typography, type ThemeMode } from "./theme";
import { effectiveStack } from "./typography";
import { copyText, home } from "./ui-state";

export { THEMES_WORDS };
export type { ScreenOverrides };

/** The page's row drawers (Kit 68/147/151): the font rows draw through the select drawer, the Theme files fact through its own and the two buttons through the button-item drawer. */
export const THEMES_ROW_DRAWERS = { select: CHOICE_SELECT_DRAWER, fact: FACT_ROW_DRAWER, button: BUTTON_ITEM_DRAWER };

const SWATCH_KEYS = ["bg", "surface", "accent", "status-error", "ink"] as const;
const fileName = (path: string) => path.slice(path.lastIndexOf("/") + 1);
const baseWord = (base: ThemeBase) => (base === "light" ? "Light" : "Dark");
const slotLabel = (slot: ThemeBase) => (slot === "light" ? "Light theme" : "Dark theme");
const metaLine = (t: ThemeInfo) => {
  const base = t.base === "light" ? "Light base" : "Dark base";
  const source = t.source === "user" ? "User" : "Built-in";
  return t.replacesBuiltin ? `${base} · ${source} · replaces the built-in` : `${base} · ${source}`;
};

/**
 * One theme list (Dark themes or Light themes): Kit 146's card grid — today's cards (name, meta, 5 swatches, Aa/0x1F
 * sample in the faces the theme would wear, the check on the list's pick, broken files kept with their reason, the
 * dropped-pick notice) and today's picking and grid keyboard. The count "· {n}" and the "Showing now" / "Shows in …"
 * note ride on the heading's line through the page's suffix and end views.
 */
type ThemePickValue = ValueOf<"themes.dark">;

/** The page editor's declared card-grid copy (the `grid` entry of EditorCopy), when it is one. */
function gridCopyOf(copy: EditorCopy | undefined): CompositeGridCopy | undefined {
  const grid = copy?.grid;
  if (!grid || typeof grid !== "object") return undefined;
  if ("title" in grid || "up" in grid) return undefined;
  return grid;
}

function ThemeCards(props: { field: FieldBinding<ThemePickValue>; copy?: CompositeGridCopy; slot: ThemeBase }): JSX.Element {
  const all = () => themeList()?.themes ?? [];
  const rows = () => all().filter((t) => t.base === props.slot);
  const dropped = () => {
    const d = droppedTheme();
    return d && d.slot === props.slot ? d : null;
  };
  const checkedId = (pick: ThemePickValue | undefined): string | null => {
    const list = rows();
    const builtin = props.slot === "light" ? "light" : "dark";
    if (pick?.id) return pick.id;
    return list.some((t) => t.id === builtin && t.replacesBuiltin) ? null : builtin;
  };
  /**
   * The grid's options: one per theme of this base (a broken file listed disabled with its reason, no radio). Each
   * option object is kept by theme id while its ThemeInfo entry is unchanged (noteThemeList reuses entries an
   * unchanged poll or an add/remove leaves alone), so CompositeGrid's <For> keeps the card elements and keyboard
   * focus across the 2-second poll.
   */
  const optionCache = new Map<string, { theme: ThemeInfo; option: CompositeOption<ThemePickValue> }>();
  const options = createMemo<CompositeOption<ThemePickValue>[]>(() => {
    const list = rows();
    const live = new Set(list.map((t) => t.id));
    for (const key of optionCache.keys()) if (!live.has(key)) optionCache.delete(key);
    return list.map((t) => {
      const hit = optionCache.get(t.id);
      if (hit && hit.theme === t) return hit.option;
      const option: CompositeOption<ThemePickValue> =
        t.error !== undefined
          ? { key: t.id, label: fileName(t.path), title: t.path, error: t.error, is: () => false }
          : {
              key: t.id,
              label: t.name,
              value: { id: t.id, base: t.base, tokens: t.tokens },
              is: (pick) => checkedId(pick) === t.id,
              mark: t.source === "user" ? "themes.files#user-file" : "themes.files#built-in",
              ...(t.source === "user" ? { title: t.path } : {}),
            };
      optionCache.set(t.id, { theme: t, option });
      return option;
    });
  });
  /** The card's visual body through Kit 146's body slot: meta line, 5 swatches, Aa 0x1F in the theme's own faces. */
  const body = (option: CompositeOption<ThemePickValue>): JSX.Element => {
    const t = rows().find((x) => x.id === option.key);
    if (!t) return null;
    return (
      <span
        class="settings-theme-card-body"
        style={{
          "--theme-font-body": effectiveStack("text", t.tokens, typography()),
          "--theme-font-mono": effectiveStack("mono", t.tokens, typography()),
        }}
      >
        <Show when={option.is(props.field.value())}>
          <span class="settings-theme-check" aria-hidden="true">
            <Icon name="check" small />
          </span>
        </Show>
        <span class="settings-theme-meta">{metaLine(t)}</span>
        <span class="settings-theme-swatches" role="img" aria-label="Page, surface, accent, error, and text colors">
          <For each={SWATCH_KEYS}>{(key) => <span class="settings-theme-swatch" style={{ background: t.tokens[key] }} />}</For>
        </span>
        <span class="settings-theme-font-sample">
          Aa <span class="mono">0x1F</span>
        </span>
      </span>
    );
  };
  const labelId = `themes-${props.slot}-label`;
  return (
    <>
      <Show when={dropped()}>
        {(d) => {
          const notice = () => droppedNotice(d());
          return (
            <div data-item={`themes.${props.slot}#dropped`}>
              <Banner
                tone="info"
                title={
                  <>
                    {notice().lead}
                    <code>{d().id}</code>
                    {notice().tail}
                  </>
                }
              />
            </div>
          );
        }}
      </Show>
      <Show
        when={themeList()}
        fallback={
          <Show when={themeListError() === null}>
            <div class="choices composite-grid-list" aria-hidden="true">
              <For each={[0, 1, 2, 3, 4, 5]}>{() => <div class="skeleton settings-theme-skeleton" />}</For>
            </div>
          </Show>
        }
      >
        <span class="visually-hidden" id={labelId}>
          {slotLabel(props.slot)}
        </span>
        <CompositeGrid field={props.field} options={options()} label={slotLabel(props.slot)} copy={props.copy} body={body} labelledBy={labelId} />
      </Show>
    </>
  );
}

/**
 * The screen's own parts over its one form: views (Theme files, Typography preview), editors (Dark themes, Light
 * themes, Typography fonts) and actions (Refresh, Try Again, Use Theme Fonts). Every part reads the form and the one
 * list source; the tests call this same factory over their own forms and transport.
 */
export function themesScreen(forms: readonly FormBinding<ThemeSettingId>[], t: Transport = pageTransport, o: ScreenOverrides = {}) {
  const { actions, refresh, themeFonts } = themesActions(forms, t, o);
  const facts = themesFacts(t, solidCells);

  /** The list could not be fetched: said above the first section, since both lists wait on it. */
  const listProblem = (): JSX.Element => (
    <Show when={!themeList() ? themeListError() : null}>
      {(message) => (
        <div data-item="frame:themes#load-error">
          <Banner
            tone="error"
            title="Couldn't load the theme list"
            body={`The theme you're wearing is unchanged. ${message()}`}
            action={
              // A plain button, as the kit's own failed-read banner has: Refresh itself is placed once, in Theme files.
              <button
                type="button"
                class="button button-sm"
                data-local="Try Again"
                disabled={refresh.disabled() !== null}
                aria-disabled={refresh.running() ? "true" : undefined}
                aria-busy={refresh.running() ? "true" : undefined}
                onClick={() => {
                  if (!refresh.running()) void refresh.press(() => Promise.resolve(true));
                }}
              >
                Try Again
              </button>
            }
          />
        </div>
      )}
    </Show>
  );

  /** Theme files: how many are loaded with Refresh, the files that couldn't be used, and the folder a new one goes in. */
  const themeFiles = (): JSX.Element => {
    const list = () => themeList();
    const dir = () => {
      const d = list()?.dir;
      return d ? tildePath(d, home()) : null;
    };
    const failed = () => (list()?.themes ?? []).filter((x) => x.error);
    const count = facts["themes.files"];
    return (
      <div class="form-stack">
        <Show when={list()?.error && dir()}>
          {(folder) => (
            <div data-item="themes.files#folder-error">
              <Banner
                tone="error"
                title={
                  <>
                    We couldn't read <code>{folder()}/</code>.
                  </>
                }
                body="Your own themes aren't listed; the built-in ones still work. Retry or check the folder's permissions."
                action={<ButtonRow action={refresh} label="Retry" />}
              />
            </div>
          )}
        </Show>
        <div class="form-list">
          <div class="form-row form-row-short" data-item="themes.files#count">
            <div class="form-row-text" data-item="themes.files" aria-busy={count.loading() ? "true" : undefined}>
              <span class="form-row-label">
                <span class="visually-hidden">Theme files </span>
                {count.text() ?? (count.loading() && !themeListError() ? "Reading…" : "Not read")}
              </span>
              <Show when={count.error()}>
                {(e) => (
                  <span class="field-error" role="alert">
                    {e()}
                  </span>
                )}
              </Show>
            </div>
            <div class="form-row-control">
              <ButtonRow action={refresh} size="sm" />
            </div>
          </div>
          <Show when={failed().length > 0}>
            <div class="form-row form-row-wide" data-item="themes.files#failed">
              <div class="form-row-text">
                <span class="form-row-label">Theme files that couldn't be used</span>
                <span class="form-row-hint text-mono">{failed().map((x) => fileName(x.path)).join(", ")}</span>
              </div>
            </div>
          </Show>
          <Show when={dir()}>
            {(folder) => (
              <div class="form-row form-row-short" data-item="themes.files#folder">
                <span class="form-row-text form-row-hint">
                  <span>
                    Drop a <code>.json</code> file in <code>{folder()}/</code> and it shows up here.
                  </span>
                </span>
                <div class="form-row-control">
                  <CopyButton label="Copy Path" text={() => folder()} onCopy={(text) => copyText(text, "Path copied.")} />
                </div>
              </div>
            )}
          </Show>
        </div>
      </div>
    );
  };

  const preview = (): JSX.Element => <TypographyPreview text={() => typography().text} code={() => typography().mono} action={<ButtonRow action={themeFonts} size="sm" />} />;

  const editors = {
    "dark-themes": (p: EditorProps<"themes.dark">) => <ThemeCards field={p.fields["themes.dark"]} copy={gridCopyOf(p.copy)} slot="dark" />,
    "light-themes": (p: EditorProps<"themes.light">) => <ThemeCards field={p.fields["themes.light"]} copy={gridCopyOf(p.copy)} slot="light" />,
  };

  /** The heading's count; nothing while there is no list to count. */
  const listCount = (slot: ThemeBase): string => {
    const list = themeList();
    return list ? ` · ${list.themes.filter((t) => t.base === slot).length}` : "";
  };
  /** At the heading's end: when this list is the one worn. */
  const showing = (slot: ThemeBase): JSX.Element => {
    const mode = (): ThemeMode => (forms.find((f) => f.label === "Themes") ?? forms[0])!.field("themes.mode").value() ?? "dark";
    const wearing = (): ThemeBase => (mode() === "auto" ? (systemPrefersLight() ? "light" : "dark") : (mode() as ThemeBase));
    return (
      <span class="settings-theme-showing" data-item="themes.mode#showing">
        {slot === wearing() ? "Showing now" : mode() === "auto" ? `Shows while your system is ${slot}` : `Shows in ${baseWord(slot)} mode`}
      </span>
    );
  };

  const views = {
    "dark-count": () => listCount("dark"),
    "light-count": () => listCount("light"),
    "dark-showing": () => showing("dark"),
    "light-showing": () => showing("light"),
    "list-problem": listProblem,
    "theme-files": themeFiles,
    preview,
  };

  return { words: THEMES_WORDS, views, editors, facts, actions, rowDrawers: THEMES_ROW_DRAWERS, refresh, themeFonts };
}

// ---- The live screen's one form and its factory parts (the screen component imports these).

export const themesForm = createForm(THEMES_FORM, pageTransport, solidCells);
const LIVE = themesScreen([themesForm]);
/** Themes' own parts that save nothing, by the page's view names. */
export const THEMES_VIEWS = LIVE.views;
/** Themes' bespoke editors, by the page's editor names. */
export const THEMES_EDITORS = LIVE.editors;
/** Themes' declared buttons, by action id. */
export const THEMES_ACTIONS: Record<ThemeActionId, ActionBinding> = LIVE.actions;
/** Themes' read-only facts, by declaration id ("Theme files": the count line). */
export const THEMES_FACTS = LIVE.facts;
