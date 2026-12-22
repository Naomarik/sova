/**
 * Settings kit (item 120): a part-pick button — a button bound to a field (or a part of a composite) that picks one
 * value through its field binding (Voice's "Use This Model" picks voice.model, marked voice.model#choose), so the
 * form saves as usual. A press calls `field.pick(value)`: an immediate form writes at once, a staged form stages it.
 * Its mark `<field id>#<part>` is on the button; its words and accessible name are the plain-data `label` (`name`
 * names it when the label repeats), which R1 checks against the page editor's copy word. The copy word (and `name`) may
 * be a plain-data item template ("Remove {name}", "Edit {name}", desk 6 S1): the screen fills it per item from the
 * item's own name, and the button draws and is named by the filled words; R1 accepts the copy word or its filled
 * template, and any other text is red.
 *
 * A value the field refuses — not one of a choice's declared choices, the wrong type for a switch, text or number,
 * or failing the field's rule (the shared rule the server checks) — throws at render and on the press, so the button
 * can never pick something the field refuses.
 *
 * While the field's own write runs (item 119: `form.saving()` or its own at-once write) the button is aria-disabled
 * and ignores the press, so keyboard focus stays; a declared reason (`disabled`, or the binding's own: a lock, a
 * condition, not read yet) keeps the native disabled attribute and says why for screen readers only. This is its own
 * module, not the shared page chunk: a screen's editor imports it (or loads it lazily).
 */
import { Show, type JSX } from "solid-js";
import { check, type Rule } from "../../../shared/form-rules";
import type { PartPickButtonProps, RowBinding } from "../../../shared/settings-kit";
import { same } from "../../lib/settings-kit/form";
import { readingId } from "./rows";
import { followField } from "./follow-field";

type DeclLike = { id: string; label: string; kind: string; choices?: readonly unknown[]; rule?: Rule };

/** Why `value` is not a value `field` accepts, or null: a choice's declared choices, a kind's type, a rule's check. */
export function pickProblem<T>(field: RowBinding<T>, value: T): string | null {
  const d = field.decl as unknown as DeclLike;
  if (d.kind === "choice") return d.choices?.some((c) => same(c, value)) ? null : `${d.id} has no choice ${JSON.stringify(value)}`;
  if (d.kind === "switch") return typeof value === "boolean" ? null : `${d.id} is a switch: pick true or false`;
  if (d.kind === "text" && typeof value !== "string") return `${d.id} is text: pick text`;
  if (d.kind === "number" && (typeof value !== "number" || !Number.isFinite(value))) return `${d.id} is a number: pick a number`;
  if (d.kind === "list" && !Array.isArray(value)) return `${d.id} is a list: pick a list`;
  if (d.kind === "model" && !(value === null || typeof value === "string" || (typeof value === "object" && !Array.isArray(value)))) return `${d.id} is a model: pick a model`;
  if (d.rule) {
    const r = check(d.rule, value);
    if (!r.ok) return r.message;
  }
  return null;
}

/** Throws when the field refuses `value` (the shared rule's own sentence); answers the value otherwise. */
export function checkPick<T>(field: RowBinding<T>, value: T): T {
  const why = pickProblem(field, value);
  if (why) throw new Error(`settings kit: ${why}`);
  return value;
}

/** A press: validates the value against the field (throwing when refused), then picks it through the binding. */
export function chooseValue<T>(field: RowBinding<T>, value: T): void {
  field.pick(checkPick(field, value));
}

/** Whether the button is off, its native/aria state, why it is off for screen readers, and whether a press is ignored. */
export function pickOff(field: RowBinding<any>, reason: string | null | undefined): { disabled: boolean; ariaDisabled: "true" | undefined; ignore: boolean; why: string | null } {
  const own = reason ?? null;
  const fieldWhy = field.disabled();
  const writing = field.form.saving() || field.atOnce()?.state === "saving";
  const off = own !== null || fieldWhy !== null || writing;
  return {
    disabled: off && !writing,
    ariaDisabled: writing ? "true" : undefined,
    ignore: off,
    why: field.form.loaded() ? (own ?? fieldWhy) : null,
  };
}

export function PartPickButton<T>(props: PartPickButtonProps<T>): JSX.Element {
  return followField(props, PartPickButtonFor);
}
function PartPickButtonFor<T>(props: PartPickButtonProps<T>): JSX.Element {
  const field = props.field;
  checkPick(field, props.value);
  const id = `${field.decl.id}#${props.part}`;
  const whyId = `part-pick-${field.decl.id}-${props.part}-why`;
  const state = () => pickOff(field, props.disabled);
  const why = () => state().why;
  const describedBy = () => [readingId(field), why() && whyId].filter(Boolean).join(" ") || undefined;
  return (
    <>
      <button
        type="button"
        class={props.ownLine ? "button" : "button button-sm"}
        data-item={id}
        data-part-pick={field.decl.id}
        aria-label={props.name}
        disabled={state().disabled}
        aria-disabled={state().ariaDisabled}
        aria-busy={state().ariaDisabled}
        aria-describedby={describedBy()}
        onClick={() => {
          if (!state().ignore) chooseValue(field, props.value);
        }}
      >
        {props.label}
      </button>
      <Show when={why()}>{(w) => <span class="visually-hidden row-why" id={whyId}>{w()}</span>}</Show>
    </>
  );
}
