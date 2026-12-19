// Settings → Merge Queue's small kit controls over the screen's own state: Select (the Project picker) and Choice
// (the Keep it source picker and a check's when-it-runs choice). Their own module so the screen's file draws no raw
// value or handler on a component (rule R1's form-inventory scan): the screen hands them sources, never values and
// handlers.
import type { JSX } from "solid-js";
import type { RowBinding } from "../../shared/settings-kit";
import { Select, Choice } from "./form";
import { readingId } from "./form/rows";
import { sourceTagOf } from "../lib/merge-queue-form";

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

export const sentence = (t: string): string => (/[.?!]$/.test(t) ? t : `${t}.`);
export const reading = (): boolean => typeof window !== "undefined" && typeof document !== "undefined";
export const rd = (f: RowBinding<any>): string | undefined => readingId(f) || undefined;

/** A row's source tag, derived from its declaration's store (never a typed where-word). */
export const chipOf = (id: string, text?: string): JSX.Element => (
  <span class="chip mqs-tag mq-source-chip" data-item={`${id}#source`}>
    {text ?? sourceTagOf(id) ?? ""}
  </span>
);
