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
import { createSignal, For, Show, type JSX } from "solid-js";
import type { AntigravityInfo } from "../../shared/antigravity";
import type {
  ClaudeAccountsInfo,
  ClaudeLoginFlowState,
  ClaudeLoginRow,
  ClaudePoolLogin,
  OpenAiAccountInfo,
  OpenAiLoginFlow,
  ProviderKeyRow,
  ProviderKeysInfo,
  ProviderKeyWrite,
  UsageProvider,
  ClaudePoolInfo,
} from "../../shared/protocol";
import type { ActionBinding, EditorProps, FactBinding, FormBinding, PartBinding, PartSpec, SaveOutcome, Transport } from "../../shared/settings-kit";
import type { EditorDraw } from "../components/form/editor";
import { ACCOUNTS } from "../../shared/settings/accounts";
import { LOGIN_NAME_RULE } from "../../shared/account-limits";
import { CLAUDE_MISSING } from "../../shared/account-setup";
import { FIREWORKS_PROVIDER } from "../../shared/fireworks";
import { settingsPath } from "../../shared/settings-screen-names";
import { accountSetup, addLoginWords, readAccountSetup } from "./account-setup";
import { ANTIGRAVITY_INTRO, antigravityChip, antigravityFacts, antigravityLine, bucketLabel, bucketReset, checkedText, usageError, usageMeta, usedPct } from "./antigravity-account";
import { accountGroups, addedText, loginName, moveAccount, moveLogin, sharedQuotaText, type AccountGroup, type LoginFacts } from "./claude-login-groups";
import { accountUsage, holderChip, keysOnlyNote, movingText, poolActions, removeLoginQuestion } from "./claude-pool";
import { EXPIRED_TEXT, failedText, flowOpen, introText, sectionNote, signedInFacts, signOutText, standingOf } from "./openai-login";
import { ACCOUNT_TAB_LABELS, chipOf, lastCheckedText, maskKey, removeConfirmText, sourceText, tabMark, type ChipTone } from "./provider-keys";
import { closeSettings, openSettings, type AccountTab } from "./settings-nav";
import { createAction, type ActionRun } from "./settings-kit/actions";
import type { Cells } from "./settings-kit/cells";
import { createFact } from "./settings-kit/facts";
import { readRoute, route } from "./settings-kit/http";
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
  /** Test/R1 hooks: the UI signals a state sets. */
  ui: {
    claudeFlow: ReturnType<typeof createSignal<ClaudeLoginFlowState | null>>;
    claudeCode: ReturnType<typeof createSignal<string>>;
    claudeCopied: ReturnType<typeof createSignal<boolean>>;
    openaiFlow: ReturnType<typeof createSignal<OpenAiLoginFlow | null>>;
    openaiAnswer: ReturnType<typeof createSignal<string>>;
    openaiCopied: ReturnType<typeof createSignal<boolean>>;
    keyShown: ReturnType<typeof createSignal<Record<string, string | null>>>;
    keyRefused: ReturnType<typeof createSignal<Record<string, string | null>>>;
    keyError: ReturnType<typeof createSignal<Record<string, string | null>>>;
    keyBusy: ReturnType<typeof createSignal<Record<string, string | null>>>;
    keyReplacing: ReturnType<typeof createSignal<Record<string, boolean>>>;
    keyCopied: ReturnType<typeof createSignal<Record<string, boolean>>>;
    antiBusy: ReturnType<typeof createSignal<boolean>>;
    antiError: ReturnType<typeof createSignal<string | null>>;
    actionError: ReturnType<typeof createSignal<string | null>>;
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
}

/** The screen's live factory: editors, actions, facts and state over the screen's one form and transport. */
export function createAccountsScreen(forms: readonly FormBinding<any>[], t: Transport, cells: Cells, live: AccountsLive, o: AccountsOverrides = {}): AccountsScreen {
  const form = forms[0]!;
  const field = (id: keyof typeof ACCOUNTS) => form.field(id as never) as never;
  const [open, setOpenSignal] = createSignal<AccountPart | null>(null);
  const [scroll, setScroll] = createSignal<AccountPart | null>(null);
  const [claudeFlow, setClaudeFlow] = createSignal<ClaudeLoginFlowState | null>(null);
  const [claudeCode, setClaudeCode] = createSignal("");
  const [claudeCopied, setClaudeCopied] = createSignal(false);
  const [flowTarget, setFlowTarget] = createSignal<string | null>(null);
  const [openaiFlow, setOpenaiFlow] = createSignal<OpenAiLoginFlow | null>(null);
  const [openaiAnswer, setOpenaiAnswer] = createSignal("");
  const [openaiCopied, setOpenaiCopied] = createSignal(false);
  const [openaiAnswering] = createSignal(false);
  const [keyShown, setKeyShown] = createSignal<Record<string, string | null>>({});
  const [keyRefused, setKeyRefused] = createSignal<Record<string, string | null>>({});
  const [keyError, setKeyError] = createSignal<Record<string, string | null>>({});
  const [keyBusy, setKeyBusy] = createSignal<Record<string, string | null>>({});
  const [keyReplacing, setKeyReplacing] = createSignal<Record<string, boolean>>({});
  const [keyCopied, setKeyCopied] = createSignal<Record<string, boolean>>({});
  const [antiBusy, setAntiBusy] = createSignal(false);
  const [antiError, setAntiError] = createSignal<string | null>(null);
  const [actionError, setActionError] = createSignal<string | null>(null);
  const [now, setNow] = createSignal(Date.now());
  const [claudeBusy, setClaudeBusy] = createSignal(false);
  const [usage, setUsage] = createSignal<UsageProvider | undefined>(undefined);
  const cliFact =
    o.facts?.["accounts.claude-cli"] ??
    createFact(ACCOUNTS["accounts.claude-cli"] as never, async (tr) => {
      const s = await readRoute<{ version?: string; models?: number; error?: string }>(tr, "/api/settings/claude-status");
      if (s.error) return `Claude Code CLI: ${s.error}`;
      const count = s.models ?? 0;
      return count > 0
        ? `Claude Code CLI ${s.version} · ${count} ${count === 1 ? "model" : "models"} in the picker.`
        : `Claude Code CLI ${s.version} found, but no models are registered yet — start a session, or restart the server.`;
    }, t, cells, { failed: "Claude Code CLI: couldn't check." });

  const openedSoFar = () => live.opened.get();
  const markOpened = (part: AccountPart) => {
    if (!openedSoFar().has(part)) {
      const next = new Set([...openedSoFar(), part]);
      live.opened.set(next);
      void form.load();
    }
  };
  /**
   * Open a part as the person did: remember it in this browser (accounts.tab, through the kit field binding, with no
   * visible chooser — main chat ruling 5) and read its own endpoints once. Switching or closing a part clears the key
   * rows' temporary state (a shown key hides when its part closes; a refused paste, Replace and errors go with it)
   * while the sign-ins' state stays outside the disclosure and survives folding (main chat's Kit 68 requirement).
   */
  const setOpenPart = (part: AccountPart | null) => {
    if (open() !== part) {
      setKeyShown({});
      setKeyRefused({});
      setKeyError({});
      setKeyBusy({});
      setKeyReplacing({});
      setKeyCopied({});
    }
    setOpenSignal(part);
    if (part) {
      markOpened(part);
      const f = form.field("accounts.tab" as never) as unknown as { pick(v: string): void };
      f?.pick(part);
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
      const claudeAnswer = async (res: Awaited<ReturnType<typeof route<ClaudeAccountsInfo>>>): Promise<SaveOutcome> => {
        if (!res.ok) return { status: res.outcome, message: res.message, partial: false, ...(res.status ? { http: res.status } : {}) };
        const was = live.claude.get();
        live.claude.set(was?.handedOver && !res.body.handedOver ? { ...res.body, handedOver: was.handedOver } : res.body);
        return { status: "saved", notes: [] };
      };
      const clear =
        o.actions?.["accounts.clear-login"] ??
        createAction(ACCOUNTS["accounts.clear-login"] as never, async (tr) => claudeAnswer(await route<ClaudeAccountsInfo>(tr, `/api/claude/accounts/${encodeURIComponent(id)}/clear`, { method: "POST" })), t, cells, {
          hidden: () => (row()?.standing.state ?? "ready") === "ready",
        });
      const signInAgain =
        o.actions?.["accounts.sign-in-again"] ??
        createAction(ACCOUNTS["accounts.sign-in-again"] as never, async (tr) => {
          const res = await route<ClaudeLoginFlowState>(tr, "/api/claude/accounts/flow", { method: "POST", body: { login: id } });
          if (!res.ok) return { status: res.outcome, message: res.message, partial: false };
          setFlowTarget(id);
          setClaudeCode("");
          setClaudeFlow(res.body);
          return { status: "saved", notes: [] };
        }, t, cells);
      const remove =
        o.actions?.["accounts.remove-login"] ??
        createAction(ACCOUNTS["accounts.remove-login"] as never, async (tr) => claudeAnswer(await route<ClaudeAccountsInfo>(tr, `/api/claude/accounts/${encodeURIComponent(id)}`, { method: "DELETE" })), t, cells, {
          question: () => {
            const c = live.claude.get();
            const l = row();
            const usedBy = c?.usedBy?.[id];
            return removeLoginQuestion(l ? nameOf(l) : id, pooled, usedBy);
          },
        });
      const ret =
        o.actions?.["accounts.return-login"] ??
        createAction(ACCOUNTS["accounts.return-login"] as never, async (tr) => {
          const res = await route<ClaudePoolInfo>(tr, `/api/claude/pool/${encodeURIComponent(id)}/return`, { method: "POST" });
          if (!res.ok) return { status: res.outcome, message: res.message, partial: false };
          const was = live.claude.get();
          if (was) live.claude.set({ ...was, pool: res.body });
          return { status: "saved", notes: [] };
        }, t, cells);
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
      const remove =
        o.actions?.["accounts.remove-key"] ??
        createAction(ACCOUNTS["accounts.remove-key"] as never, async (tr) => {
          const res = await route<ProviderKeyWrite>(tr, keyUrl(provider), { method: "DELETE" });
          if (!res.ok) return { status: res.outcome, message: res.message, partial: false };
          if (live.keys.get() && res.body.row) live.keys.set(withKeyRow(live.keys.get(), res.body.row));
          setKeyShown((s) => ({ ...s, [provider]: null }));
          void readAccountSetup();
          return { status: "saved", notes: [] };
        }, t, cells, {
          question: () => {
            const r = row();
            const info = live.keys.get();
            return removeConfirmText(r ?? { provider, name: provider, envSet: false }, info?.meshSharesLogins === true);
          },
        });
      const test =
        o.actions?.["accounts.test-key"] ??
        createAction(ACCOUNTS["accounts.test-key"] as never, async (tr) => {
          const res = await route<ProviderKeyRow>(tr, keyUrl(provider, "/test"), { method: "POST" });
          if (!res.ok) return { status: res.outcome, message: res.message, partial: false };
          if (live.keys.get()) live.keys.set(withKeyRow(live.keys.get(), res.body));
          setNow(Date.now());
          return { status: "saved", notes: [] };
        }, t, cells);
      set = { remove, test };
      keyActions.set(provider, set);
    }
    return set;
  };

  // The remaining declared actions.
  const takeBacks = new Map<string, ActionBinding>();
  const takeBackFor = (id: string) =>
    takeBacks.get(id) ??
    (() => {
      const was = live.claude.get();
      const login = (was?.handedOver ?? []).find((l) => l.id === id);
      const b =
        o.actions?.["accounts.take-back"] ??
        createAction(ACCOUNTS["accounts.take-back"] as never, async (tr) => {
          if (!login) return { status: "skipped", why: "clean" };
          try {
            await takeBackLogin(login, async (lid) => {
              const res = await route<{ ok: true }>(tr, `/api/claude/accounts/${encodeURIComponent(lid)}/take-back`, { method: "POST" });
              if (!res.ok) throw new Error(res.message);
              return res.body;
            });
            return { status: "saved", notes: [] };
          } catch (err) {
            return { status: "failed", message: err instanceof Error ? err.message : String(err), partial: false };
          }
        }, t, cells);
      takeBacks.set(id, b);
      return b;
    })();

  const addLogin =
    o.actions?.["accounts.add-login"] ??
    createAction(ACCOUNTS["accounts.add-login"] as never, async (tr) => {
      setActionError(null);
      const f = claudeFlow();
      if (f && (f.state === "waiting" || f.state === "finishing")) {
        const c = claudeCode().trim();
        if (!c) return { status: "skipped", why: "clean" };
        setClaudeFlow({ state: "finishing" });
        const res = await route<ClaudeLoginFlowState>(tr, "/api/claude/accounts/flow/code", { method: "POST", body: { code: c } });
        if (!res.ok) {
          setClaudeFlow({ state: "failed", error: res.message });
          return { status: res.outcome, message: res.message, partial: false };
        }
        setClaudeFlow(res.body);
        if (res.body.state === "done") {
          setClaudeCode("");
          void readAccountSetup();
        }
        return { status: "saved", notes: [] };
      }
      setClaudeCode("");
      setClaudeFlow({ state: "starting" });
      const res = await route<ClaudeLoginFlowState>(tr, "/api/claude/accounts/flow", { method: "POST", ...(flowTarget() ? { body: { login: flowTarget() } } : {}) });
      if (!res.ok) {
        setClaudeFlow({ state: "failed", error: res.message });
        return { status: res.outcome, message: res.message, partial: false };
      }
      setClaudeFlow(res.body);
      return { status: "saved", notes: [] };
    }, t, cells);

  const openaiInfo = () => live.openai.get();
  const openaiSignIn =
    o.actions?.["accounts.openai-sign-in"] ??
    createAction(ACCOUNTS["accounts.openai-sign-in"] as never, async (tr) => {
      setActionError(null);
      const f = openaiFlow();
      if (f?.state === "browser" && openaiAnswer().trim()) {
        setOpenaiFlow({ state: "finishing" });
        const res = await route<OpenAiLoginFlow>(tr, `${OPENAI}/login/answer`, { method: "POST", body: { text: openaiAnswer().trim() } });
        if (!res.ok) {
          setOpenaiFlow(f);
          return { status: res.outcome, message: res.message, partial: false };
        }
        if (res.body.state === "done") setOpenaiAnswer("");
        setOpenaiFlow(res.body);
        return { status: "saved", notes: [] };
      }
      setOpenaiAnswer("");
      setOpenaiFlow({ state: "starting" });
      const res = await route<OpenAiLoginFlow>(tr, `${OPENAI}/login`, { method: "POST" });
      if (!res.ok) {
        setOpenaiFlow({ state: "failed", error: res.message });
        return { status: res.outcome, message: res.message, partial: false };
      }
      setOpenaiFlow(res.body);
      return { status: "saved", notes: [] };
    }, t, cells);

  const openaiSignOut =
    o.actions?.["accounts.openai-sign-out"] ??
    createAction(ACCOUNTS["accounts.openai-sign-out"] as never, async (tr) => {
      const res = await route<OpenAiAccountInfo>(tr, OPENAI, { method: "DELETE" });
      if (!res.ok) return { status: res.outcome, message: res.message, partial: false };
      live.openai.set(res.body);
      setOpenaiFlow(null);
      return { status: "saved", notes: [] };
    }, t, cells, { question: () => signOutText(openaiInfo() ?? { signedIn: false, codexAppSignedIn: false, meshSharesLogins: false, apiKeysOnly: false, flow: null }) });

  const antiCheck =
    o.actions?.["accounts.antigravity-check"] ??
    createAction(ACCOUNTS["accounts.antigravity-check"] as never, async (tr) => {
      setAntiBusy(true);
      setAntiError(null);
      try {
        const res = await route<AntigravityInfo>(tr, `${ANTI}/check`, { method: "POST" });
        if (!res.ok) {
          setAntiError(res.message);
          return { status: res.outcome, message: res.message, partial: false };
        }
        live.anti.set(res.body);
        void import("./models").then((m) => m.loadModels().catch(() => {}));
        return { status: "saved", notes: [] };
      } finally {
        setAntiBusy(false);
      }
    }, t, cells);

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
          <div class="accounts-login-text">
            <span class="accounts-account-name">{title()}</span>
            <Show when={factsLine()}>
              <span class="accounts-login-fact" data-item="accounts.pool-order#account">
                {factsLine()}
              </span>
            </Show>
            <Show when={p.usage}>{(u) => <span class="accounts-login-fact text-num">{u()}</span>}</Show>
          </div>
          <Show when={p.total > 1}>
            <span class="accounts-login-actions" data-item="accounts.pool-order#order">
              <button type="button" class="button button-sm button-ghost" data-local="Move Up" aria-label={`Move ${title()} up`} disabled={claudeBusy() || p.index === 0} onClick={() => p.onMove(-1)}>
                Up
              </button>
              <button type="button" class="button button-sm button-ghost" data-local="Move Down" aria-label={`Move ${title()} down`} disabled={claudeBusy() || p.index === p.total - 1} onClick={() => p.onMove(1)}>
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
    const [naming, setNaming] = createSignal(false);
    let renameButton: HTMLButtonElement | undefined;
    const l = props.l;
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
          <Show when={where()}>{(w) => <Chip tone={w().tone} title={w().title}><span data-item="accounts.pool-logins#where">{w().text}</span></Chip>}</Show>
          <Standing login={l} />
        </span>
        <div class="accounts-login-actions" data-item="accounts.claude-logins#rename">
          <Show when={!naming()}>
            <button type="button" class="button button-sm button-ghost" data-local="Rename Login" aria-label={`Rename ${called()}`} disabled={claudeBusy()} ref={renameButton} onClick={() => setNaming(true)}>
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
            <button type="button" class="button button-sm" data-local="Open Mesh" title={`The Mesh page, where ${live.claude.get()?.pool?.devices.find((d) => d.id === poolLogin()?.holder.device)?.label ?? poolLogin()?.holder.device}'s Sync logins switch is.`} onClick={() => { closeSettings(); location.hash = "#/mesh"; }}>
              Open Mesh
            </button>
          </Show>
          <Show when={props.pooled && actsOf().signIn}>
            <ButtonRow action={acts().signInAgain} label="Sign In Again" />
          </Show>
          <Show when={props.count > 1}>
            <span data-item="accounts.claude-order#move">
              <button type="button" class="button button-sm button-ghost" data-local="Move Up" aria-label={`Move ${called()} up`} disabled={claudeBusy() || props.index === 0} onClick={() => props.onMove(-1)}>
                Up
              </button>
              <button type="button" class="button button-sm button-ghost" data-local="Move Down" aria-label={`Move ${called()} down`} disabled={claudeBusy() || props.index === props.count - 1} onClick={() => props.onMove(1)}>
                Down
              </button>
            </span>
          </Show>
          <span data-item="accounts.claude-logins">
            <SwitchRow field={usePart()} copy={{}} />
          </span>
          <Show when={l.standing.state !== "ready"}>
            <ButtonRow action={acts().clear} />
          </Show>
          <Show when={l.id !== "default"}>
            <ButtonRow action={acts().remove} look="destructive" confirmCopy={{ confirm: "Remove Login", cancel: "Cancel" }} confirmAction={undefined} />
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
          <TextRow field={part()} />
        </div>
        <span class="button-row">
          <button type="button" class="button button-primary button-sm" data-local="Save Name" disabled={claudeBusy() || !!part().problem()} onClick={submit}>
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
      disabled: claudeBusy(),
      value: String(part().value() ?? ""),
      onChange: (v: string) => {
        part().input(v);
        void form.save();
      },
    });
    return (
      <span data-item="accounts.pool-logins">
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
    const keyPart = () =>
      partOf(ep, "accounts.api-keys", props.provider, {
        label: `Paste the ${r()?.name ?? props.provider} key`,
        kind: "text",
        secret: true,
        read: () => "",
        toValue: (whole: Record<string, unknown> | undefined, v: string) => ({ ...(whole ?? {}), [props.provider]: v }),
      });
    const show = async () => {
      setKeyBusy((s) => ({ ...s, [props.provider]: "show" }));
      setKeyError((s) => ({ ...s, [props.provider]: null }));
      try {
        const res = await route<{ key: string }>(t, keyUrl(props.provider, "/reveal"), { method: "POST" });
        if (!res.ok) throw new Error(res.message);
        setKeyShown((s) => ({ ...s, [props.provider]: res.body.key }));
        setTimeout(() => setKeyShown((s) => ({ ...s, [props.provider]: null })), 30_000);
      } catch (e) {
        setKeyError((s) => ({ ...s, [props.provider]: message(e) }));
      } finally {
        setKeyBusy((s) => ({ ...s, [props.provider]: null }));
      }
    };
    const save = async () => {
      const p = keyPart();
      if (!p.text().trim()) return;
      setKeyBusy((s) => ({ ...s, [props.provider]: "save" }));
      setKeyRefused((s) => ({ ...s, [props.provider]: null }));
      try {
        const res = await route<ProviderKeyWrite>(t, keyUrl(props.provider), { method: "PUT", body: { key: p.text() } });
        if (!res.ok) throw new Error(res.message);
        if (!res.body.saved) {
          setKeyRefused((s) => ({ ...s, [props.provider]: res.body.refused ?? "The provider refused this key." }));
          if (live.keys.get() && res.body.row) live.keys.set(withKeyRow(live.keys.get(), res.body.row));
          return;
        }
        if (live.keys.get() && res.body.row) live.keys.set(withKeyRow(live.keys.get(), res.body.row));
        p.input("");
        setKeyShown((s) => ({ ...s, [props.provider]: null }));
        setKeyReplacing((s) => ({ ...s, [props.provider]: false }));
        void import("./models").then((m) => m.loadModels().catch(() => {}));
        void readAccountSetup();
      } catch (e) {
        setKeyError((s) => ({ ...s, [props.provider]: message(e) }));
      } finally {
        setKeyBusy((s) => ({ ...s, [props.provider]: null }));
      }
    };
    const copy = async () => {
      const key = shown();
      if (!key) return;
      try {
        await navigator.clipboard.writeText(key);
        setKeyCopied((s) => ({ ...s, [props.provider]: true }));
        setTimeout(() => setKeyCopied((s) => ({ ...s, [props.provider]: false })), 2000);
      } catch {
        setKeyError((s) => ({ ...s, [props.provider]: "Couldn't copy the key. Select it in the field and copy it instead." }));
      }
    };
    // A key in use that was never checked (saved before, or from the environment) is checked once on opening.
    let checkedOnce = false;
    const firstOpen = () => {
      const row = r();
      if (checkedOnce || !row || !row.checkable || row.source === "none" || row.lastCheck || row.command) return;
      checkedOnce = true;
      void acts().test.press(async () => false);
    };

    return (
      <div class="accounts-key" data-testid={`key-row-${props.provider}`}>
        <div class="accounts-key-head">
          <h4 class="accounts-key-title" data-item="accounts.api-keys#chip">
            {props.title} <Chip tone={chip().tone}>{chip().text}</Chip>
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
              <div data-item="accounts.api-keys#masked" class="field-hint">
                {shown() ?? (r()!.command ? "A command saved on this computer" : maskKey(r()!.last4))}
              </div>
              <span class="button-row" data-item="accounts.api-keys#show">
                <Show when={r()!.saved && !r()!.command && info().revealAllowed}>
                  <Show
                    when={shown()}
                    fallback={
                      <button type="button" class="button button-sm" data-local="Show Key" disabled={!!busy()} onClick={() => void show()}>
                        Show
                      </button>
                    }
                  >
                    <button type="button" class="button button-sm" data-local="Copy Key" onClick={() => void copy()}>
                      {keyCopied()[props.provider] ? "Copied" : "Copy"}
                    </button>
                    <button type="button" class="button button-sm button-ghost" data-local="Hide Key" onClick={() => setKeyShown((s) => ({ ...s, [props.provider]: null }))}>
                      Hide
                    </button>
                  </Show>
                </Show>
                <button type="button" class="button button-sm" data-local="Replace Key" data-item="accounts.api-keys#replace" disabled={!!busy()} onClick={() => (setKeyShown((s) => ({ ...s, [props.provider]: null })), setKeyReplacing((s) => ({ ...s, [props.provider]: true })))}>
                  Replace
                </button>
                <ButtonRow action={acts().remove} look="destructive" confirmCopy={{ confirm: "Remove Key", cancel: "Cancel" }} />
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
            <div data-item="accounts.api-keys">
              <TextRow field={keyPart()} copy={{ placeholder: "Paste the key" }} />
            </div>
            <span class="button-row" data-item="accounts.api-keys#save">
              <button type="button" class="button button-sm button-primary" data-local="Save Key" disabled={!keyPart().text().trim() || !!busy() || !!r()?.otherSignIn} onClick={() => void save()}>
                {busy() === "save" ? (r()?.checkable ? "Checking…" : "Saving…") : "Save"}
              </button>
              <Show when={keyReplacing()[props.provider]}>
                <button type="button" class="button button-sm button-ghost" data-local="Cancel Replace" data-item="accounts.api-keys#cancel" onClick={() => (setKeyReplacing((s) => ({ ...s, [props.provider]: false })), keyPart().input(""), setKeyRefused((s) => ({ ...s, [props.provider]: null })))}>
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
        <Show when={r()?.checkable && r()?.source !== "none"}>
          <div class="accounts-key-check">
            <p class="field-hint" aria-live="polite" data-item="accounts.test-key#last-check">
              {busy() === "test" ? "Checking…" : r()!.command ? "A command key isn't checked." : lastCheckedText(r()!.lastCheck, now())}
              <Show when={busy() !== "test" && r()!.lastCheck?.result !== "accepted" && r()!.lastCheck?.reason}>{(why) => ` · ${why()}`}</Show>
            </p>
            <ButtonRow action={acts().test} />
          </div>
        </Show>
        <Show when={r()?.provider === FIREWORKS_PROVIDER && r()?.source !== "none"}>
          <FireworksFindings />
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
          </p>
        </Show>
      </div>
    );
  };

  const FireworksFindings = (): JSX.Element => (
    <div data-item="accounts.test-key#fireworks-check">
      <p class="field-hint">A command key isn't checked, so no Fireworks models are offered with it.</p>
      <button type="button" class="button-link" data-local="Open Models" onClick={() => openSettings("models")}>
        Open Models
      </button>
      <button type="button" class="button button-sm" data-local="Try Again" onClick={() => void openSettings("models")}>
        Try Again
      </button>
      <p class="field-hint" data-item="accounts.test-key#fireworks-us">This account uses US-hosted models only.</p>
    </div>
  );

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
      disabled: claudeBusy(),
      value: String(fields["accounts.pool-keeper"]?.value() ?? ""),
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

    return (
      <div class="accounts-panel" data-item="accounts.tab" data-testid="accounts-panel">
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
              <Show when={actionError()}>{(e) => <p class="field-error" data-item="accounts.claude-logins#action-failed">{e()}</p>}</Show>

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

              {/* This device's own login (ACC-038..040) */}
              <Show when={own()}>
                {(l) => (
                  <>
                    <h4 class="accounts-own-title" data-item="accounts.claude-order#own-login">This device's own login</h4>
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
                        <div class="accounts-login-actions" data-item="accounts.claude-order">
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
                  </>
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
                          <li class="accounts-login" data-login={login.id} aria-busy={takingBack(login)}>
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
                            <button type="button" class="button button-sm button-ghost" data-local="Cancel Claude Sign-In" onClick={() => void cancelClaudeFlow()}>Cancel</button>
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
                        <Show when={facts().length}>
                          <span class="accounts-login-fact">{facts().join(" · ")}</span>
                        </Show>
                        <Show when={note()}>{(n) => <span class="accounts-login-fact">{n()}</span>}</Show>
                      </div>
                      <Chip tone={standing() === "signed-in" ? "success" : standing() === "sign-in-again" ? "error" : undefined}>
                        {standing() === "signed-out" ? "Not signed in" : standing() === "sign-in-again" ? "Sign in again" : "Signed in"}
                      </Chip>
                      <div class="accounts-login-actions">
                        <Show when={standing() !== "signed-in"}>
                          <ButtonRow action={openaiSignIn} />
                        </Show>
                        <Show when={i().signedIn}>
                          <ButtonRow action={openaiSignOut} look="destructive" confirmCopy={{ confirm: "Sign Out of OpenAI", cancel: "Cancel" }} />
                        </Show>
                      </div>
                    </div>
                    <Show when={openaiFlow()}>
                      {(f) => (
                        <div class="accounts-flow" aria-live="polite">
                          <Show when={f().state === "starting"}>
                            <div data-item="accounts.openai-sign-in#starting">
                              <p class="field-hint">Starting OpenAI's sign-in…</p>
                              <button type="button" class="button button-sm button-ghost" data-local="Cancel OpenAI Sign-In" onClick={() => void cancelOpenAiFlow()}>Cancel</button>
                            </div>
                          </Show>
                          <Show when={f().state === "code"}>
                            {(() => {
                              const c = f() as Extract<OpenAiLoginFlow, { state: "code" }>;
                              return (
                                <div data-item="accounts.openai-sign-in#by-code">
                                  <p class="field-hint">Open this link on any device, sign in, and enter this code.</p>
                                  <p class="push-status"><strong class="text-mono">{c.userCode}</strong></p>
                                  <p><a href={c.url} target="_blank" rel="noopener noreferrer">{c.url}</a> <button type="button" class="button button-sm button-ghost" data-local="Copy OpenAI Link" onClick={() => void copyOpenaiUrl(c.url)}>{openaiCopied() ? "Copied" : "Copy Link"}</button></p>
                                  <p class="field-hint">We'll finish here once OpenAI accepts the code.</p>
                                  <button type="button" class="button button-sm button-ghost" data-local="Cancel OpenAI Sign-In" onClick={() => void cancelOpenAiFlow()}>Cancel</button>
                                </div>
                              );
                            })()}
                          </Show>
                          <Show when={f().state === "browser"}>
                            {(() => {
                              const b = f() as Extract<OpenAiLoginFlow, { state: "browser" }>;
                              return (
                                <div data-item="accounts.openai-sign-in#by-browser">
                                  <Show when={b.refused}><p class="field-hint">{b.refused}</p></Show>
                                  <p class="field-hint">Open this link, sign in, then paste the address the page ends on.</p>
                                  <p><a href={b.url} target="_blank" rel="noopener noreferrer">Open OpenAI's sign-in page</a> <button type="button" class="button button-sm button-ghost" data-local="Copy OpenAI Link" onClick={() => void copyOpenaiUrl(b.url)}>{openaiCopied() ? "Copied" : "Copy Link"}</button></p>
                                  <div data-item="accounts.openai-sign-in#address-keys">
                                    <TextField
                                      {...{
                                        label: "Address after signing in",
                                        placeholder: "http://localhost:1455/auth/callback?code=…",
                                        value: openaiAnswer(),
                                        error: b.error,
                                        autocomplete: "off",
                                        spellcheck: false,
                                        disabled: openaiAnswering(),
                                        onInput: setOpenaiAnswer,
                                        onKeyDown: (e: KeyboardEvent) => {
                                          if (e.key === "Enter" && openaiAnswer().trim()) void openaiSignIn.press(async () => true);
                                        },
                                      }}
                                    />
                                  </div>
                                  <span class="button-row">
                                    <button type="button" class="button button-sm button-ghost" data-local="Cancel OpenAI Sign-In" onClick={() => void cancelOpenAiFlow()}>Cancel</button>
                                    <ButtonRow action={openaiSignIn} label="Finish Sign-In" />
                                  </span>
                                </div>
                              );
                            })()}
                          </Show>
                          <Show when={f().state === "finishing"}>
                            <div data-item="accounts.openai-sign-in#done">
                              <p class="field-hint">Signing in…</p>
                              <button type="button" class="button button-sm button-ghost" data-local="Cancel OpenAI Sign-In" onClick={() => void cancelOpenAiFlow()}>Cancel</button>
                            </div>
                          </Show>
                          <Show when={f().state === "done"}>
                            <div data-item="accounts.openai-sign-in#done">
                              <Chip tone="success">Signed in</Chip> <span>{(f() as Extract<OpenAiLoginFlow, { state: "done" }>).email ?? ""}</span>
                              <button type="button" class="button button-sm" data-local="Done OpenAI Sign-In" onClick={() => setOpenaiFlow(null)}>Done</button>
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
                          <div data-item="accounts.openai-sign-in#other-tab" class="visually-hidden">
                            A sign-in another tab started shows its step here; closing Settings cancels it.
                          </div>
                        </div>
                      )}
                    </Show>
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
                return (
                  <>
                    <div data-item="accounts.antigravity" class="accounts-login" data-login="antigravity">
                      <div class="accounts-login-text">
                        <span class="accounts-login-name">Google's Antigravity program</span>
                        <span class="accounts-login-fact">{antigravityFacts(i().status, 0).join(" · ")}</span>
                        <Show when={checkedText(i().status, now())}>{(c) => <span class="accounts-login-fact">{c()}</span>}</Show>
                      </div>
                      <Chip tone={chip().tone === "info" ? undefined : chip().tone}>{chip().text}</Chip>
                      <div class="accounts-login-actions">
                        <div data-item="accounts.antigravity-check">
                          <ButtonRow action={antiCheck} label={antiBusy() ? "Checking…" : "Check Again"} />
                        </div>
                      </div>
                    </div>
                    <Show when={actionError() || antiError()}>{(e) => <p class="field-error">{e()}</p>}</Show>
                    <Show when={line()}>{(l) => <p class="field-hint" data-item="accounts.antigravity#what-to-do">{l()}</p>}</Show>
                    <Show when={i().usage}>
                      {(u) => (
                        <div data-item="accounts.antigravity#usage">
                          <h5 class="settings-type-title">Usage limits</h5>
                          <Show when={usageError(i())}>{(e) => <p class="field-hint">Couldn't read usage: {e()}</p>}</Show>
                          <For each={u().groups}>
                            {(g) => (
                              <div>
                                <p class="field-hint">
                                  {g.name}
                                  {g.models ? ` · ${g.models}` : ""}
                                </p>
                                <For each={g.buckets}>
                                  {(b) => (
                                    <p class="field-hint">
                                      {bucketLabel(b)} · {usedPct(b)}% used{bucketReset(b, now()) ? ` · ${bucketReset(b, now())}` : ""}
                                    </p>
                                  )}
                                </For>
                              </div>
                            )}
                          </For>
                          <Show when={usageMeta(i(), now())}>{(m) => <p class="field-hint">{m()}</p>}</Show>
                        </div>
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
      setTimeout(() => setClaudeCopied(false), 1500);
    } catch {
      /* the link is still there to open */
    }
  };
  const copyOpenaiUrl = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setOpenaiCopied(true);
      setTimeout(() => setOpenaiCopied(false), 1500);
    } catch {
      /* the link is still there to open */
    }
  };
  const cancelClaudeFlow = async () => {
    setClaudeFlow(null);
    setClaudeCode("");
    try {
      const res = await route<ClaudeAccountsInfo>(t, "/api/claude/accounts/flow", { method: "DELETE" });
      if (res.ok) live.claude.set(res.body);
    } catch {
      /* the next read says what stands */
    }
  };
  const cancelOpenAiFlow = async () => {
    setOpenaiFlow(null);
    setOpenaiAnswer("");
    try {
      const res = await route<OpenAiAccountInfo>(t, `${OPENAI}/login`, { method: "DELETE" });
      if (res.ok) live.openai.set(res.body);
    } catch {
      /* the next read says what stands */
    }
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

  void form;
  void parts;
  void openaiInfo;

  const state: AccountsState = {
    openPart: open,
    setOpen: setOpenPart,
    request,
    scrollTo: scrollTarget,
    clearScroll: () => setScroll(null),
    reset: () => {
      setClaudeFlow(null);
      setClaudeCode("");
      setFlowTarget(null);
      setOpenaiFlow(null);
      setOpenaiAnswer("");
      setKeyShown({});
      setKeyRefused({});
      setKeyError({});
      setKeyBusy({});
      setKeyReplacing({});
      setAntiError(null);
      setActionError(null);
      setOpenSignal(null);
    },
    invalidate: (scope) => {
      if (scope === "claude") live.claude.set(null);
      else if (scope === "keys") live.keys.set(null);
      else if (scope === "openai") live.openai.set(null);
      else live.anti.set(null);
    },
    live,
    cliFact,
    ui: {
      claudeFlow: [claudeFlow, setClaudeFlow],
      claudeCode: [claudeCode, setClaudeCode],
      claudeCopied: [claudeCopied, setClaudeCopied],
      openaiFlow: [openaiFlow, setOpenaiFlow],
      openaiAnswer: [openaiAnswer, setOpenaiAnswer],
      openaiCopied: [openaiCopied, setOpenaiCopied],
      keyShown: [keyShown, setKeyShown],
      keyRefused: [keyRefused, setKeyRefused],
      keyError: [keyError, setKeyError],
      keyBusy: [keyBusy, setKeyBusy],
      keyReplacing: [keyReplacing, setKeyReplacing],
      keyCopied: [keyCopied, setKeyCopied],
      antiBusy: [antiBusy, setAntiBusy],
      antiError: [antiError, setAntiError],
      actionError: [actionError, setActionError],
      now: [now, setNow],
      open: [open, setOpenSignal],
      scroll: [scroll, setScroll],
    },
  };

  return { editors: { accounts: editor }, actions, facts, state };
}

void ACCOUNT_PARTS;
void announce;
