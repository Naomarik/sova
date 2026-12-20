/**
 * Settings kit (item 142/147; split by item 158): the optionsFrom select path — a choice whose options come from
 * another setting's live value (`decl.optionsFrom`, Keyboard's set pick), drawn as a native select with the source
 * elements' keys and labels and the chosen pick written through field.pick. Own drawer module so screens without an
 * optionsFrom row load none of it; pass CHOICE_OPTIONS_FROM_DRAWER as rowDrawers.select (an optionsFrom row drawn as
 * cards uses CHOICE_CARDS_DRAWER in choice-cards.tsx). Own module, never the shared page chunk.
 */
import type { JSX } from "solid-js";
import type { FieldBinding, RowDrawer, RowDrawerProps, RowBinding } from "../../../shared/settings-kit";
import { optionsFromKey, optionsFromLabel } from "../../lib/settings-kit/options-from";
import { rowValue } from "./rows";
import { ChoiceSelectSurface, type ChoiceSelectRowProps, type ChoiceSelectOption } from "./choice-select";
import { followField } from "./follow-field";

type SourceOf = { readonly setting: string; readonly key: string; readonly label: string };

/** The optionsFrom choice row drawn as a select (item 142): options from the source setting's live value. */
export function ChoiceOptionsFromRow<T>(props: ChoiceSelectRowProps<T>): JSX.Element {
  return followField(props, ChoiceOptionsFromRowFor);
}
function ChoiceOptionsFromRowFor<T>(props: ChoiceSelectRowProps<T>): JSX.Element {
  const field = props.field as FieldBinding<T>;
  const id = field.decl.id;
  const of = (): SourceOf | undefined => (field.decl as { optionsFrom?: SourceOf }).optionsFrom;
  if (of() === undefined) throw new Error(`settings kit: ${id} is not an optionsFrom row: pass CHOICE_SELECT_DRAWER as rowDrawers.select`);
  if ((props.copy as { as?: string } | undefined)?.as !== "select")
    throw new Error(`settings kit: ${id} is an optionsFrom row drawn as cards: pass CHOICE_CARDS_DRAWER as rowDrawers.select`);
  const options = (): ChoiceSelectOption[] => {
    const src = of()!;
    const v = rowValue(field);
    return (field.options() as readonly T[]).map((value) => {
      const key = optionsFromKey(src, value);
      return {
        key,
        mark: `${id}#${key}`,
        label: optionsFromLabel(src, value),
        selected: v !== undefined && v !== null && optionsFromKey(src, v as T) === key,
      };
    });
  };
  return ChoiceSelectSurface({
    field: props.field,
    copy: props.copy,
    options,
    onPick: (key) => {
      const src = of()!;
      const next = (field.options() as readonly T[]).find((value) => optionsFromKey(src, value) === key);
      if (next !== undefined) field.pick(next);
    },
    hint: () => undefined,
  });
}

/** The optionsFrom select drawer PageView calls for a page select row whose setting declares optionsFrom (item 142). */
export const CHOICE_OPTIONS_FROM_DRAWER: RowDrawer = (props: RowDrawerProps) =>
  ChoiceOptionsFromRow({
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
