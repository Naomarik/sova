/**
 * The form kit: every box, list and switch in Sova. A box keeps exactly what was typed; a value its
 * rule (shared/form-rules.ts) refuses is red with one sentence under it, limited text shows "n / most".
 * Base CSS classes only, no app state: src/card-toolkit re-exports it.
 */
import { createEffect, createMemo, createUniqueId, For, type JSX, Show, splitProps } from "solid-js";
import { Dynamic } from "solid-js/web";
import { count, measured, problemOf, type Rule } from "../../../shared/form-rules";
import type { ConfirmOptionAsk, RowBinding } from "../../../shared/settings-kit";

interface FieldProps {
  label: JSX.Element;
  /** Drawn beside the label, outside the label element (a Settings row's Changed mark): never part of the label's name. */
  labelExtra?: JSX.Element;
  /** The label is read aloud, not shown (a fieldset's legend already says it). */
  hideLabel?: boolean;
  hint?: JSX.Element;
  /** The value's rule: red and its sentence while the value fails it, "n / most" for limited text. */
  rule?: Rule;
  /** The sentence's name for this field, when the rule's label isn't it ("Quick action 2's label"). */
  ruleLabel?: string;
  /** A problem the form knows that no rule says (a duplicate name, a save that failed). Wins over the rule's. */
  error?: string | null;
  /**
   * The problem is `error` alone, and `rule` only counts ("n / most"): a Settings kit row, whose field binding
   * already checks the rule over what was typed, so a box nobody typed in (a setting that holds none) is never red.
   */
  errorOnly?: boolean;
  /** The problem line's `data-item` mark (a Settings row's `<id>#problems`), when the page's parity names it. */
  errorMark?: string;
  /** Drawn beside the control, in a row of class `afterClass` (both, or neither): a live "Now: 3 of 10 running.". */
  after?: JSX.Element;
  afterClass?: string;
  /** The after wrapper's `data-item` mark (a Settings row's `<id>#unlimited`: the box and its button as one marked line). */
  afterItem?: string;
  /** Ids of more text describing the control. */
  describedBy?: string;
  class?: string;
  id?: string;
}

const cls = (...names: (string | false | undefined)[]) => names.filter(Boolean).join(" ");

type Aria = { id: string; "aria-invalid": "true" | undefined; "aria-describedby": string | undefined };
const FIELD_KEYS = ["label", "labelExtra", "hideLabel", "hint", "rule", "ruleLabel", "error", "errorOnly", "errorMark", "after", "afterClass", "afterItem", "describedBy", "class", "id"] as const;

/** A labelled field around one control: its hint, its one error sentence and its count. */
function Field(p: FieldProps & { value?: string; control: (aria: Aria) => JSX.Element }) {
  const id = p.id ?? createUniqueId();
  const hint = createMemo(() => p.hint);
  const problem = () => p.error ?? (!p.errorOnly && p.rule && p.value !== undefined ? problemOf(p.rule, p.value, p.ruleLabel) : null);
  const max = () => (p.rule?.kind === "text" && p.value !== undefined ? p.rule.max : null);
  const used = () => measured(p.rule as { trim?: boolean }, p.value ?? "");
  // Getters, so the control is built once and its aria follows the value.
  const aria: Aria = {
    id,
    get "aria-invalid"() {
      return problem() ? "true" : undefined;
    },
    get "aria-describedby"() {
      return [p.describedBy, hint() && `${id}-hint`, problem() && `${id}-error`, max() !== null && `${id}-count`].filter(Boolean).join(" ") || undefined;
    },
  };
  return (
    <div class={cls("field", p.class)}>
      {p.labelExtra !== undefined ? (
        <div class="cluster">
          <label class={p.hideLabel ? "visually-hidden" : "field-label"} for={id}>
            {p.label}
          </label>
          {p.labelExtra}
        </div>
      ) : (
        <label class={p.hideLabel ? "visually-hidden" : "field-label"} for={id}>
          {p.label}
        </label>
      )}
      <Show when={p.afterClass} fallback={p.control(aria)}>
        <div class={p.afterClass} data-item={p.afterItem}>
          {p.control(aria)}
          {p.after}
        </div>
      </Show>
      <Show when={hint()}>
        <span class="field-hint" id={`${id}-hint`}>
          {hint()}
        </span>
      </Show>
      <Show when={problem()}>
        <span class="field-error" id={`${id}-error`} data-item={p.errorMark}>
          {problem()}
        </span>
      </Show>
      <Show when={max()}>
        {(m) => (
          <span class={`${used() > m() ? "field-error" : "field-hint"} text-num`} id={`${id}-count`}>
            {count(used())} / {count(m())}
          </span>
        )}
      </Show>
    </div>
  );
}

type InputAttrs = Omit<JSX.InputHTMLAttributes<HTMLInputElement>, "value" | "onInput" | "id" | "class">;
type AreaAttrs = Omit<JSX.TextareaHTMLAttributes<HTMLTextAreaElement>, "value" | "onInput" | "id" | "class">;
type BoxProps<A> = FieldProps & A & { value: string; onInput(raw: string): void; inputClass?: string };
export type TextFieldProps = BoxProps<InputAttrs>;

/**
 * A text box's input event (items 119, 133): while the box is held (readOnly, aria-disabled because its own write
 * runs) the browser may still fire input (paste, IME): put the DOM value back to `was` so the box shows what it
 * held, and apply nothing. Otherwise apply the box's current value. Returns whether it applied.
 */
export function boxInput(el: { value: string }, held: boolean, was: string, apply: (raw: string) => void): boolean {
  if (held) {
    el.value = was;
    return false;
  }
  apply(el.value);
  return true;
}

/** A box that keeps what was typed: `input` for one line, `textarea` for long text. */
function Box(props: BoxProps<InputAttrs | AreaAttrs> & { tag: "input" | "textarea" }) {
  const [f, own, rest] = splitProps(props, FIELD_KEYS, ["value", "onInput", "inputClass", "tag"]);
  return (
    <Field
      {...f}
      value={own.value}
      control={(aria) => (
        <Dynamic
          component={own.tag}
          class={cls("input", own.tag === "textarea" && "textarea", own.inputClass)}
          {...rest}
          {...aria}
          value={own.value}
          onInput={(e: InputEvent & { currentTarget: HTMLInputElement | HTMLTextAreaElement }) => {
            const el = e.currentTarget as unknown as { value: string };
            boxInput(el, props.readOnly === true, own.value, own.onInput);
          }}
        />
      )}
    />
  );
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

/** The id of a row's Changed word, for its control's aria-describedby. */
export const changedId = (fid: string): string => `${fid}-changed`;

/** The id of the page's one "Not read yet." line (PageView), which every control names while its form reads. */
export const readLineId = (screen: string): string => `settings-${screen}-not-read`;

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
                onClick={(e) => props.disabled && e.preventDefault()}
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

/**
 * Why a row's control is off, drawn under the row only once the screen has read: while it reads, the page says
 * "Not read yet." once (PageView) and each control names that line as its description; the row draws nothing
 * there, so it keeps its final height. The control is still off then (`field.disabled()` answers "Not read yet.").
 * After a failed read the page's banner says why.
 */
export const rowWhy = (field: RowBinding<any>): (() => string | null) => () => (field.form.loaded() ? field.disabled() : null);

/** Whether the row is unavailable on this computer: declared `available` and its condition doesn't hold now. */
export const rowUnavailable = (field: RowBinding<any>): boolean => {
  const a = (field.decl as { available?: { because: string } }).available;
  return a !== undefined && field.form.loaded() && field.disabled() === a.because;
};

/** Whether the row's form is reading now: not read, and its read hasn't failed (a failed read is the page's banner). */
export const rowReading = (field: RowBinding<any>): boolean => !field.form.loaded() && field.form.loadError() === null;

/** The page's line, for a control's aria-describedby while its form reads; else nothing. */
export const readingId = (field: RowBinding<any>): string | false => rowReading(field) && readLineId(field.form.screen);

/** A row's root while its form reads, and only then: busy, for screen readers only. */
export const rowBusy = (field: RowBinding<any>): "true" | undefined => (rowReading(field) ? "true" : undefined);

/** A one-line text box. */
export const TextField = (props: TextFieldProps) => <Box tag="input" {...props} />;

/** A long text box, with "n / most" under it when its rule limits it. */
export const TextArea = (props: BoxProps<AreaAttrs>) => <Box tag="textarea" {...props} />;

/** A number box: text that keeps what was typed ("", "1e", "-"), checked by its whole-number rule. */
export const NumberField = (props: TextFieldProps) => (
  <TextField type="text" inputmode="numeric" autocomplete="off" {...props} inputClass={cls("text-num", props.inputClass)} />
);

export interface Option {
  value: string;
  label: JSX.Element;
  hint?: JSX.Element;
}

/**
 * A list to pick from: `options`, or `<option>`s as children (for groups). `fit`: where the select is
 * sized by its content, it stays as wide as its longest option (text labels in `options`) even where
 * the browser would size it to the chosen one (the list Sova draws, base.css SELECT).
 */
type SelectAttrs = Omit<JSX.SelectHTMLAttributes<HTMLSelectElement>, "value" | "onChange" | "id" | "class" | "children">;

export function Select(
  props: FieldProps & SelectAttrs & { value: string; onChange(value: string, el: HTMLSelectElement): void; options?: readonly Option[]; children?: JSX.Element; selectClass?: string; fit?: boolean },
) {
  const [f, own, rest] = splitProps(props, FIELD_KEYS, ["value", "onChange", "options", "children", "selectClass", "fit"]);
  return (
    <Field
      {...f}
      control={(aria) => (
        <div class={cls("select-wrap", own.fit && "select-wrap-fit")}>
          <Show when={own.fit}>
            <span class="select-sizer" aria-hidden="true">
              <For each={own.options}>{(o) => <span>{typeof o.label === "string" || typeof o.label === "number" ? o.label : null}</span>}</For>
            </span>
          </Show>
          <select
            class={cls("select", own.selectClass)}
            {...rest}
            {...aria}
            onChange={(e) => {
              // Item 119: a select drawn aria-disabled (its own write runs) ignores changes, so focus stays on it.
              if (rest.disabled || (rest as Record<string, unknown>)["aria-disabled"] === "true") return;
              own.onChange(e.currentTarget.value, e.currentTarget);
            }}
          >
            <For each={own.options}>
              {(o) => (
                <option value={o.value} selected={o.value === own.value}>
                  {o.label}
                </option>
              )}
            </For>
            {own.children}
          </select>
          <span class="select-caret" aria-hidden="true">
            ▾
          </span>
        </div>
      )}
    />
  );
}

/** A checkbox (`switch`: drawn as a switch, its label first), with an optional hint under it. */
export function Toggle(props: {
  label: JSX.Element;
  checked: boolean;
  onChange(checked: boolean, el: HTMLInputElement): void;
  hint?: JSX.Element;
  switch?: boolean;
  /** Neither on nor off (a switch over a mixed set): drawn indeterminate. */
  mixed?: boolean;
  /** The control's spoken name, when the visible label is a short word. */
  ariaLabel?: string;
  disabled?: boolean;
  class?: string;
  id?: string;
  title?: string;
}) {
  const hintId = createUniqueId();
  const input = () => (
    <input
      type="checkbox"
      id={props.id}
      checked={props.checked}
      ref={(el) => createEffect(() => (el.indeterminate = !!props.mixed))}
      disabled={props.disabled}
      aria-label={props.ariaLabel}
      aria-describedby={props.hint ? hintId : undefined}
      onChange={(e) => props.onChange(e.currentTarget.checked, e.currentTarget)}
    />
  );
  return (
    <>
      <label class={cls("toggle", props.switch && "toggle-switch", props.class)} title={props.title}>
        <Show when={props.switch} fallback={[input(), <span class="toggle-box" aria-hidden="true" />, <span>{props.label}</span>]}>
          <span>{props.label}</span>
          {input()}
          <span class="toggle-box" />
        </Show>
      </label>
      <Show when={props.hint}>
        <p class="field-hint" id={hintId}>
          {props.hint}
        </p>
      </Show>
    </>
  );
}

/** One radio button, for a group whose rows hold more than an option (buttons, a box between them):
    give each the group's `name`. A plain list of options is a Choice. */
export const Radio = (props: { name: string; value?: string; checked: boolean; label: JSX.Element; onChange(): void; disabled?: boolean; class?: string }) => (
  <label class={cls("toggle", props.class)}>
    <input type="radio" name={props.name} value={props.value} checked={props.checked} disabled={props.disabled} onChange={() => props.onChange()} />
    <span class="toggle-box" aria-hidden="true" />
    {props.label}
  </label>
);

/** One of a few, as radio buttons; each option's hint follows its label (`cards`: a bordered card
    per option, its label bold and its hint under it). Named by `label`, or by the element `labelledBy`. */
export function Choice(props: {
  label?: string;
  labelledBy?: string;
  value: string | null;
  options: readonly Option[];
  onChange(value: string): void;
  cards?: boolean;
  disabled?: boolean;
  class?: string;
}) {
  const name = createUniqueId();
  return (
    <div role="radiogroup" aria-label={props.label} aria-labelledby={props.labelledBy} class={props.class}>
      <For each={props.options}>
        {(o) => {
          const input = <input type="radio" name={name} value={o.value} checked={props.value === o.value} disabled={props.disabled} onChange={() => props.onChange(o.value)} />;
          return (
            <Show
              when={props.cards}
              fallback={
                <Radio name={name} value={o.value} checked={props.value === o.value} disabled={props.disabled} onChange={() => props.onChange(o.value)}
                  label={<span>{o.label}<Show when={o.hint}><span class="field-hint"> · {o.hint}</span></Show></span>} />
              }
            >
              <label class="mq-choice">
                {input}
                <span>
                  <strong>{o.label}</strong>
                  <span class="text-caption mq-choice-desc">{o.hint}</span>
                </span>
              </label>
            </Show>
          );
        }}
      </For>
    </div>
  );
}

/** A search box in the design system's `.search` look (the magnifier inside it); its label is read
    aloud, its placeholder says what it finds. */
export const SearchField = (props: Omit<TextFieldProps, "hideLabel" | "rule">) => (
  <TextField type="search" autocomplete="off" hideLabel afterClass="search" after={<span class="icon" style={{ "--icon": "url(/icons/search.svg)" }} aria-hidden="true" />} {...props} />
);

/*
 * The Settings kit's rows (rows.tsx, list-row.tsx, model-row.tsx, editor.tsx, page.tsx) are not re-exported here: this
 * file is on the app's first load (every plain form imports it), and the kit's rows belong to the lazily loaded
 * Settings screens (src/settings-first-path.test.ts). Import a row from its own file.
 */
