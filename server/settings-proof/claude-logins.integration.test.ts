// Run: pnpm test:int server/settings-proof/claude-logins.integration.test.ts
// Settings → Accounts' Claude logins and this device's login order, as two real-process witnesses — the open chat and
// the researched answer's helper (a `claude -p` run) — where a real Claude process takes its login: a chat the chat
// manager opens in this process on the Claude Code provider, and a search tool's researched answer, with this tree's
// pi-config extensions linked into the scratch agent dir. Their `claude` is the runner's stand-in
// (scripts/fake-claude.mjs, first on PATH in this tier), which answers each turn naming the login directory it ran in
// ("Fake answer from login <dir>."): an added login's id, or Claude Code's own directory (CLAUDE_CONFIG_DIR here,
// signed in), and records each one-shot's login. The worker and summaries real-process cases were dropped to meet the
// everyday integration budget: their place proofs (values, missing=default, refusals, save cycle, opened handles) and
// the bindings' provenIn entries are in settings-proof/receiver-claude-logins-places.test.ts, and the worker child's
// env is asserted at the fake spawn port in receiver-claude-provider.test.ts; the summaries env builder is
// receiver-topic-outline-claude-cli.test.ts. The bindings' provenIn no longer names this file.
import { scratchAgentDir, dropScratchAgentDir } from "../testing/scratch-agent-dir";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { after, before, test } from "node:test";
import { linkPiConfigExtensions } from "../testing/agent-dir";
import type { ProofEnv, SettingBinding } from "./engine.test.helper";

for (const k of Object.keys(process.env)) if (/_API_KEY$|_AUTH_TOKEN$/.test(k)) delete process.env[k];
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

const done = async (h: Held): Promise<void> => void (await cm.disposeHeldChat(h.chat.path, "settings proof: observed"));

/** B signed in too (the binding's flow signs in only A), so either login answers when it is chosen. */
const withBSignedIn = (b: SettingBinding): SettingBinding => ({
  ...b,
  prepare: async (e: ProofEnv) => {
    signedIn(join(e.agentDir, "claude-accounts", B));
    await b.prepare?.(e);
  },
});

const LOGINS = withBSignedIn(ACCOUNTS_BINDINGS["accounts.claude-logins"] as SettingBinding);
const ORDER = withBSignedIn(ACCOUNTS_BINDINGS["accounts.claude-order"] as SettingBinding);

/** Save this device's order (A/B then default as listed) through the order's own route. */
const saveOrder = (order: string[], defaultEnabled = false) => ORDER.save({ local: { order: [...order, "default"], defaultEnabled } }, env);
/** Save the two logins' Use switches and names through their rows' own route. */
const saveLogins = (enabledA: boolean, enabledB: boolean) =>
  LOGINS.save([{ id: A, label: "Proof Work", enabled: enabledA }, { id: B, label: "Proof Spare", enabled: enabledB }], env);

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
test("a researched answer's Claude helper takes the login the saved Use switches and order give it, at each request", async () => {
  rmSync(join(agentDir, "claude-accounts.json"), { force: true });
  await ORDER.prepare?.(env); // A and B exist, B signed in
  assert.ok((await saveOrder([B, A])).ok);
  assert.ok((await saveLogins(true, false)).ok);
  const t = await aSearchTool(); // built before the saves: each request asks afresh
  assert.deepEqual(await researched(t), [A], "B is switched off: A runs despite the order's B first");
  assert.ok((await saveLogins(true, true)).ok);
  assert.deepEqual(await researched(t), [B], "both on, the saved order puts B first");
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
