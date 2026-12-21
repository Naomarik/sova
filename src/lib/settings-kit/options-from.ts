/**
 * A choice's options taken from another setting's live value (item 142: Keyboard's keyboard.set picks a shared set
 * from keyboard.sets). The pure helpers a screen's form hands over as its `optionsFrom` model (`optionsFromField`,
 * FormSpec.optionsFrom, item 147: so the shared page chunk carries none of this), plus the key/label helpers the
 * choice-select drawer and R1/R2 read. DOM-free.
 *
 * `optionsFrom: { setting, key, label }` names the source setting (an array of elements) and the element fields: an
 * option's key is `String(element[key])` (its mark part), its label `String(element[label])`, and the value a pick
 * writes is `{ [key]: element[key], [label]: element[label] }` (Keyboard's `{ id, name }` set pick).
 */
import type { FormOptionsFrom } from "../../../shared/settings-kit";
import type { OptionsFrom } from "../../../shared/settings/declare";
import { same } from "./form";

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
  return f ? { [of.key]: f[of.key], [of.label]: f[of.label] } : element;
};

/** The elements of a source setting's live value: its array, or none while it isn't an array. */
export const optionsFromElements = (source: unknown): readonly unknown[] => (Array.isArray(source) ? source : []);

/** The field's one sentence for a value that isn't one of its source's options (the server refuses in these words too). */
export const optionsFromProblem = (decl: { readonly label: string }): string => `${decl.label} must be one of the listed options.`;

/**
 * The form's `optionsFrom` model (item 147): hand it as `optionsFrom: optionsFromField` on a FormSpec whose settings
 * include an `optionsFrom` choice (Keyboard's form). `options` projects the source's live array to written picks;
 * `problem` answers the field's sentence for a value outside them (a setting whose default is none allows null).
 */
export const optionsFromField: FormOptionsFrom = {
  options: (of, source) => optionsFromElements(source).map((el) => optionsFromValue(of, el)),
  problem: (decl, value, options) => (value === null && decl.default === null) || options.some((o) => same(o, value)) ? null : optionsFromProblem(decl),
};
