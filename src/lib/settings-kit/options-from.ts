/**
 * A choice's options taken from another setting's live value (item 142: Keyboard's keyboard.set picks a shared set
 * from keyboard.sets): plain-data helpers shared by the form (field options and problem), the choice row, R1's option
 * check and R2's generator. Pure, DOM-free.
 *
 * `optionsFrom: { setting, key, label }` names the source setting (an array of elements) and the element fields: an
 * option's key (and mark part) is `String(element[key])`, its label `String(element[label])`, and the value a pick
 * writes is `{ [key]: element[key], [label]: element[label] }` (Keyboard's `{ id, name }` set pick).
 */
import type { OptionsFrom } from "../../../shared/settings/declare";

type Fields = Record<string, unknown>;
const fieldsOf = (element: unknown): Fields | null => (element !== null && typeof element === "object" && !Array.isArray(element) ? (element as Fields) : null);

/** The option's key for one source element (or a written pick value): its `key` field as text. */
export const optionsFromKey = (of: OptionsFrom, element: unknown): string => {
  const f = fieldsOf(element);
  return String(f ? f[of.key] : (element ?? ""));
};

/** The option's label for one source element (or a written pick value): its `label` field as text. */
export const optionsFromLabel = (of: OptionsFrom, element: unknown): string => {
  const f = fieldsOf(element);
  return String(f ? f[of.label] : (element ?? ""));
};

/** The value a pick of one source element writes: the element's `{ [key], [label] }` pick (Keyboard's `{ id, name }`). */
export const optionsFromValue = (of: OptionsFrom, element: unknown): unknown => {
  const f = fieldsOf(element);
  if (!f) return element;
  return { [of.key]: f[of.key], [of.label]: f[of.label] };
};

/** The elements of a source setting's live value: its array, or none while it isn't an array. */
export const optionsFromElements = (source: unknown): readonly unknown[] => (Array.isArray(source) ? source : []);

/** The field's one sentence for a value that isn't one of its source's options (the server refuses in these words too). */
export const optionsFromProblem = (decl: { readonly label: string }): string => `${decl.label} must be one of the listed options.`;
