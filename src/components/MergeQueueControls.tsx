// Settings → Merge Queue's small controls over the screen's own state: Select (the Project picker) and the Keep it
// panel's view-only destination choice (its own module, MergeQueueKeepItChoice.tsx). Their own module so the screen's
// file draws no raw value or handler on a component (rule R1's form-inventory scan): the screen hands them sources,
// never values and handlers. The checks' when-it-runs choice is Kit's ChoiceRow over its declared part
// (MergeQueueFieldEditors.tsx).
import { Select } from "./form";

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
