// Run: pnpm test:int -- server/chat-runtime/start-budget.integration.test.ts. A start's one budget
// (al_1 a3) on a real process and a real unix socket: a stand-in chat process that does not answer
// until 30 s into its life is still started by a caller that waits the budget (60 s), where the old
// 10 s socket wait would have failed it. Never the live server, never a real state root.
import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { DEFAULT_RUNTIME_SETTINGS } from "../../shared/chat-runtime-wire";
import { connectLink } from "./link";
import { START_BUDGET_MS } from "./start-budget";

const root = join(import.meta.dirname, "..", "..");
const dirs: string[] = [];
const kids: ChildProcess[] = [];
after(() => {
  for (const k of kids) k.kill("SIGKILL");
  for (const d of dirs) rmSync(d, { recursive: true, force: true });
});

test("a stand-in process that answers at 30 s still starts: the start's one budget leaves it 60 s", { timeout: 90_000 }, async () => {
  assert.equal(START_BUDGET_MS, 60_000, "the one value every start wait uses");
  const dir = mkdtempSync(join(tmpdir(), "sova-start-budget-"));
  dirs.push(dir);
  const sock = join(dir, "s", "c.sock");
  const child = spawn(process.execPath, [join(root, "server", "chat-runtime", "start-standin.ts")], {
    cwd: root,
    env: { ...process.env, SOVA_CHAT_SOCK: sock, SOVA_STANDIN_ANSWER_MS: "30000" },
    stdio: "ignore",
  });
  kids.push(child);
  const t0 = Date.now();
  // As the server's one start path does (server/chat-host.ts startProcess): the whole budget for the socket.
  const { link, hello } = await connectLink(sock, { epoch: 1, build: "b1", settings: DEFAULT_RUNTIME_SETTINGS, since: null, retryForMs: START_BUDGET_MS, log: () => {} });
  const took = Date.now() - t0;
  try {
    assert.equal(hello.state, "ready");
    assert.ok(took >= 29_000, `its answer came at 30 s (${took} ms)`);
    assert.ok(took < START_BUDGET_MS, `and inside the 60 s budget (${took} ms)`);
  } finally {
    link.close();
  }
});
