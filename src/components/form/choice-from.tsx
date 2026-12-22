/**
 * Settings kit (item 67): a choice row whose options come at render time from a page view — General's "Update from"
 * release list. `copy.choicesFrom` names a view on the page (PageView's `views`) whose value is
 * `readonly DynamicChoice[]` ({ value, label, hint? }); the row draws them as the kit's radio cards, or as the native
 * select when `copy.as === "select"`, in place of `copy.choices`. A stored value outside the list adds one option
 * labelled by its own raw text (never replaced), selected and kept; picking another releases it. A name the page
 * doesn't draw throws naming the screen and the view; a bound fact's name is refused naming it. Own drawer module,
 * never the shared page chunk: pass CHOICE_FROM_DRAWER as PageView's `rowDrawers.choicesFrom`; missing throws
 * `PageView needs rowDrawers.choicesFrom for <id>`.
 */
import { For, Show, type JSX } from "solid-js";
import type { DynamicChoice, FieldBinding, OptionCopy, RowBinding, RowCopy, RowDrawer, RowDrawerProps } from "../../../shared/settings-kit";
import { ChangedMark, ChoiceRow, controlOff, keyOf, rowBusy, rowDescribedBy, RowTail, rowWhy, rowValue, UnreadOption } from "./rows";
import { followField } from "./follow-field";

/** One offered option: a DynamicChoice from the view, or the stored value outside its list (raw text, marked outside). */
interface Offered {
  choice: DynamicChoice;
  outside: boolean;
}

export interface ChoiceFromRowProps<T> {
  field: RowBinding<T>;
  copy?: RowCopy<T>;
  /** The page as drawn: its forms, named views and bound facts (RowDrawerProps.page). */
  page?: RowDrawerProps["page"];
}

/** The choice row over a page view's DynamicChoice list (item 67): cards, or a select with `copy.as: "select"`. */
export function ChoiceFromRow<T>(props: ChoiceFromRowProps<T>): JSX.Element {
  return followField(props, ChoiceFromRowFor);
}
function ChoiceFromRowFor<T>(props: ChoiceFromRowProps<T>): JSX.Element {
  const field = props.field as FieldBinding<T>;
  const id = field.decl.id;
  const fid = `setting-${id}`;
  const c = props.copy as { as?: string; choicesFrom?: string; title?: string; hint?: string; byState?: unknown } | undefined;
  const name = c?.choicesFrom;
  const screen = field.form.screen;
  // Item 183: the cards draw through ChoiceRow, whose byState words key on a part (the outside part would hide the
  // stored raw value); no page needs byState on a choicesFrom row, so refuse it by name rather than drop it.
  if (c?.byState !== undefined) throw new Error(`settings kit: ${screen}: ${id} is a choicesFrom row; byState isn't supported`);
  const source = (): readonly DynamicChoice[] => {
    if (name === undefined) throw new Error(`settings kit: ${id} has no copy.choicesFrom: CHOICE_FROM_DRAWER draws only choicesFrom rows`);
    const page = props.page;
    const draw = page?.views?.[name];
    if (!draw) {
      if (page?.facts?.[name]) throw new Error(`settings kit: ${screen}'s choicesFrom ${name} is a fact, not a view returning DynamicChoice[]`);
      throw new Error(`settings kit: ${screen}'s page names the view ${name} for choicesFrom, which the screen doesn't draw`);
    }
    const list = draw({ forms: page!.forms, reading: () => page!.forms.some((f) => !f.loaded() && f.loadError() === null) });
    if (!Array.isArray(list)) throw new Error(`settings kit: ${screen}'s view ${name} for choicesFrom didn't return a list of choices`);
    return list as readonly DynamicChoice[];
  };
  /** The view's choices in its order, then the stored value outside the list (labelled by its raw text), if any. */
  const offered = (): Offered[] => {
    const list = source().map((choice) => ({ choice, outside: false }));
    const v = rowValue(field);
    if (v !== undefined && !list.some((o) => Object.is(o.choice.value, v))) list.push({ choice: { value: v as DynamicChoice["value"], label: keyOf(v) }, outside: true });
    return list;
  };
  const chosen = (value: unknown): boolean => Object.is(rowValue(field), value);
  const chosenHint = (): string | undefined => {
    const v = rowValue(field);
    return offered().find((o) => Object.is(o.choice.value, v))?.choice.hint ?? c?.hint;
  };
  const stateKey = (): string | undefined => {
    const v = rowValue(field);
    return v === undefined ? undefined : keyOf(v);
  };
  const problem = () => field.problem();
  const off = () => controlOff(field);
  const describedBy = rowDescribedBy(field, fid, rowWhy(field));
  const select = c?.as === "select";
  if (!select) {
    // Cards: the kit's own ChoiceRow over the view's live list (no byState/static choices) with the outside value's
    // raw words under the "outside" part.
    const words = (): Record<string, OptionCopy> =>
      Object.fromEntries(
        offered().map((o) => {
          const key = keyOf(o.choice.value);
          return [key, { label: o.choice.label, ...(o.choice.hint !== undefined ? { hint: o.choice.hint } : {}), ...(o.outside ? { part: "outside" } : {}) }];
        }),
      );
    return ChoiceRow({
      field: field as never,
      copy: { ...(props.copy as object), choices: words() } as RowCopy<unknown>,
      get choices() {
        return offered().map((o) => o.choice.value);
      },
    } as never);
  }
  return (
    <Show when={field.shown()}>
      <div class="field form-row row-select" data-item={id} title={c?.title} aria-busy={rowBusy(field)}>
        <div class="form-row-text">
          <div class="cluster">
            <label class="field-label" for={fid}>
              {field.decl.label}
            </label>
            <Show when={field.dirty()}><ChangedMark fid={fid} /></Show>
          </div>
          <RowTail field={field} id={id} copy={props.copy} fid={fid} stateKey={stateKey} hint={select ? chosenHint : undefined} />
        </div>
        <div class="form-row-control">
          <div class="select-wrap">
              <select
                class="select"
                id={fid}
                disabled={off().disabled}
                aria-disabled={off().ariaDisabled}
                aria-invalid={problem() ? "true" : undefined}
                aria-describedby={describedBy() || undefined}
                onChange={(e) => {
                  if (off().ignore) return;
                  const hit = offered().find((o) => keyOf(o.choice.value) === e.currentTarget.value);
                  if (hit) field.pick(hit.choice.value as never);
                }}
              >
                <UnreadOption field={field} />
                <For each={offered()}>
                  {(o) => (
                    <option
                      value={keyOf(o.choice.value)}
                      data-item={`${id}#${o.outside ? "outside" : keyOf(o.choice.value)}`}
                      selected={field.form.loaded() && chosen(o.choice.value)}
                    >
                      {o.choice.label}
                    </option>
                  )}
                </For>
              </select>
            <span class="select-caret" aria-hidden="true">
              ▾
            </span>
          </div>
        </div>
      </div>
    </Show>
  );
}

/** The choicesFrom drawer PageView calls for a page choice row whose copy names a view (item 67). */
export const CHOICE_FROM_DRAWER: RowDrawer = (props: RowDrawerProps) =>
  ChoiceFromRow({
    get field() {
      return props.field as RowBinding<unknown>;
    },
    get copy() {
      return props.copy;
    },
    get page() {
      return props.page;
    },
  });
