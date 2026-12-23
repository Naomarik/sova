/**
 * Settings kit rows (gate G1): switch, choice, number, text and fact, each over a declared
 * handle from shared/settings-kit/field.ts. Buttons and confirms live in ./button-row.tsx.
 *
 * A row never holds its own copy of the value. It reads the label, rule, choices and hint from the
 * declaration and the page's copy (`RowCopy`), and what is typed, the value, the problem, changed,
 * shown and disabled through the field binding. It changes the value only by `field.input(raw)` (a box:
 * what was typed stays as typed) or `field.pick(value)` (a switch, a choice), so the footer's save and
 * the proof's save share one model (rule R2).
 *
 * Marks and look (design J): the row carries `data-item="<id>"`, an option `"<id>#<part>"` (its value,
 * or `OptionCopy.part`), the hint and when-line `"<id>#applies"` (the when words are a placeholder span
 * `data-when` for the frame's words function), and each page-added note `"<id>#<part>"`. A changed row
 * says "Changed" (dot and word, never a bar at the left edge): a description of its control, never part of its name.
 * A disabled row says why, once the screen has read; while it reads, the page says "Not read yet." once and each
 * row is only aria-busy, drawn at its final height. The choice
 * row is a card with a round radio dot and an even outline. Classes are base.css's, plus the J classes
 * the frame's stylesheet still has to port: .choices .choice .choice-text .choice-title .choice-desc
 * .toggle-text .toggle-title .toggle-desc .form-number .confirm .confirm-actions, and a fieldset.field reset.
 */
import { createContext, createEffect, For, onCleanup, Show, useContext, type JSX } from "solid-js";
import type {
  FieldBinding,
  RowBinding,
  OptionCopy,
  RowCopy,
  RowProps,
  SaveOutcome,
  UncheckedCopy,
} from "../../../shared/settings-kit";
import { partialSaveWords, sentence } from "../../lib/settings-kit/action-state";
import { textOf, typedOf } from "../../lib/settings-kit/form";
import { changedId, checkboxChange, NumberField, readLineId, TextArea, TextField } from "./index";
import { Banner, Icon } from "../ui";
import { followField } from "./follow-field";

/** A choice value as its copy key: "eager", "30", "null". */
export const keyOf = (value: unknown): string => (value === null ? "null" : String(value));

/** The copy of a page's row, loosely, for the shared parts (hint, hints by state and notes, the row's title). */
export type LinesCopy = { hint?: string; notes?: Readonly<Record<string, string>>; title?: string; hideLabel?: true; byState?: { readonly [K in string]?: string } };

/**
 * The word a changed row carries (J-008): dot and word, never a bar or an underline. Both parts are hidden from the
 * label's name, so the row's name stays its label. The control names the plain word (`changedId`, visually hidden)
 * in its aria-describedby, which still reads it: "Changed" as written, never the chip's styled capitals.
 */
export function ChangedMark(props: { fid: string }) {
  return (
    <>
      <ChangedChip />
      <span class="visually-hidden" id={changedId(props.fid)} aria-hidden="true">
        Changed
      </span>
    </>
  );
}

/**
 * The page's reading state for rows that have no form of their own (a button row): its screen, for the line's id,
 * and whether any of its forms reads now. PageView provides it; a row drawn alone reads as never reading.
 */
export const PageReading = createContext<{ screen: string; reading: () => boolean; failed?: () => boolean } | null>(null);

/** The title of the section a row is drawn in: a choice's or group's legend that only repeats it is read aloud, not shown. */
interface SectionHead {
  title: string | undefined;
  /** A row headed by the section's own title says there, not on a line of its own, that it changed. */
  changed(id: string, on: boolean): void;
}
const SectionTitle = createContext<SectionHead | undefined>(undefined);

/** Draws a section's items knowing its title. */
export function SectionTitleScope(props: SectionHead & { children: JSX.Element }): JSX.Element {
  return <SectionTitle.Provider value={{ title: props.title, changed: props.changed }}>{props.children}</SectionTitle.Provider>;
}

/** The Changed chip alone, as a heading's line draws it: the row it is about keeps the word its control names. */
export const ChangedChip = () => (
  <span class="chip row-changed" aria-hidden="true">
    <i class="chip-dot" aria-hidden="true" />
    Changed
  </span>
);

/**
 * A changed row's mark: beside its own label, or, where the section's title is its heading (`headed`), in that title's
 * line. The word its control names is with the row either way.
 */
export function HeadedChangedMark(props: { fid: string; dirty: boolean; headed: boolean }): JSX.Element {
  const head = useContext(SectionTitle);
  const inHead = () => props.headed && head !== undefined;
  createEffect(() => {
    if (!inHead()) return;
    const id = props.fid;
    head!.changed(id, props.dirty);
    onCleanup(() => head!.changed(id, false));
  });
  return (
    <Show when={props.dirty}>
      <Show when={inHead()} fallback={<ChangedMark fid={props.fid} />}>
        <span class="visually-hidden" id={changedId(props.fid)} aria-hidden="true">
          Changed
        </span>
      </Show>
    </Show>
  );
}

/** Whether a legend repeats the title of the section it is drawn in (called where the row is set up). */
export function inTitledSection(): (label: unknown) => boolean {
  const title = useContext(SectionTitle)?.title;
  return (label) => title !== undefined && label === title;
}

/**
 * Draws its children inside a page's reading state (PageView; a test draws a button row in it). `failed`: a form's
 * read failed, which the page's banner says; a fact then says nothing of its own.
 */
export function ReadingScope(props: { screen: string; reading: () => boolean; failed?: () => boolean; children: JSX.Element }): JSX.Element {
  return <PageReading.Provider value={{ screen: props.screen, reading: props.reading, failed: props.failed }}>{props.children}</PageReading.Provider>;
}

/** Whether the row's form is reading now: not read, and its read hasn't failed (a failed read is the page's banner). */
export const rowReading = (field: RowBinding<any>): boolean => !field.form.loaded() && field.form.loadError() === null;

/** The page's line, for a control's aria-describedby while its form reads; else nothing. */
export const readingId = (field: RowBinding<any>): string | false => rowReading(field) && readLineId(field.form.screen);

/** A row's root while its form reads, and only then: busy, for screen readers only. */
export const rowBusy = (field: RowBinding<any>): "true" | undefined => (rowReading(field) ? "true" : undefined);

/**
 * Why a row's control is off, drawn under the row only once the screen has read: while it reads, the page says
 * "Not read yet." once (PageView) and each control names that line as its description; the row draws nothing
 * there, so it keeps its final height. The control is still off then (`field.disabled()` answers "Not read yet.").
 * After a failed read the page's banner says why.
 */
export const rowWhy = (field: RowBinding<any>): (() => string | null) => () => (field.form.loaded() ? field.disabled() : null);

/**
 * Whether the row is pinned: a setting declared `pinnedWhenOverridden` (or a part whose own read point says so) that
 * its read point says is overridden. Its control is then off, it shows the value in force, and its why line carries
 * `<id>#pinned`.
 */
export const rowPinned = (field: RowBinding<any>): boolean => {
  const f = field.inForce();
  return f?.why === "overridden" && ("of" in field.decl || field.decl.pinnedWhenOverridden === true);
};

/** Whether the row is unavailable on this computer: declared `available` and its condition doesn't hold now. */
export const rowUnavailable = (field: RowBinding<any>): boolean => {
  const a = (field.decl as { available?: { because: string } }).available;
  return a !== undefined && field.form.loaded() && field.disabled() === a.because;
};

/** A row's why line (off for a reason): its words under the row, marked `#pinned` or `#unavailable` when so. */
export function WhyLine(props: { field: RowBinding<any>; fid: string }): JSX.Element {
  const why = rowWhy(props.field);
  return <Show when={why()}>{(w) => <span class="field-hint row-why" id={`${props.fid}-why`} data-item={whyMark(props.field)}>{w()}</span>}</Show>;
}

/** The value a row shows: the value in force while pinned, else the field's value. */
export const rowValue = <T,>(field: RowBinding<T>): T | undefined => (rowPinned(field) ? (field.inForce()!.value as T) : field.value());

/**
 * The value a control shows. Until its form has read it, or after the read failed, that is none: a switch stands
 * between on and off, a choice has nothing chosen and a select is empty, never a default drawn as the saved value.
 * The control is off then too (`field.disabled()`).
 */
export const drawnValue = <T,>(field: RowBinding<T>): T | undefined => (field.form.loaded() ? rowValue(field) : undefined);

/** A select's blank while its value isn't read (`drawnValue`): what shows is nothing, not its first option. */
export const UnreadOption = (props: { field: RowBinding<any> }): JSX.Element => (
  <Show when={!props.field.form.loaded()}>
    <option value="" selected hidden />
  </Show>
);

/** The why line's parity mark: `<id>#pinned` while the row is pinned, `<id>#unavailable` while this computer can't. */
export const whyMark = (field: RowBinding<any>): string | undefined =>
  rowPinned(field) ? `${field.decl.id}#pinned` : rowUnavailable(field) ? `${field.decl.id}#unavailable` : undefined;

/**
 * How a row's controls are off (item 119): a control off for a declared reason (a condition, pinned, not read yet) keeps
 * the native `disabled` attribute; one off because its own write runs (the binding's own "Saving…") uses
 * `aria-disabled` and ignores input instead, so keyboard focus stays on the control the person acted on. The look is
 * unchanged (base.css styles both).
 */
export interface ControlOff {
  /** Native `disabled` attribute: a declared reason, or the form not read yet. */
  disabled: boolean;
  /** `aria-disabled` while the row's own write runs (no native disabled, so focus stays on it). */
  ariaDisabled: "true" | undefined;
  /** Whether a change must be ignored now (a control drawn aria-disabled is not blocked by the browser). */
  ignore: boolean;
}

/** Whether `field` is off because its own write runs now: its form is saving (staged), or its own at-once write is. */
export function controlOff(field: RowBinding<any>): ControlOff {
  const why = field.disabled();
  if (why === null) return { disabled: false, ariaDisabled: undefined, ignore: false };
  // The form is writing now (staged or at once) and the binding says off: the control is off for its own write.
  const own = field.form.saving();
  if (own) return { disabled: false, ariaDisabled: "true", ignore: true };
  return { disabled: true, ariaDisabled: undefined, ignore: true };
}

export { changedId, checkboxChange, readLineId };

/** The reason an immediate field's own save failed, or null (`FieldBinding.atOnce`). */
export const atOnceFailure = (field: RowBinding<any>): string | null => {
  const s = field.atOnce();
  return s?.state === "failed" ? (s.failure.partial ? partialSaveWords(s.failure.message) : sentence(s.failure.message)) : null;
};

/** The description ids a row's control names, in order: the reading line, why off, the problem, the failed save, changed, then `more`. */
const describeIds = (field: RowBinding<any>, fid: string, why: () => string | null, problem: string | false | null | undefined, more: (string | false | undefined)[]) =>
  [readingId(field), why() && `${fid}-why`, problem, atOnceFailure(field) && `${fid}-failed`, field.dirty() && changedId(fid), ...more].filter(Boolean).join(" ") || undefined;

/** A row's description ids: the page's reading line, why it is off, its problem, why its save failed, that it changed, its hint. */
export function rowDescribedBy(field: RowBinding<any>, fid: string, why: () => string | null): () => string {
  return () => describeIds(field, fid, why, field.problem() && `${fid}-error`, [`${fid}-hint`])!;
}

/**
 * The hint and the when-line (its own parity part, `#applies`), then the lines a page adds
 * (`copy.notes`, each keyed by its parity part, on a line of its own; the one keyed `warning` with a warning icon).
 * A row draws no copy of its own.
 */
export function RowLines(props: { id: string; copy?: LinesCopy; state?: string; hint?: string }) {
  // A hint by the draft value (item 11): the words for this state stand in place of the row's hint, marked
  // `<id>#<key>` ("on"/"off" for a switch, the choice's key or its option's part); no words for it keeps the hint.
  const stateWords = (): string | undefined => (props.state !== undefined && props.copy?.byState ? props.copy.byState[props.state] : undefined);
  // Item 24: a select row's chosen option hint (or its outside hint) stands in place of the row's static hint.
  const hint = (): string | undefined => props.hint ?? props.copy?.hint;
  return (
    <>
      <Show
        when={stateWords()}
        fallback={
          /* The hint's own mark only when there is a hint: a mark on nothing would let a dropped hint pass R1. */
          <span class="row-applies" data-item={hint() ? `${props.id}#applies` : undefined}>
            <Show when={hint()}>{(h) => <>{h()} </>}</Show>
            <span data-when={props.id} />
          </span>
        }
      >
        {(words) => (
          <span class="row-applies">
            <span class="row-state" data-item={`${props.id}#${props.state}`}>
              {words()}
            </span>{" "}
            <span data-when={props.id} />
          </span>
        )}
      </Show>
      <For each={Object.entries(props.copy?.notes ?? {})}>
        {([part, text]) => (
          <>
            {" "}
            <span class={`row-note${part === "warning" ? " row-note-warning" : ""}`} data-item={`${props.id}#${part}`}>
              <Show when={part === "warning"}>
                <Icon name="alert-triangle" small />
              </Show>
              <span>{text}</span>
            </span>
          </>
        )}
      </For>
    </>
  );
}


/**
 * An immediate field's own save (`FieldBinding.atOnce`), drawn only on an immediate form's row: why its change didn't
 * save, under `<id>#failed` (its value is back to the saved one), and a polite "Saved." once it landed, for screen
 * readers only. Its status box is there from the start, so the announcement is heard.
 */
export function AtOnceLines(props: { field: RowBinding<any>; fid: string }): JSX.Element {
  const field = props.field;
  return (
    <Show when={field.form.saves === "immediate"}>
      <Show when={atOnceFailure(field)}>
        {(m) => (
          <span class="field-error row-failed" id={`${props.fid}-failed`} role="alert" data-item={`${field.decl.id}#failed`}>
            {m()}
          </span>
        )}
      </Show>
      <span class="visually-hidden" role="status">
        {field.atOnce()?.state === "saved" ? "Saved." : ""}
      </span>
    </Show>
  );
}

/** A switch's or choice's common tail: its problem, its hint by state (or the chosen option's), its why line and its immediate-save lines. */
export function RowTail(props: { field: RowBinding<any>; id: string; copy?: RowCopy<any>; fid: string; stateKey: () => string | undefined; hint?: () => string | undefined }) {
  return (
    <>
      <Show when={props.field.problem()}>{(p) => <span class="field-error" id={`${props.fid}-error`} data-item={`${props.id}#problems`}>{p()}</span>}</Show>
      <span class="field-hint row-hint" id={`${props.fid}-hint`}>
        <RowLines id={props.id} copy={props.copy as LinesCopy | undefined} state={props.field.form.loaded() ? props.stateKey() : undefined} hint={props.field.form.loaded() ? props.hint?.() : undefined} />
      </span>
      <WhyLine field={props.field} fid={props.fid} />
      <AtOnceLines field={props.field} fid={props.fid} />
    </>
  );
}

/** A switch (`tag`: a chip a screen draws right after its label; `end`: chips and buttons beside the switch; `name`: its
 * spoken name, when its label is the same in every row of a list; `label`: its words now, when they name something that can be renamed): the whole row is the target, the label first and the switch at the end. `copy.form: "checkbox"` draws
 * today's Profiles checkbox look instead (item 114: a checkbox with its label beside it, no switch track, no
 * role=switch). */
export function SwitchRow(props: RowProps<boolean> & { tag?: JSX.Element; end?: JSX.Element; name?: string; label?: string }) {
  return followField(props, SwitchRowFor);
}
function SwitchRowFor(props: RowProps<boolean> & { tag?: JSX.Element; end?: JSX.Element; name?: string; label?: string }) {
  const field = props.field;
  const id = field.decl.id;
  const fid = `setting-${id}`;
  const problem = () => field.problem();
  const why = rowWhy(field);
  const describedBy = rowDescribedBy(field, fid, why);
  const off = () => controlOff(field);
  const checkbox = () => (props.copy as { form?: string } | undefined)?.form === "checkbox";
  // Named by the row or the column it stands in: the switch alone, its words read aloud only, its press area still 44px.
  const bare = () => (props.copy as LinesCopy | undefined)?.hideLabel === true;
  const control = (role: "switch" | undefined) => (
    <input
      type="checkbox"
      role={role === "switch" ? "switch" : undefined}
      id={fid}
      checked={drawnValue(field) === true}
      ref={(el) => createEffect(() => (el.indeterminate = !field.form.loaded()))}
      disabled={off().disabled}
      aria-disabled={off().ariaDisabled}
      aria-invalid={problem() ? "true" : undefined}
      aria-label={props.name}
      aria-describedby={describedBy()}
      onClick={(e) => {
        if (off().ignore) e.preventDefault();
      }}
      onChange={(e) =>
        void checkboxChange(e.currentTarget, rowValue(field) === true, off().ignore, () => field.pick(e.currentTarget.checked))
      }
    />
  );
  return (
    <Show when={field.shown()}>
      <div class={`field form-switch row-switch${bare() ? " form-switch-bare" : ""}`} data-item={id} title={props.copy?.title} aria-busy={rowBusy(field)}>
        <Show
          when={checkbox()}
          fallback={
            <label class="toggle toggle-switch spread">
              <span class={bare() ? "toggle-text visually-hidden" : "toggle-text"}>
                <span class="toggle-title">{props.label ?? field.decl.label}</span>
              </span>
              {control("switch")}
              <span class="toggle-box" aria-hidden="true" />
            </label>
          }
        >
          {/* Today's Profiles checkbox (Toggle without switch): input, box, then its label beside it. */}
          <label class="toggle">
            {control(undefined)}
            <span class="toggle-box" aria-hidden="true" />
            <span>{field.decl.label}</span>
          </label>
        </Show>
        {props.tag}
        <Show when={field.dirty()}><ChangedMark fid={fid} /></Show>
        <Show when={props.end}>{(end) => <span class="form-row-end">{end()}</span>}</Show>
        <RowTail field={field} id={id} copy={props.copy} fid={fid} stateKey={() => (rowValue(field) === true ? "on" : "off")} />
      </div>
    </Show>
  );
}

/**
 * A choice: one card per declared choice, a round radio dot inside, an even outline when selected.
 * The options and their order are the declaration's; the words are the page's copy.
 */
export function ChoiceRow<T>(props: RowProps<T> & { choices?: readonly T[] }) {
  return followField(props, ChoiceRowFor);
}
function ChoiceRowFor<T>(props: RowProps<T> & { choices?: readonly T[] }) {
  const field = props.field;
  const id = field.decl.id;
  const choices = (): readonly T[] => props.choices ?? field.decl.choices ?? [];
  // Items 24 and 142 are the choice-select drawer's (item 147): a select row or one whose options come from another
  // setting's live value is drawn by CHOICE_SELECT_DRAWER (src/components/form/choice-select.tsx), never here.
  const asSelect = (props.copy as { as?: string } | undefined)?.as === "select";
  const optionsFrom = (field.decl as { optionsFrom?: unknown }).optionsFrom !== undefined;
  if (asSelect || optionsFrom) throw new Error(`settings kit: ${id} is a choice-select row: pass CHOICE_SELECT_DRAWER as rowDrawers.select`);
  const fid = `setting-${id}`;
  const problem = () => field.problem();
  const why = rowWhy(field);
  const off = () => controlOff(field);
  const repeatsSection = inTitledSection();
  // The group carries the row's lines; each radio names the page's reading line itself, as every control does.
  const describedBy = rowDescribedBy(field, fid, why);
  const words = (value: T): OptionCopy | undefined => {
    const choices = (props.copy as { choices?: Record<string, OptionCopy | undefined> } | undefined)?.choices;
    return choices?.[keyOf(value)];
  };
  /** The draft value's key for byState: its option's parity part when it names one, else its ChoiceKey. */
  const stateKey = (): string | undefined => {
    const v = rowValue(field);
    if (v === undefined) return undefined;
    return words(v)?.part ?? keyOf(v);
  };
  return (
    <Show when={field.shown()}>
      <fieldset class="field row-choice" data-item={id} title={props.copy?.title} aria-busy={rowBusy(field)} aria-describedby={describedBy()}>
        <legend class={repeatsSection(field.decl.label) ? "visually-hidden" : "field-label"}>{field.decl.label}</legend>
        <HeadedChangedMark fid={fid} dirty={field.dirty()} headed={repeatsSection(field.decl.label)} />
        <div class="choices">
          <For each={choices()}>
            {(value) => {
              const key = keyOf(value);
              const copy = words(value);
              const part = copy?.part ?? key;
              const on = () => field.form.loaded() && Object.is(rowValue(field), value);
              // The radio's name is the card's title only; its sentence is its description, not part of its name.
              const oid = `${fid}-${part}`;
              return (
                <label class="choice" data-item={`${id}#${part}`} data-disabled={field.disabled() !== null ? "true" : undefined}>
                  <input
                    type="radio"
                    name={fid}
                    value={key}
                    checked={on()}
                    disabled={off().disabled}
                    aria-disabled={off().ariaDisabled}
                    aria-invalid={problem() ? "true" : undefined}
                    aria-labelledby={`${oid}-title`}
                    aria-describedby={[readingId(field), copy?.hint && `${oid}-desc`, problem() && `${fid}-error`].filter(Boolean).join(" ") || undefined}
                    onClick={(e) => {
                      if (off().ignore) e.preventDefault();
                    }}
                    onChange={(e) => void checkboxChange(e.currentTarget, on(), off().ignore, () => field.pick(value))}
                  />
                  <span class="toggle-box" aria-hidden="true" />
                  <span class="choice-text">
                    <span class="choice-title" id={`${oid}-title`}>
                      {copy?.label ?? key}
                    </span>
                    <Show when={copy?.hint}>
                      {(hint) => (
                        <span class="choice-desc" id={`${oid}-desc`}>
                          {hint()}
                        </span>
                      )}
                    </Show>
                  </span>
                </label>
              );
            }}
          </For>
        </div>
        <RowTail field={field} id={id} copy={props.copy} fid={fid} stateKey={stateKey} />
      </fieldset>
    </Show>
  );
}

/**
 * Shared props for the two boxes: the label and hint elements are made once (never rebuilt as the
 * value changes, so the row keeps its element and focus while typed); value, error, disabled and
 * describedBy are getters, read by the kit field under its own reactive scope.
 */
export function boxProps<T>(field: RowBinding<T>, copy: LinesCopy | undefined, fid: string, id: string, unit?: string) {
  const why = rowWhy(field);
  const off = () => controlOff(field);
  const after = unit !== undefined ? <span class="field-hint">{unit}</span> : undefined;
  // A secret's box draws only what was typed into it: never what was read, picked or followed.
  const secret = field.decl.secret === true;
  return {
    id: fid,
    label: field.decl.label,
    labelExtra: (
      <Show when={field.dirty()}><ChangedMark fid={fid} /></Show>
    ),
    hint: <RowLines id={id} copy={copy} />,
    // Item 75: a text box whose label is read aloud only (the section heading or editor row already says it).
    hideLabel: copy?.hideLabel,
    // A setting with nothing of its own here follows a wider value: the box shows that value, greyed, as its
    // placeholder; else the page's placeholder. A secret's is always the page's.
    get placeholder() {
      const f = secret ? undefined : field.inForce();
      return f?.why === "inherited" && f.value != null ? textOf(field.decl, f.value) : (copy as { placeholder?: string } | undefined)?.placeholder;
    },
    rule: field.decl.rule,
    ...(after ? { after, afterClass: "form-number" } : {}),
    get value() {
      // In this order: a secret draws only what was typed (never a stored or in-force value); a pinned row its value
      // in force; any other what the field says.
      if (secret) return typedOf(field) ?? "";
      return rowPinned(field) ? textOf(field.decl, field.inForce()!.value) : field.text();
    },
    get error() {
      return field.problem();
    },
    // The field binding says the problem, over what was typed: the box never checks the rule again.
    errorOnly: true,
    errorMark: `${id}#problems`,
    get disabled() {
      return off().disabled;
    },
    get "aria-disabled"() {
      return off().ariaDisabled;
    },
    // Item 133: a box held while its own write runs is readOnly too, so typing is blocked (and keeps focus).
    // Undefined when not held: a false boolean attribute renders readOnly="false", which still makes the box read-only.
    get readOnly() {
      return off().ariaDisabled === "true" ? true : undefined;
    },
    get describedBy() {
      return describeIds(field, fid, why, false, []);
    },
    onInput: (raw: string) => {
      if (off().ignore) return;
      field.input(raw);
    },
  };
}

/** A number: one line of text kept exactly as typed ("1e", "-"), numeric keyboard, its rule's sentence. */
export function NumberRow<T extends number | null>(props: RowProps<T>) {
  return followField(props, NumberRowFor);
}
function NumberRowFor<T extends number | null>(props: RowProps<T>) {
  const field = props.field;
  const id = field.decl.id;
  const fid = `setting-${id}`;
  const why = rowWhy(field);
  const box = boxProps(field, props.copy as LinesCopy | undefined, fid, id, (props.copy as { unit?: string } | undefined)?.unit);
  return (
    <Show when={field.shown()}>
      <div class="row-number" data-item={id} title={props.copy?.title} aria-busy={rowBusy(field)}>
        <NumberField {...box} row="short" inputClass="input-num" />
        <WhyLine field={field} fid={fid} />
        <AtOnceLines field={field} fid={fid} />
      </div>
    </Show>
  );
}

/**
 * Enter in a text box on an immediate form: its commit. What was typed saves now, through the form's own save, when
 * the field takes it and it changed; a red box keeps its sentence and saves nothing. Never a save per key.
 */
export function commitText(field: RowBinding<any>): Promise<SaveOutcome> | null {
  if (field.form.saves !== "immediate" || field.problem() !== null || !field.dirty() || field.disabled() !== null) return null;
  return field.form.save();
}

/**
 * A text box: one line, or a long text box when its rule allows a long text (over a thousand characters). A secret's
 * box (a key) hides what was typed and is never spellchecked or filled in. On an immediate form, Enter commits it
 * (`commitText`); the screen's own button may commit it too, through `field.form.save()`.
 */
export function TextRow<T extends string | null>(props: RowProps<T>) {
  return followField(props, TextRowFor);
}
function TextRowFor<T extends string | null>(props: RowProps<T>) {
  const field = props.field;
  const id = field.decl.id;
  const fid = `setting-${id}`;
  const why = rowWhy(field);
  const rule = field.decl.rule;
  // A page may ask for a box of several lines (`copy.lines`); a rule allowing a long text is one by itself.
  const rows = (props.copy as { lines?: { rows: number } } | undefined)?.lines?.rows;
  const long = rows !== undefined || (rule?.kind === "text" && rule.max >= 1000);
  const box = boxProps(field, props.copy as LinesCopy | undefined, fid, id);
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== "Enter" || e.isComposing || field.form.saves !== "immediate") return;
    e.preventDefault();
    void commitText(field);
  };
  return (
    <Show when={field.shown()}>
      <div class="row-text" data-item={id} title={props.copy?.title} aria-busy={rowBusy(field)}>
        {long ? (
          <TextArea {...box} row="wide" rows={rows} />
        ) : field.decl.secret === true ? (
          <TextField {...box} row="column" type="password" autocomplete="off" spellcheck={false} onKeyDown={onKeyDown} />
        ) : (
          <TextField {...box} row="column" onKeyDown={onKeyDown} />
        )}
        <WhyLine field={field} fid={fid} />
        <AtOnceLines field={field} fid={fid} />
        {/* Item 49(1): a secret's stored line, while a value is kept and nothing is being typed; hidden once saved. */}
        <Show when={field.decl.secret === true && field.stored() && !field.dirty() ? props.copy?.stored : undefined}>
          {(line) => (
            <span class="field-hint row-stored" data-item={`${id}#stored`}>
              {line()}
            </span>
          )}
        </Show>
      </div>
    </Show>
  );
}

/** A model list's "couldn't check" banner (item 107, contract change 13): plain words in `copy`, drawn under
 * `<id>#options-unchecked` while `failed`, its Check Again calling `retry` exactly once per press. A model row draws it
 * over its `copy.unchecked`; the Editor host draws an editor's over the editor item's `copy.unchecked`.
 */
export function UncheckedBanner(props: { id: string; copy: UncheckedCopy; failed: boolean; retry?: () => void; disabled?: boolean; describedBy?: string }): JSX.Element {
  return (
    <Show when={props.failed}>
      <div data-item={`${props.id}#options-unchecked`}>
        <Banner
          tone="warn"
          title={props.copy.title}
          body={props.copy.body}
          action={
            <button
              type="button"
              class="button button-sm"
              aria-describedby={props.describedBy || undefined}
              disabled={props.disabled}
              onClick={() => props.retry?.()}
            >
              {props.copy.retry}
            </button>
          }
        />
      </div>
    </Show>
  );
}

