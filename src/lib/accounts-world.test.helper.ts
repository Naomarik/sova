/**
 * Settings → Accounts' world fixture for the generated user-action proofs (scripts/write-user-action-proofs.ts and
 * src/lib/settings/user-action-proof.test.helper.ts): WORLD's fetch answers Accounts' own routes from the same R1
 * fixtures the render check uses (src/lib/accounts-r1.test.helper.tsx: keysInfo/defaultRows, claudeInfo/loginFacts,
 * openaiInfo/usageOk, antiInfo, SETUP, and its CLI/Fireworks answers), so the real screen mounts at every openable
 * address and each click-only part loads on its click. Test-only: no app module imports this file.
 */
import type { AccountSetup } from "../../shared/account-setup";
import type { AntigravityInfo } from "../../shared/antigravity";
import type {
  ClaudeAccountsInfo,
  ClaudeLoginFlowState,
  ClaudeLoginRow,
  FireworksCheckStatus,
  OpenAiAccountInfo,
  ProviderKeysInfo,
  ProviderKeyRow,
  ProviderKeyWrite,
  UsageProvider,
} from "../../shared/protocol";

const NOW = 1_760_000_000_000;
const DAY = 86_400_000;
const TAB_KEY = "sova.settings.accountsTab";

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

const loginFacts = (): ClaudeLoginRow[] => {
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
const fireworksStatus = (): FireworksCheckStatus => ({ provider: "fireworks", enabled: true, checking: false, hasKey: false, models: [] });

const claudeWorld = () => claudeInfo({ logins: loginFacts() });

/** The fixture's own key row, after a Test (R1's keysInfo rows, the checked one updated in place). */
function testedRow(provider: string): ProviderKeyRow {
  const row = defaultRows().find((r) => r.provider === provider) ?? krow(provider);
  return { ...row, status: "connected", lastCheck: { at: NOW, result: "accepted" } };
}

const pathOf = (input: unknown): string => {
  const raw = typeof input === "string" ? input : input instanceof URL ? input.href : typeof input === "object" && input !== null && "url" in input ? String((input as { url: unknown }).url) : String(input);
  return new URL(raw, "http://localhost").pathname;
};
const methodOf = (init?: { method?: string }): string => (init?.method ?? "GET").toUpperCase();
const json = (body: unknown, status = 200): Response => Response.json(body as object, { status });

function route(path: string, method: string): Response {
  if (path === "/api/settings/accounts/setup") return json(SETUP);
  if (path === "/api/settings/accounts/keys") return json(keysInfo());
  const key = /^\/api\/settings\/accounts\/keys\/([^/]+)(\/[a-z]+)?$/.exec(path);
  if (key) {
    const provider = decodeURIComponent(key[1]!);
    const tail = key[2] ?? "";
    if (tail === "/reveal" && method === "POST") return json({ key: `sk-${provider}-proof-key` });
    if (tail === "/test" && method === "POST") return json(testedRow(provider));
    if (tail === "/reveal" || tail === "/test") return json(testedRow(provider));
    return json({ saved: method !== "DELETE", row: testedRow(provider) } satisfies ProviderKeyWrite);
  }
  if (path === "/api/claude/accounts" && method === "GET") return json(claudeWorld());
  if (path === "/api/claude/accounts/flow") {
    if (method === "POST") return json({ state: "waiting", url: "https://console.anthropic.com/oauth/authorize?code=xyz" } satisfies ClaudeLoginFlowState);
    return json(claudeWorld());
  }
  if (path === "/api/claude/accounts/flow/code" && method === "POST")
    return json({ state: "done", login: lrow({ id: "l-1", label: "Work" }), sharedAccount: false } satisfies ClaudeLoginFlowState);
  if (path === "/api/claude/accounts/order" || path.startsWith("/api/claude/accounts/")) return json(claudeWorld());
  if (path.startsWith("/api/claude/pool/")) return json({ error: "no pool in this world" }, 404);
  if (path === "/api/settings/accounts/openai") return json(openaiInfo());
  if (path === "/api/settings/accounts/antigravity" || path === "/api/settings/accounts/antigravity/check") return json(antiInfo());
  if (path === "/api/settings/models/check/fireworks") return json(fireworksStatus());
  if (path === "/api/insights/usage") return json({ providers: [usageOk()] });
  if (path === "/api/settings/claude-status") return json({ version: "2.0.1", models: 1 });
  if (path === "/api/models") return new Response("[]", { status: 200, headers: { "content-type": "application/json" } });
  return json({});
}

/**
 * The world fixture the generated Accounts user-action proof installs (src/lib/settings/user-action-proof.test.helper.ts
 * reads WORLD's fetch, reset and optional setup). Reset clears this browser's remembered part so every mount starts
 * from the address it names (or Claude for the plain address).
 */
export const WORLD: {
  fetch(input: unknown, init?: { method?: string; body?: unknown }): Promise<Response>;
  reset(): void;
} = {
  async fetch(input, init) {
    return route(pathOf(input), methodOf(init));
  },
  reset() {
    const store = (globalThis as { localStorage?: { removeItem?(k: string): void } }).localStorage;
    try {
      store?.removeItem?.(TAB_KEY);
    } catch {
      /* no storage in this runtime */
    }
  },
};
