/**
 * Settings kit G2: the model row ("one model picker everywhere", design J), over a declared model
 * setting and its field binding. `copy.picker` says which shape the declaration's value has:
 * - `worker`: WorkerChoice { backend, model, effort }, Backend + Model + Effort over Delegate's
 *   options, using delegate-form.ts's own helpers (withBackend, withModel, modelSelectOptions,
 *   effortSelectOptions) as WorkerSlotRow does. `copy.effort: false` (item 61, Summaries' summary line) draws
 *   Backend + Model only and picks `{ backend, model }` (a backend change picks `{ backend, model: "" }`, so the
 *   model blanks and Save waits); `copy.offer: "background"` (item 61) lists the models a background job may run
 *   on (Antigravity's left out), marked " — turned off" by the global model policy only — never Delegate's
 *   subagent denial (SUM-032) — and needs the screen's plain-data words; `copy.offer: "overseer"` (item 73,
 *   Overseer's idea explorer) keeps Delegate's options and subagent marks but drops Claude Opus 5 (never offered for
 *   the explorer), keeps the saved/current choice listed, and draws one `p.field-hint` under the row marked
 *   `<id>#loading` while the backends load (`words.loading`) or failed (the `words.failed` 101 template filled from
 *   the draft value with `{backend}`, `{model}`, `{effort}`), nothing once loaded;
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
import type { DelegateBackendId, DelegateOptions } from "../../../shared/protocol";
import type { ModelPick } from "../../../shared/powers";
import type { ModelNoneSeed, ModelRefPick, ModelWords, OptionCopy, RowCopy, RowDrawer, RowProps } from "../../../shared/settings-kit";
import { backendModels, effortSelectOptions, findListedModel, modelSelectOptions, sessionScoped, unlistedClaudeAlias, withModel, type DraftChoice, type SelectOption } from "../../lib/delegate-form";
import { loadModels, modelByRef, modelList, thinkingLevelsFor } from "../../lib/models";
import { refLabel, refLabels } from "../../lib/model-names";
import { claudeName as claudeModelName } from "../../../pi-config/extensions/claude-code/catalog.ts";
import { CLAUDE_CODE_PROVIDER } from "../../../shared/account-setup.ts";
import { THINKING_LEVELS } from "../../../shared/profiles.ts";
import { loadModelPolicy, type ModelPolicy } from "../../lib/model-policy";
import { forBackgroundJobs } from "../../../shared/antigravity";
import { namedModel } from "../../../shared/fireworks";
import { fillTemplate } from "../../lib/settings-kit/action-state";
import { pickWithModel } from "../../lib/model-pick";
import { Banner } from "../ui";
import { Select } from "./index";
import {
  checkAgain,
  delegateBackends,
  delegateBackendsFailed,
  delegateOptions,
  ensureDelegateCatalog,
  ensureModelCatalogue,
  ensureModelPolicy,
  modelPolicy,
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

/**
 * A worker row's plain-data words over delegate-form's options (item 113): each suffix delegate-form adds after a
 * model's name is replaced when the screen gives its own (plain data; left out, Delegate's wording stays).
 */
function wordedOptions(options: readonly SelectOption[], words: ModelWords | undefined): SelectOption[] {
  if (!words) return [...options];
  const swap = (label: string, from: string, to: string | undefined): string | null => (to !== undefined && label.endsWith(from) ? label.slice(0, -from.length) + to : null);
  return options.map((o) => {
    const label = swap(o.label, " — off for subagents", words.offForSubagents) ?? swap(o.label, " — not verified", words.notVerified) ?? swap(o.label, " — not offered", words.notOffered) ?? o.label;
    return label === o.label ? o : { ...o, label };
  });
}

/**
 * Whether the global model policy turned this backend/model off (the same rule today's Summaries rows obey,
 * src/lib/summarizer-form.ts summarizerDenial: a pi ref's provider prefix, for Claude Code the backend itself; a
 * Claude model matches its bare id or "claude-code/<id>"). Only the global list: a subagent switch never counts
 * (SUM-032).
 */
function turnedOffByPolicy(policy: ModelPolicy | null, backend: DelegateBackendId, model: string): boolean {
  if (!policy || !model) return false;
  const lower = (s: string) => s.trim().toLowerCase();
  const ref = lower(model);
  const provider = backend === "pi" ? ref.slice(0, Math.max(0, ref.indexOf("/"))) : backend;
  if (provider && policy.disabledProviders.some((p) => lower(p) === provider)) return true;
  const refs = backend === "pi" ? [ref] : [ref, `${backend}/${ref}`];
  return policy.disabledModels.some((m) => refs.includes(lower(m)));
}

/**
 * A background offer's model options (item 61; today's Summaries words and labels, src/lib/summarizer-form.ts
 * summarizerModelOptions): the models a background job may run on (Antigravity's left out), marked " — turned off"
 * by the global model policy only — never Delegate's subagent `denied` — and a stored model the list doesn't hold
 * kept listed with the screen's not-verified / not-offered suffix.
 */
function backgroundOptions(options: DelegateOptions | undefined, choice: DraftChoice, policy: ModelPolicy | null, words: ModelWords): SelectOption[] {
  const list = forBackgroundJobs(options);
  const models = backendModels(list, choice.backend);
  const claude = choice.backend === "claude-code";
  const word = refLabels([...(models ?? []).map((m) => m.id), ...(choice.model ? [choice.model] : [])]);
  const kept = (claude && claudeModelName(choice.model)) || (claude ? choice.model : word(choice.model));
  const turnedOff = words.turnedOff ?? " — turned off";
  const mark = (model: string) => (turnedOffByPolicy(policy, choice.backend, model) ? turnedOff : "");
  const out: SelectOption[] = (models ?? []).map((m) => {
    const name = claude ? m.name : word(m.id);
    return { value: m.id, label: `${name}${mark(m.id)}`, ...(name !== m.id ? { title: m.id } : {}) };
  });
  if (choice.model && !out.some((o) => o.value === choice.model)) {
    const listedAs = models ? findListedModel(models, choice.backend, choice.model) : undefined;
    if (listedAs) out.unshift({ value: choice.model, label: claude ? listedAs.name : word(choice.model), title: choice.model });
    else {
      const unseen = models === null || sessionScoped(list, choice) || unlistedClaudeAlias(choice);
      const suffix = unseen ? (words.notVerified ?? " — not verified") : (words.notOffered ?? " — not offered");
      out.unshift({ value: choice.model, label: `${kept}${suffix}`, ...(kept !== choice.model ? { title: choice.model } : {}) });
    }
  }
  return out;
}

/** Claude Opus 5 — never offered for the overseer explorer (plain or `[1m]`, bare or as a pi ref's id; today's
 * src/lib/overseer-draft.ts NEVER_EXPLORER_MODEL); Opus 5.5 is a different id and stays. */
const NEVER_EXPLORER_MODEL = /(^|\/)claude-opus-5(\[1m\])?$/;

/**
 * An overseer offer's Delegate options (item 73): Delegate's own list with its subagent marks, minus Claude Opus 5
 * from every backend that listed its models (`models: null` stays unlisted, never "no models").
 */
function explorerOfferOptions(options: DelegateOptions | undefined): DelegateOptions | undefined {
  if (!options) return undefined;
  return {
    backends: options.backends.map((b) =>
      b.models === null ? b : { ...b, models: b.models.filter((m) => !NEVER_EXPLORER_MODEL.test(m.id)) },
    ),
  };
}

/**
 * A worker row's model options as the row draws them (item 61/73): Delegate's worded options, the background offer's
 * global-policy list, or the overseer offer's filtered Delegate list. The model row also reads this for the failed
 * line's `{model}` (its option label when the list holds it).
 */
function workerModelOptions(
  options: DelegateOptions | undefined,
  choice: DraftChoice,
  offer: RowCopy<unknown>["offer"],
  policy: ModelPolicy | null,
  words: ModelWords | undefined,
): SelectOption[] {
  if (offer === "background") return backgroundOptions(options, choice, policy, words ?? {});
  const list = offer === "overseer" ? explorerOfferOptions(options) : options;
  return wordedOptions(modelSelectOptions(list, choice), words);
}

/**
 * What a worker row picks when its model changes (item 61): `{ backend, model }` with no effort key when `effort:
 * false` (Summaries' summary line); otherwise today's worker choice, keeping the effort the new model takes and
 * blanking one it doesn't (`withModel`).
 */
export function workerModelPick(
  prev: { effort?: unknown } | null | undefined,
  backend: DelegateBackendId,
  model: string,
  options: DelegateOptions | undefined,
  noEffort: boolean,
): { backend: DelegateBackendId; model: string; effort?: string } {
  if (noEffort) return { backend, model };
  return withModel({ backend, model: "", effort: typeof prev?.effort === "string" ? prev.effort : "" }, model, options);
}

/**
 * What a worker row picks when its backend changes (item 61): `{ backend, model: "" }` with `effort: false`
 * (Summaries' summary line: the model blanks and Save waits); null with effort, which only browses locally and
 * stages nothing (today's worker picker).
 */
export function workerBackendPick(next: DelegateBackendId, noEffort: boolean): { backend: DelegateBackendId; model: string } | null {
  return noEffort ? { backend: next, model: "" } : null;
}

/**
 * A chat model change's effort (today's Profiles rule, src/components/SubagentProfilesSettings.tsx:346-350): a level
 * kept when the new model takes it (or its levels are unknown: `levels` undefined), "" when the model doesn't take
 * it or no level was set yet (""), null when the model is cleared or the effort was the model's own (null).
 */
export function nextChatEffort(nextRef: string, prev: string | null | undefined, levels: readonly string[] | undefined): string | null {
  if (!nextRef) return null;
  if (prev && (!levels || levels.includes(prev))) return prev;
  if (prev !== null && prev !== undefined) return "";
  return null;
}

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

/** Backend + Model (+ Effort unless `noEffort`) over Delegate's options (or the background offer; item 61). */
function WorkerPicker(props: {
  field: RowProps<unknown>["field"];
  fid: string;
  problem: string | null;
  describedBy: string | undefined;
  live: LiveOptions | null;
  words?: ModelWords;
  noEffort: boolean;
  offer?: RowCopy<unknown>["offer"];
}) {
  const value = () => (props.field.value() as DraftChoice | null | undefined) ?? null;
  const noEffort = props.noEffort;
  const background = props.offer === "background";
  const overseer = props.offer === "overseer";
  const live = props.live;
  const options = () => (live ? (live[0].error ? undefined : live[0]()) : undefined) ?? delegateOptions();
  /** A background offer's options: a background job may not run on Antigravity models. An overseer offer's: Delegate's
   * own list minus Claude Opus 5. */
  const offerOptions = () => (background ? forBackgroundJobs(options()) : overseer ? explorerOfferOptions(options()) : options());
  const info = () => ({ backends: delegateBackends() ?? [] });
  const word = <K extends keyof ModelWords>(key: K, fallback: string): string => (props.words?.[key] as string | undefined) ?? fallback;
  // With Effort, browsing stays local until a whole choice is picked: a backend or an effort alone stages nothing.
  // Without it (effort: false, item 61), a backend change picks { backend, model: "" } at once (the model blanks).
  const [browsingBackend, setBrowsingBackend] = createSignal<string | null>(null);
  const [browsingEffort, setBrowsingEffort] = createSignal<string | null>(null);
  const backend = () => browsingBackend() ?? value()?.backend ?? (info().backends[0]?.id ?? "claude-code");
  const model = () => value()?.model ?? "";
  const effort = () => (noEffort ? "" : (browsingEffort() ?? value()?.effort ?? ""));
  const choice = (): DraftChoice => ({ backend: backend() as DelegateBackendId, model: model(), effort: effort() });
  const modelOptions = (): SelectOption[] => workerModelOptions(options(), choice(), props.offer, modelPolicy(), props.words);
  const off = () => controlOff(props.field);
  const levels = () => effortSelectOptions(info(), offerOptions(), choice());
  const settle = () => {
    setBrowsingBackend(null);
    setBrowsingEffort(null);
  };
  const pickModel = (next: string) => {
    props.field.pick(workerModelPick(value(), backend() as DelegateBackendId, next, offerOptions(), noEffort) as never);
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
          if (noEffort) {
            if (v === backend()) return;
            props.field.pick(workerBackendPick(v as DelegateBackendId, true) as never);
            settle();
            return;
          }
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
            {options() ? word("choose", "Choose a model") : word("checking", "Checking…")}
          </option>
        </Show>
        <For each={modelOptions()}>
          {(o) => (
            <option value={o.value} selected={o.value === model()} title={o.title}>
              {o.label}
            </option>
          )}
        </For>
      </Select>
      <Show when={!noEffort}>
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
              {word("chooseEffort", "Choose")}
            </option>
          </Show>
          <For each={levels()}>{(effortLevel) => <option value={effortLevel} selected={effortLevel === choice().effort}>{effortLevel}</option>}</For>
        </Select>
      </Show>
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

/**
 * A model ref string (or null = pi's default) over the model list, grouped by provider; or, when the value is a
 * ModelRefPick pair (item 113: Profiles' "This chat model" and "This chat effort"), also its effort select over the
 * model's thinking levels. Words are plain data (`words`: own model first, Claude Code suffix, "Its default", labels);
 * left out, the kit's own wording stays (Overseer's "pi's default" / "(not available)").
 */
function RefPicker(props: { field: RowProps<unknown>["field"]; fid: string; problem: string | null; describedBy: string | undefined; words?: ModelWords }) {
  const raw = () => props.field.value();
  const pair = (): ModelRefPick | null => (raw() !== null && typeof raw() === "object" ? (raw() as ModelRefPick) : null);
  const ref = () => (pair() ? (pair()!.model ?? "") : ((raw() as string | null | undefined) ?? ""));
  const thinking = (): string | null => {
    const p = pair();
    if (!p) return null;
    return p.thinking === undefined ? null : p.thinking;
  };
  const groups = () => providerGroups();
  const listed = () => groups().some((g) => g.models.some((m) => m.ref === ref()));
  const off = () => controlOff(props.field);
  const words = () => props.words;
  // A Claude Code model reads "<name> · Claude Code" when the screen gives the plain-data suffix.
  const claudeLabel = (provider: string, m: { id: string; label: string }): string =>
    provider === CLAUDE_CODE_PROVIDER && words()?.claudeCode !== undefined ? `${claudeModelName(m.id) ?? m.id}${words()!.claudeCode}` : m.label;
  // An out-of-list saved ref stays listed: today's Profiles labels it by refLabel; without words the kit says not available.
  const outsideLabel = (): string => (words()?.keepOwn !== undefined || words()?.claudeCode !== undefined ? refLabel(ref()) : `${ref()} (not available)`);
  const pickRef = (v: string) => {
    const p = pair();
    if (!p) {
      props.field.pick(v === "" ? null : v);
      return;
    }
    const levels = v !== "" && modelByRef(v) ? modelByRef(v)!.thinkingLevels : undefined;
    props.field.pick({ model: v === "" ? null : v, thinking: nextChatEffort(v, p.thinking, levels) } as never);
  };
  const levels = (): readonly string[] => modelList()?.find((m) => m.ref === ref())?.thinkingLevels ?? [...THINKING_LEVELS];
  const pickThinking = (v: string) => {
    const p = pair();
    if (!p) return;
    props.field.pick({ model: p.model, thinking: v === "default" ? null : v } as never);
  };
  return (
    <>
      <Select
        id={`${props.fid}-model`}
        aria-invalid={props.problem ? "true" : undefined}
        describedBy={props.describedBy}
        label={words()?.modelLabel ?? "Model"}
        data-item={`${props.field.decl.id}#value`}
        selectClass="text-mono"
        value={ref()}
        disabled={off().disabled}
        aria-disabled={off().ariaDisabled}
        onChange={(v) => pickRef(v)}
      >
        <option value="" selected={ref() === ""}>
          {words()?.keepOwn ?? "pi's default"}
        </option>
        <Show when={ref() !== "" && !listed()}>
          <option value={ref()} selected title={ref()}>
            {outsideLabel()}
          </option>
        </Show>
        <For each={groups()}>
          {(g) => (
            <optgroup label={g.label}>
              <For each={g.models}>
                {(m) => (
                  <option value={m.ref} selected={m.ref === ref()} title={m.ref}>
                    {claudeLabel(g.provider, m)}
                  </option>
                )}
              </For>
            </optgroup>
          )}
        </For>
      </Select>
      <Show when={pair()}>
        <Select
          id={`${props.fid}-effort`}
          aria-invalid={props.problem ? "true" : undefined}
          describedBy={props.describedBy}
          label={words()?.effortLabel ?? "Effort"}
          data-item={`${props.field.decl.id}#effort`}
          value={thinking() === "" ? "" : (thinking() ?? "default")}
          disabled={off().ariaDisabled !== "true" && (off().disabled || !ref())}
          aria-disabled={off().ariaDisabled === "true" || off().disabled || !ref() ? "true" : undefined}
          onChange={(v) => pickThinking(v)}
        >
          <Show when={thinking() === ""}>
            <option value="" selected disabled>
              {words()?.chooseEffort ?? "Choose"}
            </option>
          </Show>
          <option value="default" selected={thinking() === null}>
            {words()?.effortDefault ?? "Model default"}
          </option>
          <For each={levels()}>{(level) => <option value={level} selected={level === thinking()}>{level}</option>}</For>
        </Select>
      </Show>
    </>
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

/** The model row: switch on `copy.picker` (worker | pick | ref); throws when a model row names none. */
export function ModelRow<T>(props: ModelRowProps<T>) {
  const field = props.field;
  const id = field.decl.id;
  const fid = `setting-${id}`;
  const picker = props.copy?.picker;
  if (!picker) throw new Error(`settings kit: ${id} is a model row with no picker (copy.picker: "worker" | "pick" | "ref")`);
  // Item 61: a background offer needs the screen's own words for every mark (plain data, required with the offer).
  if (picker === "worker" && props.copy?.offer === "background") {
    const words = props.copy.words;
    const missing = (["turnedOff", "notVerified", "notOffered", "choose", "checking"] as const).filter((k) => {
      const w = words?.[k];
      return typeof w !== "string" || w.trim() === "";
    });
    if (missing.length > 0) throw new Error(`settings kit: ${id} is a background model row with no copy.words for ${missing.join(", ")}`);
  }
  // Item 73: the overseer offer's backends line needs the screen's loading and failed words (plain data).
  if (picker === "worker" && props.copy?.offer === "overseer") {
    const words = props.copy.words;
    const missing = (["loading", "failed"] as const).filter((k) => {
      const w = words?.[k];
      return typeof w !== "string" || w.trim() === "";
    });
    if (missing.length > 0) throw new Error(`settings kit: ${id} is an overseer model row with no copy.words for ${missing.join(", ")}`);
  }
  const copy = () => props.copy as RowCopy<T> | undefined;
  const none = copy()?.none;
  // Item 163: a none seed stages a worker choice { backend, model, effort }; it is refused on another picker at render.
  if (none?.form === "switch" && none.seed !== undefined && picker !== "worker") throw new Error(`settings kit: ${id} names a none seed but is a ${picker} row: a seed is for a worker picker`);
  const [choosing, setChoosing] = createSignal(props.startChoosing === true);
  // Back to what is read (a discard or a landed save): the start-choosing state ends, so a row holding none shows off.
  let wasDirty = false;
  createEffect(() => {
    const dirty = field.dirty();
    if (wasDirty && !dirty) setChoosing(false);
    wasDirty = dirty;
  });
  onMount(() => {
    if (picker === "worker") {
      ensureDelegateCatalog();
      if (props.copy?.offer === "background") void ensureModelPolicy().catch(() => undefined);
    } else ensureModelCatalogue();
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
  const choose = (which: "none" | "some") =>
    chooseNone(
      field as RowProps<unknown>["field"],
      which,
      setChoosing,
      which === "some" ? fillNoneSeed(id, none?.form === "switch" ? none.seed : undefined, props.values?.(field.value() as T)) : undefined,
    );
  // copy.unusable: the plain-data warning state (SUM-019), drawn under the row while the screen passes it.
  const unusable = () => copy()?.unusable;
  // copy.unchecked: the warn banner while the options list couldn't be read and the value isn't none.
  const unchecked = () => copy()?.unchecked;
  const optionsFailed = () => props.optionsFailed === true || (live !== null && live[0].error === true);
  const uncheckedNow = () => (optionsFailed() && on() ? unchecked() : undefined);
  // Item 73: an overseer offer's backends line, one p.field-hint under the row marked <id>#loading: loading while the
  // backends load (delegateBackends() undefined and not failed), the failed template filled from the draft value
  // when they couldn't be read, nothing once loaded.
  const workerOptions = () => (live ? (live[0].error ? undefined : live[0]()) : undefined) ?? delegateOptions();
  const loadingLine = (): JSX.Element | undefined => {
    if (picker !== "worker" || copy()?.offer !== "overseer") return undefined;
    const words = copy()?.words;
    if (delegateBackends() !== undefined || !words) return undefined;
    if (!delegateBackendsFailed()) return <p class="field-hint" data-item={`${id}#loading`}>{words.loading}</p>;
    const raw = field.value() as Partial<DraftChoice> | null | undefined;
    const choice: DraftChoice = { backend: (raw?.backend ?? "") as DelegateBackendId, model: raw?.model ?? "", effort: raw?.effort ?? "" };
    const list = explorerOfferOptions(workerOptions());
    const models = backendModels(list, choice.backend);
    const listed = models ? findListedModel(models, choice.backend, choice.model) : undefined;
    let model = namedModel(choice.model);
    if (listed) {
      const found = workerModelOptions(workerOptions(), choice, "overseer", modelPolicy(), words).find((o) => o.value === choice.model);
      if (found) model = found.label;
    }
    return (
      <p class="field-hint" data-item={`${id}#loading`}>
        {fillTemplate(id, words.failed ?? "", { backend: choice.backend, model, effort: choice.effort }, "failed words")}
      </p>
    );
  };
  const retryOptions = () => {
    if (props.retryOptions) return checkAgain(props.retryOptions);
    if (picker === "worker") {
      if (live) void live[1].refetch();
      else ensureDelegateCatalog();
      if (props.copy?.offer === "background") void loadModelPolicy().catch(() => undefined);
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
            {loadingLine()}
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
          <WorkerPicker
            field={field as RowProps<unknown>["field"]}
            fid={fid}
            problem={problem()}
            describedBy={describedBy()}
            live={live}
            words={copy()?.words}
            noEffort={copy()?.effort === false}
            offer={copy()?.offer}
          />
        ) : picker === "pick" ? (
          <PickPicker field={field as RowProps<unknown>["field"]} fid={fid} problem={problem()} describedBy={describedBy()} />
        ) : (
          <RefPicker field={field as RowProps<unknown>["field"]} fid={fid} problem={problem()} describedBy={describedBy()} words={copy()?.words} />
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
    get values() {
      return props.values;
    },
    get optionsFailed() {
      return props.offer?.failed() === true;
    },
    get retryOptions() {
      return props.offer?.retry;
    },
  } as never);
