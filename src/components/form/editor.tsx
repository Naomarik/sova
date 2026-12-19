/**
 * Settings kit G3: the Editor host. A page's `editor` item names a bespoke editor over some declared
 * settings; the screen supplies the drawing (keyed by `item.editor`), and this host hands it
 * `EditorProps`: one field binding per setting the item names, from the page's FormBinding, its form's
 * `part` (so an editor binds a composite's parts through the same form), plus the page's words for it
 * (`item.copy`). An editor changes a value only through its fields' `input`/`pick`
 * (or a kit row given one of them), so its save, its problems and its proof are the form's. A page
 * item's `addresses` are the frame's to bring into view, never the editor's.
 */
import type { JSX } from "solid-js";
import type { EditorProps, FormBinding, SettingOnlyId } from "../../../shared/settings-kit";

/** One bespoke editor's drawing: EditorProps in, the editor's JSX out. */
export type EditorDraw<Ids extends SettingOnlyId> = (props: EditorProps<Ids>) => JSX.Element;

/** The host: builds `fields` from the form for the item's settings and draws the named editor. */
export function Editor<const Ids extends readonly SettingOnlyId[]>(props: {
  item: { editor: string; settings: Ids; copy?: Readonly<Record<string, string>> };
  form: FormBinding;
  editors: Readonly<Record<string, EditorDraw<Ids[number]>>>;
}): JSX.Element {
  const draw = props.editors[props.item.editor];
  if (!draw) throw new Error(`settings kit: no editor "${props.item.editor}" on this screen`);
  const fields = Object.fromEntries(props.item.settings.map((id) => [id, props.form.field(id)])) as unknown as EditorProps<Ids[number]>["fields"];
  const part: EditorProps<Ids[number]>["part"] = (id, spec) => props.form.part(id, spec);
  const copy = props.item.copy;
  return draw({ fields, part, ...(copy ? { copy } : {}) });
}
