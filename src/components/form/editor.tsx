/**
 * Settings kit G3: the Editor host. A page's `editor` item names a bespoke editor over some declared
 * settings; the screen supplies the drawing (keyed by `item.editor`), and this host hands it
 * `EditorProps`: one field binding per setting the item names, from the screen form holding it, its
 * form's `part` (so an editor binds a composite's parts through the same form), plus the page's words
 * for it (`item.copy`). An editor's settings may span several of the screen's forms (item 98): each
 * field is its form's, and `part(id, …)` calls the form that holds id, so each form still saves,
 * fails and reverts on its own (the footer counts both). An editor changes a value only through its
 * fields' `input`/`pick` (or a kit row given one of them), so its save, its problems and its proof
 * are the form's. A page item's `addresses` are the frame's to bring into view, never the editor's.
 */
import { Show, type JSX } from "solid-js";
import type { EditorCopy, EditorProps, FormBinding, OfferRead, SettingOnlyId } from "../../../shared/settings-kit";
import { UncheckedBanner } from "./rows";

/** One bespoke editor's drawing: EditorProps in, the editor's JSX out. */
export type EditorDraw<Ids extends SettingOnlyId> = (props: EditorProps<Ids>) => JSX.Element;

/** The host: builds `fields` from the screen forms that hold the item's settings and draws the named editor. */
export function Editor<const Ids extends readonly SettingOnlyId[]>(props: {
  item: { editor: string; settings: Ids; copy?: EditorCopy };
  forms: readonly FormBinding[];
  editors: Readonly<Record<string, EditorDraw<Ids[number]>>>;
  /** The screen's live offer read (item 107, contract change 13): handed to the editor and its unchecked banner. */
  offer?: OfferRead;
}): JSX.Element {
  const draw = props.editors[props.item.editor];
  if (!draw) throw new Error(`settings kit: no editor "${props.item.editor}" on this screen`);
  const formOf = (id: SettingOnlyId): FormBinding => {
    const form = props.forms.find((f) => (f.spec.settings as readonly string[]).includes(id));
    if (!form) throw new Error(`settings kit: the editor ${props.item.editor}'s setting ${id} is in none of the screen's forms`);
    return form;
  };
  const fields = Object.fromEntries(props.item.settings.map((id) => [id, formOf(id).field(id)])) as unknown as EditorProps<Ids[number]>["fields"];
  const part: EditorProps<Ids[number]>["part"] = (id, spec) => formOf(id).part(id, spec);
  const copy = props.item.copy;
  const unchecked = copy?.unchecked;
  const bannerId = props.item.settings[0];
  // The mark element wraps everything an editor draws (and its own unchecked banner): R1 checks its actions and facts
  // against this region (items 99, 107).
  return (
    <div class="editor-host" data-editor={props.item.editor}>
      {draw({ fields, part, ...(copy ? { copy } : {}), ...(props.offer ? { offer: props.offer } : {}) })}
      <Show when={unchecked && bannerId !== undefined && props.offer?.failed() === true}>
        <UncheckedBanner id={bannerId!} copy={unchecked!} failed retry={props.offer?.retry} />
      </Show>
    </div>
  );
}
