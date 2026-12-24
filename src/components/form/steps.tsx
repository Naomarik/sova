/**
 * Settings kit: work that runs through named steps while you watch, drawn in a status panel's body. Each step has a
 * mark, its name, its state in a word and, when it has one, a quiet line (a figure, a note). The mark and the word both
 * carry the state, never colour alone. Its look is the design system's (base.css, .form-steps).
 *
 * Down the panel by default; `across` is a track of up to five one-word steps with no details, a list again on a phone.
 */
import { For, Show, type JSX } from "solid-js";
import { Icon } from "../ui";

export type StepState = "pending" | "running" | "done" | "skipped" | "failed";
export interface Step {
  id: string;
  label: string;
  state: StepState;
  /** The state in the screen's own word. */
  word?: string;
  detail?: string;
}

const WORD: Record<StepState, string> = { pending: "Waiting", running: "Running", done: "Done", skipped: "Skipped", failed: "Failed" };

const Mark = (props: { state: StepState }): JSX.Element => (
  <span class="form-step-mark" aria-hidden="true">
    <Show when={props.state === "done" || props.state === "skipped" || props.state === "failed"}>
      <Icon name={props.state === "failed" ? "alert-circle" : "check"} small />
    </Show>
  </span>
);

export function Steps(props: {
  steps: readonly Step[];
  /** The list's spoken name. */
  label: string;
  /** Its own mark (`data-item`). */
  mark?: string;
  across?: boolean;
  /** Says the list again when a step changes; leave it out where a figure changes every second. */
  live?: boolean;
}): JSX.Element {
  // Keyed by id, so a poll changes a step in place.
  const at = (id: string) => props.steps.find((s) => s.id === id)!;
  return (
    <ol class="form-steps" classList={{ "form-steps-across": props.across }} role={props.live ? "status" : undefined} aria-label={props.label} data-item={props.mark}>
      <For each={props.steps.map((s) => s.id)}>
        {(id) => (
          <li class="form-step" data-state={at(id).state} aria-current={at(id).state === "running" ? "step" : undefined}>
            <Mark state={at(id).state} />
            <span class="form-step-label">{at(id).label}</span>
            <span class={props.across ? "visually-hidden" : "form-step-state"}>{at(id).word ?? WORD[at(id).state]}</span>
            <Show when={at(id).detail}>{(d) => <span class="form-step-detail">{d()}</span>}</Show>
          </li>
        )}
      </For>
    </ol>
  );
}
