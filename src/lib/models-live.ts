/**
 * Settings → Models' live screen in one DOM-free factory (desk 2 V4; the Notifications N3 / Summaries pattern): the three
 * forms, the declared check actions, the reads on open (policy, limits, instructions, model list, both checks, Accounts' key rows
 * and Claude logins), the Check Now presses, the Fireworks check's poll and the visit's temporary state. The component
 * calls it with the page's transport, Solid cells and Accounts' opener; the tests call it with a fake server and plain
 * cells. Every write outside the forms is guarded by the visit's generation, so a late answer never lands after the
 * tab is left or reopened (desk 3).
 */
import type { ClaudeAccountsInfo, FireworksCheckStatus, ModelCheckStatus, ModelInfo, ProviderKeysInfo } from "../../shared/protocol";
import type { ActionBinding, FormBinding, FormSpec, SaveOutcome, Transport } from "../../shared/settings-kit";
import { MODELS } from "../../shared/settings/models";
import { rebaseInstructions, type InstructionTexts } from "./model-instructions";
import { awaitingFirstCheck, CHECK_START_MS, checkNowBlocked } from "./fireworks-check";
import { loadModels } from "./models";
import { modelsData, modelsLiveState, type ModelsData } from "./models-state";
import { joinFooter } from "./settings-draft";
import { MODELS_INSTRUCTIONS_FORM, MODELS_LIMITS_FORM, MODELS_POLICY_FORM } from "./settings-forms/models";
import { createAction } from "./settings-kit/actions";
import type { Cells } from "./settings-kit/cells";
import { createForm, same } from "./settings-kit/form";
import { readRoute, route } from "./settings-kit/http";

const OLLAMA_CHECK = "/api/settings/models/check";
const FIREWORKS_CHECK = "/api/settings/models/check/fireworks";

/** What the live Models screen takes from outside itself, so it runs with no DOM and tests can stand every call in. */
export interface ModelsLiveDeps {
  transport: Transport;
  cells: Cells;
  /** Called with each of the screen's three forms (default: joinFooter, the footer's save-all and close-hold). */
  join?: (form: FormBinding<any>) => void;
  /** Read the model list (default: GET /api/models, also handed to the app's shared model-list cache). */
  readModels?: (t: Transport) => Promise<ModelInfo[]>;
  /** Read Accounts' provider key rows (default: GET /api/settings/accounts/keys). */
  readKeys?: (t: Transport) => Promise<ProviderKeysInfo>;
  /** Read Accounts' Claude logins (default: GET /api/claude/accounts). */
  readClaude?: (t: Transport) => Promise<ClaudeAccountsInfo>;
  /** Open Accounts on its Fireworks tab (the "Add a key in Accounts" link). */
  openAccounts?: () => void;
  /** The clock (default Date.now). */
  now?: () => number;
  /** Timers for the Fireworks check's poll (default setTimeout/clearTimeout). */
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
}

/** What the screen's views, editors and tests call on the live screen. */
export interface ModelsSource extends ModelsData {
  setQuery(q: string): void;
  toggleProvider(provider: string): void;
  /** Open or close one model's Instructions, by its ref. */
  toggleInstructions(ref: string): void;
  /** Press Ollama Cloud's Check Now (the declared action models.check-ollama). */
  checkOllama(): void;
  /** Press Fireworks' Check Now (the declared action models.check-fireworks). */
  checkFireworks(): void;
  /** Try Again: read Fireworks' last check again after it couldn't be loaded. */
  refreshFireworks(): Promise<void>;
  /** Read the request limits again (the unreadable banner's Retry). */
  retryLimits(): Promise<void>;
  /** "Add a key in Accounts": open Accounts on its Fireworks tab. */
  addFireworksKey(): void;
  /** Why Ollama Cloud's Check Now is off now, or null. */
  checkOllamaBlocked(): string | null;
  /** Why Fireworks' Check Now is off now, or null. */
  checkFireworksBlocked(): string | null;
  /** The declared Check Now actions' bindings, as ButtonRow draws them. */
  ollamaAction(): ActionBinding;
  fireworksAction(): ActionBinding;
}

export interface ModelsLive {
  policyForm: FormBinding<any>;
  limitsForm: FormBinding<any>;
  instructionsForm: FormBinding<any>;
  checkOllamaAction: ActionBinding;
  checkFireworksAction: ActionBinding;
  source: ModelsSource;
  /** The tab reads when it opens (see reset): clears the last visit's temporary state and statuses, then reads. */
  open(): Promise<void>;
  /** Synchronously clears the last visit's temporary state, errors and visit-scoped statuses before the first render. */
  reset(): void;
  /** The tab is left or Settings closes: stop the poll and ignore late answers. */
  close(): void;
}

/** The Fireworks check's findings as a comparable string (the poll answers whether the model list must be read again). */
const findingsOf = (s: FireworksCheckStatus | null | undefined): string =>
  s ? JSON.stringify([s.hasKey, s.checkedAt, s.models.map((m) => [m.ref, m.state])]) : "";

const WHICH_FORMS = ["policy", "limits", "instructions"] as const;
type WhichForm = (typeof WHICH_FORMS)[number];

/**
 * The model list as read, each model that hasn't changed the very object it was: the list draws a row per object, and a
 * check that lands while someone types in a model's Instructions must not take the box from under them.
 */
export function keptModels(before: readonly ModelInfo[], now: readonly ModelInfo[]): readonly ModelInfo[] {
  const known = new Map(before.map((m) => [m.ref, m]));
  return now.map((m) => {
    const was = known.get(m.ref);
    return was && same(was, m) ? was : m;
  });
}

/**
 * The instructions form, its load keeping only what the person changed: the kit holds the record as one value, so an
 * edit of one model's text would else keep every other model's as it was read before (one a linked computer's sync wrote
 * since would read as an edit, and a save would undo it).
 */
function keepingEdits(form: FormBinding<any>): FormBinding<any> {
  const field = form.field("models.instructions" as never) as unknown as { value(): InstructionTexts | undefined; saved(): InstructionTexts | undefined; pick(v: InstructionTexts): void };
  const load = form.load;
  return Object.assign(form, {
    load: async (): Promise<void> => {
      const base = field.saved();
      await load();
      const fresh = field.saved();
      const draft = field.value();
      if (!base || !fresh || !draft || fresh === base || same(draft, fresh)) return;
      const next = rebaseInstructions(draft, base, fresh);
      if (!same(next, draft)) field.pick(next);
    },
  });
}

/** Settings → Models' live screen, in one factory. */
export function createModelsLive(deps: ModelsLiveDeps): ModelsLive {
  const { transport, cells } = deps;
  const now = deps.now ?? (() => Date.now());
  const setTimer = deps.setTimer ?? ((fn: () => void, ms: number) => setTimeout(fn, ms));
  const clearTimer = deps.clearTimer ?? ((h: unknown) => clearTimeout(h as ReturnType<typeof setTimeout>));
  const state = modelsLiveState;

  let forms: readonly FormBinding<any>[] = [];
  const formOptions = (spec: { label: string }) =>
    spec.label === MODELS_LIMITS_FORM.label
      ? { locked: (): string | null => (state.limits()?.error ? "Couldn't read the request limits." : null) }
      : {};

  let generation = 0;
  let closed = true;
  let timer: unknown;
  let openedAt = now();
  /** True while open() runs its own reads, so a form's read there is the open read, never a Try Again. */
  let opening = false;
  let retryScheduled = false;
  let inRetryBurst = false;
  const retryForms = new Set<WhichForm>();
  let policyForm!: FormBinding<any>;
  let limitsForm!: FormBinding<any>;
  let instructionsForm!: FormBinding<any>;
  const formOf = (which: WhichForm): FormBinding<any> => ({ policy: policyForm, limits: limitsForm, instructions: instructionsForm })[which];

  /**
   * Reads the screen's own state on open (the model list, both checks, Accounts' key rows and Claude logins). The
   * model list is read once for the whole page (a shared catalog read); refreshFireworks skips its own reload here
   * because this read covers it, and reloads it on a later change as today.
   */
  const readScreen = async (g: number): Promise<void> => {
    await Promise.all([
      refreshModels(g),
      refreshCheck(g).catch(() => undefined),
      refreshFireworks(g, false),
      refreshKeys(g),
      refreshClaude(g),
    ]);
  };

  /**
   * Desk rule (Try Again after a failed read redoes EVERY read the screen does on open): Kit's failed-read banner
   * Try Again calls load() on every failed form. A form read that is a retry (its last read failed, outside open())
   * schedules one burst that reads the screen again: the other forms (if Kit didn't already start it in the same
   * synchronous loop) and the screen's own five reads, exactly once each.
   */
  const scheduleRetry = (which: WhichForm): void => {
    if (inRetryBurst) return;
    retryForms.add(which);
    if (retryScheduled) return;
    retryScheduled = true;
    queueMicrotask(() => {
      retryScheduled = false;
      const pending = new Set(retryForms);
      retryForms.clear();
      const g = generation;
      if (closed || g !== generation) return;
      inRetryBurst = true;
      try {
        for (const other of WHICH_FORMS) if (!pending.has(other) && !formOf(other).saving()) void formOf(other).load();
      } finally {
        inRetryBurst = false;
      }
      void readScreen(g);
    });
  };

  /** A form's spec with its read wrapped: a failed read's Try Again starts the screen-wide re-read burst. */
  const retrying = (base: FormSpec<any>, which: WhichForm): FormSpec<any> => ({
    ...base,
    read: async (t) => {
      const binding = formOf(which);
      if (!opening && !inRetryBurst && !binding.saving() && binding.loadError() !== null) scheduleRetry(which);
      return base.read(t);
    },
  });

  policyForm = createForm(retrying(MODELS_POLICY_FORM, "policy"), transport, cells, formOptions(MODELS_POLICY_FORM));
  limitsForm = createForm(retrying(MODELS_LIMITS_FORM, "limits"), transport, cells, formOptions(MODELS_LIMITS_FORM));
  instructionsForm = keepingEdits(createForm(retrying(MODELS_INSTRUCTIONS_FORM, "instructions"), transport, cells));
  forms = [policyForm, limitsForm, instructionsForm];
  const join = deps.join ?? joinFooter;
  for (const form of forms) join(form);

  const readModels =
    deps.readModels ??
    (async (t: Transport): Promise<ModelInfo[]> => {
      const list = await readRoute<ModelInfo[]>(t, "/api/models");
      // The model picker and composer read the one shared list; the screen's own read lands there too.
      return loadModels(async () => list);
    });
  const readKeys = deps.readKeys ?? ((t: Transport) => readRoute<ProviderKeysInfo>(t, "/api/settings/accounts/keys"));
  const readClaude = deps.readClaude ?? ((t: Transport) => readRoute<ClaudeAccountsInfo>(t, "/api/claude/accounts"));

  /** Reads the model list and records it (guarded by the caller's generation). */
  const refreshModels = async (g: number): Promise<void> => {
    state.setModelsLoading(true);
    try {
      const list = await readModels(transport);
      if (g === generation) state.setModels(keptModels(state.models() ?? [], list));
    } catch {
      // A list that can't be read keeps whatever was shown; the checks' own lines say what they know.
    } finally {
      if (g === generation) state.setModelsLoading(false);
    }
  };

  const refreshKeys = async (g: number): Promise<void> => {
    try {
      const keys = await readKeys(transport);
      if (g === generation) state.setKeys(keys);
    } catch {
      // The group headers simply show no account words.
    }
  };
  const refreshClaude = async (g: number): Promise<void> => {
    try {
      const info = await readClaude(transport);
      if (g === generation) state.setClaudeAccounts(info);
    } catch {
      // As above: no account words for Claude Code.
    }
  };

  /** Reads Ollama Cloud's check status (the line under its provider). */
  const refreshCheck = async (g: number): Promise<void> => {
    const a = await route<ModelCheckStatus>(transport, OLLAMA_CHECK);
    if (a.ok && g === generation) state.setCheck(a.body);
  };

  /**
   * Reads Fireworks' last check; when its findings changed, the model list is read again first (today's
   * createFireworksStatus.take: the first answer after nothing loaded counts as a change, so Try Again reads the
   * list too). During open() the page already reads the list once, so the open read passes reloadModelsOnChange
   * false and the shared catalog read stays one read for the whole page.
   */
  const refreshFireworks = async (g: number, reloadModelsOnChange = true): Promise<void> => {
    try {
      const next = await readRoute<FireworksCheckStatus>(transport, FIREWORKS_CHECK);
      if (g !== generation) return;
      const before = state.fireworks();
      const changed = findingsOf(next) !== findingsOf(before);
      if (reloadModelsOnChange && changed) await refreshModels(g);
      if (g !== generation) return;
      state.setFireworksLoadError(null);
      state.setFireworks(next);
    } catch (e) {
      if (g === generation) state.setFireworksLoadError(e instanceof Error ? e.message : String(e));
    }
  };

  /** The Fireworks check's poll: every 2 s while one runs or a just-saved key's first is due, else every 30 s. */
  const arm = (): void => {
    if (closed) return;
    if (timer !== undefined) clearTimer(timer);
    const s = state.fireworks();
    const due = awaitingFirstCheck(s ?? undefined) && state.now() - openedAt < CHECK_START_MS;
    const fast = state.fireworksChecking() || !!s?.checking || due;
    timer = setTimer(() => {
      void (async () => {
        if (closed) return;
        const g = generation;
        state.setNow(now());
        await refreshFireworks(g);
        arm();
      })();
    }, fast ? 2_000 : 30_000);
  };

  async function pressOllama(): Promise<SaveOutcome> {
    if (state.checking()) return { status: "skipped", why: "busy" };
    const g = generation;
    state.setChecking(true);
    state.setCheckError(null);
    try {
      const a = await route<ModelCheckStatus>(transport, OLLAMA_CHECK, { method: "POST" });
      if (g !== generation) return { status: "failed", message: "The tab was closed.", partial: false };
      if (a.ok) {
        state.setCheck(a.body);
        await refreshModels(g);
        return { status: "saved", notes: [] };
      }
      // The check line says "Couldn't check: <reason>" (today's screen); the button row keeps no second copy of the
      // server's raw words.
      state.setCheckError(a.message);
      return { status: "skipped", why: "clean" };
    } finally {
      if (g === generation) {
        state.setChecking(false);
        state.setNow(now());
      }
    }
  }

  async function pressFireworks(): Promise<SaveOutcome> {
    if (state.fireworksChecking()) return { status: "skipped", why: "busy" };
    const g = generation;
    state.setFireworksChecking(true);
    state.setFireworksAskError(null);
    try {
      const a = await route<FireworksCheckStatus>(transport, FIREWORKS_CHECK, { method: "POST" });
      if (g !== generation) return { status: "failed", message: "The tab was closed.", partial: false };
      if (a.ok) {
        const before = state.fireworks();
        if (findingsOf(a.body) !== findingsOf(before)) await refreshModels(g);
        if (g !== generation) return { status: "failed", message: "The tab was closed.", partial: false };
        state.setFireworksLoadError(null);
        state.setFireworks(a.body);
        return { status: "saved", notes: [] };
      }
      // As above: the check line says it, in today's words.
      state.setFireworksAskError(a.message);
      return { status: "skipped", why: "clean" };
    } finally {
      if (g === generation) {
        state.setFireworksChecking(false);
        state.setNow(now());
        arm();
      }
    }
  }

  const checkOllamaAction = createAction(
    MODELS["models.check-ollama"],
    () => pressOllama(),
    transport,
    cells,
    {
      disabled: () => {
        const s = modelsData.check();
        if (s && !s.enabled) return "Model checks are off on this server (PI_OFFLINE or SOVA_MODELS_FETCH=off)";
        if (modelsData.checking() || s?.checking) return "";
        return null;
      },
    },
  );
  const checkFireworksAction = createAction(
    MODELS["models.check-fireworks"],
    () => pressFireworks(),
    transport,
    cells,
    {
      disabled: () => {
        const blocked = checkNowBlocked(modelsData.fireworks() ?? undefined);
        if (blocked) return blocked;
        if (modelsData.fireworksChecking() || modelsData.fireworks()?.checking) return "";
        return null;
      },
    },
  );

  const source: ModelsSource = {
    ...modelsData,
    setQuery: (q) => state.setQuery(q),
    toggleProvider: (provider) => {
      const list = state.opened();
      state.setOpened(list.includes(provider) ? list.filter((p) => p !== provider) : [...list, provider]);
    },
    toggleInstructions: (ref) => {
      const list = state.instructionsOpen();
      state.setInstructionsOpen(list.includes(ref) ? list.filter((r) => r !== ref) : [...list, ref]);
    },
    checkOllama: () => void checkOllamaAction.press(() => Promise.resolve(false)),
    checkFireworks: () => void checkFireworksAction.press(() => Promise.resolve(false)),
    refreshFireworks: async () => {
      await refreshFireworks(generation);
      if (!closed) arm();
    },
    retryLimits: async () => {
      await limitsForm.load();
    },
    addFireworksKey: () => deps.openAccounts?.(),
    checkOllamaBlocked: () => {
      const s = modelsData.check();
      if (!s) return "Model checks are off on this server (PI_OFFLINE or SOVA_MODELS_FETCH=off)";
      return s.enabled ? null : "Model checks are off on this server (PI_OFFLINE or SOVA_MODELS_FETCH=off)";
    },
    checkFireworksBlocked: () => checkNowBlocked(modelsData.fireworks() ?? undefined),
    ollamaAction: () => checkOllamaAction,
    fireworksAction: () => checkFireworksAction,
  };

  /**
   * Desk 6 M1/M2 and desk 3: a visit starts as master's fresh component does — the last visit's search, opened
   * groups, errors, in-flight flags, the clock, the limits file's facts, both check statuses (Ollama's row and
   * Fireworks' line/load-error UI), and Accounts' key rows/login words (addition #16) are cleared before the first
   * render; the shared model list stays (master's ensureModels cache). A check still running on the server is read
   * again from its route's answer.
   */
  const resetVisit = (): void => {
    state.clearVisit();
    state.setCheckError(null);
    state.setFireworksAskError(null);
    state.setFireworksLoadError(null);
    state.setChecking(false);
    state.setFireworksChecking(false);
    state.setNow(now());
    state.setLimits(null);
    state.setModelsLoading(true);
    state.setCheck(null);
    state.setFireworks(null);
    state.setKeys(null);
    state.setClaudeAccounts(null);
  };

  return {
    policyForm,
    limitsForm,
    instructionsForm,
    checkOllamaAction,
    checkFireworksAction,
    source,
    reset: resetVisit,
    async open() {
      const g = ++generation;
      closed = false;
      if (timer !== undefined) clearTimer(timer);
      openedAt = now();
      resetVisit();
      opening = true;
      try {
        // The eight reads on open: the three forms' routes (policy, limits, instructions) and the screen's five (the model list,
        // both checks, Accounts' key rows and Claude logins). One read each, once per open (master's 6 GETs = the
        // same five route kinds plus a duplicate /api/models reload Fireworks' first read makes).
        await Promise.all([...forms.map((form) => form.load()), readScreen(g)]);
      } finally {
        opening = false;
      }
      if (g === generation) arm();
    },
    close() {
      closed = true;
      generation++;
      if (timer !== undefined) clearTimer(timer);
    },
  };
}
