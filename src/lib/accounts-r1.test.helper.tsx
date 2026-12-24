/**
 * Settings → Accounts' R1 named states (src/lib/settings-kit-r1-accounts.test.ts). Test-only: the app imports nothing
 * from here. It re-exports the rebuilt screen's words, editor, actions and facts and adds the states the kit's own
 * states do not reach: the loaded parts (Claude logins and pool, moved logins, the add-login steps, each key row's
 * statuses and confirm, the OpenAI sign-in steps, Antigravity's standings and usage).
 */
import type { AntigravityInfo } from "../../shared/antigravity";
import type { AccountSetup } from "../../shared/account-setup";
import type {
  ClaudeAccountsInfo,
  ClaudeLoginRow,
  ClaudePoolInfo,
  ClaudePoolLogin,
  OpenAiAccountInfo,
  ProviderKeyRow,
  ProviderKeysInfo,
  UsageProvider,
} from "../../shared/protocol";
import type { ActionBinding } from "../../shared/settings-kit";
import type { R1States } from "./settings-kit/r1.test.helper";
import { readAccountSetup } from "./account-setup";
import { takeBackLogin } from "./take-back";
import { createAccountsScreen } from "./accounts-screen";
import { TEST_SLICES } from "./accounts-slices.test.helper";
import { drawAccountsEditor } from "./accounts-editor";
import { ACCOUNTS_WORDS as WORDS, createAccountsLive, makeAccountsForm, ACCOUNTS_BUSY_REASON } from "./settings-forms/accounts";
import type { ScreenFormOptions } from "./settings-kit/form";
import { pageTransport, solidCells } from "./settings-kit/solid";

const accountsLive = createAccountsLive(solidCells);
const accountsForm = makeAccountsForm(pageTransport, solidCells, accountsLive);
const accountScreen = createAccountsScreen([accountsForm], pageTransport, solidCells, accountsLive, { editor: drawAccountsEditor, slices: TEST_SLICES });
const accountsScreenState = accountScreen.state;
export const ACCOUNTS_WORDS = WORDS;
export { accountsLive, accountsForm };
export const ACCOUNTS_EDITORS = accountScreen.editors;
export const ACCOUNTS_ACTIONS = accountScreen.actions;
export const ACCOUNTS_FACTS = accountScreen.facts;
export const ACCOUNTS_OPTIONS: ScreenFormOptions = () => ({ locked: () => (accountsLive.busy.get() ? ACCOUNTS_BUSY_REASON : null) });

const NOW = 1_760_000_000_000;
const DAY = 86_400_000;

const SETUP: AccountSetup = { connected: "yes", claude: { program: true, signedIn: true } };

const ident = (email: string, extra: Record<string, unknown> = {}) => ({ accountUuid: `u-${email}`, email, orgName: "Acme", planLabel: "Max 20x", ...extra });
const lrow = (over: Partial<ClaudeLoginRow> & { id: string }): ClaudeLoginRow => ({
  identity: ident(`${over.id}@example.com`),
  enabled: true,
  standing: { state: "ready" },
  signedIn: true,
  addedAt: NOW - 30 * DAY,
  ...over,
});
const own = (over: Partial<ClaudeLoginRow> = {}): ClaudeLoginRow =>
  lrow({ id: "default", identity: ident("own@example.com", { accountUuid: "u-own", orgName: "Home", planLabel: "Pro" }), addedAt: undefined, ...over });

const NAMES: Record<string, string> = {
  anthropic: "Anthropic",
  openai: "OpenAI",
  "ollama-cloud": "Ollama Cloud",
  deepseek: "DeepSeek",
  zai: "Z.ai",
  fireworks: "Fireworks",
  groq: "Groq",
  together: "Together",
};
const TABS: Record<string, ProviderKeyRow["tab"]> = {
  anthropic: "claude",
  openai: "openai",
  "ollama-cloud": "ollama-cloud",
  deepseek: "deepseek",
  zai: "zai",
  fireworks: "fireworks",
};
const krow = (provider: string, over: Partial<ProviderKeyRow> = {}): ProviderKeyRow => ({
  provider,
  name: NAMES[provider] ?? provider,
  tab: TABS[provider] ?? "other",
  saved: false,
  source: "none",
  envSet: false,
  status: "nokey",
  checkable: true,
  providerEnabled: true,
  ...over,
});

const defaultRows = (): ProviderKeyRow[] => [
  krow("anthropic", { saved: true, last4: "abcd", source: "saved", status: "connected", lastCheck: { at: NOW - 90_000, result: "accepted" }, envName: "ANTHROPIC_API_KEY" }),
  krow("openai", { envName: "OPENAI_API_KEY" }),
  krow("ollama-cloud", { saved: true, last4: "o123", source: "saved", status: "saved", checkable: false }),
  krow("deepseek", { saved: true, last4: "d123", source: "saved", status: "connected" }),
  krow("zai", { saved: true, last4: "z123", source: "saved", status: "refused", checkable: false }),
  krow("fireworks", { status: "unchecked" }),
];
const keysInfo = (o: Partial<ProviderKeysInfo> = {}): ProviderKeysInfo => ({
  rows: defaultRows(),
  others: [
    { id: "groq", name: "Groq" },
    { id: "together", name: "Together" },
  ],
  revealAllowed: true,
  meshSharesLogins: false,
  signIns: { claude: true, openai: false },
  ...o,
});

const claudeInfo = (o: Partial<ClaudeAccountsInfo> = {}): ClaudeAccountsInfo => ({
  device: { id: "self", label: "Workstation" },
  logins: [own()],
  elsewhere: [],
  flow: null,
  ...o,
});

const loginFacts = () => {
  const a1 = lrow({ id: "l-1", label: "Work", identity: ident("work@example.com", { accountUuid: "u-work" }), addedAt: NOW - 20 * DAY });
  const a2 = lrow({ id: "l-2", identity: ident("work@example.com", { accountUuid: "u-work" }), enabled: false, addedAt: NOW - 19 * DAY });
  const a3 = lrow({
    id: "l-3",
    label: "Broken",
    identity: ident("own@example.com", { accountUuid: "u-own" }),
    standing: { state: "limited", until: NOW + 3_600_000, window: "five_hour" },
    addedAt: NOW - 18 * DAY,
  });
  const a4 = lrow({ id: "l-4", label: "Expired", identity: ident("exp@example.com", { accountUuid: "u-exp" }), standing: { state: "auth", message: "Sign-in failed." }, addedAt: NOW - 17 * DAY });
  const a5 = lrow({ id: "l-5", label: "Gone", identity: ident("gone@example.com", { accountUuid: "u-gone" }), signedIn: false, addedAt: NOW - 16 * DAY });
  const a6 = lrow({
    id: "l-6",
    label: "Reserved",
    identity: ident("res@example.com", { accountUuid: "u-res" }),
    reservedFor: { group: "g1", label: "Team A" },
    addedAt: NOW - 15 * DAY,
  });
  const weekly = (id: string, window: string, label: string) =>
    lrow({
      id,
      label,
      identity: ident(`${id}@example.com`, { accountUuid: `u-${id}` }),
      standing: { state: "limited", until: NOW + 7_200_000, ...(window ? { window } : {}) },
      addedAt: NOW - 14 * DAY,
    });
  return [
    own({ standing: { state: "auth", message: "Keychain locked." } }),
    a1,
    a2,
    a3,
    a4,
    a5,
    a6,
    weekly("l-w1", "seven_day", "Week Limit"),
    weekly("l-w2", "seven_day_opus", "Opus Limit"),
    weekly("l-w3", "seven_day_sonnet", "Sonnet Limit"),
    weekly("l-w4", "", "Usage Limit"),
  ];
};

const poolLogin = (id: string, over: Partial<ClaudePoolLogin> = {}): ClaudePoolLogin => ({
  id,
  identity: ident(`${id}@example.com`),
  addedAt: NOW - 10 * DAY,
  enabled: true,
  holder: { device: "self", label: "This device", free: true, stuck: false, since: NOW - DAY },
  pin: null,
  standing: { state: "ready" },
  ...over,
});

function poolOn(): ClaudePoolInfo {
  const laptop = { id: "d-laptop", label: "Laptop", self: false, up: true, logins: ["p-2"] };
  const offline = { id: "d-off", label: "Offline Mac", self: false, up: false, logins: [] };
  const apart = { id: "d-apart", label: "Apart", self: false, up: true, logins: [] };
  const denied = { id: "d-denied", label: "Denied", self: false, up: true, logins: [] };
  const a = ident("a@example.com", { accountUuid: "u-a" });
  const logins: ClaudePoolLogin[] = [
    poolLogin("p-free", {
      label: "Free One",
      identity: a,
      usage: { fiveHour: 42, sevenDay: 18, fiveHourResetsAt: NOW + 3_600_000, sevenDayResetsAt: NOW + DAY, at: NOW - 60_000 },
    }),
    poolLogin("p-2", {
      identity: a,
      holder: { device: "d-laptop", label: "Laptop", free: false, stuck: false, since: NOW - 3_600_000 },
    }),
    poolLogin("p-here", { label: "Here", holder: { device: "self", label: "This device", free: false, stuck: false, since: NOW - 3_600_000 } }),
    poolLogin("p-stuck", {
      label: "Stuck One",
      holder: { device: "d-off", label: "Offline Mac", free: false, stuck: true, since: NOW - DAY },
      standing: { state: "auth", message: "Keychain locked." },
    }),
    poolLogin("p-apart", { label: "Apart One", holder: { device: "d-apart", label: "Apart", free: false, stuck: false, since: NOW - DAY, access: "not-shared" } }),
    poolLogin("p-denied", { label: "Denied One", holder: { device: "d-denied", label: "Denied", free: false, stuck: false, since: NOW - DAY, access: "denied" } }),
    poolLogin("p-return", { holder: { device: "d-laptop", label: "Laptop", free: false, stuck: false, since: NOW - DAY }, returnAsked: true, returnAskedAt: NOW - 60_000 }),
    poolLogin("p-expired", { holder: { device: "d-laptop", label: "Laptop", free: false, stuck: false, since: NOW - DAY }, returnExpired: true }),
    poolLogin("p-canthand", { holder: { device: "self", label: "This device", free: true, stuck: false, since: NOW - DAY }, cantHandOver: { reason: "keychain-locked", at: NOW - 60_000 } }),
    poolLogin("p-cantreturn", { holder: { device: "d-laptop", label: "Laptop", free: false, stuck: false, since: NOW - DAY }, cantHandOver: { reason: "keychain-timeout", at: NOW - 60_000 } }),
    poolLogin("p-draining", { moving: { op: "leave", state: "draining", reason: "limit" } }),
    poolLogin("p-waiting", { moving: { op: "leave", state: "sending", reason: "user" } }),
    poolLogin("p-leaving", { moving: { op: "leave", state: "done" } }),
    poolLogin("p-arriving", { moving: { op: "borrow", state: "moving" } }),
    poolLogin("p-lent", { moving: { op: "lend", state: "moving" } }),
    poolLogin("p-unknown", { identity: null, label: undefined }),
  ];
  return {
    self: "self",
    keeper: { id: "self", label: "This device", up: true },
    devices: [
      { id: "self", label: "This device", self: true, up: true, logins: ["p-here"] },
      laptop,
      offline,
      apart,
      denied,
    ],
    logins,
  };
}

const openaiInfo = (o: Partial<OpenAiAccountInfo> = {}): OpenAiAccountInfo => ({
  signedIn: false,
  codexAppSignedIn: false,
  meshSharesLogins: false,
  apiKeysOnly: false,
  flow: null,
  ...o,
});
const usageOk = (o: Partial<UsageProvider> = {}): UsageProvider => ({ id: "openai", state: "ok", windows: [], plan: "plus", auth: { kind: "oauth", source: "pi" }, ...o });

const antiInfo = (o: Partial<AntigravityInfo> = {}): AntigravityInfo => ({ enabled: true, status: null, usage: null, checking: false, ...o });

type OpenPart = "claude" | "openai" | "antigravity" | "ollama-cloud" | "deepseek" | "zai" | "fireworks" | "other";

interface World {
  open?: OpenPart | null;
  claude?: ClaudeAccountsInfo | null;
  keys?: ProviderKeysInfo | null;
  openai?: OpenAiAccountInfo | null;
  anti?: AntigravityInfo | null;
  setup?: AccountSetup;
}

async function world(o: World = {}) {
  const S = accountsScreenState;
  S.clearConfirms();
  accountsLive.busy.set(false);
  S.ui.claudeFlow[1](null);
  S.ui.claudeCode[1]("");
  S.ui.claudeCopied[1](false);
  S.ui.flowTarget[1](null);
  S.ui.openaiFlow[1](null);
  S.ui.openaiAnswer[1]("");
  S.ui.openaiCopied[1](false);
  S.ui.openaiAnswering[1](false);
  S.ui.usage[1](undefined);
  S.ui.keyShown[1]({});
  S.ui.keyRefused[1]({});
  S.ui.keyError[1]({});
  S.ui.keyBusy[1]({});
  S.ui.keyReplacing[1]({});
  S.ui.keyCopied[1]({});
  S.ui.keyCopyFailed[1]({});
  S.ui.antiBusy[1](false);
  S.ui.antiError[1](null);
  S.ui.actionError[1](null);
  S.ui.renaming[1](null);
  // Every login's row open: its buttons and pin are drawn only then.
  S.ui.openLogins[1](new Set([...(o.claude?.logins ?? []), ...(o.claude?.pool?.logins ?? [])].map((l) => l.id)));
  S.ui.cli[1](null);
  S.ui.fireworks[1]({ status: undefined, loadError: null, askError: null, due: NOW });
  S.ui.now[1](NOW);
  S.ui.open[1](o.open ?? null);
  S.ui.scroll[1](null);
  accountsLive.opened.set(new Set(["claude", "openai", "antigravity", "ollama-cloud", "deepseek", "zai", "fireworks", "other"]));
  accountsLive.keys.set(o.keys === undefined ? keysInfo() : o.keys);
  accountsLive.claude.set(o.claude === undefined ? null : o.claude);
  accountsLive.openai.set(o.openai === undefined ? null : o.openai);
  accountsLive.anti.set(o.anti === undefined ? null : o.anti);
  await readAccountSetup(async () => o.setup ?? SETUP);
  return S;
}

const waitingAsk = () => new Promise<never>(() => {});
const confirm = (id: string, b: ActionBinding) => {
  void b.press(waitingAsk);
  return { actions: { [id]: b } as Record<string, ActionBinding> };
};

const CLI_FOUND = { loading: false, text: "Claude Code CLI 2.0.1 · 4 models in the picker.", error: null };

export const ACCOUNTS_STATES: R1States = {
  "claude-local": {
    shows: [
      "accounts.claude-logins#intro",
      "accounts.claude-logins#name",
      "accounts.claude-logins#standing",
      "accounts.claude-logins#used-by",
      "accounts.claude-logins#rename",
      "accounts.claude-order#move",
      "accounts.claude-logins",
      "accounts.clear-login",
      "accounts.remove-login",
      "accounts.claude-order#own-login",
      "accounts.claude-order",
      "accounts.claude-order#keychain",
      "accounts.claude-order#other-devices",
      "accounts.add-login#intro",
      "accounts.add-login",
      "accounts.claude-cli",
      "accounts.api-keys#chip",
      "accounts.api-keys#billing",
      "accounts.api-keys#in-use",
      "accounts.api-keys#masked",
      "accounts.api-keys#show",
      "accounts.api-keys#show-here-only",
      "accounts.api-keys#replace",
      "accounts.remove-key",
      "accounts.test-key#last-check",
      "accounts.test-key",
    ],
    enter: async () => {
      const S = await world({
        open: "claude",
        claude: claudeInfo({
          logins: loginFacts(),
          usedBy: { "l-1": ["Project Acme", "Organization Fold"], default: ["Project Home"] },
          elsewhere: [
            { id: "e-1", device: "d2", identity: ident("else@example.com") },
            { id: "e-2", device: null, identity: null },
          ],
          claudeOwnLoginUnreadable: true,
        }),
        keys: keysInfo({ revealAllowed: false }),
      });
      S.ui.cli[1](CLI_FOUND);
      return {};
    },
  },
  "claude-rename": {
    shows: ["accounts.claude-logins#rename", "accounts.claude-logins#rename-keys"],
    enter: async () => {
      const S = await world({
        open: "claude",
        claude: claudeInfo({ logins: [own(), lrow({ id: "l-2", identity: ident("work@example.com", { accountUuid: "u-work" }) })] }),
      });
      S.ui.renaming[1]("l-2");
      return {};
    },
  },
  "claude-remove-confirm": {
    shows: ["accounts.remove-login#confirm"],
    enter: async () => {
      const S = await world({
        open: "claude",
        claude: claudeInfo({
          logins: [own(), lrow({ id: "l-1", label: "Work" })],
          usedBy: { "l-1": ["Project Acme"] },
        }),
      });
      return confirm("accounts.remove-login", S.bindings.login("l-1", false).remove);
    },
  },
  "claude-busy": {
    shows: ["accounts.claude-logins#busy", "accounts.add-login"],
    enter: async () => {
      const S = await world({ open: "claude", claude: claudeInfo({ logins: [own(), lrow({ id: "l-1", label: "Work" })] }) });
      S.ui.claudeBusy[1](true);
      return {};
    },
  },
  "claude-error": {
    shows: [
      "accounts.claude-logins#unreadable",
      "accounts.claude-logins#action-failed",
      "accounts.claude-logins#reservations-unreadable",
      "accounts.claude-order#other-devices",
      "accounts.add-login#intro",
      "accounts.claude-order#own-login",
    ],
    enter: async () => {
      const S = await world({
        open: "claude",
        claude: claudeInfo({
          logins: [own({ identity: { accountUuid: "u-own", orgName: "Home", planLabel: "Pro" }, standing: { state: "ready" } })],
          error: "The accounts file has a bad line.",
          reservationsUnreadable: true,
          claudeOwnLoginUnreadable: true,
          elsewhere: [{ id: "e-1", device: "d2", identity: ident("else@example.com") }],
        }),
        setup: { connected: "no", claude: { program: true, signedIn: false } },
      });
      S.ui.actionError[1]("That didn't work.");
      return {};
    },
  },
  "claude-not-installed": {
    shows: ["accounts.add-login#not-installed", "accounts.add-login#intro"],
    enter: async () => {
      await world({
        open: "claude",
        claude: claudeInfo(),
        setup: { connected: "no", claude: { program: false, signedIn: false } },
      });
      return {};
    },
  },
  "claude-flow-starting": {
    shows: ["accounts.add-login#starting"],
    enter: async () => {
      const S = await world({ open: "claude", claude: claudeInfo() });
      S.ui.claudeFlow[1]({ state: "starting" });
      return {};
    },
  },
  "claude-flow-code": {
    shows: ["accounts.add-login#code", "accounts.add-login#code-keys"],
    enter: async () => {
      const S = await world({ open: "claude", claude: claudeInfo() });
      S.ui.claudeFlow[1]({ state: "waiting", url: "https://console.anthropic.com/oauth/authorize?code=xyz", error: "That code was already used." });
      S.ui.claudeCode[1]("abc-code");
      return {};
    },
  },
  "claude-flow-copied": {
    shows: ["accounts.add-login#code"],
    enter: async () => {
      const S = await world({ open: "claude", claude: claudeInfo() });
      S.ui.claudeFlow[1]({ state: "waiting", url: "https://console.anthropic.com/oauth/authorize?code=xyz" });
      S.ui.claudeCopied[1](true);
      return {};
    },
  },
  "claude-flow-finishing": {
    shows: ["accounts.add-login#code"],
    enter: async () => {
      const S = await world({ open: "claude", claude: claudeInfo() });
      S.ui.claudeFlow[1]({ state: "finishing" });
      S.ui.claudeCode[1]("abc-code");
      return {};
    },
  },
  "claude-flow-done": {
    shows: ["accounts.add-login#done"],
    enter: async () => {
      const S = await world({ open: "claude", claude: claudeInfo({ logins: [own()] }) });
      S.ui.claudeFlow[1]({
        state: "done",
        login: lrow({ id: "l-1", label: "Work", identity: ident("work@example.com", { orgName: "Acme", planLabel: "Max 20x" }) }),
        sharedAccount: true,
      });
      return {};
    },
  },
  "claude-flow-again": {
    shows: ["accounts.add-login#done"],
    enter: async () => {
      const S = await world({ open: "claude", claude: claudeInfo({ logins: [own(), lrow({ id: "l-1", label: "Work" })] }) });
      S.ui.flowTarget[1]("l-1");
      S.ui.claudeFlow[1]({ state: "done", login: lrow({ id: "l-1", label: "Work" }), sharedAccount: false });
      return {};
    },
  },
  "claude-flow-failed": {
    shows: ["accounts.add-login#failed"],
    enter: async () => {
      const S = await world({ open: "claude", claude: claudeInfo() });
      S.ui.claudeFlow[1]({ state: "failed", error: "The code was refused." });
      return {};
    },
  },
  "claude-pool": {
    shows: [
      "accounts.pool-logins#intro",
      "accounts.pool-keeper",
      "accounts.pool-keeper#about",
      "accounts.pool-order#account",
      "accounts.pool-order#order",
      "accounts.pool-logins#where",
      "accounts.pool-logins#moving",
      "accounts.pool-logins",
      "accounts.return-login",
      "accounts.pool-logins#open-mesh",
      "accounts.sign-in-again",
      "accounts.remove-login",
    ],
    enter: async () => {
      const S = await world({
        open: "claude",
        claude: claudeInfo({
          logins: [own()],
          pool: poolOn(),
          usedBy: { "p-free": ["Project Acme"], "p-2": ["Project Acme"] },
        }),
      });
      S.ui.cli[1](CLI_FOUND);
      return {};
    },
  },
  "claude-pool-offline": {
    shows: ["accounts.pool-keeper#about", "accounts.pool-logins#where", "accounts.pool-logins#moving"],
    enter: async () => {
      const pool = poolOn();
      pool.keeper = { id: "d-off", label: "Offline Mac", up: false };
      pool.devices = pool.devices.map((d) => (d.id === "d-off" ? { ...d, up: false } : d));
      await world({ open: "claude", claude: claudeInfo({ logins: [own()], pool }) });
      return {};
    },
  },
  "claude-pool-empty": {
    shows: ["accounts.pool-logins#empty", "accounts.pool-keeper"],
    enter: async () => {
      const pool = poolOn();
      pool.logins = [];
      pool.keeper = { id: null, label: "", up: true };
      await world({ open: "claude", claude: claudeInfo({ logins: [own()], pool }) });
      return {};
    },
  },
  "claude-pool-keys-only": {
    shows: ["accounts.pool-logins#keys-only"],
    enter: async () => {
      const pool = poolOn();
      pool.apiKeysOnly = true;
      await world({ open: "claude", claude: claudeInfo({ logins: [own()], pool }) });
      return {};
    },
  },
  "claude-pool-remove-confirm": {
    shows: ["accounts.remove-login#pool-confirm"],
    enter: async () => {
      const S = await world({
        open: "claude",
        claude: claudeInfo({ logins: [own()], pool: poolOn(), usedBy: { "p-2": ["Project Acme"] } }),
      });
      return confirm("accounts.remove-login", S.bindings.login("p-2", true).remove);
    },
  },
  "claude-takeback": {
    shows: ["accounts.take-back#list", "accounts.take-back"],
    enter: async () => {
      await world({
        open: "claude",
        claude: claudeInfo({
          logins: [own()],
          handedOver: [
            { id: "h1", email: "m1@example.com", plan: "Max 20x", peer: "peer1", peerLabel: "Studio", at: NOW - 5 * DAY, group: "g" },
            { id: "h2", email: "m2@example.com", plan: "Pro", peer: "peer1", peerLabel: "Studio", at: NOW - 4 * DAY, group: "g", unlinked: true },
            { id: "h3", email: "m3@example.com", plan: "Pro", peer: "peer2", peerLabel: "Studio", at: NOW - 3 * DAY, group: "g", releasePending: true },
            { id: "h4", email: "m4@example.com", plan: "Pro", peer: "peer2", peerLabel: "Studio", at: NOW - 2 * DAY, group: "g", releasePending: true, unlinked: true },
          ],
        }),
      });
      return {};
    },
  },
  "claude-takeback-waiting": {
    shows: ["accounts.take-back"],
    loading: ["accounts.take-back"],
    enter: async () => {
      const login = { id: "h-wait-1", email: "w@example.com", plan: "Pro", peer: "peer1", peerLabel: "Studio", at: NOW - 5 * DAY, group: "g" };
      await world({ open: "claude", claude: claudeInfo({ logins: [own()], handedOver: [login] }) });
      void takeBackLogin(login, () => new Promise<never>(() => {}));
      return {};
    },
  },
  "claude-cli-states": {
    shows: ["accounts.claude-cli"],
    enter: async () => {
      const S = await world({ open: "claude", claude: claudeInfo() });
      S.ui.cli[1]({ loading: true, text: null, error: null });
      return {};
    },
  },
  "claude-cli-nomodels": {
    shows: ["accounts.claude-cli"],
    enter: async () => {
      const S = await world({ open: "claude", claude: claudeInfo() });
      S.ui.cli[1]({ loading: false, text: "Claude Code CLI 2.0.1 found, but no models are registered yet — start a session, or restart the server.", error: null });
      return {};
    },
  },
  "claude-cli-error": {
    shows: ["accounts.claude-cli"],
    enter: async () => {
      const S = await world({ open: "claude", claude: claudeInfo() });
      S.ui.cli[1]({ loading: false, text: null, error: "Claude Code CLI: couldn't check." });
      return {};
    },
  },
  "claude-key-reveal": {
    shows: [
      "accounts.api-keys#masked",
      "accounts.api-keys#show",
      "accounts.api-keys#replace",
      "accounts.api-keys#shared",
      "accounts.api-keys#provider-off",
      "accounts.api-keys#in-use",
    ],
    enter: async () => {
      const rows = defaultRows().map((r): ProviderKeyRow =>
        r.provider === "anthropic" ? { ...r, envSet: true, providerEnabled: false, lastCheck: undefined } : r,
      );
      const S = await world({
        open: "claude",
        claude: claudeInfo(),
        keys: keysInfo({ rows, revealAllowed: true, meshSharesLogins: true }),
      });
      S.ui.keyShown[1]({ anthropic: "sk-ant-secret-value" });
      S.ui.keyCopied[1]({ anthropic: true });
      return {};
    },
  },
  "key-revealed": {
    shows: ["accounts.api-keys#show", "accounts.api-keys#masked"],
    enter: async () => {
      const S = await world({ open: "claude", claude: claudeInfo(), keys: keysInfo({ rows: defaultRows(), revealAllowed: true }) });
      S.ui.keyShown[1]({ anthropic: "sk-ant-secret-value" });
      return {};
    },
  },
  "key-unchecked": {
    shows: ["accounts.api-keys#chip"],
    enter: async () => {
      const rows = defaultRows().map((r): ProviderKeyRow => (r.provider === "deepseek" ? krow("deepseek", { status: "unchecked" }) : r));
      await world({ open: "deepseek", keys: keysInfo({ rows, revealAllowed: false }) });
      return {};
    },
  },
  "key-remove-confirm-plain": {
    shows: ["accounts.remove-key#confirm"],
    enter: async () => {
      const S = await world({
        open: "deepseek",
        keys: keysInfo({ meshSharesLogins: false, rows: defaultRows().map((r): ProviderKeyRow => (r.provider === "deepseek" ? { ...r, envName: "DEEPSEEK_API_KEY", envSet: false } : r)) }),
      });
      return confirm("accounts.remove-key", S.bindings.key("deepseek").remove);
    },
  },
  "key-paste": {
    shows: ["accounts.api-keys", "accounts.api-keys#save", "accounts.api-keys#in-use"],
    enter: async () => {
      const rows = defaultRows().map((r): ProviderKeyRow =>
        r.provider === "deepseek"
          ? krow("deepseek", { source: "env", envName: "DEEPSEEK_API_KEY", envSet: true, status: "connected", lastCheck: { at: NOW - 60_000, result: "accepted" } })
          : r,
      );
      await world({ open: "deepseek", keys: keysInfo({ rows, revealAllowed: false }) });
      return {};
    },
  },
  "key-checking": {
    shows: ["accounts.test-key#last-check"],
    enter: async () => {
      const rows = defaultRows().map((r): ProviderKeyRow => (r.provider === "deepseek" ? { ...r, lastCheck: undefined } : r));
      const S = await world({ open: "deepseek", keys: keysInfo({ rows }) });
      S.ui.keyBusy[1]({ deepseek: "test" });
      return {};
    },
  },
  "key-refused": {
    shows: [
      "accounts.api-keys#refused",
      "accounts.api-keys#action-failed",
      "accounts.api-keys#copy-failed",
      "accounts.api-keys#cancel",
      "accounts.api-keys#save",
      "accounts.test-key#last-check",
    ],
    enter: async () => {
      const rows = defaultRows().map((r): ProviderKeyRow =>
        r.provider === "zai"
          ? { ...r, checkable: true, lastCheck: { at: NOW - 60_000, result: "refused", reason: "Quota exceeded." } }
          : r,
      );
      const S = await world({ open: "zai", keys: keysInfo({ rows, revealAllowed: false }) });
      S.ui.keyRefused[1]({ zai: "That key was refused." });
      S.ui.keyReplacing[1]({ zai: true });
      S.ui.keyError[1]({ zai: "Couldn't reach the server." });
      S.ui.keyCopyFailed[1]({ zai: "Couldn't copy the key. Select it in the field and copy it instead." });
      S.ui.keyBusy[1]({ zai: "save" });
      return {};
    },
  },
  "key-saving": {
    shows: ["accounts.api-keys#save", "accounts.api-keys#chip"],
    enter: async () => {
      const rows = defaultRows().map((r): ProviderKeyRow => (r.provider === "ollama-cloud" ? { ...r, saved: false, last4: undefined, source: "none", status: "nokey", checkable: false } : r));
      const S = await world({ open: "ollama-cloud", keys: keysInfo({ rows, revealAllowed: false }) });
      S.ui.keyBusy[1]({ "ollama-cloud": "save" });
      return {};
    },
  },
  "key-saved-show": {
    shows: ["accounts.api-keys#masked", "accounts.api-keys#show", "accounts.test-key#last-check", "accounts.test-key", "accounts.remove-key"],
    enter: async () => {
      const rows = defaultRows().map((r): ProviderKeyRow => (r.provider === "deepseek" ? { ...r, lastCheck: undefined } : r));
      await world({ open: "deepseek", keys: keysInfo({ rows, revealAllowed: true }) });
      return {};
    },
  },
  "key-check-unreachable": {
    shows: ["accounts.test-key#last-check"],
    enter: async () => {
      const rows = defaultRows().map((r): ProviderKeyRow =>
        r.provider === "ollama-cloud" ? { ...r, checkable: true, lastCheck: { at: NOW - 60_000, result: "unreachable", reason: "timed out" } } : r,
      );
      await world({ open: "ollama-cloud", keys: keysInfo({ rows }) });
      return {};
    },
  },
  "key-other-sign-in": {
    shows: ["accounts.api-keys#other-sign-in", "accounts.api-keys", "accounts.api-keys#save"],
    enter: async () => {
      const rows = defaultRows().map((r): ProviderKeyRow =>
        r.provider === "deepseek" ? krow("deepseek", { otherSignIn: true, saved: false, source: "none", envName: "DEEPSEEK_API_KEY" }) : r,
      );
      await world({ open: "deepseek", keys: keysInfo({ rows, revealAllowed: false }) });
      return {};
    },
  },
  "key-remove-confirm": {
    shows: ["accounts.remove-key#confirm"],
    enter: async () => {
      const S = await world({
        open: "deepseek",
        keys: keysInfo({ meshSharesLogins: true, rows: defaultRows().map((r): ProviderKeyRow => (r.provider === "deepseek" ? { ...r, envSet: true } : r)) }),
      });
      return confirm("accounts.remove-key", S.bindings.key("deepseek").remove);
    },
  },
  "fireworks-remove-confirm": {
    shows: ["accounts.remove-key#confirm"],
    enter: async () => {
      const S = await world({
        open: "fireworks",
        keys: keysInfo({ rows: defaultRows().map((r): ProviderKeyRow => (r.provider === "fireworks" ? { ...r, saved: true, last4: "fw12", source: "saved", status: "connected", envSet: true, envName: "FIREWORKS_API_KEY" } : r)) }),
      });
      return confirm("accounts.remove-key", S.bindings.key("fireworks").remove);
    },
  },
  "fireworks-none": {
    shows: ["accounts.test-key#fireworks-none", "accounts.test-key#fireworks-check", "accounts.test-key#fireworks-us"],
    enter: async () => {
      const S = await world({
        open: "fireworks",
        keys: keysInfo({
          rows: defaultRows().map((r): ProviderKeyRow => (r.provider === "fireworks" ? { ...r, saved: true, last4: "fw12", source: "saved", status: "connected" } : r)),
        }),
      });
      S.ui.fireworks[1]({
        status: {
          provider: "fireworks",
          enabled: true,
          checking: false,
          hasKey: true,
          checkedAt: NOW - 60_000,
          usOnly: true,
          models: [{ ref: "fireworks/x", name: "X", state: "refused", reason: "no access" }],
        },
        loadError: null,
        askError: null,
        due: NOW,
      });
      return {};
    },
  },
  "fireworks-command": {
    shows: ["accounts.test-key#fireworks-check", "accounts.api-keys#masked"],
    enter: async () => {
      const rows = defaultRows().map((r): ProviderKeyRow =>
        r.provider === "fireworks" ? krow("fireworks", { saved: true, command: true, source: "saved", status: "connected", checkable: true }) : r,
      );
      await world({ open: "fireworks", keys: keysInfo({ rows }) });
      return {};
    },
  },
  "fireworks-load-error": {
    shows: ["accounts.test-key#fireworks-check"],
    enter: async () => {
      const S = await world({
        open: "fireworks",
        keys: keysInfo({ rows: defaultRows().map((r): ProviderKeyRow => (r.provider === "fireworks" ? { ...r, saved: true, last4: "fw12", source: "saved", status: "connected" } : r)) }),
      });
      S.ui.fireworks[1]({ status: undefined, loadError: "HTTP 500", askError: null, due: NOW });
      return {};
    },
  },
  "other-provider": {
    shows: ["accounts.api-keys#other-intro", "frame:accounts#scope", "accounts.api-keys#other-row"],
    enter: async () => {
      await world({
        open: "other",
        keys: keysInfo({
          rows: [
            ...defaultRows(),
            krow("groq", { saved: true, last4: "gr12", source: "saved", status: "connected", checkable: false }),
            krow("together", { saved: true, last4: "tg12", source: "saved", status: "connected", checkable: false }),
          ],
        }),
      });
      return {};
    },
  },
  "openai-signed-out": {
    shows: [
      "accounts.openai-sign-in#intro",
      "accounts.openai",
      "accounts.openai-sign-in",
      "accounts.api-keys#chip",
      "accounts.api-keys#billing",
      "accounts.api-keys#in-use",
    ],
    enter: async () => {
      await world({ open: "openai", openai: openaiInfo({ codexAppSignedIn: true }) });
      return {};
    },
  },
  "openai-signed-in": {
    shows: ["accounts.openai", "accounts.openai-sign-out"],
    enter: async () => {
      const S = await world({
        open: "openai",
        openai: openaiInfo({ signedIn: true, email: "me@example.com", expiresAt: NOW + 1_800_000, apiKeysOnly: true }),
      });
      S.ui.usage[1](usageOk());
      return {};
    },
  },
  "openai-mesh": {
    shows: ["accounts.openai-sign-in#intro"],
    enter: async () => {
      await world({ open: "openai", openai: openaiInfo({ meshSharesLogins: true }) });
      return {};
    },
  },
  "openai-sign-in-again": {
    shows: ["accounts.openai", "accounts.openai-sign-in"],
    enter: async () => {
      const S = await world({
        open: "openai",
        openai: openaiInfo({ signedIn: true, email: "me@example.com" }),
      });
      S.ui.usage[1](usageOk({ state: "expired", auth: { kind: "oauth", source: "pi", expired: true } }));
      return {};
    },
  },
  "openai-signout-confirm": {
    shows: ["accounts.openai-sign-out#confirm"],
    enter: async () => {
      const S = await world({ open: "openai", openai: openaiInfo({ signedIn: true, email: "me@example.com" }) });
      return confirm("accounts.openai-sign-out", S.bindings.openaiSignOut);
    },
  },
  "openai-signout-confirm-mesh": {
    shows: ["accounts.openai-sign-out#confirm"],
    enter: async () => {
      const S = await world({ open: "openai", openai: openaiInfo({ signedIn: true, meshSharesLogins: true }) });
      return confirm("accounts.openai-sign-out", S.bindings.openaiSignOut);
    },
  },
  "openai-flow-starting": {
    shows: ["accounts.openai-sign-in#starting"],
    enter: async () => {
      const S = await world({ open: "openai", openai: openaiInfo() });
      S.ui.openaiFlow[1]({ state: "starting" });
      return {};
    },
  },
  "openai-flow-code": {
    shows: ["accounts.openai-sign-in#by-code"],
    enter: async () => {
      const S = await world({ open: "openai", openai: openaiInfo() });
      S.ui.openaiFlow[1]({ state: "code", userCode: "ABCD-EFGH", url: "https://auth.openai.com/codex", expiresAt: NOW + 900_000 });
      return {};
    },
  },
  "openai-flow-browser": {
    shows: ["accounts.openai-sign-in#by-browser"],
    enter: async () => {
      const S = await world({ open: "openai", openai: openaiInfo() });
      S.ui.openaiFlow[1]({
        state: "browser",
        url: "https://auth.openai.com/authorize?client_id=abc",
        expiresAt: NOW + 900_000,
        refused: "Code sign-in is unavailable.",
        error: "That isn't a callback address.",
      });
      S.ui.openaiAnswer[1]("http://localhost:1455/auth/callback?code=abc");
      return {};
    },
  },
  "openai-flow-finishing": {
    shows: ["accounts.openai-sign-in#done"],
    enter: async () => {
      const S = await world({ open: "openai", openai: openaiInfo() });
      S.ui.openaiFlow[1]({ state: "finishing" });
      return {};
    },
  },
  "openai-flow-done": {
    shows: ["accounts.openai-sign-in#done"],
    enter: async () => {
      const S = await world({ open: "openai", openai: openaiInfo() });
      S.ui.openaiFlow[1]({ state: "done", email: "me@example.com" });
      return {};
    },
  },
  "openai-flow-expired": {
    shows: ["accounts.openai-sign-in#expired"],
    enter: async () => {
      const S = await world({ open: "openai", openai: openaiInfo() });
      S.ui.openaiFlow[1]({ state: "expired" });
      return {};
    },
  },
  "openai-flow-failed": {
    shows: ["accounts.openai-sign-in#failed"],
    enter: async () => {
      const S = await world({ open: "openai", openai: openaiInfo() });
      S.ui.openaiFlow[1]({ state: "failed", error: "The sign-in ended." });
      return {};
    },
  },
  "anti-signed-in": {
    shows: [
      "accounts.antigravity#intro",
      "accounts.antigravity#status",
      "accounts.antigravity-check",
      "accounts.antigravity#usage",
    ],
    enter: async () => {
      await world({
        open: "antigravity",
        anti: antiInfo({
          status: { state: "signed-in", version: "1.2.3", plan: "Google AI Pro", checkedAt: NOW - 120_000 },
          usage: {
            fetchedAt: NOW - 120_000,
            nextFetchAt: NOW + 900_000,
            groups: [
              {
                name: "Gemini Models",
                models: "gemini-2.5-pro",
                buckets: [
                  { id: "b1", name: "5h Limit Remaining", window: "5h", remaining: 0.1, resetsAt: new Date(NOW + 3_600_000).toISOString() },
                  { id: "b2", name: "Weekly Limit Remaining", window: "weekly", remaining: 0, resetsAt: new Date(NOW + DAY).toISOString() },
                  { id: "b3", name: "Custom Window", window: "custom", remaining: 0.5 },
                ],
              },
            ],
          },
        }),
      });
      return {};
    },
  },
  "anti-not-installed": {
    shows: ["accounts.antigravity#status", "accounts.antigravity#what-to-do"],
    enter: async () => {
      await world({ open: "antigravity", anti: antiInfo({ status: { state: "not-installed", checkedAt: NOW - 1_000 } }) });
      return {};
    },
  },
  "anti-too-old": {
    shows: ["accounts.antigravity#status", "accounts.antigravity#what-to-do"],
    enter: async () => {
      await world({ open: "antigravity", anti: antiInfo({ status: { state: "too-old", version: "1.0.0", checkedAt: NOW - 1_000 } }) });
      return {};
    },
  },
  "anti-not-signed-in": {
    shows: ["accounts.antigravity#status", "accounts.antigravity#what-to-do"],
    enter: async () => {
      await world({ open: "antigravity", anti: antiInfo({ status: { state: "not-signed-in", checkedAt: NOW - 1_000 } }) });
      return {};
    },
  },
  "anti-error": {
    shows: ["accounts.antigravity#status", "accounts.antigravity#what-to-do"],
    enter: async () => {
      await world({ open: "antigravity", anti: antiInfo({ status: { state: "error", reason: "agy didn't answer", checkedAt: NOW - 1_000 } }) });
      return {};
    },
  },
  "anti-off": {
    shows: ["accounts.antigravity#status"],
    enter: async () => {
      await world({ open: "antigravity", anti: antiInfo({ status: { state: "off", checkedAt: NOW - 1_000 } }) });
      return {};
    },
  },
  "anti-unchecked": {
    shows: ["accounts.antigravity#status", "accounts.antigravity#what-to-do"],
    enter: async () => {
      await world({ open: "antigravity", anti: antiInfo({ status: null }) });
      return {};
    },
  },
  "anti-checking": {
    shows: ["accounts.antigravity-check"],
    enter: async () => {
      await world({
        open: "antigravity",
        anti: antiInfo({ status: { state: "signed-in", version: "1.2.3", checkedAt: NOW - 1_000 }, checking: true }),
      });
      return {};
    },
  },
  "anti-usage-error": {
    shows: ["accounts.antigravity#usage"],
    enter: async () => {
      await world({
        open: "antigravity",
        anti: antiInfo({
          status: { state: "signed-in", version: "1.2.3", checkedAt: NOW - 1_000 },
          usage: { error: "agy said no", groups: [] },
        }),
      });
      return {};
    },
  },
  "tab-marks": {
    shows: ["accounts.tab#marks"],
    enter: async () => {
      const rows = defaultRows().map((r): ProviderKeyRow => {
        if (r.provider === "anthropic") return { ...r, saved: true, status: "connected" as const };
        if (r.provider === "fireworks") return { ...r, status: "unchecked" as const };
        return r;
      });
      await world({
        open: "claude",
        claude: claudeInfo(),
        keys: keysInfo({ rows, signIns: { claude: false, openai: true } }),
        anti: antiInfo({ status: { state: "signed-in", version: "1.2.3", checkedAt: NOW - 1_000 } }),
      });
      return {};
    },
  },
  "tab-marks-unsigned": {
    shows: ["accounts.tab#marks"],
    enter: async () => {
      const rows = defaultRows().map((r): ProviderKeyRow => krow(r.provider, { saved: false, source: "none", status: "nokey", envName: r.envName }));
      await world({
        open: "claude",
        claude: claudeInfo(),
        keys: keysInfo({ rows, signIns: { claude: false, openai: false } }),
        anti: antiInfo({ status: { state: "not-signed-in", checkedAt: NOW - 1_000 } }),
      });
      return {};
    },
  },
  // Last: the named states live on the module singletons; leave them clean for the standard renders that follow.
  cleanup: {
    shows: [],
    enter: async () => {
      await world({ open: null, claude: null, keys: null, openai: null, anti: null });
      return {};
    },
  },
};
