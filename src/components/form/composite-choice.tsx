/**
 * Settings kit (item 47): a choice over a composite value (kit-shapes-round3.md §47), used inside a screen's own
 * editor — composites stay editor-only, never a page row (ROW_KINDS is unchanged). Each option is a round card marked
 * `<id>#<key>`, its radio named by its title (`aria-labelledby`) and described by its hint and note
 * (`aria-describedby`), as the kit's choice cards are. An option either picks its value through `field.pick` (the
 * form's own draft) or opens its setup (`opensSetup`) and never picks (no save request, PUB-044); exactly one of
 * `value` and `opensSetup`.
 *
 * The root is the composite's editor root: `data-item="<id>"`, `aria-busy` while the form reads, its legend the
 * declaration's label (or `legend`), its problem under `<id>#problems`, its why under `<id>#pinned` when pinned.
 * With `labelledBy` the fieldset is named by that id and no legend is drawn (the visible heading owns the words);
 * the Changed word is then drawn in the root itself while the row is dirty. Options sharing a `group` draw together
 * under a titled `role="group"` wrapper, in order; ungrouped options stay flat cards. Each option's DOM ids come
 * from its position, never from its parity key, so options sharing a key keep distinct ids.
 */
import { For, onCleanup, Show, type JSX } from "solid-js";
import type { FieldBinding } from "../../../shared/settings-kit";
import { changedId, checkboxChange, controlOff, HeadedChangedMark, readingId, rowBusy, rowPinned, rowWhy } from "./rows";
import { followField } from "./follow-field";

export interface CompositeOption<C> {
  /** Its parity part: `<id>#<key>`. */
  key: string;
  label: string;
  hint?: string;
  /** A further line under its hint (e.g. what a gateway needs), described with the hint. */
  note?: string;
  /** Options with the same group value draw together under a visible title and role=group. */
  group?: string;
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
  /**
   * Item 146 (card grid, CompositeGrid): a declared sub-mark drawn inside this option's body wrapper (e.g.
   * themes.files#built-in / themes.files#user-file); plain data, one of the grid copy's `subMarks`.
   */
  mark?: string;
  /**
   * Item 146: why this option is disabled — it stays listed, is never picked and is skipped by the grid's keyboard;
   * its reason is the grid copy's `disabled.reason` template with `{error}` filled from this text (and other
   * placeholders from `reasonValues`). A theme file that couldn't be read.
   */
  error?: string;
  /** Other plain-data values for the grid's disabled reason template, beside `{error}`. */
  reasonValues?: Readonly<Record<string, string>>;
  /** A plain-data tooltip on the option card (e.g. a user theme file's path). */
  title?: string;
}

export interface CompositeChoiceProps<C> {
  field: FieldBinding<C>;
  options: readonly CompositeOption<C>[];
  /** The group's legend; left out, the declaration's label. Ignored when `labelledBy` is given. */
  legend?: string;
  /** The id of the heading that names the choice; drops the legend and names the fieldset by it. */
  labelledBy?: string;
}

/** An option's action: open its setup, or pick its value (exactly one; checked at render). */
export function chooseComposite<C>(field: FieldBinding<C>, option: CompositeOption<C>): void {
  if (option.opensSetup) option.opensSetup();
  else field.pick(option.value as C);
}

/**
 * A group's radios by option. The browser marks a pressed radio itself; an option that only opens its setup picks
 * nothing, so no value changes and nothing would unmark it. After such a press every radio says the field's value
 * again (read after the setup opened: some setups pick at once), and pressing it again opens its setup again.
 */
export function compositeRadios<C>(field: FieldBinding<C>): { ref(option: CompositeOption<C>): (el: HTMLInputElement) => void; press(input: HTMLInputElement, option: CompositeOption<C>, ignore: boolean): void } {
  const radios = new Map<HTMLInputElement, CompositeOption<C>>();
  return {
    ref: (option) => (el) => {
      radios.set(el, option);
      onCleanup(() => radios.delete(el));
    },
    press(input, option, ignore) {
      const applied = checkboxChange(input, option.is(field.value()), ignore, () => chooseComposite(field, option));
      if (applied && option.opensSetup) for (const [radio, its] of radios) radio.checked = its.is(field.value());
    },
  };
}

/** Whether an option gives exactly one of `value` and `opensSetup` (checked at render). */
export function checkOption<C>(id: string, option: CompositeOption<C>): void {
  const picks = option.value !== undefined;
  const opens = option.opensSetup !== undefined;
  if (picks === opens) throw new Error(`settings kit: ${id}#${option.key} must give exactly one of value and opensSetup`);
}

type OptionEntry<C> = { option: CompositeOption<C>; index: number };
type OptionRun<C> = { title?: string; entries: OptionEntry<C>[] };

/** Consecutive options sharing a group value form one titled run; ungrouped options are one-card runs. */
function optionRuns<C>(options: readonly CompositeOption<C>[]): OptionRun<C>[] {
  const runs: OptionRun<C>[] = [];
  options.forEach((option, index) => {
    const last = runs[runs.length - 1];
    if (option.group === undefined) runs.push({ entries: [{ option, index }] });
    else if (last && last.title === option.group) last.entries.push({ option, index });
    else runs.push({ title: option.group, entries: [{ option, index }] });
  });
  return runs;
}

export function CompositeChoice<C>(props: CompositeChoiceProps<C>): JSX.Element {
  return followField(props, CompositeChoiceFor);
}
function CompositeChoiceFor<C>(props: CompositeChoiceProps<C>): JSX.Element {
  const field = props.field;
  const id = field.decl.id;
  const fid = `setting-${id}`;
  const why = rowWhy(field);
  const problem = () => field.problem();
  const off = () => controlOff(field);
  const offNow = () => field.disabled() !== null;
  const describedBy = () =>
    [readingId(field), problem() && `${fid}-error`, why() && `${fid}-why`, field.dirty() && changedId(fid)].filter(Boolean).join(" ") || undefined;
  const radios = compositeRadios(field);
  const card = (option: CompositeOption<C>, index: number) => {
    checkOption(id, option);
    const oid = `${fid}-option-${index}`;
    const chip = () => option.chip?.() ?? null;
    const radioDescribedBy =
      [readingId(field), option.hint && `${oid}-desc`, option.note && `${oid}-note`, problem() && `${fid}-error`].filter(Boolean).join(" ") || undefined;
    return (
      <label class="choice" data-item={`${id}#${option.key}`} data-disabled={offNow() ? "true" : undefined}>
        <input
          type="radio"
          name={`${fid}-choice`}
          value={option.key}
          checked={field.form.loaded() && option.is(field.value())}
          disabled={off().disabled}
          aria-disabled={off().ariaDisabled}
          aria-invalid={problem() ? "true" : undefined}
          aria-labelledby={`${oid}-title`}
          aria-describedby={radioDescribedBy}
          onClick={(e) => {
            if (off().ignore) e.preventDefault();
          }}
          ref={radios.ref(option)}
          onChange={(e) => radios.press(e.currentTarget, option, off().ignore)}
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
          <Show when={option.note}>{(note) => <span class="choice-desc choice-note" id={`${oid}-note`}>{note()}</span>}</Show>
        </span>
      </label>
    );
  };
  return (
    <fieldset class="field row-group" data-item={id} aria-busy={rowBusy(field)} aria-labelledby={props.labelledBy} aria-describedby={describedBy()}>
      <Show when={!props.labelledBy}>
        <legend class="field-label">{props.legend ?? field.decl.label}</legend>
      </Show>
      <HeadedChangedMark fid={fid} dirty={field.dirty()} headed={props.labelledBy !== undefined} />
      <div class="choices">
        <For each={optionRuns(props.options)}>
          {(run, gi) =>
            run.title === undefined ? (
              card(run.entries[0]!.option, run.entries[0]!.index)
            ) : (
              <div class="choice-group" role="group" aria-labelledby={`${fid}-group-${gi()}`}>
                <p class="choice-group-title" id={`${fid}-group-${gi()}`}>
                  {run.title}
                </p>
                <For each={run.entries}>{(entry) => card(entry.option, entry.index)}</For>
              </div>
            )
          }
        </For>
      </div>
      <Show when={problem()}>{(p) => <span class="field-error" id={`${fid}-error`} data-item={`${id}#problems`}>{p()}</span>}</Show>
      <Show when={why()}>{(w) => <span class="field-hint row-why" id={`${fid}-why`} data-item={rowPinned(field) ? `${id}#pinned` : undefined}>{w()}</span>}</Show>
    </fieldset>
  );
}
