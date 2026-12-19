// A screen module for R1 over composites (src/lib/settings-kit-r1-rules.test.ts): forms whose settings are all
// composites, drawn by bespoke editors through their parts (FormBinding.part), as Extensions and Notifications will be.
// Each editor draws a kit row per part (`<id>#<key>`: busy, Changed, problems and failed on the part's row), inside
// an editor root marked `<id>` that says the form's check under `<id>#problems`. The tests make the other way R1
// accepts (the root alone saying it all, its controls carrying no part mark) from this one's render.
import { Show } from "solid-js";
import type { EditorProps, FormBinding } from "../../../shared/settings-kit";
import { NumberRow, SwitchRow, TextRow } from "../../components/form/rows";
import { BROWSER_PART, GW, PORT_PART, TRUST, URL_PART } from "./r1-composite-specs.test.helper";

export { COMPOSITE_WORDS } from "./r1-composite-specs.test.helper";

/** The editor's form: no editor prop reaches `part` yet, so the fixture reads it off the field's form. */
const formOf = (fields: EditorProps<any>["fields"], id: string): FormBinding<any> => fields[id]!.form as unknown as FormBinding<any>;

/** The form's check, once every part passes its own rule: "{label}: {sentence}". */
const checkLine = (form: FormBinding<any>, id: string) => (
  <Show when={form.loaded() && form.field(id as never).problem() === null && form.problem()}>
    {(p) => (
      <span class="field-error" data-item={`${id}#problems`}>
        {p()}
      </span>
    )}
  </Show>
);

function GatewayRows(props: EditorProps<any>) {
  const form = formOf(props.fields, GW);
  const url = form.part(GW as never, URL_PART as never);
  const port = form.part(GW as never, PORT_PART as never);
  return (
    <div class="editor" data-item={GW}>
      <TextRow field={url as never} />
      <NumberRow field={port as never} />
      {checkLine(form, GW)}
    </div>
  );
}

function TrustRows(props: EditorProps<any>) {
  const browser = formOf(props.fields, TRUST).part(TRUST as never, BROWSER_PART as never);
  return (
    <div class="editor" data-item={TRUST}>
      <SwitchRow field={browser as never} />
    </div>
  );
}

export const COMPOSITE_EDITORS = {
  "trust-rows": TrustRows,
  "gateway-rows": GatewayRows,
};
