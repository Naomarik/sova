import "./testing/scratch-agent-dir.ts";
import assert from "node:assert/strict";
import { execFile, execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import fsp from "node:fs/promises";
import { describe, test } from "node:test";
import { callerOf, commandName, FS_SAMPLE, idleCounters, installFsCounter, installSpawnCounter, noteCall, noteRead, noteTimerWork, programName } from "./idle-readout";
import { bumps, sessionsChanged, storeBumpCallers } from "./list-generation";

const HERE = "server/idle-readout.test.ts";

describe("idle read-out counters", () => {
  test("a program is named only from the fixed list, a subcommand only from its program's list", () => {
    const cases: [string[], string][] = [
      [["git", "status"], "git status"],
      [["/usr/bin/git", "-C", "/some/repo", "-c", "core.x=status", "rev-parse", "HEAD"], "git rev-parse"],
      // A value that isn't a known subcommand (a branch, a path) is never a name.
      [["git", "my-secret-branch"], "git (other)"],
      [["git", "--version"], "git"],
      [["systemctl", "--user", "-p", "ActiveState", "show", "unit"], "systemctl show"],
      [["bash", "-c", "systemctl show x"], "bash"],
      [["/tmp/run-1234.sh"], "other"],
      [["/home/someone/project/bin/server"], "other"],
      [[], "other"],
    ];
    for (const [argv, want] of cases) assert.equal(commandName(argv), want, argv.join(" "));
    assert.equal(programName("/opt/x/node"), "node");
    assert.equal(programName("my-project-cmd"), "other");
  });

  test("the caller is the first frame of this checkout's code outside the counters, by relative path and line", () => {
    const root = new URL("..", import.meta.url).pathname.replace(/\/$/, "");
    const stack = [
      "Error",
      `    at countSpawn (${root}/server/idle-readout.ts:10:3)`,
      "    at spawn (node:child_process:12:1)",
      `    at x (${root}/node_modules/pkg/index.js:1:1)`,
      `    at gitWith (${root}/pi-config/extensions/worktrees/git.ts:31:3)`,
      `    at later (${root}/server/worktrees.ts:74:5)`,
    ].join("\n");
    assert.equal(callerOf(stack), "pi-config/extensions/worktrees/git.ts:31");
    assert.equal(callerOf(stack, `${root}/pi-config/extensions/worktrees/git.ts`), "server/worktrees.ts:74");
    // Deeper: the shared runner, then who ran it.
    assert.equal(callerOf(stack, undefined, 3), "pi-config/extensions/worktrees/git.ts:31 < server/worktrees.ts:74");
    assert.equal(callerOf("Error\n    at f (/elsewhere/a.ts:1:1)"), "other");
    assert.equal(callerOf(undefined), "unknown");
  });

  test("every child process started after install is counted, by program, command and calling line", async () => {
    await installSpawnCounter();
    await installSpawnCounter(); // idempotent: still one count per spawn
    const before = idleCounters().spawns;
    await new Promise<void>((done) => execFile("git", ["--version"], () => done()));
    try {
      execFileSync("git", ["rev-parse", "--is-inside-work-tree"], { cwd: "/", stdio: "ignore" });
    } catch {
      // "/" is no repository: the spawn is what counts
    }
    spawnSync("git", ["status", "--porcelain"], { cwd: "/", stdio: "ignore" });
    const after = idleCounters().spawns;
    assert.equal(after.total - before.total, 3);
    assert.equal((after.byProgram.git ?? 0) - (before.byProgram.git ?? 0), 3);
    assert.equal((after.byCommand["git status"] ?? 0) - (before.byCommand["git status"] ?? 0), 1);
    assert.equal((after.byCommand["git rev-parse"] ?? 0) - (before.byCommand["git rev-parse"] ?? 0), 1);
    // Each one is put on source lines of this checkout (this file's, or the tier guard's that wraps execFile here first).
    const inTree = (by: Record<string, number>) => Object.entries(by).filter(([k]) => /^(server|scripts|pi-config|shared)\/[^:]+:\d+( < |$)/.test(k)).reduce((n, [, v]) => n + v, 0);
    assert.equal(inTree(after.byCaller) - inTree(before.byCaller), 3, JSON.stringify(after.byCaller));
    assert.ok(Object.keys(after.byCaller).some((k) => k.startsWith(`${HERE}:`) || k.includes(` < ${HERE}:`)));
  });

  test("reads add up by name; timer work counts per name; a reading is a copy", () => {
    noteRead("test reader", 100);
    noteRead("test reader", 50);
    noteRead("test reader", Number.NaN);
    noteTimerWork("test timer");
    const c = idleCounters();
    assert.deepEqual(c.reads["test reader"], { count: 3, bytes: 150 });
    assert.equal(c.timers["test timer"], 1);
    c.reads["test reader"]!.bytes = 0;
    assert.equal(idleCounters().reads["test reader"]!.bytes, 150);
  });

  test("pi-config code counts through the global key, with no import", () => {
    const hook = (globalThis as Record<symbol, { read(n: string, b: number): void; timerWork(n: string): void } | undefined>)[Symbol.for("sova.idle-readout.v1")];
    hook?.read("hooked reader", 7);
    hook?.timerWork("hooked timer");
    assert.deepEqual(idleCounters().reads["hooked reader"], { count: 1, bytes: 7 });
    assert.equal(idleCounters().timers["hooked timer"], 1);
  });

  test("a bump that keeps no row is counted with the line that made it", () => {
    const before = bumps.sessionsChanged;
    sessionsChanged();
    assert.equal(bumps.sessionsChanged, before + 1);
    const keys = [...storeBumpCallers().keys()].filter((k) => k.startsWith(`sessionsChanged ${HERE}:`));
    assert.equal(keys.length, 1, [...storeBumpCallers().keys()].join(", "));
  });

  // On Bun, named and namespace imports linked before the wrap keep the old function (hence the server's preload);
  // a default import is the module object itself, as a preloaded server's named imports are.
  test("every file-system call outside /proc and /sys is counted, one in FS_SAMPLE with its caller", async () => {
    installFsCounter();
    installFsCounter(); // idempotent
    assert.equal(idleCounters().fs.counting, true);
    const before = idleCounters().fs;
    for (let i = 0; i < FS_SAMPLE; i++) fs.statSync("/");
    fs.readdirSync("/");
    fs.existsSync("/no/such/path");
    await fsp.stat("/");
    fs.statSync("/proc/self/stat"); // the Resource monitor's kind of read: not counted
    fs.readdirSync("/sys");
    const after = idleCounters().fs;
    assert.equal(after.total - before.total, FS_SAMPLE + 3);
    assert.equal((after.byFunction.statSync ?? 0) - (before.byFunction.statSync ?? 0), FS_SAMPLE);
    assert.equal((after.byFunction["promises.stat"] ?? 0) - (before.byFunction["promises.stat"] ?? 0), 1);
    const sampled = (c: Record<string, number>) => Object.values(c).reduce((n, v) => n + v, 0);
    assert.ok(sampled(after.sampledCallers) - sampled(before.sampledCallers) >= 1, "a sweep of FS_SAMPLE calls names a caller");
  });

  test("a named call counts itself and its caller chain", () => {
    noteCall("test call");
    noteCall("test call");
    const c = idleCounters().calls;
    assert.equal(c["test call"], 2);
    assert.ok(Object.keys(c).some((k) => k.startsWith(`test call ${HERE}:`)), Object.keys(c).join(", "));
  });
});
