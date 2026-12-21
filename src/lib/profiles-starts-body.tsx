// Settings → Profiles' "When a Chat Starts" tab body (PRF-068): loaded after the tab's click (profiles-lazy.ts).
// The form's own bindings: every row is a kit row over a part of profiles.yours.
import { For, Show, type JSX } from "solid-js";
import { GRANTABLE, LIMIT_KEYS, PROFILE_MINOR_MODES, REMOVABLE } from "../../shared/profiles";
import type { FormBinding, PartBinding, PartSpec } from "../../shared/settings-kit";
import { ChoiceSelectRow } from "../components/form/choice-select";
import { PartPickButton } from "../components/form/part-pick";
import { NumberRow, rowBusy, SwitchRow, TextRow } from "../components/form/rows";
import { SHARES_WORKERS } from "./profiles-parts";
import { draftOfForm, draftRowOf, currentRowOf, formIn, canEdit } from "./profiles-view";
import { plainStarts, rowsWithoutAddOns } from "./profiles-settings";
import {
  addonPart,
  firstMessagePart,
  grantPart,
  limitPart,
  modePart,
  noteProfileName,
  overseerPart,
  singletonPart,
  takesWorkers,
  toolPart,
} from "./profiles-starts-parts";

export function StartsView(props: { forms: readonly FormBinding<any>[] }): JSX.Element {
  const form = () => formIn(props.forms);
  const row = () => currentRowOf(form());
  const r = () => row();
  const key = () => r()?.key ?? "";
  const d = () => draftRowOf(form(), r());
  const starts = () => d()?.starts ?? plainStarts();
  const readOnly = () => !canEdit(r()) || r()?.group === "project";
  const projectReadOnly = () => r()?.group === "project";
  const part = <P,>(spec: (key: string) => PartSpec<any, P>): PartBinding<P> => form().part("profiles.yours" as never, spec(key()) as never) as unknown as PartBinding<P>;
  noteProfileName(key(), d()?.name ?? "");
  return (
    <Show when={form().loaded()}>
      <div class="profiles-starts" data-item="profiles.yours" aria-busy={rowBusy(form().field("profiles.yours" as never) as never)}>
        <span class="visually-hidden field-label">Your profiles</span>
        <p class="profile-muted" data-item="profiles.yours#starts-intro">
          Mode and add-ons are where a chat begins; you can still change them in its mode menu. Tools and powers lock at the first message.
        </p>
        <Show when={projectReadOnly()}>
          <p class="field-hint" data-item="profiles.list#project-read-only">
            Every control here is read-only on a project's profile.
          </p>
        </Show>
        <Show when={r() && d()}>
          <fieldset class="profiles-starts-group" disabled={readOnly()}>
            <ChoiceSelectRow
              field={part((k) => modePart(k)) as never}
              copy={{ as: "select", choices: { "": { label: "This computer's default" }, normal: { label: "Normal" }, delegate: { label: "Delegate" } } } as never}
            />
          </fieldset>
          <fieldset class="profiles-starts-group" disabled={readOnly()}>
            <legend class="field-label">Add-ons</legend>
            <div class="profiles-starts-checks">
              <For each={PROFILE_MINOR_MODES}>{(m) => <SwitchRow field={part((k) => addonPart(k, m))} copy={{ form: "checkbox" }} />}</For>
            </div>
            <Show
              when={starts().minorModes !== undefined}
              fallback={<p class="field-hint">Not set: a chat starts with this computer's default add-ons.</p>}
            >
              <div data-item="profiles.yours#default-add-ons">
                <Show when={!readOnly()}>
                  <PartPickButton
                    field={form().field("profiles.yours" as never) as never}
                    part="use-default-add-ons"
                    value={{ rows: rowsWithoutAddOns(draftOfForm(form()).rows, key()) } as never}
                    label="Use Default Add-Ons"
                  />
                </Show>
              </div>
            </Show>
          </fieldset>
          <fieldset class="profiles-starts-group" disabled={readOnly()}>
            <legend class="field-label">Tools</legend>
            <div class="profiles-starts-checks">
              <For each={REMOVABLE}>
                {(cap) => (
                  <fieldset disabled={cap === "workers" && takesWorkers(starts().remove)}>
                    <SwitchRow
                      field={part((k) => toolPart(k, cap))}
                      copy={cap === "workers" && takesWorkers(starts().remove) ? { hint: SHARES_WORKERS } : undefined}
                    />
                  </fieldset>
                )}
              </For>
            </div>
            <Show when={takesWorkers(starts().remove)}>
              <p class="field-hint">{SHARES_WORKERS}</p>
            </Show>
          </fieldset>
          <fieldset class="profiles-starts-group" disabled={readOnly()}>
            <legend class="field-label">Session powers</legend>
            <div class="profiles-starts-checks">
              <For each={GRANTABLE}>{(g) => <SwitchRow field={part((k) => grantPart(k, g))} />}</For>
            </div>
            <Show when={starts().grant.length > 0}>
              <div class="settings-team-numbers profiles-limits">
                <For each={LIMIT_KEYS}>{(k) => <NumberRow field={part((kk) => limitPart(kk, k))} />}</For>
              </div>
            </Show>
          </fieldset>
          <SwitchRow field={part((k) => singletonPart(k))} copy={{ hint: "Only one chat on this profile runs at once." }} />
          <TextRow field={part((k) => firstMessagePart(k))} copy={{ hint: "Sent as the chat's first message when it starts on this profile." }} />
          <SwitchRow field={part((k) => overseerPart(k))} />
        </Show>
      </div>
    </Show>
  );
}
