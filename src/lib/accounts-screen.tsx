/**
 * Settings → Accounts' live factory (DOM-free but for the editor's JSX it hands out): the screen's one form over its
 * immediate spec, the screen state (part open, scroll, per-item reset), the declared action bindings and the runtime
 * each provider's slice works over. The provider parts (src/lib/accounts-part-*.tsx) own their editor drawing and
 * their flows; the factory loads only the opening part's slice (a one-of `accounts-provider` import in
 * src/lib/accounts-shell.tsx) and holds the bindings their buttons call.
 */
import { createSignal } from "solid-js";
import type { ClaudeAccountsInfo, ClaudeLoginFlowState, OpenAiAccountInfo, OpenAiLoginFlow, UsageProvider } from "../../shared/protocol";
import type { ActionBinding, EditorProps, FactBinding, FormBinding, SaveOutcome, Transport } from "../../shared/settings-kit";
import { ACCOUNTS } from "../../shared/settings/accounts";
import type { AccountsEditorCtx, AccountsFlags, AccountsOverrides, AccountsRuntime, AccountsScreen, AccountsState, AccountsTiming, FireworksUi, PartSlice } from "./accounts-runtime";
import type { AccountPart, AccountsLive } from "./settings-forms/accounts";
import { ACCOUNT_PARTS } from "./settings-forms/accounts";
import { sentence } from "./accounts-text";
import { makeAction } from "./accounts-action";
import { loadModels } from "./models";
import { clearActionConfirms, clearActionErrors } from "./settings-kit/actions";
import type { Cells } from "./settings-kit/cells";
import type { FactHandle } from "./settings-kit/facts";
import { clearFormSaveError } from "./settings-kit/form";
import { route } from "./settings-kit/http";
import { readAccountSetup } from "./account-setup";

export type { AccountsOverrides, AccountsScreen, AccountsState, AccountsTiming, AccountsEditorCtx, FireworksUi };

const KEYS = "/api/settings/accounts/keys";
const OPENAI = "/api/settings/accounts/openai";
const keyUrl = (provider: string, tail = "") => `${KEYS}/${encodeURIComponent(provider)}${tail}`;

/** Today's intervals, all overridable in tests so a polling step is proven in milliseconds (defaults are today's). */
export const ACCOUNTS_TIMING: AccountsTiming = {
  pollMs: 2000,
  usageTryMs: 2500,
  usageTries: 6,
  antiRereadMs: 2000,
  revealMs: 30_000,
  copyMs: 2000,
  fireworksPollMs: 2000,
  fireworksIdleMs: 30_000,
};

const PART_PROVIDER: Record<AccountPart, string | null> = {
  claude: "anthropic",
  openai: "openai",
  antigravity: null,
  "ollama-cloud": "ollama-cloud",
  deepseek: "deepseek",
  zai: "zai",
  fireworks: "fireworks",
  other: null,
};
const PROVIDER_PART: Record<string, AccountPart> = {
  anthropic: "claude",
  openai: "openai",
  "ollama-cloud": "ollama-cloud",
  deepseek: "deepseek",
  zai: "zai",
  fireworks: "fireworks",
};
const partForProvider = (provider: string): AccountPart => PROVIDER_PART[provider] ?? "other";

/** The screen's live factory: editors, actions, facts and state over the screen's one form and transport. */
export function createAccountsScreen(forms: readonly FormBinding<any>[], t: Transport, cells: Cells, live: AccountsLive, o: AccountsOverrides = {}): AccountsScreen {
  const form = forms[0]!;
  const tm: AccountsTiming = { ...ACCOUNTS_TIMING, ...(o.timing ?? {}) };
  const reloadModels = (): Promise<unknown> => (o.reloadModels ? o.reloadModels() : loadModels()).catch(() => undefined);
  const [open, setOpenSignal] = createSignal<AccountPart | null>(null);
  const [scroll, setScroll] = createSignal<AccountPart | null>(null);
  const [claudeFlow, setClaudeFlow] = createSignal<ClaudeLoginFlowState | null>(null);
  const [claudeCode, setClaudeCode] = createSignal("");
  const [claudeCopied, setClaudeCopied] = createSignal(false);
  const [flowTarget, setFlowTarget] = createSignal<string | null>(null);
  const [openaiFlow, setOpenaiFlow] = createSignal<OpenAiLoginFlow | null>(null);
  const [openaiAnswer, setOpenaiAnswer] = createSignal("");
  const [openaiCopied, setOpenaiCopied] = createSignal(false);
  const [openaiAnswering, setOpenaiAnswering] = createSignal(false);
  const [keyShown, setKeyShown] = createSignal<Record<string, string | null>>({});
  const [keyRefused, setKeyRefused] = createSignal<Record<string, string | null>>({});
  const [keyError, setKeyError] = createSignal<Record<string, string | null>>({});
  const [keyBusy, setKeyBusy] = createSignal<Record<string, string | null>>({});
  const [keyReplacing, setKeyReplacing] = createSignal<Record<string, boolean>>({});
  const [keyCopied, setKeyCopied] = createSignal<Record<string, boolean>>({});
  const [keyCopyFailed, setKeyCopyFailed] = createSignal<Record<string, string | null>>({});
  const [antiBusy, setAntiBusy] = createSignal(false);
  const [antiError, setAntiError] = createSignal<string | null>(null);
  const [actionError, setActionError] = createSignal<string | null>(null);
  const [renaming, setRenaming] = createSignal<string | null>(null);
  const [cliUi, setCliUi] = createSignal<{ loading: boolean; text: string | null; error: string | null } | null>(null);
  const [fireworks, setFireworks] = createSignal<FireworksUi>({ status: undefined, loadError: null, askError: null, due: Date.now() });
  const [now, setNow] = createSignal(Date.now());
  const [usage, setUsage] = createSignal<UsageProvider | undefined>(undefined);
  const busy = () => live.busy.get();
  /** Every login control is disabled while an action runs (ACC-014): the factory's own actions set busy, and a
      form-driven login change (Use, Rename, order, keeper, pin) is a form save. */
  const claudeBusyNow = (): boolean => busy() || form.saving();
  // ---- timers: every one the factory sets is cleared on a part switch (where today's row unmounted) or visit end ----
  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  function clearTimer(key: string): void {
    const id = timers.get(key);
    if (id !== undefined) clearTimeout(id);
    timers.delete(key);
  }
  function arm(key: string, ms: number, fn: () => void): void {
    clearTimer(key);
    if (typeof setTimeout !== "function") return;
    const id = setTimeout(() => {
      timers.delete(key);
      fn();
    }, ms);
    timers.set(key, id);
  }
  const clearAllTimers = (): void => {
    for (const id of timers.values()) clearTimeout(id);
    timers.clear();
  };

  // ---- the Claude Code CLI line: read when the Claude part first opens (old ClaudeCliStatusLine was mounted then) ----
  let cliHandle: FactHandle | null = null;
  const cliDecl = ACCOUNTS["accounts.claude-cli"];
  const cliFact: FactBinding =
    o.facts?.["accounts.claude-cli"] ?? {
      decl: cliDecl,
      text: () => cliUi()?.text ?? cliHandle?.text() ?? null,
      loading: () => cliUi()?.loading ?? (cliHandle ? cliHandle.loading() : true),
      error: () => cliUi()?.error ?? cliHandle?.error() ?? null,
    };

  const flags: AccountsFlags = { usageAsked: false, antiSectionRead: false, fireworksAsked: false, firstChecked: new Set() };
  const openedSoFar = () => live.opened.get();
  const markOpened = (part: AccountPart): void => {
    if (!openedSoFar().has(part)) {
      live.opened.set(new Set([...openedSoFar(), part]));
      void form.load();
    }
  };

  // ---- provider slices: loaded with the opening part (the app's shell) or handed in by the tests ----
  const loadedSlices = new Map<AccountPart, PartSlice>();
  const pendingSlices = new Map<AccountPart, Promise<PartSlice>>();
  function sliceNow<Q extends PartSlice = PartSlice>(part: AccountPart): Q | undefined {
    return (o.slices?.[part] ?? loadedSlices.get(part)) as Q | undefined;
  }
  function slice<Q extends PartSlice = PartSlice>(part: AccountPart): Promise<Q> {
    const have = o.slices?.[part];
    if (have) {
      loadedSlices.set(part, have);
      return Promise.resolve(have as Q);
    }
    let p = pendingSlices.get(part);
    if (!p) {
      if (!o.loadSlice) return Promise.reject(new Error(`settings accounts: no slice loader for ${part}`));
      p = o.loadSlice(part).then((m) => {
        loadedSlices.set(part, m);
        return m;
      });
      pendingSlices.set(part, p);
      p.catch(() => pendingSlices.delete(part));
    }
    return p as Promise<Q>;
  }

  // ---- the live state's own reactions ----
  const refetchClaude = (): void => {
    live.claude.set(null);
    void form.load();
  };
  const claudeFailure = (msg: string): SaveOutcome => {
    setActionError(sentence(msg));
    refetchClaude();
    return { status: "skipped", why: "clean" };
  };

  const ui: AccountsState["ui"] = {
    claudeFlow: [claudeFlow, setClaudeFlow],
    claudeCode: [claudeCode, setClaudeCode],
    claudeCopied: [claudeCopied, setClaudeCopied],
    claudeBusy: [() => live.busy.get(), (v) => live.busy.set(v === true)],
    flowTarget: [flowTarget, setFlowTarget],
    openaiFlow: [openaiFlow, setOpenaiFlow],
    openaiAnswer: [openaiAnswer, setOpenaiAnswer],
    openaiCopied: [openaiCopied, setOpenaiCopied],
    openaiAnswering: [openaiAnswering, setOpenaiAnswering],
    usage: [usage, setUsage],
    keyShown: [keyShown, setKeyShown],
    keyRefused: [keyRefused, setKeyRefused],
    keyError: [keyError, setKeyError],
    keyBusy: [keyBusy, setKeyBusy],
    keyReplacing: [keyReplacing, setKeyReplacing],
    keyCopied: [keyCopied, setKeyCopied],
    keyCopyFailed: [keyCopyFailed, setKeyCopyFailed],
    antiBusy: [antiBusy, setAntiBusy],
    antiError: [antiError, setAntiError],
    actionError: [actionError, setActionError],
    fireworks: [fireworks, setFireworks],
    renaming: [renaming, setRenaming],
    cli: [cliUi, setCliUi],
    now: [now, setNow],
    open: [open, setOpenSignal],
    scroll: [scroll, setScroll],
  };

  /** Adopt a running OpenAI sign-in, read usage once, read Antigravity's section once, and schedule the polls. */
  async function refreshSideEffects(): Promise<void> {
    const part = open();
    const s = part ? await slice(part) : undefined;
    s?.onOpen?.(rt);
    if (openedSoFar().has("claude") && part !== "claude") {
      const cs = sliceNow("claude") ?? (await slice("claude"));
      cs.ensureCli?.(rt);
    }
    const provider = part ? PART_PROVIDER[part] : null;
    if (provider && live.keys.get()) s?.maybeFirstOpenKey?.(rt, provider);
  }
  live.afterRead = () => refreshSideEffects();
  live.keySaved = (provider, _row) => {
    clearTimer(`reveal:${provider}`);
    clearTimer(`copy:${provider}`);
    setKeyRefused((s) => ({ ...s, [provider]: null }));
    setKeyError((s) => ({ ...s, [provider]: null }));
    setKeyCopyFailed((s) => ({ ...s, [provider]: null }));
    setKeyShown((s) => ({ ...s, [provider]: null }));
    setKeyReplacing((s) => ({ ...s, [provider]: false }));
    setNow(Date.now());
    if (provider === "fireworks") sliceNow("fireworks")?.keyChanged?.(rt);
    void reloadModels();
    void readAccountSetup();
  };
  live.keySaveFailed = (provider, kind, msg) => {
    if (kind === "refused") setKeyRefused((s) => ({ ...s, [provider]: sentence(msg) }));
    else setKeyError((s) => ({ ...s, [provider]: sentence(msg) }));
    setNow(Date.now());
    // The row's own refused/error line says it; the kit box's failed line is cleared after the form records it.
    arm(`key-clear:${provider}`, 0, () => clearFormSaveError(form));
  };

  const keyRow = {
    async show(provider: string): Promise<void> {
      const s = await slice(partForProvider(provider));
      await s.keyShowRun?.(rt, provider);
    },
    async copy(provider: string): Promise<void> {
      const s = await slice(partForProvider(provider));
      await s.keyCopyRun?.(rt, provider);
    },
    hide(provider: string): void {
      clearTimer(`reveal:${provider}`);
      clearTimer(`copy:${provider}`);
      setKeyShown((s) => ({ ...s, [provider]: null }));
      setKeyCopied((s) => ({ ...s, [provider]: false }));
      setKeyCopyFailed((s) => ({ ...s, [provider]: null }));
    },
  };

  /**
   * Open a part as the person did: remember it in this browser (accounts.tab, through the kit field binding, with no
   * visible chooser — main chat ruling 5) and read its own endpoints once. Switching or closing a part clears the key
   * rows' temporary state (a shown key hides when its part closes; a refused paste, Replace and errors go with it)
   * while the sign-ins' state stays outside the disclosure and survives folding (main chat's Kit 68 requirement).
   */
  function setOpenPart(part: AccountPart | null): void {
    const was = open();
    if (was !== part) {
      clearTimer("anti");
      clearTimer("fireworks");
      for (const k of [...timers.keys()]) {
        if (k.startsWith("reveal:") || k.startsWith("copy:")) clearTimer(k);
      }
      setKeyShown({});
      setKeyRefused({});
      setKeyError({});
      setKeyBusy({});
      setKeyReplacing({});
      setKeyCopied({});
      setKeyCopyFailed({});
      flags.firstChecked.clear();
      if (part === "antigravity") flags.antiSectionRead = false;
      if (part === "fireworks") flags.fireworksAsked = false;
    }
    setOpenSignal(part);
    if (part) {
      markOpened(part);
      const f = form.field("accounts.tab" as never) as unknown as { pick(v: string): void };
      f?.pick(part);
      void refreshSideEffects();
    } else {
      clearTimer("anti");
      clearTimer("fireworks");
    }
  }
  const request = (part: AccountPart | null): void => {
    if (!part) return;
    setOpenPart(part);
    setScroll(part);
  };
  const scrollTarget = () => scroll();

  const loginActions = new Map<string, { clear: ActionBinding; remove: ActionBinding; signInAgain: ActionBinding; ret: ActionBinding }>();
  const keyActions = new Map<string, { remove: ActionBinding; test: ActionBinding }>();
  const takeBacks = new Map<string, ActionBinding>();
  const sliceNowOf = <T extends PartSlice>(part: AccountPart): T => sliceNow<T>(part) as T;

  const addLogin = makeAction(
    ACCOUNTS["accounts.add-login"],
    async (tr) => (await slice("claude")).addLoginRun!(rt, tr),
    t,
    cells,
    { disabled: () => sliceNow("claude")?.addLoginDisabled?.(rt) ?? null },
  );

  const openaiSignIn = makeAction(
    ACCOUNTS["accounts.openai-sign-in"],
    async (tr) => (await slice("openai")).openaiSignInRun!(rt, tr),
    t,
    cells,
    { disabled: () => sliceNow("openai")?.openaiSignInDisabled?.(rt) ?? null },
  );

  const openaiSignOut = makeAction(
    ACCOUNTS["accounts.openai-sign-out"],
    async (tr) => (await slice("openai")).openaiSignOutRun!(rt, tr),
    t,
    cells,
    {
      question: () => {
        const s = sliceNow("openai");
        if (!s?.openaiSignOutQuestion) throw new Error("settings accounts: the OpenAI part is not loaded");
        return s.openaiSignOutQuestion(rt);
      },
    },
  );

  const antiCheck = makeAction(
    ACCOUNTS["accounts.antigravity-check"],
    async (tr) => (await slice("antigravity")).antiCheckRun!(rt, tr),
    t,
    cells,
    { disabled: () => sliceNow("antigravity")?.antiCheckDisabled?.(rt) ?? null },
  );

  const actions: Record<string, ActionBinding> = {
    "accounts.add-login": addLogin,
    "accounts.openai-sign-in": openaiSignIn,
    "accounts.openai-sign-out": openaiSignOut,
    "accounts.antigravity-check": antiCheck,
  };
  const facts: Record<string, FactBinding> = { "accounts.claude-cli": cliFact, ...(o.facts ?? {}) };

  async function cancelClaudeFlow(): Promise<void> {
    setClaudeFlow(null);
    setClaudeCode("");
    const res = await route<ClaudeAccountsInfo>(t, "/api/claude/accounts/flow", { method: "DELETE" });
    if (res.ok) {
      const was = live.claude.get();
      live.claude.set(was?.handedOver && !res.body.handedOver ? { ...res.body, handedOver: was.handedOver } : res.body);
    } else refetchClaude();
  }
  async function cancelOpenAiFlow(): Promise<void> {
    clearTimer("openai-poll");
    setOpenaiFlow(null);
    setOpenaiAnswer("");
    setOpenaiAnswering(false);
    const res = await route<OpenAiAccountInfo>(t, `${OPENAI}/login`, { method: "DELETE" });
    if (res.ok) live.openai.set(res.body);
    else {
      const r = await route<OpenAiAccountInfo>(t, OPENAI);
      if (r.ok) live.openai.set(r.body);
    }
  }

  const rt: AccountsRuntime = {
    live,
    form,
    t,
    cells,
    ui,
    flags,
    timing: tm,
    open,
    setOpenPart,
    arm,
    clearTimer,
    reloadModels,
    setCliHandle: (h) => {
      cliHandle = h;
    },
    cliHandle: () => cliHandle,
    refetchClaude,
    claudeFailure,
    keyUrl,
    slice,
    sliceNow,
    cancelClaudeFlow,
    cancelOpenAiFlow,
    loginActions,
    keyActions,
    takeBacks,
  };

  const allInternalActions = (): ActionBinding[] => [
    addLogin,
    openaiSignIn,
    openaiSignOut,
    antiCheck,
    ...[...loginActions.values()].flatMap((a) => [a.clear, a.remove, a.signInAgain, a.ret]),
    ...[...keyActions.values()].flatMap((a) => [a.remove, a.test]),
    ...takeBacks.values(),
  ];
  const clearConfirms = (): void => {
    const all = allInternalActions();
    clearActionConfirms(all);
    clearActionErrors(all);
  };

  const ctx: AccountsEditorCtx = {
    ...rt,
    cliFact,
    claudeBusyNow,
    addLogin,
    openaiSignIn,
    openaiSignOut,
    antiCheck,
    keyRow,
  };
  const editors: Record<string, import("../components/form/editor").EditorDraw<any>> = {
    accounts: (props: EditorProps<any>) => (o.editor ? o.editor(props, ctx) : null!),
  };
  const state: AccountsState = {
    openPart: open,
    setOpen: setOpenPart,
    request,
    scrollTo: scrollTarget,
    clearScroll: () => setScroll(null),
    reset: () => {
      clearAllTimers();
      clearConfirms();
      flags.usageAsked = false;
      flags.antiSectionRead = false;
      flags.fireworksAsked = false;
      flags.firstChecked.clear();
      live.busy.set(false);
      setClaudeFlow(null);
      setClaudeCode("");
      setClaudeCopied(false);
      setFlowTarget(null);
      setOpenaiFlow(null);
      setOpenaiAnswer("");
      setOpenaiCopied(false);
      setOpenaiAnswering(false);
      setUsage(undefined);
      setKeyShown({});
      setKeyRefused({});
      setKeyError({});
      setKeyBusy({});
      setKeyReplacing({});
      setKeyCopied({});
      setKeyCopyFailed({});
      setAntiBusy(false);
      setAntiError(null);
      setActionError(null);
      setRenaming(null);
      setCliUi(null);
      setFireworks({ status: undefined, loadError: null, askError: null, due: Date.now() });
      clearFormSaveError(form);
      setOpenSignal(null);
      setScroll(null);
    },
    invalidate: (scope) => {
      if (scope === "claude") live.claude.set(null);
      else if (scope === "keys") live.keys.set(null);
      else if (scope === "openai") live.openai.set(null);
      else live.anti.set(null);
    },
    live,
    cliFact,
    reloadCli: () => void cliHandle?.reload(),
    bindings: {
      login: (id, pooled, opts = {}) => sliceNowOf("claude").loginAction!(rt, id, pooled, opts),
      key: (provider) => sliceNowOf(partForProvider(provider)).keyActionFor!(rt, provider),
      takeBack: (id) => sliceNowOf("claude").takeBackFor!(rt, id),
      addLogin,
      get addLoginCancel() {
        return sliceNowOf("claude").addLoginCancel!(rt);
      },
      openaiSignIn,
      openaiSignOut,
      get openaiCancel() {
        return sliceNowOf("openai").openaiCancel!(rt);
      },
      antiCheck,
    },
    clearConfirms,
    keyRow,
    cancelClaude: cancelClaudeFlow,
    cancelOpenai: cancelOpenAiFlow,
    closeVisit: async () => {
      const cf = claudeFlow();
      const cancelClaudeNow = !!cf && cf.state !== "done" && cf.state !== "failed";
      const of = openaiFlow();
      const cancelOpenaiNow = !!of && (of.state === "starting" || of.state === "code" || of.state === "browser" || of.state === "finishing");
      const jobs: Promise<unknown>[] = [];
      if (cancelClaudeNow) jobs.push(route<ClaudeAccountsInfo>(t, "/api/claude/accounts/flow", { method: "DELETE" }).catch(() => {}));
      if (cancelOpenaiNow) jobs.push(route<OpenAiAccountInfo>(t, `${OPENAI}/login`, { method: "DELETE" }).catch(() => {}));
      state.reset();
      await Promise.all(jobs);
    },
    ui,
  };
  return { editors, actions, facts, state };
}

void ACCOUNT_PARTS;
