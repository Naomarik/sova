/**
 * Settings kit (item 47): a choice over a composite value (kit-shapes-round3.md §47), used inside a screen's own
 * editor — composites stay editor-only, never a page row (ROW_KINDS is unchanged). Each option is a round card marked
 * `<id>#<key>`, its radio named by its title (`aria-labelledby`) and described by its hint (`aria-describedby`), as
 * the kit's choice cards are. An option either picks its value through `field.pick` (the form's own draft) or opens
 * its setup (`opensSetup`) and never picks (no save request, PUB-044); exactly one of `value` and `opensSetup`.
 *
 * The root is the composite's editor root: `data-item="<id>"`, `aria-busy` while the form reads, its legend the
 * declaration's label (or `legend`), its problem under `<id>#problems`, its why under `<id>#pinned` when pinned.
 */
import { For, Show, type JSX } from "solid-js";
import type { FieldBinding } from "../../../shared/settings-kit";
import { ChangedMark, changedId, readingId, rowBusy, rowPinned, rowWhy } from "./rows";

export interface CompositeOption<C> {
  /** Its parity part: `<id>#<key>`. */
  key: string;
  label: string;
  hint?: string;
  /** A short tag after the title (e.g. "New"); drawn beside it, outside the radio's name. */
  badge?: string;
  /** A state chip ("Ready", "Needs setup"), drawn outside the radio's name; null draws none. */
  chip?(): string | null;
  /** Selected when true. */
  is(value: C | undefined): boolean;
  /** Picks this value through `field.pick`. */
  value?: C;
  /** Opens this option's setup instead of picking (never a pick). */
  opensSetup?(): void;
}

export interface CompositeChoiceProps<C> {
  field: FieldBinding<C>;
  options: readonly CompositeOption<C>[];
  /** The group's legend; left out, the declaration's label. */
  legend?: string;
}

/** An option's action: open its setup, or pick its value (exactly one; checked at render). */
export function chooseComposite<C>(field: FieldBinding<C>, option: CompositeOption<C>): void {
  if (option.opensSetup) option.opensSetup();
  else field.pick(option.value as C);
}

/** Whether an option gives exactly one of `value` and `opensSetup` (checked at render). */
function checkOption<C>(id: string, option: CompositeOption<C>): void {
  const picks = option.value !== undefined;
  const opens = option.opensSetup !== undefined;
  if (picks === opens) throw new Error(`settings kit: ${id}#${option.key} must give exactly one of value and opensSetup`);
}

export function CompositeChoice<C>(props: CompositeChoiceProps<C>): JSX.Element {
  const field = props.field;
  const id = field.decl.id;
  const fid = `setting-${id}`;
  const why = rowWhy(field);
  const problem = () => field.problem();
  const off = () => field.disabled() !== null;
  const describedBy = () =>
    [readingId(field), problem() && `${fid}-error`, why() && `${fid}-why`, field.dirty() && changedId(fid)].filter(Boolean).join(" ") || undefined;
  return (
    <fieldset class="field row-group" data-item={id} aria-busy={rowBusy(field)} aria-describedby={describedBy()}>
      <legend class="field-label">
        {props.legend ?? field.decl.label}
        <Show when={field.dirty()}> <ChangedMark fid={fid} /></Show>
      </legend>
      <div class="choices">
        <For each={props.options}>
          {(option) => {
            checkOption(id, option);
            const oid = `${fid}-${option.key}`;
            const chip = () => option.chip?.() ?? null;
            const radioDescribedBy = [readingId(field), option.hint && `${oid}-desc`, problem() && `${fid}-error`].filter(Boolean).join(" ") || undefined;
            return (
              <label class="choice" data-item={`${id}#${option.key}`} data-disabled={off() ? "true" : undefined}>
                <input
                  type="radio"
                  name={`${fid}-choice`}
                  value={option.key}
                  checked={option.is(field.value())}
                  disabled={off()}
                  aria-invalid={problem() ? "true" : undefined}
                  aria-labelledby={`${oid}-title`}
                  aria-describedby={radioDescribedBy}
                  onChange={() => chooseComposite(field, option)}
                />
                <span class="toggle-box" aria-hidden="true" />
                <span class="choice-text">
                  <span class="choice-title" id={`${oid}-title`}>
                    {option.label}
                  </span>
                  <Show when={option.badge ?? chip()}>
                    <span class="cluster choice-tags">
                      <Show when={option.badge}>{(b) => <span class="chip choice-badge">{b()}</span>}</Show>
                      <Show when={chip()}>{(c) => <span class="chip choice-chip">{c()}</span>}</Show>
                    </span>
                  </Show>
                  <Show when={option.hint}>{(hint) => <span class="choice-desc" id={`${oid}-desc`}>{hint()}</span>}</Show>
                </span>
              </label>
            );
          }}
        </For>
      </div>
      <Show when={problem()}>{(p) => <span class="field-error" id={`${fid}-error`} data-item={`${id}#problems`}>{p()}</span>}</Show>
      <Show when={why()}>{(w) => <span class="field-hint row-why" id={`${fid}-why`} data-item={rowPinned(field) ? `${id}#pinned` : undefined}>{w()}</span>}</Show>
    </fieldset>
  );
}
