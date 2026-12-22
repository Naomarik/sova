/**
 * Settings kit (items 138/158/168/163/182): the model row's shared shell (RowFrame, legend, problems, lines, refusal
 * and unchecked banner), split from the pickers so a screen loads only the picker it draws: ModelRefRow
 * (src/components/form/model-ref.tsx), ModelWorkerRow (model-worker.tsx) and ModelPickRow (model-pick.tsx). The
 * worker picker's offers live in their own modules (model-worker-core.tsx and model-worker-{background,overseer}.tsx);
 * a row that may hold none hands its control's drawing in (ModelRowShell's `none`, model-none.tsx NONE_SUPPORT), so a
 * row without none (Overseer's explorer row) never loads it. ModelRow (model-row.tsx) keeps the combined entry for
 * existing screens and tests. Own module, never the shared page chunk.
 */
import { createEffect, createSignal, onMount, Show, type Component, type JSX } from "solid-js";
import type { ModelNoneSeed, RowCopy, RowProps } from "../../../shared/settings-kit";
import { sentence } from "../../lib/settings-kit/action-state";
import { AtOnceLines, ChangedMark, changedId, readingId, RowLines, rowBusy, rowDescribedBy, rowWhy, UncheckedBanner, type LinesCopy } from "./rows";
import type { WorkerPickerHooks } from "./model-worker-core";
import { followField } from "./follow-field";
import "./model-row.css";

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
  /** Another drawn label carries the Changed word (a none switch's, a ref row's first select's). */
  headSaysChanged: boolean;
  /** The pickers' shape (model-row.css): the selects of one value are one line; Profiles' own model and effort are a labelled row each. */
  shape: "line" | "rows";
  /** Backend and model without an effort: the model has the effort's column too. */
  noEffort?: boolean;
  /** Drawn inside a row that already gives its place and room (ModelRowProps.compact). */
  compact?: boolean;
  /** Whether the picker shows (a model that may hold none hides it while it holds none). */
  showPicker: boolean;
  /** The picker's parity part (`<id>#model`), when the row offers none. */
  pickerMark?: string;
  /** The options-unchecked banner and the refused line, after the problem. */
  after?: JSX.Element;
  children: JSX.Element;
}) {
  return (
    <fieldset class="field picker row-model" data-item={props.id} data-picker={props.shape} data-compact={props.compact ? "true" : undefined} title={props.copy?.title} aria-busy={props.busy}>
      <legend class={props.copy?.hideLabel ? "visually-hidden" : "field-label"}>{props.label}</legend>
      {/* Beside the name that is drawn: the legend here, a none switch's own label (its head), a ref's first select. A
          name hidden because the screen's row says it leaves the chip to that row, and keeps the word for the control. */}
      <Show when={props.dirty && !props.headSaysChanged}>
        <Show
          when={!props.copy?.hideLabel}
          fallback={
            <span class="visually-hidden" id={changedId(props.fid)} aria-hidden="true">
              Changed
            </span>
          }
        >
          <ChangedMark fid={props.fid} />
        </Show>
      </Show>
      {props.head}
      <Show when={props.showPicker}>
        <div class={props.shape === "line" ? `picker-grid form-picks${props.noEffort ? " form-picks-no-last" : ""}` : "picker-grid"} data-item={props.pickerMark}>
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
   * Inside a role's own row (Profiles, §chat.subagent-profiles/editor-rows): the selects' names are read aloud only and
   * the row adds no room of its own. Elsewhere each select carries its name.
   */
  compact?: boolean;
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

/** A model row's "none" head (switch or select), as its own module (model-none.tsx) draws it. */
export interface NoneHeadProps {
  field: RowProps<any>["field"];
  id: string;
  fid: string;
  /** The row's copy, carrying `none` (the head is only drawn while `none` is declared). */
  copy: RowCopy<any>;
  /** Whether a model is held or the person is choosing one (the switch is on, the cards on "A model"). */
  on: () => boolean;
  /** The row's description ids (reading line, why, problem, failed save, changed, hint). */
  describedBy: () => string;
  choose(which: "none" | "some"): void;
  /** The Changed word, for the switch's label where the row's own legend is hidden; else undefined. */
  changed?: JSX.Element;
}

/** What a row that may hold none hands ModelRowShell as its `none` prop (model-none.tsx NONE_SUPPORT). */
export interface NoneSupport {
  /** Draws the row's none switch or select above the picker. */
  Head: (props: NoneHeadProps) => JSX.Element;
  /** Choosing "none" or "some" (chooseNone in model-none.tsx). */
  choose(field: RowProps<any>["field"], choice: "none" | "some", setChoosing: (choosing: boolean) => void, seed?: unknown): void;
  /** A declared none seed's templates filled from the row's values map (fillNoneSeed in model-none.tsx). */
  seed(id: string, seed: ModelNoneSeed | undefined, values: Readonly<Record<string, string>> | undefined): Record<string, string> | undefined;
}

export interface ModelRowShellProps<T> extends ModelRowProps<T> {
  /** The picker this row draws (ModelRefRow passes "ref", ModelWorkerRow "worker", ModelPickRow "pick"). */
  kind: "worker" | "pick" | "ref";
  /** The picker component (RefPicker, WorkerPicker or PickPicker), drawn inside the picker grid. */
  Picker: Component<any>;
  /** The worker picker's live options read (passed by ModelWorkerRow). */
  live?: unknown;
  /** A worker picker's offer hooks (the worker offer row passes its own option builders). */
  workerHooks?: WorkerPickerHooks;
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
  /** The none control's drawing and rules (model-none.tsx NONE_SUPPORT); left out (Overseer's explorer row), the row
   * draws no none control. */
  none?: NoneSupport;
  /** copy.unusable's warn banner (SUM-019, model-unusable.tsx UnusableBanner); left out, the row draws none. */
  unusable?: (props: { id: string; copy?: RowCopy<unknown> }) => JSX.Element | undefined;
}

export function ModelRowShell<T>(props: ModelRowShellProps<T>): JSX.Element {
  return followField(props, ModelRowShellFor);
}
function ModelRowShellFor<T>(props: ModelRowShellProps<T>): JSX.Element {
  const field = props.field;
  const id = field.decl.id;
  const fid = `setting-${id}`;
  const copy = () => props.copy as RowCopy<T> | undefined;
  const none = copy()?.none;
  // Items 163/169: a none seed (switch or select form) stages a worker choice { backend, model, effort }; it is refused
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
  const describedBy = rowDescribedBy(field, fid, why);
  const value = () => field.value() as unknown;
  // On: a model is held, or the person is choosing one (the switch turned on, the "A model" card picked). While the
  // form still reads, the value is undefined (item 170): the none control draws unchecked / None with the picker
  // hidden, matching master (no fallback control before the read lands: SummarizerSettings.tsx:139,154;
  // SessionTitleSettings.tsx:99,147).
  const on = () => (value() !== undefined && value() !== null) || choosing();
  // Item 170b: until the form's read lands, a row that may hold none draws NO none control (no switch or select) and
  // NO picker, as master draws no fallback control before its read lands.
  const showPicker = () => (none === undefined || (field.form.loaded() && on())) && !props.hidePicker;
  const choose = (which: "none" | "some") => {
    const support = props.none;
    if (!support) return;
    support.choose(
      field as RowProps<unknown>["field"],
      which,
      setChoosing,
      which === "some" ? support.seed(id, none?.seed, props.values?.(field.value() as T)) : undefined,
    );
  };
  // copy.unchecked: the warn banner while the options list couldn't be read and the value isn't none.
  const unchecked = () => copy()?.unchecked;
  const optionsFailed = () => props.optionsFailed === true || props.liveFailed?.() === true;
  const uncheckedNow = () => (optionsFailed() && on() ? unchecked() : undefined);
  const retryOptions = () => {
    if (props.retryOptions) return props.retryOptions();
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
  const switchSaysChanged = () => copy()?.hideLabel === true && (none?.form === "switch" || none?.form === "select") && field.form.loaded();
  const head = () => {
    if (none === undefined || !field.form.loaded() || props.none === undefined) return undefined;
    return props.none.Head({ field: field as RowProps<unknown>["field"], id, fid, copy: copy()!, on, describedBy, choose, changed: switchSaysChanged() ? <Show when={field.dirty()}><ChangedMark fid={fid} /></Show> : undefined });
  };
  const Picker = props.Picker;
  return (
    <Show when={field.shown()}>
      <RowFrame
        id={id}
        fid={fid}
        shape={props.kind === "ref" ? "rows" : "line"}
        noEffort={props.noEffort}
        compact={props.compact}
        label={field.decl.label}
        dirty={field.dirty()}
        busy={rowBusy(field)}
        problem={problem()}
        why={why()}
        copy={props.copy as LinesCopy | undefined}
        head={head()}
        headSaysChanged={switchSaysChanged() || props.kind === "ref"}
        showPicker={showPicker()}
        pickerMark={none === undefined ? undefined : `${id}#model`}
        atOnce={<AtOnceLines field={field} fid={fid} />}
        after={
          <>
            {props.pickerAfter?.()}
            <Show when={props.unusable && copy()?.unusable}>{props.unusable!({ id, copy: copy() as RowCopy<unknown> | undefined })}</Show>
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
          compact={props.compact}
          offer={props.offer}
          hooks={props.workerHooks}
        />
      </RowFrame>
    </Show>
  );
}

