/**
 * Settings → Themes → Typography, read-only for now: a native select is waiting on Kit item 24 (a select row for a
 * choice setting), so the current choice is shown in the row's own words with no control, and listed as a gap. The
 * live preview and Use Theme Fonts stay live (the action's effect is declared on this module and src/lib/theme.ts).
 */
import { Show, type JSX } from "solid-js";
import type { FieldBinding } from "../../shared/settings-kit";
import { rowBusy } from "./form/rows";
import { fontById, type FontKind } from "../lib/typography";

const FONT_HINTS: Readonly<Record<FontKind, string>> = {
  text: "Everything you read: the sidebar, messages, and headings.",
  mono: "Paths, ids, diffs, and code blocks.",
};

/**
 * One font picker, read-only: shows what this browser puts over the theme now (its catalogue label, and its note
 * when it has one) under its declaration's label. The mark of the current choice is `<id>#<value>` (`theme-default`
 * for none), so each choice's state is the row showing it.
 */
export function ReadOnlyFontField(props: { kind: FontKind; field: FieldBinding<string | null> }): JSX.Element {
  const id = props.field.decl.id;
  const fid = `setting-${id}`;
  const value = (): string | null => (props.field.value() ?? null) as string | null;
  const face = () => fontById(props.kind, value());
  const part = () => value() ?? "theme-default";
  return (
    <div class="field row-text" data-item={id} aria-busy={rowBusy(props.field)}>
      <span class="field-label" id={`${fid}-label`}>
        {props.field.decl.label}
      </span>
      <span class="field-value" id={`${fid}-value`} data-item={`${id}#${part()}`}>
        {face()?.label ?? "Theme default"}
      </span>
      <span class="field-hint row-hint" id={`${fid}-hint`}>
        {face()?.note ?? FONT_HINTS[props.kind]}
      </span>
    </div>
  );
}

/** The two font rows: the Text and Code faces this browser puts over whichever theme is on. */
export function TypographyFonts(props: { text: FieldBinding<string | null>; code: FieldBinding<string | null> }): JSX.Element {
  return (
    <div class="settings-type-fields">
      <ReadOnlyFontField kind="text" field={props.text} />
      <ReadOnlyFontField kind="mono" field={props.code} />
    </div>
  );
}

/**
 * The live preview under the Typography rows: it inherits the root faces, so it is the page's own rendering rather
 * than a picture of an option. When a pick is on, one line under it names both faces.
 */
export function TypographyPreview(props: { text: () => string | null; code: () => string | null }): JSX.Element {
  const picked = () => props.text() !== null || props.code() !== null;
  const name = (kind: FontKind, value: string | null) => fontById(kind, value)?.label ?? "theme default";
  return (
    <div class="settings-type-preview" data-item="themes.text-font#preview" aria-label="Preview of the current fonts">
      <p class="field-hint">Preview of the current fonts</p>
      <p class="settings-type-preview-heading">Changed 7 files in src/api</p>
      <p class="settings-type-preview-body">
        The run stopped at step 4 and nothing was merged. 3 runs are waiting on you — review them, or discard the one that failed.
      </p>
      <pre class="settings-type-preview-code" aria-hidden="true">
        {"+ id: 0x1F  path: src/api/runs.ts  ok\n- id: 0x2A  path: src/api/jobs.ts  ok"}
      </pre>
      <Show when={picked()}>
        <p class="settings-intro">
          Text: {name("text", props.text())} · Code: {name("mono", props.code())}
        </p>
      </Show>
    </div>
  );
}
