// Run: pnpm test:int server/settings-proof/claude-logins.integration.test.ts
// Settings → Accounts' Claude logins and this device's login order, proven where a Claude process takes its login
// (pi-config/extensions/claude-code/provider/index.ts, its session bridge's chooseLogin at each child start): real chats
// and workers the chat manager opens in this process on the Claude Code provider, with this tree's pi-config extensions
// linked into the scratch agent dir. Their `claude` is the runner's stand-in (scripts/fake-claude.mjs, first on PATH in
// this tier), which answers each turn naming the login directory it ran in ("Fake answer from login <dir>."): an added
// login's id, or Claude Code's own directory (CLAUDE_CONFIG_DIR here, signed in). What is proven: the login a chat's,
// and a worker's, Claude process ran on; and the login of each one-shot `claude -p` run (a researched answer's helper,
// a summary on a Claude Code line), which the stand-in records with it. The bindings (bindings/accounts.test.helper.ts) name this file for those
// places, and settings-proof/bindings.test.ts checks it holds the proveOnePlace calls.
import { scratchAgentDir, dropScratchAgentDir } from "../testing/scratch-agent-dir";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { after, before, test } from "node:test";
import { linkPiConfigExtensions } from "../testing/agent-dir";
import type { ProofEnv, SettingBinding } from "./engine.test.helper";

for (const k of Object.keys(process.env)) if (/_API_KEY$|_AUTH_TOKEN$/.test(k)) delete process.env[k];
const ROOT = join(import.meta.dirname, "..", "..");
const agentDir = scratchAgentDir;
const signedIn = (dir: string) => {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, ".credentials.json"), JSON.stringify({ claudeAiOauth: { accessToken: "fake", refreshToken: "fake", expiresAt: Date.now() + 8 * 3600_000 } }));
};
// Claude Code's own login: a directory of the test's, signed in, so a process on it answers too (by this name).
const OWN_DIR = join(agentDir, "own-claude");
signedIn(OWN_DIR);
process.env.CLAUDE_CONFIG_DIR = OWN_DIR;
// A one-shot (`claude -p` with a JSON envelope: a summary, a researched answer) answers, and each run is recorded with
// the login it ran on (scripts/fake-claude.mjs FAKE_CLAUDE_ONESHOT, FAKE_CLAUDE_RECORD).
const RECORD = join(agentDir, "claude-record.jsonl");
process.env.FAKE_CLAUDE_ONESHOT = "1";
process.env.FAKE_CLAUDE_RECORD = RECORD;
mkdirSync(join(agentDir, "sessions", "live"), { recursive: true });
linkPiConfigExtensions(agentDir);
writeFileSync(join(agentDir, "settings.json"), JSON.stringify({ retry: { enabled: false } }));
const cwd = join(agentDir, "proof-cwd");
mkdirSync(cwd, { recursive: true });

await import("../testing/in-process-chats"); // chats open in this process (the server hosts none)
const cm = await import("../chat-manager");
const { canonicalPath } = await import("../paths");
const { SETTINGS } = await import("../../shared/settings");
const { proveOnePlace } = await import("./engine.test.helper");
const { ACCOUNTS_BINDINGS } = await import("./bindings/accounts.test.helper");
const { proofEnv, json } = await import("./harness.test.helper");
const env = await proofEnv(agentDir);
before(async () => {
  await cm.warmChatRuntime();
});
after(async () => {
  await cm.disposeAllChats();
  dropScratchAgentDir();
});

const MODEL = "claude-opus-5-5";
const A = "l-0000000a";
const B = "l-0000000b";
/** The login a process ran on, from the directory its answer names: an added login's id, or `default` (Claude Code's own). */
const loginOf = (dir: string): string => (dir === basename(OWN_DIR) ? "default" : dir);

/** The login the newest answer in a session file names, once there is one after `from` answers. */
async function answered(path: string, from: number): Promise<string> {
  const end = Date.now() + 30_000;
  for (;;) {
    const said = existsSync(path) ? [...readFileSync(path, "utf8").matchAll(/Fake answer from login (\S+?)\./g)].map((m) => m[1]!) : [];
    if (said.length > from) return loginOf(said.at(-1)!);
    const refused = existsSync(path) && /Not logged in/.test(readFileSync(path, "utf8"));
    if (refused || Date.now() > end) throw new Error(`no answer naming a login in ${path}${refused ? " (a login answered not signed in)" : ""}`);
    await new Promise((r) => setTimeout(r, 20));
  }
}

type Chat = Awaited<ReturnType<typeof cm.acquireChat>>;
interface Held {
  chat: Chat;
  turns: number;
}
/** One turn of a held chat; the login its Claude process ran on. */
async function turnOn(h: Held): Promise<string> {
  await h.chat.acceptPrompt(`turn ${h.turns + 1}`, undefined, "server").turn;
  return answered(h.chat.path, h.turns++);
}

/** A new Sova chat on the Claude Code provider, made as the page makes one (POST /api/sessions, then its model) and held open: no Claude process yet. */
async function aChat(): Promise<Held> {
  const made = await env.request("/api/sessions", json("POST", { cwd }));
  assert.ok(made.ok, `a new chat: ${made.status} ${await made.clone().text()}`);
  const { path } = (await made.json()) as { path: string };
  const conf = await env.request("/api/sessions/configure", json("POST", { path, model: `claude-code-cli/${MODEL}` }));
  assert.ok(conf.ok, `its model: ${conf.status} ${await conf.clone().text()}`);
  return { chat: await cm.acquireChat(path), turns: 0 };
}

/** A Claude Code worker, opened as a parent's agent_spawn opens one (its loadout: the provider's extension, model and flags). */
let workers = 0;
const workersDir = join(agentDir, "sessions", "--proof-workers--");
mkdirSync(workersDir, { recursive: true });
async function aWorker(): Promise<Held> {
  workers++;
  const sid = `01a2b3c4-0000-7000-8000-${String(workers).padStart(12, "0")}`;
  const path = canonicalPath(join(workersDir, `2026-12-19T00-00-00-000Z_${sid}.jsonl`));
  writeFileSync(path, `${JSON.stringify({ type: "session", version: 3, id: sid, timestamp: "2026-12-19T00:00:00.000Z", cwd })}\n`);
  cm.setWorkerSpec(path, {
    kind: "worker",
    parent: { sessionId: "p", path: "/p.jsonl", workerId: `ag_${workers}` },
    cwd,
    model: `claude-code-cli/${MODEL}`,
    thinking: null,
    builtins: null,
    extensions: [join(ROOT, "pi-config", "extensions", "claude-code", "index.ts")],
    flags: { "claude-code-provider": true, "claude-code-model": MODEL },
    appendSystemPrompt: null,
    env: {},
    agentDir: null,
    lowered: true,
  } as never);
  return { chat: await cm.acquireChat(path, true), turns: 0 };
}
const done = async (h: Held): Promise<void> => void (await cm.disposeHeldChat(h.chat.path, "settings proof: observed"));

/** B signed in too (the binding's flow signs in only A), so either login answers when it is chosen. */
const withBSignedIn = (b: SettingBinding): SettingBinding => ({
  ...b,
  prepare: async (e: ProofEnv) => {
    signedIn(join(e.agentDir, "claude-accounts", B));
    await b.prepare?.(e);
  },
});

/** The login a Claude process takes for each value, as each binding's chip place says (the order's first usable, else its first). */
type Login = { id: string; enabled: boolean };
const firstOfLogins = (v: Login[]): string => v.find((l) => l.enabled)?.id ?? "default";
type Device = { order: string[]; defaultEnabled?: boolean };
const firstOfOrder = (v: Record<string, Device>): string => (v.local?.defaultEnabled !== false ? "default" : v.local!.order.filter((id) => id !== "default")[0]!);

const CHAT_SEAM = "pi-config/extensions/claude-code/provider/index.ts → its session bridge's chooseLogin as a chat's Claude process starts (provider/session-bridge.ts spawnFresh): the login it runs on";
const WORKER_SEAM = "pi-config/extensions/claude-code/provider/index.ts in a worker's loadout → its session bridge's chooseLogin as the worker's Claude process starts: the login it runs on";

/**
 * A process as it starts (a new chat's, or a new worker's, first), and one already running before the save: it ran a
 * turn, so its Claude process is up, and its next turn keeps the login that process started on (the moment is the
 * process's start: a running one takes a change only when it starts again).
 */
const processPlace = <T>(seam: string, open: () => Promise<Held>, expect: (v: T) => string) => ({
  seam,
  observe: async () => {
    const h = await open();
    try {
      return await turnOn(h);
    } finally {
      await done(h);
    }
  },
  expect,
  opened: {
    take: async () => {
      const h = await open();
      await turnOn(h);
      return h;
    },
    observe: async (h: unknown) => {
      try {
        return await turnOn(h as Held);
      } finally {
        await done(h as Held);
      }
    },
  },
});

const LOGINS = withBSignedIn(ACCOUNTS_BINDINGS["accounts.claude-logins"] as SettingBinding);
const ORDER = withBSignedIn(ACCOUNTS_BINDINGS["accounts.claude-order"] as SettingBinding);

test("accounts.claude-logins is taken by a chat's Claude process as it starts", async () => {
  const fails = await proveOnePlace(SETTINGS["accounts.claude-logins"], "open-chats", "pi-config/extensions/claude-code/provider/index.ts", LOGINS, processPlace(CHAT_SEAM, aChat, firstOfLogins), env);
  assert.deepEqual(fails, []);
});
test("accounts.claude-logins is taken by a worker's Claude process as it starts", async () => {
  const fails = await proveOnePlace(SETTINGS["accounts.claude-logins"], "workers", "pi-config/extensions/claude-code/provider/index.ts", LOGINS, processPlace(WORKER_SEAM, aWorker, firstOfLogins), env);
  assert.deepEqual(fails, []);
});
test("accounts.claude-order is taken by a chat's Claude process as it starts", async () => {
  const fails = await proveOnePlace(SETTINGS["accounts.claude-order"], "open-chats", "pi-config/extensions/claude-code/provider/index.ts", ORDER, processPlace(CHAT_SEAM, aChat, firstOfOrder), env);
  assert.deepEqual(fails, []);
});
test("accounts.claude-order is taken by a worker's Claude process as it starts", async () => {
  const fails = await proveOnePlace(SETTINGS["accounts.claude-order"], "workers", "pi-config/extensions/claude-code/provider/index.ts", ORDER, processPlace(WORKER_SEAM, aWorker, firstOfOrder), env);
  assert.deepEqual(fails, []);
});

// ---- one-shots: a summary and a researched answer, each a `claude -p` run on the first usable login at its start ----

/** The logins of the one-shot runs recorded since the last `forget`, in order. */
const oneShots = (): string[] =>
  existsSync(RECORD)
    ? readFileSync(RECORD, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as { login?: string; oneshot?: string }).filter((r) => typeof r.oneshot === "string").map((r) => loginOf(r.login ?? ""))
    : [];
const forget = (): void => rmSync(RECORD, { force: true });

/** The search tool as a chat holds it (server/web/tools.ts searchTool, built when the chat's tools are), asked for a researched answer. */
type Tool = Awaited<ReturnType<typeof aSearchTool>>;
async function aSearchTool() {
  const { searchTool } = await import("../web/tools");
  return searchTool({ path: join(agentDir, "proof-search.jsonl"), sessionId: "proof-search" });
}
async function researched(t: Tool): Promise<string[]> {
  forget();
  const out = await t.execute("proof", { query: "which login answers this", answer: true }, new AbortController().signal, undefined, undefined as never);
  const said = JSON.stringify(out);
  if (!said.includes("Fake summary")) throw new Error(`the researched answer wasn't Claude's: ${said.slice(0, 300)}`);
  return oneShots();
}
const SEARCH_SEAM = "server/web/depth.ts askClaude (a researched answer's Claude helper, through server/web/tools.ts searchTool answer:true): the logins its `claude -p` runs on";
const searchPlace = <T>(expect: (v: T) => string) => ({
  seam: SEARCH_SEAM,
  observe: async () => researched(await aSearchTool()),
  expect: (v: T) => [expect(v)],
  // A chat's search tool, built before the save, asks at each call.
  opened: { take: aSearchTool, observe: (h: unknown) => researched(h as Tool) },
});

test("accounts.claude-logins is taken by a researched answer's Claude helper at each request", async () => {
  const fails = await proveOnePlace(SETTINGS["accounts.claude-logins"], "search", "server/web/depth.ts", LOGINS, searchPlace(firstOfLogins), env);
  assert.deepEqual(fails, []);
});
test("accounts.claude-order is taken by a researched answer's Claude helper at each request", async () => {
  const fails = await proveOnePlace(SETTINGS["accounts.claude-order"], "search", "server/web/depth.ts", ORDER, searchPlace(firstOfOrder), env);
  assert.deepEqual(fails, []);
});

/**
 * A summary run of a chat's topic outline on a Claude Code summary line (pi-config/extensions/topic-outline's
 * summarizers/claude-cli.ts, its `claude -p` started on the first usable login at each run): the line saved as Settings →
 * Summaries saves it, the outline run at once after each turn (topic-outline.json's trigger).
 */
const LINE_MODEL = "claude-haiku-5-5";
async function claudeLine(e: ProofEnv): Promise<void> {
  const res = await e.request("/api/settings/summarizer", json("PUT", { primary: { backend: "claude-code", model: LINE_MODEL }, fallback: null }));
  if (!res.ok) throw new Error(`the summary line wasn't saved: ${res.status} ${await res.text()}`);
  writeFileSync(join(e.agentDir, "topic-outline.json"), JSON.stringify({ trigger: { debounceMs: 0, minNewMessages: 1 } }));
}
interface Outlined extends Held {
  statuses: string[];
}
/** A chat open with its outline's statuses taken as its page takes them. */
async function anOutlineChat(): Promise<Outlined> {
  const h = await aChat();
  const statuses: string[] = [];
  const take = (m: unknown) => {
    const r = (m as { type?: string; request?: { method?: string; statusKey?: string; statusText?: string } }).request;
    if ((m as { type?: string }).type === "ui_request" && r?.method === "setStatus" && r.statusKey === "topic-outline") statuses.push(r.statusText ?? "");
  };
  h.chat.attach({ send: take, sendRaw: (j: string) => take(JSON.parse(j)) } as never);
  return { ...h, statuses };
}
/** One turn, and the summary run after it to its end (the status after the one saying it outlines): the logins its one-shots ran on. */
async function summaryLogins(o: Outlined): Promise<string[]> {
  forget();
  const from = o.statuses.length;
  await turnOn(o);
  const end = Date.now() + 30_000;
  const outlining = () => o.statuses.slice(from).findIndex((x) => x.includes("outlining"));
  while (!(outlining() >= 0 && o.statuses.length > from + outlining() + 1)) {
    if (Date.now() > end) throw new Error(`no summary run ended: ${JSON.stringify(o.statuses.slice(from))}`);
    await new Promise((r) => setTimeout(r, 20));
  }
  return [...new Set(oneShots())];
}
const SUMMARY_SEAM = "pi-config/extensions/topic-outline/summarizers/claude-cli.ts (a chat's topic-outline summary run on a Claude Code line, its loginEnv at each run): the logins its `claude -p` runs on";
const summaryPlace = <T>(expect: (v: T) => string) => ({
  seam: SUMMARY_SEAM,
  observe: async () => {
    const o = await anOutlineChat();
    try {
      return await summaryLogins(o);
    } finally {
      await done(o);
    }
  },
  expect: (v: T) => [expect(v)],
  // A chat open before the save: its outline's next run takes the login afresh.
  opened: {
    take: anOutlineChat,
    observe: async (h: unknown) => {
      try {
        return await summaryLogins(h as Outlined);
      } finally {
        await done(h as Held);
      }
    },
  },
});
const withClaudeLine = (b: SettingBinding): SettingBinding => ({
  ...b,
  prepare: async (e: ProofEnv) => {
    await claudeLine(e);
    await b.prepare?.(e);
  },
});

test("accounts.claude-logins is taken by a summary made with the Claude Code CLI at each run", async () => {
  const fails = await proveOnePlace(SETTINGS["accounts.claude-logins"], "summaries", "pi-config/extensions/topic-outline/summarizers/claude-cli.ts", withClaudeLine(LOGINS), summaryPlace(firstOfLogins), env);
  assert.deepEqual(fails, []);
});
test("accounts.claude-order is taken by a summary made with the Claude Code CLI at each run", async () => {
  const fails = await proveOnePlace(SETTINGS["accounts.claude-order"], "summaries", "pi-config/extensions/topic-outline/summarizers/claude-cli.ts", withClaudeLine(ORDER), summaryPlace(firstOfOrder), env);
  assert.deepEqual(fails, []);
});

// ---- a running chat whose Claude process starts again: it keeps its login while that is usable, else moves, saying so ----

type LoginEntry = { login: string; from?: string; reason?: string; cause?: string };
const loginEntries = (path: string): LoginEntry[] =>
  readFileSync(path, "utf8")
    .split("\n")
    .filter(Boolean)
    .map((l) => JSON.parse(l) as { type?: string; customType?: string; data?: LoginEntry })
    .filter((e) => e.type === "custom" && e.customType === "claude-login")
    .map((e) => e.data!);
/** The chat's process started again, the cheap way: another Claude model picked, as the composer's model menu picks it. */
async function restartOn(h: Held, model: string): Promise<void> {
  const conf = await env.request("/api/sessions/configure", json("POST", { path: h.chat.path, model: `claude-code-cli/${model}` }));
  assert.ok(conf.ok, `the model change: ${conf.status} ${await conf.clone().text()}`);
}

test("a chat whose Claude process starts again keeps its login while it is usable, and moves to the next, saying why, once it is off", async () => {
  // A and B signed in and on, A first (a registry of nothing else: no device order an earlier test saved); then Use
  // switched as the login's row switches it (PATCH /api/claude/accounts/:id).
  rmSync(join(agentDir, "claude-accounts.json"), { force: true });
  await LOGINS.prepare?.(env);
  const saved = await LOGINS.save([{ id: A, label: "Proof Work", enabled: true }, { id: B, label: "Proof Spare", enabled: true }], env);
  assert.ok(saved.ok, await saved.clone().text());
  const h = await aChat();
  try {
    assert.equal(await turnOn(h), A, "it starts on A, the order's first");
    // The control: B put first (Up and Down, PUT /api/claude/accounts/order) while A is still on; the process starts again
    // on another model and stays on A, with nothing recorded: a login still usable is kept, whatever the order says.
    const order = await env.request("/api/claude/accounts/order", json("PUT", { order: [B, A, "default"] }));
    assert.ok(order.ok, await order.clone().text());
    await restartOn(h, "claude-haiku-5-5");
    assert.equal(await turnOn(h), A, "a restart keeps a login that is still on");
    assert.deepEqual(loginEntries(h.chat.path).map((e) => e.login), [A]);
    const off = await env.request(`/api/claude/accounts/${A}`, json("PATCH", { enabled: false }));
    assert.ok(off.ok, await off.clone().text());
    // While the process runs, the next turn stays on A (next-process: the moment it takes a change).
    assert.equal(await turnOn(h), A, "a running process keeps its login");
    await restartOn(h, MODEL);
    assert.equal(await turnOn(h), B, "started again, it moves to the next usable login");
    const moved = loginEntries(h.chat.path).at(-1)!;
    assert.deepEqual([moved.login, moved.from, moved.reason], [B, A, "moved"], `the move is recorded: ${JSON.stringify(moved)}`);
    const rows = (await (await env.request(`/api/transcript?path=${encodeURIComponent(h.chat.path)}`)).json()) as { items: { loginNote?: boolean; text?: string }[] };
    const note = rows.items.filter((it) => it.loginNote).at(-1)?.text ?? "";
    assert.match(note, /Proof Work is off in Settings → Accounts/, `its note says why: ${note}`);
  } finally {
    await done(h);
  }
});
