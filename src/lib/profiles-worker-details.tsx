// Settings → Profiles' open-row worker details (Delegate routes, team roles, Spec writer and Reviewer): loaded after a
// role row's toggle (profiles-lazy.ts). The worker rows are the kit's ModelRow over the profile's helper parts.
import { Show, type JSX } from "solid-js";
import type { WorkerChoice } from "../../shared/protocol";
import type { FormBinding, PartBinding, PartSpec } from "../../shared/settings-kit";
import { TEAM_NUMBERS } from "../../shared/subagent-limits";
import { ModelRow } from "../components/form/model-row";
import { PartPickButton } from "../components/form/part-pick";
import { NumberRow, SwitchRow, TextRow } from "../components/form/rows";
import { slotIssue } from "./delegate-form";
import { libraryOf, type DelegateRouteKey } from "./profiles-parts";
import { libraryWithoutTeams } from "./profiles-settings";
import { draftOfForm, localOff, readingBy } from "./profiles-view";
import { profilesDelegateSettingsNow, profilesOpenRowsNow, profilesOptionsNow } from "./profiles-state";
import {
  delegateFallbackPart,
  delegatePrimaryPart,
  reviewerFallbackPart,
  reviewerOnPart,
  reviewerPrimaryPart,
  specFallbackPart,
  specOnPart,
  specPrimaryPart,
  teamFallbackPart,
  teamInstructionsPart,
  teamNumberPart,
  teamPausePart,
  teamPrimaryPart,
  teamRolePart,
} from "./profiles-worker-parts";

export type WorkerDetailsProps =
  | { kind: "delegate"; form: FormBinding<any>; lib: string; route: DelegateRouteKey; label: string; readOnly: boolean }
  | { kind: "team"; form: FormBinding<any>; lib: string; role: "coordinator" | "monitor"; label: string; readOnly: boolean }
  | { kind: "review"; form: FormBinding<any>; lib: string; id: "spec" | "reviewer"; readOnly: boolean };

function WorkerRow(props: { field: PartBinding<WorkerChoice | null>; form: FormBinding<any>; label?: string; fallback?: boolean; other?: WorkerChoice | null }) {
  const info = () => profilesDelegateSettingsNow();
  const choice = () => props.field.value() ?? null;
  const issue = () =>
    info() && choice()
      ? slotIssue(info()!, profilesOptionsNow(), choice() as never, (props.other ?? null) as never, props.fallback ? "fallback" : "primary", "Delegate", true, "asks")
      : null;
  return (
    <div class="profile-worker-row" data-item={props.field.decl.id}>
      <Show when={props.label}>
        <span class="profile-worker-slot" data-item={props.label === "Primary" || props.label === "Fallback" ? "profiles.helpers#row-labels" : undefined}>
          {props.label}
        </span>
      </Show>
      <ModelRow field={props.field as never} copy={{ picker: "worker" }} />
      <Show when={issue()}>
        {(i) => (
          <p class={`settings-delegate-issue settings-delegate-issue-${i().tone}`} data-item="profiles.helpers#row-problems">
            {i().text}
          </p>
        )}
      </Show>
    </div>
  );
}

export function WorkerDetails(props: WorkerDetailsProps): JSX.Element {
  const form = () => props.form;
  const h = () => libraryOf(form().field("profiles.helpers" as never).value())[props.lib];
  const part = <P,>(spec: (lib: string) => PartSpec<any, P>): PartBinding<P> => form().part("profiles.helpers" as never, spec(props.lib) as never) as unknown as PartBinding<P>;
  const fallbackAction = (primary: () => WorkerChoice, fallback: WorkerChoice | null, set: (c: { primary: WorkerChoice; fallback: WorkerChoice | null }) => void) => (
    <Show when={!props.readOnly}>
      <button
        type="button"
        class="button button-sm button-ghost"
        data-item="profiles.helpers#fallback"
        {...localOff(form())}
        aria-describedby={readingBy(form())}
        onClick={() => {
          if (form().saving()) return;
          set({ primary: primary(), fallback: fallback ? null : { backend: primary().backend, model: "", effort: "" } });
        }}
      >
        {fallback ? "Remove Fallback" : "Add Fallback"}
      </button>
    </Show>
  );
  if (props.kind === "delegate") {
    const route = () => h()?.delegate[props.route] as { primary: WorkerChoice; fallback: WorkerChoice | null } | undefined;
    return (
      <Show when={route()}>
        {(rt) => (
          <div class="profile-model-more">
            <WorkerRow field={part((l) => delegatePrimaryPart(l, props.route)) as never} form={form()} label={rt().fallback ? "Primary" : props.label} />
            <Show when={rt().fallback}>
              <WorkerRow field={part((l) => delegateFallbackPart(l, props.route)) as never} form={form()} label="Fallback" fallback other={rt().primary} />
            </Show>
            {fallbackAction(
              () => rt().primary,
              rt().fallback,
              (c) => {
                form().part("profiles.helpers" as never, delegatePrimaryPart(props.lib, props.route) as never).pick(c.primary as never);
                form().part("profiles.helpers" as never, delegateFallbackPart(props.lib, props.route) as never).pick((c.fallback ?? null) as never);
              },
            )}
          </div>
        )}
      </Show>
    );
  }
  if (props.kind === "team") {
    const teams = () => h()?.teams;
    return (
      <Show when={teams()}>
        {(t) => (
          <div class="profile-model-more">
            <WorkerRow field={part((l) => teamPrimaryPart(l, props.role)) as never} form={form()} label={props.label} />
            <Show when={t()[props.role].fallback}>
              <WorkerRow field={part((l) => teamFallbackPart(l, props.role)) as never} form={form()} label="Fallback" fallback />
            </Show>
            <Show when={props.role === "monitor"}>
              <div class="subagent-editor-sub">
                <div class="settings-team-numbers">
                  <NumberRow field={part((l) => teamNumberPart(l, "contextPct")) as never} copy={{ hint: TEAM_NUMBERS.contextPct.hint }} />
                  <NumberRow field={part((l) => teamNumberPart(l, "everyMinutes")) as never} copy={{ hint: TEAM_NUMBERS.everyMinutes.hint }} />
                </div>
                <SwitchRow field={part((l) => teamPausePart(l)) as never} />
                <Show when={teams()!.monitor.usage.enabled}>
                  <div class="settings-team-numbers">
                    <NumberRow field={part((l) => teamNumberPart(l, "pausePct")) as never} copy={{ hint: TEAM_NUMBERS.pausePct.hint }} />
                    <NumberRow field={part((l) => teamNumberPart(l, "resumeMarginMinutes")) as never} copy={{ hint: TEAM_NUMBERS.resumeMarginMinutes.hint }} />
                  </div>
                </Show>
              </div>
            </Show>
            <Show when={props.role === "coordinator"}>
              <div class="subagent-editor-sub">
                <span class="subagent-editor-route-name">Handover</span>
                <div class="settings-team-numbers">
                  <NumberRow field={part((l) => teamNumberPart(l, "retireTimeoutMinutes")) as never} copy={{ hint: TEAM_NUMBERS.retireTimeoutMinutes.hint }} />
                </div>
              </div>
            </Show>
            <details class="overseer-fold subagent-editor-instructions" open={profilesOpenRowsNow().includes(`fold-${props.role}`)}>
              <summary class="overseer-fold-summary">
                <span class="overseer-fold-label">Instructions</span>
                <span class="overseer-fold-meta">
                  {t()[props.role].role || "No role name"} · {t()[props.role].instructions.trim() ? "extra instructions set" : "no extra instructions"}
                </span>
              </summary>
              <div class="overseer-fold-body">
                <TextRow field={part((l) => teamRolePart(l, props.role)) as never} />
                <TextRow field={part((l) => teamInstructionsPart(l, props.role)) as never} copy={{ hint: `Added to the ${props.role}'s standing instructions in every new team.` }} />
              </div>
            </details>
            <Show when={!props.readOnly}>
              <div class="button-row">
                <PartPickButton
                  field={form().field("profiles.helpers" as never) as never}
                  part="use-default-model"
                  value={{ library: libraryWithoutTeams(draftOfForm(form()).library, props.lib) } as never}
                  label="Use Default Model"
                />
              </div>
            </Show>
          </div>
        )}
      </Show>
    );
  }
  const on = () => !!(props.id === "spec" ? h()?.specWriter : h()?.reviewer);
  const fallback = () => (props.id === "spec" ? h()?.specWriter?.fallback : h()?.reviewer?.fallback) ?? null;
  return (
    <div class="profile-model-more">
      <SwitchRow field={part((l) => (props.id === "spec" ? specOnPart(l) : reviewerOnPart(l))) as never} />
      <Show when={on()} fallback={<p class="field-hint">{props.id === "spec" ? "The session writes the spec itself." : "No review."}</p>}>
        <p class="field-hint settings-delegate-desc">
          {props.id === "spec"
            ? "Without a fallback, the session writes the spec itself when the writer can't run."
            : "Without a fallback, the review is recorded incomplete when the reviewer can't run."}
        </p>
        <WorkerRow field={part((l) => (props.id === "spec" ? specPrimaryPart(l) : reviewerPrimaryPart(l))) as never} form={form()} label={props.id === "spec" ? "Spec writer" : "Reviewer"} />
        <Show when={fallback()}>
          <WorkerRow field={part((l) => (props.id === "spec" ? specFallbackPart(l) : reviewerFallbackPart(l))) as never} form={form()} label="Fallback" fallback />
        </Show>
        {fallbackAction(
          () => (props.id === "spec" ? h()!.specWriter!.primary : h()!.reviewer!.primary) as WorkerChoice,
          fallback() as WorkerChoice | null,
          (c) => {
            const primary = props.id === "spec" ? specPrimaryPart(props.lib) : reviewerPrimaryPart(props.lib);
            const fb = props.id === "spec" ? specFallbackPart(props.lib) : reviewerFallbackPart(props.lib);
            form().part("profiles.helpers" as never, primary as never).pick(c.primary as never);
            form().part("profiles.helpers" as never, fb as never).pick((c.fallback ?? null) as never);
          },
        )}
      </Show>
    </div>
  );
}
