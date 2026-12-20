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
import type { DynamicChoice, FieldBinding, RowBinding, RowCopy, RowDrawer, RowDrawerProps } from "../../../shared/settings-kit";
import { ChangedMark, checkboxChange, controlOff, keyOf, readingId, rowBusy, rowDescribedBy, RowTail, rowWhy, rowValue } from "./rows";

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
  const field = props.field as FieldBinding<T>;
  const id = field.decl.id;
  const fid = `setting-${id}`;
  const c = props.copy as { as?: string; choicesFrom?: string; title?: string; hint?: string; choices?: unknown } | undefined;
  const name = c?.choicesFrom;
  const screen = field.form.screen;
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
  const chosen = (value: unknown): boolean => {
    const v = rowValue(field);
    return v !== undefined && Object.is(v, value);
  };
  const chosenHint = (): string | undefined => {
    const v = rowValue(field);
    const hit = offered().find((o) => Object.is(o.choice.value, v));
    return hit?.choice.hint ?? c?.hint;
  };
  const stateKey = (): string | undefined => {
    const v = rowValue(field);
    return v === undefined ? undefined : keyOf(v);
  };
  const problem = () => field.problem();
  const why = rowWhy(field);
  const off = () => controlOff(field);
  const describedBy = rowDescribedBy(field, fid, why);
  if (c?.as === "select") {
    const options = () =>
      offered().map((o) => ({
        key: keyOf(o.choice.value),
        mark: `${id}#${o.outside ? "outside" : keyOf(o.choice.value)}`,
        label: o.choice.label,
        selected: chosen(o.choice.value),
      }));
    return (
      <Show when={field.shown()}>
        <fieldset class="field row-choice row-select" data-item={id} title={c?.title} aria-busy={rowBusy(field)} aria-describedby={describedBy()}>
          <legend class="field-label">{field.decl.label}</legend>
          <Show when={field.dirty()}><ChangedMark fid={fid} /></Show>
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
              <For each={options()}>
                {(option) => (
                  <option value={option.key} data-item={option.mark} selected={option.selected}>
                    {option.label}
                  </option>
                )}
              </For>
            </select>
            <span class="select-caret" aria-hidden="true">
              ▾
            </span>
          </div>
          <RowTail field={field} id={id} copy={props.copy} fid={fid} stateKey={stateKey} hint={chosenHint} />
        </fieldset>
      </Show>
    );
  }
  return (
    <Show when={field.shown()}>
      <fieldset class="field row-choice" data-item={id} title={c?.title} aria-busy={rowBusy(field)} aria-describedby={describedBy()}>
        <legend class="field-label">{field.decl.label}</legend>
        <Show when={field.dirty()}><ChangedMark fid={fid} /></Show>
        <div class="choices">
          <For each={offered()}>
            {(o) => {
              const key = keyOf(o.choice.value);
              const part = o.outside ? "outside" : key;
              const oid = `${fid}-${part}`;
              return (
                <label class="choice" data-item={`${id}#${part}`} data-disabled={field.disabled() !== null ? "true" : undefined}>
                  <input
                    type="radio"
                    name={fid}
                    value={key}
                    checked={chosen(o.choice.value)}
                    disabled={off().disabled}
                    aria-disabled={off().ariaDisabled}
                    aria-invalid={problem() ? "true" : undefined}
                    aria-labelledby={`${oid}-title`}
                    aria-describedby={[readingId(field), o.choice.hint && `${oid}-desc`, problem() && `${fid}-error`].filter(Boolean).join(" ") || undefined}
                    onClick={(e) => {
                      if (off().ignore) e.preventDefault();
                    }}
                    onChange={(e) => void checkboxChange(e.currentTarget, chosen(o.choice.value), off().ignore, () => field.pick(o.choice.value as never))}
                  />
                  <span class="toggle-box" aria-hidden="true" />
                  <span class="choice-text">
                    <span class="choice-title" id={`${oid}-title`}>
                      {o.choice.label}
                    </span>
                    <Show when={o.choice.hint}>
                      {(hint) => (
                        <span class="choice-desc" id={`${oid}-desc`}>
                          {hint()}
                        </span>
                      )}
                    </Show>
                  </span>
                </label>
              );
            }}
          </For>
        </div>
        <RowTail field={field} id={id} copy={props.copy} fid={fid} stateKey={stateKey} />
      </fieldset>
    </Show>
  );
}

/** The choicesFrom drawer PageView calls for a page choice row whose copy names a view (item 67). */
export const CHOICE_FROM_DRAWER: RowDrawer = (props: RowDrawerProps) =>
  ChoiceFromRow({ field: props.field as RowBinding<unknown>, copy: props.copy, page: props.page });
