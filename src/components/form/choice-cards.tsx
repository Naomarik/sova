/**
 * Settings kit (items 142/147; split by item 158): the card fallback of a choice-select row — the radio cards an
 * optionsFrom row (or a declared-choice row asked of the choice-select path) draws when it is not a native select.
 * Own drawer module so select-only screens load none of it; an optionsFrom row drawn as cards passes
 * CHOICE_CARDS_DRAWER as rowDrawers.select. Own module, never the shared page chunk.
 */
import { For, Show, type JSX } from "solid-js";
import type { FieldBinding, OptionCopy, RowCopy, RowDrawer, RowDrawerProps, RowBinding } from "../../../shared/settings-kit";
import { optionsFromKey, optionsFromLabel } from "../../lib/settings-kit/options-from";
import { AtOnceLines, ChangedMark, checkboxChange, controlOff, keyOf, readingId, RowLines, rowBusy, rowDescribedBy, rowWhy, whyMark, rowValue, type LinesCopy } from "./rows";
import type { ChoiceSelectRowProps } from "./choice-select";
import { followField } from "./follow-field";

type SourceOf = { readonly setting: string; readonly key: string; readonly label: string };

/** The radio-card fallback of a choice-select row: declared choices or optionsFrom source elements, drawn as cards. */
export function ChoiceCardsRow<T>(props: ChoiceSelectRowProps<T>): JSX.Element {
  return followField(props, ChoiceCardsRowFor);
}
function ChoiceCardsRowFor<T>(props: ChoiceSelectRowProps<T>): JSX.Element {
  const field = props.field as FieldBinding<T>;
  const id = field.decl.id;
  const fid = `setting-${id}`;
  const c = props.copy as { as?: string; outside?: string; outsideHint?: string; outsideOrder?: string; choices?: Record<string, OptionCopy | undefined> } | undefined;
  const of = (): SourceOf | undefined => (field.decl as { optionsFrom?: SourceOf }).optionsFrom;
  if (of() === undefined && (c?.outside !== undefined || c?.outsideHint !== undefined || c?.outsideOrder !== undefined))
    throw new Error(`settings kit: ${id} is an outside select row: pass CHOICE_OUTSIDE_DRAWER as rowDrawers.select`);
  if (c?.as === "select" && of() === undefined) throw new Error(`settings kit: ${id} is a plain select row: pass CHOICE_SELECT_DRAWER as rowDrawers.select`);
  const fromSource = (): boolean => of() !== undefined;
  const words = (value: T): OptionCopy | undefined => c?.choices?.[keyOf(value)];
  const choices = (): readonly T[] => (fromSource() ? (field.options() as readonly T[]) : ((field.decl.choices ?? []) as readonly T[]));
  const optKey = (value: T): string => (fromSource() ? optionsFromKey(of()!, value) : keyOf(value));
  const optLabel = (value: T): string => (fromSource() ? optionsFromLabel(of()!, value) : (words(value)?.label ?? keyOf(value)));
  const optPart = (value: T): string => (fromSource() ? optKey(value) : (words(value)?.part ?? keyOf(value)));
  const isChosen = (value: T): boolean => {
    const v = rowValue(field);
    if (v === undefined) return false;
    return fromSource() ? v !== null && optKey(v as T) === optKey(value) : Object.is(v, value);
  };
  const problem = () => field.problem();
  const why = rowWhy(field);
  const off = () => controlOff(field);
  const describedBy = rowDescribedBy(field, fid, why);
  const stateKey = (): string | undefined => {
    if (fromSource()) return undefined;
    const v = rowValue(field);
    return v === undefined ? undefined : (words(v as T)?.part ?? keyOf(v));
  };
  return (
    <Show when={field.shown()}>
      <fieldset class="field row-choice" data-item={id} title={props.copy?.title} aria-busy={rowBusy(field)} aria-describedby={describedBy()}>
        <legend class="field-label">{field.decl.label}</legend>
        <Show when={field.dirty()}><ChangedMark fid={fid} /></Show>
        <div class="choices">
          <For each={choices()}>
            {(value) => {
              const key = optKey(value);
              const copy = fromSource() ? undefined : words(value);
              const part = optPart(value);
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
        <Show when={problem()}>{(p) => <span class="field-error" id={`${fid}-error`} data-item={`${id}#problems`}>{p()}</span>}</Show>
        <span class="field-hint row-hint" id={`${fid}-hint`}>
          <RowLines id={id} copy={props.copy as LinesCopy | undefined} state={stateKey()} />
        </span>
        <Show when={why()}>{(w) => <span class="field-hint row-why" id={`${fid}-why`} data-item={whyMark(field)}>{w()}</span>}</Show>
        <AtOnceLines field={field} fid={fid} />
      </fieldset>
    </Show>
  );
}

/** The card fallback drawer PageView calls for a page optionsFrom row not drawn as a select (item 142/158). */
export const CHOICE_CARDS_DRAWER: RowDrawer = (props: RowDrawerProps) =>
  ChoiceCardsRow({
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
