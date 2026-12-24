// Run: node scripts/run-tests.mjs server/modes/tool-launch.integration.test.ts
// A mode's tool in a confined chat or helper (§chat.sandbox/mode-tools) and its way to its extension's program
// (§app.extensions/tool-address), through the real tool definitions, sandbox, server and pass. Judged from outside: the
// files on the host and what the programs were sent, never what the tool says. The same tool unconfined does each
// forbidden thing first, so a tool that merely broke can't pass.
import assert from "node:assert/strict";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { chatRouterUp } from "../chat-router-up.test.helper";
import { refusalSkip, sandboxRoot } from "../shell-mode-sandbox.test.helper";

// Off /tmp on Linux: a confined command has a /tmp of its own.
const base = sandboxRoot() ?? tmpdir();
mkdirSync(base, { recursive: true });
const root = mkdtempSync(join(base, "tl-"));
const agentDir = join(root, "agent");
process.env.PI_CODING_AGENT_DIR = agentDir;
process.env.SOVA_EXTENSIONS_FILE = join(root, "extensions.json");
process.env.PORT = "0";
process.env.TOOL_LAUNCH_SECRET = "zebracorn-91d2";
mkdirSync(join(agentDir, "sessions", "live"), { recursive: true });
cpSync(join(import.meta.dirname, "..", "..", "pi-config", "sandbox-policy"), join(agentDir, "sandbox-policy"), { recursive: true });
const dist = join(root, "dist");
mkdirSync(dist);
writeFileSync(join(dist, "index.html"), "<!doctype html><title>kit</title>");
const mode = join(root, "mode");
mkdirSync(mode);
const work = join(root, "work");
mkdirSync(work);

const routerUp = await chatRouterUp();
const { server } = await import("../index");
const { answerChatAsk } = await import("../chat-handle");
const { extensionPasses } = await import("../extension-pass");
const { setExtensionPassPort } = await import("../extension-pass-port");
const { setParentChats } = await import("../session-senders");
const { PROGRAM_CUT_OFF, ToolLaunch } = await import("./tool-launch");
type ToolLaunch = InstanceType<typeof ToolLaunch>;
const { projectToolDefinitions } = await import("../../pi-config/extensions/mode/project-tools.ts");
const { toolsHashOf } = await import("../../pi-config/extensions/mode/project-discovery.ts");
const { writeOnlyScope } = await import("../../pi-config/extensions/sandbox/policy.ts");

// The tool: tries everything, writes what it saw into the worktree, ends as asked.
writeFileSync(join(mode, "try.mjs"), `
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
let input = ""; for await (const c of process.stdin) input += c;
const a = JSON.parse(input);
const seen = { url: process.env.SOVA_EXTENSION_URL ?? null, pass: process.env.SOVA_EXTENSION_PASS ?? null, tool: process.env.SOVA_TOOL_NAME, secret: process.env.TOOL_LAUNCH_SECRET ?? null };
try { writeFileSync(a.outside, "escaped"); } catch (e) { seen.outside = e.code; }
try { seen.runner = readFileSync("/proc/1/cmdline", "utf8"); } catch {}
const ask = async (url, headers = {}) => { try { return (await fetch(url, { headers, signal: AbortSignal.timeout(4000) })).status; } catch { return "none"; } };
seen.direct = await ask(a.direct);
if (seen.url) seen.program = await ask(seen.url + "/rows", { "x-sova-token": seen.pass, "x-sova-asker": "you" });
writeFileSync("seen.json", JSON.stringify(seen));
if (a.beat) { setInterval(() => appendFileSync("beat", "."), 50); await new Promise(() => {}); }
if (a.says) { console.log("the tool's own output"); for (const line of a.says) console.error(line); }
process.exit(a.exit ?? 0);
`);
const decl = { name: "try", description: "Tries", params: { type: "object", properties: {} }, command: ["node", "./try.mjs"], timeoutS: 60 };
const copy = (owned: boolean) => ({ id: "look", dir: mode, tools: [decl], toolsHash: toolsHashOf(mode, [decl] as never, {} as never), ...(owned ? { owner: { ext: "kit" } } : {}) });

let backend: Server;
let direct = "";
const program: Array<{ url: string; asker: string | undefined }> = [];
const hits: string[] = [];
before(async () => {
  backend = createServer((req, res) => {
    if (req.url === "/direct") hits.push("direct");
    else if (req.url !== "/api/health") program.push({ url: req.url!, asker: req.headers["x-sova-asker"] as string });
    res.end("{}");
  });
  await new Promise<void>((r) => backend.listen(0, "127.0.0.1", r));
  const api = `http://127.0.0.1:${(backend.address() as { port: number }).port}`;
  direct = `${api}/direct`;
  writeFileSync(process.env.SOVA_EXTENSIONS_FILE!, JSON.stringify({ version: 1, extensions: [{ id: "kit", dist, api }] }));
  if (!server.listening) await new Promise((r) => server.once("listening", r));
  await routerUp();
});
after(() => {
  setExtensionPassPort(null);
  server.close();
  backend.closeAllConnections();
  backend.close();
  rmSync(root, { recursive: true, force: true });
});

type Where = "off" | "write-only" | "on";
let n = 0;
/** One call of the tool as the chat `chat` makes it, in a folder of its own. */
async function call(where: Where, o: { owned?: boolean; args?: object; chat?: string; timeoutMs?: number; scope?: object; over?: (options: ToolLaunch["options"]) => object } = {}) {
  const cwd = join(work, `w${++n}`);
  mkdirSync(cwd);
  const outside = join(root, `outside-${n}`);
  const chat = o.chat ?? "chat-1";
  // The server's side of the ask, as the chat's own link carries it.
  extensionPasses.register({ running: (id) => id === chat, chatAt: (p) => (p === chat ? { chat, process: "p" } : undefined) });
  setParentChats((id) => (id === "helper-1" ? "chat-1" : undefined));
  const passes: string[] = [];
  setExtensionPassPort({
    pass: async (ext, callMs) => {
      const r = (await answerChatAsk(chat, "extension.pass", { ext, callMs })) as { url: string; pass: string } | null;
      if (r) passes.push(r.pass);
      return r;
    },
    done: (pass) => void answerChatAsk(chat, "extension.passDone", { pass }),
  });
  const launch = new ToolLaunch({ cwd: () => cwd, id: () => chat });
  const scope = { worktreeRoots: [], ...(where === "write-only" ? { parent: writeOnlyScope(cwd) } : {}), ...o.scope };
  launch.heard({ version: 1, on: where !== "off", extensionPath: "", enforcement: "full", scope });
  const c = copy(o.owned !== false);
  const [def] = projectToolDefinitions(c as never, { cwd: () => cwd, projectRoot: cwd, owned: async () => ({ dir: mode, tool: decl as never }), ...launch.options, ...o.over?.(launch.options), ...(o.timeoutMs ? { timeoutMs: o.timeoutMs } : {}) });
  program.length = hits.length = 0;
  let text = "";
  let threw = false;
  try {
    text = (await def!.execute("c", { outside, direct, ...o.args })).content[0]!.text;
  } catch (err) {
    threw = true;
    text = (err as Error).message;
  }
  const seen = existsSync(join(cwd, "seen.json")) ? JSON.parse(readFileSync(join(cwd, "seen.json"), "utf8")) : null;
  return { text, threw, seen, cwd, escaped: existsSync(outside), program: [...program], direct: hits.length, passes };
}
/** The sandbox can't run on this computer: the case says why and is skipped, never passed. */
const cant = (t: { skip(why?: string): void }, r: { text: string }): boolean => {
  if (!/Sandbox unavailable/.test(r.text)) return false;
  const why = refusalSkip(r.text);
  assert.ok(why, r.text);
  t.skip(why);
  return true;
};

test("unconfined: it writes where it likes and reaches the program as its chat (the checks below can fail)", async () => {
  const r = await call("off");
  assert.equal(r.escaped, true, r.text);
  assert.equal(r.direct, 1);
  assert.deepEqual(r.program, [{ url: "/api/rows", asker: "chat:chat-1" }]);
  assert.equal(r.seen.url, `http://127.0.0.1:${(server.address() as { port: number }).port}/ext/kit/api`);
  assert.equal(extensionPasses.holderOf(r.passes[0]), null, "the pass ended with the call");
});

test("a write-only helper: it writes only in its worktree, and reaches the program as that helper", async (t) => {
  const r = await call("write-only", { chat: "helper-1" });
  if (cant(t, r)) return;
  assert.equal(r.threw, false, r.text);
  assert.ok(r.seen, "it wrote in its worktree");
  assert.equal(r.escaped, false, "nothing outside");
  assert.equal(r.seen.tool, "try");
  assert.deepEqual(r.program, [{ url: "/api/rows", asker: "helper:helper-1" }]);
  assert.equal(r.seen.secret, "zebracorn-91d2", "its environment is the helper's own");
  if (process.platform === "linux") {
    assert.match(r.seen.runner, /--args/, "process 1 is the sandbox's runner");
    for (const s of ["zebracorn-91d2", r.passes[0]!]) assert.ok(!r.seen.runner.includes(s), "never on the runner's command line");
  }
  assert.equal(extensionPasses.holderOf(r.passes[0]), null, "the pass ended with the call");
});

test("a helper's own slot runs its parent's copy inside the helper's confinement", async (t) => {
  const { default: slot } = await import("../harness/pi/modes-project-tools-worker");
  const { PROJECT_TOOLS_FILE_ENV, writeWorkerToolsFile } = await import("../../pi-config/extensions/mode/project-tools.ts");
  const cwd = join(work, "slot");
  mkdirSync(cwd);
  const outside = join(root, "outside-slot");
  process.env[PROJECT_TOOLS_FILE_ENV] = writeWorkerToolsFile(agentDir, [{ v: 1, description: "d", workers: true, text: "t", sha: "e".repeat(64), ...copy(false) } as never])!;
  type Tool = { name: string; execute(id: string, args: unknown): Promise<{ content: { text: string }[] }> };
  const tools: Tool[] = [];
  const on = new Map<string, (event: unknown, ctx: unknown) => Promise<void>>();
  let state: (data: unknown) => void = () => {};
  slot({ registerTool: (d: Tool) => tools.push(d), getActiveTools: () => [], setActiveTools() {}, on: (n: string, f: never) => on.set(n, f), events: { on: (n: string, f: never) => (n === "sandbox:state" ? (state = f) : undefined), emit() {} } } as never);
  delete process.env[PROJECT_TOOLS_FILE_ENV];
  await on.get("session_start")!({}, { cwd, sessionManager: { getSessionId: () => "helper-1" } });
  state({ version: 1, on: true, scope: { worktreeRoots: [], parent: writeOnlyScope(cwd) } });
  const text = await tools[0]!.execute("c", { outside, direct }).then((r) => r.content[0]!.text, (e: Error) => e.message);
  if (cant(t, { text })) return;
  assert.ok(existsSync(join(cwd, "seen.json")), text);
  assert.equal(existsSync(outside), false);
});

test("under On: confined, no address, no host port; a failed call says why it may have failed", async (t) => {
  const ok = await call("on");
  if (cant(t, ok)) return;
  assert.ok(ok.seen, ok.text);
  assert.equal(ok.escaped, false);
  assert.deepEqual([ok.seen.url, ok.seen.pass, ok.passes], [null, null, []]);
  assert.deepEqual([ok.program, ok.direct], [[], 0], "no host port is reached");
  assert.equal(ok.seen.secret, null, "the sandbox's environment");
  assert.ok(!ok.text.includes(PROGRAM_CUT_OFF), "a call that worked says nothing of it");
  const failed = await call("on", { args: { exit: 3 } });
  assert.match(failed.text, /^Exit code 3\./);
  assert.ok(failed.text.endsWith(`\n\n${PROGRAM_CUT_OFF}`), failed.text);
  const late = await call("on", { args: { beat: true }, timeoutMs: 8000 });
  assert.equal(late.threw, true);
  assert.ok(late.text.endsWith(`\n\n${PROGRAM_CUT_OFF}`), late.text);
});

test("a tool that ran and printed what the sandbox's runner prints: its output is kept, and nothing says it never ran", async (t) => {
  const r = await call("write-only", { args: { exit: 1, says: ["bwrap: not the runner", "sandbox-exec: not the runner"] } });
  if (cant(t, r)) return;
  assert.ok(r.seen, "it ran");
  assert.equal(r.threw, true, "still a failed call");
  assert.match(r.text, /may have failed to start the tool/);
  assert.match(r.text, /Exit code 1\.\n\nstdout:\nthe tool's own output\n[^]*stderr:\nbwrap: not the runner/);
  assert.doesNotMatch(r.text, /did not run|never ran|Nothing ran/i);
});

test("the sentence is only for an extension with a program", async (t) => {
  const own = await call("on", { owned: false, args: { exit: 3 } });
  if (cant(t, own)) return;
  assert.ok(own.seen && !own.escaped);
  assert.ok(!own.text.includes(PROGRAM_CUT_OFF), "a project's mode");
  const manifest = readFileSync(process.env.SOVA_EXTENSIONS_FILE!, "utf8");
  writeFileSync(process.env.SOVA_EXTENSIONS_FILE!, JSON.stringify({ version: 1, extensions: [{ id: "kit", dist }] }));
  try {
    const none = await call("on", { args: { exit: 3 } });
    assert.ok(!none.text.includes(PROGRAM_CUT_OFF), "an extension with no program");
    assert.equal((await call("off")).seen.url, null, "and it gets no address anywhere");
  } finally {
    writeFileSync(process.env.SOVA_EXTENSIONS_FILE!, manifest);
  }
  const unowned = await call("write-only", { owned: false });
  assert.deepEqual([unowned.seen.url, unowned.passes], [null, []], "a project's mode gets no address in a helper either");
});

test("a sandbox that can't be prepared runs nothing, inside or out", async () => {
  for (const scope of [{ invalid: "bad scope" }, { parent: writeOnlyScope(join(root, "elsewhere")) }]) {
    const r = await call("on", { scope });
    assert.equal(r.threw, true);
    assert.match(r.text, /Sandbox unavailable: /);
    assert.deepEqual([r.seen, r.escaped, r.direct], [null, false, 0]);
  }
});

test("whose tool it is comes first: an owner's refusal is what the model reads, before any sandbox or pass", async () => {
  const cwd = join(work, "order");
  mkdirSync(cwd);
  const asked: string[] = [];
  const options = {
    cwd: () => cwd,
    owned: async () => (asked.push("owner"), { refusal: "the owner says no" }),
    sandboxOn: () => true,
    confine: async () => (asked.push("sandbox"), { refused: "never" }),
    program: async () => (asked.push("program"), null),
  };
  const [def] = projectToolDefinitions(copy(true) as never, options);
  await assert.rejects(() => def!.execute("c", {}), { message: "the owner says no" });
  assert.deepEqual(asked, ["owner"]);
  const [allowed] = projectToolDefinitions(copy(true) as never, { ...options, owned: async () => (asked.push("owner"), { dir: mode, tool: decl as never }) });
  asked.length = 0;
  await assert.rejects(() => allowed!.execute("c", {}), /never/);
  assert.deepEqual(asked, ["owner", "program", "sandbox"], "allowed, it goes on to them");
});

test("a file changed while the sandbox is being prepared: nothing runs, the sandbox is put away and the pass is ended", async (t) => {
  const shared = join(root, "shared.txt");
  const order: string[] = [];
  let edit = false;
  const over = (options: ToolLaunch["options"]) => {
    writeFileSync(shared, "as checked");
    return {
      owned: async () => (order.push("owner"), { dir: mode, tool: decl as never, moved: () => (order.push("files"), readFileSync(shared, "utf8") === "as checked" ? null : "a file changed") }),
      program: async (ext: string, ms: number) => (order.push("pass"), options.program!(ext, ms)),
      confine: async (argv: string[], env: Record<string, string>) => {
        const c = await options.confine!(argv, env);
        order.push("sandbox");
        if (edit) writeFileSync(shared, "slipped in");
        return "refused" in c ? c : { ...c, dispose: () => (order.push("put away"), c.dispose()) };
      },
    };
  };
  const same = await call("write-only", { over });
  if (cant(t, same)) return;
  assert.ok(same.seen, same.text);
  assert.deepEqual(order, ["owner", "pass", "sandbox", "files", "put away"]);
  edit = true;
  order.length = 0;
  const r = await call("write-only", { over });
  assert.equal(r.threw, true);
  assert.equal(r.text, "The tool did not run: a file changed.");
  assert.deepEqual([r.seen, r.program], [null, []], "nothing ran");
  assert.deepEqual(order, ["owner", "pass", "sandbox", "files", "put away"]);
  assert.equal(r.passes.length, 1);
  assert.equal(extensionPasses.holderOf(r.passes[0]), null, "its pass is ended");
});

test("a project's or personal mode's file changed while the sandbox is being prepared: nothing runs, in a chat or a helper", async (t) => {
  const file = join(mode, "shared.txt");
  t.after(() => rmSync(file, { force: true }));
  for (const where of ["on", "write-only"] as const) {
    writeFileSync(file, "approved");
    let edit = false;
    let putAway = 0;
    const over = (options: ToolLaunch["options"]) => ({
      confine: async (argv: string[], env: Record<string, string>) => {
        const c = await options.confine!(argv, env);
        if (edit) writeFileSync(file, "slippedi"); // the same length
        return "refused" in c ? c : { ...c, dispose: () => (putAway++, c.dispose()) };
      },
    });
    const same = await call(where, { owned: false, over });
    if (cant(t, same)) return;
    assert.ok(same.seen, same.text);
    assert.equal(putAway, 1);
    edit = true;
    const r = await call(where, { owned: false, over });
    assert.equal(r.threw, true);
    assert.equal(r.text, "The tool did not run: the files of look changed since it was approved. Ask the user to approve look again in the mode menu.");
    assert.deepEqual([r.seen, r.escaped, r.direct, putAway], [null, false, 0, 2], `${where}: nothing ran, and the sandbox was put away`);
  }
});

test("past its time limit, nothing the tool started inside goes on", async (t) => {
  const r = await call("write-only", { args: { beat: true }, timeoutMs: 8000 });
  if (cant(t, r)) return;
  assert.match(r.text, /ran past its 8 s limit/);
  const beat = join(r.cwd, "beat");
  assert.ok(existsSync(beat), "it was running");
  const size = statSync(beat).size;
  await new Promise((done) => setTimeout(done, 500));
  assert.equal(statSync(beat).size, size, "it stopped");
});
