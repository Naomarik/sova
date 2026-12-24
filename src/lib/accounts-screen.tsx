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
import { storeTab } from "./settings-forms/accounts";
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

const providerOf = (part: AccountPart): string | null => (part === "claude" ? "anthropic" : part === "antigravity" || part === "other" ? null : part);
const partForProvider = (provider: string): AccountPart =>
  provider === "anthropic" ? "claude" : provider === "openai" || provider === "ollama-cloud" || provider === "deepseek" || provider === "zai" || provider === "fireworks" ? provider : "other";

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
  const [openLogins, setOpenLogins] = createSignal<ReadonlySet<string>>(new Set());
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
  const cliFact: FactBinding = {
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
      registerSliceActions(part, have);
      return Promise.resolve(have as Q);
    }
    let p = pendingSlices.get(part);
    if (!p) {
      if (!o.loadSlice) return Promise.reject(new Error(`settings accounts: no slice loader for ${part}`));
      p = o.loadSlice(part).then((m) => {
        loadedSlices.set(part, m);
        registerSliceActions(part, m);
        return m;
      });
      pendingSlices.set(part, p);
      p.catch(() => pendingSlices.delete(part));
    }
    return p as Promise<Q>;
  }

  // ---- the live state's own reactions ----
  const refetchClaude = (): void => {
    if (claudeFlow()) live.refreshClaude = true;
    else live.claude.set(null);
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
    openLogins: [openLogins, setOpenLogins],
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
    const provider = part ? providerOf(part) : null;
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

  const keyRun = async (provider: string, run: "keyShowRun" | "keyCopyRun"): Promise<void> => {
    const s = await slice(partForProvider(provider));
    await s[run]?.(rt, provider);
  };
  const keyRow = {
    show: (provider: string): Promise<void> => keyRun(provider, "keyShowRun"),
    copy: (provider: string): Promise<void> => keyRun(provider, "keyCopyRun"),
    hide(provider: string): void {
      clearTimer(`reveal:${provider}`);
      clearTimer(`copy:${provider}`);
      setKeyShown((s) => ({ ...s, [provider]: null }));
      setKeyCopied((s) => ({ ...s, [provider]: false }));
      setKeyCopyFailed((s) => ({ ...s, [provider]: null }));
    },
  };

  /**
   * Open a part: a person's open (the fold summary's pick, remember=true) also remembers it in this browser
   * (accounts.tab, through the kit field binding, with no visible chooser — main chat ruling 5); a link's ask or the
   * Antigravity-off snap (remember=false) opens without writing the stored preference, as master's setTab does
   * (ProviderKeys.tsx:55-60 vs choose :69-76). Switching or closing a part clears the key rows' temporary state (a
   * shown key hides when its part closes; a refused paste, Replace and errors go with it) while the sign-ins' state
   * stays outside the disclosure and survives folding (main chat's Kit 68 requirement).
   */
  function setOpenPart(part: AccountPart | null, remember = true): void {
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
      clearConfirms();
      setRenaming(null);
      setActionError(null);
      setAntiError(null);
      setFireworks({ status: undefined, loadError: null, askError: null, due: Date.now() });
      flags.firstChecked.clear();
      if (part === "antigravity") flags.antiSectionRead = false;
      if (part === "fireworks") flags.fireworksAsked = false;
      form.discard();
    }
    setOpenSignal(part);
    if (part) {
      markOpened(part);
      if (remember && was !== part) {
        // A user's open remembers the part: through the kit field once the form has read (its at-once save calls
        // storeTab with no request), or straight to this browser's store while the screen is still reading (master's
        // tabs are usable while loading and choose stores at once).
        if (form.loaded()) {
          const f = form.field("accounts.tab" as never) as unknown as { pick(v: string): void };
          f?.pick(part);
        } else {
          storeTab(part);
        }
      }
      void refreshSideEffects();
    } else {
      clearTimer("anti");
      clearTimer("fireworks");
    }
  }
  const request = (part: AccountPart | null): void => {
    if (!part) return;
    setOpenPart(part, false);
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

  const actions: Record<string, ActionBinding> = { "accounts.add-login": addLogin };
  const facts: Record<string, FactBinding> = { "accounts.claude-cli": cliFact };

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
    loginActions,
    keyActions,
    takeBacks,
  };

  function registerSliceActions(part: AccountPart, s?: PartSlice): void {
    if (!s) return;
    if (part === "openai") {
      actions["accounts.openai-sign-in"] = s.openaiSignIn!(rt);
      actions["accounts.openai-sign-out"] = s.openaiSignOut!(rt);
    } else if (part === "antigravity") actions["accounts.antigravity-check"] = s.antiCheck!(rt);
  }
  for (const [part, s] of Object.entries(o.slices ?? {})) registerSliceActions(part as AccountPart, s);

  const allInternalActions = (): ActionBinding[] => {
    const out: ActionBinding[] = [addLogin];
    const oa = sliceNow("openai");
    if (oa) out.push(oa.openaiSignIn!(rt), oa.openaiSignOut!(rt));
    const anti = sliceNow("antigravity");
    if (anti) out.push(anti.antiCheck!(rt));
    out.push(...[...loginActions.values()].flatMap((a) => [a.clear, a.remove, a.signInAgain, a.ret]), ...[...keyActions.values()].flatMap((a) => [a.remove, a.test]), ...takeBacks.values());
    return out;
  };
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
    get openaiSignIn() {
      return sliceNowOf("openai").openaiSignIn!(rt);
    },
    get openaiSignOut() {
      return sliceNowOf("openai").openaiSignOut!(rt);
    },
    get antiCheck() {
      return sliceNowOf("antigravity").antiCheck!(rt);
    },
    keyRow,
  };
  const editors: Record<string, import("../components/form/editor").EditorDraw<any>> = {
    accounts: (props: EditorProps<any>) => (o.editor ? o.editor(props, ctx) : null!),
  };
  const state: AccountsState = {
    openPart: open,
    setOpen: (part, remember = true) => setOpenPart(part, remember),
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
      setOpenLogins(new Set<string>());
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
      get openaiSignIn() {
        return sliceNowOf("openai").openaiSignIn!(rt);
      },
      get openaiSignOut() {
        return sliceNowOf("openai").openaiSignOut!(rt);
      },
      get openaiCancel() {
        return sliceNowOf("openai").openaiCancel!(rt);
      },
      get antiCheck() {
        return sliceNowOf("antigravity").antiCheck!(rt);
      },
    },
    clearConfirms,
    keyRow,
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

