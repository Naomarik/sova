import { createEffect, createMemo, createResource, createSignal, For, onCleanup, Show } from "solid-js";
import { getModelCheck, getProviderLimits, runModelCheck } from "../lib/api";
import { clockTime } from "../lib/format";
import {
  CLAUDE_CODE_PROVIDER,
  enabledCount,
  loadModelPolicy,
  modelEnabled,
  modelSubagentEnabled,
  modelSubagentPreference,
  providerEnabled,
  providerSubagentEnabled,
  providerSubagentPreference,
  setModelEnabled,
  setModelSubagents,
  setProviderEnabled,
  setProviderSubagents,
  type ModelPolicy,
} from "../lib/model-policy";
import { ensureModels, loadModels, modelList } from "../lib/models";
import { checkLine, newRefs } from "../lib/model-check";
import { keptNote, newFireworksRefs } from "../lib/fireworks-check";
import type { ModelInfo } from "../../shared/protocol";
import { createFireworksStatus } from "../lib/fireworks-status";
import { listNames, matchesWords } from "../lib/model-names";
import { FIREWORKS_PROVIDER, providerWord } from "../../shared/fireworks";
import { FireworksCheckRow, FireworksUnoffered, fireworksUnoffered } from "./FireworksModels";
import { providerGrouper, type ProviderGroup } from "../lib/provider-groups";
import { LIMIT_RULE } from "../../shared/provider-limits";
import { NumberField, SearchField, Toggle } from "./form";
import { policyDraft, policySaveError, policySaving, setPolicyDraft, setPolicySaved } from "../lib/model-policy-draft";
import { limitsDraft, limitsSaveError, limitsSaveResult, limitsSaving, setLimitsDraft, setLimitsSaved } from "../lib/provider-limits-draft";
import { Banner, Icon } from "./ui";
import { sentence } from "./WorkerSlotRow";

/**
 * Settings → Models. One row per provider, its models behind a
 * twisty, and two switches on every row: Enabled, which decides whether the model may be used at
 * all, and Subagents, which decides whether a worker may be given it. Providers are group heads:
 * their switches cover every model under them.
 *
 * Every switch is staged; the dialog's Save Changes writes the whole policy (model-policy-draft.ts),
 * rebased onto a fresh read, and a failed save keeps the switches and says so. A globally disabled model's Subagents switch is greyed rather than cleared: it remembers
 * what you chose, and turning the model back on returns it.
 *
 * Each provider row also has an "At once" field (§app.provider-limits/setting): how many of that
 * provider's requests may run at once on this device, empty for no limit. Staged too, saved by the
 * same Save Changes into provider-limits.json (provider-limits-draft.ts).
 */
export function ModelsPanel() {
  const [loaded] = createResource(() => ensureModels());
  /** The shared list once loaded, so a finished check's reload (below) updates the rows in place. */
  const models = () => modelList() ?? loaded();
  const [source, { refetch }] = createResource(() => loadModelPolicy());
  /** The policy as the user has set it: the saved policy, then every staged switch move. */
  const policy = policyDraft;
  const [query, setQuery] = createSignal("");
  const [opened, setOpened] = createSignal<string[]>([]);
  // setPolicySaved is untracked (settings-draft.ts), so this tracks the loaded policy only. A kept
  // draft is rebased onto each read: the switches the user moved stay, the rest follow the file.
  createEffect(() => {
    const p = source.error ? undefined : source();
    if (p) setPolicySaved(p);
  });

  const busy = () => policySaving() || source.loading;

  // The request limits (provider-limits.json): their own file and draft, on the same rows.
  const [limitsSource, { refetch: refetchLimits }] = createResource(() => getProviderLimits());
  createEffect(() => {
    const info = limitsSource.error ? undefined : limitsSource();
    if (info) setLimitsSaved(info.limits);
  });
  /** What the server said last: a save's answer, else the load's (the lowered limits, a file that can't be read). */
  const limitsInfo = () => limitsSaveResult() ?? (limitsSource.error ? undefined : limitsSource());
  const limitsBusy = () => limitsSaving() || limitsSource.loading || !!limitsInfo()?.error;
  const limitField = (provider: string) => limitsDraft()?.[provider] ?? "";
  const editLimit = (provider: string, text: string) => {
    const current = limitsDraft();
    if (!current || limitsBusy()) return;
    setLimitsDraft({ ...current, [provider]: text });
  };
  /** "lowered to 4 until 3:12 PM" while a 429 has the provider's limit lowered (the saved number is unchanged). */
  const loweredNote = (provider: string) => {
    const l = limitsInfo()?.lowered?.[provider];
    return l ? `lowered to ${l.limit} until ${clockTime(l.until)}` : undefined;
  };

  // Ollama Cloud's model list check (§app.model-levels/settings-line): its line under the provider,
  // Check Now, and the New marks. A finished check reloads the shared model list (picker included).
  const [checkSource, { mutate: setCheck }] = createResource(() => getModelCheck().catch(() => undefined));
  const [checking, setChecking] = createSignal(false);
  const [checkError, setCheckError] = createSignal<string | null>(null);
  const [now, setNow] = createSignal(Date.now());
  const tick = setInterval(() => setNow(Date.now()), 30_000);
  onCleanup(() => clearInterval(tick));
  const checkStatus = () => checkSource();
  const fresh = createMemo(() => newRefs(checkStatus(), now()));
  const checkNow = async () => {
    if (checking()) return;
    setChecking(true);
    setCheckError(null);
    try {
      setCheck(await runModelCheck());
      await loadModels().catch(() => undefined);
    } catch (e) {
      setCheckError(e instanceof Error ? e.message : String(e));
    } finally {
      setChecking(false);
      setNow(Date.now());
    }
  };

  // Fireworks' own check, which also names the models the key is refused (§app.fireworks-provider/settings-group).
  const fireworks = createFireworksStatus();
  const freshFireworks = createMemo(() => newFireworksRefs(fireworks.status(), fireworks.now()));
  /** The Fireworks models the last check got no answer for, and what their rows say. */
  const keptFireworks = createMemo(() => new Map((fireworks.status()?.models ?? []).map((m) => [m.ref, keptNote(m)])));
  const named = createMemo(() => listNames(models() ?? []));
  /** A model as its row and switches say it: a Fireworks model by name, every other by `id`. */
  const word = (m: ModelInfo, id: string) => named()(m.ref) ?? id;

  /** A switch moved: staged, written by Save Changes. */
  const edit = (change: (p: ModelPolicy) => ModelPolicy) => {
    const current = policy();
    if (!current || busy()) return;
    setPolicyDraft(change(current));
  };

  /** Model rows grouped by provider, name-sorted — the same order the model picker lists — plus
      the Claude Code backend and any provider the policy names that has no models here. The
      grouping follows `models()` alone, so a switch never rebuilds a group (see provider-groups). */
  // The Claude Code backend is a provider of its own: one switch over every Claude worker, its
  // own default model included. It has no rows here because its models are the CLI's, not pi's.
  const grouper = providerGrouper({ provider: CLAUDE_CODE_PROVIDER, models: [], note: "Claude Code workers" });
  const baseGroups = createMemo(() => grouper.byModels(models() ?? []));
  // A provider the limits file names is listed too, with no models here: a limit you can't see is one you can't undo.
  // So is Fireworks while a key of its is in use, even with no model to offer.
  const limitNames = createMemo(() => [...Object.keys(limitsInfo()?.limits ?? {}), ...(fireworks.status()?.hasKey ? [FIREWORKS_PROVIDER] : [])], undefined, { equals: (a, b) => a.join() === b.join() });
  const groups = createMemo<ProviderGroup[]>(() => grouper.withPolicy(baseGroups(), policy(), limitNames()));

  /** Every query token must appear in the provider name, or in one of its models' refs or names. */
  const tokens = createMemo(() => query().toLowerCase().split(/\s+/).filter(Boolean));
  /** Fireworks' models without switches, as the search leaves them. */
  const unoffered = createMemo(() => fireworksUnoffered(fireworks, tokens(), tokens().every((t) => FIREWORKS_PROVIDER.includes(t))));
  const unofferedCount = (provider: string) => (provider === FIREWORKS_PROVIDER ? unoffered().refused.length + unoffered().unanswered.length : 0);
  const matching = createMemo(() => {
    const words = tokens();
    if (words.length === 0) return groups();
    return groups()
      .map((group) => {
        const hitProvider = words.every((t) => group.provider.includes(t));
        const hits = group.models.filter((m) => matchesWords(m, words));
        if (hitProvider) return group; // the whole group matched: keep all of its models
        return hits.length || unofferedCount(group.provider) ? { ...group, models: hits } : null;
      })
      .filter((group): group is ProviderGroup => group !== null);
  });
  const shown = createMemo(() => matching().reduce((sum, group) => sum + group.models.length, 0));
  const total = createMemo(() => (models() ?? []).length);
  /** What a search went through and found: the models without switches count here, as their rows show. */
  const found = () => shown() + unofferedCount(FIREWORKS_PROVIDER);
  const searched = () => {
    const all = fireworksUnoffered(fireworks, [], true);
    return total() + all.refused.length + all.unanswered.length;
  };

  // A search opens what it found: hiding the matches behind a twisty would answer the query with
  // a count. Without one, groups stay as the user left them — collapsed, so the list is a list.
  const isOpen = (provider: string) => tokens().length > 0 || opened().includes(provider);
  const toggleOpen = (provider: string) =>
    setOpened((list) => (list.includes(provider) ? list.filter((p) => p !== provider) : [...list, provider]));

  /** What a provider row says about itself: the count that answers "how much of this is on". */
  const providerMeta = (group: ProviderGroup, p: ModelPolicy) => {
    const lowered = loweredNote(group.provider);
    // A search that found only models without switches still says how many of the provider's own are on.
    const listed = group.models.length ? group.models : (groups().find((g) => g.provider === group.provider)?.models ?? []);
    const count = group.note
      ? group.provider === FIREWORKS_PROVIDER && fireworks.status()?.hasKey
        ? "No models to offer"
        : group.note
      : !providerEnabled(p, group.provider)
        ? `Off · ${listed.length} ${listed.length === 1 ? "model" : "models"}`
        : `${enabledCount(p, listed)} of ${listed.length} on`;
    return lowered ? `${count} · ${lowered}` : count;
  };

  return (
    <>
      <p class="settings-intro">
        What may be used, here and in the terminal, and what subagents may be given. A model that is off
        is refused everywhere — a session already on it asks you to switch before its next message.
      </p>
      <Show
        when={!source.error}
        fallback={
          <Banner
            tone="error"
            title="Couldn't read the model policy"
            body="The list below may not match the server. Nothing was changed."
            action={
              <button type="button" class="button button-sm" onClick={() => void refetch()}>
                Retry
              </button>
            }
          />
        }
      >
        <div class="model-policy-search">
          <SearchField label="Search models and providers" placeholder="Search models" spellcheck={false} value={query()} onInput={setQuery} />
        </div>
        <Show
          when={policy() && models() && !loaded.loading}
          fallback={
            <div aria-hidden="true">
              <div class="skeleton skeleton-row" />
              <div class="skeleton skeleton-row" />
              <div class="skeleton skeleton-row" />
            </div>
          }
        >
          {(_ready) => {
            const p = () => policy()!;
            return (
              <>
                <div class="model-policy-head">
                  <span>Model</span>
                  <span>Enabled</span>
                  <span>Subagents</span>
                  <span>At once</span>
                </div>
                <Show
                  when={matching().length > 0}
                  fallback={
                    <p class="model-policy-empty">0 models match “{query().trim()}”.</p>
                  }
                >
                  <ul class="model-policy-list">
                    <For each={matching()}>
                      {(group) => (
                        <li class="model-policy-group">
                          <div class="model-policy-row model-policy-provider">
                            <Show
                              when={group.models.length + unofferedCount(group.provider) > 0}
                              fallback={
                                /* A provider with no models of its own keeps the name column's
                                   shape without claiming a control that would open nothing. */
                                <span class="model-policy-twist model-policy-twist-static">
                                  <span class="model-policy-provider-name">{providerWord(group.provider)}</span>
                                  <span class="model-policy-meta">{providerMeta(group, p())}</span>
                                </span>
                              }
                            >
                              <button
                                type="button"
                                class="model-policy-twist"
                                aria-expanded={isOpen(group.provider)}
                                aria-controls={`models-${group.provider}`}
                                onClick={() => toggleOpen(group.provider)}
                              >
                                <Icon name={isOpen(group.provider) ? "chevron-down" : "chevron-right"} small />
                                <span class="model-policy-provider-name">{providerWord(group.provider)}</span>
                                <span class="model-policy-meta">{providerMeta(group, p())}</span>
                              </button>
                            </Show>
                            <Toggle
                              switch
                              class="model-policy-switch"
                              label={<span class="visually-hidden">Enable {providerWord(group.provider)}</span>}
                              checked={providerEnabled(p(), group.provider)}
                              disabled={busy()}
                              onChange={(on) => edit((cur) => setProviderEnabled(cur, group.provider, on))}
                            />
                            <Toggle
                              switch
                              class="model-policy-switch"
                              label={<span class="visually-hidden">Allow subagents to use {providerWord(group.provider)}</span>}
                              checked={providerSubagentPreference(p(), group.provider)}
                              disabled={busy() || !providerEnabled(p(), group.provider)}
                              title={providerEnabled(p(), group.provider) ? undefined : `${providerWord(group.provider)} is off, so subagents can't use it either`}
                              onChange={(on) => edit((cur) => setProviderSubagents(cur, group.provider, on))}
                            />
                            <NumberField
                              label={`Requests at once for ${providerWord(group.provider)}`}
                              hideLabel
                              rule={LIMIT_RULE}
                              ruleLabel={`${providerWord(group.provider)}'s At once`}
                              inputClass="model-policy-limit"
                              placeholder="No limit"
                              title={loweredNote(group.provider) ?? `How many ${providerWord(group.provider)} requests may run at once on this device (${LIMIT_RULE.min}–${LIMIT_RULE.max}); empty for no limit`}
                              value={limitField(group.provider)}
                              disabled={limitsBusy() || !limitsDraft()}
                              onInput={(v) => editLimit(group.provider, v)}
                            />
                          </div>
                          <Show when={checkStatus()?.provider === group.provider ? checkStatus() : undefined}>
                            {(status) => (
                              <div class="model-policy-check" aria-live="polite">
                                <span class="model-policy-check-line">{checkError() ? `Couldn't check: ${sentence(checkError()!)}` : checkLine(status(), now(), checking())}</span>
                                <button
                                  type="button"
                                  class="button button-sm"
                                  disabled={checking() || status().checking || !status().enabled}
                                  title={status().enabled ? `Check ${group.provider}'s model list now` : "Model checks are off on this server (PI_OFFLINE or SOVA_MODELS_FETCH=off)"}
                                  onClick={() => void checkNow()}
                                >
                                  Check Now
                                </button>
                              </div>
                            )}
                          </Show>
                          <Show when={group.provider === FIREWORKS_PROVIDER}>
                            <FireworksCheckRow check={fireworks} />
                          </Show>
                          <Show when={group.models.length + unofferedCount(group.provider) > 0 && isOpen(group.provider)}>
                           <div id={`models-${group.provider}`}>
                            <Show when={group.models.length > 0}>
                            <ul class="model-policy-models">
                              <For each={group.models}>
                                {(m) => (
                                  <li class="model-policy-row model-policy-model">
                                    <span class="model-policy-model-name" classList={{ "fireworks-name": m.provider === FIREWORKS_PROVIDER }} title={m.ref}>
                                      {word(m, m.id)}
                                      <Show when={keptFireworks().get(m.ref)}>{(why) => <span class="fireworks-kept">{why()}</span>}</Show>
                                      <Show when={fresh().has(m.ref) || freshFireworks().has(m.ref)}>
                                        {" "}
                                        <span class="chip chip-info" title={m.provider === FIREWORKS_PROVIDER ? "This key could first use it in the last week" : "Added from Ollama Cloud's list in the last week"}>
                                          <i class="chip-dot" />
                                          New
                                        </span>
                                      </Show>
                                    </span>
                                    <Toggle
                                      switch
                                      class="model-policy-switch"
                                      label={<span class="visually-hidden">Enable {word(m, m.ref)}</span>}
                                      checked={modelEnabled(p(), m.ref)}
                                      disabled={busy() || !providerEnabled(p(), m.provider)}
                                      title={providerEnabled(p(), m.provider) ? undefined : `${providerWord(m.provider)} is off, so this model is too`}
                                      onChange={(on) => edit((cur) => setModelEnabled(cur, m.ref, on))}
                                    />
                                    <Toggle
                                      switch
                                      class="model-policy-switch"
                                      label={<span class="visually-hidden">Allow subagents to use {word(m, m.ref)}</span>}
                                      checked={modelSubagentPreference(p(), m.ref) && providerSubagentPreference(p(), m.provider)}
                                      disabled={busy() || !modelEnabled(p(), m.ref) || !providerSubagentEnabled(p(), m.provider)}
                                      title={
                                        modelEnabled(p(), m.ref)
                                          ? modelSubagentEnabled(p(), m.ref) || providerSubagentEnabled(p(), m.provider)
                                            ? undefined
                                            : `${providerWord(m.provider)} is off for subagents, so this model is too`
                                          : "This model is off, so subagents can't use it either"
                                      }
                                      onChange={(on) => edit((cur) => setModelSubagents(cur, m.ref, on))}
                                    />
                                    {/* The limit is the provider's: a model row keeps the column empty. */}
                                    <span aria-hidden="true" />
                                  </li>
                                )}
                              </For>
                            </ul>
                            </Show>
                            <Show when={group.provider === FIREWORKS_PROVIDER}>
                              <FireworksUnoffered {...unoffered()} />
                            </Show>
                           </div>
                          </Show>
                        </li>
                      )}
                    </For>
                  </ul>
                </Show>
                <p class="model-policy-foot">
                  <Show
                    when={tokens().length > 0}
                    fallback={`${total()} ${total() === 1 ? "model" : "models"} with credentials on this machine.`}
                  >
                    {found()} of {searched()} {searched() === 1 ? "model" : "models"} match.
                  </Show>
                </p>
                <Show when={policySaveError()}>
                  {(e) => <Banner tone="error" title="Couldn't save the model policy." body={`${sentence(e().message)} Your saved policy is unchanged.`} />}
                </Show>
                <Show when={limitsSaveError()}>
                  {(e) => <Banner tone="error" title="Couldn't save the request limits." body={`${sentence(e().message)} Your saved limits are unchanged.`} />}
                </Show>
                <Show when={limitsInfo()?.error}>
                  {(why) => (
                    <Banner
                      tone="error"
                      title="Couldn't read the request limits."
                      body={`${sentence(why())} The defaults apply, and Save won't overwrite the file until it's fixed or removed.`}
                      action={
                        <button type="button" class="button button-sm" onClick={() => void refetchLimits()}>
                          Retry
                        </button>
                      }
                    />
                  )}
                </Show>
                <Show when={limitsSource.error}>
                  <Banner
                    tone="error"
                    title="Couldn't load the request limits."
                    body="The At once fields are off until they load. Nothing was changed."
                    action={
                      <button type="button" class="button button-sm" onClick={() => void refetchLimits()}>
                        Retry
                      </button>
                    }
                  />
                </Show>
              </>
            );
          }}
        </Show>
      </Show>
    </>
  );
}
