// Settings → Profiles' open-row worker details (Delegate routes, team roles, Spec writer and Reviewer): loaded after a
// role row's toggle (profiles-lazy.ts). The worker rows are the kit's ModelWorkerRow (model-worker.tsx) over the profile's helper parts.
import { Show, type JSX } from "solid-js";
import type { WorkerChoice } from "../../shared/protocol";
import type { FormBinding, PartBinding, PartSpec } from "../../shared/settings-kit";
import { TEAM_NUMBERS } from "../../shared/subagent-limits";
import { ModelWorkerRow } from "../components/form/model-worker";
import { followField } from "../components/form/follow-field";
import { CompositeEditButton } from "../components/form/composite-edit";
import { PartPickButton } from "../components/form/part-pick";
import { NumberRow, SwitchRow, TextRow } from "../components/form/rows";
import { slotIssue } from "./delegate-form";
import { libraryOf, type DelegateRouteKey } from "./profiles-parts";
import { libraryWithoutTeams } from "./profiles-settings";
import { fallbackStage } from "./profiles-fallback";
import { draftOfForm } from "./profiles-view";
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

type UncheckedCopy = { title: string; body: string; retry: string };
type WorkerDetailsBase = { form: FormBinding<any>; lib: string; readOnly: boolean; unchecked?: UncheckedCopy };
export type WorkerDetailsProps = WorkerDetailsBase &
  (
    | { kind: "delegate"; route: DelegateRouteKey; label: string }
    | { kind: "team"; teamRole: "coordinator" | "monitor"; label: string }
    | { kind: "review"; id: "spec" | "reviewer" }
  );

function WorkerRow(props: { field: PartBinding<WorkerChoice | null>; form: FormBinding<any>; label?: string; fallback?: boolean; other?: WorkerChoice | null; unchecked?: UncheckedCopy }) {
  return followField(props, (p) => {
    const info = () => profilesDelegateSettingsNow();
    const choice = () => p.field.value() ?? null;
    const issue = () =>
      info() && choice()
        ? slotIssue(info()!, profilesOptionsNow(), choice() as never, (p.other ?? null) as never, p.fallback ? "fallback" : "primary", "Delegate", true, "asks")
        : null;
    return (
      <div class="profile-worker-row" data-item={p.field.decl.id}>
        <Show when={p.label}>
          <span class="profile-worker-slot" data-item={p.label === "Primary" || p.label === "Fallback" ? "profiles.helpers#row-labels" : undefined}>
            {p.label}
          </span>
        </Show>
        <ModelWorkerRow field={p.field as never} copy={{ picker: "worker", ...(p.unchecked ? { unchecked: p.unchecked } : {}) } as never} />
        <Show when={issue()}>
          {(i) => (
            <p class={`settings-delegate-issue settings-delegate-issue-${i().tone}`} data-item="profiles.helpers#row-problems">
              {i().text}
            </p>
          )}
        </Show>
      </div>
    );
  });
}

export function WorkerDetails(props: WorkerDetailsProps): JSX.Element {
  const form = () => props.form;
  const h = () => libraryOf(form().field("profiles.helpers" as never).value())[props.lib];
  const part = <P,>(spec: (lib: string) => PartSpec<any, P>): PartBinding<P> => form().part("profiles.helpers" as never, spec(props.lib) as never) as unknown as PartBinding<P>;
  const fallbackAction = (fallback: WorkerChoice | null, target: Parameters<typeof fallbackStage>[2]) => {
    const variant = fallback ? "remove" : "add";
    return (
      <Show when={!props.readOnly}>
        <CompositeEditButton
          field={form().field("profiles.helpers" as never) as never}
          part="fallback"
          variant={variant}
          stage={(whole) => ({ "profiles.helpers": fallbackStage(whole["profiles.helpers"], props.lib, target, variant) })}
        />
      </Show>
    );
  };
  if (props.kind === "delegate") {
    const route = () => h()?.delegate[props.route] as { primary: WorkerChoice; fallback: WorkerChoice | null } | undefined;
    return (
      <Show when={route()}>
        {(rt) => (
          <div class="profile-model-more">
            <WorkerRow field={part((l) => delegatePrimaryPart(l, props.route)) as never} form={form()} label={rt().fallback ? "Primary" : props.label} unchecked={props.unchecked} />
            <Show when={rt().fallback}>
              <WorkerRow field={part((l) => delegateFallbackPart(l, props.route)) as never} form={form()} label="Fallback" fallback other={rt().primary} unchecked={props.unchecked} />
            </Show>
            {fallbackAction(rt().fallback, { kind: "delegate", route: props.route })}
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
            <WorkerRow field={part((l) => teamPrimaryPart(l, props.teamRole)) as never} form={form()} label={props.label} unchecked={props.unchecked} />
            <Show when={t()[props.teamRole].fallback}>
              <WorkerRow field={part((l) => teamFallbackPart(l, props.teamRole)) as never} form={form()} label="Fallback" fallback unchecked={props.unchecked} />
            </Show>
            <Show when={props.teamRole === "monitor"}>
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
            <Show when={props.teamRole === "coordinator"}>
              <div class="subagent-editor-sub">
                <span class="subagent-editor-route-name">Handover</span>
                <div class="settings-team-numbers">
                  <NumberRow field={part((l) => teamNumberPart(l, "retireTimeoutMinutes")) as never} copy={{ hint: TEAM_NUMBERS.retireTimeoutMinutes.hint }} />
                </div>
              </div>
            </Show>
            <details class="overseer-fold subagent-editor-instructions" open={profilesOpenRowsNow().includes(`fold-${props.teamRole}`)}>
              <summary class="overseer-fold-summary">
                <span class="overseer-fold-label">Instructions</span>
                <span class="overseer-fold-meta">
                  {t()[props.teamRole].role || "No role name"} · {t()[props.teamRole].instructions.trim() ? "extra instructions set" : "no extra instructions"}
                </span>
              </summary>
              <div class="overseer-fold-body">
                <TextRow field={part((l) => teamRolePart(l, props.teamRole)) as never} />
                <TextRow field={part((l) => teamInstructionsPart(l, props.teamRole)) as never} copy={{ hint: `Added to the ${props.teamRole}'s standing instructions in every new team.` }} />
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
        <WorkerRow field={part((l) => (props.id === "spec" ? specPrimaryPart(l) : reviewerPrimaryPart(l))) as never} form={form()} label={props.id === "spec" ? "Spec writer" : "Reviewer"} unchecked={props.unchecked} />
        <Show when={fallback()}>
          <WorkerRow field={part((l) => (props.id === "spec" ? specFallbackPart(l) : reviewerFallbackPart(l))) as never} form={form()} label="Fallback" fallback unchecked={props.unchecked} />
        </Show>
        {fallbackAction(fallback() as WorkerChoice | null, { kind: "review", id: props.id })}
      </Show>
    </div>
  );
}
