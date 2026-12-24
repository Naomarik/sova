/**
 * Settings kit (items 24/142/147; split by item 158): the select-only core for a choice row drawn as a native select
 * with declared choices (`copy.as: "select"`), with the chosen option's hint and the row's reading line, problem,
 * why and immediate-save lines. The other choice-select paths live in their own drawer modules — cards
 * (choice-cards.tsx), optionsFrom (choice-options-from.tsx) and outside/outsideHint/outsideOrder
 * (choice-outside.tsx) — so a screen loads only the path its rows draw: plain select screens import
 * CHOICE_SELECT_DRAWER and ChoiceSelectRow from here. A row of another path asked of this module throws naming the
 * drawer to pass as rowDrawers.select. Own module, never the shared page chunk.
 */
import { For, Show, type JSX } from "solid-js";
import type { FieldBinding, OptionCopy, RowCopy, RowDrawer, RowDrawerProps, RowBinding } from "../../../shared/settings-kit";
import { AtOnceLines, ChangedMark, controlOff, keyOf, RowLines, rowBusy, rowDescribedBy, rowWhy, UnreadOption, whyMark, rowValue, type LinesCopy } from "./rows";
import { followField } from "./follow-field";


export interface ChoiceSelectRowProps<T> {
  field: RowBinding<T>;
  copy?: RowCopy<T>;
  /** The page's template values for outside label/hint (PageView's `values[id]`, item 24). */
  values?: (value: T) => Readonly<Record<string, string>>;
}

/** One drawn select option (item 24): its value key, parity mark, visible label and whether it is selected. */
export interface ChoiceSelectOption {
  key: string;
  mark: string;
  label: string;
  selected: boolean;
}

/**
 * The select surface the select paths share (items 24/142): one row (SettingsDialog.css, .form-row), its label, Changed word,
 * problem, hint line (with the row's byState line when `stateKey`), why and AtOnceLines on the left, the native
 * select over `options` at the right. The path module
 * owns the options, hint and pick; this draws them identically.
 */
export function ChoiceSelectSurface<T>(props: {
  field: RowBinding<T>;
  copy?: RowCopy<T>;
  options: () => readonly ChoiceSelectOption[];
  onPick: (key: string) => void;
  hint: () => string | undefined;
  stateKey?: () => string | undefined;
}): JSX.Element {
  return followField(props, ChoiceSelectSurfaceFor);
}
function ChoiceSelectSurfaceFor<T>(props: {
  field: RowBinding<T>;
  copy?: RowCopy<T>;
  options: () => readonly ChoiceSelectOption[];
  onPick: (key: string) => void;
  hint: () => string | undefined;
  stateKey?: () => string | undefined;
}): JSX.Element {
  const field = props.field as FieldBinding<T>;
  const id = field.decl.id;
  const fid = `setting-${id}`;
  const problem = () => field.problem();
  const why = rowWhy(field);
  const off = () => controlOff(field);
  const describedBy = rowDescribedBy(field, fid, why);
  return (
    <Show when={field.shown()}>
      <div class="field form-row row-select" data-item={id} title={props.copy?.title} aria-busy={rowBusy(field)}>
        <div class="form-row-text">
          <div class="cluster">
            <label class={(props.copy as LinesCopy | undefined)?.hideLabel ? "visually-hidden" : "field-label"} for={fid}>
              {field.decl.label}
            </label>
            <Show when={field.dirty()}><ChangedMark fid={fid} /></Show>
          </div>
          <Show when={problem()}>{(p) => <span class="field-error" id={`${fid}-error`} data-item={`${id}#problems`}>{p()}</span>}</Show>
          <span class="field-hint row-hint" id={`${fid}-hint`}>
            <RowLines id={id} copy={props.copy as LinesCopy | undefined} state={field.form.loaded() ? props.stateKey?.() : undefined} hint={field.form.loaded() ? props.hint() : undefined} />
          </span>
          <Show when={why()}>{(w) => <span class="field-hint row-why" id={`${fid}-why`} data-item={whyMark(field)}>{w()}</span>}</Show>
          <AtOnceLines field={field} fid={fid} />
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
                props.onPick(e.currentTarget.value);
              }}
            >
              <UnreadOption field={field} />
              <For each={props.options()}>
                {(option) => (
                  <option value={option.key} data-item={option.mark} selected={field.form.loaded() && option.selected}>
                    {option.label}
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

/** The select-only choice row (item 24): declared choices drawn as a native select. Other paths throw naming their drawer. */
export function ChoiceSelectRow<T>(props: ChoiceSelectRowProps<T>): JSX.Element {
  return followField(props, ChoiceSelectRowFor);
}
function ChoiceSelectRowFor<T>(props: ChoiceSelectRowProps<T>): JSX.Element {
  const field = props.field as FieldBinding<T>;
  const id = field.decl.id;
  if ((field.decl as { optionsFrom?: unknown }).optionsFrom !== undefined)
    throw new Error(`settings kit: ${id} is an optionsFrom row: pass CHOICE_OPTIONS_FROM_DRAWER as rowDrawers.select`);
  const c = props.copy as { as?: string; outside?: string; outsideHint?: string; outsideOrder?: string } | undefined;
  if (c?.outside !== undefined || c?.outsideHint !== undefined || c?.outsideOrder !== undefined)
    throw new Error(`settings kit: ${id} is an outside select row: pass CHOICE_OUTSIDE_DRAWER as rowDrawers.select`);
  if (c?.as !== "select") throw new Error(`settings kit: ${id} is a choice card row: pass CHOICE_CARDS_DRAWER as rowDrawers.select`);
  const words = (value: T): OptionCopy | undefined => {
    const choices = (props.copy as { choices?: Record<string, OptionCopy | undefined> } | undefined)?.choices;
    return choices?.[keyOf(value)];
  };
  const choices = (): readonly T[] => (field.decl.choices ?? []) as readonly T[];
  const options = (): ChoiceSelectOption[] =>
    choices().map((value) => ({
      key: keyOf(value),
      mark: `${id}#${words(value)?.part ?? keyOf(value)}`,
      label: words(value)?.label ?? keyOf(value),
      selected: Object.is(rowValue(field), value),
    }));
  const chosenHint = (): string | undefined => {
    const v = rowValue(field);
    return v === undefined ? undefined : words(v as T)?.hint;
  };
  const stateKey = (): string | undefined => {
    const v = rowValue(field);
    return v === undefined ? undefined : (words(v as T)?.part ?? keyOf(v));
  };
  return ChoiceSelectSurface({
    field: props.field,
    copy: props.copy,
    options,
    onPick: (key) => {
      const next = choices().find((v) => keyOf(v) === key);
      if (next !== undefined) field.pick(next);
    },
    hint: chosenHint,
    stateKey,
  });
}

/** The choice-select row drawer PageView calls for a plain page select choice row (items 24/147/158). */
export const CHOICE_SELECT_DRAWER: RowDrawer = (props: RowDrawerProps) =>
  ChoiceSelectRow({
    get field() {
      return props.field as RowBinding<unknown>;
    },
    get copy() {
      return props.copy;
    },
    get values() {
      return props.values;
    },
  });
