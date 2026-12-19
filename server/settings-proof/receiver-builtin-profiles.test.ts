// R5 layer 2 receiver contract: the connected accounts as the built-in helper profiles read them in a
// chat's process. Receiver under test: `pi-config/extensions/subagents/builtin-profiles.ts`
// (`readConnectedAccounts`, `builtinDefaultFor`, `builtinsFor`, `pickableHelpers`), and the effect a new
// chat's start sees through `server/default-start.ts` `defaultStartPlan` when no default is chosen.
// Settings covered:
// - `accounts.claude-logins` / `accounts.claude-order` (file claude-accounts.json plus the login's
//   credentials): the built-in Claude profile is offered and is the fallback while a Claude login is
//   signed in here, whatever its Use switch; signed out or removed, it isn't;
// - `accounts.api-keys` (file auth.json): the OpenAI sign-in / Ollama Cloud key give the built-in
//   OpenAI / DeepSeek profiles.
// The observed effect is the new chat's start record (profile, whole, model, effort) with no default
// chosen: the built-in profile the connected accounts give starts the chat whole, and it follows the
// accounts saved or removed (owner writers write the files; auth.json is pi's own shape).
// Over 2 s fresh (R6): the new chat's start record loads server/default-start.ts (about 1.9 s of module
// weight) and the Accounts key save loads ProviderKeysService's pi module (about 0.6 s).
import { existsSync, utimesSync, writeFileSync } from "node:fs";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import assert from "node:assert/strict";

const root = mkdtempSync(join(tmpdir(), "sova-receiver-builtin-"));
after(() => rmSync(root, { recursive: true, force: true }));

const { readConnectedAccounts, builtinsFor, builtinDefaultFor, shadowOf, BUILTIN_PROFILE_NAMES } = await import("../../pi-config/extensions/subagents/builtin-profiles.ts");
const { writeAccounts, claudeAccountsInForce } = await import("../../pi-config/extensions/claude-code/accounts.ts");

const LOGIN_A = "l-0000000a";
let n = 0;
let stamp = 1_700_000_000;
/** A scratch agent dir, a Claude Code home of its own (no host ~/.claude is read), and a device id. */
function fixture() {
  const dir = join(root, `case-${++n}`);
  const agentDir = join(dir, "agent");
  const claudeDir = join(dir, "claude");
  const home = join(dir, "home");
  mkdirSync(agentDir, { recursive: true });
  mkdirSync(claudeDir, { recursive: true });
  mkdirSync(home, { recursive: true });
  const env: NodeJS.ProcessEnv = { PI_CODING_AGENT_DIR: agentDir, CLAUDE_CONFIG_DIR: claudeDir, SOVA_DEVICE_ID: "local" };
  return { agentDir, claudeDir, home, env };
}
const writeStamped = (file: string, value: unknown) => {
  writeFileSync(file, JSON.stringify(value));
  utimesSync(file, stamp, stamp);
  stamp += 10;
};
/** Save claude-accounts.json through its owner writer, with a fresh stamp for the reader's stat cache. */
const saveAccounts = (agentDir: string, logins: unknown[], devices: Record<string, unknown> = {}) => {
  writeAccounts(agentDir, { version: 1, logins: logins as never, devices } as never);
  utimesSync(join(agentDir, "claude-accounts.json"), stamp, stamp);
  stamp += 10;
};
/** models.json has to define ollama-cloud (pi has no built-in for it) for pi's own api-key login to know the provider. */
const ollamaCloudModels = (agentDir: string) => {
  const file = join(agentDir, "models.json");
  if (!existsSync(file))
    writeFileSync(file, JSON.stringify({ providers: { "ollama-cloud": { baseUrl: "https://ollama.com/v1", api: "openai-completions", apiKey: "unused", models: [{ id: "deepseek-v4.1-flash" }] } } }));
};
/**
 * Accounts' own key service (the ProviderKeysService `registerProviderKeyRoutes`' PUT/DELETE handlers call, with its
 * default pi's-own-login store) on this fixture's agent dir; the unit tier opens no socket, so the service is called
 * directly. The check's request is offline: an unreachable check still saves the key.
 */
async function accountsService(agentDir: string): Promise<{ set(provider: string, body: unknown): Promise<{ status: number; body: any }>; remove(provider: string): Promise<{ status: number; body: any }> }> {
  ollamaCloudModels(agentDir);
  process.env.PI_CODING_AGENT_DIR = agentDir;
  const { ProviderKeysService } = await import("../provider-keys");
  return new ProviderKeysService({ request: (() => Promise.reject(new Error("offline"))) as unknown as typeof fetch }) as never;
}
/** Save or remove the Ollama Cloud key through Accounts' own key service (the route's set/remove), offline: its check is unreachable and the key is kept. */
async function ollamaKeyRoute(agentDir: string, key: string | null): Promise<void> {
  const heldAgent = process.env.PI_CODING_AGENT_DIR;
  try {
    const service = await accountsService(agentDir);
    const res = key === null ? await service.remove("ollama-cloud") : await service.set("ollama-cloud", { key });
    if (res.status !== 200 || (key !== null && !res.body?.saved)) throw new Error(`the Ollama Cloud key wasn't saved: ${res.status} ${JSON.stringify(res.body)}`);
  } finally {
    if (heldAgent === undefined) delete process.env.PI_CODING_AGENT_DIR;
    else process.env.PI_CODING_AGENT_DIR = heldAgent;
  }
}
const login = (id: string, enabled: boolean, extra: Record<string, unknown> = {}) => ({ id, addedAt: 1, enabled, device: "local", identity: null, ...extra });
/** The login's own credentials file: a signed-in login as Claude Code leaves it. */
const signIn = (agentDir: string, id: string) => {
  const dir = join(agentDir, "claude-accounts", id);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, ".credentials.json"), JSON.stringify({ claudeAiOauth: { accessToken: "token" } }));
};
const connected = (f: ReturnType<typeof fixture>) => readConnectedAccounts(f.agentDir, f.env, f.home);

test("accounts.claude-logins: a signed-in Claude login offers the built-in Claude profile whatever its Use switch; signed out or removed it does not", () => {
  const f = fixture();
  // No accounts at all: nothing connected, no built-in profile, no fallback.
  assert.deepEqual(connected(f), { claude: false, openai: false, ollamaCloud: false });
  assert.deepEqual(builtinsFor(connected(f)), []);
  assert.equal(builtinDefaultFor(connected(f)), null);

  // A login signed in with Use off: still connected ("whatever its Use") and the default fallback.
  saveAccounts(f.agentDir, [login(LOGIN_A, false, { label: "Work" })]);
  signIn(f.agentDir, LOGIN_A);
  const off = connected(f);
  assert.equal(off.claude, true, "a signed-in login counts even switched off");
  assert.deepEqual(builtinsFor(off), ["claude"]);
  assert.equal(builtinDefaultFor(off), "claude", "the built-in Claude profile is what a new chat with no default falls back to");
  assert.equal(shadowOf("claude", [{ id: "mine", name: "My setup" }]), undefined, "a profile named otherwise does not take Claude's place");

  // Use on: still connected.
  saveAccounts(f.agentDir, [login(LOGIN_A, true, { label: "Work" })]);
  assert.equal(connected(f).claude, true);

  // The login's sign-in removed (no credentials file): no longer connected, no built-in profile.
  rmSync(join(f.agentDir, "claude-accounts", LOGIN_A), { recursive: true, force: true });
  const gone = connected(f);
  assert.equal(gone.claude, false, "a login without a sign-in does not count");
  assert.deepEqual(builtinsFor(gone), []);
  assert.equal(builtinDefaultFor(gone), null);

  // Signed in again and then the login removed from the registry: it no longer counts.
  signIn(f.agentDir, LOGIN_A);
  assert.equal(connected(f).claude, true);
  saveAccounts(f.agentDir, []);
  assert.equal(connected(f).claude, false, "a login removed from the registry no longer counts");
});

test("S1: a versionless or malformed registry with a signed-in added login offers no Claude connection, as the owner's read point says", () => {
  const f = fixture();
  const registry = join(f.agentDir, "claude-accounts.json");
  signIn(f.agentDir, LOGIN_A);
  const raw = (text: string) => {
    writeFileSync(registry, text);
    utimesSync(registry, stamp, stamp);
    stamp += 10;
  };
  for (const [label, text] of [
    ["versionless", JSON.stringify({ logins: [login(LOGIN_A, true)] })],
    ["version 2", JSON.stringify({ version: 2, logins: [login(LOGIN_A, true)] })],
    ["bad login record", JSON.stringify({ version: 1, logins: [{ ...login(LOGIN_A, true), enabled: "yes" }] })],
    ["not JSON", "{ nope"],
  ] as [string, string][]) {
    raw(text);
    assert.deepEqual(
      claudeAccountsInForce(f.agentDir),
      { "accounts.claude-logins": { value: [], why: "default", stored: undefined }, "accounts.claude-order": { value: {}, why: "default", stored: undefined } },
      `${label}: the owner holds no added login`,
    );
    assert.equal(connected(f).claude, false, `${label}: a signed-in added login doesn't count`);
  }
  const valid = fixture();
  saveAccounts(valid.agentDir, [login(LOGIN_A, true)]);
  signIn(valid.agentDir, LOGIN_A);
  assert.equal(connected(valid).claude, true, "a valid version 1 registry still counts its signed-in login");
});

test("Claude Code's own login counts while signed in, whatever this device's Use switch says (the switch chooses which login runs, not whether Claude is connected)", () => {
  const f = fixture();
  // Claude Code's own login, signed in: connected by default.
  writeStamped(join(f.claudeDir, ".credentials.json"), { claudeAiOauth: { accessToken: "default-token" } });
  assert.equal(connected(f).claude, true, "Claude Code's own login counts");
  // This device's switch turns its Use off (defaultEnabled: false): the built-in Claude profile stays offered.
  saveAccounts(f.agentDir, [], { local: { order: ["default"], defaultEnabled: false } });
  assert.equal(connected(f).claude, true, "a signed-in login counts whatever its Use");
  // Signed out (credentials removed): no longer connected.
  rmSync(join(f.claudeDir, ".credentials.json"));
  assert.equal(connected(f).claude, false, "signed out: not connected");
});

test("accounts.api-keys: auth.json's OpenAI sign-in and Ollama Cloud key offer their built-in profiles, and removing one takes it away", async () => {
  const f = fixture();
  const authFile = join(f.agentDir, "auth.json");
  // The OpenAI sign-in has no in-process writer to call: written in pi's auth.json shape (oauth access token).
  writeStamped(authFile, { "openai-codex": { type: "oauth", access: "openai-token" } });
  // The Ollama Cloud key is saved through Accounts' own key route (its API key tab, offline).
  await ollamaKeyRoute(f.agentDir, "ollama-key");
  const both = connected(f);
  assert.equal(both.openai, true);
  assert.equal(both.ollamaCloud, true);
  assert.deepEqual(builtinsFor(both), ["openai", "deepseek"], "Claude absent: OpenAI then DeepSeek are the built-in profiles offered");
  assert.equal(builtinDefaultFor(both), "openai", "the connected accounts' first built-in is the fallback");

  // Remove Key (the screen's DELETE on the same route): only the other built-in remains.
  await ollamaKeyRoute(f.agentDir, null);
  const openaiOnly = connected(f);
  assert.equal(openaiOnly.ollamaCloud, false);
  assert.deepEqual(builtinsFor(openaiOnly), ["openai"]);

  // And with Claude signed in too, Claude is first and the fallback while both remain offered.
  saveAccounts(f.agentDir, [login(LOGIN_A, false)]);
  signIn(f.agentDir, LOGIN_A);
  const all = connected(f);
  assert.deepEqual(builtinsFor(all), ["claude", "openai"], "all three kinds in order, Claude first");
  assert.equal(builtinDefaultFor(all), "claude");
});

test("a new chat with no default chosen starts on the built-in profile the connected accounts give, observed at its start record", async () => {
  const f = fixture();
  const cwd = join(f.agentDir, "project");
  mkdirSync(cwd, { recursive: true });
  const heldAgent = process.env.PI_CODING_AGENT_DIR;
  const heldClaude = process.env.CLAUDE_CONFIG_DIR;
  process.env.PI_CODING_AGENT_DIR = f.agentDir;
  process.env.CLAUDE_CONFIG_DIR = f.claudeDir;
  try {
    const { defaultStartPlan } = await import("../default-start");
    const { BUILTIN_CHAT_MODELS } = await import("../../pi-config/extensions/subagents/builtin-profiles.ts");
    /** The new chat's start record, as handoff-chat.test.ts reads it (server/default-start.ts defaultStartPlan). */
    const startRecord = async () => {
      const plan = await defaultStartPlan(cwd, false);
      return plan && { profile: plan.row.name, whole: plan.whole, model: plan.half.model, thinking: plan.half.thinking };
    };
    const builtinStart = (id: "claude" | "openai" | "deepseek") => ({ profile: BUILTIN_PROFILE_NAMES[id], whole: true, model: BUILTIN_CHAT_MODELS[id].model, thinking: BUILTIN_CHAT_MODELS[id].thinking });

    // Nothing connected: no built-in profile, so no start plan (the chat keeps the ordinary start).
    assert.equal(await startRecord(), null, "nothing connected: no default profile");

    // A Claude login signed in (Use off, still connected): the new chat starts whole on the built-in Claude profile.
    saveAccounts(f.agentDir, [login(LOGIN_A, false, { label: "Work" })]);
    signIn(f.agentDir, LOGIN_A);
    assert.deepEqual(await startRecord(), builtinStart("claude"), "Claude signed in: the new chat starts on the built-in Claude profile");

    // Signed out: nothing connected again, no plan.
    rmSync(join(f.agentDir, "claude-accounts", LOGIN_A), { recursive: true, force: true });
    assert.equal(await startRecord(), null, "signed out: no default profile");

    // pi's own OpenAI sign-in gives the built-in OpenAI profile.
    writeStamped(join(f.agentDir, "auth.json"), { "openai-codex": { type: "oauth", access: "t" } });
    assert.deepEqual(await startRecord(), builtinStart("openai"), "OpenAI signed in: the chat starts on the built-in OpenAI profile");

    // An Ollama Cloud key saved through Accounts' own key route gives the built-in DeepSeek profile.
    rmSync(join(f.agentDir, "auth.json"), { force: true });
    await ollamaKeyRoute(f.agentDir, "k");
    assert.deepEqual(await startRecord(), builtinStart("deepseek"), "Ollama Cloud key: the chat starts on the built-in DeepSeek profile");

    // Claude signed in again beside it: Claude comes first.
    saveAccounts(f.agentDir, [login(LOGIN_A, true, { label: "Work" })]);
    signIn(f.agentDir, LOGIN_A);
    assert.equal((await startRecord())?.profile, BUILTIN_PROFILE_NAMES.claude, "with Claude and OpenAI connected, Claude is the default");
  } finally {
    if (heldAgent === undefined) delete process.env.PI_CODING_AGENT_DIR;
    else process.env.PI_CODING_AGENT_DIR = heldAgent;
    if (heldClaude === undefined) delete process.env.CLAUDE_CONFIG_DIR;
    else process.env.CLAUDE_CONFIG_DIR = heldClaude;
  }
});
