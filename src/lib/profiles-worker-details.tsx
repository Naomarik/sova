// Settings → Profiles' open-row worker details (Delegate routes, team roles, Spec writer and Reviewer): loaded after a
// role row's toggle (profiles-lazy.ts). A role's rows sit straight in its open row; its worker rows are the kit's ModelWorkerRow (model-worker.tsx) over the profile's helper parts.
import { Show, type JSX } from "solid-js";
import type { TeamsSetting } from "../../shared/subagent-profiles";
import type { WorkerChoice } from "../../shared/protocol";
import type { FormBinding, PartBinding, PartSpec } from "../../shared/settings-kit";
import { TEAM_NUMBERS, TEAM_RULES, type TeamNumberField } from "../../shared/subagent-limits";
import { teamNumber } from "../../shared/subagent-profile-checks";
import { ModelWorkerRow } from "../components/form/model-worker";
import { followField } from "../components/form/follow-field";
import { PartPickButton } from "../components/form/part-pick";
import { NumberRow, SwitchRow, TextRow } from "../components/form/rows";
import { OpenRow } from "../components/form/open-row";
import { profilesLive } from "./profiles-draft";
import { slotIssue } from "./delegate-form";
import { libraryOf, type DelegateRouteKey } from "./profiles-parts";
import { libraryWithoutTeams } from "./profiles-settings";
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
type WorkerDetailsBase = { form: FormBinding<any>; lib: string; unchecked?: UncheckedCopy };
export type WorkerDetailsProps = WorkerDetailsBase &
  (
    | { kind: "delegate"; route: DelegateRouteKey; label: string }
    /** `readOnlyTeams`: a project's own team roles, which only read here (the profile has no draft). */
    | { kind: "team"; teamRole: "coordinator" | "monitor"; label: string; readOnlyTeams?: TeamsSetting }
    | { kind: "review"; id: "spec" | "reviewer" }
  );

type Pair = { primary: WorkerChoice; fallback: WorkerChoice | null };

/** One worker's three selects and what they have to say. `slot`: its place, shown only while a role has two. */
function WorkerRow(props: { field: PartBinding<WorkerChoice | null>; form: FormBinding<any>; slot: "Primary" | "Fallback"; paired: boolean; other?: WorkerChoice | null; unchecked?: UncheckedCopy }) {
  return followField(props, (p) => {
    const info = () => profilesDelegateSettingsNow();
    const choice = () => p.field.value() ?? null;
    const issue = () =>
      info() && choice()
        ? slotIssue(info()!, profilesOptionsNow(), choice() as never, (p.other ?? null) as never, p.slot === "Fallback" ? "fallback" : "primary", "Delegate", true, "asks")
        : null;
    return (
      <div class="role-slot-row" classList={{ "is-paired": p.paired }} data-item={p.field.decl.id}>
        <Show when={p.paired}>
          <span class="role-slot-name" data-item="profiles.helpers#row-labels">
            {p.slot}
          </span>
        </Show>
        <ModelWorkerRow compact field={p.field as never} copy={{ picker: "worker", hideLabel: true, ...(p.unchecked ? { unchecked: p.unchecked } : {}) } as never} />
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

/** A team role's name and extra instructions, folded inside the role's own row. */
function InstructionsFold(props: { form: FormBinding<any>; teamRole: "coordinator" | "monitor"; roleName: string; instructions: string; children: JSX.Element }) {
  const key = () => `fold-${props.teamRole}`;
  return (
    <OpenRow
      id={`profiles-row-${key()}`}
      label="Instructions"
      summary={
        <span class="role-facts">
          {props.roleName || "No role name"} · {props.instructions.trim() ? "extra instructions set" : "no extra instructions"}
        </span>
      }
      open={profilesOpenRowsNow().includes(key())}
      busy={props.form.saving()}
      onToggle={() => profilesLive.toggleRow(key())}
    >
      {props.children}
    </OpenRow>
  );
}

/** A team role's settings where the profile can't be edited here (a project's): each label with its value. */
function ReadOnlyTeam(props: { teams: TeamsSetting; teamRole: "coordinator" | "monitor" }) {
  const t = () => props.teams;
  const row = (label: string, value: JSX.Element, wide = false) => (
    <div class="form-row" classList={{ "form-row-wide": wide }}>
      <div class="form-row-text">
        <span class="form-row-label">{label}</span>
      </div>
      <div class="form-row-control form-row-value">{value}</div>
    </div>
  );
  const number = (f: TeamNumberField) => row(TEAM_RULES[f].label, String(teamNumber(t(), f) ?? ""));
  return (
    <>
      <Show when={props.teamRole === "monitor"} fallback={number("retireTimeoutMinutes")}>
        {number("contextPct")}
        {number("everyMinutes")}
        {row("Pause the team near a usage limit", t().monitor.usage.enabled ? "On" : "Off")}
        <Show when={t().monitor.usage.enabled}>
          {number("pausePct")}
          {number("resumeMarginMinutes")}
        </Show>
      </Show>
      {row("Role name", t()[props.teamRole].role)}
      <Show when={t()[props.teamRole].instructions.trim()}>{(words) => row(`${props.teamRole === "coordinator" ? "Coordinator" : "Monitor"} instructions`, words(), true)}</Show>
    </>
  );
}

export function WorkerDetails(props: WorkerDetailsProps): JSX.Element {
  const form = () => props.form;
  const h = () => libraryOf(form().field("profiles.helpers" as never).value())[props.lib];
  const part = <P,>(spec: (lib: string) => PartSpec<any, P>): PartBinding<P> => form().part("profiles.helpers" as never, spec(props.lib) as never) as unknown as PartBinding<P>;
  /** A role's worker, and its fallback under it. The couldn't-check banner is said once, after the last. */
  const pair = (saved: () => Pair | null | undefined, primary: (lib: string) => PartSpec<any, any>, fallback: (lib: string) => PartSpec<any, any>) => (
    <div class="role-slots">
      <WorkerRow field={part(primary) as never} form={form()} slot="Primary" paired={!!saved()?.fallback} unchecked={saved()?.fallback ? undefined : props.unchecked} />
      <Show when={saved()?.fallback}>
        <WorkerRow field={part(fallback) as never} form={form()} slot="Fallback" paired other={saved()!.primary} unchecked={props.unchecked} />
      </Show>
    </div>
  );
  if (props.kind === "delegate") {
    const route = () => h()?.delegate[props.route] as Pair | undefined;
    return <Show when={route()}>{pair(route, (l) => delegatePrimaryPart(l, props.route), (l) => delegateFallbackPart(l, props.route))}</Show>;
  }
  if (props.kind === "team") {
    const teams = () => h()?.teams;
    const number = (f: TeamNumberField) => <NumberRow field={part((l) => teamNumberPart(l, f)) as never} copy={{ hint: TEAM_NUMBERS[f].hint }} />;
    return (
      <Show when={!props.readOnlyTeams} fallback={<ReadOnlyTeam teams={props.readOnlyTeams!} teamRole={props.teamRole} />}>
        <Show when={teams()}>
          {(t) => (
            <>
              {pair(() => t()[props.teamRole] as unknown as Pair, (l) => teamPrimaryPart(l, props.teamRole), (l) => teamFallbackPart(l, props.teamRole))}
              <Show when={props.teamRole === "monitor"}>
                {number("contextPct")}
                {number("everyMinutes")}
                <SwitchRow field={part((l) => teamPausePart(l)) as never} />
                <Show when={teams()!.monitor.usage.enabled}>
                  {number("pausePct")}
                  {number("resumeMarginMinutes")}
                </Show>
              </Show>
              <Show when={props.teamRole === "coordinator"}>
                <h5 class="role-subhead">Handover</h5>
                {number("retireTimeoutMinutes")}
              </Show>
              <InstructionsFold form={form()} teamRole={props.teamRole} roleName={t()[props.teamRole].role} instructions={t()[props.teamRole].instructions}>
                <TextRow field={part((l) => teamRolePart(l, props.teamRole)) as never} />
                <TextRow field={part((l) => teamInstructionsPart(l, props.teamRole)) as never} copy={{ hint: `Added to the ${props.teamRole}'s standing instructions in every new team.` }} />
              </InstructionsFold>
              <div class="form-actions">
                <PartPickButton
                  field={form().field("profiles.helpers" as never) as never}
                  part="use-default-model"
                  value={{ library: libraryWithoutTeams(draftOfForm(form()).library, props.lib) } as never}
                  label="Use Default Model"
                  ownLine
                />
              </div>
            </>
          )}
        </Show>
      </Show>
    );
  }
  const saved = () => (props.id === "spec" ? h()?.specWriter : h()?.reviewer) as Pair | null | undefined;
  return (
    <>
      <SwitchRow
        field={part((l) => (props.id === "spec" ? specOnPart(l) : reviewerOnPart(l))) as never}
        copy={{
          byState:
            props.id === "spec"
              ? { on: "Without a fallback, the session writes the spec itself when the writer can't run.", off: "The session writes the spec itself." }
              : { on: "Without a fallback, the review is recorded incomplete when the reviewer can't run.", off: "No review." },
        }}
      />
      <Show when={saved()}>
        {props.id === "spec" ? pair(saved, specPrimaryPart, specFallbackPart) : pair(saved, reviewerPrimaryPart, reviewerFallbackPart)}
      </Show>
    </>
  );
}
