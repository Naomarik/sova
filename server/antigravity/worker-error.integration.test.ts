// A worker on Antigravity whose agy gives up (Google's 429 after agy's own retries, before or after some reply text)
// ends its run as an error, never a finished reply: the parent's agent_wait reads the worker's last settled run
// (subagents' lastSettledRun), so a run kept as a normal reply was reported as "task success" (the UI check, B2).
// The reply is not retried. End to end in this process: pi, Sova's provider glue, the bridge, the stand-in agy.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";

for (const k of Object.keys(process.env)) if (/_API_KEY$|_AUTH_TOKEN$/.test(k)) delete process.env[k];
const root = realpathSync(mkdtempSync(join(tmpdir(), "sova-agy-worker-")));
const agentDir = join(root, "agent");
process.env.PI_CODING_AGENT_DIR = agentDir;
process.env.SOVA_CHAT_HOMES = join(root, "chat-homes");
const record = join(root, "agy-record.jsonl");
process.env.FAKE_AGY_RECORD = record;
if (process.env.XDG_RUNTIME_DIR && !existsSync(process.env.XDG_RUNTIME_DIR)) process.env.XDG_RUNTIME_DIR = mkdtempSync(join(tmpdir(), "xdg-"));
const sessionsDir = join(agentDir, "sessions", "--agy-worker--");
mkdirSync(sessionsDir, { recursive: true });
mkdirSync(join(agentDir, "sova"), { recursive: true });
// pi's auto-retry ON: an Antigravity reply that broke must still not be retried.
writeFileSync(join(agentDir, "settings.json"), JSON.stringify({ retry: { enabled: true, maxRetries: 3, baseDelayMs: 1 } }));
writeFileSync(join(agentDir, "sova", "settings.json"), JSON.stringify({ version: 1, experimental: { antigravity: true } }));
writeFileSync(join(agentDir, "sova", "antigravity-models.json"), JSON.stringify({ models: [{ id: "gemini-4-hydrogen", name: "Gemini 4 Hydrogen", efforts: ["low", "high"] }], contextWindow: 1048576, at: Date.now() }));
const project = join(root, "project");
mkdirSync(project, { recursive: true });

await import("../testing/in-process-chats");
const { acquireChat, disposeAllChats, setWorkerSpec, warmChatRuntime } = await import("../chat-manager");
const { canonicalPath } = await import("../paths");
const { disposeAllAgyBridges } = await import("./bridge");
const { fakeAgyEvents } = await import("./fake-agy.test.helper");
const { lastSettledRun } = await import("../../pi-config/extensions/subagents/chat-worker.ts");

before(async () => {
  await warmChatRuntime();
});
after(async () => {
  await disposeAllChats();
  await disposeAllAgyBridges();
  rmSync(root, { recursive: true, force: true });
});

let n = 0;
async function worker(): Promise<{ path: string; chat: Awaited<ReturnType<typeof acquireChat>> }> {
  n++;
  const sid = `01a2b3c4-0000-7000-8000-0000000000e${n}`;
  const path = canonicalPath(join(sessionsDir, `2026-12-06T00-00-0${n}-000Z_${sid}.jsonl`));
  writeFileSync(path, `${JSON.stringify({ type: "session", version: 3, id: sid, timestamp: "2026-12-06T00:00:00.000Z", cwd: project })}\n`);
  setWorkerSpec(path, {
    kind: "worker",
    parent: { sessionId: "p", path: "/p.jsonl", workerId: `ag_0${n}` },
    cwd: project,
    model: "antigravity-cli/gemini-4-hydrogen",
    thinking: "low",
    builtins: null,
    extensions: [],
    flags: {},
    appendSystemPrompt: null,
    env: {},
    agentDir: null,
    lowered: true,
  } as never);
  return { path, chat: await acquireChat(path, true) };
}
const prompts = () => fakeAgyEvents(record).filter((e) => e.kind === "request" && e.method === "session/prompt").length;
type Msg = { role: string; stopReason?: string; errorMessage?: string };
const replies = (path: string): Msg[] => readFileSync(path, "utf8").trim().split("\n").map((l) => JSON.parse(l) as { message?: Msg }).filter((e) => e.message?.role === "assistant").map((e) => e.message!);

test("a worker whose agy gives up on a 429, before or after some text, ends its run failed, not as task success, and isn't retried", async () => {
  for (const directive of ["[fake-429]", "[fake-429-mid]"]) {
    const { path, chat } = await worker();
    const before = prompts();
    await chat.acceptPrompt(`Reply with the single word: pong ${directive}`, undefined, "server").turn.catch(() => undefined);
    const mine = replies(path);
    assert.equal(mine.length, 1, `${directive}: one reply, never retried`);
    assert.equal(mine[0]!.stopReason, "error", `${directive}: the run ends as an error: ${JSON.stringify(mine[0])}`);
    assert.match(mine[0]!.errorMessage ?? "", /RESOURCE_EXHAUSTED/, directive);
    const run = lastSettledRun(path);
    assert.equal(run?.outcome, "error", `${directive}: the parent reads ${JSON.stringify(run)}`);
    assert.equal(prompts() - before, 1, `${directive}: agy got one prompt`);
  }
});
