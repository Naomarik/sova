/**
 * Settings kit (item 156): a composite edit action's button — the button a G3 composite setting's bespoke editor
 * draws for a declared edit part (`Setting.parts` with `edit`; shared/settings/declare.ts). Its mark is
 * `<setting id>#<key>` (e.g. profiles.yours#new, profiles.helpers#fallback); its words are the declared part's label
 * or a variant, filled from the plain-data `values` (item 142: "Add Fallback" / "Remove Fallback"). A press stages the
 * screen's pure `stage` change through the composite's field binding(s) (no server write; the form's Save writes the
 * staged value); a declared effect travels with the staged edit and is taken at save through `editEffects(next)`.
 * Item 167: the press loads the kit's effect store (and awaits a screen's stage promise) before staging; the button
 * stays aria-busy meanwhile and ignores a second press.
 * Own module, not the shared page chunk: a screen's editor imports it (or loads it lazily).
 */
import { createSignal, Show, type JSX } from "solid-js";
import type { FieldBinding } from "../../../shared/settings-kit";
import type { EditVariantId } from "../../../shared/settings/declare";
import { createEditPart, editOff, type EditPartOptions } from "../../lib/settings-kit/composite-edit";
import { Icon } from "../ui";
import type { IconName } from "../../lib/icon-names";
import { readingId } from "./rows";
import { followField } from "./follow-field";

export interface CompositeEditButtonProps extends EditPartOptions {
  /** The composite setting's field binding the declared part belongs to. */
  field: FieldBinding<unknown>;
  /** The declared part's key (e.g. "new", "fallback"); its mark is `<field id>#<part>`. */
  part: string;
  /** Item 160: a declared variant id of that part (e.g. "add" | "remove"); its own label and declared change are used. */
  variant?: EditVariantId;
  /** Its accessible name when the visible label repeats across rows, plain data; left out, its label names it. */
  name?: string;
  /** Drawn as a row of the menu it sits in (.popover-item), not as a button of its own. */
  menuRow?: boolean;
  /** On a line of its own under a block: the full button, not a row's small one. */
  ownLine?: boolean;
}

function lookClass(look: "destructive" | "quiet" | "primary" | undefined): string {
  return look === "destructive" ? " button-destructive" : look === "quiet" ? " button-ghost" : look === "primary" ? " button-primary" : "";
}

export function CompositeEditButton(props: CompositeEditButtonProps): JSX.Element {
  return followField(props, CompositeEditButtonFor);
}
function CompositeEditButtonFor(props: CompositeEditButtonProps): JSX.Element {
  // The binding is made from the current props on each read, so a reactive value (the open row's key, a variant) is
  // read live; its declared label templates and effect body templates throw by name when a value is missing (101).
  const binding = () =>
    createEditPart(props.field, props.part, {
      stage: props.stage,
      ...(props.fields !== undefined ? { fields: props.fields } : {}),
      ...(props.values !== undefined ? { values: props.values } : {}),
      ...(props.variant !== undefined ? { variant: props.variant } : {}),
      ...(props.disabled !== undefined ? { disabled: props.disabled } : {}),
    });
  const whyId = () => `edit-part-${props.field.decl.id}-${props.part}-why`;
  // Item 167: while its press awaits the loaded effect store and the screen's stage, the button is busy (aria-busy,
  // aria-disabled, not natively disabled so it keeps focus) and ignores a second press.
  const [pressing, setPressing] = createSignal(false);
  const state = () => {
    const off = editOff(binding(), props.field, props.fields ?? []);
    return pressing() ? { ...off, disabled: false, ariaDisabled: "true" as const, ignore: true } : off;
  };
  const describedBy = () => [readingId(props.field), state().why && whyId()].filter(Boolean).join(" ") || undefined;
  return (
    <>
      <button
        type="button"
        class={props.menuRow ? "popover-item" : `button${props.ownLine ? "" : " button-sm"}${lookClass(binding().decl.look)}`}
        data-item={binding().decl.id}
        data-edit-part={props.field.decl.id}
        data-edit-variant={props.variant}
        aria-label={props.name}
        disabled={state().disabled}
        aria-disabled={state().ariaDisabled}
        aria-busy={state().ariaDisabled === "true" ? "true" : undefined}
        aria-describedby={describedBy()}
        onClick={() => {
          const b = binding();
          if (state().ignore) return;
          setPressing(true);
          void Promise.resolve(b.press()).then(
            () => setPressing(false),
            (err) => {
              setPressing(false);
              throw err;
            },
          );
        }}
      >
        <Show when={binding().decl.icon}>{(name) => <Icon name={name() as IconName} small={binding().decl.iconSmall === true} />}</Show>
        {binding().decl.label}
      </button>
      <Show when={state().why}>{(w) => <span class="visually-hidden row-why" id={whyId()}>{w()}</span>}</Show>
    </>
  );
}
