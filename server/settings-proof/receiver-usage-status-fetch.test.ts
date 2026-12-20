/**
 * Receiver contract for pi-config/extensions/usage-status/fetch.ts: the usage view's fetchers read
 * accounts.claude-logins and accounts.claude-order (claude-accounts.json: which added logins this host
 * has, their Use switches and the device's order) and accounts.api-keys (auth.json: the provider keys
 * and the OpenAI token) afresh at each use, and act on them: which login directories are fetched and in
 * which order, which login is first ready, and which key each provider request is sent with.
 */
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { after } from "node:test";

// Before fetch.ts loads: PI_AUTH is fixed at import from the agent dir in force (as in a chat process).
const AGENT = realpathSync(mkdtempSync(join(tmpdir(), "sova-recv-usage-fetch-")));
const previous = { PI_CODING_AGENT_DIR: process.env.PI_CODING_AGENT_DIR, CLAUDE_CONFIG_DIR: process.env.CLAUDE_CONFIG_DIR, SOVA_DEVICE_ID: process.env.SOVA_DEVICE_ID };
process.env.PI_CODING_AGENT_DIR = AGENT;
process.env.CLAUDE_CONFIG_DIR = join(AGENT, "claude");
delete process.env.SOVA_DEVICE_ID;
const accounts = await import("../../pi-config/extensions/claude-code/accounts.ts");
const fetchMod = await import("../../pi-config/extensions/usage-status/fetch.ts");
const { ClaudeLogins, DEFAULT_LOGIN_ID, loginDir, writeAccounts } = accounts;
const { claudeLoginIds, fetchClaudeAccounts, fetchDeepSeek, fetchOllama, fetchOpenAi, fetchZai, firstReadyLogin } = fetchMod;
after(() => {
  for (const [name, value] of Object.entries(previous)) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
  rmSync(AGENT, { recursive: true, force: true });
});

let dirs = 0;
const scratch = (): string => {
  const dir = join(AGENT, `case-${++dirs}`);
  mkdirSync(dir, { recursive: true });
  return dir;
};
const envOf = (agentDir: string): NodeJS.ProcessEnv => ({
  ...process.env,
  PI_CODING_AGENT_DIR: agentDir,
  CLAUDE_CONFIG_DIR: join(agentDir, "claude"),
  SOVA_DEVICE_ID: "local",
});
const login = (id: string, addedAt: number, over: Record<string, unknown> = {}) => ({
  id,
  addedAt,
  enabled: true,
  device: "local",
  identity: { accountUuid: `acct-${id}`, email: `${id}@example.com` },
  ...over,
});
const reading = (pct: number) => ({ state: "ok" as const, fiveHour: { pct } });

test("accounts.claude-order: the device's saved order decides which login is in use and the order each login is fetched in, held across a second save", async () => {
  const dir = scratch();
  const A = "l-0000000a";
  const B = "l-0000000b";
  const saveOrder = (order: string[]) =>
    writeAccounts(dir, { version: 1, logins: [login(A, 1), login(B, 2)], devices: { local: { order } } });
  const logins = new ClaudeLogins({ agentDir: dir, env: envOf(dir) });
  const asked: string[] = [];
  const fetchLogin = async (loginDirPath: string) => {
    asked.push(loginDirPath);
    return reading(loginDirPath === loginDir(dir, A) ? 40 : 80);
  };

  // Save A: A first, default last, then B.
  saveOrder([A, DEFAULT_LOGIN_ID, B]);
  assert.deepEqual(claudeLoginIds(logins), [A, B], "the order minus Claude Code's own login");
  assert.equal(firstReadyLogin(logins), A, "the first ready login in this device's order is the one in use");
  const first = await fetchClaudeAccounts(undefined, true, { logins, fetchLogin, now: () => 1_000 });
  assert.deepEqual(asked, [loginDir(dir, A), loginDir(dir, B)], "both added logins fetched, in the saved order");
  assert.deepEqual(Object.keys(first!), [A, B]);
  assert.deepEqual(first![A]!.data, reading(40));
  assert.deepEqual(first![B]!.data, reading(80));

  // Save B, same ClaudeLogins object held: B first now.
  asked.length = 0;
  saveOrder([B, DEFAULT_LOGIN_ID, A]);
  assert.deepEqual(claudeLoginIds(logins), [B, A]);
  assert.equal(firstReadyLogin(logins), B);
  const second = await fetchClaudeAccounts(undefined, true, { logins, fetchLogin, now: () => 2_000 });
  assert.deepEqual(asked, [loginDir(dir, B), loginDir(dir, A)]);
  assert.deepEqual(Object.keys(second!), [B, A]);
});

test("accounts.claude-logins: a login assigned elsewhere is not fetched until it moves here, and the Use switch picks the login in use", async () => {
  const dir = scratch();
  const A = "l-0000000a";
  const B = "l-0000000b";
  const C = "l-0000000c";
  const save = (records: Record<string, unknown>[]) =>
    writeAccounts(dir, { version: 1, logins: records as never, devices: { local: { order: [A, B, C, DEFAULT_LOGIN_ID] } } });
  const logins = new ClaudeLogins({ agentDir: dir, env: envOf(dir) });
  const asked: string[] = [];
  const fetchLogin = async (loginDirPath: string) => {
    asked.push(loginDirPath);
    return reading(10);
  };

  // Save A: B belongs to another device; A and C are held here and fetched.
  save([login(A, 1), login(B, 2, { device: "other-device" }), login(C, 3)]);
  assert.deepEqual(claudeLoginIds(logins), [A, C]);
  assert.equal(firstReadyLogin(logins), A);
  const before = await fetchClaudeAccounts(undefined, true, { logins, fetchLogin, now: () => 1_000 });
  assert.deepEqual(asked, [loginDir(dir, A), loginDir(dir, C)]);
  assert.deepEqual(Object.keys(before!).sort(), [A, C]);

  // Save B: B moves to this device (same ClaudeLogins object): it is fetched from now on.
  asked.length = 0;
  save([login(A, 1), login(B, 2), login(C, 3)]);
  assert.deepEqual(claudeLoginIds(logins), [A, B, C]);
  const after = await fetchClaudeAccounts(undefined, true, { logins, fetchLogin, now: () => 2_000 });
  assert.deepEqual(asked, [loginDir(dir, A), loginDir(dir, B), loginDir(dir, C)]);
  assert.deepEqual(Object.keys(after!).sort(), [A, B, C]);

  // Save C: the Use switches. A off, C off, B on: B is the login in use.
  save([login(A, 1, { enabled: false }), login(B, 2), login(C, 3, { enabled: false })]);
  assert.equal(firstReadyLogin(logins), B);
  // Save D: B off too: no added login is usable, so Claude Code's own login is the one in use.
  save([login(A, 1, { enabled: false }), login(B, 2, { enabled: false }), login(C, 3, { enabled: false })]);
  assert.equal(firstReadyLogin(logins), DEFAULT_LOGIN_ID);
  // Save E: A on again: the order puts A first among the usable ones.
  save([login(A, 1), login(B, 2, { enabled: false }), login(C, 3, { enabled: false })]);
  assert.equal(firstReadyLogin(logins), A);
});

const authFile = join(AGENT, "auth.json");
type Recorded = { url: string; authorization?: string; accountId?: string };
function requestRecorder(answer: (url: string) => { status: number; body: unknown }) {
  const seen: Recorded[] = [];
  const request = (async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
    const headers = new Headers(init?.headers);
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    seen.push({ url, authorization: headers.get("authorization") ?? undefined, accountId: headers.get("chatgpt-account-id") ?? undefined });
    const { status, body } = answer(url);
    return { ok: status >= 200 && status < 300, status, json: async () => body };
  }) as unknown as typeof fetch;
  return { seen, request };
}

test("accounts.api-keys: each provider request is sent with the key auth.json holds now; a removed key sends nothing", async () => {
  writeFileSync(authFile, JSON.stringify({}));
  const ollama = requestRecorder(() => ({ status: 200, body: { limits: { monthly: { usage: 0.42 } } } }));
  const zai = requestRecorder(() => ({ status: 200, body: { success: true, code: 200, data: { level: "pro", limits: [{ type: "TOKENS_LIMIT", unit: 3, number: 5, percentage: 42 }] } } }));
  const deepseek = requestRecorder(() => ({ status: 200, body: { is_available: true, balance_infos: [{ currency: "USD", total_balance: "4.29", granted_balance: "1.00", topped_up_balance: "3.29" }] } }));

  // Save A: keys and the OpenAI token saved.
  const saveKeys = (keys: Record<string, unknown>) => writeFileSync(authFile, JSON.stringify(keys));
  saveKeys({
    "ollama-cloud": { type: "api_key", key: "key-ollama-1" },
    zai: { type: "api_key", key: "key-zai-1" },
    deepseek: { type: "api_key", key: "key-ds-1" },
    "openai-codex": { access: "token-codex-1", accountId: "acct-codex-1" },
  });

  assert.deepEqual(await fetchOllama({ request: ollama.request }), { state: "ok", usedPct: 42 });
  const zaiReading = await fetchZai({ request: zai.request });
  assert.equal(zaiReading.state, "ok");
  assert.equal(zaiReading.state === "ok" && zaiReading.level, "pro");
  assert.equal(zaiReading.state === "ok" && zaiReading.fiveHour?.pct, 42);
  assert.equal(zaiReading.state === "ok" && zaiReading.fiveHour?.label, "5h");
  assert.deepEqual(await fetchDeepSeek({ request: deepseek.request }), { state: "ok", available: true, balances: [{ currency: "USD", total: 4.29, granted: 1, toppedUp: 3.29 }] });
  assert.deepEqual(ollama.seen.map((r) => [r.url, r.authorization]), [["https://ollama.com/api/usage", "Bearer key-ollama-1"]]);
  assert.deepEqual(zai.seen.map((r) => [r.url, r.authorization]), [["https://api.z.ai/api/monitor/usage/quota/limit", "Bearer key-zai-1"]]);
  assert.deepEqual(deepseek.seen.map((r) => [r.url, r.authorization]), [["https://api.deepseek.com/user/balance", "Bearer key-ds-1"]]);

  // Save B: new keys, same loaded module and fetchers: the next request carries the new values.
  saveKeys({
    "ollama-cloud": { type: "api_key", key: "key-ollama-2" },
    zai: { type: "api_key", key: "key-zai-2" },
    deepseek: { type: "api_key", key: "key-ds-2" },
    "openai-codex": { access: "token-codex-2", accountId: "acct-codex-2" },
  });
  await fetchOllama({ request: ollama.request });
  await fetchZai({ request: zai.request });
  await fetchDeepSeek({ request: deepseek.request });
  assert.equal(ollama.seen.at(-1)!.authorization, "Bearer key-ollama-2");
  assert.equal(zai.seen.at(-1)!.authorization, "Bearer key-zai-2");
  assert.equal(deepseek.seen.at(-1)!.authorization, "Bearer key-ds-2");

  // A key the provider refuses shows as badkey, and a removed key sends no request at all.
  const refused = requestRecorder(() => ({ status: 401, body: { error: "bad key" } }));
  assert.deepEqual(await fetchOllama({ request: refused.request }), { state: "badkey" });
  saveKeys({});
  const sentBefore = ollama.seen.length;
  assert.deepEqual(await fetchOllama({ request: ollama.request }), { state: "nokey" });
  assert.deepEqual(await fetchZai({ request: zai.request }), { state: "nokey" });
  assert.deepEqual(await fetchDeepSeek({ request: deepseek.request }), { state: "nokey" });
  assert.equal(ollama.seen.length, sentBefore, "no request was made without a key");
});

test("accounts.api-keys: the OpenAI sign-in in auth.json is the bearer token and account the Codex usage request is sent with", async () => {
  const codex = requestRecorder(() => ({
    status: 200,
    body: { plan_type: "plus", rate_limit: { primary_window: { used_percent: 10, reset_after_seconds: 3600 }, secondary_window: { used_percent: 20, limit_window_seconds: 18000 } } },
  }));

  writeFileSync(authFile, JSON.stringify({ "openai-codex": { access: "token-codex-1", accountId: "acct-codex-1" } }));
  const first = await fetchOpenAi({ request: codex.request });
  assert.equal(first.state, "ok");
  assert.equal(first.state === "ok" && first.plan, "plus");
  assert.deepEqual(codex.seen.map((r) => [r.url, r.authorization, r.accountId]), [
    ["https://chatgpt.com/backend-api/wham/usage", "Bearer token-codex-1", "acct-codex-1"],
  ]);

  writeFileSync(authFile, JSON.stringify({ "openai-codex": { access: "token-codex-2", accountId: "acct-codex-2" } }));
  await fetchOpenAi({ request: codex.request });
  assert.deepEqual([codex.seen.at(-1)!.authorization, codex.seen.at(-1)!.accountId], ["Bearer token-codex-2", "acct-codex-2"]);

  writeFileSync(authFile, JSON.stringify({}));
  assert.deepEqual(await fetchOpenAi({ request: codex.request }), { state: "nologin" });
  assert.equal(codex.seen.length, 2, "no request without the token");
});
