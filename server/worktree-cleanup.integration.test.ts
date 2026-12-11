// §chat.worktrees/cleanup's process reader against real children: the scan (/proc on Linux, lsof on macOS) finds a
// process by the folder it runs in, and one elsewhere by a file it holds open there. The rules (what a process inside
// a tree means) are worktree-cleanup.test.ts, with a process as this scan reads one.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { scanProcesses } from "./worktree-cleanup";
import { until } from "./test-wait";

const root = realpathSync(mkdtempSync(join(tmpdir(), "sova-cleanup-int-")));
const elsewhere = join(root, "elsewhere");
const tree = join(root, "tree");
mkdirSync(elsewhere);
mkdirSync(tree);
const sleeper = spawn("sleep", ["60"], { cwd: tree, stdio: "ignore" });
// Runs elsewhere, with a file inside the tree open on fd 3.
const holder = spawn("sh", ["-c", `exec 3>${JSON.stringify(join(tree, "open.txt"))}; exec sleep 60`], { cwd: elsewhere, stdio: "ignore" });
after(() => {
  sleeper.kill("SIGKILL");
  holder.kill("SIGKILL");
  rmSync(root, { recursive: true, force: true });
});

test("the process scan names a running process by the folder it runs in, and one elsewhere by a file it holds open there", { skip: process.platform !== "linux" && process.platform !== "darwin" && "the scan reads /proc (Linux) or lsof (macOS)" }, async () => {
  let found: Awaited<ReturnType<typeof scanProcesses>>[number] | undefined;
  await until(async () => (found = (await scanProcesses()).find((p) => p.pid === sleeper.pid && p.command === "sleep")), "the sleeper in the scan");
  assert.ok(found!.paths.includes(tree), found!.paths.join(", "));
  let held: Awaited<ReturnType<typeof scanProcesses>>[number] | undefined;
  await until(async () => (held = (await scanProcesses()).find((p) => p.pid === holder.pid && p.paths.includes(join(tree, "open.txt")))), "the open file in the scan");
  assert.ok(!held!.paths.includes(tree), "it runs elsewhere");
  assert.equal((await scanProcesses()).some((p) => p.pid === process.pid), false, "the scanning process is left out");
});
