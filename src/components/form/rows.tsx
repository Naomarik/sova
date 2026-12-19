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
 * says "Changed" (dot and word, never a bar at the left edge). A disabled row says why. The choice
 * row is a card with a round radio dot and an even outline. Classes are base.css's, plus the J classes
 * the frame's stylesheet still has to port: .choices .choice .choice-text .choice-title .choice-desc
 * .toggle-text .toggle-title .toggle-desc .num-line .confirm .confirm-actions, and a fieldset.field reset.
 */
import { createSignal, For, Show } from "solid-js";
import type {
  ActionBinding,
  ButtonRowProps,
  FactBinding,
  FactRowProps,
  FieldBinding,
  OptionCopy,
  RowCopy,
  RowProps,
} from "../../../shared/settings-kit";
import { NumberField, TextArea, TextField } from "./index";

/** A choice value as its copy key: "eager", "30", "null". */
const keyOf = (value: unknown): string => (value === null ? "null" : String(value));

/** The copy of a page's row, loosely, for the shared parts (hint and notes). */
export type LinesCopy = { hint?: string; notes?: Readonly<Record<string, string>> };

/** The word a changed row carries (J-008): dot and word, never a bar or an underline. */
export function ChangedMark() {
  return (
    <span class="chip row-changed">
      <i class="chip-dot" aria-hidden="true" />
      Changed
    </span>
  );
}

/**
 * The hint and the when-line (its own parity part, `#applies`), then the lines a page adds
 * (`copy.notes`, each keyed by its parity part). A row draws no copy of its own.
 */
export function RowLines(props: { id: string; copy?: LinesCopy }) {
  return (
    <>
      {/* The hint's own mark only when there is a hint: a mark on nothing would let a dropped hint pass R1. */}
      <span class="row-applies" data-item={props.copy?.hint ? `${props.id}#applies` : undefined}>
        <Show when={props.copy?.hint}>{(hint) => <>{hint()} </>}</Show>
        <span class="row-when" data-when={props.id} />
      </span>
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

/** A switch: the whole row is the target, the label first and the switch at the end. */
export function SwitchRow(props: RowProps<boolean>) {
  const field = props.field;
  const id = field.decl.id;
  const fid = `setting-${id}`;
  const problem = () => field.problem();
  const why = () => field.disabled();
  const describedBy = () => [why() && `${fid}-why`, problem() && `${fid}-error`, `${fid}-hint`].filter(Boolean).join(" ");
  return (
    <Show when={field.shown()}>
      <div class="field setrow row-switch" data-item={id}>
        <label class="toggle toggle-switch spread">
          <span class="toggle-text">
            <span class="toggle-title">
              {field.decl.label}
              <Show when={field.dirty()}> <ChangedMark /></Show>
            </span>
          </span>
          <input
            type="checkbox"
            role="switch"
            id={fid}
            checked={field.value() === true}
            disabled={why() !== null}
            aria-invalid={problem() ? "true" : undefined}
            aria-describedby={describedBy()}
            onChange={(e) => field.pick(e.currentTarget.checked)}
          />
          <span class="toggle-box" aria-hidden="true" />
        </label>
        <Show when={problem()}>{(p) => <span class="field-error" id={`${fid}-error`}>{p()}</span>}</Show>
        <span class="field-hint row-hint" id={`${fid}-hint`}>
          <RowLines id={id} copy={props.copy as LinesCopy | undefined} />
        </span>
        <Show when={why()}>{(w) => <span class="field-hint row-why" id={`${fid}-why`}>{w()}</span>}</Show>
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
  const why = () => field.disabled();
  const describedBy = () => [why() && `${fid}-why`, problem() && `${fid}-error`, `${fid}-hint`].filter(Boolean).join(" ");
  const words = (value: T): OptionCopy | undefined => {
    const choices = (props.copy as { choices?: Record<string, OptionCopy | undefined> } | undefined)?.choices;
    return choices?.[keyOf(value)];
  };
  return (
    <Show when={field.shown()}>
      <fieldset class="field row-choice" data-item={id} aria-describedby={describedBy()}>
        <legend class="field-label">
          {field.decl.label}
          <Show when={field.dirty()}> <ChangedMark /></Show>
        </legend>
        <div class="choices">
          <For each={field.decl.choices ?? []}>
            {(value) => {
              const key = keyOf(value);
              const copy = words(value);
              const part = copy?.part ?? key;
              return (
                <label class="choice" data-item={`${id}#${part}`}>
                  <input
                    type="radio"
                    name={fid}
                    value={key}
                    checked={Object.is(field.value(), value)}
                    disabled={why() !== null}
                    aria-invalid={problem() ? "true" : undefined}
                    onChange={() => field.pick(value)}
                  />
                  <span class="toggle-box" aria-hidden="true" />
                  <span class="choice-text">
                    <span class="choice-title">{copy?.label ?? key}</span>
                    <Show when={copy?.hint}>{(hint) => <span class="choice-desc">{hint()}</span>}</Show>
                  </span>
                </label>
              );
            }}
          </For>
        </div>
        <Show when={problem()}>{(p) => <span class="field-error" id={`${fid}-error`}>{p()}</span>}</Show>
        <span class="field-hint row-hint" id={`${fid}-hint`}>
          <RowLines id={id} copy={props.copy as LinesCopy | undefined} />
        </span>
        <Show when={why()}>{(w) => <span class="field-hint row-why" id={`${fid}-why`}>{w()}</span>}</Show>
      </fieldset>
    </Show>
  );
}

/**
 * Shared props for the two boxes: the label and hint elements are made once (never rebuilt as the
 * value changes, so the row keeps its element and focus while typed); value, error, disabled and
 * describedBy are getters, read by the kit field under its own reactive scope.
 */
function boxProps<T>(field: FieldBinding<T>, copy: LinesCopy | undefined, fid: string, id: string, unit?: string) {
  const label = (
    <>
      {field.decl.label}
      <Show when={field.dirty()}> <ChangedMark /></Show>
    </>
  );
  const hint = <RowLines id={id} copy={copy} />;
  const after = unit !== undefined ? <span class="field-hint">{unit}</span> : undefined;
  return {
    id: fid,
    class: "settings-field",
    label,
    hint,
    placeholder: (copy as { placeholder?: string } | undefined)?.placeholder,
    rule: field.decl.rule,
    ...(after ? { after, afterClass: "num-line" } : {}),
    get value() {
      return field.text();
    },
    get error() {
      return field.problem();
    },
    get disabled() {
      return field.disabled() !== null;
    },
    get describedBy() {
      return field.disabled() ? `${fid}-why` : undefined;
    },
    onInput: (raw: string) => field.input(raw),
  };
}

/** A number: one line of text kept exactly as typed ("1e", "-"), numeric keyboard, its rule's sentence. */
export function NumberRow<T extends number | null>(props: RowProps<T>) {
  const field = props.field;
  const id = field.decl.id;
  const fid = `setting-${id}`;
  const why = () => field.disabled();
  const box = boxProps(field, props.copy as LinesCopy | undefined, fid, id, (props.copy as { unit?: string } | undefined)?.unit);
  return (
    <Show when={field.shown()}>
      <div class="row-number" data-item={id}>
        <NumberField {...box} inputClass="input-num" />
        <Show when={why()}>{(w) => <span class="field-hint row-why" id={`${fid}-why`}>{w()}</span>}</Show>
      </div>
    </Show>
  );
}

/** A text box: one line, or a long text box when its rule allows a long text (over a thousand characters). */
export function TextRow<T extends string>(props: RowProps<T>) {
  const field = props.field;
  const id = field.decl.id;
  const fid = `setting-${id}`;
  const why = () => field.disabled();
  const rule = field.decl.rule;
  const long = rule?.kind === "text" && rule.max >= 1000;
  const box = boxProps(field, props.copy as LinesCopy | undefined, fid, id);
  return (
    <Show when={field.shown()}>
      <div class="row-text" data-item={id}>
        {long ? <TextArea {...box} /> : <TextField {...box} />}
        <Show when={why()}>{(w) => <span class="field-hint row-why" id={`${fid}-why`}>{w()}</span>}</Show>
      </div>
    </Show>
  );
}

/** A read-only fact: its label, then what it says now (or that it is still reading, or why it failed). */
export function FactRow(props: FactRowProps) {
  const fact: FactBinding = props.fact;
  const id = fact.decl.id;
  return (
    <div class="field row-fact" data-row={id} data-item={id}>
      <span class="field-label">{fact.decl.label}</span>
      <Show when={props.hint}>
        <span class="field-hint row-hint">{props.hint}</span>
      </Show>
      <Show
        when={fact.loading()}
        fallback={
          <Show
            when={fact.error()}
            fallback={<Show when={fact.text()}>{(text) => <span class="fact-value">{text()}</span>}</Show>}
          >
            {(err) => (
              <span class="field-error" role="alert">
                {err()}
              </span>
            )}
          </Show>
        }
      >
        <span class="field-hint row-loading" aria-busy="true">
          Reading…
        </span>
      </Show>
    </div>
  );
}

/**
 * A button: its declared label, pressed through the binding (which asks the declaration's question
 * first, through the inline confirm below), saying when it is running, why it can't be pressed, and
 * why the last press failed.
 */
export function ButtonRow(props: ButtonRowProps) {
  const action: ActionBinding = props.action;
  const id = action.decl.id;
  const [question, setQuestion] = createSignal<string | null>(null);
  let answer: ((yes: boolean) => void) | null = null;
  const ask = (q: string) => {
    setQuestion(q);
    return new Promise<boolean>((resolve) => {
      answer = resolve;
    });
  };
  const reply = (yes: boolean) => {
    answer?.(yes);
    answer = null;
    setQuestion(null);
  };
  const press = () => {
    void action.press(ask);
  };
  return (
    <div class="field row-button" data-row={id}>
      <div class="cluster">
        <button
          type="button"
          class="button"
          data-item={id}
          disabled={action.disabled() !== null || action.running()}
          aria-busy={action.running() ? "true" : undefined}
          onClick={press}
        >
          {action.decl.label}
        </button>
      </div>
      <Show when={props.hint}>
        <span class="field-hint row-hint">{props.hint}</span>
      </Show>
      <Show when={question()}>
        {(q) => (
          <div class="confirm" role="group" aria-label={`${action.decl.label}?`}>
            <p>{q()}</p>
            <div class="confirm-actions">
              <button type="button" class="button" onClick={() => reply(true)}>
                {action.decl.label}
              </button>
              <button type="button" class="button button-ghost" onClick={() => reply(false)}>
                Cancel
              </button>
            </div>
          </div>
        )}
      </Show>
      <Show when={action.error()}>
        {(err) => (
          <span class="field-error" role="alert">
            {err().message}
          </span>
        )}
      </Show>
      <Show when={action.disabled()}>{(why) => <span class="field-hint row-why">{why()}</span>}</Show>
    </div>
  );
}
