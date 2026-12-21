// Item 104(b): a screen's G3 editor drawing its buttons through the kit's ButtonRow over its declared action (the way
// Decisions, Overseer and Models clear item 83's raw-button scan). Test fixture only: compiled with Solid's SSR build.
import type { ActionBinding, FieldBinding } from "../../../shared/settings-kit";
import { ButtonRow } from "../../components/form/button-row";
import { SwitchRow } from "../../components/form/rows";

export function EditorWithButton(props: { id: string; action: ActionBinding; field: FieldBinding<any> }) {
  return (
    <fieldset class="editor" data-item={props.id}>
      <legend>Edit</legend>
      <SwitchRow field={props.field} />
      <ButtonRow action={props.action} />
    </fieldset>
  );
}
