// A DOM mount fixture for item 167: the kit's CompositeEditButton whose stage may answer a promise (a screen's
// stage module loading first), so a test can hold a press open and read the button's busy state.
import type { FieldBinding } from "../../shared/settings-kit";
import { CompositeEditButton } from "../components/form/composite-edit";

export function EditButton(props: {
  field: FieldBinding<unknown>;
  part: string;
  stage: (whole: Readonly<Record<string, unknown>>, values: Readonly<Record<string, string>>) =>
    | Readonly<Record<string, unknown>>
    | Promise<Readonly<Record<string, unknown>>>;
}) {
  return <CompositeEditButton field={props.field} part={props.part} stage={props.stage} />;
}
