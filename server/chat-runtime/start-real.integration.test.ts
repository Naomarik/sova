// Run: pnpm test:int -- server/chat-runtime/start-real.integration.test.ts. A start's one 60 s budget through
// the real path (al_1 a3): the real chat process, the real ChatHostRouter over a detached driver, and a socket
// that does not answer for 30 s. The old 10 s socket wait failed this start; the one deadline must not. A second
// chat process is started at the same time through the worker registry (the same startProcess), so both callers
// outlast the 30 s answer. Throwaway agent dir; no model is called.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

const root = join(import.meta.dirname, "..", "..");
const base = mkdtempSync(join(tmpdir(), "sova-start-real-"));
const agentDir = join(base, "agent");
process.env.PI_CODING_AGENT_DIR = agentDir;
process.env.SOVA_CHAT_TEST_SERVE_DELAY_MS = "30000";
after(() => {
  delete process.env.SOVA_CHAT_TEST_SERVE_DELAY_MS;
  rmSync(base, { recursive: true, force: true });
});

const { ChatHostRouter } = await import("../chat-host");
const { DetachedDriver } = await import("../project-services/drivers");

/** A chat's session file: the header and one turn, enough for its process to open it with no model call. */
function sessionFile(dir: string, id: string, cwd: string): string {
  const sessions = join(dir, "sessions", "--start-real--");
  mkdirSync(sessions, { recursive: true });
  mkdirSync(join(dir, "sessions", "live"), { recursive: true });
  const path = join(sessions, `2026-12-10T00-00-00-000Z_${id}.jsonl`);
  const lines = [
    { type: "session", version: 3, id, timestamp: "2026-12-10T00:00:00.000Z", cwd },
    { type: "message", id: "u1", parentId: null, timestamp: "2026-12-10T00:00:01.000Z", message: { role: "user", content: [{ type: "text", text: "hello" }] } },
  ];
  writeFileSync(path, `${lines.map((l) => JSON.stringify(l)).join("\n")}\n`);
  return path;
}

test("a stand-in process whose socket answers at 30 s starts through the real router, chat and worker, with no caller failure", { timeout: 120_000 }, async () => {
  const dir = join(base, "run");
  const cwd = join(base, "cwd");
  mkdirSync(dir, { recursive: true });
  mkdirSync(cwd, { recursive: true });
  const sessionId = `01a0-sr${process.pid}`;
  const path = sessionFile(agentDir, sessionId, cwd);
  mkdirSync(join(dir, "worker-sessions"), { recursive: true });
  const driver = new DetachedDriver(5_000, { restart: false, procsDir: () => join(dir, "procs"), logsDir: () => join(dir, "logs") });
  const router = new ChatHostRouter(1, "g1", {
    driver,
    bun: () => process.execPath,
    sweepChildren: async () => [],
    gen: { id: "g1", dir: root, live: false },
    resumeCrashed: () => {},
    supervisor: {
      registryDir: () => join(dir, "registry"),
      deathsFile: () => join(dir, "deaths.jsonl"),
      socketPath: (id: string, suffix?: string) => join(dir, "sock", `${id}${suffix ?? ""}.sock`),
      unitPrefix: "sova-chat-startreal-",
      isChatProcess: () => false,
    },
  });
  try {
    router.start();
    await router.ready();
    const t0 = Date.now();
    // A worker start (agent_ops spawn) goes through the same startProcess: it must outlast the same 30 s answer.
    const worker = router.workers.bind({ sessionId, path }).start({
      key: "start-real-worker",
      spec: {
        kind: "worker",
        parent: { sessionId, path, workerId: "ag_01" },
        cwd,
        model: null,
        thinking: null,
        builtins: null,
        extensions: [],
        flags: {},
        appendSystemPrompt: null,
        env: {},
        agentDir: null,
        lowered: true,
        modes: "sova",
      },
      session: { new: { dir: join(dir, "worker-sessions") } },
      task: null,
    });
    const [parent, ref] = await Promise.all([router.acquire(path, true), worker]);
    const took = Date.now() - t0;
    assert.equal(parent.where, "process", "the chat opened in its process");
    assert.ok(ref.chatId, "the worker's process started and opened");
    assert.ok(took >= 29_000, `both socket answers came at 30 s (${took} ms)`);
    assert.ok(took < 60_000, `and inside the one 60 s budget (${took} ms)`);
    assert.equal(router.get(path)?.where, "process");
  } finally {
    await router.stopEveryProcess("start-real test done").catch(() => {});
    router.detach();
  }
});
