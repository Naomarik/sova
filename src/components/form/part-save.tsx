/**
 * Settings kit (item 126): a part-save button — a button bound to a field or a part of a composite that saves that
 * value through its form (`field.form.save()`): Accounts' Save Name over a login's label part, Decisions' Save Key
 * over the key. Its plain-data `label` is read on each render (today's words, or a reactive busy word such as
 * "Checking…" while the form saves). It is off while the field has a problem, is unchanged, is disabled or its form
 * is saving; while its own form saves it is aria-disabled (item 119) and ignores the press, so focus stays. A landed
 * save calls `onSaved` (Accounts closes its rename box), never a refusal or a failure. A sibling part's typed text
 * survives the save (item 124: the form clears typed text only for the fields, and composite parts, its save wrote).
 * This is its own module, not the shared page chunk: a screen imports it (or loads it lazily).
 */
import { Show, type JSX } from "solid-js";
import type { PartSaveButtonProps, RowBinding } from "../../../shared/settings-kit";
import { readingId } from "./rows";
import { followField } from "./follow-field";

/** Whether the button is off, its native/aria state, why it is off for screen readers, and whether a press is ignored. */
export function saveOff(field: RowBinding<any>): { disabled: boolean; ariaDisabled: "true" | undefined; ignore: boolean; why: string | null } {
  const fieldWhy = field.disabled();
  const writing = field.form.saving() || field.atOnce()?.state === "saving";
  const off = field.problem() !== null || !field.dirty() || fieldWhy !== null || writing;
  return {
    disabled: off && !writing,
    ariaDisabled: writing ? "true" : undefined,
    ignore: off,
    why: field.form.loaded() ? fieldWhy : null,
  };
}

/** A press: saves the binding's form (`form.save()`), calling `onSaved` only when the save landed. */
export function pressPartSave(field: RowBinding<any>, onSaved?: () => void): Promise<void> {
  return field.form.save().then((outcome) => {
    if (outcome.status === "saved") onSaved?.();
  });
}

export function PartSaveButton<P>(props: PartSaveButtonProps<P>): JSX.Element {
  return followField(props, PartSaveButtonFor);
}
function PartSaveButtonFor<P>(props: PartSaveButtonProps<P>): JSX.Element {
  const field = props.field;
  const state = () => saveOff(field);
  const why = () => state().why;
  const whyId = `part-save-${field.decl.id}-why`;
  const describedBy = () => [readingId(field), why() && whyId].filter(Boolean).join(" ") || undefined;
  return (
    <>
      <button
        type="button"
        class="button"
        data-part-save={field.decl.id}
        disabled={state().disabled}
        aria-disabled={state().ariaDisabled}
        aria-busy={state().ariaDisabled === "true" ? "true" : undefined}
        aria-describedby={describedBy()}
        onClick={() => {
          if (state().ignore) return;
          void pressPartSave(field, props.onSaved);
        }}
      >
        {props.label}
      </button>
      <Show when={why()}>{(w) => <span class="visually-hidden row-why" id={whyId}>{w()}</span>}</Show>
    </>
  );
}
