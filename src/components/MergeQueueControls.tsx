// Settings → Merge Queue's small kit controls over the screen's own state: Select (the Project picker) and Choice
// (the Keep it source picker and a check's when-it-runs choice). Their own module so the screen's file draws no raw
// value or handler on a component (rule R1's form-inventory scan): the screen hands them sources, never values and
// handlers.
import { Select, Choice } from "./form";

export interface MergeQueueSelectOption {
  value: string;
  label: string;
}

export function MergeQueueSelect(props: {
  label: string;
  source: { value(): string; change(value: string): void };
  options: readonly MergeQueueSelectOption[];
  disabled?: boolean;
  describedBy?: string;
  hideLabel?: boolean;
  id?: string;
  fit?: boolean;
  class?: string;
  selectClass?: string;
}) {
  return (
    <Select
      id={props.id}
      data-local="Project picker"
      label={props.label}
      hideLabel={props.hideLabel}
      class={props.class}
      fit={props.fit}
      value={props.source.value()}
      options={props.options as readonly { value: string; label: string }[]}
      disabled={props.disabled}
      describedBy={props.describedBy}
      selectClass={props.selectClass}
      onChange={(v) => props.source.change(v)}
    />
  );
}

export interface MergeQueueChoiceOption {
  value: string;
  label: string;
  hint?: string;
  mark?: string;
}

export function MergeQueueChoice(props: {
  label: string;
  source: { value(): string | null; change(value: string): void };
  options: readonly MergeQueueChoiceOption[];
  disabled?: boolean;
  class?: string;
  cards?: boolean;
}) {
  return (
    <Choice
      cards={props.cards !== false}
      label={props.label}
      class={props.class}
      value={props.source.value()}
      options={props.options.map((o) => ({
        value: o.value,
        label: o.mark ? <span data-item={o.mark}>{o.label}</span> : o.label,
        ...(o.hint ? { hint: o.hint } : {}),
      }))}
      disabled={props.disabled}
      onChange={(v) => props.source.change(v)}
    />
  );
}
