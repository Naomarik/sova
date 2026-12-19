// R5 layer 2 proof, unit tier, of the Claude login registry's four process-side places
// (accounts.claude-logins and accounts.claude-order): each place is proven through the engine's
// proveOnePlace with the real binding (saves through the app's routes in-process) and a unit receiver
// seam that runs the code a chat, worker, researched answer or summary starts in this process:
// - open-chats / workers: pi-config/extensions/claude-code/provider/index.ts's hostLogins() →
//   ClaudeLogins.acquire (the login session-bridge's chooseLogin picks at child start), read afresh;
//   a handle taken before the save keeps its login while that process runs (next-process).
// - search: server/web/depth.ts askClaude's hostLogins() → ClaudeLogins.acquire → the child's
//   CLAUDE_CONFIG_DIR handed to the fake spawn port (no process), at each request.
// - summaries: pi-config/extensions/topic-outline/summarizers/claude-cli.ts claudeCliLoginEnv (the
//   CLAUDE_CONFIG_DIR its one-shot child is handed), at each run.
// This replaces the integration cases of claude-logins.integration.test.ts; bindings' provenIn
// entries point here (bindings.test.ts checks these proveOnePlace calls).
import { scratchAgentDir, dropScratchAgentDir } from "../testing/scratch-agent-dir";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { mkdirSync } from "node:fs";
import { PassThrough } from "node:stream";
import { join } from "node:path";
import { after, test } from "node:test";

const OWN_DIR = join(scratchAgentDir, "own-claude");
mkdirSync(OWN_DIR, { recursive: true });
mkdirSync(join(scratchAgentDir, "sessions", "live"), { recursive: true });
process.env.CLAUDE_CONFIG_DIR = OWN_DIR;
delete process.env.SOVA_DEVICE_ID;
delete process.env.SOVA_CLAUDE_LOGIN_CONTEXT;

const { SETTINGS } = await import("../../shared/settings");
const { proveOnePlace } = await import("./engine.test.helper");
const { ACCOUNTS_BINDINGS } = await import("./bindings/accounts.test.helper");
const { proofEnv } = await import("./harness.test.helper");
const { ClaudeLogins, loginDir } = await import("../../pi-config/extensions/claude-code/accounts.ts");
const { depthAnswer } = await import("../web/depth");
const { claudeCliLoginEnv } = await import("../../pi-config/extensions/topic-outline/summarizers/claude-cli.ts");
const env = await proofEnv(scratchAgentDir);

after(async () => {
  dropScratchAgentDir();
});

const A = "l-0000000a";
const B = "l-0000000b";
type Login = { id: string; enabled: boolean };
type Device = { order: string[]; defaultEnabled?: boolean };
const LOGINS = ACCOUNTS_BINDINGS["accounts.claude-logins"] as import("./engine.test.helper").SettingBinding;
const ORDER = ACCOUNTS_BINDINGS["accounts.claude-order"] as import("./engine.test.helper").SettingBinding;

/** The login a Claude process takes for each value, as the binding's chip place says (order's first usable, else its first). */
const firstOfLogins = (v: Login[]): string => v.find((l) => l.enabled)?.id ?? "default";
const firstOfOrder = (v: Record<string, Device>): string => (v.local?.defaultEnabled !== false ? "default" : v.local!.order.filter((id) => id !== "default")[0]!);

/** The login a choice's environment names: the login's own directory, else Claude Code's own login. */
const loginOfDir = (agentDir: string, dir: string | undefined): string =>
  dir === loginDir(agentDir, A) ? A : dir === loginDir(agentDir, B) ? B : "default";

const envOf = (agentDir: string): NodeJS.ProcessEnv => ({
  ...process.env,
  PI_CODING_AGENT_DIR: agentDir,
  CLAUDE_CONFIG_DIR: OWN_DIR,
  SOVA_DEVICE_ID: "local",
});

/** The login the provider's hostLogins() gives a child at its start (the call session-bridge chooseLogin makes). */
async function startLogin(agentDir: string): Promise<string> {
  const login = await new ClaudeLogins({ agentDir, env: envOf(agentDir) }).acquire();
  return loginOfDir(agentDir, login.env.CLAUDE_CONFIG_DIR);
}

/** A fake `claude` on depth.ts's spawn port: answers its JSON envelope, recording the CLAUDE_CONFIG_DIR handed to it. */
function fakeClaudeSpawn(dirs: (string | undefined)[]) {
  return ((_bin: string, _args: string[], options: { env?: Record<string, string | undefined> }) => {
    dirs.push(options?.env?.CLAUDE_CONFIG_DIR);
    const child = new EventEmitter() as EventEmitter & { stdin: PassThrough; stdout: PassThrough; stderr: PassThrough; pid: number; kill: (s?: string) => void };
    child.stdin = new PassThrough();
    child.stdout = new PassThrough();
    child.stderr = new PassThrough();
    child.pid = 1;
    child.kill = () => {
      setImmediate(() => child.emit("close", null));
    };
    child.stdin.on("finish", () => {
      child.stdout.end(JSON.stringify({ type: "result", is_error: false, result: "Fake answer." }));
      setImmediate(() => child.emit("close", 0));
    });
    return child;
  }) as never;
}
/** The login a researched answer's Claude helper runs on, at this request. */
async function searchLogin(agentDir: string): Promise<string> {
  const dirs: (string | undefined)[] = [];
  const out = await depthAnswer(
    "which login answers this",
    new AbortController().signal,
    20_000,
    { claude: { claudeBin: "claude", spawn: fakeClaudeSpawn(dirs) }, openaiAuth: async () => null, fetch: (async () => new Response("")) as never },
    5_000,
  );
  assert.equal(out.by, "Claude Code Sonnet");
  return loginOfDir(agentDir, dirs[0]);
}
/** The login a summary one-shot on a Claude Code line is handed, at this run. */
const summaryLogin = (agentDir: string): string => loginOfDir(agentDir, claudeCliLoginEnv().CLAUDE_CONFIG_DIR);

/** A place whose process takes the login at start (next-process): a handle taken before the save keeps its login. */
function startPlace(seam: string, expect: (v: never) => string) {
  return {
    seam,
    observe: (e: typeof env) => startLogin(e.agentDir),
    expect,
    opened: {
      take: async (e: typeof env) => ({ login: await startLogin(e.agentDir) }),
      observe: async (h: unknown) => (h as { login: string }).login,
    },
  };
}
/** A place that reads the login afresh at each request/run (next-request): its opened handle follows the new value. */
function freshPlace(seam: string, observe: (agentDir: string) => Promise<string> | string, expect: (v: never) => string) {
  return {
    seam,
    observe: async (e: typeof env) => observe(e.agentDir),
    expect,
    opened: { take: async () => ({}), observe: async (_h: unknown, e: typeof env) => observe(e.agentDir) },
  };
}

const CHAT_SEAM = "pi-config/extensions/claude-code/provider/index.ts hostLogins → session-bridge chooseLogin's ClaudeLogins.acquire at a chat's Claude child start: the login its CLAUDE_CONFIG_DIR names";
const WORKER_SEAM = "pi-config/extensions/claude-code/provider/index.ts in a worker's loadout → session-bridge chooseLogin's ClaudeLogins.acquire at the worker's Claude child start: the login its CLAUDE_CONFIG_DIR names";
const SEARCH_SEAM = "server/web/depth.ts askClaude's hostLogins → ClaudeLogins.acquire → the researched answer's CLAUDE_CONFIG_DIR handed to its spawn port, at each request";
const SUMMARY_SEAM = "pi-config/extensions/topic-outline/summarizers/claude-cli.ts claudeCliLoginEnv (hostLogins().select().env) → the CLAUDE_CONFIG_DIR a summary one-shot is handed, at each run";

test("accounts.claude-logins is taken by a chat's Claude process as it starts (unit)", async () => {
  const fails = await proveOnePlace(SETTINGS["accounts.claude-logins"], "open-chats", "pi-config/extensions/claude-code/provider/index.ts", LOGINS, startPlace(CHAT_SEAM, firstOfLogins as never) as never, env);
  assert.deepEqual(fails, []);
});
test("accounts.claude-logins is taken by a worker's Claude process as it starts (unit)", async () => {
  const fails = await proveOnePlace(SETTINGS["accounts.claude-logins"], "workers", "pi-config/extensions/claude-code/provider/index.ts", LOGINS, startPlace(WORKER_SEAM, firstOfLogins as never) as never, env);
  assert.deepEqual(fails, []);
});
test("accounts.claude-order is taken by a chat's Claude process as it starts (unit)", async () => {
  const fails = await proveOnePlace(SETTINGS["accounts.claude-order"], "open-chats", "pi-config/extensions/claude-code/provider/index.ts", ORDER, startPlace(CHAT_SEAM, firstOfOrder as never) as never, env);
  assert.deepEqual(fails, []);
});
test("accounts.claude-order is taken by a worker's Claude process as it starts (unit)", async () => {
  const fails = await proveOnePlace(SETTINGS["accounts.claude-order"], "workers", "pi-config/extensions/claude-code/provider/index.ts", ORDER, startPlace(WORKER_SEAM, firstOfOrder as never) as never, env);
  assert.deepEqual(fails, []);
});
test("accounts.claude-logins is taken by a researched answer's Claude helper at each request (unit)", async () => {
  const fails = await proveOnePlace(SETTINGS["accounts.claude-logins"], "search", "server/web/depth.ts", LOGINS, freshPlace(SEARCH_SEAM, searchLogin, firstOfLogins as never) as never, env);
  assert.deepEqual(fails, []);
});
test("accounts.claude-order is taken by a researched answer's Claude helper at each request (unit)", async () => {
  const fails = await proveOnePlace(SETTINGS["accounts.claude-order"], "search", "server/web/depth.ts", ORDER, freshPlace(SEARCH_SEAM, searchLogin, firstOfOrder as never) as never, env);
  assert.deepEqual(fails, []);
});
test("accounts.claude-logins is taken by a summary made with the Claude Code CLI at each run (unit)", async () => {
  const fails = await proveOnePlace(SETTINGS["accounts.claude-logins"], "summaries", "pi-config/extensions/topic-outline/summarizers/claude-cli.ts", LOGINS, freshPlace(SUMMARY_SEAM, summaryLogin, firstOfLogins as never) as never, env);
  assert.deepEqual(fails, []);
});
test("accounts.claude-order is taken by a summary made with the Claude Code CLI at each run (unit)", async () => {
  const fails = await proveOnePlace(SETTINGS["accounts.claude-order"], "summaries", "pi-config/extensions/topic-outline/summarizers/claude-cli.ts", ORDER, freshPlace(SUMMARY_SEAM, summaryLogin, firstOfOrder as never) as never, env);
  assert.deepEqual(fails, []);
});
