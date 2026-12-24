// A DOM mount fixture for item 169: the kit's ModelRow over decisions.fallback with the select none and a literal
// seed (Decisions' master fallbackOn(true) = { backend: "claude-code", model: "", effort: "" }).
import type { FormBinding } from "../../shared/settings-kit";
import { ModelRow } from "../components/form/model-row";

export function FallbackRow(props: { form: FormBinding<any> }) {
  return (
    <ModelRow
      field={props.form.field("decisions.fallback" as never) as never}
      copy={{ picker: "worker", none: { form: "select", none: { label: "None" }, some: { label: "A model" }, seed: { backend: "claude-code" } } } as never}
    />
  );
}
