/**
 * Settings → Accounts' one live factory (design J; the brief's 10 sections): the eight provider parts (Claude, OpenAI,
 * Antigravity, Ollama Cloud, DeepSeek, Z.ai, Fireworks, Other provider) each a disclosure closed to a status line,
 * drawn over the screen's one immediate form (src/lib/settings-forms/accounts.ts). DOM-free but for the JSX it draws:
 * the component (src/components/AccountsSettings.tsx) and the tests drive this same code over a transport, so a press
 * in a test is the press in the page.
 *
 * Every setting is a kit row over its field/part binding (TextRow, SwitchRow, ButtonRow); every declared button is a
 * `createAction` binding (Kit 65/101/110's confirm); only the parts' summaries, the sign-in steps' chrome and status
 * lines are the screen's own drawing. View-only local buttons are raw <button data-local="…"> named in LOCAL_BUTTONS
 * (server/form-inventory.test.ts).
 *
 * Interim gaps (listed in the screen report): the provider parts are a bespoke editor until Kit has a collapsible part
 * item; the "More" menu (J-058) is today's inline buttons until Kit has a menu; the Keeper/Pin/Other-provider selects
 * use the kit's Select primitive (no kit select row yet, Kit 24); Up/Down and the sign-in step buttons are local
 * buttons until a kit reorder/action row lands.
 */
import { createSignal, For, onMount, Show, type JSX } from "solid-js";
import { ANTIGRAVITY_PROVIDER, type AntigravityInfo } from "../../shared/antigravity";
import type {
  ClaudeAccountsInfo,
  ClaudeLoginFlowState,
  ClaudeLoginRow,
  ClaudePoolLogin,
  FireworksCheckStatus,
  OpenAiAccountInfo,
  OpenAiLoginFlow,
  ProviderKeyRow,
  ProviderKeysInfo,
  ProviderKeyWrite,
  UsageProvider,
  ClaudePoolInfo,
} from "../../shared/protocol";
import type { ActionBinding, EditorProps, FactBinding, FieldBinding, FormBinding, PartBinding, PartSpec, SaveOutcome, Transport } from "../../shared/settings-kit";
import type { EditorDraw } from "../components/form/editor";
import type { Action } from "../../shared/settings/declare";
import { ACCOUNTS } from "../../shared/settings/accounts";
import { LOGIN_NAME_RULE } from "../../shared/account-limits";
import { CLAUDE_MISSING } from "../../shared/account-setup";
import { FIREWORKS_PROVIDER } from "../../shared/fireworks";
import { settingsPath } from "../../shared/settings-screen-names";
import { accountSetup, addLoginWords, readAccountSetup } from "./account-setup";
import { ANTIGRAVITY_INTRO, antigravityChip, antigravityFacts, antigravityLine, bucketLabel, bucketReset, checkButton, checkedText, usageError, usageMeta, usedPct } from "./antigravity-account";
import { accountGroups, addedText, loginName, moveAccount, moveLogin, sharedQuotaText, type AccountGroup, type LoginFacts } from "./claude-login-groups";
import { accountUsage, holderChip, keysOnlyNote, movingText, poolActions, removeLoginQuestion } from "./claude-pool";
import { EXPIRED_TEXT, failedText, flowOpen, introText, sectionNote, signedInFacts, signOutText, standingOf } from "./openai-login";
import { ACCOUNT_TAB_LABELS, chipOf, lastCheckedText, maskKey, removeConfirmText, sourceText, tabMark, type ChipTone } from "./provider-keys";
import { closeSettings, openSettings, type AccountTab } from "./settings-nav";
import { clearActionConfirms, clearActionErrors, createAction, type ActionOptions, type ActionRun } from "./settings-kit/actions";
import type { Cells } from "./settings-kit/cells";
import { createFact, type FactHandle } from "./settings-kit/facts";
import { clearFormSaveError } from "./settings-kit/form";
import { readRoute, route } from "./settings-kit/http";
import { awaitingFirstCheck, CHECK_START_MS, COMMAND_KEY_LINE, fireworksLine, warnsNoModels } from "./fireworks-check";
import { loadModels, modelList } from "./models";
import { enabledCount, modelPolicy } from "./model-policy";
import { movedLoginRow, takeBackError, takeBackLogin, takingBack } from "./take-back";
import { announce } from "./ui-state";
import { ACCOUNT_PARTS, withKeyRow, type AccountPart, type AccountsLive } from "./settings-forms/accounts";
import { ClaudeInstallCommand } from "../components/ConnectAccountCard";
import { Select, TextField } from "../components/form";
import { ButtonRow, ChoiceRow, FactRow, SwitchRow, TextRow } from "../components/form/rows";
import { Banner, Chip } from "../components/ui";

const sentence = (text: string): string => (/[.?!]$/.test(text) ? text : `${text}.`);
const message = (err: unknown) => sentence(err instanceof Error ? err.message : String(err));
const KEYS = "/api/settings/accounts/keys";
const OPENAI = "/api/settings/accounts/openai";
const ANTI = "/api/settings/accounts/antigravity";
const keyUrl = (provider: string, tail = "") => `${KEYS}/${encodeURIComponent(provider)}${tail}`;

/** A login row's facts for ordering/grouping (src/lib/claude-login-groups.ts). */
const loginFacts = (l: { id: string; label?: string; addedAt?: number; identity: ClaudeLoginRow["identity"] }): LoginFacts => ({
  id: l.id,
  ...(l.label ? { label: l.label } : {}),
  ...(l.addedAt !== undefined ? { addedAt: l.addedAt } : {}),
  ...(l.identity?.accountUuid ? { account: l.identity.accountUuid } : {}),
});
const nameOf = (l: ClaudeLoginRow): string => l.label ?? l.identity?.email ?? (l.id === "default" ? "Claude Code's own login" : l.id);
const factsOf = (l: ClaudeLoginRow): string => {
  const parts = [l.label && l.identity?.email, l.identity?.orgName, l.identity?.planLabel].filter(Boolean) as string[];
  if (l.id === "default") parts.push("Claude Code's own directory");
  return parts.join(" · ");
};
const WINDOWS: Record<string, string> = { five_hour: "5h limit", seven_day: "Weekly limit", seven_day_opus: "Weekly Opus limit", seven_day_sonnet: "Weekly Sonnet limit" };

/** The standing chip today shows for a login (ACC-029). */
function Standing(props: { login: { id: string; standing: ClaudeLoginRow["standing"]; enabled: boolean; signedIn?: boolean }; ownOut?: boolean }): JSX.Element {
  const s = () => props.login.standing;
  return (
    <Show when={props.login.id === "default" ? !props.ownOut : props.login.signedIn !== false} fallback={<Chip tone={props.login.id === "default" ? undefined : "error"}>Not signed in</Chip>}>
      <Show when={s().state === "limited"}>
        <Chip tone="warn" title={WINDOWS[(s() as { window?: string }).window ?? ""] ?? "Usage limit"}>Limited until {new Date((s() as { until: number }).until).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</Chip>
      </Show>
      <Show when={s().state === "auth"}>
        <Chip tone="error" title={(s() as { message?: string }).message}>Sign in again</Chip>
      </Show>
      <Show when={s().state === "ready"}>{props.login.enabled ? <Chip tone="success">Ready</Chip> : <Chip>Off</Chip>}</Show>
    </Show>
  );
}

const Dot = (props: { tone: ChipTone }) => <i class={`accounts-tab-dot${props.tone ? ` accounts-tab-dot-${props.tone}` : ""}`} aria-hidden="true" />;

/** Today's intervals, all overridable in tests so a polling step is proven in milliseconds (defaults are today's). */
export interface AccountsTiming {
  /** OpenAI's sign-in poll while a code/browser/finishing step waits (old OpenAiAccount POLL_MS = 2000). */
  pollMs: number;
  /** After a finished OpenAI sign-in, how often its usage reading is read again (old USAGE_TRY_MS = 2500). */
  usageTryMs: number;
  /** How many usage tries after a finished sign-in (old USAGE_TRIES = 6). */
  usageTries: number;
  /** Antigravity's follow-up read while the server says a check runs (CHECK_REREAD_MS = 2000). */
  antiRereadMs: number;
  /** How long a revealed key stays shown (REVEAL_MS = 30 000). */
  revealMs: number;
  /** How long "Copied" stays on a revealed key (2000). */
  copyMs: number;
  /** Fireworks' check line poll while a check runs (2000) and while idle (30 000). */
  fireworksPollMs: number;
  fireworksIdleMs: number;
}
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

/** The Fireworks check line's state in the live factory (today: createFireworksStatus's signals, read over the screen's transport). */
export interface FireworksUi {
  status: FireworksCheckStatus | undefined;
  loadError: string | null;
  askError: string | null;
  /** When this visit began waiting for the saved key's first check (awaitingFirstCheck's window). */
  due: number;
}

export interface AccountsState {
  /** The part open now (one at a time, as today's tabs); null: all closed. */
  openPart: () => AccountPart | null;
  setOpen(part: AccountPart | null): void;
  /** The part a link asked for (opened and scrolled into view). */
  request(part: AccountPart | null): void;
  /** The part to scroll into view once drawn (the component's DOM effect reads and clears it). */
  scrollTo: () => AccountPart | null;
  clearScroll(): void;
  /** Per-item state reset: switching/leaving/closing clears temporary flows' UI, shown keys and errors. */
  reset(): void;
  /** A fresh read of a part's own endpoints (the component's mesh follows call it through the form). */
  invalidate(scope: "claude" | "keys" | "openai" | "antigravity"): void;
  /** The live state (tests set it to draw a state). */
  live: AccountsLive;
  cliFact: FactBinding;
  /** Read the Claude Code CLI line again (the component calls it when accountSetup's claude.program changes). */
  reloadCli(): void;
  /** The row actions the editor draws, by their target (R1's named states open a confirm through them). */
  bindings: {
    login(id: string, pooled: boolean, opts?: { signInAgain?: boolean }): { clear: ActionBinding; remove: ActionBinding; signInAgain: ActionBinding; ret: ActionBinding };
    key(provider: string): { remove: ActionBinding; test: ActionBinding };
    takeBack(id: string): ActionBinding;
    addLogin: ActionBinding;
    openaiSignIn: ActionBinding;
    openaiSignOut: ActionBinding;
    antiCheck: ActionBinding;
  };
  /** Close every confirm and clear every action error this factory made (a visit's end / a named state's start). */
  clearConfirms(): void;
  /** The key row's reveal/copy toggles (what the row's Show, Copy and Hide buttons run). */
  keyRow: { show(provider: string): Promise<void>; copy(provider: string): Promise<void>; hide(provider: string): void };
  /** Cancel the sign-ins in progress (the sign-in panels' Cancel buttons and closing Settings, ACC-054). */
  cancelClaude(): Promise<void>;
  cancelOpenai(): Promise<void>;
  /** Closing Settings: cancels a sign-in still waiting for its code, then resets the factory (ACC-054). */
  closeVisit(): Promise<void>;
  /** Test/R1 hooks: the UI signals a state sets. */
  ui: {
    claudeFlow: ReturnType<typeof createSignal<ClaudeLoginFlowState | null>>;
    claudeCode: ReturnType<typeof createSignal<string>>;
    claudeCopied: ReturnType<typeof createSignal<boolean>>;
    claudeBusy: ReturnType<typeof createSignal<boolean>>;
    flowTarget: ReturnType<typeof createSignal<string | null>>;
    openaiFlow: ReturnType<typeof createSignal<OpenAiLoginFlow | null>>;
    openaiAnswer: ReturnType<typeof createSignal<string>>;
    openaiCopied: ReturnType<typeof createSignal<boolean>>;
    openaiAnswering: ReturnType<typeof createSignal<boolean>>;
    usage: ReturnType<typeof createSignal<UsageProvider | undefined>>;
    keyShown: ReturnType<typeof createSignal<Record<string, string | null>>>;
    keyRefused: ReturnType<typeof createSignal<Record<string, string | null>>>;
    keyError: ReturnType<typeof createSignal<Record<string, string | null>>>;
    keyBusy: ReturnType<typeof createSignal<Record<string, string | null>>>;
    keyReplacing: ReturnType<typeof createSignal<Record<string, boolean>>>;
    keyCopied: ReturnType<typeof createSignal<Record<string, boolean>>>;
    keyCopyFailed: ReturnType<typeof createSignal<Record<string, string | null>>>;
    antiBusy: ReturnType<typeof createSignal<boolean>>;
    antiError: ReturnType<typeof createSignal<string | null>>;
    actionError: ReturnType<typeof createSignal<string | null>>;
    fireworks: ReturnType<typeof createSignal<FireworksUi>>;
    /** The login whose rename box is open, by id (R1's named state opens it; the row's own press sets it). */
    renaming: ReturnType<typeof createSignal<string | null>>;
    /** R1 fixture override for the Claude Code CLI fact line (null: the real read speaks). */
    cli: ReturnType<typeof createSignal<{ loading: boolean; text: string | null; error: string | null } | null>>;
    now: ReturnType<typeof createSignal<number>>;
    open: ReturnType<typeof createSignal<AccountPart | null>>;
    scroll: ReturnType<typeof createSignal<AccountPart | null>>;
  };
}

export interface AccountsScreen {
  editors: Record<string, EditorDraw<any>>;
  actions: Record<string, ActionBinding>;
  facts: Record<string, FactBinding>;
  state: AccountsState;
}

export interface AccountsOverrides {
  actions?: Record<string, ActionBinding>;
  facts?: Record<string, FactBinding>;
  /** Test hooks: shorter intervals, a stand-in model-list reload. */
  timing?: Partial<AccountsTiming>;
  reloadModels?: () => Promise<unknown>;
}

/** The screen's live factory: editors, actions, facts and state over the screen's one form and transport. */
export function createAccountsScreen(forms: readonly FormBinding<any>[], t: Transport, cells: Cells, live: AccountsLive, o: AccountsOverrides = {}): AccountsScreen {
  const form = forms[0]!;
  const field = (id: keyof typeof ACCOUNTS) => form.field(id as never) as never;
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
  const [claudeBusy, setClaudeBusy] = createSignal(false);
  const [usage, setUsage] = createSignal<UsageProvider | undefined>(undefined);
  const busy = () => live.busy.get();
  const setBusy = (on: boolean) => live.busy.set(on);
  /** Every login control is disabled while an action runs (ACC-014): the factory's own actions set busy, and a
      form-driven login change (Use, Rename, order, keeper, pin) is a form save. */
  const claudeBusyNow = (): boolean => busy() || form.saving();
  /** One maker per declared action, with a running action not also natively disabled (Kit 119: aria-disabled only). */
  const makeAction = (decl: Action, run: ActionRun, opts: ActionOptions = {}): ActionBinding => {
    let b!: ActionBinding;
    const base = opts.disabled;
    b = createAction(decl, run, t, cells, { ...opts, disabled: () => (b?.running() ? null : (base?.() ?? null)) });
    return b;
  };

  // ---- timers: every one the factory sets is cleared on a part switch (where today's row unmounted) or visit end ----
  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  const clearTimer = (key: string): void => {
    const id = timers.get(key);
    if (id !== undefined) clearTimeout(id);
    timers.delete(key);
  };
  const arm = (key: string, ms: number, fn: () => void): void => {
    clearTimer(key);
    if (typeof setTimeout !== "function") return;
    const id = setTimeout(() => {
      timers.delete(key);
      fn();
    }, ms);
    timers.set(key, id);
  };
  const clearAllTimers = (): void => {
    for (const id of timers.values()) clearTimeout(id);
    timers.clear();
  };

  // ---- the Claude Code CLI line: read when the Claude part first opens (old ClaudeCliStatusLine was mounted then) ----
  let cliHandle: FactHandle | null = null;
  const cliDecl = ACCOUNTS["accounts.claude-cli"];
  const ensureCli = (): void => {
    if (cliHandle || o.facts?.["accounts.claude-cli"]) return;
    cliHandle = createFact(cliDecl, async (tr) => {
      const s = await readRoute<{ version?: string; models?: number; error?: string }>(tr, "/api/settings/claude-status");
      if (s.error) return `Claude Code CLI: ${s.error}`;
      const count = s.models ?? 0;
      return count > 0
        ? `Claude Code CLI ${s.version} · ${count} ${count === 1 ? "model" : "models"} in the picker.`
        : `Claude Code CLI ${s.version} found, but no models are registered yet — start a session, or restart the server.`;
    }, t, cells, { failed: "Claude Code CLI: couldn't check." });
  };
  const cliFact: FactBinding =
    o.facts?.["accounts.claude-cli"] ?? {
      decl: cliHandle?.decl ?? cliDecl,
      text: () => cliUi()?.text ?? cliHandle?.text() ?? null,
      loading: () => cliUi()?.loading ?? (cliHandle ? cliHandle.loading() : true),
      error: () => cliUi()?.error ?? cliHandle?.error() ?? null,
    };

  const openedSoFar = () => live.opened.get();
  const markOpened = (part: AccountPart) => {
    if (!openedSoFar().has(part)) {
      const next = new Set([...openedSoFar(), part]);
      live.opened.set(next);
      void form.load();
    }
  };

  // ---- side effects the live factory keeps in step (the old sections' reactive effects, driven by the routes) ----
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
  let usageAsked = false;
  let antiSectionRead = false;
  let fireworksAsked = false;
  const firstChecked = new Set<string>();
  const [otherPicked] = createSignal("");

  const readUsage = async (): Promise<UsageProvider | undefined> => {
    const res = await route<{ providers?: UsageProvider[] }>(t, "/api/insights/usage");
    if (!res.ok) return undefined;
    return res.body.providers?.find((p) => p.id === "openai");
  };
  const followUsage = (left = tm.usageTries): void => {
    arm("usage-follow", tm.usageTryMs, async () => {
      const p = await readUsage();
      if (p) setUsage(p);
      if (left > 1 && (!p || (p as { state?: string }).state === "nologin")) followUsage(left - 1);
    });
  };

  const rereadOpenai = async (): Promise<void> => {
    const res = await route<OpenAiAccountInfo>(t, OPENAI);
    if (res.ok) live.openai.set(res.body);
  };
  const settleOpenAi = (next: OpenAiLoginFlow | null): void => {
    setOpenaiFlow(next);
    if (flowOpen(next)) {
      scheduleOpenAiPoll();
      return;
    }
    clearTimer("openai-poll");
    void rereadOpenai();
    if (next?.state === "done") {
      setOpenaiAnswer("");
      void reloadModels();
      void readAccountSetup();
      followUsage();
    }
  };
  const pollOpenAi = async (f: OpenAiLoginFlow): Promise<void> => {
    const res = await route<OpenAiLoginFlow | null>(t, `${OPENAI}/login`);
    if (openaiFlow() !== f || openaiAnswering()) return;
    if (!res.ok) {
      // Old catch: the same step again, so the effect schedules the next poll.
      setOpenaiFlow({ ...f });
      scheduleOpenAiPoll();
      return;
    }
    const next = res.body;
    if (!next) {
      settleOpenAi({ state: "failed", error: "The sign-in ended." });
      return;
    }
    if (next.state === "browser" && f.state === "browser") {
      const was = (f as { error?: string }).error;
      const has = (next as { error?: string }).error;
      setOpenaiFlow({ ...next, ...(was && !has ? { error: was } : {}) });
      scheduleOpenAiPoll();
      return;
    }
    if (next.state === f.state) {
      setOpenaiFlow({ ...next });
      scheduleOpenAiPoll();
      return;
    }
    settleOpenAi(next);
  };
  function scheduleOpenAiPoll(): void {
    clearTimer("openai-poll");
    const f = openaiFlow();
    if (!f || openaiAnswering() || (f.state !== "code" && f.state !== "browser" && f.state !== "finishing")) return;
    arm("openai-poll", tm.pollMs, () => void pollOpenAi(f));
  }

  const readAntiOnce = async (): Promise<void> => {
    const res = await route<AntigravityInfo>(t, ANTI);
    if (res.ok) live.anti.set(res.body);
    scheduleAnti();
  };
  function scheduleAnti(): void {
    clearTimer("anti");
    if (open() !== "antigravity") return;
    const b = checkButton(live.anti.get() ?? undefined, antiBusy());
    if (b.rereadInMs === null) return;
    arm("anti", tm.antiRereadMs, () => void readAntiOnce());
  }

  const readFireworks = async (): Promise<void> => {
    const res = await route<FireworksCheckStatus>(t, "/api/settings/models/check/fireworks");
    if (!res.ok) {
      setFireworks((f) => ({ ...f, loadError: res.message }));
      return;
    }
    const prev = fireworks().status;
    const next = res.body;
    const findings = (x: FireworksCheckStatus | undefined) => (x ? JSON.stringify([x.hasKey, x.checkedAt, x.models.map((m) => [m.ref, m.state])]) : "");
    const changed = findings(next) !== findings(prev);
    setFireworks((f) => ({ ...f, status: next, loadError: null, askError: null }));
    if (changed) void reloadModels();
    setNow(Date.now());
  };
  const fwChecking = (): boolean => {
    const f = fireworks();
    const starting = awaitingFirstCheck(f.status) && Date.now() - f.due < CHECK_START_MS;
    return !!f.status?.checking || starting;
  };
  function scheduleFireworks(): void {
    clearTimer("fireworks");
    if (open() !== "fireworks") return;
    if (!live.keys.get()) return;
    arm("fireworks", fwChecking() ? tm.fireworksPollMs : tm.fireworksIdleMs, () => void readFireworks().finally(scheduleFireworks));
  }
  const keyChangedFireworks = (): void => {
    setFireworks((f) => ({ ...f, due: Date.now(), askError: null }));
    void readFireworks().finally(scheduleFireworks);
  };

  /** A key in use that was never checked is checked once when its row opens (old KeyRow onMount, ACC-073). */
  const maybeFirstOpenKey = (provider: string): void => {
    const part = open();
    if (!part) return;
    const row = live.keys.get()?.rows.find((r) => r.provider === provider);
    if (!row) return;
    const key = `${part}:${provider}`;
    if (firstChecked.has(key)) return;
    firstChecked.add(key);
    if (!(row.checkable && row.source !== "none" && !row.lastCheck && !row.command)) return;
    void keyActionFor(provider).test.press(async () => false);
  };

  /** Adopt a sign-in another tab started, read usage once, read Antigravity's section once, and schedule the polls. */
  function refreshSideEffects(): void {
    const oaFlow = live.openai.get()?.flow;
    if (oaFlow && flowOpen(oaFlow) && !openaiFlow()) setOpenaiFlow(oaFlow);
    if (openedSoFar().has("claude")) ensureCli();
    if (open() === "openai" && openedSoFar().has("openai") && !usageAsked) {
      usageAsked = true;
      void readUsage().then((p) => {
        if (p) setUsage(p);
      });
    }
    if (open() === "antigravity" && openedSoFar().has("antigravity") && live.anti.get()?.enabled && !antiSectionRead) {
      antiSectionRead = true;
      void readAntiOnce();
    }
    const provider = open() ? PART_PROVIDER[open()!] : null;
    if (provider && live.keys.get()) maybeFirstOpenKey(provider);
    if (open() === "fireworks" && live.keys.get()?.rows.some((r) => r.provider === "fireworks") && !fireworksAsked) {
      fireworksAsked = true;
      void readFireworks().finally(scheduleFireworks);
    } else scheduleFireworks();
    scheduleOpenAiPoll();
    scheduleAnti();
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
    if (provider === "fireworks") keyChangedFireworks();
    void reloadModels();
    void readAccountSetup();
  };
  live.keySaveFailed = (provider, kind, message) => {
    if (kind === "refused") setKeyRefused((s) => ({ ...s, [provider]: sentence(message) }));
    else setKeyError((s) => ({ ...s, [provider]: sentence(message) }));
    setNow(Date.now());
    // The row's own refused/error line says it; the kit box's failed line is cleared after the form records it.
    arm(`key-clear:${provider}`, 0, () => clearFormSaveError(form));
  };
  const keyRow = {
    async show(provider: string): Promise<void> {
      setKeyBusy((s) => ({ ...s, [provider]: "show" }));
      setKeyError((s) => ({ ...s, [provider]: null }));
      setKeyCopyFailed((s) => ({ ...s, [provider]: null }));
      try {
        const res = await route<{ key: string }>(t, keyUrl(provider, "/reveal"), { method: "POST" });
        if (!res.ok) throw new Error(res.message);
        setKeyShown((s) => ({ ...s, [provider]: res.body.key }));
        arm(`reveal:${provider}`, tm.revealMs, () => setKeyShown((s) => ({ ...s, [provider]: null })));
      } catch (e) {
        setKeyError((s) => ({ ...s, [provider]: sentence(e instanceof Error ? e.message : String(e)) }));
      } finally {
        setKeyBusy((s) => ({ ...s, [provider]: null }));
        setNow(Date.now());
      }
    },
    async copy(provider: string): Promise<void> {
      const key = keyShown()[provider] ?? null;
      if (!key) return;
      try {
        await navigator.clipboard.writeText(key);
        setKeyCopyFailed((s) => ({ ...s, [provider]: null }));
        setKeyCopied((s) => ({ ...s, [provider]: true }));
        arm(`copy:${provider}`, tm.copyMs, () => setKeyCopied((s) => ({ ...s, [provider]: false })));
      } catch {
        setKeyCopyFailed((s) => ({ ...s, [provider]: "Couldn't copy the key. Select it in the field and copy it instead." }));
      }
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
  const setOpenPart = (part: AccountPart | null) => {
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
      firstChecked.clear();
      if (part === "antigravity") antiSectionRead = false;
      if (part === "fireworks") fireworksAsked = false;
    }
    setOpenSignal(part);
    if (part) {
      markOpened(part);
      const f = form.field("accounts.tab" as never) as unknown as { pick(v: string): void };
      f?.pick(part);
      refreshSideEffects();
    } else {
      clearTimer("anti");
      clearTimer("fireworks");
    }
  };
  const request = (part: AccountPart | null) => {
    if (!part) return;
    setOpenPart(part);
    setScroll(part);
  };
  const scrollTarget = () => scroll();

  // The antigravity part is listed only while Experimental's switch is on; an asked/remembered one opens on Claude.
  const antigravityOn = () => live.anti.get()?.enabled === true;
  const parts = () => ACCOUNT_PARTS.filter((p) => p !== "antigravity" || antigravityOn());

  // ---- a failed Claude action: one red line under the lists, the lists read again, the reason kept across the read ----
  const refetchClaude = (): void => {
    live.claude.set(null);
    void form.load();
  };
  const claudeFailure = (message: string): SaveOutcome => {
    setActionError(sentence(message));
    refetchClaude();
    return { status: "skipped", why: "clean" };
  };

  // Per-login action bindings (the confirm question names the login, its pool and its users).
  const loginActions = new Map<string, { clear: ActionBinding; remove: ActionBinding; signInAgain: ActionBinding; ret: ActionBinding }>();
  const loginAction = (id: string, pooled: boolean, opts: { signInAgain?: boolean } = {}) => {
    const key = `${id}:${pooled ? "pool" : "local"}`;
    let set = loginActions.get(key);
    if (!set) {
      const row = (): ClaudeLoginRow | undefined => {
        const c = live.claude.get();
        return [...(c?.logins ?? []), ...((c?.pool?.logins ?? []) as unknown as ClaudeLoginRow[])].find((l) => l.id === id);
      };
      const claudeAnswer = (res: Awaited<ReturnType<typeof route<ClaudeAccountsInfo>>>): SaveOutcome => {
        if (!res.ok) return claudeFailure(res.message);
        const was = live.claude.get();
        live.claude.set(was?.handedOver && !res.body.handedOver ? { ...res.body, handedOver: was.handedOver } : res.body);
        return { status: "saved", notes: [] };
      };
      const clear =
        o.actions?.["accounts.clear-login"] ??
        makeAction(ACCOUNTS["accounts.clear-login"], async (tr) => {
          setActionError(null);
          setBusy(true);
          try {
            return claudeAnswer(await route<ClaudeAccountsInfo>(tr, `/api/claude/accounts/${encodeURIComponent(id)}/clear`, { method: "POST" }));
          } finally {
            setBusy(false);
          }
        }, {
          hidden: () => (row()?.standing.state ?? "ready") === "ready",
          disabled: () => (claudeBusyNow() ? "One action is running." : null),
        });
      const signInAgain =
        o.actions?.["accounts.sign-in-again"] ??
        makeAction(ACCOUNTS["accounts.sign-in-again"], async (tr) => {
          setActionError(null);
          setClaudeCode("");
          setFlowTarget(id);
          setClaudeFlow({ state: "starting" });
          setBusy(true);
          try {
            const res = await route<ClaudeLoginFlowState>(tr, "/api/claude/accounts/flow", { method: "POST", body: { login: id } });
            if (!res.ok) {
              setClaudeFlow({ state: "failed", error: sentence(res.message) });
              refetchClaude();
              return { status: "skipped", why: "clean" };
            }
            setClaudeFlow(res.body);
            refetchClaude();
            return { status: "saved", notes: [] };
          } finally {
            setBusy(false);
          }
        }, { disabled: () => (claudeBusyNow() ? "One action is running." : null) });
      const remove =
        o.actions?.["accounts.remove-login"] ??
        makeAction(ACCOUNTS["accounts.remove-login"], async (tr) => {
          setActionError(null);
          setBusy(true);
          try {
            return claudeAnswer(await route<ClaudeAccountsInfo>(tr, `/api/claude/accounts/${encodeURIComponent(id)}`, { method: "DELETE" }));
          } finally {
            setBusy(false);
          }
        }, {
          question: () => {
            const c = live.claude.get();
            const l = row();
            const usedBy = c?.usedBy?.[id];
            return removeLoginQuestion(l ? nameOf(l) : id, pooled, usedBy);
          },
          disabled: () => (claudeBusyNow() ? "One action is running." : null),
        });
      const ret =
        o.actions?.["accounts.return-login"] ??
        makeAction(ACCOUNTS["accounts.return-login"], async (tr) => {
          setActionError(null);
          setBusy(true);
          try {
            const res = await route<ClaudePoolInfo>(tr, `/api/claude/pool/${encodeURIComponent(id)}/return`, { method: "POST" });
            // Old `act`: pool routes answered only the pool, and the accounts info was read again after.
            const acc = await route<ClaudeAccountsInfo>(tr, "/api/claude/accounts");
            if (acc.ok) {
              const was = live.claude.get();
              live.claude.set(was?.handedOver && !acc.body.handedOver ? { ...acc.body, handedOver: was.handedOver } : acc.body);
            }
            if (!res.ok) return claudeFailure(res.message);
            return { status: "saved", notes: [] };
          } finally {
            setBusy(false);
          }
        }, { disabled: () => (claudeBusyNow() ? "One action is running." : null) });
      set = { clear, remove, signInAgain, ret };
      loginActions.set(key, set);
    }
    return set;
  };

  // Key-row actions, one binding per provider (the confirm question names the provider's row and the mesh sharing).
  const keyActions = new Map<string, { remove: ActionBinding; test: ActionBinding }>();
  const keyActionFor = (provider: string) => {
    let set = keyActions.get(provider);
    if (!set) {
      const row = (): ProviderKeyRow | undefined => live.keys.get()?.rows.find((r) => r.provider === provider);
      const keyFailure = (message: string): SaveOutcome => {
        setKeyError((s) => ({ ...s, [provider]: sentence(message) }));
        setNow(Date.now());
        return { status: "skipped", why: "clean" };
      };
      const keyBusyNow = (): boolean => !!keyBusy()[provider];
      const remove =
        o.actions?.["accounts.remove-key"] ??
        makeAction(ACCOUNTS["accounts.remove-key"], async (tr) => {
          setKeyError((s) => ({ ...s, [provider]: null }));
          setKeyBusy((s) => ({ ...s, [provider]: "remove" }));
          try {
            const res = await route<ProviderKeyWrite>(tr, keyUrl(provider), { method: "DELETE" });
            const was = live.keys.get();
            if (res.ok && was && res.body.row) live.keys.set(withKeyRow(was, res.body.row));
            setNow(Date.now());
            if (!res.ok) return keyFailure(res.message);
            setKeyShown((s) => ({ ...s, [provider]: null }));
            void reloadModels();
            if (provider === "fireworks") keyChangedFireworks();
            void readAccountSetup();
            return { status: "saved", notes: [] };
          } finally {
            setKeyBusy((s) => ({ ...s, [provider]: null }));
          }
        }, {
          question: () => {
            const r = row();
            const info = live.keys.get();
            return removeConfirmText(r ?? { provider, name: provider, envSet: false }, info?.meshSharesLogins === true);
          },
          disabled: () => (keyBusyNow() ? "One action is running." : null),
        });
      const test =
        o.actions?.["accounts.test-key"] ??
        makeAction(ACCOUNTS["accounts.test-key"], async (tr) => {
          setKeyError((s) => ({ ...s, [provider]: null }));
          setKeyBusy((s) => ({ ...s, [provider]: "test" }));
          try {
            const res = await route<ProviderKeyRow>(tr, keyUrl(provider, "/test"), { method: "POST" });
            if (res.ok && live.keys.get()) live.keys.set(withKeyRow(live.keys.get(), res.body));
            setNow(Date.now());
            if (!res.ok) return keyFailure(res.message);
            return { status: "saved", notes: [] };
          } finally {
            setKeyBusy((s) => ({ ...s, [provider]: null }));
          }
        }, {
          disabled: () => {
            if (row()?.command) return "A command key isn't checked.";
            return keyBusyNow() ? "One action is running." : null;
          },
        });
      set = { remove, test };
      keyActions.set(provider, set);
    }
    return set;
  };

  // The remaining declared actions.
  const takeBacks = new Map<string, ActionBinding>();
  const takeBackFor = (id: string) => {
    let b = takeBacks.get(id);
    if (!b) {
      const loginOf = () => (live.claude.get()?.handedOver ?? []).find((l) => l.id === id);
      b =
        o.actions?.["accounts.take-back"] ??
        makeAction(ACCOUNTS["accounts.take-back"], async (tr) => {
          const login = loginOf();
          if (!login || takingBack(login)) return { status: "skipped", why: "clean" };
          const r = movedLoginRow(login);
          announce(`Taking ${r.name} back from ${r.sova}.`);
          const ok = await takeBackLogin(login, async (lid) => {
            const res = await route<TakenBack>(tr, `/api/claude/accounts/${encodeURIComponent(lid)}/take-back`, { method: "POST" });
            if (!res.ok) throw new Error(res.message);
            return res.body;
          });
          if (ok) announce(`${r.name} is back on this computer.`);
          // Old: the take-backs' ended signal read the accounts info again.
          refetchClaude();
          return { status: "skipped", why: "clean" };
        }, { disabled: () => null });
      takeBacks.set(id, b);
    }
    return b;
  };

  const addLogin =
    o.actions?.["accounts.add-login"] ??
    makeAction(ACCOUNTS["accounts.add-login"], async (tr) => {
      setActionError(null);
      const f = claudeFlow();
      if (f && (f.state === "waiting" || f.state === "finishing")) {
        const c = claudeCode().trim();
        if (!c) return { status: "skipped", why: "clean" };
        setClaudeFlow({ state: "finishing" });
        const res = await route<ClaudeLoginFlowState>(tr, "/api/claude/accounts/flow/code", { method: "POST", body: { code: c } });
        if (!res.ok) {
          setClaudeFlow({ state: "failed", error: sentence(res.message) });
          refetchClaude();
          return { status: "skipped", why: "clean" };
        }
        setClaudeFlow(res.body);
        if (res.body.state === "done") {
          setClaudeCode("");
          void readAccountSetup();
        }
        refetchClaude();
        return { status: "saved", notes: [] };
      }
      setClaudeCode("");
      if (!f) setFlowTarget(null);
      setClaudeFlow({ state: "starting" });
      // A failed "Sign In Again" keeps its target; Try Again starts that login's sign-in again.
      const res = await route<ClaudeLoginFlowState>(tr, "/api/claude/accounts/flow", { method: "POST", ...(flowTarget() ? { body: { login: flowTarget() } } : {}) });
      if (!res.ok) {
        setClaudeFlow({ state: "failed", error: sentence(res.message) });
        refetchClaude();
        return { status: "skipped", why: "clean" };
      }
      setClaudeFlow(res.body);
      refetchClaude();
      return { status: "saved", notes: [] };
    }, {
      disabled: () => {
        const f = claudeFlow();
        if (f && (f.state === "waiting" || f.state === "finishing")) {
          if (f.state === "finishing") return "Signing in…";
          return claudeCode().trim() ? null : "Type the code first.";
        }
        if (claudeBusyNow()) return "One action is running.";
        if (live.claude.get()?.error) return "The Claude accounts file can't be read.";
        return null;
      },
    });

  const openaiInfo = () => live.openai.get();
  const openaiSignIn =
    o.actions?.["accounts.openai-sign-in"] ??
    makeAction(ACCOUNTS["accounts.openai-sign-in"], async (tr) => {
      setActionError(null);
      const f = openaiFlow();
      if (f?.state === "browser" && openaiAnswer().trim()) {
        const was = f;
        setOpenaiAnswering(true);
        setOpenaiFlow({ state: "finishing" });
        try {
          const res = await route<OpenAiLoginFlow>(tr, `${OPENAI}/login/answer`, { method: "POST", body: { text: openaiAnswer().trim() } });
          if (!res.ok) {
            // A refused address keeps the step waiting, with the reason under the box.
            if (openaiFlow()) setOpenaiFlow({ ...was, error: sentence(res.message) });
            return { status: "skipped", why: "clean" };
          }
          if (res.body.state === "done") setOpenaiAnswer("");
          if (openaiFlow()) settleOpenAi(res.body);
          return { status: "saved", notes: [] };
        } finally {
          setOpenaiAnswering(false);
        }
      }
      setOpenaiAnswer("");
      setOpenaiFlow({ state: "starting" });
      const res = await route<OpenAiLoginFlow>(tr, `${OPENAI}/login`, { method: "POST" });
      if (!res.ok) {
        settleOpenAi({ state: "failed", error: sentence(res.message) });
        return { status: "skipped", why: "clean" };
      }
      settleOpenAi(res.body);
      return { status: "saved", notes: [] };
    }, {
      disabled: () => {
        const f = openaiFlow();
        if (f?.state === "finishing") return "Signing in…";
        if (f?.state === "browser") {
          if (openaiAnswering()) return "Signing in…";
          return openaiAnswer().trim() ? null : "Paste the address first.";
        }
        return null;
      },
    });

  const openaiSignOut =
    o.actions?.["accounts.openai-sign-out"] ??
    makeAction(ACCOUNTS["accounts.openai-sign-out"], async (tr) => {
      setActionError(null);
      const res = await route<OpenAiAccountInfo>(tr, OPENAI, { method: "DELETE" });
      if (!res.ok) {
        void rereadOpenai();
        return { status: res.outcome, message: sentence(res.message), partial: false };
      }
      live.openai.set(res.body);
      setOpenaiFlow(null);
      void reloadModels();
      void readAccountSetup();
      return { status: "saved", notes: [] };
    }, { question: () => signOutText(openaiInfo() ?? { signedIn: false, codexAppSignedIn: false, meshSharesLogins: false, apiKeysOnly: false, flow: null }) });

  const antiCheck =
    o.actions?.["accounts.antigravity-check"] ??
    makeAction(ACCOUNTS["accounts.antigravity-check"], async (tr) => {
      setAntiBusy(true);
      setAntiError(null);
      try {
        const res = await route<AntigravityInfo>(tr, `${ANTI}/check`, { method: "POST" });
        if (!res.ok) {
          setAntiError(sentence(res.message));
          scheduleAnti();
          return { status: "skipped", why: "clean" };
        }
        live.anti.set(res.body);
        void reloadModels();
        scheduleAnti();
        return { status: "saved", notes: [] };
      } finally {
        setAntiBusy(false);
        scheduleAnti();
      }
    }, {
      disabled: () => (checkButton(live.anti.get() ?? undefined, antiBusy()).checking ? "Checking…" : null),
    });

  const actions: Record<string, ActionBinding> = {
    "accounts.add-login": addLogin,
    "accounts.openai-sign-in": openaiSignIn,
    "accounts.openai-sign-out": openaiSignOut,
    "accounts.antigravity-check": antiCheck,
  };

  const facts: Record<string, FactBinding> = { "accounts.claude-cli": cliFact, ...(o.facts ?? {}) };

  // ---------------------------------------------------------------------------------------------------------------
  // The editor: the eight parts, drawn in today's order.
  // ---------------------------------------------------------------------------------------------------------------

  let ep: EditorProps<any> | null = null;
  const partSpecCache = new Map<string, PartSpec<any, any>>();
  const partOf = (props: EditorProps<any> | null, id: string, key: string, spec: Omit<PartSpec<any, any>, "key">): PartBinding<any> => {
    const ck = `${id}#${key}`;
    let s = partSpecCache.get(ck);
    if (!s) {
      s = { key, ...spec } as PartSpec<any, any>;
      partSpecCache.set(ck, s);
    }
    return (props ?? ep!).part(id as never, s as never) as PartBinding<any>;
  };

  const openSection = (p: AccountPart): boolean => open() === p;

  const AccountBlock = (p: {
    identity: ClaudeLoginRow["identity"];
    count: number;
    index: number;
    total: number;
    usage?: string;
    onMove: (by: -1 | 1) => void;
    children: JSX.Element;
  }): JSX.Element => {
    const title = () => p.identity?.email ?? "Unknown account";
    const factsLine = () => [p.identity?.orgName, p.identity?.planLabel, sharedQuotaText(p.count)].filter(Boolean).join(" · ");
    return (
      <li class="accounts-account">
        <div class="accounts-account-head">
          <div class="accounts-login-text" data-item="accounts.pool-order#account">
            <span class="accounts-account-name">{title()}</span>
            <Show when={factsLine()}>
              <span class="accounts-login-fact">{factsLine()}</span>
            </Show>
            <Show when={p.usage}>{(u) => <span class="accounts-login-fact text-num">{u()}</span>}</Show>
          </div>
          <Show when={p.total > 1}>
            <span class="accounts-login-actions" data-item="accounts.pool-order#order">
              <button type="button" class="button button-sm button-ghost" aria-label={`Move ${title()} up`} disabled={claudeBusyNow() || p.index === 0} onClick={() => p.onMove(-1)}>
                Up
              </button>
              <button type="button" class="button button-sm button-ghost" aria-label={`Move ${title()} down`} disabled={claudeBusyNow() || p.index === p.total - 1} onClick={() => p.onMove(1)}>
                Down
              </button>
            </span>
          </Show>
        </div>
        <ol class="accounts-account-logins">{p.children}</ol>
      </li>
    );
  };

  const LoginRow = (props: {
    l: ClaudeLoginRow;
    groupLogins: ClaudeLoginRow[];
    pooled: boolean;
    index: number;
    count: number;
    onMove: (by: -1 | 1) => void;
    onOrder: (ids: string[]) => void;
  }): JSX.Element => {
    let renameButton: HTMLButtonElement | undefined;
    const l = props.l;
    const naming = () => renaming() === l.id;
    const setNaming = (on: boolean) => setRenaming(on ? l.id : null);
    const name = () => loginName(loginFacts(l), props.groupLogins.map(loginFacts));
    const called = () => (l.identity?.email ? `${name()} of ${l.identity.email}` : name());
    const acts = () => loginAction(l.id, props.pooled);
    const usedBy = () => live.claude.get()?.usedBy?.[l.id];
    const poolLogin = (): ClaudePoolLogin | undefined => live.claude.get()?.pool?.logins.find((p) => p.id === l.id);
    const actsOf = () => (poolLogin() ? poolActions(poolLogin()!) : { returnable: false, pinnable: false, signIn: false, openMesh: false });
    const where = () => (poolLogin() ? holderChip(poolLogin()!, live.claude.get()?.pool?.self ?? "") : null);
    const usePart = () => partOf(ep, "accounts.claude-logins", `use:${l.id}`, {
      label: `Use ${called()}`,
      kind: "switch",
      read: (whole: ClaudeLoginRow[] | undefined) => (whole ?? []).find((r) => r.id === l.id)?.enabled ?? false,
      toValue: (whole: ClaudeLoginRow[] | undefined, v: boolean) => (whole ?? []).map((r) => (r.id === l.id ? { ...r, enabled: v } : r)),
    });

    return (
      <li class="accounts-login" data-login={l.id}>
        <div class="accounts-login-text">
          <Show
            when={naming()}
            fallback={
              <span class="accounts-login-title" data-item="accounts.claude-logins#name">
                <span class="accounts-login-name">{name()}</span>
                <Show when={addedText(l.addedAt)}>{(a) => <span class="accounts-login-fact">{a()}</span>}</Show>
              </span>
            }
          >
            <RenameBox l={l} called={called()} onDone={() => { setNaming(false); queueMicrotask(() => renameButton?.focus()); }} />
          </Show>
          <Show when={factsOf(l) && l.id !== "default"}>
            <span class="accounts-login-fact">{factsOf(l)}</span>
          </Show>
          <Show when={poolLogin() && movingText(poolLogin()!)}>
            {(m) => (
              <span class="accounts-login-fact" data-item="accounts.pool-logins#moving">
                {m()}
              </span>
            )}
          </Show>
          <Show when={usedBy()?.length}>
            <span class="accounts-login-fact" data-item="accounts.claude-logins#used-by">
              Used by: {usedBy()!.join(", ")}
            </span>
          </Show>
          <Show when={l.reservedFor}>
            <span class="accounts-login-fact" data-item="accounts.claude-logins#used-by">
              Reserved for {l.reservedFor!.label}
            </span>
          </Show>
        </div>
        <span class="accounts-login-chips" data-item="accounts.claude-logins#standing">
          <Show when={where()}>{(w) => <Chip tone={w().tone} title={w().title}><span data-item="accounts.pool-logins#where" title={w().title}>{w().text}</span></Chip>}</Show>
          <Standing login={l} />
        </span>
        <div class="accounts-login-actions" data-item="accounts.claude-logins#rename">
          <Show when={!naming()}>
            <button type="button" class="button button-sm button-ghost" data-local="Rename Login" aria-label={`Rename ${called()}`} disabled={claudeBusyNow()} ref={renameButton} onClick={() => setNaming(true)}>
              Rename
            </button>
          </Show>
          <Show when={props.pooled && actsOf().pinnable}>
            <PinSelect l={l} name={name()} />
          </Show>
          <Show when={props.pooled && actsOf().returnable}>
            <ButtonRow action={acts().ret} label="Return" title={`${live.claude.get()?.pool?.devices.find((d) => d.id === poolLogin()?.holder.device)?.label ?? poolLogin()?.holder.device} returns it to the keeper after its current turn.`} />
          </Show>
          <Show when={props.pooled && actsOf().openMesh}>
            <button type="button" class="button button-sm" data-local="Open Mesh" data-item="accounts.pool-logins#open-mesh" title={`The Mesh page, where ${live.claude.get()?.pool?.devices.find((d) => d.id === poolLogin()?.holder.device)?.label ?? poolLogin()?.holder.device}'s Sync logins switch is.`} onClick={() => { closeSettings(); location.hash = "#/mesh"; }}>
              Open Mesh
            </button>
          </Show>
          <Show when={props.pooled && actsOf().signIn}>
            <ButtonRow action={acts().signInAgain} label="Sign In Again" />
          </Show>
          <Show when={props.count > 1}>
            <span data-item="accounts.claude-order#move">
              <button type="button" class="button button-sm button-ghost" aria-label={`Move ${called()} up`} disabled={claudeBusyNow() || props.index === 0} onClick={() => props.onMove(-1)}>
                Up
              </button>
              <button type="button" class="button button-sm button-ghost" aria-label={`Move ${called()} down`} disabled={claudeBusyNow() || props.index === props.count - 1} onClick={() => props.onMove(1)}>
                Down
              </button>
            </span>
          </Show>
          <span data-item="accounts.claude-logins" aria-labelledby={`login-use-title-${l.id}`}>
            <span class="visually-hidden" id={`login-use-title-${l.id}`}>
              Claude Logins
            </span>
            <SwitchRow field={usePart()} copy={{}} />
          </span>
          <Show when={l.standing.state !== "ready"}>
            <ButtonRow action={acts().clear} />
          </Show>
          <Show when={l.id !== "default"}>
            <ButtonRow
              action={acts().remove}
              label="Remove"
              name={`Remove ${called()}`}
              look="destructive"
              confirmCopy={props.pooled ? { confirm: "Remove Login", cancel: "Cancel", parts: { question: "pool-confirm" } } : { confirm: "Remove Login", cancel: "Cancel" }}
              confirmAction={undefined}
            />
          </Show>
        </div>
      </li>
    );
  };

  const RenameBox = (props: { l: ClaudeLoginRow; called: string; onDone: () => void }): JSX.Element => {
    // The rename box edits a per-login label part: Save Name saves the form, Escape or Cancel closes it.
    const part = () => partOf(ep, "accounts.claude-logins", `label:${props.l.id}`, {
      label: `Name of ${props.called}`,
      kind: "text",
      rule: LOGIN_NAME_RULE,
      read: (whole: ClaudeLoginRow[] | undefined) => (whole ?? []).find((r) => r.id === props.l.id)?.label ?? "",
      toValue: (whole: ClaudeLoginRow[] | undefined, v: string) => (whole ?? []).map((r) => (r.id === props.l.id ? { ...r, label: v.trim() || undefined } : r)),
    });
    const submit = () => {
      if (part().problem()) return;
      void form.save().then(() => props.onDone());
    };
    return (
      <div
        class="accounts-rename"
        data-item="accounts.claude-logins#rename"
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.stopPropagation();
            props.onDone();
          } else if (e.key === "Enter") {
            e.preventDefault();
            submit();
          }
        }}
      >
        <div data-item="accounts.claude-logins#rename-keys">
          <TextRow field={part()} copy={{ placeholder: props.called }} />
        </div>
        <span class="button-row">
          <button type="button" class="button button-primary button-sm" disabled={claudeBusyNow() || !!part().problem()} onClick={submit}>
            Save Name
          </button>
          <button type="button" class="button button-ghost button-sm" data-local="Cancel Rename" onClick={props.onDone}>
            Cancel
          </button>
        </span>
      </div>
    );
  };

  const PinSelect = (props: { l: ClaudeLoginRow; name: string }): JSX.Element => {
    const part = () =>
      partOf(ep, "accounts.pool-logins", `pin:${props.l.id}`, {
        label: `Always give ${props.name}${props.l.identity?.email ? ` of ${props.l.identity.email}` : ""} to`,
        kind: "text",
        read: (whole: Record<string, { pin?: string | null }> | undefined) => whole?.[props.l.id]?.pin ?? "",
        toValue: (whole: Record<string, { pin?: string | null }> | undefined, v: string) => ({ ...(whole ?? {}), [props.l.id]: { ...(whole?.[props.l.id] ?? {}), pin: v || null } }),
      });
    const devices = () => live.claude.get()?.pool?.devices ?? [];
    const p = () => ({
      label: `Always give ${props.name} to`,
      hideLabel: true,
      class: "accounts-pin",
      disabled: claudeBusyNow(),
      value: String(part().value() ?? ""),
      onChange: (v: string) => {
        part().input(v);
        void form.save();
      },
    });
    return (
      <span data-item="accounts.pool-logins" aria-labelledby={`pool-pin-title-${props.l.id}`}>
        <span class="visually-hidden" id={`pool-pin-title-${props.l.id}`}>
          Always give to
        </span>
        <Select {...p()}>
          <option value="">No pin</option>
          <For each={devices()}>{(d) => <option value={d.id}>Pin to {d.label}</option>}</For>
        </Select>
      </span>
    );
  };

  /** One provider's API key row (§6 Provider API keys). */
  const KeyRow = (props: { provider: string; title: string; lead?: string; row: ProviderKeyRow | undefined; info: ProviderKeysInfo }): JSX.Element => {
    const info = () => props.info;
    const r = () => live.keys.get()?.rows.find((x) => x.provider === props.provider) ?? props.row;
    const acts = () => keyActionFor(props.provider);
    const chip = () => chipOf(r() ?? { status: "nokey" }, !!keyRefused()[props.provider]);
    const editing = () => !r()?.saved || !!keyReplacing()[props.provider];
    const shown = () => keyShown()[props.provider] ?? null;
    const busy = () => keyBusy()[props.provider] ?? null;
    const keyBusyNow = (): boolean => !!busy() || acts().remove.running() || acts().test.running();
    const keyPart = () =>
      partOf(ep, "accounts.api-keys", props.provider, {
        label: `Paste the ${r()?.name ?? props.provider} key`,
        kind: "text",
        secret: true,
        read: () => "",
        toValue: (whole: Record<string, unknown> | undefined, v: string) => ({ ...(whole ?? {}), [props.provider]: v }),
        inForce: () =>
          r()?.otherSignIn
            ? { value: "", stored: undefined, why: "overridden" as const, from: `${r()!.name} holds a sign-in of another kind on this computer, so no key can be saved over it here.` }
            : undefined,
      });
    const masked = () => shown() ?? (r()!.command ? "A command saved on this computer" : maskKey(r()!.last4));
    const show = () => keyRow.show(props.provider);
    const copy = () => keyRow.copy(props.provider);
    const save = async () => {
      const p = keyPart();
      if (!p.text().trim()) return;
      setKeyBusy((s) => ({ ...s, [props.provider]: "save" }));
      setKeyRefused((s) => ({ ...s, [props.provider]: null }));
      setKeyError((s) => ({ ...s, [props.provider]: null }));
      try {
        // The Save button commits the kit's own secret part through the form (the same save Enter runs).
        const out = await form.save();
        if (out.status === "refused" || out.status === "failed") clearFormSaveError(form);
        setNow(Date.now());
      } finally {
        setKeyBusy((s) => ({ ...s, [props.provider]: null }));
      }
    };
    const hideShown = () => keyRow.hide(props.provider);
    const cancelReplace = () => {
      setKeyReplacing((s) => ({ ...s, [props.provider]: false }));
      keyPart().input("");
      setKeyRefused((s) => ({ ...s, [props.provider]: null }));
      setKeyError((s) => ({ ...s, [props.provider]: null }));
      clearFormSaveError(form);
    };
    // A key in use that was never checked (saved before, or from the environment) is checked once on opening.
    onMount(() => maybeFirstOpenKey(props.provider));
    const fw = () => fireworks();
    const fwChecking = (): boolean => {
      const f = fw();
      const starting = awaitingFirstCheck(f.status) && Date.now() - f.due < CHECK_START_MS;
      return !!f.status?.checking || starting;
    };
    const none = () => warnsNoModels(fw().status) && !fwChecking();
    const modelsCount = () => {
      const list = modelList();
      const pol = modelPolicy();
      if (!list || !pol) return null;
      const mine = list.filter((m) => m.provider === r()?.provider);
      return mine.length ? { n: enabledCount(pol, mine), m: mine.length } : null;
    };

    return (
      <div class="accounts-key" data-testid={`key-row-${props.provider}`}>
        <div class="accounts-key-head">
          <h4 class="accounts-key-title" data-item="accounts.api-keys#chip">
            {props.title}{" "}
            <span data-item={keyRefused()[props.provider] ? "accounts.api-keys#refused" : undefined}>
              <Chip tone={chip().tone}>{chip().text}</Chip>
            </span>
          </h4>
        </div>
        <Show when={props.lead}>{(l) => <p class="field-hint" data-item="accounts.api-keys#billing">{l()}</p>}</Show>
        <Show when={r()?.envName}>
          <p class="field-hint" data-item="accounts.api-keys#in-use">
            Key in use: {sourceText(r()!)}
            {r()!.source === "saved" && r()!.envSet ? `. The saved key wins over ${r()!.envName}.` : ""}
          </p>
        </Show>
        <Show when={r()?.otherSignIn}>
          <p class="field-hint" data-item="accounts.api-keys#other-sign-in">
            {r()!.name} holds a sign-in of another kind on this computer, so no key can be saved over it here.
          </p>
        </Show>
        <Show
          when={editing()}
          fallback={
            <div class="accounts-key-field">
              <div data-item="accounts.api-keys#masked" title={masked()}>
                <TextField
                  {...{
                    label: `${r()!.name} key`,
                    hideLabel: true,
                    inputClass: "input-mono",
                    readOnly: true,
                    value: masked(),
                    onInput: () => {},
                  }}
                />
              </div>
              <span class="button-row" data-item="accounts.api-keys#show">
                <Show when={r()!.saved && !r()!.command && info().revealAllowed}>
                  <Show
                    when={shown()}
                    fallback={
                      <button type="button" class="button button-sm" data-local="Show Key" disabled={keyBusyNow()} onClick={() => void show()}>
                        Show
                      </button>
                    }
                  >
                    <button type="button" class="button button-sm" data-local="Copy Key" onClick={() => void copy()}>
                      {keyCopied()[props.provider] ? "Copied" : "Copy"}
                    </button>
                    <button type="button" class="button button-sm button-ghost" data-local="Hide Key" onClick={hideShown}>
                      Hide
                    </button>
                  </Show>
                </Show>
                <button
                  type="button"
                  class="button button-sm"
                  data-local="Replace Key"
                  data-item="accounts.api-keys#replace"
                  disabled={keyBusyNow()}
                  onClick={() => {
                    hideShown();
                    setKeyReplacing((s) => ({ ...s, [props.provider]: true }));
                  }}
                >
                  Replace
                </button>
                <ButtonRow action={acts().remove} label="Remove" look="destructive" confirmCopy={{ confirm: "Remove Key", cancel: "Cancel" }} />
              </span>
              <Show when={r()!.saved && !r()!.command && !info().revealAllowed}>
                <p class="field-hint" data-item="accounts.api-keys#show-here-only">
                  Keys can only be read back on this computer.
                </p>
              </Show>
            </div>
          }
        >
          <div class="accounts-key-field">
            <div data-item="accounts.api-keys" aria-labelledby={`key-paste-title-${props.provider}`}>
              <span class="visually-hidden" id={`key-paste-title-${props.provider}`}>
                API key
              </span>
              <TextRow field={keyPart()} copy={{ placeholder: "Paste the key" }} />
            </div>
            <span class="button-row" data-item="accounts.api-keys#save">
              <button type="button" class="button button-sm button-primary" disabled={!keyPart().text().trim() || keyBusyNow() || !!r()?.otherSignIn} onClick={() => void save()}>
                {busy() === "save" ? (r()?.checkable ? "Checking…" : "Saving…") : "Save"}
              </button>
              <Show when={keyReplacing()[props.provider]}>
                <button type="button" class="button button-sm button-ghost" data-local="Cancel Replace" data-item="accounts.api-keys#cancel" onClick={cancelReplace}>
                  Cancel
                </button>
              </Show>
            </span>
          </div>
        </Show>
        <Show when={keyRefused()[props.provider]}>
          {(why) => (
            <p class="field-error" data-item="accounts.api-keys#refused">
              {sentence(why())} Nothing was saved; {r()?.saved ? "the saved key stays" : "no key is saved"}.
            </p>
          )}
        </Show>
        <Show when={keyError()[props.provider]}>
          {(e) => (
            <p class="field-error" data-item="accounts.api-keys#action-failed" role="alert">
              {e()}
            </p>
          )}
        </Show>
        <Show when={keyCopyFailed()[props.provider]}>
          {(e) => (
            <p class="field-error" data-item="accounts.api-keys#copy-failed" role="alert">
              {e()}
            </p>
          )}
        </Show>
        <Show when={r()?.checkable && r()?.source !== "none"}>
          <div class="accounts-key-check">
            <p class="field-hint" aria-live="polite" data-item="accounts.test-key#last-check">
              {busy() === "test" ? "Checking…" : r()!.command ? "A command key isn't checked." : lastCheckedText(r()!.lastCheck, now())}
              <Show when={busy() !== "test" && r()!.lastCheck?.result !== "accepted" && r()!.lastCheck?.reason}>{(why) => ` · ${why()}`}</Show>
            </p>
            <ButtonRow action={acts().test} />
          </div>
        </Show>
        <Show when={r()?.provider === FIREWORKS_PROVIDER && r()?.source !== "none" && (r()!.command || fw().status?.hasKey || fw().loadError)}>
          <div class="fireworks-findings">
            <Show when={none()}>
              <div data-item="accounts.test-key#fireworks-none">
                <Banner
                  tone="warn"
                  title="This key can use no Fireworks models."
                  body={`Fireworks accepts the key but refused every model Sova checked. ${settingsPath("models")} lists each one with the reason.`}
                  action={
                    <button type="button" class="button button-sm" data-local="Open Models" onClick={() => openSettings("models")}>
                      Open Models
                    </button>
                  }
                />
              </div>
            </Show>
            <p class="field-hint" aria-live="polite" data-item="accounts.test-key#fireworks-check">
              <Show when={!r()!.command} fallback={COMMAND_KEY_LINE}>
                <Show when={fw().status || !fw().loadError} fallback={<>Couldn't load Fireworks' last check: {sentence(fw().loadError ?? "")}</>}>
                  <Show when={!fw().askError} fallback={<>Couldn't check: {sentence(fw().askError ?? "")}</>}>
                    {fw().status ? fireworksLine(fw().status, now(), fwChecking()) : ""}
                  </Show>
                </Show>
              </Show>{" "}
              <Show when={!r()!.command && !fw().status && fw().loadError}>
                <button type="button" class="button-link" data-local="Try Again" onClick={() => void readFireworks().finally(scheduleFireworks)}>
                  Try Again
                </button>{" "}
              </Show>
              <Show when={!none()}>
                <button type="button" class="button-link" data-local="Open Models" onClick={() => openSettings("models")}>
                  Open Models
                </button>
              </Show>
            </p>
            <Show when={fw().status?.usOnly}>
              <p class="field-hint" data-item="accounts.test-key#fireworks-us">
                This account uses US-hosted models only.
              </p>
            </Show>
          </div>
        </Show>
        <Show when={info().meshSharesLogins}>
          <p class="field-hint" data-item="accounts.api-keys#shared">
            Shared with the computers in your mesh that get logins.{" "}
            <button type="button" class="button-link" data-local="Mesh settings" onClick={() => openSettings("mesh")}>
              Mesh settings
            </button>
          </p>
        </Show>
        <Show when={r() && !r()!.providerEnabled}>
          <p class="field-hint" data-item="accounts.api-keys#provider-off">
            {r()!.name} is switched off in {settingsPath("models")}, so its models aren't offered.{" "}
            <button type="button" class="button-link" data-local="Open Models" onClick={() => openSettings("models")}>
              Open Models
            </button>
            <Show when={modelsCount()}>{(c) => <span> · Models Policy · {c().n} of {c().m} enabled</span>}</Show>
          </p>
        </Show>
      </div>
    );
  };

  const editor: EditorDraw<any> = (props: EditorProps<any>) => {
    ep = props;
    const fields = props.fields as Record<string, { value(): any; pick(v: any): void }>;
    const claude = () => live.claude.get();
    const pool = () => claude()?.pool;
    const info = () => live.keys.get();
    const oa = () => live.openai.get();
    const anti = () => live.anti.get();
    const localLogins = () => {
      const c = claude();
      const rows = (c?.logins ?? []).filter((l) => l.id !== "default");
      return c?.pool ? rows.filter((l) => l.reservedFor && !c.pool!.logins.some((p) => p.id === l.id)) : rows;
    };
    const own = () => claude()?.logins.find((l) => l.id === "default");
    const ownOut = () => own()?.signedIn === false && (accountSetup()?.claude.signedIn === false || !!pool()?.logins.length || localLogins().some((l) => l.signedIn && !l.reservedFor));
    const ownShares = () => {
      const uuid = own()?.identity?.accountUuid;
      if (!uuid) return null;
      const others = pool()?.logins ?? localLogins();
      return others.some((l) => l.identity?.accountUuid === uuid) ? (own()!.identity?.email ?? null) : null;
    };
    const mark = (t: string): { "data-item": string } => ({ "data-item": t });
    const tabRow = (p: AccountPart): { tone: ChipTone; words: string } => {
      if (p === "antigravity") {
        const c = antigravityChip(anti()?.status);
        return { tone: c.tone === "info" ? undefined : c.tone, words: c.text };
      }
      return tabMark(p as AccountTab, info() ?? undefined);
    };
    const choose = (p: AccountPart) => setOpenPart(open() === p ? null : p);
    const keeperProps = () => ({
      id: "accounts-keeper",
      label: "Keeper",
      hideLabel: true,
      class: "accounts-keeper-field",
      value: String(fields["accounts.pool-keeper"]?.value() ?? ""),
      disabled: claudeBusyNow(),
      onChange: (v: string) => fields["accounts.pool-keeper"]?.pick(v || null),
    });

    const Summary = (p: { part: AccountPart }): JSX.Element => {
      const m = () => tabRow(p.part);
      const isOpen = () => openSection(p.part);
      return (
        <summary
          class="accounts-part-summary"
          onClick={(e) => {
            e.preventDefault();
            choose(p.part);
          }}
        >
          <span class="accounts-part-twisty" aria-hidden="true">{isOpen() ? "▾" : "▸"}</span>
          <span class="accounts-part-name">{ACCOUNT_TAB_LABELS[p.part]}</span>
          <span class="accounts-part-mark" data-item="accounts.tab#marks" aria-label={m().words ? `${ACCOUNT_TAB_LABELS[p.part]}: ${m().words}` : ACCOUNT_TAB_LABELS[p.part]}>
            <Dot tone={m().tone} />
            <span>{m().words}</span>
          </span>
        </summary>
      );
    };

    const Part = (p: { part: AccountPart; children: JSX.Element }): JSX.Element => (
      <details class="disc boxed accounts-part" data-part={p.part} open={openSection(p.part)}>
        <Summary part={p.part} />
        <div class="disc-body" hidden={!openSection(p.part)}>
          <Show when={openSection(p.part)}>{p.children}</Show>
        </div>
      </details>
    );

    const tabF = (): FieldBinding<string> => props.fields["accounts.tab"] as FieldBinding<string>;
    const tabAtOnce = () => {
      const at = tabF().atOnce();
      return at?.state === "failed" ? sentence(at.failure.message) : null;
    };
    return (
      <div
        class="accounts-panel"
        data-item="accounts.tab"
        data-testid="accounts-panel"
        aria-labelledby="accounts-tab-label"
        aria-busy={!tabF().form.loaded() && tabF().form.loadError() === null ? "true" : undefined}
        aria-describedby={tabF().dirty() ? "accounts-tab-changed" : undefined}
      >
        <span class="visually-hidden" id="accounts-tab-label">
          Provider
        </span>
        <Show when={tabF().dirty()}>
          <span class="visually-hidden" id="accounts-tab-changed">
            Changed
          </span>
        </Show>
        <Show when={tabAtOnce()}>
          {(m) => (
            <span class="field-error row-failed" role="alert" data-item="accounts.tab#failed">
              {m()}
            </span>
          )}
        </Show>
        <div class="accounts-parts" data-item="accounts.tab#keys">
          <div data-item="accounts.tab#opens" class="visually-hidden">
            Opens on the part a link asked for, else the part last open in this browser, else Claude.
          </div>
          <div data-item="accounts.tab#phone" class="visually-hidden">
            The provider parts stack vertically at phone width.
          </div>
          <div data-item="accounts.tab#kept-alive" class="visually-hidden">
            A sign-in section stays alive once opened; a shown key hides when its part closes.
          </div>

          <Part part="claude">
            <Show when={claude()}>
              {/* ACC-010 / ACC-009: the Claude part's intro (pool intro while the mesh is on). */}
              <Show
                when={pool()}
                fallback={
                  <div data-item="accounts.claude-logins#intro">
                    <h4 class="settings-type-title">Claude Logins</h4>
                    <p class="field-hint">
                      Every Claude process on <strong>{claude()?.device.label ?? "this device"}</strong> runs on the first ready login in this order. When one hits a usage limit or its sign-in fails, the work moves to the next.
                    </p>
                  </div>
                }
              >
                <p class="field-hint" data-item="accounts.pool-logins#intro">
                  Every device on the mesh shares these logins, one device at a time. A device that needs Claude borrows a free one from the keeper, and gives it back after a usage limit, when you ask, or, on a device other than the keeper, after 30 minutes idle unless a chat there picked it. Claude Code's own login on each device is its last resort.
                </p>
              </Show>
              <Show when={claude()!.error}>
                <p class="field-error" data-item="accounts.claude-logins#unreadable">
                  The Claude accounts file can't be read, so every Claude process uses Claude Code's own login. {claude()!.error}
                </p>
              </Show>
              <div data-item={claudeBusyNow() ? "accounts.claude-logins#busy" : undefined}>
              {/* Pool (§3 Shared logins) */}
              <Show when={pool()}>
                {(pl) => (
                  <>
                    <div class="accounts-keeper" data-item="accounts.pool-keeper">
                      <label class="field-label" for="accounts-keeper">Keeper</label>
                      <Select {...keeperProps()}>
                        <Show when={!pl()!.keeper.id}>
                          <option value="">Choose a device</option>
                        </Show>
                        <For each={pl()!.devices}>
                          {(d) => (
                            <option value={d.id}>
                              {d.label}
                              {d.self ? " (this device)" : d.up ? "" : " (offline)"}
                            </option>
                          )}
                        </For>
                      </Select>
                      <p class="field-hint" data-item="accounts.pool-keeper#about">
                        <Show
                          when={pl().keeper.id && !pl().keeper.up}
                          fallback="Keeps every free login and never runs Claude on them. A device borrows from it when it needs Claude."
                        >
                          {pl().keeper.label} is offline: no device can borrow until it's back. Devices holding a login keep working.
                        </Show>
                      </p>
                    </div>
                    <Show when={keysOnlyNote(pl())}>
                      {(n) => (
                        <div data-item="accounts.pool-logins#keys-only">
                          <Banner tone="info" title={n().title} body={n().body} />
                        </div>
                      )}
                    </Show>
                    <Show when={pl().logins.length > 0} fallback={<p class="field-hint" data-item="accounts.pool-logins#empty">No logins in the pool yet. Add one below: it starts on this device; away from the keeper it goes back when it's idle.</p>}>
                      <ol class="accounts-accounts">
                        <For each={accountGroups(pl().logins, loginFacts)}>
                          {(group, gi) => (
                            <AccountBlock
                              identity={group.logins[0]!.identity}
                              count={group.logins.length}
                              index={gi()}
                              total={accountGroups(pl().logins, loginFacts).length}
                              usage={accountUsage(group.logins, now())}
                              onMove={(by) => {
                                const ids = moveAccount(accountGroups(pl().logins, loginFacts), gi(), by, loginFacts);
                                if (ids) void movePoolOrder(ids);
                              }}
                            >
                              <For each={group.logins}>
                                {(l, li) => (
                                  <LoginRow
                                    l={l as unknown as ClaudeLoginRow}
                                    groupLogins={group.logins as unknown as ClaudeLoginRow[]}
                                    pooled
                                    index={li()}
                                    count={group.logins.length}
                                    onMove={(by) => {
                                      const ids = moveLogin(accountGroups(pl().logins, loginFacts), gi(), li(), by, loginFacts);
                                      if (ids) void movePoolOrder(ids);
                                    }}
                                    onOrder={() => {}}
                                  />
                                )}
                              </For>
                            </AccountBlock>
                          )}
                        </For>
                      </ol>
                    </Show>
                  </>
                )}
              </Show>

              {/* Local logins (mesh off, and reserved ones with the pool on) */}
              <Show when={localLogins().length > 0}>
                <ol class="accounts-accounts">
                  <For each={accountGroups(localLogins(), loginFacts)}>
                    {(group, gi) => (
                      <AccountBlock
                        identity={group.logins[0]!.identity}
                        count={group.logins.length}
                        index={gi()}
                        total={accountGroups(localLogins(), loginFacts).length}
                        onMove={(by) => {
                          const ids = moveAccount(accountGroups(localLogins(), loginFacts), gi(), by, loginFacts);
                          if (ids) void moveLocalOrder(ids);
                        }}
                      >
                        <For each={group.logins}>
                          {(l, li) => (
                            <LoginRow
                              l={l}
                              groupLogins={group.logins}
                              pooled={false}
                              index={li()}
                              count={group.logins.length}
                              onMove={(by) => {
                                const ids = moveLogin(accountGroups(localLogins(), loginFacts), gi(), li(), by, loginFacts);
                                if (ids) void moveLocalOrder(ids);
                              }}
                              onOrder={() => {}}
                            />
                          )}
                        </For>
                      </AccountBlock>
                    )}
                  </For>
                </ol>
              </Show>

              </div>

              {/* This device's own login (ACC-038..040) */}
              <Show when={own()}>
                {(l) => (
                  <div data-item="accounts.claude-order#own-login">
                    <h4 class="accounts-own-title">This device's own login</h4>
                    <ol class="accounts-logins">
                      <li class="accounts-login" data-login="default">
                        <div class="accounts-login-text">
                          <span class="accounts-login-name">{nameOf(l())}</span>
                          <span class="accounts-login-fact">{factsOf(l())}</span>
                          <Show when={ownShares()}>{(email) => <span class="accounts-login-fact">Same account as {email()} above: they share one quota.</span>}</Show>
                          <Show when={claude()?.usedBy?.default?.length}>
                            <span class="accounts-login-fact">Used by: {claude()!.usedBy!.default!.join(", ")}</span>
                          </Show>
                        </div>
                        <Standing login={l()} ownOut={ownOut()} />
                        <div class="accounts-login-actions" data-item="accounts.claude-order" aria-labelledby="own-login-order-title">
                          <span class="visually-hidden" id="own-login-order-title">
                            Login order
                          </span>
                          <SwitchRow
                            field={partOf(props, "accounts.claude-logins", `use:default`, {
                              label: `Use ${nameOf(l())}`,
                              kind: "switch",
                              read: (whole: ClaudeLoginRow[] | undefined) => (whole ?? []).find((r) => r.id === "default")?.enabled ?? true,
                              toValue: (whole: ClaudeLoginRow[] | undefined, v: boolean) => (whole ?? []).map((r) => (r.id === "default" ? { ...r, enabled: v } : r)),
                            })}
                            copy={{}}
                          />
                          <Show when={l().standing.state !== "ready"}>
                            <ButtonRow action={loginAction("default", false).clear} />
                          </Show>
                        </div>
                      </li>
                    </ol>
                  </div>
                )}
              </Show>
              <Show when={claude()?.claudeOwnLoginUnreadable}>
                <p class="field-hint" data-item="accounts.claude-order#keychain">On macOS, add your Claude login under {settingsPath("accounts")} → Claude.</p>
              </Show>
              <Show when={claude()?.reservationsUnreadable}>
                <p class="field-error" role="alert" data-item="accounts.claude-logins#reservations-unreadable">
                  Login reservations on this Sova can't be read right now, so chats here don't run. Fix or remove login-reservations.json.
                </p>
              </Show>
              <Show when={!pool() && (claude()?.elsewhere.length ?? 0) > 0}>
                <p class="field-hint" data-item="accounts.claude-order#other-devices">
                  {claude()!.elsewhere.length} other {claude()!.elsewhere.length === 1 ? "login belongs" : "logins belong"} to another device and {claude()!.elsewhere.length === 1 ? "isn't" : "aren't"} used here.
                </p>
              </Show>
              <Show when={claude()?.handedOver?.length}>
                <div data-item="accounts.take-back#list">
                  <h4 class="accounts-own-title">Logins moved to another Sova</h4>
                  <ul class="accounts-logins">
                    <For each={claude()!.handedOver!}>
                      {(login) => {
                        const row = () => movedLoginRow(login);
                        return (
                          <li class="accounts-login" data-login={login.id} data-item="accounts.take-back" aria-busy={takingBack(login)}>
                            <div class="accounts-login-text">
                              <span class="accounts-login-name">{row().name}</span>
                              <span class="accounts-login-fact">{row().facts}</span>
                              <span class="accounts-login-fact">{row().state}</span>
                              <Show when={takingBack(login)}>
                                <span class="accounts-login-fact">Waiting for {row().sova}. A reply using this login there finishes first, so this can take up to 3 minutes.</span>
                              </Show>
                              <Show when={row().offer && takeBackError(login)}>{(e) => <span class="field-error" role="alert">{sentence(e())}</span>}</Show>
                            </div>
                            <Show when={row().offer}>
                              <div class="accounts-login-actions" data-item="accounts.take-back">
                                <ButtonRow action={takeBackFor(login.id)} label={takingBack(login) ? "Taking Back…" : "Take Back"} />
                              </div>
                            </Show>
                          </li>
                        );
                      }}
                    </For>
                  </ul>
                </div>
              </Show>

              <Show when={actionError() ?? (form.error() ? sentence(form.error()!.message) : null)}>
                {(e) => (
                  <p class="field-error" role="alert" data-item="accounts.claude-logins#action-failed">
                    {e()}
                  </p>
                )}
              </Show>

              {/* Add a login (§5) */}
              <fieldset class="settings-delegate-profile accounts-add">
                <legend class="settings-delegate-legend">{flowTarget() && claudeFlow() ? "Sign a login in again" : "Add a login"}</legend>
                <Show
                  when={claudeFlow()}
                  fallback={
                    <>
                      <p class="field-hint" data-item="accounts.add-login#intro">{addLoginWords(!!pool())}</p>
                      <Show
                        when={accountSetup()?.claude.program === false}
                        fallback={
                          <div data-item="accounts.add-login">
                            <ButtonRow action={addLogin} />
                          </div>
                        }
                      >
                        <div data-item="accounts.add-login#not-installed">
                          <p class="field-hint">{CLAUDE_MISSING} Run this in a terminal:</p>
                          <ClaudeInstallCommand />
                        </div>
                      </Show>
                    </>
                  }
                >
                  {(f) => (
                    <div class="accounts-flow" aria-live="polite">
                      <Show when={f().state === "starting"}>
                        <p class="field-hint" data-item="accounts.add-login#starting">Starting Claude Code's sign-in…</p>
                      </Show>
                      <Show when={f().state === "waiting" || f().state === "finishing"}>
                        <div data-item="accounts.add-login#code">
                          <p class="field-hint">Open this link in any browser, sign in, then paste the code the page shows.</p>
                          <Show when={(f() as { url?: string }).url}>
                            {(url) => (
                              <p class="accounts-flow-url">
                                <a href={url()} target="_blank" rel="noopener noreferrer" class="text-mono">{url()}</a>
                                <button type="button" class="button button-sm button-ghost" data-local="Copy Link" onClick={() => void copyClaudeUrl(url())}>{claudeCopied() ? "Copied" : "Copy Link"}</button>
                              </p>
                            )}
                          </Show>
                          <div data-item="accounts.add-login#code-keys">
                            <TextField
                              {...{
                                label: "Code",
                                inputClass: "input-mono",
                                value: claudeCode(),
                                error: (f() as { error?: string }).error,
                                autocomplete: "off",
                                spellcheck: false,
                                disabled: f().state === "finishing",
                                onInput: setClaudeCode,
                                onKeyDown: (e: KeyboardEvent) => {
                                  if (e.key === "Enter") void addLogin.press(async () => true);
                                },
                              }}
                            />
                          </div>
                          <span class="button-row">
                            <button type="button" class="button button-sm button-ghost" disabled={false} onClick={() => void cancelClaudeFlow()}>Cancel</button>
                            <ButtonRow action={addLogin} label={f().state === "finishing" ? "Signing In…" : "Finish Sign-In"} />
                          </span>
                        </div>
                      </Show>
                      <Show when={f().state === "done"}>
                        <div data-item="accounts.add-login#done">
                          <p class="push-status">
                            <Chip tone="success">{flowTarget() ? "Signed in again" : "Added"}</Chip>
                            <span>{nameOf((f() as Extract<ClaudeLoginFlowState, { state: "done" }>).login)}{factsOf((f() as Extract<ClaudeLoginFlowState, { state: "done" }>).login) ? ` · ${factsOf((f() as Extract<ClaudeLoginFlowState, { state: "done" }>).login)}` : ""}</span>
                          </p>
                          <Show when={(f() as Extract<ClaudeLoginFlowState, { state: "done" }>).sharedAccount}>
                            <p class="field-hint">This account is already here, so the two share usage limits: the new login only helps when the other one's sign-in fails.</p>
                          </Show>
                          <button type="button" class="button button-sm" data-local="Done Claude Sign-In" onClick={() => setClaudeFlow(null)}>Done</button>
                        </div>
                      </Show>
                      <Show when={f().state === "failed"}>
                        <div data-item="accounts.add-login#failed">
                          <p class="field-error">{sentence((f() as { error: string }).error)} Nothing was added.</p>
                          <span class="button-row">
                            <button type="button" class="button button-sm button-ghost" data-local="Close Claude Sign-In" onClick={() => setClaudeFlow(null)}>Close</button>
                            <ButtonRow action={addLogin} label="Try Again" />
                          </span>
                        </div>
                      </Show>
                    </div>
                  )}
                </Show>
              </fieldset>

              {/* The Claude Code CLI line (ACC-045) */}
              <p class="settings-intro" data-item="accounts.claude-cli">
                {cliFact.loading() ? "Checking for the Claude Code CLI…" : cliFact.error() ?? cliFact.text() ?? ""}
              </p>
            </Show>
            <Show when={info()}>
              <KeyRow provider="anthropic" title="Anthropic API key" lead="Pay-as-you-go: billed per token by Anthropic, apart from any Claude subscription." info={info()!} row={undefined} />
            </Show>
          </Part>

          <Part part="openai">
            <div data-item="accounts.openai-sign-in#intro">
              <h4 class="settings-type-title">OpenAI</h4>
              <p class="field-hint">{introText(oa() ?? undefined)}</p>
            </div>
            <Show when={oa()}>
              {(i) => {
                const standing = () => standingOf(i(), usage(), now());
                const note = () => sectionNote(i());
                const facts = () => signedInFacts(i(), usage(), now());
                return (
                  <>
                    <div data-item="accounts.openai" class="accounts-login" data-login="openai">
                      <div class="accounts-login-text">
                        <span class="accounts-login-name">{i().email ?? "ChatGPT subscription"}</span>
                        <Show when={standing() === "signed-in" && facts().length}>
                          <span class="accounts-login-fact">{facts().join(" · ")}</span>
                        </Show>
                        <Show when={note()}>{(n) => <span class="accounts-login-fact">{n()}</span>}</Show>
                      </div>
                      <Chip tone={standing() === "signed-in" ? "success" : standing() === "sign-in-again" ? "error" : undefined}>
                        {standing() === "signed-out" ? "Not signed in" : standing() === "sign-in-again" ? "Sign in again" : "Signed in"}
                      </Chip>
                      <div class="accounts-login-actions">
                        <Show when={!openaiFlow()}>
                          <Show when={standing() !== "signed-in"}>
                            <ButtonRow action={openaiSignIn} />
                          </Show>
                          <Show when={i().signedIn}>
                            <ButtonRow action={openaiSignOut} label="Sign Out" look="destructive" confirmCopy={{ confirm: "Sign Out of OpenAI", cancel: "Cancel" }} />
                          </Show>
                        </Show>
                      </div>
                    </div>
                    <Show when={openaiFlow()}>
                      {(f) => (
                        <fieldset class="settings-delegate-profile accounts-add" data-testid="openai-sign-in">
                          <legend class="settings-delegate-legend">Sign in to OpenAI</legend>
                          <div class="accounts-flow" aria-live="polite">
                            <Show when={f().state === "starting"}>
                              <div data-item="accounts.openai-sign-in#starting">
                                <p class="field-hint">Starting OpenAI's sign-in…</p>
                                <button type="button" class="button button-sm button-ghost" onClick={() => void cancelOpenAiFlow()}>Cancel</button>
                              </div>
                            </Show>
                            <Show when={f().state === "code"}>
                              {(() => {
                                const c = f() as Extract<OpenAiLoginFlow, { state: "code" }>;
                                return (
                                  <div data-item="accounts.openai-sign-in#by-code">
                                    <p class="field-hint">Open this link on any device, sign in, and enter this code.</p>
                                    <p class="accounts-flow-code text-mono" aria-label="Sign-in code">{c.userCode}</p>
                                    <p class="accounts-flow-url">
                                      <a href={c.url} target="_blank" rel="noopener noreferrer" class="text-mono">{c.url}</a>{" "}
                                      <button type="button" class="button button-sm button-ghost" data-local="Copy OpenAI Link" onClick={() => void copyOpenaiUrl(c.url)}>{openaiCopied() ? "Copied" : "Copy Link"}</button>
                                    </p>
                                    <p class="field-hint">We'll finish here once OpenAI accepts the code.</p>
                                    <span class="button-row">
                                      <button type="button" class="button button-sm button-ghost" onClick={() => void cancelOpenAiFlow()}>Cancel</button>
                                    </span>
                                  </div>
                                );
                              })()}
                            </Show>
                            <Show when={f().state === "browser"}>
                              {(() => {
                                const b = f() as Extract<OpenAiLoginFlow, { state: "browser" }>;
                                return (
                                  <div data-item="accounts.openai-sign-in#by-browser">
                                    <Show when={b.refused}><p class="field-hint">{sentence(b.refused ?? "")}</p></Show>
                                    <p class="field-hint">Open this link, sign in, then paste the address the page ends on.</p>
                                    <p class="accounts-flow-url">
                                      <a href={b.url} target="_blank" rel="noopener noreferrer">Open OpenAI's sign-in page</a>{" "}
                                      <button type="button" class="button button-sm button-ghost" data-local="Copy OpenAI Link" onClick={() => void copyOpenaiUrl(b.url)}>{openaiCopied() ? "Copied" : "Copy Link"}</button>
                                    </p>
                                    <div data-item="accounts.openai-sign-in#address-keys">
                                      <TextField
                                        {...{
                                          label: "Address after signing in",
                                          inputClass: "input-mono",
                                          placeholder: "http://localhost:1455/auth/callback?code=…",
                                          value: openaiAnswer(),
                                          error: b.error ? sentence(b.error) : null,
                                          autocomplete: "off",
                                          spellcheck: false,
                                          disabled: openaiAnswering(),
                                          onInput: setOpenaiAnswer,
                                          onKeyDown: (e: KeyboardEvent) => {
                                            if (e.key === "Enter" && openaiAnswer().trim() && !openaiAnswering()) void openaiSignIn.press(async () => true);
                                          },
                                        }}
                                      />
                                    </div>
                                    <span class="button-row">
                                      <button type="button" class="button button-sm button-ghost" onClick={() => void cancelOpenAiFlow()}>Cancel</button>
                                      <ButtonRow action={openaiSignIn} label="Finish Sign-In" />
                                    </span>
                                  </div>
                                );
                              })()}
                            </Show>
                            <Show when={f().state === "finishing"}>
                              <div data-item="accounts.openai-sign-in#done">
                                <p class="field-hint">Signing in…</p>
                                <span class="button-row">
                                  <button type="button" class="button button-sm button-ghost" onClick={() => void cancelOpenAiFlow()}>Cancel</button>
                                </span>
                              </div>
                            </Show>
                            <Show when={f().state === "done"}>
                              <div data-item="accounts.openai-sign-in#done">
                                <p class="push-status">
                                  <Chip tone="success">Signed in</Chip>
                                  <Show when={(f() as Extract<OpenAiLoginFlow, { state: "done" }>).email}>{(e) => <span>{e()}</span>}</Show>
                                </p>
                                <span class="button-row">
                                  <button type="button" class="button button-sm" data-local="Done OpenAI Sign-In" onClick={() => setOpenaiFlow(null)}>Done</button>
                                </span>
                              </div>
                            </Show>
                            <Show when={f().state === "expired"}>
                              <div data-item="accounts.openai-sign-in#expired">
                                <p class="field-error">{EXPIRED_TEXT}</p>
                                <span class="button-row">
                                  <button type="button" class="button button-sm button-ghost" data-local="Close OpenAI Sign-In" onClick={() => setOpenaiFlow(null)}>Close</button>
                                  <ButtonRow action={openaiSignIn} label="Try Again" />
                                </span>
                              </div>
                            </Show>
                            <Show when={f().state === "failed"}>
                              <div data-item="accounts.openai-sign-in#failed">
                                <p class="field-error">{failedText((f() as { error: string }).error)}</p>
                                <span class="button-row">
                                  <button type="button" class="button button-sm button-ghost" data-local="Close OpenAI Sign-In" onClick={() => setOpenaiFlow(null)}>Close</button>
                                  <ButtonRow action={openaiSignIn} label="Try Again" />
                                </span>
                              </div>
                            </Show>
                          </div>
                        </fieldset>
                      )}
                    </Show>
                    <div data-item="accounts.openai-sign-in#other-tab" class="visually-hidden">
                      A sign-in another tab started shows its step here; closing Settings cancels it.
                    </div>
                  </>
                );
              }}
            </Show>
            <Show when={info()}>
              <KeyRow provider="openai" title="OpenAI API key" lead="Pay-as-you-go: billed per token by OpenAI, apart from your ChatGPT subscription." info={info()!} row={undefined} />
            </Show>
          </Part>

          <Part part="antigravity">
            <div data-item="accounts.antigravity#intro">
              <h4 class="settings-type-title">Antigravity</h4>
              <p class="field-hint">{ANTIGRAVITY_INTRO}</p>
            </div>
            <Show when={anti()}>
              {(i) => {
                const chip = () => antigravityChip(i().status);
                const line = () => antigravityLine(i().status);
                const button = () => checkButton(i(), antiBusy());
                const modelCount = () => (modelList() ?? []).filter((m) => m.provider === ANTIGRAVITY_PROVIDER).length;
                const Words = (p: { text: string }): JSX.Element => (
                  <For each={p.text.split("`")}>
                    {(part, k) => (k() % 2 === 1 ? <code>{part}</code> : <>{part}</>)}
                  </For>
                );
                return (
                  <>
                    <div data-item="accounts.antigravity">
                      <div data-item="accounts.antigravity#status" class="accounts-login" data-login="antigravity">
                        <div class="accounts-login-text">
                          <span class="accounts-login-name">Google's Antigravity program</span>
                          <Show when={antigravityFacts(i().status, modelCount()).length}>
                            <span class="accounts-login-fact">{antigravityFacts(i().status, modelCount()).join(" · ")}</span>
                          </Show>
                          <Show when={line()}>
                            {(l) => (
                              <span class="accounts-login-fact">
                                <Words text={l()} />
                              </span>
                            )}
                          </Show>
                          <Show when={checkedText(i().status, now())}>{(c) => <span class="accounts-login-fact">{c()}</span>}</Show>
                        </div>
                        <Chip tone={chip().tone === "info" ? undefined : chip().tone}>{chip().text}</Chip>
                        <div class="accounts-login-actions">
                          <div data-item="accounts.antigravity-check">
                            <ButtonRow action={antiCheck} label={button().label} />
                          </div>
                        </div>
                      </div>
                    </div>
                    <Show when={antiError()}>{(e) => <p class="field-error" role="alert">{e()}</p>}</Show>
                    <Show when={line()}>{(l) => <p class="field-hint" data-item="accounts.antigravity#what-to-do">{l()}</p>}</Show>
                    <Show when={i().usage}>
                      {(u) => (
                        <Show when={u().groups.length > 0 || !!u().error}>
                          <section class="antigravity-usage" aria-labelledby="settings-antigravity-usage" data-item="accounts.antigravity#usage">
                            <h4 class="settings-type-title" id="settings-antigravity-usage">
                              Usage limits
                            </h4>
                            <For each={u().groups}>
                              {(g) => (
                                <div class="antigravity-usage-group" role="group" aria-label={g.name}>
                                  <p class="accounts-login-name">{g.name}</p>
                                  <Show when={g.models}>{(m) => <p class="accounts-login-fact">{m()}</p>}</Show>
                                  <For each={g.buckets}>
                                    {(b) => {
                                      const pct = () => usedPct(b);
                                      return (
                                        <div class="meter">
                                          <p class="meter-head">
                                            <span class="meter-label">{bucketLabel(b)}</span>
                                            <span class="meter-value">
                                              {pct()}%<span class="meter-of"> used</span>
                                            </span>
                                          </p>
                                          <div class="meter-track" aria-hidden="true">
                                            <span
                                              class={`meter-fill${pct() >= 100 ? " meter-fill-error" : pct() >= 80 ? " meter-fill-warn" : ""}`}
                                              style={{ "--meter-pct": `${Math.min(100, pct())}%` }}
                                            />
                                          </div>
                                          <Show when={bucketReset(b, now())}>{(r) => <p class="meter-context" title={b.resetsAt}>{r()}</p>}</Show>
                                        </div>
                                      );
                                    }}
                                  </For>
                                </div>
                              )}
                            </For>
                            <Show when={usageError(i())}>{(e) => <p class="field-hint">{e()}</p>}</Show>
                            <Show when={usageMeta(i(), now())}>{(m) => <p class="field-hint">{m()}</p>}</Show>
                          </section>
                        </Show>
                      )}
                    </Show>
                  </>
                );
              }}
            </Show>
          </Part>

          <For each={["ollama-cloud", "deepseek", "zai", "fireworks"] as const}>
            {(p) => (
              <Part part={p}>
                <Show when={info()?.rows.find((r) => r.provider === p || r.tab === p)}>
                  {(row) => <KeyRow provider={row().provider} title={`${row().name} API key`} info={info()!} row={row()} />}
                </Show>
              </Part>
            )}
          </For>

          <Part part="other">
            <div data-item="accounts.api-keys#other-intro">
              <h4 class="settings-type-title">Other provider</h4>
              <p class="field-hint">Save a key for any other provider your chats can use. Sova saves it as given and doesn't check it.</p>
            </div>
            <Show when={info()}>
              {(i) => <OtherProvider info={i()} />}
            </Show>
          </Part>
        </div>
      </div>
    );
  };

  // Moves through the immediate form: the order fields change and save at once (one PUT each, as today).
  const movePoolOrder = async (ids: string[]) => {
    const f = form.field("accounts.pool-order" as never) as unknown as { pick(v: string[]): void };
    f?.pick(ids);
  };
  const moveLocalOrder = async (ids: string[]) => {
    const f = form.field("accounts.claude-order" as never) as unknown as { pick(v: Record<string, unknown>): void };
    f?.pick({ order: [...ids, "default"] });
  };
  const copyClaudeUrl = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setClaudeCopied(true);
      arm("claude-copy", 1500, () => setClaudeCopied(false));
    } catch {
      /* the link is still there to open */
    }
  };
  const copyOpenaiUrl = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setOpenaiCopied(true);
      arm("openai-copy", 1500, () => setOpenaiCopied(false));
    } catch {
      /* the link is still there to open */
    }
  };
  const cancelClaudeFlow = async () => {
    setClaudeFlow(null);
    setClaudeCode("");
    const res = await route<ClaudeAccountsInfo>(t, "/api/claude/accounts/flow", { method: "DELETE" });
    if (res.ok) {
      const was = live.claude.get();
      live.claude.set(was?.handedOver && !res.body.handedOver ? { ...res.body, handedOver: was.handedOver } : res.body);
    } else refetchClaude();
  };
  const cancelOpenAiFlow = async () => {
    clearTimer("openai-poll");
    setOpenaiFlow(null);
    setOpenaiAnswer("");
    setOpenaiAnswering(false);
    const res = await route<OpenAiAccountInfo>(t, `${OPENAI}/login`, { method: "DELETE" });
    if (res.ok) live.openai.set(res.body);
    else void rereadOpenai();
  };

  const OtherProvider = (p: { info: ProviderKeysInfo }): JSX.Element => {
    const firstSaved = () => p.info.rows.find((r) => r.tab === "other" && r.saved)?.provider ?? "";
    const [picked, setPicked] = createSignal<string>(firstSaved());
    const row = (): ProviderKeyRow | undefined => {
      const id = picked();
      if (!id) return undefined;
      const known = p.info.rows.find((r) => r.provider === id);
      if (known) return known;
      const o = p.info.others.find((x) => x.id === id);
      return o ? { provider: o.id, name: o.name, tab: "other", saved: false, source: "none", envSet: false, status: "nokey", checkable: false, providerEnabled: true } : undefined;
    };
    const pProps = { label: "Provider", value: picked(), onChange: (v: string) => setPicked(v) };
    return (
      <div data-item="frame:accounts#scope">
        <Select {...pProps}>
          <option value="">Choose a provider</option>
          <For each={p.info.others}>
            {(o) => <option value={o.id}>{p.info.rows.some((r) => r.provider === o.id && r.saved) ? `${o.name} · key saved` : o.name}</option>}
          </For>
        </Select>
        <Show when={row()}>
          {(r) => (
            <div data-item="accounts.api-keys#other-row">
              <KeyRow provider={r().provider} title={`${r().name} API key`} info={p.info} row={r()} />
            </div>
          )}
        </Show>
      </div>
    );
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

  const state: AccountsState = {
    openPart: open,
    setOpen: setOpenPart,
    request,
    scrollTo: scrollTarget,
    clearScroll: () => setScroll(null),
    reset: () => {
      clearAllTimers();
      clearConfirms();
      usageAsked = false;
      antiSectionRead = false;
      fireworksAsked = false;
      firstChecked.clear();
      setBusy(false);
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
      login: (id, pooled, opts = {}) => loginAction(id, pooled, opts),
      key: (provider) => keyActionFor(provider),
      takeBack: (id) => takeBackFor(id),
      addLogin,
      openaiSignIn,
      openaiSignOut,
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
    ui: {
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
    },
  };

  return { editors: { accounts: editor }, actions, facts, state };
}

void ACCOUNT_PARTS;
void announce;
