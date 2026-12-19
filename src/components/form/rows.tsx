/**
 * Settings kit rows (gate G1): switch, choice, number, text, fact and button, each over a declared
 * handle from shared/settings-kit/field.ts.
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
 * .toggle-text .toggle-title .toggle-desc .num-line .confirm .confirm-actions, and a fieldset.field reset.
 */
import { createContext, createSignal, For, Match, Show, Switch, useContext, type JSX } from "solid-js";
import type {
  ActionBinding,
  ButtonBinding,
  ButtonRowProps,
  ConfirmAnswer,
  ConfirmAsk,
  ConfirmOptionAsk,
  ConfirmQuestion,
  FactBinding,
  FactRowProps,
  FieldBinding,
  RowBinding,
  OptionCopy,
  RowCopy,
  RowProps,
  SaveOutcome,
  UncheckedCopy,
} from "../../../shared/settings-kit";
import type { ConfirmGate } from "../../../shared/settings/declare";
import { actionLook, fillConfirmName, fillTemplate } from "../../lib/settings-kit/actions";
import { textOf, typedOf } from "../../lib/settings-kit/form";
import { optionsFromKey, optionsFromLabel } from "../../lib/settings-kit/options-from";
import { NumberField, TextArea, TextField } from "./index";
import { Banner, Icon } from "../ui";
import type { IconName } from "../../lib/icon-names";
import { checkAgain } from "./model-catalog";

/** A choice value as its copy key: "eager", "30", "null". */
const keyOf = (value: unknown): string => (value === null ? "null" : String(value));

/** The copy of a page's row, loosely, for the shared parts (hint, hints by state and notes, the row's title). */
export type LinesCopy = { hint?: string; notes?: Readonly<Record<string, string>>; title?: string; byState?: { readonly [K in string]?: string } };

/**
 * The word a changed row carries (J-008): dot and word, never a bar or an underline. Both parts are hidden from the
 * label's name, so the row's name stays its label. The control names the plain word (`changedId`, visually hidden)
 * in its aria-describedby, which still reads it: "Changed" as written, never the chip's styled capitals.
 */
export function ChangedMark(props: { fid: string }) {
  return (
    <>
      <span class="chip row-changed" aria-hidden="true">
        <i class="chip-dot" aria-hidden="true" />
        Changed
      </span>
      <span class="visually-hidden" id={changedId(props.fid)} aria-hidden="true">
        Changed
      </span>
    </>
  );
}

/** The id of a row's Changed word, for its control's aria-describedby. */
export const changedId = (fid: string): string => `${fid}-changed`;

/** The id of the page's one "Not read yet." line (PageView), which every control names while its form reads. */
export const readLineId = (screen: string): string => `settings-${screen}-not-read`;

/**
 * The page's reading state for rows that have no form of their own (a button row): its screen, for the line's id,
 * and whether any of its forms reads now. PageView provides it; a row drawn alone reads as never reading.
 */
const PageReading = createContext<{ screen: string; reading: () => boolean; failed?: () => boolean } | null>(null);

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

/**
 * Why a row's control is off, drawn under the row only once the screen has read: while it reads, the page says
 * "Not read yet." once (PageView) and each control names that line as its description; the row draws nothing
 * there, so it keeps its final height. The control is still off then (`field.disabled()` answers "Not read yet.").
 * After a failed read the page's banner says why.
 */
export function rowWhy(field: RowBinding<any>): () => string | null {
  return () => (field.form.loaded() ? field.disabled() : null);
}

/**
 * Whether the row is pinned: a setting declared `pinnedWhenOverridden` (or a part whose own read point says so) that
 * its read point says is overridden. Its control is then off, it shows the value in force, and its why line carries
 * `<id>#pinned`.
 */
export const rowPinned = (field: RowBinding<any>): boolean => {
  const f = field.inForce();
  if (f?.why !== "overridden") return false;
  return "of" in field.decl ? true : field.decl.pinnedWhenOverridden === true;
};

/** The value a row shows: the value in force while pinned, else the field's value. */
export const rowValue = <T,>(field: RowBinding<T>): T | undefined => (rowPinned(field) ? (field.inForce()!.value as T) : field.value());

/** Whether the row is unavailable on this computer: declared `available` and its condition doesn't hold now. */
export const rowUnavailable = (field: RowBinding<any>): boolean => {
  const a = (field.decl as { available?: { because: string } }).available;
  return a !== undefined && field.form.loaded() && field.disabled() === a.because;
};

/** The why line's parity mark: `<id>#pinned` while the row is pinned, `<id>#unavailable` while this computer can't. */
export const whyMark = (field: RowBinding<any>): string | undefined =>
  rowPinned(field) ? `${field.decl.id}#pinned` : rowUnavailable(field) ? `${field.decl.id}#unavailable` : undefined;

/** A row's root while its form reads, and only then: busy, for screen readers only. */
export const rowBusy = (field: RowBinding<any>): "true" | undefined => (rowReading(field) ? "true" : undefined);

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

/**
 * A checkbox or radio change (items 119, 128): while its control is off (aria-disabled), the browser still toggles the
 * box; put it back to `was` so nothing visibly flips, apply nothing, and report false. Otherwise apply the change.
 */
export function checkboxChange(box: { checked: boolean }, was: boolean, ignore: boolean, apply: () => void): boolean {
  if (ignore) {
    box.checked = was;
    return false;
  }
  apply();
  return true;
}

/** The reason an immediate field's own save failed, or null (`FieldBinding.atOnce`). */
export const atOnceFailure = (field: RowBinding<any>): string | null => {
  const s = field.atOnce();
  return s?.state === "failed" ? s.failure.message : null;
};

/** A row's description ids: the page's reading line, why it is off, its problem, why its save failed, that it changed, its hint. */
export function rowDescribedBy(field: RowBinding<any>, fid: string, why: () => string | null, opts: { reading?: boolean } = {}): () => string {
  return () =>
    [opts.reading !== false && readingId(field), why() && `${fid}-why`, field.problem() && `${fid}-error`, atOnceFailure(field) && `${fid}-failed`, field.dirty() && changedId(fid), `${fid}-hint`]
      .filter(Boolean)
      .join(" ");
}

/**
 * The hint and the when-line (its own parity part, `#applies`), then the lines a page adds
 * (`copy.notes`, each keyed by its parity part). A row draws no copy of its own.
 */
export function RowLines(props: { id: string; copy?: LinesCopy; state?: string; hint?: string }) {
  // A hint by the draft value (item 11): the words for this state stand in place of the row's hint, marked
  // `<id>#<key>` ("on"/"off" for a switch, the choice's key or its option's part); no words for it keeps the hint.
  const stateWords = (): string | undefined => (props.state !== undefined ? props.copy?.byState?.[props.state] : undefined);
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
            <span class="row-when" data-when={props.id} />
          </span>
        }
      >
        {(words) => (
          <span class="row-applies">
            <span class="row-state" data-item={`${props.id}#${props.state}`}>
              {words()}
            </span>{" "}
            <span class="row-when" data-when={props.id} />
          </span>
        )}
      </Show>
      <For each={Object.entries(props.copy?.notes ?? {})}>
        {([part, text]) => (
          <>
            {" "}
            <span class="row-note" data-item={`${props.id}#${part}`}>
              {text}
            </span>
          </>
        )}
      </For>
    </>
  );
}

/** A reason as one sentence. */
const sentence = (text: string): string => (/[.?!]$/.test(text) ? text : `${text}.`);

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
            {sentence(m())}
          </span>
        )}
      </Show>
      <span class="visually-hidden" role="status">
        {field.atOnce()?.state === "saved" ? "Saved." : ""}
      </span>
    </Show>
  );
}

/** A switch: the whole row is the target, the label first and the switch at the end. `copy.form: "checkbox"` draws
 * today's Profiles checkbox look instead (item 114: a checkbox with its label beside it, no switch track, no
 * role=switch). */
export function SwitchRow(props: RowProps<boolean>) {
  const field = props.field;
  const id = field.decl.id;
  const fid = `setting-${id}`;
  const problem = () => field.problem();
  const why = rowWhy(field);
  const describedBy = rowDescribedBy(field, fid, why);
  const off = () => controlOff(field);
  const checkbox = () => (props.copy as { form?: string } | undefined)?.form === "checkbox";
  const text = () => field.decl.label;
  const control = (role: "switch" | undefined) => (
    <input
      type="checkbox"
      role={role === "switch" ? "switch" : undefined}
      id={fid}
      checked={rowValue(field) === true}
      disabled={off().disabled}
      aria-disabled={off().ariaDisabled}
      aria-invalid={problem() ? "true" : undefined}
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
      <div class="field setrow row-switch" data-item={id} title={props.copy?.title} aria-busy={rowBusy(field)}>
        <Show
          when={checkbox()}
          fallback={
            <>
              <label class="toggle toggle-switch spread">
                <span class="toggle-text">
                  <span class="toggle-title">{text()}</span>
                </span>
                {control("switch")}
                <span class="toggle-box" aria-hidden="true" />
              </label>
              <Show when={field.dirty()}><ChangedMark fid={fid} /></Show>
            </>
          }
        >
          {/* Today's Profiles checkbox (Toggle without switch): input, box, then its label beside it. */}
          <>
            <label class="toggle">
              {control(undefined)}
              <span class="toggle-box" aria-hidden="true" />
              <span>{text()}</span>
            </label>
            <Show when={field.dirty()}><ChangedMark fid={fid} /></Show>
          </>
        </Show>
        <Show when={problem()}>{(p) => <span class="field-error" id={`${fid}-error`} data-item={`${id}#problems`}>{p()}</span>}</Show>
        <span class="field-hint row-hint" id={`${fid}-hint`}>
          <RowLines id={id} copy={props.copy as LinesCopy | undefined} state={rowValue(field) === true ? "on" : "off"} />
        </span>
        <Show when={why()}>{(w) => <span class="field-hint row-why" id={`${fid}-why`} data-item={whyMark(field)}>{w()}</span>}</Show>
        <AtOnceLines field={field} fid={fid} />
      </div>
    </Show>
  );
}

/**
 * A choice: one card per declared choice, a round radio dot inside, an even outline when selected.
 * The options and their order are the declaration's; the words are the page's copy.
 */
export function ChoiceRow<T>(props: RowProps<T>) {
  const field = props.field;
  const id = field.decl.id;
  const fid = `setting-${id}`;
  const problem = () => field.problem();
  const why = rowWhy(field);
  const off = () => controlOff(field);
  // The group carries the row's lines; each radio names the page's reading line itself, as every control does.
  const describedBy = rowDescribedBy(field, fid, why);
  // Item 142: options from another setting's live value (`decl.optionsFrom`): the elements' keys and labels, the
  // chosen pick written through field.pick. Otherwise the declaration's own choices and the page's words.
  const of = (): { readonly setting: string; readonly key: string; readonly label: string } | undefined => (field.decl as { optionsFrom?: { readonly setting: string; readonly key: string; readonly label: string } }).optionsFrom;
  const fromSource = (): boolean => of() !== undefined;
  const words = (value: T): OptionCopy | undefined => {
    const choices = (props.copy as { choices?: Record<string, OptionCopy | undefined> } | undefined)?.choices;
    return choices?.[keyOf(value)];
  };
  const choices = (): readonly T[] => (fromSource() ? (field.options() as readonly T[]) : ((field.decl.choices ?? []) as readonly T[]));
  /** An option's key: its choice key, or the source element's key field (item 142). */
  const optKey = (value: T): string => (fromSource() ? optionsFromKey(of()!, value) : keyOf(value));
  /** An option's visible label: the page's words for that choice, or the source element's label field. */
  const optLabel = (value: T): string => (fromSource() ? optionsFromLabel(of()!, value) : (words(value)?.label ?? keyOf(value)));
  /** Its parity part: the choice's OptionCopy.part or key, or the source element's key. */
  const optPart = (value: T): string => (fromSource() ? optKey(value) : (words(value)?.part ?? keyOf(value)));
  /** Whether `value` is the draft's value: by key for a source option (fresh pick objects each render), else by value. */
  const isChosen = (value: T): boolean => {
    const v = rowValue(field);
    if (v === undefined) return false;
    return fromSource() ? (v !== null && optKey(v) === optKey(value)) : Object.is(v, value);
  };
  /** The draft value's key for byState: its option's parity part when it names one, else its ChoiceKey. */
  const stateKey = (): string | undefined => {
    if (fromSource()) return undefined;
    const v = rowValue(field);
    if (v === undefined) return undefined;
    return words(v)?.part ?? keyOf(v);
  };
  // Item 24: a choice row drawn as a native select (`copy.as: "select"`); the chosen option's hint is drawn under the
  // box, and a stored value outside the declared choices is listed and named by the plain-data `outside` template.
  const asSelect = (): boolean => (props.copy as { as?: string } | undefined)?.as === "select";
  const isOutside = (): boolean => {
    if (fromSource()) return false;
    const v = rowValue(field);
    return v !== undefined && !choices().some((c) => Object.is(c, v));
  };
  const filled = (template: string, what: string): string => fillTemplate(id, template, props.values?.(rowValue(field) as T), what);
  const outsideLabel = (): string => {
    const t = (props.copy as { outside?: string } | undefined)?.outside;
    if (t === undefined) throw new Error(`settings kit: ${id} has a stored value outside its choices: give copy.outside (its label)`);
    return filled(t, "outside label");
  };
  const chosenHint = (): string | undefined => {
    if (isOutside()) {
      const t = (props.copy as { outsideHint?: string } | undefined)?.outsideHint;
      return t === undefined ? undefined : filled(t, "outside hint");
    }
    if (fromSource()) return undefined;
    const v = rowValue(field);
    return v === undefined ? undefined : words(v)?.hint;
  };
  return (
    <Show when={field.shown()}>
      <fieldset class={asSelect() ? "field row-choice row-select" : "field row-choice"} data-item={id} title={props.copy?.title} aria-busy={rowBusy(field)} aria-describedby={describedBy()}>
        <legend class="field-label">{field.decl.label}</legend>
        <Show when={field.dirty()}><ChangedMark fid={fid} /></Show>
        <Show
          when={asSelect()}
          fallback={
            <div class="choices">
              <For each={choices()}>
                {(value) => {
                  const key = optKey(value);
                  const copy = fromSource() ? undefined : words(value);
                  const part = optPart(value);
                  // The radio's name is the card's title only; its sentence is its description, not part of its name.
                  const oid = `${fid}-${key}`;
                  return (
                    <label class="choice" data-item={`${id}#${part}`} data-disabled={field.disabled() !== null ? "true" : undefined}>
                      <input
                        type="radio"
                        name={fid}
                        value={key}
                        checked={isChosen(value)}
                        disabled={off().disabled}
                        aria-disabled={off().ariaDisabled}
                        aria-invalid={problem() ? "true" : undefined}
                        aria-labelledby={`${oid}-title`}
                        aria-describedby={[readingId(field), copy?.hint && `${oid}-desc`, problem() && `${fid}-error`].filter(Boolean).join(" ") || undefined}
                        onClick={(e) => {
                          if (off().ignore) e.preventDefault();
                        }}
                        onChange={(e) =>
                          void checkboxChange(e.currentTarget, isChosen(value), off().ignore, () => field.pick(value))
                        }
                      />
                      <span class="toggle-box" aria-hidden="true" />
                      <span class="choice-text">
                        <span class="choice-title" id={`${oid}-title`}>
                          {optLabel(value)}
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
          }
        >
          <div class="select-wrap">
            <select
              class="select"
              id={fid}
              disabled={off().disabled}
              aria-disabled={off().ariaDisabled}
              aria-invalid={problem() ? "true" : undefined}
              aria-describedby={describedBy() || undefined}
              onChange={(e) => {
                if (off().ignore) return;
                const next = choices().find((c) => optKey(c) === e.currentTarget.value);
                if (next !== undefined) field.pick(next);
              }}
            >
              <For each={choices()}>
                {(value) => {
                  const key = optKey(value);
                  return (
                    <option value={key} data-item={`${id}#${optPart(value)}`} selected={isChosen(value)}>
                      {optLabel(value)}
                    </option>
                  );
                }}
              </For>
              <Show when={isOutside()}>
                <option value={keyOf(rowValue(field))} data-item={`${id}#outside`} selected>
                  {outsideLabel()}
                </option>
              </Show>
            </select>
            <span class="select-caret" aria-hidden="true">
              ▾
            </span>
          </div>
        </Show>
        <Show when={problem()}>{(p) => <span class="field-error" id={`${fid}-error`} data-item={`${id}#problems`}>{p()}</span>}</Show>
        <span class="field-hint row-hint" id={`${fid}-hint`}>
          <RowLines id={id} copy={props.copy as LinesCopy | undefined} state={asSelect() ? undefined : stateKey()} hint={asSelect() ? chosenHint() : undefined} />
        </span>
        <Show when={why()}>{(w) => <span class="field-hint row-why" id={`${fid}-why`} data-item={whyMark(field)}>{w()}</span>}</Show>
        <AtOnceLines field={field} fid={fid} />
      </fieldset>
    </Show>
  );
}

/**
 * Shared props for the two boxes: the label and hint elements are made once (never rebuilt as the
 * value changes, so the row keeps its element and focus while typed); value, error, disabled and
 * describedBy are getters, read by the kit field under its own reactive scope.
 */
function boxProps<T>(field: RowBinding<T>, copy: LinesCopy | undefined, fid: string, id: string, unit?: string) {
  const why = rowWhy(field);
  const off = () => controlOff(field);
  const label = field.decl.label;
  // The label is the name alone; Changed stays separate visible text beside it, described by the control (changedId).
  const labelExtra = (
    <Show when={field.dirty()}><ChangedMark fid={fid} /></Show>
  );
  const hint = <RowLines id={id} copy={copy} />;
  const after = unit !== undefined ? <span class="field-hint">{unit}</span> : undefined;
  // A secret's box draws only what was typed into it: never what was read, picked or followed.
  const secret = field.decl.secret === true;
  return {
    id: fid,
    class: "settings-field",
    label,
    labelExtra,
    hint,
    // A setting with nothing of its own here follows a wider value: the box shows that value, greyed, as its
    // placeholder; else the page's placeholder. A secret's is always the page's.
    get placeholder() {
      const f = secret ? undefined : field.inForce();
      return f?.why === "inherited" && f.value !== null && f.value !== undefined ? textOf(field.decl, f.value) : (copy as { placeholder?: string } | undefined)?.placeholder;
    },
    rule: field.decl.rule,
    ...(after ? { after, afterClass: "num-line" } : {}),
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
      return [readingId(field), why() && `${fid}-why`, atOnceFailure(field) && `${fid}-failed`, field.dirty() && changedId(fid)].filter(Boolean).join(" ") || undefined;
    },
    onInput: (raw: string) => {
      if (off().ignore) return;
      field.input(raw);
    },
  };
}

/** A number: one line of text kept exactly as typed ("1e", "-"), numeric keyboard, its rule's sentence. */
export function NumberRow<T extends number | null>(props: RowProps<T>) {
  const field = props.field;
  const id = field.decl.id;
  const fid = `setting-${id}`;
  const why = rowWhy(field);
  const box = boxProps(field, props.copy as LinesCopy | undefined, fid, id, (props.copy as { unit?: string } | undefined)?.unit);
  return (
    <Show when={field.shown()}>
      <div class="row-number" data-item={id} title={props.copy?.title} aria-busy={rowBusy(field)}>
        <NumberField {...box} inputClass="input-num" />
        <Show when={why()}>{(w) => <span class="field-hint row-why" id={`${fid}-why`} data-item={whyMark(field)}>{w()}</span>}</Show>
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
  const field = props.field;
  const id = field.decl.id;
  const fid = `setting-${id}`;
  const why = rowWhy(field);
  const rule = field.decl.rule;
  const long = rule?.kind === "text" && rule.max >= 1000;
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
          <TextArea {...box} />
        ) : field.decl.secret === true ? (
          <TextField {...box} type="password" autocomplete="off" spellcheck={false} onKeyDown={onKeyDown} />
        ) : (
          <TextField {...box} onKeyDown={onKeyDown} />
        )}
        <Show when={why()}>{(w) => <span class="field-hint row-why" id={`${fid}-why`} data-item={whyMark(field)}>{w()}</span>}</Show>
        <AtOnceLines field={field} fid={fid} />
      </div>
    </Show>
  );
}

/**
 * A read-only fact: its label, then one value slot that says what it says now, or that it is still reading, or why
 * its read failed. A fact has a read of its own, which lands or fails on its own, so it keeps its own "Reading…";
 * but while the page's form read also runs and the fact has nothing yet, only the page's line speaks ("Not read
 * yet.") and the slot waits blank. The slot is the same one-line element in every state (blank: a no-break space),
 * so the row keeps its height when the value lands. The row is busy only while the fact's own read runs.
 */
export function FactRow(props: FactRowProps) {
  const fact: FactBinding = props.fact;
  const id = fact.decl.id;
  const page = useContext(PageReading);
  const waiting = () => fact.loading() && fact.text() === null && page !== null && page.reading();
  // The page's read failed: its banner says so, and the fact adds nothing (no line, no error of its own).
  const quiet = () => page?.failed?.() === true;
  return (
    <div class="field row-fact" data-row={id} data-item={id} aria-busy={fact.loading() && !quiet() ? "true" : undefined}>
      <span class="field-label">{fact.decl.label}</span>
      <Show when={props.hint}>
        <span class="field-hint row-hint">{props.hint}</span>
      </Show>
      <span class="fact-value">
        <Switch fallback={fact.text() ?? "\u00a0"}>
          <Match when={waiting() || quiet()}>{"\u00a0"}</Match>
          <Match when={fact.loading()}>
            <span class="field-hint row-loading">Reading…</span>
          </Match>
          <Match when={fact.error()}>
            {(err) => (
              <span class="field-error" role="alert">
                {err()}
              </span>
            )}
          </Match>
        </Switch>
      </span>
    </div>
  );
}

/** A confirm option's props: the action whose question is open, the options offered, and their values. */
export interface ConfirmOptionsProps {
  /** The action's id: each option's mark is `<id>#<key>` (EXT-069: `extensions.remove#delete-data`). */
  id: string;
  /** The options the ask offered (ConfirmOptionAsk: key, label, default). */
  options: readonly ConfirmOptionAsk[];
  /** Each option's value by key; a key left out is its `default`. */
  values: Readonly<Record<string, boolean>>;
  /** A checkbox changed. */
  onChange(key: string, on: boolean): void;
  /** While the action runs or the screen is busy: the boxes wait. */
  disabled?: boolean;
}

/**
 * The checkboxes a button's confirm asks beside its question. ButtonRow draws them inline, and a screen that shows
 * its own confirm draws them the same way (its `ask` answers `{ yes, options }` from them), so no rebuilt screen
 * draws a raw checkbox. Each is labelled with its declared words, inside `<label class="confirm-option">` carrying
 * `data-item="<action id>#<key>"`, checked by `default` (or the value given).
 */
export function ConfirmOptions(props: ConfirmOptionsProps): JSX.Element {
  return (
    <Show when={props.options.length}>
      <div class="confirm-options">
        <For each={props.options}>
          {(o) => (
            <label class="confirm-option" data-item={`${props.id}#${o.key}`}>
              <input
                type="checkbox"
                checked={props.values[o.key] ?? o.default}
                aria-disabled={props.disabled ? "true" : undefined}
                onClick={(e) => {
                  if (props.disabled) e.preventDefault();
                }}
                onChange={(e) =>
                  void checkboxChange(e.currentTarget, props.values[o.key] ?? o.default, props.disabled === true, () => props.onChange(o.key, e.currentTarget.checked))
                }
              />
              <span class="confirm-option-label">{o.label}</span>
            </label>
          )}
        </For>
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
              onClick={() => checkAgain(props.retry)}
            >
              {props.copy.retry}
            </button>
          }
        />
      </div>
    </Show>
  );
}

/**
 * A button row's extra declared action inside an open confirm (item 65: General's "Read Their Notes"): drawn as its
 * own ButtonRow with its own mark and label from its declaration; its own ask is skipped (it runs where the confirm
 * already is), and it is off while it or the confirm's action runs.
 */
function confirmActionOf(binding: ActionBinding, parent: ButtonBinding): ActionBinding {
  return {
    decl: binding.decl,
    press: () => binding.press(async () => true),
    running: () => binding.running(),
    error: () => binding.error(),
    disabled: () => binding.disabled() ?? (parent.running() ? "Saving…" : null),
    asking: () => binding.asking(),
    typed: () => binding.typed(),
    input: (raw: string) => binding.input(raw),
  };
}

/**
 * One confirm group, drawn by a ButtonRow's inline confirm and by a row-raised confirm (RowConfirm, item 142): the
 * question's lines, the gate's input (item 110), the declared options' checkboxes (item 62), the yes and Cancel
 * buttons, and an optional declared action inside it (confirmAction). Marks: the group `<id>#<question part>` (default
 * "confirm"), yes `<id>#<yes part>` (default "now"), Cancel `<id>#<cancel part>` (default "cancel"), an optional wrapper
 * around the buttons `<id>#<actions part>`; the gate input `<id>#input`.
 */
export interface ConfirmBoxParts {
  question?: string;
  yes?: string;
  cancel?: string;
  actions?: string;
}

export interface ConfirmBoxProps {
  /** The declaration's id: every mark starts with it. */
  id: string;
  /** What is asked now: the question (one line or several), offered options, gate and declared name. */
  ask: ConfirmAsk;
  /** The yes button's visible words (the action's label, a placement's confirm word, a row's judge word). */
  confirmLabel: string;
  /** The Cancel button's words; left out, "Cancel". */
  cancelLabel?: string;
  /** The group's accessible name (already resolved from placement or declaration). */
  groupName: string;
  parts?: ConfirmBoxParts;
  /** The gate's text now and its input handler (item 110). */
  typed?: string;
  onTyped?: (raw: string) => void;
  /** Off while the action runs (the yes waits, its presses ignored). */
  busy?: boolean;
  /** A declared action drawn inside the confirm (ButtonRow's confirmAction). */
  renderExtra?: () => JSX.Element;
  extraBeforeCancel?: boolean;
  /** Answered: yes with every option's value and the gate's text; false on Cancel. */
  onAnswer(answer: ConfirmAnswer): void;
}

export function ConfirmBox(props: ConfirmBoxProps): JSX.Element {
  const a = props.ask;
  const [chosen, setChosen] = createSignal<Readonly<Record<string, boolean>>>({});
  const questionLines = (): readonly string[] => (typeof a.question === "string" ? [a.question] : a.question);
  const gateOpen = (): boolean => a.gate !== undefined && (props.typed ?? "") !== a.gate.word;
  const chosenOptions = (): Record<string, boolean> => Object.fromEntries(a.options.map((o) => [o.key, chosen()[o.key] ?? o.default]));
  const reply = (yes: boolean) => {
    if (props.busy) return;
    if (yes && gateOpen()) return;
    props.onAnswer(yes ? { yes: true, options: chosenOptions(), ...(a.gate ? { typed: props.typed ?? "" } : {}) } : false);
  };
  return (
    <div class="confirm" role="group" aria-label={props.groupName} data-item={`${props.id}#${props.parts?.question ?? "confirm"}`}>
      <For each={questionLines()}>{(line) => <p>{line}</p>}</For>
      <Show when={a.gate}>
        {(g) => (
          <div data-item={`${props.id}#input`}>
            <TextField
              id={`${props.id}-gate`}
              label={g().label}
              value={props.typed ?? ""}
              onInput={(v) => {
                if (!props.busy) props.onTyped?.(v);
              }}
              aria-disabled={props.busy ? "true" : undefined}
              readOnly={props.busy ? true : undefined}
            />
          </div>
        )}
      </Show>
      <ConfirmOptions
        id={props.id}
        options={a.options}
        values={chosen()}
        onChange={(key, on) => setChosen((c) => ({ ...c, [key]: on }))}
        disabled={props.busy}
      />
      <div class="confirm-actions" data-item={props.parts?.actions !== undefined ? `${props.id}#${props.parts.actions}` : undefined}>
        <button
          type="button"
          class="button"
          data-item={`${props.id}#${props.parts?.yes ?? "now"}`}
          disabled={gateOpen()}
          aria-disabled={props.busy || gateOpen() ? "true" : undefined}
          onClick={() => reply(true)}
        >
          {props.confirmLabel}
        </button>
        <Show when={props.extraBeforeCancel === true}>{props.renderExtra?.()}</Show>
        <button type="button" class="button button-ghost" data-item={`${props.id}#${props.parts?.cancel ?? "cancel"}`} onClick={() => reply(false)}>
          {props.cancelLabel ?? "Cancel"}
        </button>
      </div>
      <Show when={props.extraBeforeCancel !== true}>{props.renderExtra?.()}</Show>
    </div>
  );
}

/**
 * A button: its declared label, pressed through the binding (which asks the declaration's question
 * first, through the inline confirm below, with its declared options beside it), saying when it is
 * running, why it can't be pressed, and why the last press failed.
 */
export function ButtonRow(props: ButtonRowProps) {
  const action: ButtonBinding = props.action;
  const id = action.decl.id;
  let answer: ((reply: ConfirmAnswer) => void) | null = null;
  // The open confirm lives on the binding (item 65): createAction sets asking() before calling this ask, clears it on
  // the answer, a cancel and the visit's end; a named state opens it by calling action.press with an ask that waits.
  const ask = (_q: ConfirmQuestion, _options: readonly ConfirmOptionAsk[], _gate?: ConfirmGate) =>
    new Promise<ConfirmAnswer>((resolve) => {
      answer = resolve;
    });
  const asking = () => action.asking();
  const press = () => {
    void action.press(ask);
  };
  // While its page reads and it is off, it waits as a field row does: it names the page's one "Not read yet." line,
  // draws no why line of its own, and its row is busy until the read ends.
  const page = useContext(PageReading);
  const reading = () => page !== null && page.reading() && action.disabled() !== null;
  const why = () => (reading() ? null : action.disabled());
  const whyId = `action-${id}-why`;
  // What it says while it runs, and whether the screen leaves it out now (createAction's options).
  const look = actionLook(action);
  // Its visible words (item 82: a per-placement label), its accessible name (item 78: a per-row name) and its look
  // (item 90: base.css classes only; item 142 adds "primary"). Read on each render, so a view's live label words change.
  const label = (): string => props.label ?? action.decl.label;
  const name = (): string => props.name ?? label();
  // Item 139: the button's icon and small look, from the placement or the part declaration (placement wins); item 142:
  // the look too.
  const declLook = (): { icon?: string; iconSmall?: boolean; size?: "sm"; look?: "destructive" | "quiet" | "primary" } =>
    action.decl as unknown as { icon?: string; iconSmall?: boolean; size?: "sm"; look?: "destructive" | "quiet" | "primary" };
  const icon = (): string | undefined => props.icon ?? declLook().icon;
  const iconSmall = (): boolean => props.iconSmall ?? declLook().iconSmall ?? false;
  const size = (): "sm" | undefined => props.size ?? declLook().size;
  const lookName = (): "destructive" | "quiet" | "primary" | undefined => props.look ?? declLook().look;
  const lookClass = (): string =>
    `${lookName() === "destructive" ? " button-destructive" : lookName() === "quiet" ? " button-ghost" : lookName() === "primary" ? " button-primary" : ""}${size() === "sm" ? " button-sm" : ""}`;
  // Item 142: a button off for a declared reason may opt to stay focusable (aria-disabled, the reason described, presses
  // ignored as item 119 does); left out, it keeps the native disabled attribute.
  const declaredOff = (): boolean => action.disabled() !== null;
  const focusableOff = (): boolean => props.focusableWhenDisabled === true && declaredOff();
  return (
    <Show when={!look.hidden()}>
      <div class="field row-button" data-row={id} data-item={id} aria-busy={reading() ? "true" : undefined}>
        <div class="cluster">
          <button
            type="button"
            class={`button${lookClass()}`}
            data-item={props.part ? `${id}#${props.part}` : undefined}
            title={props.title}
            aria-label={props.name}
            disabled={declaredOff() && !focusableOff()}
            aria-disabled={focusableOff() || (action.disabled() === null && action.running()) ? "true" : undefined}
            aria-busy={action.running() ? "true" : undefined}
            aria-describedby={[reading() && readLineId(page!.screen), why() && whyId].filter(Boolean).join(" ") || undefined}
            onClick={() => {
              if (action.disabled() !== null || action.running()) return;
              press();
            }}
          >
            <Show when={icon()}>{(name) => <Icon name={name() as IconName} small={iconSmall()} />}</Show>
            {icon() !== undefined ? " " : null}
            {action.running() && look.busy ? look.busy : label()}
          </button>
        </div>
        <Show when={props.hint}>
          <span class="field-hint row-hint">{props.hint}</span>
        </Show>
        <Show when={asking()}>
          {(a) => {
            const parts = () => props.confirmCopy?.parts;
            // Item 131: the confirm group's accessible name — this placement's plain-data name (its {…} filled from the
            // action's values), else the declaration's filled confirmName, else `${name}?` as before.
            const groupName = (): string => {
              const own = props.confirmCopy?.name;
              if (own !== undefined) return fillConfirmName(action, own);
              const declared = a().name;
              return declared !== undefined ? declared : `${name()}?`;
            };
            const Extra = () => <Show when={props.confirmAction}>{(ca) => <ButtonRow action={confirmActionOf(ca(), action)} />}</Show>;
            return (
              <ConfirmBox
                id={id}
                ask={a()}
                confirmLabel={props.confirmCopy?.confirm ?? label()}
                cancelLabel={props.confirmCopy?.cancel}
                groupName={groupName()}
                parts={parts()}
                typed={action.typed()}
                onTyped={(raw) => {
                  if (!action.running()) action.input(raw);
                }}
                busy={action.running()}
                renderExtra={props.confirmAction ? Extra : undefined}
                extraBeforeCancel={props.confirmActionBeforeCancel === true}
                onAnswer={(reply) => {
                  const resolve = answer;
                  answer = null;
                  resolve?.(reply);
                }}
              />
            );
          }}
        </Show>
        <Show when={action.error()}>
          {(err) => (
            <span class="field-error" role="alert">
              {err().message}
            </span>
          )}
        </Show>
        <Show when={why()}>
          {(w) => (
            <span class="visually-hidden row-why" id={whyId}>
              {w()}
            </span>
          )}
        </Show>
      </div>
    </Show>
  );
}
