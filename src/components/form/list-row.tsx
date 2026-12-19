/**
 * Settings kit G2: a list row over a declared list setting (`string[]` today: Folders, the model
 * policy's off lists, Pool order, MCP tools). Each item is an editable line over the same field
 * binding: typing a line, adding one or removing one writes the new list through `field.pick`, so
 * the row holds no copy of the list and the footer's save and the proof's save see the same model.
 * The rule's sentence and the disabled reason are the binding's; a changed row says "Changed".
 *
 * Marks: the row root `data-item="<id>"`; the hint/when line `"<id>#applies"`; copy notes `"<id>#<part>"`.
 */
import { Index, Show } from "solid-js";
import type { RowProps } from "../../../shared/settings-kit";
import { AtOnceLines, ChangedMark, RowLines, rowBusy, rowDescribedBy, rowWhy, type LinesCopy } from "./rows";

export function ListRow(props: RowProps<string[]>) {
  const field = props.field;
  const id = field.decl.id;
  const fid = `setting-${id}`;
  const items = (): readonly string[] => field.value() ?? [];
  const problem = () => field.problem();
  const why = rowWhy(field);
  const off = () => field.disabled() !== null;
  const describedBy = rowDescribedBy(field, fid, why);
  const set = (next: readonly string[]) => field.pick([...next]);
  return (
    <Show when={field.shown()}>
      <div class="field row-list" data-item={id} title={props.copy?.title} aria-busy={rowBusy(field)}>
        <span class="field-label" id={`${fid}-label`}>
          {field.decl.label}
          <Show when={field.dirty()}> <ChangedMark fid={fid} /></Show>
        </span>
        <div class="list" role="group" aria-labelledby={`${fid}-label`}>
          <Index each={items()}>
            {(item, i) => (
              <div class="list-row row-list-item">
                <input
                  type="text"
                  class="input input-mono"
                  id={`${fid}-${i}`}
                  value={item()}
                  placeholder={(props.copy as { placeholder?: string } | undefined)?.placeholder}
                  disabled={off()}
                  aria-label={`${field.decl.label} ${i + 1}`}
                  aria-invalid={problem() ? "true" : undefined}
                  aria-describedby={describedBy()}
                  onInput={(e) => {
                    const raw = e.currentTarget.value;
                    set(items().map((v, j) => (j === i ? raw : v)));
                  }}
                />
                <button
                  type="button"
                  class="button button-sm button-ghost"
                  disabled={off()}
                  aria-label={`Remove ${field.decl.label} ${i + 1}`}
                  aria-describedby={describedBy()}
                  onClick={() => set(items().filter((_, j) => j !== i))}
                >
                  Remove
                </button>
              </div>
            )}
          </Index>
        </div>
        <div class="cluster">
          <button
            type="button"
            class="button button-sm"
            disabled={off()}
            aria-describedby={describedBy()}
            onClick={() => set([...items(), ""])}
          >
            Add Item
          </button>
        </div>
        <Show when={problem()}>{(p) => <span class="field-error" id={`${fid}-error`} data-item={`${field.decl.id}#problems`}>{p()}</span>}</Show>
        <span class="field-hint row-hint" id={`${fid}-hint`}>
          <RowLines id={id} copy={props.copy as LinesCopy | undefined} />
        </span>
        <Show when={why()}>{(w) => <span class="field-hint row-why" id={`${fid}-why`}>{w()}</span>}</Show>
        <AtOnceLines field={field} fid={fid} />
      </div>
    </Show>
  );
}
