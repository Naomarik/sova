/**
 * Settings kit (items 24 and 142, moved out of the shared page chunk by item 147): a choice row drawn as a native
 * select (`copy.as: "select"`), with the chosen option's hint under the box and a stored value outside the declared
 * choices listed through the plain-data `outside`/`outsideHint` templates filled from PageView's `values` prop; or a
 * choice whose options come from another setting's live value (`decl.optionsFrom`: Keyboard's set pick), drawn as a
 * select or as cards. Own module, not the shared page chunk: the screens that draw such a row (Memory, Themes,
 * Keyboard, Profiles) import CHOICE_SELECT_DRAWER in their own module and pass it as PageView's
 * `rowDrawers={{ select: CHOICE_SELECT_DRAWER }}`; PageView throws `PageView needs rowDrawers.select for <id>` when a
 * page draws one without it, never a silent fallback.
 */
import { For, Show, type JSX } from "solid-js";
import type { FieldBinding, OptionCopy, RowCopy, RowDrawer, RowDrawerProps, RowBinding } from "../../../shared/settings-kit";
import { fillTemplate } from "../../lib/settings-kit/action-state";
import { optionsFromKey, optionsFromLabel } from "../../lib/settings-kit/options-from";
import { AtOnceLines, ChangedMark, checkboxChange, controlOff, readingId, rowBusy, rowDescribedBy, rowWhy, whyMark, RowLines, rowValue, type LinesCopy } from "./rows";

/** A choice value as its copy key: "eager", "30", "null". */
const keyOf = (value: unknown): string => (value === null ? "null" : String(value));

export interface ChoiceSelectRowProps<T> {
  field: RowBinding<T>;
  copy?: RowCopy<T>;
  /** The page's template values for outside label/hint (PageView's `values[id]`, item 24). */
  values?: (value: T) => Readonly<Record<string, string>>;
}

/** The select/optionsFrom choice row's drawing (item 24, item 142). */
export function ChoiceSelectRow<T>(props: ChoiceSelectRowProps<T>): JSX.Element {
  const field = props.field as FieldBinding<T>;
  const id = field.decl.id;
  const fid = `setting-${id}`;
  const problem = () => field.problem();
  const why = rowWhy(field);
  const off = () => controlOff(field);
  // The group carries the row's lines; each radio names the page's reading line itself, as every control does.
  const describedBy = rowDescribedBy(field, fid, why);
  // Item 142: options from another setting's live value (`decl.optionsFrom`): the elements' keys and labels, the
  // chosen pick written through field.pick. Otherwise the declaration's own choices and the page's words.
  const of = (): { readonly setting: string; readonly key: string; readonly label: string } | undefined =>
    (field.decl as { optionsFrom?: { readonly setting: string; readonly key: string; readonly label: string } }).optionsFrom;
  const fromSource = (): boolean => of() !== undefined;
  const words = (value: T): OptionCopy | undefined => {
    const choices = (props.copy as { choices?: Record<string, OptionCopy | undefined> } | undefined)?.choices;
    return choices?.[keyOf(value)];
  };
  const choices = (): readonly T[] => (fromSource() ? (field.options() as readonly T[]) : ((field.decl.choices ?? []) as readonly T[]));
  /** An option's key: its choice key, or the source element's key field (item 142). */
  const optKey = (value: T): string => (fromSource() ? optionsFromKey(of()!, value) : keyOf(value));
  /** An option's visible label: the page's words for that choice, or the source element's label field. */
  const optLabel = (value: T): string => (fromSource() ? optionsFromLabel(of()!, value) : (words(value)?.label ?? keyOf(value)));
  /** Its parity part: the choice's OptionCopy.part or key, or the source element's key. */
  const optPart = (value: T): string => (fromSource() ? optKey(value) : (words(value)?.part ?? keyOf(value)));
  /** Whether `value` is the draft's value: by key for a source option (fresh pick objects each render), else by value. */
  const isChosen = (value: T): boolean => {
    const v = rowValue(field);
    if (v === undefined) return false;
    return fromSource() ? (v !== null && optKey(v) === optKey(value)) : Object.is(v, value);
  };
  /** The draft value's key for byState: its option's parity part when it names one, else its ChoiceKey. */
  const stateKey = (): string | undefined => {
    if (fromSource()) return undefined;
    const v = rowValue(field);
    if (v === undefined) return undefined;
    return words(v)?.part ?? keyOf(v);
  };
  // Item 24: a choice row drawn as a native select (`copy.as: "select"`); the chosen option's hint is drawn under the
  // box, and a stored value outside the declared choices is listed and named by the plain-data `outside` template.
  const asSelect = (): boolean => (props.copy as { as?: string } | undefined)?.as === "select";
  const isOutside = (): boolean => {
    if (fromSource()) return false;
    const v = rowValue(field);
    return v !== undefined && !choices().some((c) => Object.is(c, v));
  };
  const filled = (template: string, what: string): string => fillTemplate(id, template, props.values?.(rowValue(field) as T), what);
  const outsideLabel = (): string => {
    const t = (props.copy as { outside?: string } | undefined)?.outside;
    if (t === undefined) throw new Error(`settings kit: ${id} has a stored value outside its choices: give copy.outside (its label)`);
    return filled(t, "outside label");
  };
  /** A select option as it is drawn: the option's value key (for <option value>), its parity mark, label and selection. */
  interface SelectOption {
    key: string;
    mark: string;
    label: string;
    selected: boolean;
  }
  /**
   * The select's options in draw order (item 24, item 144): the declared choices in declaration order, then the stored
   * outside option when there is one; with `copy.outsideOrder: "numeric"` all options are placed in numeric order by
   * their value (a value that isn't a finite number sorts last, stably), keeping each one's `#outside` mark and label.
   */
  const selectOptions = (): SelectOption[] => {
    const out: SelectOption[] = choices().map((value) => ({
      key: optKey(value),
      mark: `${id}#${optPart(value)}`,
      label: optLabel(value),
      selected: isChosen(value),
    }));
    if (isOutside()) out.push({ key: keyOf(rowValue(field)), mark: `${id}#outside`, label: outsideLabel(), selected: true });
    if ((props.copy as { outsideOrder?: string } | undefined)?.outsideOrder !== "numeric") return out;
    const n = (key: string): number => {
      const value = Number(key);
      return Number.isFinite(value) ? value : Infinity;
    };
    return out.sort((a, b) => n(a.key) - n(b.key));
  };
  const chosenHint = (): string | undefined => {
    if (isOutside()) {
      const t = (props.copy as { outsideHint?: string } | undefined)?.outsideHint;
      return t === undefined ? undefined : filled(t, "outside hint");
    }
    if (fromSource()) return undefined;
    const v = rowValue(field);
    return v === undefined ? undefined : words(v)?.hint;
  };
  return (
    <Show when={field.shown()}>
      <fieldset class={asSelect() ? "field row-choice row-select" : "field row-choice"} data-item={id} title={props.copy?.title} aria-busy={rowBusy(field)} aria-describedby={describedBy()}>
        <legend class="field-label">{field.decl.label}</legend>
        <Show when={field.dirty()}><ChangedMark fid={fid} /></Show>
        <Show
          when={asSelect()}
          fallback={
            <div class="choices">
              <For each={choices()}>
                {(value) => {
                  const key = optKey(value);
                  const copy = fromSource() ? undefined : words(value);
                  const part = optPart(value);
                  // The radio's name is the card's title only; its sentence is its description, not part of its name.
                  const oid = `${fid}-${key}`;
                  return (
                    <label class="choice" data-item={`${id}#${part}`} data-disabled={field.disabled() !== null ? "true" : undefined}>
                      <input
                        type="radio"
                        name={fid}
                        value={key}
                        checked={isChosen(value)}
                        disabled={off().disabled}
                        aria-disabled={off().ariaDisabled}
                        aria-invalid={problem() ? "true" : undefined}
                        aria-labelledby={`${oid}-title`}
                        aria-describedby={[readingId(field), copy?.hint && `${oid}-desc`, problem() && `${fid}-error`].filter(Boolean).join(" ") || undefined}
                        onClick={(e) => {
                          if (off().ignore) e.preventDefault();
                        }}
                        onChange={(e) => void checkboxChange(e.currentTarget, isChosen(value), off().ignore, () => field.pick(value))}
                      />
                      <span class="toggle-box" aria-hidden="true" />
                      <span class="choice-text">
                        <span class="choice-title" id={`${oid}-title`}>
                          {optLabel(value)}
                        </span>
                        <Show when={copy?.hint}>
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
          }
        >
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
                const next = choices().find((c) => optKey(c) === e.currentTarget.value);
                if (next !== undefined) field.pick(next);
              }}
            >
              <For each={selectOptions()}>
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
        </Show>
        <Show when={problem()}>{(p) => <span class="field-error" id={`${fid}-error`} data-item={`${id}#problems`}>{p()}</span>}</Show>
        <span class="field-hint row-hint" id={`${fid}-hint`}>
          <RowLines id={id} copy={props.copy as LinesCopy | undefined} state={asSelect() ? undefined : stateKey()} hint={asSelect() ? chosenHint() : undefined} />
        </span>
        <Show when={why()}>{(w) => <span class="field-hint row-why" id={`${fid}-why`} data-item={whyMark(field)}>{w()}</span>}</Show>
        <AtOnceLines field={field} fid={fid} />
      </fieldset>
    </Show>
  );
}

/** The choice-select row drawer PageView calls for a page choice row drawn as a select or with optionsFrom (items 24, 142, 147). */
export const CHOICE_SELECT_DRAWER: RowDrawer = (props: RowDrawerProps) =>
  ChoiceSelectRow({ field: props.field as RowBinding<unknown>, copy: props.copy, values: props.values });
