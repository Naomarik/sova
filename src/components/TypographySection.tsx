/**
 * Settings → Themes → Typography's live preview: it inherits the root faces, so it is the page's own rendering rather
 * than a picture of an option. When a pick is on, one line under it names both faces. The two font rows themselves are
 * the page's Kit 24 select rows over the declarations (src/lib/settings-pages/themes.ts).
 */
import { Show, type JSX } from "solid-js";
import { fontById, type FontKind } from "../lib/typography";

export function TypographyPreview(props: { text: () => string | null; code: () => string | null; action?: JSX.Element }): JSX.Element {
  const picked = () => props.text() !== null || props.code() !== null;
  const name = (kind: FontKind, value: string | null) => fontById(kind, value)?.label ?? "theme default";
  return (
    <div class="settings-type-preview" data-item="themes.text-font#preview" aria-label="Preview of the current fonts">
      <div class="settings-type-preview-head">
        <p class="field-hint">Preview of the current fonts</p>
        {props.action}
      </div>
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
