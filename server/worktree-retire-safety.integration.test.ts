// §chat.worktrees/retirement and §chat.worktrees/cleanup: deletion safety. Every test here is real git on a temp
// repository, with real processes where a process is the point; only what chats report is stood in for.
//
// Two rules keep a test from passing on a retirer that does nothing:
// - every hold compares a full snapshot (files with contents, refs, git's list, the ledger) before and after;
// - every hold then clears its reason and must retire on the next pass, so the hold was that reason and no other.
//
// One of three files split by describe blocks so each runs within the runner's per-file limit on macOS; the
// shared world is worktree-retire-safety.integration.fixture.ts, the rest of the cases are in the -2 and -3 siblings.
import assert from "node:assert/strict";
import { spawn, spawnSync, type ChildProcess, type StdioOptions } from "node:child_process";
import { cpSync, utimesSync, chmodSync, closeSync, existsSync, lstatSync, mkdirSync, openSync, readdirSync, readFileSync, readlinkSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { basename, dirname, join, relative } from "node:path";
import { after, afterEach, before, describe, test } from "node:test";
import { canonical, isWithin } from "../pi-config/extensions/worktrees/state.ts";
import type { Git } from "../pi-config/extensions/worktrees/git.ts";
import { Fixture, git } from "./merge-queue/testing/repo";
import { chatUses, classifyRepo, configureCleanup, pidAlive, scanProcesses, type ChatFacts, type ChatUse, type ProcFacts, type TreeRecord } from "./worktree-cleanup";
import { leftoverCandidates, removeFinished, retireFiles, retirePass, retireTree, retirementAllowed, restoreRetired, bringBack, retireNow, setRealRetireDeps, startWorktreeRetirer, type RetireDeps, type CopyFacts, type PassResult } from "./worktree-retire";
import { archiveWorktrees } from "./archive-worktrees";
import { DEFAULT_CAPS } from "./overseer-store";
import { overseerTools, TurnLimits, type OverseerToolHost } from "./overseer-tools";
import { removeWorktree } from "./project-worktrees";
import { retirementViewOf } from "./worktree-retire-view";
import type { SessionSummary } from "../shared/protocol";
import { branchLeft } from "./nothing-left";
import { leftovers, leftoversReason } from "./worktree-leftovers";
import { leftoverRefusal, type LeftoverChat, type LeftoverInput } from "./worktree-remove";
import { bringBackForChat, needsBringBack, takeRetireLines } from "./worktree-retire-notes";
import { inHeldPartialFolder, retiredFallbackFacts } from "./session-cwd";
import { appendLedger, markLedger, readLedger, type RemovedWorktree } from "./removed-worktrees";
import { execGit, type GitRunner } from "./worktrees";
import { startHermeticServer } from "./testing/hermetic-server";
import { until } from "./test-wait";

import {
  Chat,
  children,
  DAY,
  deletesBranch,
  disposeAll,
  excluded,
  filesOf,
  finished,
  fixtures,
  Groups,
  heldOf,
  Hold,
  HOLDS,
  ignoredFile,
  isPin,
  isRemove,
  MIN,
  placedIn,
  provedOurs,
  put,
  quietChat,
  realGit,
  reasonOf,
  reportOf,
  ReportRow,
  retiredPaths,
  scanSees,
  snapshot,
  startIn,
  stop,
  verbOf,
  waitingOf,
  world,
  World,
  WriteHook,
} from "./worktree-retire-safety.integration.fixture";

after(disposeAll);

describe("the control", () => {
  test("a finished, unused branch does retire: folder and branch gone, pinned, in the ledger; the other tests' holds mean something because of this one", async () => {
    const w = world();
    const b = finished(w, "plain");
    const r = await w.pass();
    assert.deepEqual(retiredPaths(r), [b.checkout], JSON.stringify(r));
    assert.equal(existsSync(b.checkout), false, "the folder is gone");
    assert.equal(git(w.fx.project, ["branch", "--list", b.branch]), "", "the branch is gone");
    assert.equal(git(w.fx.project, ["rev-parse", `refs/sova/retired/${b.commit}`]), b.commit, "the pin holds the last commit");
    const led = w.ledger();
    assert.equal(led.length, 1);
    assert.equal(led[0]!.tip, b.commit);
    assert.equal(led[0]!.branch, b.branch);
    assert.equal(led[0]!.path, b.checkout);
    assert.equal(led[0]!.branchDeleted, true);
  });

  test("a branch with commits of its own is none of this: not retired, not held, not waiting", async () => {
    const w = world();
    const b = w.fx.branch("work", { "w.txt": "w\n" });
    const before = snapshot(w, b.checkout);
    const r = await w.pass();
    assert.ok(r.repos.length === 1 && !r.skipped, `the pass really ran: ${JSON.stringify(r)}`);
    assert.equal(heldOf(r, b.checkout), undefined);
    assert.equal(waitingOf(r, b.checkout), undefined);
    assert.deepEqual(retiredPaths(r), []);
    assert.deepEqual(snapshot(w, b.checkout), before);
  });

  test("the main checkout is never one, and neither is a worktree on the target's name", async () => {
    const w = world();
    const b = finished(w, "sidekick");
    const before = git(w.fx.project, ["rev-parse", w.fx.target]);
    const r = await w.pass();
    assert.deepEqual(retiredPaths(r), [b.checkout]);
    assert.ok(existsSync(join(w.fx.project, ".git")));
    assert.equal(git(w.fx.project, ["rev-parse", w.fx.target]), before);
  });
});

describe("every hold: nothing touched, then it retires once the reason clears", () => {
  for (const hold of HOLDS) {
    test(hold.name, async () => {
      const w = world();
      const b = finished(w, "held");
      const clear = await hold.make(w, b);
      const before = snapshot(w, b.checkout);
      const r = await w.pass();
      assert.deepEqual(retiredPaths(r), [], "nothing retires");
      const row = hold.list === "held" ? heldOf(r, b.checkout)?.reason : waitingOf(r, b.checkout)?.why;
      assert.match(row ?? `(not on the ${hold.list} list: ${JSON.stringify(r)})`, hold.says);
      assert.deepEqual(snapshot(w, b.checkout), before, "nothing changed: not a file, not a ref, not git's list, not the ledger");
      assert.deepEqual(w.writes.filter((x) => isRemove(x.args) || isPin(x.args) || deletesBranch(x.args)).map((x) => x.args.join(" ")), [], "no removal or pin was sent");
      await clear();
      const again = await w.pass();
      assert.deepEqual(retiredPaths(again), [b.checkout], `after the reason cleared: ${reasonOf(again, b.checkout)}`);
      assert.equal(existsSync(b.checkout), false);
    });
  }

  test("an unproved draft: held, the draft kept", async () => {
    const w = world();
    await w.fx.withSpec();
    const b = finished(w, "drafted");
    w.fx.draft(b.checkout, "drafted");
    const before = snapshot(w, b.checkout);
    const r = await w.pass();
    assert.deepEqual(retiredPaths(r), []);
    assert.match(reasonOf(r, b.checkout), /draft/i);
    assert.deepEqual(snapshot(w, b.checkout), before);
    assert.ok(existsSync(join(b.checkout, ".sova/spec/drafts/drafted")));
  });

  test("a draft folder half-written, with no record of what it is: it isn't read as no draft", async () => {
    const w = world();
    await w.fx.withSpec();
    const b = finished(w, "halfdraft");
    mkdirSync(join(b.checkout, ".sova/spec/drafts/half/spec"), { recursive: true });
    writeFileSync(join(b.checkout, ".sova/spec/drafts/half/spec/notes.md"), "only here\n");
    await w.pass();
    assert.equal(readFileSync(join(b.checkout, ".sova/spec/drafts/half/spec/notes.md"), "utf8"), "only here\n");
  });

  test("a drafts folder that can't be read: it isn't read as no draft", async () => {
    const w = world();
    await w.fx.withSpec();
    const b = finished(w, "lockeddraft");
    w.fx.draft(b.checkout, "lockeddraft");
    const dir = join(b.checkout, ".sova/spec/drafts");
    chmodSync(dir, 0o000);
    try {
      assert.deepEqual(retiredPaths(await w.pass()), []);
    } finally {
      chmodSync(dir, 0o755);
    }
    assert.ok(existsSync(join(dir, "lockeddraft")));
  });

  test("a nested worktree under an ignored throwaway folder: its folder would go with this one", async () => {
    const w = world();
    const b = finished(w, "outer");
    const nested = join(b.checkout, "node_modules/.nested");
    git(w.fx.project, ["worktree", "add", "-q", "-b", "feat/nested", nested, w.fx.target]);
    w.fx.commitIn(nested, { "real.txt": "real\n" }, "real work in a nested tree");
    writeFileSync(join(nested, "uncommitted.txt"), "only here\n");
    const r = await w.pass();
    assert.equal(readFileSync(join(nested, "uncommitted.txt"), "utf8"), "only here\n", "the nested tree's files are still there");
    assert.deepEqual(retiredPaths(r).filter((p) => p === b.checkout), []);
    assert.notEqual(reasonOf(r, b.checkout), "", "and it says why");
  });

  test("a folder next door with a longer name holds nothing, and neither does a chat in it", async () => {
    const w = world();
    const b = finished(w, "near");
    const c = finished(w, "near-er");
    w.chats.push(quietChat(w, c.checkout, { running: true }));
    const r = await w.pass();
    assert.deepEqual(retiredPaths(r), [b.checkout], `near-er's chat is in ${c.checkout}, not in ${b.checkout}`);
    assert.ok(existsSync(c.checkout));
  });

  test("a running archived chat still holds; quiet, it doesn't", async () => {
    const w = world();
    const b = finished(w, "archived");
    const c = quietChat(w, b.checkout, { archived: true, running: true });
    w.chats.push(c);
    assert.deepEqual(retiredPaths(await w.pass()), [], "running holds, archived or not");
    c.running = false;
    assert.deepEqual(retiredPaths(await w.pass()), [b.checkout]);
  });

  test("a brand-new folder waits, however finished it looks: its creator may not have recorded it yet", async () => {
    const w = world();
    const b = finished(w, "fresh");
    w.now.t = Date.now();
    const r = await w.pass();
    assert.deepEqual(retiredPaths(r), []);
    assert.ok(existsSync(b.checkout));
  });

  test("Sova's target branch in a linked worktree is never retired, even with nothing left", async () => {
    const w = world();
    const dev = w.fx.worktreeOf("main-line");
    git(w.fx.project, ["worktree", "add", "-q", "-b", "main", dev, w.fx.target]);
    w.fx.commitIn(dev, { "d.txt": "d\n" }, "on main");
    git(w.fx.project, ["merge", "-q", "--no-ff", "--no-edit", "main"]);
    await w.pass();
    assert.ok(existsSync(dev), "a branch named main is where others land");
    assert.ok(git(w.fx.project, ["branch", "--list", "main"]).includes("main"));
  });
});

describe("a registered test copy", () => {
  test("no share link, a quiet chat: stopped first, then all of it asked again, then gone", async () => {
    const w = world();
    const b = finished(w, "copied");
    w.copies.set(b.checkout, { id: "copy", shareLink: false, ownRun: false });
    const order: string[] = [];
    w.deps.copies.teardown = async (p) => {
      order.push("teardown");
      w.copies.delete(p);
    };
    w.hooks.push((args, _c, phase) => void (phase === "before" && isRemove(args) && order.push("remove")));
    assert.deepEqual(retiredPaths(await w.pass()), [b.checkout]);
    assert.deepEqual(order, ["teardown", "remove"]);
  });

  test("its chat under 10 minutes quiet: the copy isn't stopped", async () => {
    const w = world();
    const b = finished(w, "copied2");
    w.copies.set(b.checkout, { id: "copy", shareLink: false, ownRun: false });
    w.chats.push(quietChat(w, b.checkout, { lastActiveAt: w.now.t - 5 * MIN }));
    let stopped = 0;
    w.deps.copies.teardown = async () => void stopped++;
    await w.pass();
    assert.equal(stopped, 0);
    assert.ok(existsSync(b.checkout));
  });

  test("a teardown that fails holds it, and a process it left behind holds it", async () => {
    const w = world();
    const b = finished(w, "copied3");
    w.copies.set(b.checkout, { id: "copy", shareLink: false, ownRun: false });
    w.deps.copies.teardown = async () => {
      throw new Error("the unit wouldn't stop");
    };
    const r = await w.pass();
    assert.match(reasonOf(r, b.checkout), /wouldn't stop|couldn't be stopped/);
    assert.ok(existsSync(b.checkout));
    const c = startIn(b.checkout);
    await scanSees(c.pid!);
    w.deps.copies.teardown = async (p) => void w.copies.delete(p);
    const r2 = await w.pass();
    assert.deepEqual(retiredPaths(r2), []);
    assert.ok(existsSync(b.checkout), "the copy's process outlived its teardown");
    await stop(c);
  });

  test("a copy started by hand is a plain process: nothing stops it, and it holds", async () => {
    const w = world();
    const b = finished(w, "byhand");
    const c = startIn(b.checkout);
    await scanSees(c.pid!);
    const r = await w.pass();
    assert.match(reasonOf(r, b.checkout), /sleep/);
    assert.equal(c.exitCode, null);
    assert.equal(c.signalCode, null);
    await stop(c);
  });
});

// ---------------------------------------------------------------- checked again right before

describe("checked again right before anything is removed", () => {
  test("a chat that wakes after the first look stops the removal", async () => {
    const w = world();
    const b = finished(w, "woke");
    const c = quietChat(w, b.checkout);
    w.chats.push(c);
    let reads = 0;
    const real = w.deps.chats;
    w.deps.chats = async (p, e) => {
      if (++reads === 2) c.running = true;
      return real(p, e);
    };
    const before = snapshot(w, b.checkout, { pins: "ignore" });
    const r = await w.pass();
    assert.ok(reads >= 2, "the chats were read again");
    assert.deepEqual(retiredPaths(r), []);
    assert.deepEqual(snapshot(w, b.checkout, { pins: "ignore" }), before);
  });

  test("a process that starts after the first look stops the removal", async () => {
    const w = world();
    const b = finished(w, "started");
    let reads = 0;
    w.procs = async () => {
      if (++reads === 2) await scanSees(startIn(b.checkout).pid!);
      return scanProcesses();
    };
    const before = snapshot(w, b.checkout, { pins: "ignore" });
    const r = await w.pass();
    assert.ok(reads >= 2, "the processes were read again");
    assert.deepEqual(retiredPaths(r), []);
    assert.deepEqual(snapshot(w, b.checkout, { pins: "ignore" }), before);
  });

  test("a commit after the first look: the head that was finished isn't the head that's there", async () => {
    const w = world();
    const b = finished(w, "moved-early");
    let reads = 0;
    w.procs = async () => {
      if (++reads === 1) w.fx.commitIn(b.checkout, { "late.txt": "late\n" }, "late work");
      return scanProcesses();
    };
    const r = await w.pass();
    assert.deepEqual(retiredPaths(r), []);
    assert.ok(existsSync(join(b.checkout, "late.txt")));
    assert.ok(git(w.fx.project, ["branch", "--list", b.branch]).includes(b.branch));
  });

  test("a file written after the first look: git itself refuses, and it's held, not forced", async () => {
    const w = world();
    const b = finished(w, "late-file");
    w.hooks.push((args, _c, phase) => {
      if (phase === "before" && isRemove(args)) writeFileSync(join(b.checkout, "late.txt"), "only here\n");
    });
    const r = await w.pass();
    assert.equal(readFileSync(join(b.checkout, "late.txt"), "utf8"), "only here\n");
    assert.deepEqual(retiredPaths(r), []);
    assert.ok(git(w.fx.project, ["branch", "--list", b.branch]).includes(b.branch));
  });
});

// ---------------------------------------------------------------- failing closed

describe("what can't be read holds", () => {
  /** Each pass really reaches the point it sabotages: the control retires the same tree with the sabotage undone. */
  const holdsWhen = (name: string, sabotage: (w: World) => void, expectReason?: RegExp) =>
    test(name, async () => {
      const w = world();
      const b = finished(w, "unread");
      const good = { ...w.deps };
      sabotage(w);
      const before = snapshot(w, b.checkout, { pins: "ignore" });
      const r = await w.pass();
      assert.deepEqual(retiredPaths(r), []);
      if (expectReason) assert.match(reasonOf(r, b.checkout) || (r.skipped ?? ""), expectReason);
      assert.deepEqual(snapshot(w, b.checkout, { pins: "ignore" }), before);
      w.deps = good;
      w.procs = () => scanProcesses();
      assert.deepEqual(retiredPaths(await w.pass()), [b.checkout], "with the sabotage undone it retires");
    });

  holdsWhen("processes can't be read: the reader says so", (w) => {
    w.procs = async () => [{ pid: 0, command: "lsof", paths: [], unreadable: "Its processes couldn't be read" }];
  }, /couldn't be read/);
  holdsWhen("processes can't be read: the reader throws", (w) => {
    w.procs = async () => {
      throw new Error("no /proc");
    };
  }, /no \/proc/);
  holdsWhen("chats can't be read: one file", (w) => {
    w.deps.chats = async () => ({ uses: [], unreadable: ["some-chat.jsonl"] });
  }, /couldn't be read/);
  holdsWhen("chats can't be read: the reader throws", (w) => {
    w.deps.chats = async () => {
      throw new Error("no index");
    };
  }, /no index/);
  holdsWhen("records can't be read", (w) => {
    w.deps.records = async () => {
      throw new Error("no sessions folder");
    };
  }, /no sessions folder/);
  holdsWhen("the shared answer is unknown (git failed)", (w) => {
    w.deps.classify = (root, only) => classifyRepo(root, { git: execGit, left: async () => ({ nothingLeft: false, whole: "unknown", codeOnly: "unknown", code: { kind: "unknown", left: true, error: "git failed" }, drafts: [] }), ...(only ? { only } : {}) });
  }, /git failed/);
  holdsWhen("the shared answer throws", (w) => {
    w.deps.classify = (root, only) => classifyRepo(root, { git: execGit, left: async () => { throw new Error("boom"); }, ...(only ? { only } : {}) });
  });
  holdsWhen("git status fails", (w) => {
    const real = w.deps.git;
    const failing: GitRunner = async (args, opts) => (args.includes("status") ? { code: 128, stdout: "", stderr: "fatal: can't read" } : real(args, opts));
    w.deps.git = failing;
  });
  holdsWhen("the queue can't say whether an entry is open", (w) => {
    w.deps.openEntry = () => {
      throw new Error("the queue isn't loaded");
    };
  }, /the queue isn't loaded/);
  holdsWhen("the copies can't be read", (w) => {
    w.deps.copies = { ...w.deps.copies, of: () => { throw new Error("no registry"); } };
  }, /no registry/);

  test("scanProcesses never reads an unreadable process table as no processes", { skip: process.platform !== "linux" && "the /proc scan is Linux's" }, async () => {
    // A scan that sees nothing at all can't be true on a running machine.
    const seen = await scanProcesses();
    assert.ok(seen.some((p) => p.pid === process.ppid), "the scan sees the parent process");
  });
});

// ---------------------------------------------------------------- a test copy of Sova

describe("a hermetic server never retires anything", () => {
  const gate = (env: Record<string, string | undefined>, o: { agentDir: string; home: string }) => retirementAllowed(env as NodeJS.ProcessEnv, o);
  const REAL = { agentDir: "/home/u/.pi/agent", home: "/home/u" };

  test("the real one is on: the control for every other answer here", () => assert.equal(gate({}, REAL).on, true));
  test("an agent dir inside a checkout is off", () => assert.equal(gate({}, { agentDir: "/w/sova-x/.agent", home: "/home/u" }).on, false));
  test("a temp agent dir is off", () => assert.equal(gate({}, { agentDir: "/tmp/x/agent", home: "/home/u" }).on, false));
  test("SOVA_RETIRE=off is off", () => assert.equal(gate({ SOVA_RETIRE: "off" }, REAL).on, false));
  test("the test runner's switch is off", () => assert.equal(gate({ SOVA_GIT_MAINTENANCE: "off" }, REAL).on, false));
  test("a path that only ends the same way is off", () => {
    assert.equal(gate({}, { agentDir: "/home/u/sova/.pi/agent", home: "/home/u" }).on, false);
    assert.equal(gate({}, { agentDir: "/x/.pi/agent", home: "/home/u" }).on, false);
  });
  test("an unset agent dir or home is off", () => {
    assert.equal(gate({}, { agentDir: "", home: "/home/u" }).on, false);
    assert.equal(gate({}, { agentDir: REAL.agentDir, home: "" }).on, false);
  });
  test("this very test process, with no injected gate, is off", () => assert.equal(retirementAllowed().on, false));

  test("off, a pass reads and writes nothing", async () => {
    const w = world();
    const b = finished(w, "offcase");
    w.deps.allowed = () => ({ on: false, why: "a test copy", offFor: "test" });
    let asked = 0;
    w.deps.classify = async () => {
      asked++;
      return null;
    };
    const before = snapshot(w, b.checkout);
    const r = await w.pass();
    assert.equal(r.off, "a test copy");
    assert.equal(asked, 0);
    assert.deepEqual(snapshot(w, b.checkout), before);
    assert.deepEqual(w.writes, []);
    assert.equal(existsSync(w.pendingPath), false, "not even its report");
  });

  test("a gate that throws retires nothing", async () => {
    const w = world();
    const b = finished(w, "offcase");
    w.deps.allowed = () => {
      throw new Error("?");
    };
    const before = snapshot(w, b.checkout);
    await w.pass().catch(() => null);
    assert.deepEqual(snapshot(w, b.checkout), before);
  });
});

// ---------------------------------------------------------------- pins

describe("a pin precedes every branch delete", () => {
  test("in the order sent, across several branches, each delete after its own commit's pin", async () => {
    const w = world();
    const bs = ["p1", "p2", "p3", "p4", "p5"].map((n) => finished(w, n));
    const pinned = new Set<string>();
    const deletes: string[] = [];
    const wrong: string[] = [];
    w.hooks.push((args, _cwd, phase) => {
      if (phase !== "before") return;
      if (isPin(args)) pinned.add(verbOf(args)[1]!.slice("refs/sova/retired/".length));
      const del = deletesBranch(args);
      if (!del) return;
      deletes.push(del);
      // Recorded and asserted after the pass: a throw in here is one tree's failure to the retirer, which holds it.
      const b = bs.find((x) => x.branch === del);
      if (!b) wrong.push(`a delete of a branch this test didn't finish: ${del}`);
      else if (!pinned.has(b.commit)) wrong.push(`${del} deleted before its pin was sent`);
      else if (git(w.fx.project, ["rev-parse", "-q", "--verify", `refs/sova/retired/${b.commit}`], { allowFail: true }) !== b.commit) wrong.push(`${del}'s pin isn't there`);
    });
    await w.pass();
    assert.deepEqual(wrong, []);
    assert.deepEqual([...deletes].sort(), bs.map((b) => b.branch).sort(), "every branch went by a delete this test saw");
    for (const b of bs) assert.equal(git(w.fx.project, ["branch", "--list", b.branch]), "");
  });

  test("the pin is no branch: no branch list shows it", async () => {
    const w = world();
    const b = finished(w, "unseen");
    assert.deepEqual(retiredPaths(await w.pass()), [b.checkout]);
    assert.ok(!git(w.fx.project, ["branch", "--all"]).includes("retired"));
    assert.ok(!git(w.fx.project, ["for-each-ref", "refs/heads", "refs/remotes", "refs/tags"]).includes("retired"));
  });

  test("pinning fails: no folder or branch goes", async () => {
    const w = world();
    const b = finished(w, "nopin");
    w.hooks.length = 0;
    const real = w.deps.gitWrite;
    w.deps.gitWrite = async (args, cwd) => (isPin(args) ? { code: 1, stdout: "", stderr: "fatal: no" } : real(args, cwd));
    const before = snapshot(w, b.checkout);
    const r = await w.pass();
    assert.deepEqual(retiredPaths(r), []);
    assert.match(reasonOf(r, b.checkout), /pinned/);
    assert.deepEqual(snapshot(w, b.checkout), before);
  });

  test("every pin and the full list are in place before the first folder goes", async () => {
    const w = world();
    const bs = ["q1", "q2", "q3", "q4", "q5"].map((n) => finished(w, n));
    let checked = false;
    const wrong: string[] = [];
    let list: [string, string][] = [];
    w.hooks.push((args, _cwd, phase) => {
      if (checked || phase !== "before" || !isRemove(args)) return;
      checked = true;
      // Read here, asserted after: a throw in here is one tree's failure to the retirer, which holds it.
      for (const b of bs) if (git(w.fx.project, ["rev-parse", "-q", "--verify", `refs/sova/retired/${b.commit}`], { allowFail: true }) !== b.commit) wrong.push(`${b.branch} has no pin yet`);
      const file = JSON.parse(readFileSync(w.pendingPath, "utf8")) as { firstPass?: { list?: { branch: string; tip: string }[] } };
      list = (file.firstPass?.list ?? []).map((x) => [x.branch, x.tip]);
    });
    await w.pass();
    assert.ok(checked, "a folder went");
    assert.deepEqual(wrong, []);
    assert.deepEqual(list.sort(), bs.map((b) => [b.branch, b.commit]).sort(), "the first pass's list was on disk");
  });

  test("a leftover whose branch is still there: the branch goes, pinned first, on this path too", async () => {
    const w = world();
    const b = finished(w, "leftbranch");
    git(w.fx.project, ["worktree", "remove", "--force", b.checkout]);
    mkdirSync(join(b.checkout, "node_modules"), { recursive: true });
    writeFileSync(join(b.checkout, "node_modules/a.js"), "x\n");
    provedOurs(w, b.checkout, b.branch, b.commit);
    w.record(b.checkout, b.branch);
    const order: string[] = [];
    w.hooks.push((args, _c, phase) => {
      if (phase !== "before") return;
      if (isPin(args)) order.push("pin");
      if (deletesBranch(args)) order.push("delete");
    });
    await w.pass();
    assert.equal(existsSync(b.checkout), false);
    assert.equal(git(w.fx.project, ["branch", "--list", b.branch]), "");
    assert.equal(order[0], "pin", "pinned before the folder's delete, and again by the branch's own step");
    assert.ok(order.indexOf("delete") > 0, `and the branch's delete after it: ${order.join(", ")}`);
    assert.equal(git(w.fx.project, ["rev-parse", `refs/sova/retired/${b.commit}`]), b.commit);
  });

  test("a restore works after git gc --prune=now with every reflog expired, on a commit nothing but the pin keeps", async () => {
    const w = world();
    const only = w.fx.branch("onlypin", { "squashed.txt": "s\n" });
    git(w.fx.project, ["merge", "-q", "--squash", only.branch]);
    git(w.fx.project, ["commit", "-q", "-m", "squash of onlypin"]);
    assert.notEqual(spawnSync("git", ["merge-base", "--is-ancestor", only.commit, w.fx.target], { cwd: w.fx.project }).status, 0, "the target doesn't hold that commit by ancestry");
    const r0 = await w.pass();
    assert.deepEqual(retiredPaths(r0), [only.checkout], reasonOf(r0, only.checkout));
    git(w.fx.project, ["reflog", "expire", "--expire=now", "--all"]);
    git(w.fx.project, ["gc", "-q", "--prune=now"]);
    assert.equal(git(w.fx.project, ["cat-file", "-t", only.commit]), "commit", "the pin kept the commit through gc");
    const e = w.ledger().find((x) => x.branch === only.branch)!;
    const back = await restoreRetired(w.deps, { root: w.fx.project, path: e.path, branch: e.branch, tip: e.tip });
    assert.equal(back.ok, true, JSON.stringify(back));
    assert.equal(git(only.checkout, ["rev-parse", "HEAD"]), only.commit);
    assert.equal(git(only.checkout, ["rev-parse", "--abbrev-ref", "HEAD"]), only.branch);
    assert.equal(readFileSync(join(only.checkout, "squashed.txt"), "utf8"), "s\n");
  });

  test("the control for the one above: with no pin, the same gc does drop such a commit", () => {
    const w = world();
    const only = w.fx.branch("nopinhere", { "squashed.txt": "s\n" });
    git(w.fx.project, ["worktree", "remove", "--force", only.checkout]);
    git(w.fx.project, ["branch", "-D", only.branch]);
    git(w.fx.project, ["reflog", "expire", "--expire=now", "--all"]);
    git(w.fx.project, ["gc", "-q", "--prune=now"]);
    assert.notEqual(spawnSync("git", ["cat-file", "-e", only.commit], { cwd: w.fx.project }).status, 0, "gc really prunes here");
  });
});

// ---------------------------------------------------------------- restore

describe("restore", () => {
  async function retired(name: string) {
    const w = world();
    const b = finished(w, name);
    assert.deepEqual(retiredPaths(await w.pass()), [b.checkout]);
    return { w, b, req: { root: w.fx.project, path: b.checkout, branch: b.branch, tip: b.commit } };
  }

  test("a branch already there refuses, naming it, with nothing changed", async () => {
    const { w, b, req } = await retired("rb");
    git(w.fx.project, ["branch", b.branch, w.fx.target]);
    const refs = git(w.fx.project, ["for-each-ref"]);
    const r = await restoreRetired(w.deps, req);
    assert.equal(r.ok, false);
    assert.ok((r as { error: string }).error.includes(b.branch));
    assert.equal(git(w.fx.project, ["for-each-ref"]), refs);
    assert.equal(existsSync(b.checkout), false);
  });

  test("a folder already there refuses, naming it, and its files stay", async () => {
    const { w, b, req } = await retired("rf");
    mkdirSync(b.checkout, { recursive: true });
    writeFileSync(join(b.checkout, "mine.txt"), "mine\n");
    const refs = git(w.fx.project, ["for-each-ref"]);
    const r = await restoreRetired(w.deps, req);
    assert.equal(r.ok, false);
    assert.ok((r as { error: string }).error.includes(b.checkout));
    assert.equal(readFileSync(join(b.checkout, "mine.txt"), "utf8"), "mine\n");
    assert.equal(git(w.fx.project, ["for-each-ref"]), refs);
  });

  test("an empty folder already there refuses too: git would take it, the promise doesn't", async () => {
    const { w, b, req } = await retired("rempty");
    mkdirSync(b.checkout, { recursive: true });
    const r = await restoreRetired(w.deps, req);
    assert.equal(r.ok, false);
    assert.equal(git(w.fx.project, ["branch", "--list", b.branch]), "");
  });

  test("a restored branch doesn't retire at the next wake-up: it waits 7 days, then goes", async () => {
    const { w, b, req } = await retired("rw");
    assert.equal((await restoreRetired(w.deps, req)).ok, true);
    const r = await w.pass();
    assert.deepEqual(retiredPaths(r), []);
    assert.match(reasonOf(r, b.checkout), /restored/i);
    assert.ok(existsSync(b.checkout));
    w.now.t += 8 * DAY;
    assert.deepEqual(retiredPaths(await w.pass()), [b.checkout], "after the wait it goes");
  });

  test("a restore of a retirement Sova never recorded refuses, and asks git nothing it could act on", async () => {
    const { w, b } = await retired("rg");
    const r = await restoreRetired(w.deps, { root: w.fx.project, path: b.checkout, branch: b.branch, tip: "1".repeat(40) });
    assert.equal(r.ok, false);
    assert.equal(existsSync(b.checkout), false);
    assert.equal(git(w.fx.project, ["branch", "--list", b.branch]), "");
  });
});

// ---------------------------------------------------------------- a chat comes back

describe("a message brings a retired chat's folder back", () => {
  async function retiredChat(name: string, over: Partial<Chat> = {}) {
    const w = world();
    const b = finished(w, name);
    const chat = quietChat(w, b.checkout, over);
    w.chats.push(chat);
    assert.deepEqual(retiredPaths(await w.pass()), [b.checkout]);
    return { w, b, chat };
  }

  test("at the same place, on the same branch name, fresh from the newest target, told in Sova's words, from a folder inside it too", async () => {
    const { w, b } = await retiredChat("backme");
    const newest = w.fx.moveTargetOutside({ "newer.txt": "n\n" });
    const r = await bringBack(w.deps, join(b.checkout, "src"));
    assert.equal(r.state, "back", JSON.stringify(r));
    const back = r as Extract<typeof r, { state: "back" }>;
    assert.equal(back.path, b.checkout);
    assert.equal(back.branch, b.branch);
    assert.equal(back.target, w.fx.target);
    assert.equal(git(b.checkout, ["rev-parse", "HEAD"]), newest, "fresh from the newest target, not the old tip");
    assert.equal(git(b.checkout, ["rev-parse", "--abbrev-ref", "HEAD"]), b.branch);
    assert.ok(newest.startsWith(back.sha));
    assert.equal(back.line, `Your worktree was retired after ${b.branch} landed. It's back at ${b.checkout}, on ${b.branch}, fresh from ${w.fx.target} at ${back.sha}.`);
  });

  test("one deleted by hand doesn't come back: only the ledger's", async () => {
    const w = world();
    const b = finished(w, "byhand");
    git(w.fx.project, ["worktree", "remove", "--force", b.checkout]);
    git(w.fx.project, ["branch", "-D", b.branch]);
    assert.equal((await bringBack(w.deps, b.checkout)).state, "none");
    assert.equal(existsSync(b.checkout), false);
  });

  test("the branch name in use by then: failed, why, and nothing moved", async () => {
    const { w, b } = await retiredChat("nameused");
    git(w.fx.project, ["branch", b.branch, w.fx.target]);
    const refs = git(w.fx.project, ["for-each-ref"]);
    const r = await bringBack(w.deps, b.checkout);
    assert.equal(r.state, "failed");
    assert.ok((r as { reason: string }).reason.includes(b.branch));
    assert.ok((r as { line: string }).line.includes("home folder"));
    assert.equal(existsSync(b.checkout), false);
    assert.equal(git(w.fx.project, ["for-each-ref"]), refs);
  });

  test("the folder in use by then: failed, and what's there stays", async () => {
    const { w, b } = await retiredChat("folderused");
    mkdirSync(b.checkout, { recursive: true });
    writeFileSync(join(b.checkout, "mine.txt"), "mine\n");
    const r = await bringBack(w.deps, b.checkout);
    assert.equal(r.state, "failed");
    assert.equal(readFileSync(join(b.checkout, "mine.txt"), "utf8"), "mine\n");
  });

  test("an empty folder in the way, the chat's own place: failed, as any folder in use", async () => {
    const { w, b } = await retiredChat("emptyused");
    mkdirSync(b.checkout, { recursive: true });
    assert.equal((await bringBack(w.deps, b.checkout)).state, "failed");
    assert.equal(git(w.fx.project, ["branch", "--list", b.branch]), "");
  });

  test("a chat already back: asking again changes nothing", async () => {
    const { w, b } = await retiredChat("twice");
    assert.equal((await bringBack(w.deps, b.checkout)).state, "back");
    const refs = git(w.fx.project, ["for-each-ref"]);
    writeFileSync(join(b.checkout, "progress.txt"), "work after coming back\n");
    assert.equal((await bringBack(w.deps, b.checkout)).state, "none");
    assert.equal(readFileSync(join(b.checkout, "progress.txt"), "utf8"), "work after coming back\n");
    assert.equal(git(w.fx.project, ["for-each-ref"]), refs);
  });

  test("two messages at once: one folder, one answer", async () => {
    const { w, b } = await retiredChat("both");
    const [x, y] = await Promise.all([bringBack(w.deps, b.checkout), bringBack(w.deps, b.checkout)]);
    assert.equal(x.state, "back");
    assert.deepEqual(y, x);
    assert.equal(w.writes.filter((c) => verbOf(c.args)[0] === "worktree" && verbOf(c.args)[1] === "add").length, 1);
  });

  test("the folder that came back, finished again, retires again: both pins stay, and it can come back a second time", async () => {
    const { w, b } = await retiredChat("loop");
    assert.equal((await bringBack(w.deps, b.checkout)).state, "back");
    const c2 = w.fx.commitIn(b.checkout, { "again.txt": "again\n" }, "new work after coming back");
    git(w.fx.project, ["merge", "-q", "--no-ff", "--no-edit", b.branch]);
    assert.deepEqual(retiredPaths(await w.pass()), [b.checkout]);
    assert.equal(git(w.fx.project, ["rev-parse", `refs/sova/retired/${b.commit}`]), b.commit);
    assert.equal(git(w.fx.project, ["rev-parse", `refs/sova/retired/${c2}`]), c2);
    assert.equal((await bringBack(w.deps, b.checkout)).state, "back");
  });

  test("what came back is empty: it doesn't retire while its chat is busy, or at the next wake-up with that chat quiet a while", async () => {
    const { w, b } = await retiredChat("backempty");
    w.fx.moveTargetOutside({ "x.txt": "x\n" });
    assert.equal((await bringBack(w.deps, b.checkout)).state, "back");
    w.chats[0]!.lastActiveAt = w.now.t - 11 * MIN;
    assert.deepEqual(retiredPaths(await w.pass()), [], "the chat that was just told it's back may be about to work there");
    assert.ok(existsSync(b.checkout));
  });
});

// ---------------------------------------------------------------- empty worktrees

describe("a worktree with no commits of its own", () => {
  const empty = (w: World, name: string) => {
    const checkout = w.fx.worktreeOf(name);
    git(w.fx.project, ["worktree", "add", "-q", "-b", `feat/${name}`, checkout, w.fx.target]);
    return checkout;
  };

  test("with a live chat it waits 7 days: at 6 it stays, at 8 it goes", async () => {
    const w = world();
    const p = empty(w, "e1");
    w.chats.push(quietChat(w, p, { lastActiveAt: w.now.t - 6 * DAY }));
    assert.deepEqual(retiredPaths(await w.pass()), []);
    assert.ok(existsSync(p));
    w.chats[0]!.lastActiveAt = w.now.t - 8 * DAY;
    assert.deepEqual(retiredPaths(await w.pass()), [p]);
    assert.equal(w.ledger()[0]!.merged, "empty");
  });
  test("with no live chat it goes", async () => {
    const w = world();
    const p = empty(w, "e2");
    assert.deepEqual(retiredPaths(await w.pass()), [p]);
  });
  test("an archived chat isn't a live one", async () => {
    const w = world();
    const p = empty(w, "e3");
    w.chats.push(quietChat(w, p, { archived: true, lastActiveAt: w.now.t - 11 * MIN }));
    assert.deepEqual(retiredPaths(await w.pass()), [p]);
  });
  test("an untracked file holds it, however old", async () => {
    const w = world();
    const p = empty(w, "e4");
    writeFileSync(join(p, "only.txt"), "only here\n");
    const before = snapshot(w, p);
    const r = await w.pass();
    assert.deepEqual(retiredPaths(r), []);
    assert.deepEqual(snapshot(w, p), before);
  });
});

// ---------------------------------------------------------------- archive's way in

describe("archive's removal goes through the same rule", () => {
  test("another chat running holds; the archived chat itself doesn't", async () => {
    const w = world();
    const b = finished(w, "arch");
    const mine = quietChat(w, b.checkout, { running: false });
    w.chats.push(mine);
    const other = quietChat(w, b.checkout, { running: true });
    w.chats.push(other);
    const held = await retireNow(w.fx.project, b.checkout, mine.path, w.deps);
    assert.notEqual(held.state, "retired");
    assert.ok(existsSync(b.checkout));
    other.running = false;
    const done = await retireNow(w.fx.project, b.checkout, mine.path, w.deps);
    assert.equal(done.state, "retired", JSON.stringify(done));
    assert.equal(existsSync(b.checkout), false);
  });
  test("a branch with work isn't archive's to take", async () => {
    const w = world();
    const b = w.fx.branch("archwork", { "w.txt": "w\n" });
    const r = await retireNow(w.fx.project, b.checkout, "x", w.deps);
    assert.notEqual(r.state, "retired");
    assert.ok(existsSync(join(b.checkout, "w.txt")));
    assert.ok(git(w.fx.project, ["branch", "--list", b.branch]).includes(b.branch));
  });
});
