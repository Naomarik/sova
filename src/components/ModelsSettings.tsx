import { createMemo, For, onCleanup, onMount, Show, type JSX } from "solid-js";
import { isServer } from "solid-js/web";
import type { FireworksModelState, ModelCheckStatus, ModelInfo } from "../../shared/protocol";
import type { FormStatus } from "../../shared/settings-kit";
import { INSTRUCTION_FIELDS, INSTRUCTION_LABEL, type InstructionField } from "../../shared/model-instructions";
import { LIMIT_RULE } from "../../shared/provider-limits";
import { FIREWORKS_PROVIDER } from "../../shared/fireworks";
import { fireworksLine, keptNote, newFireworksRefs, reasonText, checkNowBlocked } from "../lib/fireworks-check";
import { clockTime } from "../lib/format";
import { checkLine, newRefs } from "../lib/model-check";
import { listNames, matchesWords } from "../lib/model-names";
import { CLAUDE_CODE_PROVIDER, modelEnabled, providerEnabled, providerSubagentEnabled, providerSubagentPreference, type ModelPolicy } from "../lib/model-policy";
import type { ModelsSource } from "../lib/models-live";
import { modelsLive } from "../lib/models-draft";
import { accountFor, fireworksUnoffered, groupMatches, loweredNote, providerMetaText, providerName } from "../lib/models-view";
import { instructionSpec, limitPartSpec, modelOffSpec, providerOffSpec, subagentModelSpec, subagentProviderSpec } from "../lib/models-parts";
import { providerGrouper, type ProviderGroup } from "../lib/provider-groups";
import { MODELS_FORM_OPTIONS } from "../lib/settings-forms/models";
import { PAGE } from "../lib/settings-pages/models";
import { PageView, type FormWords, type MultiFormWords, type ViewContext } from "./form/page";
import { LIST_ROW_DRAWER } from "./form/list-row";
import { TextArea } from "./form/index";
import { boxProps, ChangedChip, NumberRow, readLineId, rowBusy, SwitchRow, type LinesCopy } from "./form/rows";
import { ButtonRow } from "./form/button-row";
import { ModelsSearch } from "./ModelsSearch";
import { Banner, Icon } from "./ui";
import type { PartBinding } from "../../shared/settings-kit";
import { sentence } from "../lib/sentence";
import "./ModelsSettings.css";

const OLLAMA_CLOUD = "ollama-cloud";

/**
 * The words each form's failures are said in (MOD-003, MOD-009, MOD-010, MOD-012, MOD-040, MOD-041). With several
 * failed, the one banner keeps today's policy title when the policy is among them (the list is replaced by it, as
 * today) and, by Kit 151's readFailedCovers, only the policy sentence (master SettingsDialog.tsx:813-827); with the
 * policy read, it names the two that failed in one sentence, which both give and the banner says once. One form failed
 * keeps that form's own words (limits alone: master :1022-1033). `failed`: the forms whose read failed, by label.
 */
export const modelsWords = (failed: () => readonly string[]): MultiFormWords & ((form: FormStatus) => FormWords) => {
  const bothBoxes = () => !failed().includes("Models") && failed().length === 2;
  const offTogether = "The At once fields and the Instructions boxes are off until they load. Nothing was changed.";
  const words = (form: FormStatus): FormWords =>
    form.label === "Models"
      ? {
          readFailed: "Couldn't read the model policy",
          readUnchanged: "The list below may not match the server. Nothing was changed.",
          saveFailed: "Couldn't save the model policy.",
          saveUnchanged: "Your saved policy is unchanged.",
        }
      : form.label === "Model instructions"
        ? {
            readFailed: "Couldn't load the model instructions.",
            readUnchanged: bothBoxes() ? offTogether : "The Instructions boxes are off until they load. Nothing was changed.",
            saveFailed: "Couldn't save the model instructions.",
            saveUnchanged: "Your saved instructions are unchanged.",
          }
        : {
            readFailed: "Couldn't load the request limits.",
            readUnchanged: bothBoxes() ? offTogether : "The At once fields are off until they load. Nothing was changed.",
            saveFailed: "Couldn't save the request limits.",
            saveUnchanged: "Your saved limits are unchanged.",
          };
  // A getter: which forms failed is known only when the banner is drawn.
  Object.defineProperty(words, "readFailedPage", {
    get: () => (bothBoxes() ? "Couldn't load the request limits and the model instructions." : "Couldn't read the model policy"),
  });
  return Object.assign(words as typeof words & { readFailedPage: string }, { readFailedCovers: ["Models"] });
};

export const MODELS_WORDS = modelsWords(() => [modelsLive.policyForm, modelsLive.limitsForm, modelsLive.instructionsForm].filter((f) => f.loadError() !== null).map((f) => f.label));

const listOf = (f: { value(): unknown }): string[] => (f.value() as string[] | undefined) ?? [];

/** The policy's four lists as the editor's fields hold them now. */
const policyOfFields = (f: {
  providers: { value(): unknown };
  models: { value(): unknown };
  subProviders: { value(): unknown };
  subModels: { value(): unknown };
}): ModelPolicy => ({
  disabledProviders: listOf(f.providers),
  disabledModels: listOf(f.models),
  subagentDisabledProviders: listOf(f.subProviders),
  subagentDisabledModels: listOf(f.subModels),
});

/** Why the provider group's model list is lowered now, as today's note ("lowered to 4 until 3:12 PM"). */
const loweredFor = (source: ModelsSource, provider: string): string | undefined => loweredNote(source.limits()?.lowered?.[provider]);

/** The groups a screen state draws: the Claude Code backend's own lead, then providers by name, plus orphans named by policy or limits. */
function listedGroups(models: readonly ModelInfo[], policy: ModelPolicy, limitNames: readonly string[]): ProviderGroup[] {
  const grouper = providerGrouper({ provider: CLAUDE_CODE_PROVIDER, models: [], note: "Claude Code workers" });
  return grouper.withPolicy(grouper.byModels(models), policy, limitNames);
}

/** The limit providers the editor knows: the limits record's providers and the form's own draft keys. */
function limitProviders(limits: Record<string, number> | undefined, source: ModelsSource): string[] {
  const keys = new Set<string>([...Object.keys(limits ?? {}), ...Object.keys(source.limits()?.limits ?? {})]);
  if (source.fireworks()?.hasKey) keys.add(FIREWORKS_PROVIDER);
  return [...keys];
}

/** One provider's account words beside its count (addition #16), in Accounts' own words. */
const accountOf = (source: ModelsSource, provider: string): string | undefined => accountFor(provider, source.keys(), source.claudeAccounts());

/**
 * One switch in its column. The column's head and the row's name say what it is, so its own words, and why it is off,
 * are for screen readers; the pointer gets the reason as a tooltip.
 */
function SwitchCell(props: { field: unknown }) {
  const why = () => (props.field as { disabled(): string | null }).disabled() ?? undefined;
  return (
    <div class="form-row-control models-cell" title={why()}>
      <SwitchRow field={props.field as never} copy={{ hideLabel: true }} />
    </div>
  );
}

/** What each Instructions box's text does, and when. */
const INSTRUCTION_HINT: Record<InstructionField, string> = {
  main: "Added last to what your own chats on this model are told. An open chat takes a change at its next turn.",
  subagents: "Added last to what workers on this model are told, when they start or resume.",
};

/** One model's text as its row reads it. White space alone is no text, so typing it is no change. */
interface InstructionText {
  field: PartBinding<string>;
  has(): boolean;
}

/** Part of an element id: a ref may hold a space, which would split it in two wherever aria names ids. */
const idOf = (ref: string): string => encodeURIComponent(ref);

/** One Instructions box: the model is in its name for screen readers; the row above says it to everyone else. */
function InstructionBox(props: { which: InstructionField; model: string; text: InstructionText }) {
  const field = props.text.field;
  const fid = `setting-${idOf(field.decl.id)}`;
  const label = (
    <>
      {INSTRUCTION_LABEL[props.which]}
      <span class="visually-hidden"> instructions for {props.model}</span>
    </>
  );
  return (
    <div data-item={field.decl.id} aria-busy={rowBusy(field)}>
      <TextArea {...boxProps(field, { hint: INSTRUCTION_HINT[props.which] } as LinesCopy, fid, field.decl.id)} label={label} rows={4} />
    </div>
  );
}

function ModelRow(props: {
  m: ModelInfo;
  word(m: ModelInfo, id: string): string;
  kept: ReadonlyMap<string, string | undefined>;
  freshOllama: ReadonlySet<string>;
  freshFireworks: ReadonlySet<string>;
  enable: () => unknown;
  subagent: () => unknown;
  text: (which: InstructionField) => InstructionText;
  open: boolean;
  onOpen(): void;
}) {
  const m = () => props.m;
  const texts = INSTRUCTION_FIELDS.map((which) => ({ which, ...props.text(which) }));
  /** The model as its switches say it: a Fireworks one by its name, any other by its ref. */
  const name = () => props.word(m(), m().ref);
  const bodyId = () => `models-instructions-${idOf(m().ref)}`;
  const tip = () => (m().provider === FIREWORKS_PROVIDER ? "This key could first use it in the last week" : "Added from Ollama Cloud's list in the last week");
  const mark = () => (m().provider === FIREWORKS_PROVIDER ? "models.fireworks-check#new" : "models.ollama-check#new");
  return (
    <li class="models-row models-model-row">
      <div class="models-model-head">
        <div class="models-model-name" data-item="models.list#model-id" title={m().ref}>
          {props.word(m(), m().id)}
          <Show when={props.freshOllama.has(m().ref) || props.freshFireworks.has(m().ref)}>
            {" "}
            <span data-item={mark()} title={tip()}>
              <span class="chip chip-info">
                <i class="chip-dot" aria-hidden="true" />
                New
              </span>
            </span>
          </Show>
          <Show when={props.kept.get(m().ref)}>{(why) => <div class="fireworks-kept" data-item="models.fireworks-check#kept">{why()}</div>}</Show>
        </div>
        <span class="models-instructions-end">
          <For each={texts}>
            {(t) => (
              <Show when={t.has()}>
                <span class="chip" data-item="models.instructions#has">{INSTRUCTION_LABEL[t.which]}</span>
              </Show>
            )}
          </For>
          {/* Open, each box says it itself. */}
          <Show when={!props.open && texts.some((t) => t.field.dirty())}>
            <ChangedChip />
          </Show>
          <button
            type="button"
            class="button button-ghost button-sm"
            data-local="Open instructions"
            data-item="models.instructions#open"
            aria-label={`Instructions for ${name()}`}
            aria-expanded={props.open}
            aria-controls={props.open ? bodyId() : undefined}
            onClick={() => props.onOpen()}
          >
            <Icon name="chevron-right" small class={props.open ? "icon-twist models-twist-open" : "icon-twist"} />
            Instructions
          </button>
        </span>
      </div>
      <SwitchCell field={props.enable()} />
      <SwitchCell field={props.subagent()} />
      {/* A model row has no At once box: the limit is its provider's (MOD-034). */}
      <span class="models-no-limit" aria-hidden="true" data-item="models.request-limits#per-provider" />
      <Show when={props.open}>
        <div class="form-stack models-instructions" id={bodyId()} role="group" aria-label={`Instructions for ${name()}`} data-item="models.instructions">
          <span class="field-label visually-hidden">Instructions</span>
          <For each={texts}>{(t) => <InstructionBox which={t.which} model={name()} text={t} />}</For>
        </div>
      </Show>
    </li>
  );
}

function OllamaCheck(props: { source: ModelsSource; status: ModelCheckStatus }) {
  const line = () =>
    props.source.checkError() ? `Couldn't check: ${sentence(props.source.checkError()!)}` : checkLine(props.status, props.source.now(), props.source.checking());
  return (
    <div class="models-check">
      <span class="models-check-line" data-item="models.ollama-check" aria-live="polite">
        {line()}
      </span>
      <span class="form-actions" data-item="models.check-ollama">
        <ButtonRow
          size="sm"
          action={props.source.ollamaAction()}
          title={
            props.status.enabled
              ? `Check ${OLLAMA_CLOUD}'s model list now`
              : "Model checks are off on this server (PI_OFFLINE or SOVA_MODELS_FETCH=off)"
          }
        />
      </span>
    </div>
  );
}

function FireworksCheck(props: { source: ModelsSource }) {
  const c = props.source;
  const status = () => c.fireworks();
  const askError = () => c.fireworksAskError();
  const loadError = () => c.fireworksLoadError();
  const line = () => {
    const s = status();
    if (!s && loadError()) return `Couldn't load Fireworks' last check: ${sentence(loadError()!)}`;
    if (askError()) return `Couldn't check: ${sentence(askError()!)}`;
    return s ? fireworksLine(s, c.now(), c.fireworksChecking()) : "";
  };
  const tryAgain = () => !status() && !!loadError();
  return (
    <div class="models-check">
      <span class="models-check-line" data-item="models.fireworks-check" aria-live="polite">
        {line()}
      </span>
      <Show when={status() && !status()!.hasKey}>
        <a
          class="button-link"
          href="#/settings/accounts/fireworks"
          data-item="models.check-fireworks#add-key"
          onClick={(e) => {
            e.preventDefault();
            c.addFireworksKey();
          }}
        >
          Add a key in Accounts
        </a>
      </Show>
      <Show
        when={tryAgain()}
        fallback={
          <span class="form-actions" data-item="models.check-fireworks">
            <ButtonRow
              size="sm"
              action={c.fireworksAction()}
              title={c.checkFireworksBlocked() ?? "Check which Fireworks models this key can use now"}
            />
          </span>
        }
      >
        <span class="form-actions" data-item="models.check-fireworks#try-again">
          {/* View-only local button (Kit item 88): reads Fireworks' last check again. */}
          <button type="button" class="button button-sm" data-local="Try Again" onClick={() => void c.refreshFireworks()}>
            Try Again
          </button>
        </span>
      </Show>
    </div>
  );
}

/** The models this key can't use, or got no answer for, each with why. */
export function FireworksUnoffered(props: { refused: FireworksModelState[]; unanswered: FireworksModelState[] }) {
  const name = createMemo(() => listNames([...props.refused, ...props.unanswered]));
  const List = (p: { title: string; mark: string; models: FireworksModelState[] }) => (
    <Show when={p.models.length > 0}>
      <section class="fireworks-unoffered" data-item={p.mark}>
        <h4 class="fireworks-unoffered-title">{p.title}</h4>
        <ul>
          <For each={p.models}>
            {(m) => (
              <li title={m.ref}>
                <div class="fireworks-unoffered-name">{name()(m.ref) ?? m.name}</div>
                <div class="fireworks-unoffered-why">{reasonText(m)}</div>
              </li>
            )}
          </For>
        </ul>
      </section>
    </Show>
  );
  return (
    <>
      <List title="Not available with this key" mark="models.fireworks-check#refused" models={props.refused} />
      <List title="Couldn't be checked" mark="models.fireworks-check#unchecked" models={props.unanswered} />
    </>
  );
}

/** The providers editor (gate G3): the provider groups, their switches, At once boxes, checks and model rows, all over the three forms' field bindings. */
function ProvidersEditor(props: {
  fields: Record<string, { value(): unknown; form: { loaded(): boolean; loadError(): string | null }; disabled(): string | null }>;
  part: (id: string, spec: never) => unknown;
  source: ModelsSource;
}) {
  const f = props.fields;
  const pf = f["models.providers-off"]!;
  const mf = f["models.models-off"]!;
  const spf = f["models.subagent-providers-off"]!;
  const smf = f["models.subagent-models-off"]!;
  const lf = f["models.request-limits"]!;
  const source = props.source;
  const policyForm = pf.form;
  const limitsForm = lf.form;
  const policyFailed = () => policyForm.loadError() !== null;
  // MOD-005: the three skeleton rows stay until the policy and the model list are both in (the limits have their own
  // banner and disabled boxes, as today); while the limits load, only the At once boxes wait.
  const reading = () => !policyForm.loaded() && policyForm.loadError() === null;
  // A list read again under an open Instructions box stays: skeleton rows would take the box and its focus away.
  const loading = () => reading() || (source.modelsLoading() && source.instructionsOpen().length === 0);

  const policyNow = createMemo(() => policyOfFields({ providers: pf, models: mf, subProviders: spf, subModels: smf }));
  const models = () => source.models() ?? [];
  const grouper = providerGrouper({ provider: CLAUDE_CODE_PROVIDER, models: [], note: "Claude Code workers" });
  const baseGroups = createMemo(() => grouper.byModels(models()));
  const limitNames = createMemo(() => limitProviders(lf.value() as Record<string, number> | undefined, source));
  const groups = createMemo(() => grouper.withPolicy(baseGroups(), policyNow(), limitNames()));
  const tokens = createMemo(() => source.query().toLowerCase().split(/\s+/).filter(Boolean));
  const unoffered = createMemo(() => fireworksUnoffered(source.fireworks(), tokens(), tokens().every((t) => FIREWORKS_PROVIDER.includes(t))));
  const unofferedCount = (provider: string) => (provider === FIREWORKS_PROVIDER ? unoffered().refused.length + unoffered().unanswered.length : 0);
  const matching = createMemo(() => {
    const words = tokens();
    if (words.length === 0) return groups();
    return groups()
      .map((group) => {
        const m = groupMatches(group, words);
        if (m.provider) return group;
        return m.models.length || unofferedCount(group.provider) ? { ...group, models: m.models } : null;
      })
      .filter((g): g is ProviderGroup => g !== null);
  });
  const named = createMemo(() => listNames(models()));
  const word = (m: ModelInfo, id: string) => named()(m.ref) ?? id;
  const freshOllama = createMemo(() => newRefs(source.check() ?? undefined, source.now()));
  const freshFireworks = createMemo(() => newFireworksRefs(source.fireworks() ?? undefined, source.now()));
  const keptFireworks = createMemo(() => new Map((source.fireworks()?.models ?? []).map((m) => [m.ref, keptNote(m)])));
  const isOpen = (provider: string) => tokens().length > 0 || source.opened().includes(provider);
  // A search opens every provider it found, and they stay open while it is typed.
  const onToggle = (provider: string) => {
    if (tokens().length === 0) source.toggleProvider(provider);
  };
  const listedFor = (group: ProviderGroup): readonly ModelInfo[] => (group.models.length ? group.models : (groups().find((g) => g.provider === group.provider)?.models ?? []));
  const metaFor = (group: ProviderGroup) => providerMetaText(group, policyNow(), listedFor(group), !!source.fireworks()?.hasKey, loweredFor(source, group.provider));
  const hasRows = (group: ProviderGroup) => group.models.length + unofferedCount(group.provider) > 0;
  const limitTip = (provider: string) => loweredFor(source, provider) ?? `How many ${providerName(provider)} requests may run at once on this device (${LIMIT_RULE.min}–${LIMIT_RULE.max}); empty for no limit`;

  const providerOff = (provider: string) => {
    const part = props.part("models.providers-off", providerOffSpec(provider) as never) as {
      pick(v: boolean): void;
      value(): boolean | undefined;
      disabled(): string | null;
      dirty(): boolean;
      decl: unknown;
      form: unknown;
    };
    return {
      ...part,
      pick: (on: boolean) => {
        part.pick(on);
        if (!on) {
          // Today's rule: a provider turned off clears its models' own entries (turning it back on returns them on).
          const cur = listOf(mf);
          const next = cur.filter((r) => !r.toLowerCase().startsWith(`${provider.toLowerCase()}/`));
          if (next.length !== cur.length) (mf as unknown as { pick(v: unknown): void }).pick(next);
        }
      },
    };
  };
  const providerOffWhy = (provider: string) => `${providerName(provider)} is off, so subagents can't use it either`;
  const subagentProvider = (provider: string) => {
    const part = props.part("models.subagent-providers-off", subagentProviderSpec(provider) as never) as {
      pick(v: boolean): void;
      value(): boolean | undefined;
      disabled(): string | null;
      dirty(): boolean;
    };
    return {
      ...part,
      disabled: () => part.disabled() ?? (providerEnabled(policyNow(), provider) ? null : providerOffWhy(provider)),
      pick: (on: boolean) => {
        part.pick(on);
        if (!on) {
          const cur = listOf(smf);
          const next = cur.filter((r) => !r.toLowerCase().startsWith(`${provider.toLowerCase()}/`));
          if (next.length !== cur.length) (smf as unknown as { pick(v: unknown): void }).pick(next);
        }
      },
    };
  };
  const modelOff = (m: ModelInfo) => {
    const part = props.part("models.models-off", modelOffSpec(m.ref, word(m, m.ref)) as never) as {
      pick(v: boolean): void;
      value(): boolean | undefined;
      disabled(): string | null;
      dirty(): boolean;
    };
    return {
      ...part,
      value: () => (providerEnabled(policyNow(), m.provider) ? part.value() : false),
      disabled: () => part.disabled() ?? (providerEnabled(policyNow(), m.provider) ? null : `${providerName(m.provider)} is off, so this model is too`),
    };
  };
  const modelSubagent = (m: ModelInfo) => {
    const part = props.part("models.subagent-models-off", subagentModelSpec(m.ref, word(m, m.ref)) as never) as {
      pick(v: boolean): void;
      value(): boolean | undefined;
      disabled(): string | null;
      dirty(): boolean;
    };
    return {
      ...part,
      value: () => (part.value() ? providerSubagentPreference(policyNow(), m.provider) : false),
      disabled: () => {
        const p = part.disabled();
        if (p) return p;
        const pol = policyNow();
        if (!providerEnabled(pol, m.provider) || !modelEnabled(pol, m.ref)) return "This model is off, so subagents can't use it either";
        if (!providerSubagentEnabled(pol, m.provider)) return `${providerName(m.provider)} is off for subagents, so this model is too`;
        return null;
      },
    };
  };

  const instruction = (m: ModelInfo, which: InstructionField): InstructionText => {
    const part = props.part("models.instructions", instructionSpec(m.ref, which, word(m, m.ref)) as never) as PartBinding<string>;
    const has = () => part.text().trim() !== "";
    return { has, field: { ...part, dirty: () => part.dirty() && (has() || (part.saved() ?? "") !== "") } };
  };

  return (
    <Show when={!policyFailed()}>
      <div class="form-stack models-editor">
        <span class="field-label visually-hidden" data-item="models.request-limits" aria-busy={rowBusy(lf as never) ? "true" : undefined}>
          At once
        </span>
        <Show
          when={!loading()}
          fallback={
            <div class="models-skeleton" aria-hidden="true">
              <div class="skeleton skeleton-row" />
              <div class="skeleton skeleton-row" />
              <div class="skeleton skeleton-row" />
            </div>
          }
        >
          <Show when={source.limits()?.error}>
            {(why) => (
              <div data-item="models.request-limits#unreadable">
                <Banner
                  tone="error"
                  title="Couldn't read the request limits."
                  body={`${sentence(why())} The defaults apply, and Save won't overwrite the file until it's fixed or removed.`}
                  action={
                    // View-only local button (Kit item 88): reads the request limits file again.
                    <button type="button" class="button button-sm" data-local="Retry" onClick={() => void source.retryLimits()}>
                      Retry
                    </button>
                  }
                />
              </div>
            )}
          </Show>
          {/* Nothing matches: the filter's own line says so (SearchView), and no heads stand over an empty list. */}
          <Show when={matching().length > 0}>
            <div class="models-row models-heads" data-item="models.list#columns">
              <span>Model</span>
              <span>Enabled</span>
              <span>Subagents</span>
              <span>At once</span>
            </div>
          </Show>
          <div data-item="models.list#providers">
            <div data-item="models.list">
              <Show when={matching().length > 0}>
                <ul class="form-list models-list">
                  <For each={matching()}>
                    {(group) => {
                      const account = () => accountOf(source, group.provider);
                      const bodyId = `models-body-${group.provider}`;
                      const name = () => (
                        <span class="models-provider-text">
                          <span class="models-provider-name">{providerName(group.provider)}</span>
                          <span class="models-provider-meta">
                            <span data-item="models.list#provider-count">{metaFor(group)}</span>
                            <Show when={account()}>{(a) => <span class="models-account">{a()}</span>}</Show>
                          </span>
                        </span>
                      );
                      return (
                        <li>
                          {/* The provider's own switches and limit sit on its row, open or not, over its models' columns. */}
                          <div class="models-row">
                            <Show when={hasRows(group)} fallback={<div class="models-provider-head">{name()}</div>}>
                              <button
                                type="button"
                                class="models-provider-head"
                                data-local="Open provider"
                                data-item="models.list#twisty"
                                aria-expanded={isOpen(group.provider)}
                                aria-controls={bodyId}
                                onClick={() => onToggle(group.provider)}
                              >
                                <Icon name="chevron-right" small class={isOpen(group.provider) ? "icon-twist models-twist-open" : "icon-twist"} />
                                {name()}
                              </button>
                            </Show>
                            <SwitchCell field={providerOff(group.provider)} />
                            <SwitchCell field={subagentProvider(group.provider)} />
                            <div class="form-row-control models-cell models-limit" data-item="models.request-limits">
                              {/* Narrow, the box is under its provider with no head over it, so its word stands beside it. */}
                              <span class="models-limit-word" aria-hidden="true">
                                At once
                              </span>
                              <span class="field-label visually-hidden">At once</span>
                              <NumberRow
                                field={props.part("models.request-limits", limitPartSpec(group.provider) as never) as never}
                                copy={{ placeholder: "No limit", title: limitTip(group.provider) }}
                              />
                            </div>
                            {/* Said once, on the provider's row, for its own Subagents switch and every model under it; the
                                switch itself names the same words to screen readers. */}
                            <Show when={!providerEnabled(policyNow(), group.provider)}>
                              <p class="models-off-why" aria-hidden="true">
                                {providerOffWhy(group.provider)}
                              </p>
                            </Show>
                          </div>
                          <Show when={hasRows(group)}>
                            <div class="models-body" id={bodyId} hidden={!isOpen(group.provider)}>
                              <Show when={group.provider === OLLAMA_CLOUD && source.check()?.provider === group.provider ? source.check() : null}>
                                {(status) => <OllamaCheck source={source} status={status()} />}
                              </Show>
                              <Show when={group.provider === FIREWORKS_PROVIDER}>
                                <FireworksCheck source={source} />
                              </Show>
                              <Show when={group.models.length > 0}>
                                <ul class="models-models">
                                  <For each={group.models}>
                                    {(m) => (
                                      <ModelRow
                                        m={m}
                                        word={word}
                                        kept={keptFireworks()}
                                        freshOllama={freshOllama()}
                                        freshFireworks={freshFireworks()}
                                        enable={() => modelOff(m)}
                                        subagent={() => modelSubagent(m)}
                                        text={(which) => instruction(m, which)}
                                        open={source.instructionsOpen().includes(m.ref)}
                                        onOpen={() => source.toggleInstructions(m.ref)}
                                      />
                                    )}
                                  </For>
                                </ul>
                              </Show>
                              <Show when={group.provider === FIREWORKS_PROVIDER}>
                                <FireworksUnoffered refused={unoffered().refused} unanswered={unoffered().unanswered} />
                              </Show>
                            </div>
                          </Show>
                          {/* With no models to open, its check (a key with none it can use, or none saved) still shows. */}
                          <Show when={!hasRows(group) && group.provider === FIREWORKS_PROVIDER}>
                            <FireworksCheck source={source} />
                          </Show>
                          <Show when={!hasRows(group) && group.provider === OLLAMA_CLOUD && source.check()?.provider === group.provider ? source.check() : null}>
                            {(status) => <OllamaCheck source={source} status={status()} />}
                          </Show>
                        </li>
                      );
                    }}
                  </For>
                </ul>
              </Show>
            </div>
          </div>
        </Show>
      </div>
    </Show>
  );
}

/** The count line under the filter (MOD-008), the empty line (MOD-007), and the search box (MOD-004). */
function SearchView(props: { source: ModelsSource; ctx: ViewContext }) {
  const policyForm = () => props.ctx.forms.find((f) => f.label === "Models");
  const limitsForm = () => props.ctx.forms.find((f) => f.label === "Request limits");
  const failed = () => {
    const f = policyForm();
    return f !== undefined && f.loadError() !== null;
  };
  const reading = () => props.ctx.reading();
  const tokens = createMemo(() => props.source.query().toLowerCase().split(/\s+/).filter(Boolean));
  const models = () => props.source.models() ?? [];
  const counts = createMemo(() => {
    const pf = policyForm();
    const lf = limitsForm();
    const fields = pf && lf
      ? {
          providers: pf.field("models.providers-off" as never),
          models: pf.field("models.models-off" as never),
          subProviders: pf.field("models.subagent-providers-off" as never),
          subModels: pf.field("models.subagent-models-off" as never),
        }
      : null;
    const policy = fields ? policyOfFields(fields) : { disabledProviders: [], disabledModels: [], subagentDisabledProviders: [], subagentDisabledModels: [] };
    const limitsKeys = Object.keys((lf?.field("models.request-limits" as never).value() as Record<string, number> | undefined) ?? {});
    const names = [...new Set([...limitsKeys, ...Object.keys(props.source.limits()?.limits ?? {}), ...(props.source.fireworks()?.hasKey ? [FIREWORKS_PROVIDER] : [])])];
    const groups = listedGroups(models(), policy, names);
    const words = tokens();
    const unoffered = fireworksUnoffered(props.source.fireworks(), words, words.every((t) => FIREWORKS_PROVIDER.includes(t)));
    const unofferedCount = unoffered.refused.length + unoffered.unanswered.length;
    const matching = words.length === 0 ? groups : groups.filter((group) => groupMatches(group, words).hit || (group.provider === FIREWORKS_PROVIDER && unofferedCount > 0));
    const shown = matching.reduce((sum, g) => sum + (g.provider === FIREWORKS_PROVIDER ? g.models.length : groupMatches(g, words).models.length), 0);
    const matchedModels = words.length === 0 ? shown : matching.reduce((sum, g) => sum + groupMatches(g, words).models.length, 0);
    const all = fireworksUnoffered(props.source.fireworks(), [], true);
    const total = models().length;
    const found = matchedModels + (matching.some((g) => g.provider === FIREWORKS_PROVIDER) ? unofferedCount : 0);
    const searched = total + all.refused.length + all.unanswered.length;
    const text =
      words.length === 0
        ? `${total} ${total === 1 ? "model" : "models"} with credentials on this machine.`
        : `${found} of ${searched} ${searched === 1 ? "model" : "models"} match.`;
    return { matching: matching.length, text, empty: words.length > 0 && matching.length === 0 };
  });
  // Desk 6 M2: the failed branch is reactive (a Show on the policy form's loadError): a policy read failure lands
  // after the first render, and the search box and count must switch off then (and back on when Try Again recovers)
  // without a remount. Master's policy-error fallback replaces the whole list, banner alone.
  return (
    <Show when={!failed()}>
      <div class="models-search">
        <div data-item="frame:models#search">
          <ModelsSearch source={props.source} disabled={reading()} describedBy={reading() ? readLineId("models") : undefined} />
        </div>
        <Show when={!reading()}>
          <p class={counts().empty ? "visually-hidden" : "models-count"} data-item="models.list#count" role="status">
            {counts().text}
          </p>
        </Show>
        <Show when={counts().empty}>
          <p class="form-empty" data-item="frame:models#empty">
            0 models match “{props.source.query().trim()}”.
          </p>
        </Show>
      </div>
    </Show>
  );
}

/** Settings → Models' views: the filter, its status count under it and the no-match line. */
export function makeModelsViews(source: ModelsSource): Readonly<Record<string, (ctx: ViewContext) => JSX.Element>> {
  return {
    search: (ctx) => <SearchView source={source} ctx={ctx} />,
  };
}

/** Settings → Models' bespoke editor, by the page's editor name. */
export function makeModelsEditors(source: ModelsSource) {
  return {
    providers: (props: unknown) => <ProvidersEditor {...(props as Parameters<typeof ProvidersEditor>[0])} source={source} />,
  };
}

/** The row drawers PageView takes (Kit item 138): the page draws list settings (models.providers-off and its siblings). */
export const MODELS_ROW_DRAWERS = { list: LIST_ROW_DRAWER };

export const MODELS_VIEWS = makeModelsViews(modelsLive.source);
export const MODELS_EDITORS = makeModelsEditors(modelsLive.source);
export const MODELS_ACTIONS = {
  "models.check-ollama": modelsLive.checkOllamaAction,
  "models.check-fireworks": modelsLive.checkFireworksAction,
};

export { MODELS_FORM_OPTIONS };

/**
 * Settings → Models (§app.settings-dialog/models): which providers and models may be used, what subagents may be
 * given, and how many requests each provider may run at once on this device. Drawn by the Settings kit from its page
 * (src/lib/settings-pages/models.ts) over its three staged forms (settings-forms/models.ts: "Models", "Request
 * limits" and "Model instructions"), so every control is a kit row over a field binding. The live wiring is one DOM-free factory
 * (src/lib/models-live.ts createModelsLive); the component hands it the page's transport, cells and Accounts' opener.
 */
export function ModelsPanel() {
  // The tab opened: clear the last visit's temporary state, errors and visit-scoped statuses synchronously before
  // the first render reads them (desk 3, desk 6 M1), then start the reads on mount (S4: rendering the component has
  // no network side effect in SSR, so a wiring test can render it; open() itself also resets for direct callers).
  if (!isServer) {
    modelsLive.reset();
    onCleanup(() => modelsLive.close());
  }
  onMount(() => void modelsLive.open());
  return (
    <PageView
      page={PAGE}
      forms={[modelsLive.policyForm, modelsLive.limitsForm, modelsLive.instructionsForm]}
      words={MODELS_WORDS}
      views={MODELS_VIEWS}
      editors={MODELS_EDITORS}
      actions={MODELS_ACTIONS}
      rowDrawers={MODELS_ROW_DRAWERS}
    />
  );
}

