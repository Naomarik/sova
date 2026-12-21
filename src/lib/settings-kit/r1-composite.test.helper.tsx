// A screen module for R1 over composites (src/lib/settings-kit-r1-rules.test.ts): forms whose settings are all
// composites, drawn by bespoke editors through their parts (FormBinding.part), as Extensions and Notifications will be.
// Each editor draws a kit row per part (`<id>#<key>`: busy, Changed, problems and failed on the part's row), inside
// an editor root marked `<id>` that says the form's check under `<id>#problems`. The tests make the other way R1
// accepts (the root alone saying it all, its controls carrying no part mark) from this one's render.
import { createSignal, For, Show } from "solid-js";
import type { EditorProps, FieldBinding, PartSpec } from "../../../shared/settings-kit";
import type { R1States } from "./r1.test.helper";
import { NumberRow, SwitchRow, TextRow } from "../../components/form/rows";
import { BROWSER_PART, GW, PORT_PART, TRUST, URL_PART } from "./r1-composite-specs.test.helper";

export { COMPOSITE_WORDS } from "./r1-composite-specs.test.helper";

/** The form's check, once every part passes its own rule: "{label}: {sentence}". */
const checkLine = (field: FieldBinding<any>, id: string) => (
  <Show when={field.form.loaded() && field.problem() === null && field.form.problem()}>
    {(p) => (
      <span class="field-error" data-item={`${id}#problems`}>
        {p()}
      </span>
    )}
  </Show>
);

function GatewayRows(props: EditorProps<any>) {
  const url = props.part(GW as never, URL_PART as never);
  const port = props.part(GW as never, PORT_PART as never);
  return (
    <fieldset class="editor" data-item={GW}>
      <legend>Gateway on this host</legend>
      <TextRow field={url as never} />
      <NumberRow field={port as never} />
      {checkLine(props.fields[GW]!, GW)}
    </fieldset>
  );
}

function TrustRows(props: EditorProps<any>) {
  const browser = props.part(TRUST as never, BROWSER_PART as never);
  return (
    <fieldset class="editor" data-item={TRUST}>
      <legend>Let it link computers without asking</legend>
      <SwitchRow field={browser as never} />
    </fieldset>
  );
}

/**
 * A list composite's editor (Extensions' installed list): one row per item the screen lists, none by default. Its
 * items come from what the screen shows (here a signal the named state below sets), never from the composite's value.
 */
const [listed, setListed] = createSignal<readonly string[]>([]);
const itemParts = new Map<string, PartSpec<Record<string, unknown>, boolean>>();
const itemPart = (name: string) => {
  if (!itemParts.has(name)) itemParts.set(name, { key: name, label: name, kind: "switch" });
  return itemParts.get(name)!;
};

function TrustList(props: EditorProps<any>) {
  return (
    <fieldset class="editor" data-item={TRUST}>
      <legend>Let it link computers without asking</legend>
      <For each={listed()}>{(name) => <SwitchRow field={props.part(TRUST as never, itemPart(name) as never) as never} />}</For>
    </fieldset>
  );
}

/** The list's named state: one extension listed, so its editor draws its row (R1Parts.primeFrom names it). */
export const COMPOSITE_STATES: R1States = {
  "trust#listed": {
    shows: [],
    enter: () => {
      setListed(["browser"]);
      return {};
    },
  },
};

export const COMPOSITE_EDITORS = {
  "trust-list": TrustList,
  "trust-rows": TrustRows,
  "gateway-rows": GatewayRows,
};
