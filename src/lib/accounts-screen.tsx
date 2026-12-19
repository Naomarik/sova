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
  TakenBack,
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
export const loginFacts = (l: { id: string; label?: string; addedAt?: number; identity: ClaudeLoginRow["identity"] }): LoginFacts => ({
  id: l.id,
  ...(l.label ? { label: l.label } : {}),
  ...(l.addedAt !== undefined ? { addedAt: l.addedAt } : {}),
  ...(l.identity?.accountUuid ? { account: l.identity.accountUuid } : {}),
});
export const nameOf = (l: ClaudeLoginRow): string => l.label ?? l.identity?.email ?? (l.id === "default" ? "Claude Code's own login" : l.id);
export const factsOf = (l: ClaudeLoginRow): string => {
  const parts = [l.label && l.identity?.email, l.identity?.orgName, l.identity?.planLabel].filter(Boolean) as string[];
  if (l.id === "default") parts.push("Claude Code's own directory");
  return parts.join(" · ");
};
const WINDOWS: Record<string, string> = { five_hour: "5h limit", seven_day: "Weekly limit", seven_day_opus: "Weekly Opus limit", seven_day_sonnet: "Weekly Sonnet limit" };

/** The standing chip today shows for a login (ACC-029). */
export function Standing(props: { login: { id: string; standing: ClaudeLoginRow["standing"]; enabled: boolean; signedIn?: boolean }; ownOut?: boolean }): JSX.Element {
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

export const Dot = (props: { tone: ChipTone }) => <i class={`accounts-tab-dot${props.tone ? ` accounts-tab-dot-${props.tone}` : ""}`} aria-hidden="true" />;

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
  /** The screen's editor over its factory context (the page hands a lazy-loaded one; R1's helper a static one). */
  editor?: (props: EditorProps<any>, ctx: AccountsEditorCtx) => JSX.Element;
  /** Test hooks: shorter intervals, a stand-in model-list reload. */
  timing?: Partial<AccountsTiming>;
  reloadModels?: () => Promise<unknown>;
}


/** What the screen's editor (src/lib/accounts-editor.tsx, lazy-loaded in the page) needs from its factory. */
export interface AccountsEditorCtx {
  live: AccountsLive;
  form: FormBinding<any>;
  cliFact: FactBinding;
  ui: AccountsState["ui"];
  open: () => AccountPart | null;
  setOpenPart: (part: AccountPart | null) => void;
  claudeBusyNow: () => boolean;
  loginAction: (id: string, pooled: boolean, opts?: { signInAgain?: boolean }) => { clear: ActionBinding; remove: ActionBinding; signInAgain: ActionBinding; ret: ActionBinding };
  keyActionFor: (provider: string) => { remove: ActionBinding; test: ActionBinding };
  takeBackFor: (id: string) => ActionBinding;
  addLogin: ActionBinding;
  openaiSignIn: ActionBinding;
  openaiSignOut: ActionBinding;
  antiCheck: ActionBinding;
  keyRow: { show(provider: string): Promise<void>; copy(provider: string): Promise<void>; hide(provider: string): void };
  movePoolOrder: (ids: string[]) => Promise<void>;
  moveLocalOrder: (ids: string[]) => Promise<void>;
  copyClaudeUrl: (url: string) => Promise<void>;
  copyOpenaiUrl: (url: string) => Promise<void>;
  cancelClaudeFlow: () => Promise<void>;
  cancelOpenAiFlow: () => Promise<void>;
  maybeFirstOpenKey: (provider: string) => void;
  readFireworks: () => Promise<void>;
  scheduleFireworks: () => void;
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
  const cliNow = (): FactHandle | null => cliHandle;
  const cliFact: FactBinding =
    o.facts?.["accounts.claude-cli"] ?? {
      decl: cliDecl,
      text: () => cliUi()?.text ?? cliNow()?.text() ?? null,
      loading: () => cliUi()?.loading ?? (cliNow() ? cliNow()!.loading() : true),
      error: () => cliUi()?.error ?? cliNow()?.error() ?? null,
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
          // Remove Key's inline question replaces the row's other actions until it is answered or cancelled.
          hidden: () => (keyActions.get(provider)?.remove.asking() ?? null) !== null,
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
  // The editor drawing lives in src/lib/accounts-editor.tsx; its factory hooks are here.
  // ---------------------------------------------------------------------------------------------------------------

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
  const ctx: AccountsEditorCtx = {
    live,
    form,
    cliFact,
    ui,
    open,
    setOpenPart,
    claudeBusyNow,
    loginAction,
    keyActionFor,
    takeBackFor,
    addLogin,
    openaiSignIn,
    openaiSignOut,
    antiCheck,
    keyRow,
    movePoolOrder,
    moveLocalOrder,
    copyClaudeUrl,
    copyOpenaiUrl,
    cancelClaudeFlow,
    cancelOpenAiFlow,
    maybeFirstOpenKey,
    readFireworks,
    scheduleFireworks,
  };
  const editors: Record<string, EditorDraw<any>> = {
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
    ui,
  };

  return { editors, actions, facts, state };
}

void ACCOUNT_PARTS;
void announce;
