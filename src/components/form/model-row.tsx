/**
 * Settings kit G2: the model row ("one model picker everywhere", design J), over a declared model
 * setting and its field binding. `copy.picker` says which shape the declaration's value has:
 * - `worker`: WorkerChoice { backend, model, effort }, Backend + Model + Effort over Delegate's
 *   options, using delegate-form.ts's own helpers (withBackend, withModel, modelSelectOptions,
 *   effortSelectOptions) as WorkerSlotRow does;
 * - `pick`: ModelPick { model, thinking? } over the model list: Provider + Model + Thinking, the
 *   model's thinking ladder from models.ts thinkingLevelsFor, keeping an unsupported thinking level
 *   off on a model change (model-pick.ts pickWithModel);
 * - `ref`: a model ref string (or null = pi's default) over the model list, grouped by provider.
 * A model that may hold none (`copy.none`) draws its none control above the picker: the two cards (None / A model) or
 * a switch (`form: "switch"`, labelled `label`, its `offLine` under it while off). While none is held the picker is
 * hidden; turning it on (or picking "A model") starts choosing with no half-made value, and off picks null.
 * A model row with no picker throws: the page names every model row's picker (the rule test holds it).
 *
 * RowCopy's other model-row keys (item 14): `unchecked` is the warn banner under `<id>#options-unchecked` while the
 * options list couldn't be read and the value isn't none; `refused` is the row's line under `<id>#refused` (role
 * alert) when a refused save names this setting (`SaveFailure.setting`). While a drawn row says the refusal, the
 * page's save-failed banner keeps its title alone (page.tsx `rowSaysRefusal`). Typed ModelRow props (`ModelRowProps`):
 * `startChoosing` opens the picker from outside, `optionsFailed`/`retryOptions` supply the list's failure and retry
 * (on a page, PageView hands each model row the screen's live offer read, item 107: its `failed()` and its `retry`,
 * and the banner's Check Again calls `checkAgain(retryOptions)`, once per press).
 *
 * The row holds no copy of the value: it reads field.value(), field.problem(), field.disabled(),
 * field.dirty() and field.shown(), and writes only through field.pick. The catalogue is read from
 * existing app code (model-catalog.ts wraps models.ts, model-policy.ts and delegate-form.ts); loading
 * starts on mount, so a string render reads whatever the catalogue holds. The picker is the
 * contract's RowCopy.picker ("worker" | "pick" | "ref").
 */
import { createEffect, createSignal, For, onCleanup, onMount, Show, type JSX } from "solid-js";
import { isServer } from "solid-js/web";
import { liveDelegateOptions } from "../../lib/claude-catalog";
import { sharedRead } from "./shared-read";
import type { DelegateBackendId } from "../../../shared/protocol";
import type { ModelPick } from "../../../shared/powers";
import type { OptionCopy, RowCopy, RowDrawer, RowProps } from "../../../shared/settings-kit";
import { effortSelectOptions, modelSelectOptions, withModel, type DraftChoice } from "../../lib/delegate-form";
import { loadModels, thinkingLevelsFor } from "../../lib/models";
import { loadModelPolicy } from "../../lib/model-policy";
import { pickWithModel } from "../../lib/model-pick";
import { Banner } from "../ui";
import { Select } from "./index";
import {
  checkAgain,
  delegateBackends,
  delegateOptions,
  ensureDelegateCatalog,
  ensureModelCatalogue,
  providerGroups,
  providerOf,
} from "./model-catalog";
import { AtOnceLines, ChangedMark, checkboxChange, controlOff, readingId, RowLines, rowBusy, rowDescribedBy, rowWhy, UncheckedBanner, type LinesCopy } from "./rows";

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
      <legend class="field-label">{props.label}</legend>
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

/** The live list of Delegate's options, one read for every worker row on screen (src/components/form/shared-read.ts). */
/** A reason as one sentence: closed with a period unless it already ends in one (or "?"). */
const sentence = (text: string): string => (/[.?!]$/.test(text) ? text : `${text}.`);

/** The live list of Delegate's options, one read for every worker row on screen (src/components/form/shared-read.ts). */
const liveOptions = sharedRead(() => liveDelegateOptions());
type LiveOptions = ReturnType<typeof liveDelegateOptions>;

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

/** Backend + Model + Effort over Delegate's options (WorkerChoice, or null = none chosen yet). */
function WorkerPicker(props: { field: RowProps<unknown>["field"]; fid: string; problem: string | null; describedBy: string | undefined; live: LiveOptions | null }) {
  const value = () => (props.field.value() as DraftChoice | null | undefined) ?? null;
  const live = props.live;
  const options = () => (live ? (live[0].error ? undefined : live[0]()) : undefined) ?? delegateOptions();
  const info = () => ({ backends: delegateBackends() ?? [] });
  // Browsing stays local until a whole choice is picked: a backend or an effort alone stages nothing.
  const [browsingBackend, setBrowsingBackend] = createSignal<string | null>(null);
  const [browsingEffort, setBrowsingEffort] = createSignal<string | null>(null);
  const backend = () => browsingBackend() ?? value()?.backend ?? (info().backends[0]?.id ?? "claude-code");
  const model = () => value()?.model ?? "";
  const effort = () => browsingEffort() ?? value()?.effort ?? "";
  const choice = (): DraftChoice => ({ backend: backend() as DelegateBackendId, model: model(), effort: effort() });
  const off = () => controlOff(props.field);
  const levels = () => effortSelectOptions(info(), options(), choice());
  const settle = () => {
    setBrowsingBackend(null);
    setBrowsingEffort(null);
  };
  const pickModel = (next: string) => {
    props.field.pick(withModel({ backend: backend() as DelegateBackendId, model: "", effort: effort() }, next, options()) as never);
    settle();
  };
  const pickEffort = (next: string) => {
    if (!model()) {
      setBrowsingEffort(next);
      return;
    }
    props.field.pick({ backend: backend() as DelegateBackendId, model: model(), effort: next } as never);
    settle();
  };
  return (
    <>
      <Select
        id={`${props.fid}-backend`}
        aria-invalid={props.problem ? "true" : undefined}
        describedBy={props.describedBy}
        label="Backend"
        value={choice().backend}
        options={info().backends.map((b) => ({ value: b.id, label: b.label }))}
        disabled={off().disabled}
        aria-disabled={off().ariaDisabled}
        onChange={(v) => {
          setBrowsingBackend(v);
          setBrowsingEffort(null);
        }}
      />
      <Select
        id={`${props.fid}-model`}
        aria-invalid={props.problem ? "true" : undefined}
        describedBy={props.describedBy}
        label="Model"
        data-item={`${props.field.decl.id}#value`}
        selectClass="text-mono"
        value={model()}
        disabled={off().disabled}
        aria-disabled={off().ariaDisabled}
        onChange={pickModel}
      >
        <Show when={!model()}>
          <option value="" selected disabled>
            {options() ? "Choose a model" : "Checking…"}
          </option>
        </Show>
        <For each={modelSelectOptions(options(), choice())}>
          {(o) => (
            <option value={o.value} selected={o.value === model()} title={o.title}>
              {o.label}
            </option>
          )}
        </For>
      </Select>
      <Select
        id={`${props.fid}-effort`}
        aria-invalid={props.problem ? "true" : undefined}
        describedBy={props.describedBy}
        label="Effort"
        value={choice().effort}
        disabled={off().ariaDisabled !== "true" && (off().disabled || !model())}
        aria-disabled={off().ariaDisabled === "true" || off().disabled || !model() ? "true" : undefined}
        onChange={pickEffort}
      >
        <Show when={!choice().effort}>
          <option value="" selected disabled>
            Choose
          </option>
        </Show>
        <For each={levels()}>{(effortLevel) => <option value={effortLevel} selected={effortLevel === choice().effort}>{effortLevel}</option>}</For>
      </Select>
    </>
  );
}

/**
 * The Provider select's change: which provider's models the row shows, and nothing staged. The value stays as saved
 * until a model is picked (a provider alone is never an edit, and never clears a saved model). Null: the saved model's
 * own provider, nothing to browse.
 */
export function chooseProvider(field: RowProps<unknown>["field"], provider: string): string | null {
  const ref = (field.value() as ModelPick | null | undefined)?.model ?? "";
  return ref && providerOf(ref, providerGroups()) === provider ? null : provider;
}

/** Provider + Model + Thinking over the model list (ModelPick, or null = none chosen yet). */
function PickPicker(props: { field: RowProps<unknown>["field"]; fid: string; problem: string | null; describedBy: string | undefined }) {
  const value = () => (props.field.value() as ModelPick | null | undefined) ?? null;
  const groups = () => providerGroups();
  const [pendingProvider, setPendingProvider] = createSignal<string | null>(null);
  const ref = () => value()?.model ?? "";
  // Another provider than the saved model's, browsed: its models show, the Model select asks for one, nothing staged.
  const browsing = () => pendingProvider() !== null && (!ref() || providerOf(ref(), groups()) !== pendingProvider());
  const provider = () => (browsing() ? pendingProvider()! : ref() ? providerOf(ref(), groups()) : "");
  const shownRef = () => (browsing() ? "" : ref());
  const providers = () => {
    const list = groups().map((g) => ({ value: g.provider, label: g.label }));
    const cur = provider();
    if (cur && !list.some((p) => p.value === cur)) list.push({ value: cur, label: cur });
    return list;
  };
  const models = () => groups().find((g) => g.provider === provider())?.models ?? [];
  const levels = () => thinkingLevelsFor(ref());
  const off = () => controlOff(props.field);
  const pickRef = (next: string) => {
    const current = value();
    props.field.pick(next ? pickWithModel(current, next, thinkingLevelsFor(next)) : null);
    setPendingProvider(null);
  };
  const pickThinking = (level: string) => {
    const current = value();
    if (!current) return;
    props.field.pick(level ? { model: current.model, thinking: level } : { model: current.model });
  };
  return (
    <>
      <Select
        id={`${props.fid}-provider`}
        aria-invalid={props.problem ? "true" : undefined}
        describedBy={props.describedBy}
        label="Provider"
        value={provider()}
        disabled={off().disabled}
        aria-disabled={off().ariaDisabled}
        onChange={(v) => setPendingProvider(chooseProvider(props.field, v))}
      >
        <Show when={!provider()}>
          <option value="" selected disabled>
            Choose a provider
          </option>
        </Show>
        <For each={providers()}>{(p) => <option value={p.value} selected={p.value === provider()}>{p.label}</option>}</For>
      </Select>
      <Select
        id={`${props.fid}-model`}
        aria-invalid={props.problem ? "true" : undefined}
        describedBy={props.describedBy}
        label="Model"
        data-item={`${props.field.decl.id}#value`}
        selectClass="text-mono"
        value={shownRef()}
        disabled={off().disabled}
        aria-disabled={off().ariaDisabled}
        onChange={(v) => pickRef(v)}
      >
        <Show when={!shownRef()}>
          <option value="" selected disabled>
            Choose a model
          </option>
        </Show>
        <Show when={shownRef() !== "" && !models().some((m) => m.ref === shownRef())}>
          <option value={shownRef()} selected title={shownRef()}>
            {shownRef()} — not available
          </option>
        </Show>
        <For each={models()}>
          {(m) => (
            <option value={m.ref} selected={m.ref === shownRef()} title={m.ref}>
              {m.label}
            </option>
          )}
        </For>
      </Select>
      <Select
        id={`${props.fid}-thinking`}
        aria-invalid={props.problem ? "true" : undefined}
        describedBy={props.describedBy}
        label="Thinking"
        data-item={`${props.field.decl.id}#thinking`}
        value={value()?.thinking ?? ""}
        disabled={off().ariaDisabled !== "true" && (off().disabled || !ref() || levels().length <= 1)}
        aria-disabled={off().ariaDisabled === "true" || off().disabled || !ref() || levels().length <= 1 ? "true" : undefined}
        onChange={(v) => pickThinking(v)}
      >
        <option value="" selected={!value()?.thinking}>
          Model default
        </option>
        <For each={levels()}>{(level) => <option value={level} selected={value()?.thinking === level}>{level}</option>}</For>
      </Select>
    </>
  );
}

/** A model ref string (or null = pi's default) over the model list, grouped by provider. */
function RefPicker(props: { field: RowProps<unknown>["field"]; fid: string; problem: string | null; describedBy: string | undefined }) {
  const ref = () => (props.field.value() as string | null | undefined) ?? "";
  const groups = () => providerGroups();
  const listed = () => groups().some((g) => g.models.some((m) => m.ref === ref()));
  const off = () => controlOff(props.field);
  return (
    <Select
      id={`${props.fid}-model`}
      aria-invalid={props.problem ? "true" : undefined}
      describedBy={props.describedBy}
      label="Model"
      data-item={`${props.field.decl.id}#value`}
      selectClass="text-mono"
      value={ref()}
      disabled={off().disabled}
      aria-disabled={off().ariaDisabled}
      onChange={(v) => props.field.pick(v === "" ? null : v)}
    >
      <option value="" selected={ref() === ""}>
        pi&#39;s default
      </option>
      <Show when={ref() !== "" && !listed()}>
        <option value={ref()} selected title={ref()}>
          {ref()} (not available)
        </option>
      </Show>
      <For each={groups()}>
        {(g) => (
          <optgroup label={g.label}>
            <For each={g.models}>
              {(m) => (
                <option value={m.ref} selected={m.ref === ref()} title={m.ref}>
                  {m.label}
                </option>
              )}
            </For>
          </optgroup>
        )}
      </For>
    </Select>
  );
}

/**
 * Choosing "none" or a model in a row that may hold none (`copy.none`): `"none"` (the None card, or a switch turned
 * off) picks null when the draft holds a model, and stages nothing when it already holds none; `"some"` (the "A
 * model" card, or the switch turned on) starts choosing — the picker shows and the value stays null until a whole
 * model is picked, so no half-made value is ever staged. The row's switch on is `value !== null || choosing`.
 */
export function chooseNone(field: RowProps<unknown>["field"], choice: "none" | "some", setChoosing: (choosing: boolean) => void): void {
  if (choice === "some") {
    setChoosing(true);
    return;
  }
  setChoosing(false);
  if (field.value() !== null) field.pick(null);
}

/** The model row: switch on `copy.picker` (worker | pick | ref); throws when a model row names none. */
export function ModelRow<T>(props: ModelRowProps<T>) {
  const field = props.field;
  const id = field.decl.id;
  const fid = `setting-${id}`;
  const picker = props.copy?.picker;
  if (!picker) throw new Error(`settings kit: ${id} is a model row with no picker (copy.picker: "worker" | "pick" | "ref")`);
  const copy = () => props.copy as RowCopy<T> | undefined;
  const none = copy()?.none;
  const [choosing, setChoosing] = createSignal(props.startChoosing === true);
  // Back to what is read (a discard or a landed save): the start-choosing state ends, so a row holding none shows off.
  let wasDirty = false;
  createEffect(() => {
    const dirty = field.dirty();
    if (wasDirty && !dirty) setChoosing(false);
    wasDirty = dirty;
  });
  onMount(() => {
    if (picker === "worker") ensureDelegateCatalog();
    else ensureModelCatalogue();
  });
  // The live worker list (the page's own read): one shared read, only for a worker row in the browser.
  const live = !isServer && picker === "worker" ? liveOptions.acquire() : null;
  if (!isServer && picker === "worker") onCleanup(() => liveOptions.release());
  const problem = () => field.problem();
  const why = rowWhy(field);
  const off = () => field.disabled() !== null;
  const ctl = () => controlOff(field);
  const describedBy = rowDescribedBy(field, fid, why);
  const value = () => field.value() as unknown;
  // On: a model is held, or the person is choosing one (the switch turned on, the "A model" card picked).
  const on = () => value() !== null || choosing();
  const showPicker = () => none === undefined || on();
  const choose = (which: "none" | "some") => chooseNone(field as RowProps<unknown>["field"], which, setChoosing);
  // copy.unusable: the plain-data warning state (SUM-019), drawn under the row while the screen passes it.
  const unusable = () => copy()?.unusable;
  // copy.unchecked: the warn banner while the options list couldn't be read and the value isn't none.
  const unchecked = () => copy()?.unchecked;
  const optionsFailed = () => props.optionsFailed === true || (live !== null && live[0].error === true);
  const uncheckedNow = () => (optionsFailed() && on() ? unchecked() : undefined);
  const retryOptions = () => {
    if (props.retryOptions) return checkAgain(props.retryOptions);
    if (picker === "worker") {
      if (live) void live[1].refetch();
      else ensureDelegateCatalog();
    } else {
      void loadModels().catch(() => undefined);
      void loadModelPolicy().catch(() => undefined);
    }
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
    if (none === undefined) return undefined;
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
        {picker === "worker" ? (
          <WorkerPicker field={field as RowProps<unknown>["field"]} fid={fid} problem={problem()} describedBy={describedBy()} live={live} />
        ) : picker === "pick" ? (
          <PickPicker field={field as RowProps<unknown>["field"]} fid={fid} problem={problem()} describedBy={describedBy()} />
        ) : (
          <RefPicker field={field as RowProps<unknown>["field"]} fid={fid} problem={problem()} describedBy={describedBy()} />
        )}
      </RowFrame>
    </Show>
  );
}

/**
 * PageView's drawer for a page `model` row (item 138): draws ModelRow with the page's field, copy and offer read
 * (`optionsFailed` / `retryOptions`, item 107's "couldn't check" banner). Pass it in `PageView`'s `rowDrawers.model`
 * from the screen's own module, so ModelRow's code stays in that screen's chunk and never the shared page chunk.
 */
export const MODEL_ROW_DRAWER: RowDrawer = (props) =>
  ModelRow({
    get field() {
      return props.field;
    },
    get copy() {
      return props.copy;
    },
    get optionsFailed() {
      return props.offer?.failed() === true;
    },
    get retryOptions() {
      return props.offer?.retry;
    },
  } as never);
