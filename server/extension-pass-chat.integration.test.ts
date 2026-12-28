// Run: pnpm test:int server/extension-pass-chat.integration.test.ts
// A mode tool's pass (§app.extensions/tool-address) as real chat processes get it, over their own links: a whole
// hermetic server with the stand-in model, a chat whose tool calls its extension's program, a write-only helper that
// does the same in its worktree, and the chat's process killed mid-call and started again under the same chat id. The
// extension's program is this test: it keeps who Sova said was asking, and the pass the tool shows it, to try later.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { processFacts } from "../pi-config/extensions/process-facts/process-facts.ts";
import { authCookieName } from "./auth";
import { refusalSkip, sandboxRoot, stopSandboxed } from "./shell-mode-sandbox.test.helper";
import { startHermeticServer, type HermeticServer } from "./testing/hermetic-server";

interface Heard { tag: string; asker: string; pass: string }
const heard: Heard[] = [];
let program: Server;
let s: HermeticServer;
let chat: { id: string; path: string };

const TOOL = `
import { existsSync } from "node:fs";
let input = ""; for await (const c of process.stdin) input += c;
const { tag, until } = JSON.parse(input);
const { SOVA_EXTENSION_URL: url, SOVA_EXTENSION_PASS: pass } = process.env;
console.log((await fetch(url + "/rows?" + new URLSearchParams({ tag, pass }), { headers: { "x-sova-token": pass } })).status);
for (let i = 0; until && !existsSync(until) && i < 600; i++) await new Promise((r) => setTimeout(r, 100));
`;

before(async () => {
  program = createServer((req, res) => {
    const u = new URL(req.url!, "http://x");
    if (u.pathname === "/api/rows") heard.push({ tag: u.searchParams.get("tag") ?? "", asker: String(req.headers["x-sova-asker"]), pass: u.searchParams.get("pass") ?? "" });
    res.end("{}");
  });
  await new Promise<void>((r) => program.listen(0, "127.0.0.1", r));
  s = await startHermeticServer({
    extensions: ["sandbox", "subagents", "worktrees"],
    root: sandboxRoot(),
    prepare: ({ scratch, agentDir, work }) => {
      const git = (...args: string[]) => execFileSync("git", ["-c", "user.email=t@example.invalid", "-c", "user.name=t", "-c", "commit.gpgsign=false", ...args], { cwd: work, stdio: "ignore" });
      git("init", "-q", "-b", "master");
      git("add", "-A");
      git("commit", "-q", "-m", "one");
      const [kit, dist] = [join(scratch, "kit"), join(scratch, "dist")];
      mkdirSync(join(kit, "modes/look"), { recursive: true });
      mkdirSync(dist);
      writeFileSync(join(dist, "index.html"), "<!doctype html><title>kit</title>");
      writeFileSync(join(kit, "modes/look/MODE.md"), `---\ndescription: Look\nworkers: yes\ntools: [{"name": "ask", "description": "Ask the program", "command": ["node", "./ask.mjs"], "timeoutS": 90}]\n---\nLook.\n`);
      writeFileSync(join(kit, "modes/look/ask.mjs"), TOOL);
      const api = `http://127.0.0.1:${(program.address() as AddressInfo).port}`;
      writeFileSync(join(agentDir, "sova", "extensions.json"), JSON.stringify({ version: 1, extensions: [{ id: "kit", title: "The Kit", folder: kit, dist, api, modes: ["modes/look"] }] }));
    },
  });
  chat = (await api("POST", "/api/sessions", { cwd: s.work })).body;
  const mode = `/api/mode?path=${encodeURIComponent(chat.path)}`;
  const asked = await api("POST", mode, { projectModes: ["look"] });
  assert.equal(asked.status, 409, JSON.stringify(asked.body));
  const { id, toolsHash } = asked.body.needsApproval[0];
  const on = await api("POST", mode, { projectModes: ["look"], approve: [{ id, hash: toolsHash }] });
  assert.equal(on.status, 200, JSON.stringify(on.body));
});
after(async () => {
  if (s) await stopSandboxed(s);
  program.closeAllConnections();
  program.close();
});

/** As the user's own page. */
async function api(method: string, path: string, body?: unknown): Promise<{ status: number; body: any }> {
  const r = await fetch(`${s.base}${path}`, { method, headers: { cookie: `${authCookieName(s.agentDir)}=${s.token}`, "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  return { status: r.status, body: await r.json() };
}
async function until<T>(what: string, fn: () => T | undefined | false | Promise<T | undefined | false>, ms = 60_000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}\n${JSON.stringify(heard.map((h) => [h.tag, h.asker]))}\n${JSON.stringify(await transcript()).slice(-3000)}`);
    await new Promise((r) => setTimeout(r, 50));
  }
}
const transcript = async (): Promise<unknown[]> => (await api("GET", `/api/transcript?path=${encodeURIComponent(chat.path)}`)).body.items ?? [];
/** One prompt whose reply is a call of `tool`: the stand-in reads the directive. `]]` inside the arguments would end it. */
const callTool = async (tool: string, args: object) => {
  const text = `[[call:${tool} ${JSON.stringify(args).replaceAll("]]", "\\u005d\\u005d")}]]`;
  const r = await api("POST", "/api/sessions/prompt", { path: chat.path, text });
  assert.ok(r.status < 300, JSON.stringify(r.body));
};
const idle = () => until("the turn's end", async () => (await api("GET", `/api/sessions/summary?id=${encodeURIComponent(chat.id)}`)).body.busy === false);
const called = (tag: string) => until(`the program to hear ${tag}`, () => heard.find((h) => h.tag === tag));
/** What Sova answers a request that shows this pass. */
const opens = async (pass: string) => (await fetch(`${s.base}/ext/kit/api/again`, { headers: { "x-sova-token": pass } })).status;
/** The running process of this chat: only the chat's own has the socket it serves in its environment. */
const chatPid = () => [...(processFacts().environments() ?? [])].find(([, env]) => env.PI_CODING_AGENT_DIR === s.agentDir && env.SOVA_CHAT_ID === chat.id && env.SOVA_CHAT_SOCK)?.[0];

test("a chat's tool gets a pass from its own process: the program hears the chat, and the pass ends with the call", async () => {
  const go = join(s.work, "go-1");
  await callTool("look__ask", { tag: "chat", until: go });
  const h = await called("chat");
  assert.equal(h.asker, `chat:${chat.id}`);
  assert.equal(await opens(h.pass), 200, "while the call runs");
  writeFileSync(go, "");
  await idle();
  assert.equal(await opens(h.pass), 401, "the call ended");
});

test("a write-only helper's call is the helper's", async (t) => {
  await callTool("worktree", { action: "create", name: "helper", path: join(s.scratch, "tree") });
  await idle();
  await callTool("agent_ops", { op: "spawn", name: "h", cwd: join(s.scratch, "tree"), wake: false, prompt: `[[call:look__ask ${JSON.stringify({ tag: "helper" })}]]` });
  const h = await until("the helper's call", async () => {
    const said = /Sandbox unavailable[^"]*|sandbox probe failed[^"]*/.exec(JSON.stringify(await transcript()))?.[0];
    return said ? { refused: said } : heard.find((x) => x.tag === "helper");
  });
  if ("refused" in h) {
    const why = refusalSkip(h.refused);
    assert.ok(why, h.refused);
    return t.skip(why);
  }
  assert.match(h.asker, /^helper:.+/);
  assert.notEqual(h.asker, `helper:${chat.id}`, "its own id, not its chat's");
  await until("its pass to end with the call", async () => (await opens(h.pass)) === 401);
  await idle();
});

test("a process killed mid-call takes its pass with it: the chat's next process, under the same id, gets its own", async () => {
  const go = join(s.work, "go-2");
  await callTool("look__ask", { tag: "before", until: go });
  const old = await called("before");
  assert.equal(await opens(old.pass), 200);
  const pid = chatPid();
  assert.ok(pid, "the chat's process");
  process.kill(pid, "SIGKILL");
  await until("a new process", () => {
    const now = chatPid();
    return now !== undefined && now !== pid;
  }, 5000).catch(() => {}); // Sova may start it again itself; the prompt below does otherwise.
  await until("the chat to take a prompt", async () => {
    const r = await api("POST", "/api/sessions/prompt", { path: chat.path, text: `[[call:look__ask ${JSON.stringify({ tag: "after", until: go })}]]` });
    return r.status < 300;
  });
  const now = await called("after");
  assert.equal(now.asker, old.asker, "the same chat");
  assert.deepEqual([await opens(old.pass), await opens(now.pass)], [401, 200], "only the process that runs has a pass");
  writeFileSync(go, "");
  await idle();
});
