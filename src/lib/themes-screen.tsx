/**
 * Settings → Themes' live wiring: the one factory the screen and its tests both use, over the list source and the
 * declared action bindings of src/lib/themes-source.ts and the DOM-free form of src/lib/settings-forms/themes.ts.
 * No document or localStorage here: the browser keys are read and written only by src/lib/theme.ts.
 *
 * The theme cards stay read-only for now, the one listed Kit gap: a choice over a composite with today's cards,
 * picking and the grid keyboard waits on Kit item 146. They still draw today's card facts and option marks, and the
 * buttons are createAction + ButtonRow over the declared actions. The font rows are Kit 24 native selects drawn by
 * the page.
 */
import { For, Show, type JSX } from "solid-js";
import type { ThemeInfo } from "../../shared/protocol";
import type { ThemeBase } from "../../shared/theme";
import type { ActionBinding, EditorProps, FieldBinding, FormBinding, Transport, ValueOf } from "../../shared/settings-kit";
import type { FormWords } from "../components/form/page";
import { ButtonRow, rowBusy } from "../components/form/rows";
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
 * One theme list (Dark themes or Light themes): read-only cards as today's screen drew them (name, meta, 5 swatches,
 * Aa/0x1F sample in the faces the theme would wear, the check on the list's pick, broken files kept with their reason,
 * the dropped-pick notice), plus the "Showing now" / "Shows in …" note under the section heading. The count "· {n}"
 * rides on the heading line through the page's Kit 59 suffix views.
 */
type ThemePickValue = ValueOf<"themes.dark">;

/** Whether a field's form is the screen's branded form binding (the kit contract types `FieldBinding.form` with FormStatus only). */
function isThemesForm(form: FieldBinding<ThemePickValue>["form"]): form is FormBinding<ThemeSettingId> {
  return "field" in form && typeof form.field === "function";
}

/** The form a Theme field belongs to, typed by the screen's declared setting ids. */
function themesFormOf(field: FieldBinding<ThemePickValue>): FormBinding<ThemeSettingId> {
  if (!isThemesForm(field.form)) throw new Error("settings kit: a Themes field's form is not its form binding");
  return field.form;
}

function ThemeCards(props: { field: FieldBinding<ThemePickValue>; slot: ThemeBase }): JSX.Element {
  const form = themesFormOf(props.field);
  const mode = (): ThemeMode => form.field("themes.mode").value() ?? "dark";
  const all = () => themeList()?.themes ?? [];
  const rows = () => all().filter((t) => t.base === props.slot);
  const checkedId = (): string | null => {
    const pick = props.field.value();
    if (pick?.id) return pick.id;
    const builtin = props.slot === "light" ? "light" : "dark";
    return rows().some((t) => t.id === builtin && t.replacesBuiltin) ? null : builtin;
  };
  const note = (): string => {
    const m = mode();
    const wearing: ThemeBase = m === "auto" ? (systemPrefersLight() ? "light" : "dark") : m;
    return props.slot === wearing ? "Showing now" : m === "auto" ? `Shows while your system is ${props.slot}` : `Shows in ${baseWord(props.slot)} mode`;
  };
  const dropped = () => {
    const d = droppedTheme();
    return d && d.slot === props.slot ? d : null;
  };
  return (
    <div class="stack-2" data-item={`themes.${props.slot}`} role="group" aria-labelledby={`themes-${props.slot}-label`} aria-busy={rowBusy(props.field)}>
      <span class="visually-hidden" id={`themes-${props.slot}-label`}>
        {slotLabel(props.slot)}
      </span>
      <p class="field-hint">
        <span data-item="themes.mode#showing">{note()}</span>
      </p>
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
            <div class="settings-theme-list" aria-hidden="true" style={{ "grid-template-columns": "repeat(auto-fill, minmax(180px, 1fr))" }}>
              <For each={[0, 1, 2, 3, 4, 5]}>{() => <div class="skeleton settings-theme-skeleton" />}</For>
            </div>
          </Show>
        }
      >
        <div
          class="settings-theme-list"
          role="radiogroup"
          aria-label={slotLabel(props.slot)}
          data-item="themes.files#keys"
          style={{ "grid-template-columns": "repeat(auto-fill, minmax(180px, 1fr))" }}
        >
          <For each={rows()}>
            {(t) =>
              t.error ? (
                <div class="settings-theme-row settings-theme-broken" data-item="themes.files#broken" title={t.path}>
                  <span class="settings-theme-name">{fileName(t.path)}</span>
                  <span class="settings-theme-meta">We couldn't read this theme. {t.error}</span>
                  <span class="visually-hidden">, can't be used</span>
                </div>
              ) : (
                <div
                  class="settings-theme-row"
                  role="radio"
                  aria-checked={checkedId() === t.id}
                  aria-readonly="true"
                  aria-label={`${t.name}, ${t.base} base, ${t.source === "user" ? "user" : "built-in"}`}
                  title={t.source === "user" ? t.path : undefined}
                  data-item="themes.files#swatches"
                  style={{
                    "--theme-font-body": effectiveStack("text", t.tokens, typography()),
                    "--theme-font-mono": effectiveStack("mono", t.tokens, typography()),
                  }}
                >
                  <span class="settings-theme-name">{t.name}</span>
                  <span class="settings-theme-check" aria-hidden="true">
                    <Icon name="check" small />
                  </span>
                  <span class="settings-theme-meta" data-item={t.source === "user" ? "themes.files#user-file" : "themes.files#built-in"}>
                    {metaLine(t)}
                  </span>
                  <span class="settings-theme-swatches" role="img" aria-label="Page, surface, accent, error, and text colors">
                    <For each={SWATCH_KEYS}>{(key) => <span class="settings-theme-swatch" style={{ background: t.tokens[key] }} />}</For>
                  </span>
                  <span class="settings-theme-font-sample">
                    Aa <span class="mono">0x1F</span>
                  </span>
                </div>
              )
            }
          </For>
        </div>
      </Show>
    </div>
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

  /** Theme files: the load error, the folder error and the failed files gathered with their reasons. */
  const themeFiles = (): JSX.Element => {
    const list = () => themeList();
    const dir = () => {
      const d = list()?.dir;
      return d ? tildePath(d, home()) : null;
    };
    const failed = () => (list()?.themes ?? []).filter((x) => x.error);
    return (
      <>
        <Show when={!list() ? themeListError() : null}>
          {(message) => (
            <div data-item="frame:themes#load-error">
              <Banner
                tone="error"
                title="Couldn't load the theme list"
                body={`The theme you're wearing is unchanged. ${message()}`}
                action={<ButtonRow action={refresh} label="Try Again" />}
              />
            </div>
          )}
        </Show>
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
        <Show when={failed().length > 0}>
          <div data-item="themes.files#failed" class="stack-2">
            <p class="field-hint">Theme files that couldn't be used</p>
            <div class="list">
              <For each={failed()}>
                {(x) => (
                  <div class="list-row">
                    <div class="list-main">
                      <p class="list-title">
                        <span class="text-mono">{fileName(x.path)}</span> <Chip tone="error">Broken</Chip>
                      </p>
                      <p class="list-meta">{x.error}</p>
                    </div>
                  </div>
                )}
              </For>
            </div>
          </div>
        </Show>
      </>
    );
  };

  /** The footer after Refresh: the folder a dropped-in theme goes in, with Copy Path beside it. */
  const themeFilesFolder = (): JSX.Element => {
    const dir = () => {
      const d = themeList()?.dir;
      return d ? tildePath(d, home()) : null;
    };
    return (
      <Show when={dir()}>
        {(folder) => (
          <div class="settings-theme-footer" data-item="themes.files#folder">
            <span>
              Drop a <code>.json</code> file in <code>{folder()}/</code> and it shows up here.
            </span>
            <CopyButton label="Copy Path" text={() => folder()} onCopy={(text) => copyText(text, "Path copied.")} />
          </div>
        )}
      </Show>
    );
  };

  const preview = (): JSX.Element => <TypographyPreview text={() => typography().text} code={() => typography().mono} />;

  const editors = {
    "dark-themes": (p: EditorProps<"themes.dark">) => <ThemeCards field={p.fields["themes.dark"]} slot="dark" />,
    "light-themes": (p: EditorProps<"themes.light">) => <ThemeCards field={p.fields["themes.light"]} slot="light" />,
  };

  const listCount = (slot: ThemeBase): string => ` · ${(themeList()?.themes ?? []).filter((t) => t.base === slot).length}`;

  const views = {
    "dark-count": () => listCount("dark"),
    "light-count": () => listCount("light"),
    "theme-files": themeFiles,
    "theme-files-folder": themeFilesFolder,
    preview,
  };

  return { words: THEMES_WORDS, views, editors, facts, actions, refresh, themeFonts };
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
