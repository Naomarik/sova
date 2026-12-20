/**
 * Settings kit (items 138/158/168/163): the model row's shared shell (RowFrame, none choice/switch, legend, problems,
 * lines, refusal and unchecked banner, chooseNone/fillNoneSeed), split from the pickers so a screen loads only the
 * picker it draws: ModelRefRow (src/components/form/model-ref.tsx), ModelWorkerRow (model-worker.tsx) and
 * ModelPickRow (model-pick.tsx). ModelRow (model-row.tsx) keeps the combined entry for existing screens and tests.
 * Own module, never the shared page chunk.
 */
import { createEffect, createSignal, For, onMount, Show, type Component, type JSX } from "solid-js";
import type { ModelNoneSeed, OptionCopy, RowCopy, RowProps } from "../../../shared/settings-kit";
import { fillTemplate } from "../../lib/settings-kit/action-state";
import { checkAgain } from "./model-catalog";
import { AtOnceLines, ChangedMark, checkboxChange, controlOff, readingId, RowLines, rowBusy, rowDescribedBy, rowWhy, UncheckedBanner, type LinesCopy } from "./rows";
import { Banner } from "../ui";

/** The row's shared frame: legend with the declared label and Changed word, head (a none choice or switch), picker, problem, copy lines, why. */
function RowFrame(props: {
  /** The row's own save, on an immediate form (AtOnceLines). */
  atOnce?: JSX.Element;
  id: string;
  fid: string;
  label: string;
  dirty: boolean;
  busy: "true" | undefined;
  problem: string | null;
  why: string | null;
  copy?: LinesCopy;
  /** Above the picker: a model row's "none" choice or fallback switch. */
  head?: JSX.Element;
  /** Whether the picker shows (a model that may hold none hides it while it holds none). */
  showPicker: boolean;
  /** The picker's parity part (`<id>#model`), when the row offers none. */
  pickerMark?: string;
  /** The options-unchecked banner and the refused line, after the problem. */
  after?: JSX.Element;
  children: JSX.Element;
}) {
  return (
    <fieldset class="field picker row-model" data-item={props.id} title={props.copy?.title} aria-busy={props.busy}>
      <legend class={props.copy?.hideLabel ? "visually-hidden" : "field-label"}>{props.label}</legend>
      <Show when={props.dirty}><ChangedMark fid={props.fid} /></Show>
      {props.head}
      <Show when={props.showPicker}>
        <div class="picker-grid" data-item={props.pickerMark}>
          {props.children}
        </div>
      </Show>
      <Show when={props.problem}>{(p) => <span class="field-error" id={`${props.fid}-error`} data-item={`${props.id}#problems`}>{p()}</span>}</Show>
      {props.after}
      <span class="field-hint row-hint" id={`${props.fid}-hint`}>
        <RowLines id={props.id} copy={props.copy} />
      </span>
      <Show when={props.why}>{(w) => <span class="field-hint row-why" id={`${props.fid}-why`}>{w()}</span>}</Show>
      {props.atOnce}
    </fieldset>
  );
}

/** A reason as one sentence: closed with a period unless it already ends in one (or "?"). */
const sentence = (text: string): string => (/[.?!]$/.test(text) ? text : `${text}.`);


/**
 * A model row's own props over its field and copy: the page draws it with `{ field, copy }`; a screen's own editor
 * drawing ModelRow directly may pass these too.
 */
export interface ModelRowProps<T> extends RowProps<T> {
  /**
   * "Start choosing": the row's own state under `copy.none` — the picker is drawn though the value is none, with
   * nothing picked until a whole choice is. True opens it on the first draw; the "A model" card opens it in the row.
   */
  startChoosing?: boolean;
  /**
   * The options list couldn't be read (the screen's own read failed): with `copy.unchecked`, the row draws the warn
   * banner under `<id>#options-unchecked`, only while the value isn't none. Left out, the worker picker's live read
   * error counts (the page's own read). On a page, PageView passes the screen's offer read's `failed()` here (item
   * 107).
   */
  optionsFailed?: boolean;
  /** The `unchecked` banner's retry button: reads the options list again; left out, the row re-reads its catalogue. */
  retryOptions?: () => void;
}

export interface ModelRowShellProps<T> extends ModelRowProps<T> {
  /** The picker this row draws (ModelRefRow passes "ref", ModelWorkerRow "worker", ModelPickRow "pick"). */
  kind: "worker" | "pick" | "ref";
  /** The picker component (RefPicker, WorkerPicker or PickPicker), drawn inside the picker grid. */
  Picker: Component<any>;
  /** The worker picker's live options read (passed by ModelWorkerRow). */
  live?: unknown;
  /** A worker picker without the Effort select (item 61). */
  noEffort?: boolean;
  /** A worker picker's offer mode (item 61/73). */
  offer?: RowCopy<unknown>["offer"];
  /** Picker-specific lines after the problem (the worker offer's loading/failed backends line). */
  pickerAfter?: () => JSX.Element | undefined;
  /** Whether the picker's live read failed (adds to optionsFailed for the unchecked banner). */
  liveFailed?: () => boolean;
  /** Whether the picker is withheld for now (item B3: the worker row draws only its loading/failed line while the
   * backends load or failed, as master's OverseerSettings.tsx:548-557 draws no selects then). */
  hidePicker?: boolean;
  /** Re-reads the picker's catalogue/list for the unchecked banner's Check Again. */
  retryCatalog?: () => void;
  /** Runs once mounted: reads the picker's catalogue/policy. */
  ensureOnMount?: () => void;
}

export function ModelRowShell<T>(props: ModelRowShellProps<T>): JSX.Element {
  const field = props.field;
  const id = field.decl.id;
  const fid = `setting-${id}`;
  const copy = () => props.copy as RowCopy<T> | undefined;
  const none = copy()?.none;
  // Items 163/169: a none seed (switch or cards form) stages a worker choice { backend, model, effort }; it is refused
  // on another picker at render.
  if (none?.seed !== undefined && props.kind !== "worker") throw new Error(`settings kit: ${id} names a none seed but is a ${props.kind} row: a seed is for a worker picker`);
  const [choosing, setChoosing] = createSignal(props.startChoosing === true);
  // Back to what is read (a discard or a landed save): the start-choosing state ends, so a row holding none shows off.
  let wasDirty = false;
  createEffect(() => {
    const dirty = field.dirty();
    if (wasDirty && !dirty) setChoosing(false);
    wasDirty = dirty;
  });
  onMount(() => props.ensureOnMount?.());
  const problem = () => field.problem();
  const why = rowWhy(field);
  const off = () => field.disabled() !== null;
  const ctl = () => controlOff(field);
  const describedBy = rowDescribedBy(field, fid, why);
  const value = () => field.value() as unknown;
  // On: a model is held, or the person is choosing one (the switch turned on, the "A model" card picked). While the
  // form still reads, the value is undefined (item 170): the none control draws unchecked / None with the picker
  // hidden, matching master (no fallback control before the read lands: SummarizerSettings.tsx:139,154;
  // SessionTitleSettings.tsx:99,147).
  const on = () => (value() !== undefined && value() !== null) || choosing();
  // Item 170b: until the form's read lands, a row that may hold none draws NO none control (no switch or cards) and
  // NO picker, as master draws no fallback control before its read lands.
  const showPicker = () => (none === undefined || (field.form.loaded() && on())) && !props.hidePicker;
  const choose = (which: "none" | "some") =>
    chooseNone(
      field as RowProps<unknown>["field"],
      which,
      setChoosing,
      which === "some" ? fillNoneSeed(id, none?.seed, props.values?.(field.value() as T)) : undefined,
    );
  // copy.unusable: the plain-data warning state (SUM-019), drawn under the row while the screen passes it.
  const unusable = () => copy()?.unusable;
  // copy.unchecked: the warn banner while the options list couldn't be read and the value isn't none.
  const unchecked = () => copy()?.unchecked;
  const optionsFailed = () => props.optionsFailed === true || props.liveFailed?.() === true;
  const uncheckedNow = () => (optionsFailed() && on() ? unchecked() : undefined);
  const retryOptions = () => {
    if (props.retryOptions) return checkAgain(props.retryOptions);
    props.retryCatalog?.();
  };
  // copy.refused: the server's reason and the row's words while a refused save names this setting (or, on a part
  // row, the composite setting when the refused save wrote this part: item 94).
  const refusal = () => {
    const refused = copy()?.refused;
    const err = field.form.error();
    if (!refused || !err) return null;
    const part = "of" in field.decl;
    const named = part ? field.decl.of.id : id;
    const wrote = !part || (field as { written(): boolean }).written();
    return err.setting === named && wrote ? `${sentence(err.message)} ${refused}` : null;
  };
  const head = () => {
    if (none === undefined || !field.form.loaded()) return undefined;
    if (none.form === "switch") {
      const offId = `${fid}-off`;
      return (
        <div class="row-none">
          <label class="toggle toggle-switch spread" data-item={`${id}#none`}>
            <span class="toggle-text">
              <span class="toggle-title">{none.label}</span>
            </span>
            <input
              type="checkbox"
              role="switch"
              checked={on()}
              disabled={ctl().disabled}
              aria-disabled={ctl().ariaDisabled}
              aria-describedby={[describedBy(), !on() && offId].filter(Boolean).join(" ") || undefined}
              onClick={(e) => {
                if (ctl().ignore) e.preventDefault();
              }}
              onChange={(e) =>
                void checkboxChange(e.currentTarget, on(), ctl().ignore, () => choose(e.currentTarget.checked ? "some" : "none"))
              }
            />
            <span class="toggle-box" aria-hidden="true" />
          </label>
          <Show when={!on()}>
            <p class="field-hint row-off" id={offId}>
              {none.offLine}
            </p>
          </Show>
        </div>
      );
    }
    const cards: readonly { key: "none" | "some"; words: OptionCopy; part: string }[] = [
      { key: "none", words: none.none, part: none.none.part ?? "none" },
      { key: "some", words: none.some, part: none.some.part ?? "model" },
    ];
    return (
      <div class="choices row-none" role="radiogroup" aria-label={field.decl.label}>
        <For each={cards}>
          {(o) => {
            const oid = `${fid}-${o.key}`;
            const radioDescribedBy = [readingId(field), o.words.hint && `${oid}-desc`].filter(Boolean).join(" ") || undefined;
            return (
              <label class="choice" data-item={`${id}#${o.part}`}>
                <input
                  type="radio"
                  name={`${fid}-none`}
                  checked={o.key === "none" ? !on() : on()}
                  disabled={ctl().disabled}
                  aria-disabled={ctl().ariaDisabled}
                  aria-labelledby={`${oid}-title`}
                  aria-describedby={radioDescribedBy}
                  onClick={(e) => {
                    if (ctl().ignore) e.preventDefault();
                  }}
                  onChange={(e) =>
                    void checkboxChange(e.currentTarget, o.key === "none" ? !on() : on(), ctl().ignore, () => choose(o.key))
                  }
                />
                <span class="toggle-box" aria-hidden="true" />
                <span class="choice-text">
                  <span class="choice-title" id={`${oid}-title`}>
                    {o.words.label}
                  </span>
                  <Show when={o.words.hint}>{(h) => <span class="choice-desc" id={`${oid}-desc`}>{h()}</span>}</Show>
                </span>
              </label>
            );
          }}
        </For>
      </div>
    );
  };
  const Picker = props.Picker;
  return (
    <Show when={field.shown()}>
      <RowFrame
        id={id}
        fid={fid}
        label={field.decl.label}
        dirty={field.dirty()}
        busy={rowBusy(field)}
        problem={problem()}
        why={why()}
        copy={props.copy as LinesCopy | undefined}
        head={head()}
        showPicker={showPicker()}
        pickerMark={none === undefined ? undefined : `${id}#model`}
        atOnce={<AtOnceLines field={field} fid={fid} />}
        after={
          <>
            {props.pickerAfter?.()}
            <Show when={unusable()}>
              {(u) => (
                <div data-item={`${u().of ?? id}#unusable`}>
                  <Banner tone="warn" title={u().title} body={u().body} />
                </div>
              )}
            </Show>
            <Show when={uncheckedNow()}>
              {(u) => <UncheckedBanner id={id} copy={u()} failed retry={retryOptions} disabled={off()} describedBy={readingId(field) || undefined} />}
            </Show>
            <Show when={refusal()}>
              {(text) => (
                <span class="field-error row-refused" role="alert" data-item={`${id}#refused`}>
                  {text()}
                </span>
              )}
            </Show>
          </>
        }
      >
        <Picker
          field={field as RowProps<unknown>["field"]}
          fid={fid}
          problem={problem()}
          describedBy={describedBy()}
          words={copy()?.words}
          live={props.live}
          noEffort={props.noEffort}
          offer={props.offer}
        />
      </RowFrame>
    </Show>
  );
}

/**
 * A switch-form none's seed filled from the row's values map (item 163), or undefined when it declares none: each
 * field is a 101 template (`{backend}` from the screen's values map); `model` and `effort` left out are "". A missing
 * placeholder throws naming the setting and the seed field.
 */
export function fillNoneSeed(id: string, seed: ModelNoneSeed | undefined, values: Readonly<Record<string, string>> | undefined): Record<string, string> | undefined {
  if (seed === undefined) return undefined;
  return {
    backend: fillTemplate(id, seed.backend, values, "seed backend"),
    model: fillTemplate(id, seed.model ?? "", values, "seed model"),
    effort: fillTemplate(id, seed.effort ?? "", values, "seed effort"),
  };
}

/**
 * Choosing "none" or a model in a row that may hold none (`copy.none`): `"none"` (the None card, or a switch turned
 * off) picks null when the draft holds a model, and stages nothing when it already holds none; `"some"` (the "A
 * model" card, or the switch turned on) starts choosing — the picker shows and the value stays null until a whole
 * model is picked (with a declared switch `seed`, item 163, that filled choice is staged at once). The row's switch
 * on is `value !== null || choosing`.
 */
export function chooseNone(field: RowProps<unknown>["field"], choice: "none" | "some", setChoosing: (choosing: boolean) => void, seed?: unknown): void {
  if (choice === "some") {
    // Stage the seed before opening the picker, so its first draw reads the seeded backend.
    if (seed !== undefined) field.pick(seed as never);
    setChoosing(true);
    return;
  }
  setChoosing(false);
  if (field.value() !== null) field.pick(null);
}

