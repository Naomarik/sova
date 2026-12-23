// Run: pnpm test:int server/extension-dev-tool.integration.test.ts
// extension_dev driven for real: a hermetic Sova, a throwaway extension with a page and a program, chats in processes
// of their own and a scripted model that reports the tools each request declared and what each call answered. A chat in
// the extension's folder, one elsewhere, a worker and a chat with its sandbox On (a Claude Code chat: extension-dev-claude.integration.test.ts). The server has
// no SOVA_EXTENSIONS_FILE (a list named there never offers the mode) and
// lies in this checkout's .cache on Linux: the sandbox can't run over a home in the temp folder (shell-mode-sandbox.test.helper.ts).
import assert from "node:assert/strict";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { until } from "../scripts/e2e-release/fixtures";
import { startReleaseServer, type ModelAction, type ModelLogEntry, type ReleaseServer } from "../scripts/e2e-release/server-kit";
import { authCookieName } from "./auth";
import { refusalSkip, sandboxRoot, stopSandboxed } from "./shell-mode-sandbox.test.helper";

const TOOL = "extension_dev";
const program = (word: string) => `
import { createServer } from "node:http";
console.log("${word} started");
createServer((req, res) => { res.statusCode = req.url === "/api/health" ? 200 : 404; res.end("{}"); }).listen(Number(process.env.PORT), "127.0.0.1");
`;

let k: ReleaseServer;
let folder = "";
let elsewhere = "";
/** The user's own click in Sova's page. */
const click = async (path: string, body: unknown) => {
  const r = await k.http("POST", path, body, { cookie: `${authCookieName(k.hs.agentDir)}=${k.hs.token}` });
  assert.ok(r.status < 300, `${path}: ${r.status} ${JSON.stringify(r.json)}`);
  return r.json;
};
const devMode = (on: boolean) => click("/api/extensions/devtest/dev", { on });
const save = (word: string) => writeFileSync(join(folder, "backend", "server.mjs"), program(word));

before(async () => {
  k = await startReleaseServer({ env: { SOVA_EXTENSIONS_FILE: "" }, extensions: ["subagents", "sandbox"], root: sandboxRoot() });
  folder = join(k.hs.scratch, "ext-devtest");
  elsewhere = join(k.hs.scratch, "ext-devtest-not");
  for (const d of [elsewhere, join(folder, "dist"), join(folder, "backend")]) mkdirSync(d, { recursive: true });
  writeFileSync(join(folder, "sova-extension.json"), JSON.stringify({ version: 1, id: "devtest", title: "Dev Test", needsContract: "1.20", page: "dist", backend: { run: ["node", "backend/server.mjs"], folder: "backend" } }));
  writeFileSync(join(folder, "dist", "index.html"), "<h1>page</h1>");
  save("v1");
  const seen = await click("/api/extensions/inspect", { folder });
  await click("/api/extensions/install", { folder, version: seen.review.version });
});
after(async () => {
  if (!k) return;
  await click("/api/extensions/devtest/off", {}).catch(() => {});
  await k.stop().catch(() => []);
  await stopSandboxed(k.hs);
});

const open = async (cwd: string): Promise<string> => {
  const s = (await k.http("POST", "/api/sessions", { cwd })).json as { path?: string };
  assert.ok(s.path, JSON.stringify(s));
  return s.path;
};
const said = async (marker: string): Promise<ModelLogEntry[]> => (await k.model.log()).filter((e) => e.match === marker);
const finished = (marker: string) => until(`${marker} to finish`, async () => (await said(marker)).some((e) => e.action?.text === `${marker} done`), 120_000, 100);
/** Sends a message whose marker its actions are scripted on; answers each request of that reply, in order. */
const say = async (path: string, marker: string, actions: ModelAction[] = []): Promise<ModelLogEntry[]> => {
  await k.model.script(marker, [...actions, { text: `${marker} done` }]);
  const sent = await k.http("POST", "/api/sessions/prompt", { path, text: `${marker} please` });
  assert.equal(sent.status, 200, JSON.stringify(sent.json));
  await finished(marker);
  return said(marker);
};
const call = (verb: string, extra: Record<string, unknown> = {}): ModelAction => ({ tool: TOOL, args: { verb, ...extra } });
/** The picture script the tool's description names, found as it says: with no address it answers how it is used. */
const LOOK: ModelAction = { tool: "bash", args: { command: 'node "$SOVA_CHAT_LIVE_ROOT/scripts/look.mjs" 2>&1; true' } };
/** What the last call before this request answered. */
const answer = (e: ModelLogEntry | undefined) => e?.toolResults.at(-1) ?? "";

test("the tool comes at the next message once the mode is on, reloads the edited program, and goes when it is off; a chat elsewhere never changes", async () => {
  const here = await open(folder);
  const other = await open(elsewhere);
  const [before] = await say(here, "[here-before]");
  const [otherBefore] = await say(other, "[other-before]");
  assert.ok(!before!.tools.includes(TOOL), "not in development mode: not there");

  await devMode(true);
  save("v2");
  const [, afterReload, afterLog, afterStatus, afterAgain, afterLook] = await say(here, "[here-on]", [call("reload"), call("log"), call("status"), call("reload"), LOOK]);
  assert.deepEqual(afterReload!.tools, [...before!.tools, TOOL], "the chat's tools as they were, and this one");
  assert.match(answer(afterReload), /^devtest: Running\. Its program restarted\. No page of it is being looked at/);
  assert.match(answer(afterLog), /<<untrusted content: [^\n]*>>\n[\s\S]*v2 started[\s\S]*<<end of untrusted content>>/);
  assert.match(answer(afterStatus), /^devtest: Running\. No page of it is being looked at/);
  assert.match(answer(afterAgain), /^devtest: Running\. Nothing restarted/, "the same code: no restart");
  assert.match(answer(afterLook), /node look\.mjs <address> <picture\.png>/, "a chat outside any project finds the script");
  const [otherOn] = await say(other, "[other-on]");
  assert.deepEqual(otherOn!.tools, otherBefore!.tools, "a folder whose name only starts the same");

  await click("/api/extensions/devtest/program", { action: "stop" });
  save("v3");
  const [, held] = await say(here, "[here-stopped]", [call("reload")]);
  assert.match(answer(held), /^devtest: Stopped\. The user stopped its program, so this reload didn't start it\./);
  await click("/api/extensions/devtest/program", { action: "start" });

  await devMode(false);
  const [off] = await say(here, "[here-off]");
  assert.deepEqual(off!.tools, before!.tools, "gone at the next message, everything else as it was");
});

test("the mode going off while a reply runs: the next request of that reply has no tool", async () => {
  await devMode(true);
  const path = await open(folder);
  const flag = join(k.hs.scratch, "went-off");
  rmSync(flag, { force: true });
  // The first step waits until the switch is off.
  await k.model.script("[mid]", [{ tool: "bash", args: { command: `while [ ! -e ${flag} ]; do sleep 0.05; done` } }, { text: "[mid] done" }]);
  await k.http("POST", "/api/sessions/prompt", { path, text: "[mid] please" });
  await until("the first step", async () => (await said("[mid]")).length > 0, 60_000, 50);
  await devMode(false);
  writeFileSync(flag, "");
  await finished("[mid]");
  const [first, second] = await said("[mid]");
  assert.ok(first!.tools.includes(TOOL), "the control: it had it");
  assert.ok(!second!.tools.includes(TOOL), "the next request of the same reply doesn't");
});

test("a worker in the folder has it and can reload", async () => {
  await devMode(true);
  save("from the worker");
  await k.model.script("[worker-task]", [call("reload"), LOOK, { text: "[worker-task] done" }]);
  // A worker starts only inside its parent's folder or a worktree the parent tracks.
  const parent = await open(folder);
  await say(parent, "[spawns]", [{ tool: "agent_ops", args: { op: "spawn", prompt: "[worker-task] please", name: "w", cwd: folder, wake: false } }]);
  await finished("[worker-task]");
  const [first, after, looked] = await said("[worker-task]");
  assert.ok(first!.tools.includes(TOOL), `the worker's first request: ${first!.tools}`);
  assert.match(answer(after), /^devtest: Running\. Its program restarted\./);
  assert.match(answer(looked), /node look\.mjs <address>/);
});

test("a chat with its sandbox On can reload, though its shell can write neither Sova's state nor the home", async (t) => {
  await devMode(true);
  save("from the sandbox");
  const path = await open(folder);
  const on = await k.http("POST", `/api/sandbox?path=${encodeURIComponent(path)}`, { state: "on" });
  assert.equal(on.status, 200, JSON.stringify(on.json));
  const outside = join(k.hs.agentDir, "sova", "from-the-sandbox");
  const [, confined, reloaded] = await say(path, "[boxed]", [{ tool: "bash", args: { command: `touch ${outside} 2>/dev/null || echo state-closed` } }, call("reload")]);
  const why = answer(confined).includes("state-closed") ? undefined : refusalSkip(answer(confined));
  if (why) return t.skip(why);
  assert.match(answer(confined), /state-closed/);
  assert.equal(existsSync(outside), false, "it ran confined");
  assert.match(answer(reloaded), /^devtest: Running\. Its program restarted\./);
});
