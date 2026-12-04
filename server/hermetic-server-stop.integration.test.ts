// What a hermetic server leaves running when it stops (a git it started, a chat) gets SIGTERM before SIGKILL:
// a SIGKILLed `git status` once left index.lock behind in the merge copy, and git removes it on SIGTERM.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { startHermeticServer, terminatePids } from "./testing/hermetic-server";

const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

test("stop(): a process naming the server's agent dir gets SIGTERM first, and may clean up before it goes", { timeout: 90_000 }, async () => {
  const hs = await startHermeticServer();
  const marker = join(hs.scratch, "termed");
  // Stands in for a git the server started: it names the agent dir, as the server's children do, and says when SIGTERM reaches it.
  const left = spawn("sh", ["-c", `trap 'echo term > ${JSON.stringify(marker)}; exit 0' TERM; while :; do sleep 0.05; done`], {
    env: { PATH: process.env.PATH ?? "", PI_CODING_AGENT_DIR: hs.agentDir },
    detached: true,
    stdio: "ignore",
  });
  try {
    await new Promise((r) => setTimeout(r, 200));
    await hs.stop();
    // stop() removes the scratch root when the sentinel home is unchanged: the marker went with it, so the
    // process's own end says it: it exited 0 from its trap (SIGTERM), not by SIGKILL.
    const [code, sig] = left.exitCode !== null || left.signalCode !== null ? [left.exitCode, left.signalCode] : await new Promise<[number | null, string | null]>((r) => left.once("exit", (c, s) => r([c, s])));
    assert.equal(sig, null, "not killed by a signal");
    assert.equal(code, 0, "it ran its SIGTERM trap");
  } finally {
    if (left.pid && alive(left.pid)) process.kill(left.pid, "SIGKILL");
  }
  if (existsSync(marker)) assert.equal(readFileSync(marker, "utf8").trim(), "term");
});

test("terminatePids: what ignores SIGTERM is SIGKILLed when the grace ends", { timeout: 30_000 }, async () => {
  const stubborn = spawn("sh", ["-c", "trap '' TERM; while :; do sleep 0.05; done"], { stdio: "ignore" });
  const gone = new Promise<string | null>((r) => stubborn.once("exit", (_c, s) => r(s)));
  await new Promise((r) => setTimeout(r, 100));
  const t0 = Date.now();
  await terminatePids([stubborn.pid!], 300);
  assert.equal(await gone, "SIGKILL");
  assert.ok(Date.now() - t0 >= 300, "it had its grace first");
});
