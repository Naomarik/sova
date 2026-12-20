/**
 * Settings kit (items 24/144/147; split by item 158): the outside select path — a choice row drawn as a select with a
 * stored value outside the declared choices listed through the plain-data `outside`/`outsideHint` templates filled
 * from PageView's `values` prop, and placed among them by `outsideOrder: "numeric"`. Own drawer module so screens
 * without outside rows (Themes, Profiles, Keyboard) load none of it; pass CHOICE_OUTSIDE_DRAWER as rowDrawers.select.
 * Own module, never the shared page chunk.
 */
import type { JSX } from "solid-js";
import type { FieldBinding, OptionCopy, RowCopy, RowDrawer, RowDrawerProps, RowBinding } from "../../../shared/settings-kit";
import { fillTemplate } from "../../lib/settings-kit/action-state";
import { rowValue, keyOf } from "./rows";
import { ChoiceSelectSurface, type ChoiceSelectRowProps, type ChoiceSelectOption } from "./choice-select";
import { followField } from "./follow-field";

/** The select row with the outside path (item 24): declared choices plus a stored outside value, its label and hint. */
export function ChoiceOutsideRow<T>(props: ChoiceSelectRowProps<T>): JSX.Element {
  return followField(props, ChoiceOutsideRowFor);
}
function ChoiceOutsideRowFor<T>(props: ChoiceSelectRowProps<T>): JSX.Element {
  const field = props.field as FieldBinding<T>;
  const id = field.decl.id;
  if ((field.decl as { optionsFrom?: unknown }).optionsFrom !== undefined)
    throw new Error(`settings kit: ${id} is an optionsFrom row: pass CHOICE_OPTIONS_FROM_DRAWER as rowDrawers.select`);
  const c = props.copy as { as?: string; outside?: string; outsideHint?: string; outsideOrder?: string; choices?: Record<string, OptionCopy | undefined> } | undefined;
  if (c?.as !== "select") throw new Error(`settings kit: ${id} is a choice card row: pass CHOICE_CARDS_DRAWER as rowDrawers.select`);
  const words = (value: T): OptionCopy | undefined => c?.choices?.[keyOf(value)];
  const choices = (): readonly T[] => (field.decl.choices ?? []) as readonly T[];
  const isOutside = (): boolean => {
    const v = rowValue(field);
    return v !== undefined && !choices().some((x) => Object.is(x, v));
  };
  const filled = (template: string, what: string): string => fillTemplate(id, template, props.values?.(rowValue(field) as T), what);
  const outsideLabel = (): string => {
    if (c?.outside === undefined) throw new Error(`settings kit: ${id} has a stored value outside its choices: give copy.outside (its label)`);
    return filled(c.outside, "outside label");
  };
  const options = (): ChoiceSelectOption[] => {
    const out: ChoiceSelectOption[] = choices().map((value) => ({
      key: keyOf(value),
      mark: `${id}#${words(value)?.part ?? keyOf(value)}`,
      label: words(value)?.label ?? keyOf(value),
      selected: Object.is(rowValue(field), value),
    }));
    if (isOutside()) out.push({ key: keyOf(rowValue(field)), mark: `${id}#outside`, label: outsideLabel(), selected: true });
    if (c?.outsideOrder !== "numeric") return out;
    const n = (key: string): number => {
      const value = Number(key);
      return Number.isFinite(value) ? value : Infinity;
    };
    return out.sort((a, b) => n(a.key) - n(b.key));
  };
  const chosenHint = (): string | undefined => {
    if (isOutside()) {
      if (c?.outsideHint === undefined) return undefined;
      return filled(c.outsideHint, "outside hint");
    }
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

/** The outside select drawer PageView calls for a page select row whose copy has outside templates/order (item 24/144). */
export const CHOICE_OUTSIDE_DRAWER: RowDrawer = (props: RowDrawerProps) =>
  ChoiceOutsideRow({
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
