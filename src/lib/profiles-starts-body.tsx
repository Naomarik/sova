// Settings → Profiles' "When a Chat Starts" tab body (PRF-068): loaded after the tab's click (profiles-lazy.ts).
// The form's own bindings: every row is a kit row over a part of profiles.yours. A project's profile has no draft, so
// its rows only read: each label with its value.
import { For, Show, type JSX } from "solid-js";
import { CAPABILITY_LABEL, GRANTABLE, LIMIT_KEYS, LIMIT_LABEL, PROFILE_MINOR_MODES, REMOVABLE } from "../../shared/profiles";
import type { FormBinding, PartBinding, PartSpec } from "../../shared/settings-kit";
import { ChoiceSelectRow } from "../components/form/choice-select";
import { PartPickButton } from "../components/form/part-pick";
import { NumberRow, rowBusy, SwitchRow, TextRow } from "../components/form/rows";
import { SHARES_WORKERS } from "./profiles-parts";
import { draftOfForm, draftRowOf, currentRowOf, formIn, canEdit } from "./profiles-view";
import { plainStarts, rowsWithoutAddOns, startsOf, type Starts } from "./profiles-settings";
import {
  addonPart,
  firstMessagePart,
  grantPart,
  limitPart,
  MINOR_LABEL,
  modePart,
  noteProfileName,
  overseerPart,
  singletonPart,
  takesWorkers,
  toolPart,
} from "./profiles-starts-parts";

const MODES = { "": { label: "This computer's default" }, normal: { label: "Normal" }, delegate: { label: "Delegate" } } as const;
const ADD_ONS_NOT_SET = "Not set: a chat starts with this computer's default add-ons.";
const ONE_AT_A_TIME = "Only one chat on this profile runs at once.";
const FIRST_MESSAGE = "Sent as the chat's first message when it starts on this profile.";

/** What a project's profile starts a chat with: the same rows in the same order, read-only. */
function ReadOnlyStarts(props: { starts: Starts }): JSX.Element {
  const s = () => props.starts;
  const onOff = (on: boolean) => (on ? "On" : "Off");
  const row = (label: string, value: JSX.Element, hint?: string) => (
    <div class="form-row">
      <div class="form-row-text">
        <span class="form-row-label">{label}</span>
        <Show when={hint}>
          <span class="form-row-hint">{hint}</span>
        </Show>
      </div>
      <div class="form-row-control form-row-value">{value}</div>
    </div>
  );
  return (
    <>
      <div class="form-list">
        {row("Mode", MODES[(s().mode ?? "") as keyof typeof MODES]?.label ?? s().mode)}
        {row("Add-ons", s().minorModes === undefined ? "This computer's default" : s().minorModes!.map((m) => MINOR_LABEL[m]).join(", ") || "None")}
      </div>
      <div class="form-group">
        <h4 class="form-legend">Tools</h4>
        <div class="form-list">
          <For each={REMOVABLE}>{(cap) => row(CAPABILITY_LABEL[cap], onOff(!s().remove.includes(cap)))}</For>
        </div>
      </div>
      <div class="form-group">
        <h4 class="form-legend">Session powers</h4>
        <div class="form-list">
          <For each={GRANTABLE}>{(g) => row(CAPABILITY_LABEL[g], onOff(s().grant.includes(g)))}</For>
          <Show when={s().grant.length > 0}>
            <For each={LIMIT_KEYS}>{(k) => row(LIMIT_LABEL[k], String((s().limits as unknown as Record<string, unknown>)[k] ?? ""))}</For>
          </Show>
        </div>
      </div>
      <div class="form-list">
        {row("One at a time", onOff(s().singleton), ONE_AT_A_TIME)}
        {row("First message", s().firstMessage || "None", FIRST_MESSAGE)}
        {row("The Overseer may start it", onOff(s().overseerMayStart))}
      </div>
    </>
  );
}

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
      <div class="form-stack profiles-starts" data-item="profiles.yours" aria-busy={rowBusy(form().field("profiles.yours" as never) as never)}>
        <span class="visually-hidden field-label">Your profiles</span>
        <div class="profile-models-lead">
          <p class="field-hint" data-item="profiles.yours#starts-intro">
            Mode and add-ons are where a chat begins; you can still change them in its mode menu. Tools and powers lock at the first message.
          </p>
          <Show when={projectReadOnly()}>
            <p class="field-hint" data-item="profiles.list#project-read-only">
              Every control here is read-only on a project's profile.
            </p>
          </Show>
        </div>
        <Show when={projectReadOnly() && r()?.wire?.session}>{(session) => <ReadOnlyStarts starts={startsOf(session())} />}</Show>
        <Show when={r() && d()}>
          <div class="form-list">
            <ChoiceSelectRow field={part((k) => modePart(k)) as never} copy={{ as: "select", choices: MODES } as never} />
            <fieldset class="form-row profile-add-ons">
              <legend class="form-row-text">
                <span class="form-row-label">Add-ons</span>
                <Show when={starts().minorModes === undefined}>
                  <span class="form-row-hint">{ADD_ONS_NOT_SET}</span>
                </Show>
              </legend>
              <div class="form-row-control">
                <div class="form-checks">
                  <For each={PROFILE_MINOR_MODES}>{(m) => <SwitchRow field={part((k) => addonPart(k, m))} copy={{ form: "checkbox" }} />}</For>
                </div>
                <Show when={starts().minorModes !== undefined && !readOnly()}>
                  <div data-item="profiles.yours#default-add-ons">
                    <PartPickButton
                      field={form().field("profiles.yours" as never) as never}
                      part="use-default-add-ons"
                      value={{ rows: rowsWithoutAddOns(draftOfForm(form()).rows, key()) } as never}
                      label="Use Default Add-Ons"
                    />
                  </div>
                </Show>
              </div>
            </fieldset>
          </div>
          <fieldset class="form-group">
            <legend class="form-legend">Tools</legend>
            <div class="form-list">
              <For each={REMOVABLE}>
                {(cap) => {
                  const taken = () => cap === "workers" && takesWorkers(starts().remove);
                  return (
                    <fieldset class="profile-tool" disabled={taken()}>
                      <SwitchRow field={part((k) => toolPart(k, cap))} copy={taken() ? { hint: SHARES_WORKERS } : undefined} />
                    </fieldset>
                  );
                }}
              </For>
            </div>
          </fieldset>
          <fieldset class="form-group">
            <legend class="form-legend">Session powers</legend>
            <div class="form-list">
              <For each={GRANTABLE}>{(g) => <SwitchRow field={part((k) => grantPart(k, g))} />}</For>
              <Show when={starts().grant.length > 0}>
                <For each={LIMIT_KEYS}>{(k) => <NumberRow field={part((kk) => limitPart(kk, k))} />}</For>
              </Show>
            </div>
          </fieldset>
          <div class="form-list">
            <SwitchRow field={part((k) => singletonPart(k))} copy={{ hint: ONE_AT_A_TIME }} />
            <TextRow field={part((k) => firstMessagePart(k))} copy={{ hint: FIRST_MESSAGE, lines: { rows: 3 } }} />
            <SwitchRow field={part((k) => overseerPart(k))} />
          </div>
        </Show>
      </div>
    </Show>
  );
}
