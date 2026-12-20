/**
 * Settings kit G2: a list row over a declared list setting (`string[]` today: Folders, the model
 * policy's off lists, Pool order, MCP tools). Each item is an editable line over the same field
 * binding: typing a line, adding one or removing one writes the new list through `field.pick`, so
 * the row holds no copy of the list and the footer's save and the proof's save see the same model.
 * The rule's sentence and the disabled reason are the binding's; a changed row says "Changed".
 *
 * `copy.lines` (item 17, Folders) draws one textarea `rows` lines tall instead: one item per line,
 * the raw text kept while the binding still holds what it picked, each change picking the lines
 * trimmed with blanks dropped (`splitLines`). The declaration rule's own sentence (at most 100
 * folders, each starting with `/` or `~/`) is the row's.
 *
 * Marks: the row root `data-item="<id>"`; the hint/when line `"<id>#applies"`; copy notes `"<id>#<part>"`.
 */
import { createSignal, Index, Show } from "solid-js";
import type { RowDrawer, RowProps } from "../../../shared/settings-kit";
import { same } from "../../lib/settings-kit/form";
import { boxInput } from "./index";
import { AtOnceLines, ChangedMark, controlOff, RowLines, rowBusy, rowDescribedBy, rowWhy, type LinesCopy } from "./rows";
import { followField } from "./follow-field";

/** The lines of a list row's textarea: each trimmed as Folders' rule reads them, blank lines dropped. */
export const splitLines = (raw: string): string[] =>
  raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

export function ListRow(props: RowProps<string[]>) {
  return followField(props, ListRowFor);
}
function ListRowFor(props: RowProps<string[]>) {
  const field = props.field;
  const id = field.decl.id;
  const fid = `setting-${id}`;
  const items = (): readonly string[] => field.value() ?? [];
  const problem = () => field.problem();
  const why = rowWhy(field);
  const off = () => controlOff(field);
  const describedBy = rowDescribedBy(field, fid, why);
  const set = (next: readonly string[]) => field.pick([...next]);
  const lines = () => (props.copy as { lines?: { rows: number } } | undefined)?.lines;
  const [raw, setRaw] = createSignal<string | null>(null);
  let picked: readonly string[] | null = null;
  // The textarea shows the raw text kept while the binding still holds what it picked; anything else (a discard, a
  // reset, a reload) shows the binding's items.
  const linesText = (): string => {
    const typed = raw();
    const now = items();
    return typed !== null && picked !== null && same(picked, now) ? typed : now.join("\n");
  };
  const onLines = (value: string) => {
    const next = splitLines(value);
    picked = next;
    setRaw(value);
    set(next);
  };
  return (
    <Show when={field.shown()}>
      <div class="field row-list" data-item={id} title={props.copy?.title} aria-busy={rowBusy(field)}>
        <div class="cluster">
          <span class="field-label" id={`${fid}-label`}>
            {field.decl.label}
          </span>
          <Show when={field.dirty()}><ChangedMark fid={fid} /></Show>
        </div>
        <Show
          when={lines()}
          fallback={
            <>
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
                        disabled={off().disabled}
                        aria-disabled={off().ariaDisabled}
                        readOnly={off().ariaDisabled === "true" ? true : undefined}
                        aria-label={`${field.decl.label} ${i + 1}`}
                        aria-invalid={problem() ? "true" : undefined}
                        aria-describedby={describedBy()}
                        onInput={(e) => {
                          const el = e.currentTarget as unknown as { value: string };
                          boxInput(el, off().ariaDisabled === "true", item(), (raw) => set(items().map((v, j) => (j === i ? raw : v))));
                        }}
                      />
                      <button
                        type="button"
                        class="button button-sm button-ghost"
                        disabled={off().disabled}
                        aria-disabled={off().ariaDisabled}
                        aria-label={`Remove ${field.decl.label} ${i + 1}`}
                        aria-describedby={describedBy()}
                        onClick={() => {
                          if (off().ignore) return;
                          set(items().filter((_, j) => j !== i));
                        }}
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
                  disabled={off().disabled}
                  aria-disabled={off().ariaDisabled}
                  aria-describedby={describedBy()}
                  onClick={() => {
                    if (off().ignore) return;
                    set([...items(), ""]);
                  }}
                >
                  Add Item
                </button>
              </div>
            </>
          }
        >
          {(l) => (
            <textarea
              class="input textarea input-mono"
              id={`${fid}-lines`}
              rows={l().rows}
              value={linesText()}
              placeholder={(props.copy as { placeholder?: string } | undefined)?.placeholder}
              spellcheck={false}
              disabled={off().disabled}
              aria-disabled={off().ariaDisabled}
              readOnly={off().ariaDisabled === "true" ? true : undefined}
              aria-label={field.decl.label}
              aria-invalid={problem() ? "true" : undefined}
              aria-describedby={describedBy()}
              onInput={(e) => {
                const el = e.currentTarget as unknown as { value: string };
                boxInput(el, off().ariaDisabled === "true", linesText(), onLines);
              }}
            />
          )}
        </Show>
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

/**
 * PageView's drawer for a page `list` row (item 138): draws ListRow with the page's field and copy. Pass it in
 * `PageView`'s `rowDrawers.list` from the screen's own module, so ListRow's code stays in that screen's chunk and
 * never the shared page chunk.
 */
export const LIST_ROW_DRAWER: RowDrawer = (props) =>
  ListRow({
    get field() {
      return props.field;
    },
    get copy() {
      return props.copy;
    },
  } as never);
