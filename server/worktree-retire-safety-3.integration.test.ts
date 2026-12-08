// §chat.worktrees/retirement and §chat.worktrees/cleanup: deletion safety, part 3 of 3 (the keep rule, what a test copy left, the decided rules, attacks, the first pass's report, restarts in the first pass).
// The rules every test here keeps are at the top of worktree-retire-safety.integration.test.ts; the shared world is
// worktree-retire-safety.integration.fixture.ts.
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

describe("the one keep rule (§chat.worktrees/leftovers): retirement adds nothing to it and takes nothing from it", () => {
  // A hand-written table, not the rule read back: each row is what the rule's sentence says of that file.
  const GOES: [string, string][] = [
    ["sub/node_modules/x/i.js", "node_modules"],
    ["sub/__pycache__/x.cpython.pyc", "__pycache__"],
    ["dist/a.js", "dist"],
    ["dist-web/a.js", "dist-web"],
    ["build/a.o", "build"],
    ["out/a", "out"],
    ["target/a", "target"],
    ["coverage/a", "coverage"],
    [".cache/a", ".cache"],
    [".turbo/a", ".turbo"],
    [".vite/a", ".vite"],
    [".next/a", ".next"],
    ["tmp/a", "/tmp"],
    [".DS_Store", ".DS_Store"],
    ["a.tsbuildinfo", "*.tsbuildinfo"],
    ["a.pyc", "*.pyc"],
    ["run.log", "*.log"],
  ];
  const HOLDS_FOR: [string, string][] = [
    ["secrets.local", "secrets.local"],
    [".env", ".env"],
    ["dist.bak/old.js", "dist.bak"],
    ["node_modules.bak/x.js", "node_modules.bak"],
    [".cachenotes", ".cachenotes"],
    ["sub/tmp/a", "tmp"], // tmp counts only at the top of the tree.
    ["notes/build.txt", "notes"],
    ["a.sqlite", "*.sqlite"],
  ];

  for (const [rel, pattern] of GOES)
    test(`${rel}: let go`, async () => {
      const w = world();
      const b = finished(w, "keepgo");
      excluded(b, pattern);
      put(b.checkout, rel, "rebuildable\n");
      assert.deepEqual(retiredPaths(await w.pass()), [b.checkout]);
    });

  for (const [rel, pattern] of HOLDS_FOR)
    test(`${rel}: held, named, nothing touched, and it goes once the file has`, async () => {
      const w = world();
      const b = finished(w, "keephold");
      excluded(b, pattern);
      put(b.checkout, rel, "only here\n");
      assert.notEqual(leftoversReason(await leftovers(b.checkout)), null, "the control: master's one rule keeps this");
      const before = snapshot(w, b.checkout);
      const r = await w.pass();
      assert.deepEqual(retiredPaths(r), []);
      assert.match(heldOf(r, b.checkout)?.reason ?? "", new RegExp(rel.split("/")[0]!.replaceAll(".", "\\.")));
      assert.deepEqual(snapshot(w, b.checkout), before);
      rmSync(join(b.checkout, rel.split("/")[0]!), { recursive: true });
      assert.deepEqual(retiredPaths(await w.pass()), [b.checkout]);
    });

  test("a file git lists by itself is judged by itself: an ignored build/.env in a tracked build/ is work", async () => {
    const w = world();
    const b = w.fx.branch("trackedbuild", { "build/keep.txt": "tracked\n" });
    git(w.fx.project, ["merge", "-q", "--no-ff", "--no-edit", b.branch]);
    excluded(b, ".env");
    put(b.checkout, "build/.env", "only here\n");
    const r = await w.pass();
    assert.deepEqual(retiredPaths(r), []);
    assert.equal(readFileSync(join(b.checkout, "build/.env"), "utf8"), "only here\n");
  });

  test("a nested repository inside a rebuildable folder: the folder goes with it, so it holds", async () => {
    const w = world();
    const b = finished(w, "nestgit");
    const inner = join(b.checkout, "build/inner");
    excluded(b, "build");
    mkdirSync(inner, { recursive: true });
    git(inner, ["init", "-q"]);
    put(inner, "unsaved.txt", "only here\n");
    const r = await w.pass();
    assert.deepEqual(retiredPaths(r), []);
    assert.equal(readFileSync(join(inner, "unsaved.txt"), "utf8"), "only here\n");
  });

  test("more than the read can count: a failed read of the files holds", async () => {
    const w = world();
    const b = finished(w, "ignoredfail");
    const real = w.deps.git;
    const failing: GitRunner = async (args, opts) => (args.includes("--ignored") || args.includes("ls-files") ? { code: 128, stdout: "", stderr: "fatal: can't list" } : real(args, opts));
    w.deps.git = failing;
    const before = snapshot(w, b.checkout, { pins: "ignore" });
    assert.deepEqual(retiredPaths(await w.pass()), []);
    assert.deepEqual(snapshot(w, b.checkout, { pins: "ignore" }), before);
  });
});

// ---------------------------------------------------------------- what a test copy left (q14)

describe("what a test copy left: finished or empty trees only", () => {
  const CHAT = '{"type":"session"}\n{"type":"user","text":"made in a test copy"}\n';
  /** A finished tree whose ignored .agent holds a test chat. */
  function withTestChat(w: World, name: string, text = CHAT) {
    const b = finished(w, name);
    excluded(b, ".agent");
    put(b.checkout, ".agent/sessions/--x--/a.jsonl", text);
    return b;
  }
  const aside = (w: World, b: { checkout: string }) => join(w.asideDir, basename(b.checkout), "sessions/--x--/a.jsonl");

  test("a test chat that differs from the real ones is moved aside first, read back, and the folder then goes", async () => {
    const w = world();
    const b = withTestChat(w, "tchat");
    let movedFirst: string | null = null;
    w.hooks.push((args, _c, phase) => {
      if (phase === "before" && isRemove(args)) movedFirst = existsSync(aside(w, b)) ? readFileSync(aside(w, b), "utf8") : "(not moved)";
    });
    assert.deepEqual(retiredPaths(await w.pass()), [b.checkout]);
    assert.equal(movedFirst, CHAT, "moved, whole, before the folder goes");
    assert.equal(readFileSync(aside(w, b), "utf8"), CHAT, "and kept");
  });

  test("a test chat a real chat holds all of, the same file or one continuing it, isn't kept twice", async () => {
    const w = world();
    const b = withTestChat(w, "tchat2");
    put(w.realChats, "--y--/copied.jsonl", `${CHAT}{"type":"user","text":"later"}\n`);
    assert.deepEqual(retiredPaths(await w.pass()), [b.checkout]);
    assert.equal(existsSync(aside(w, b)), false, "the real chat already has every byte");
  });

  test("the same length with other bytes differs: moved aside, not taken for a copy", async () => {
    const w = world();
    const b = withTestChat(w, "tchat3");
    put(w.realChats, "--y--/copied.jsonl", CHAT.replace("made", "MADE"));
    assert.deepEqual(retiredPaths(await w.pass()), [b.checkout]);
    assert.equal(readFileSync(aside(w, b), "utf8"), CHAT);
  });

  test("a test chat that can't be moved keeps the folder, with nothing removed", async () => {
    const w = world();
    const b = withTestChat(w, "tchat4");
    // A file where the kept place must be a folder, so no move can succeed. A permission bit can't stop root.
    writeFileSync(w.asideDir, "in the way\n");
    const r = await w.pass();
    assert.deepEqual(retiredPaths(r), []);
    assert.equal(readFileSync(join(b.checkout, ".agent/sessions/--x--/a.jsonl"), "utf8"), CHAT);
    assert.deepEqual(w.writes.filter((x) => isRemove(x.args)).map((x) => x.args.join(" ")), [], "no removal was sent");
    rmSync(w.asideDir);
    assert.deepEqual(retiredPaths(await w.pass()), [b.checkout], "and it goes once one can");
  });

  test("a real-chats folder that can't be listed for the comparison keeps the folder: a doubt about whether it's a copy", { skip: process.getuid?.() === 0 && "root reads every folder" }, async () => {
    const w = world();
    const b = withTestChat(w, "tchat5");
    const locked = join(w.realChats, "--z--");
    mkdirSync(locked);
    chmodSync(locked, 0o000);
    try {
      const r = await w.pass();
      assert.deepEqual(retiredPaths(r), [], "it can't tell, so it holds");
      assert.equal(readFileSync(join(b.checkout, ".agent/sessions/--x--/a.jsonl"), "utf8"), CHAT);
      assert.match(reasonOf(r, b.checkout), /\.agent|sessions/);
    } finally {
      chmodSync(locked, 0o755);
    }
    assert.deepEqual(retiredPaths(await w.pass()), [b.checkout], "and it goes once it can tell");
  });

  test("a second test copy's chat of the same folder name doesn't overwrite the first's kept chat", async () => {
    const w = world();
    const b = withTestChat(w, "tchat6");
    assert.deepEqual(retiredPaths(await w.pass()), [b.checkout]);
    assert.equal(readFileSync(aside(w, b), "utf8"), CHAT);
    // The folder comes back, makes a new chat under the same name, retires again.
    assert.equal((await bringBack(w.deps, b.checkout)).state, "back");
    const c2 = w.fx.commitIn(b.checkout, { "again.txt": "again\n" }, "more work");
    git(w.fx.project, ["merge", "-q", "--no-ff", "--no-edit", b.branch]);
    assert.ok(c2);
    excluded(b, ".agent");
    const later = `${CHAT}{"type":"user","text":"another run"}\n`;
    put(b.checkout, ".agent/sessions/--x--/a.jsonl", later.replace("made", "unmade"));
    w.now.t += DAY;
    assert.deepEqual(retiredPaths(await w.pass()), [b.checkout]);
    const kept = filesOf(join(w.asideDir, basename(b.checkout)));
    assert.ok(Object.values(kept).includes(CHAT), `the first run's chat still kept: ${Object.keys(kept).join(", ")}`);
    assert.ok(Object.values(kept).includes(later.replace("made", "unmade")), "and so is the second's");
  });

  test("login copies and the rest of .agent go for good: nothing of them is kept aside", async () => {
    const w = world();
    const b = finished(w, "tlogin");
    excluded(b, ".agent");
    put(b.checkout, ".agent/auth.json", '{"fake":"k"}\n');
    put(b.checkout, ".agent/claude-accounts/x/creds", "fake\n");
    put(b.checkout, ".agent/sova/usage.json", "{}\n");
    assert.deepEqual(retiredPaths(await w.pass()), [b.checkout]);
    assert.deepEqual(filesOf(w.asideDir), {}, "no login copy is carried out of the folder");
  });

  test("an .agent git doesn't ignore is uncommitted work, not a test copy's leavings", async () => {
    const w = world();
    const b = w.fx.branch("tnotignored", { ".gitignore": "node_modules/\n" });
    git(w.fx.project, ["merge", "-q", "--no-ff", "--no-edit", b.branch]);
    assert.notEqual(spawnSync("git", ["check-ignore", "-q", ".agent/x"], { cwd: b.checkout }).status, 0, "the control: git doesn't ignore it here");
    mkdirSync(join(b.checkout, "node_modules"), { recursive: true });
    put(b.checkout, ".agent/sessions/--x--/a.jsonl", CHAT);
    const before = snapshot(w, b.checkout);
    const r = await w.pass();
    assert.deepEqual(retiredPaths(r), []);
    assert.deepEqual(snapshot(w, b.checkout), before);
  });

  test("an .agent below the top isn't one: nested/.agent keeps the tree", async () => {
    const w = world();
    const b = finished(w, "tnested");
    excluded(b, "nested");
    put(b.checkout, "nested/.agent/sessions/a.jsonl", CHAT);
    const before = snapshot(w, b.checkout);
    assert.deepEqual(retiredPaths(await w.pass()), []);
    assert.deepEqual(snapshot(w, b.checkout), before);
  });

  test("a tree with work is none of this: its test chats stay where they are", async () => {
    const w = world();
    const b = w.fx.branch("twork", { "w.txt": "w\n" });
    excluded(b, ".agent");
    put(b.checkout, ".agent/sessions/--x--/a.jsonl", CHAT);
    const before = snapshot(w, b.checkout);
    assert.deepEqual(retiredPaths(await w.pass()), []);
    assert.deepEqual(snapshot(w, b.checkout), before);
    assert.deepEqual(filesOf(w.asideDir), {});
  });

  describe("recordings", () => {
    const VIDEO = Buffer.from([0, 1, 2, 3, 250, 251, 252, 253, 7, 7, 7]);
    const recorded = (w: World, name: string, rel = "demo.mp4", bytes: Buffer = VIDEO) => {
      const b = finished(w, name);
      excluded(b, "*.mp4");
      put(b.checkout, rel, bytes);
      return b;
    };

    test("the last copy holds its folder, naming it; nothing touched; and it goes once the recording is elsewhere", async () => {
      const w = world();
      const b = recorded(w, "rec1");
      const before = snapshot(w, b.checkout);
      const r = await w.pass();
      assert.deepEqual(retiredPaths(r), []);
      assert.match(heldOf(r, b.checkout)?.reason ?? "", /demo\.mp4/);
      assert.deepEqual(snapshot(w, b.checkout), before);
      put(w.fx.project, "copy-of-demo.mp4", VIDEO);
      assert.deepEqual(retiredPaths(await w.pass()), [b.checkout]);
    });

    test("the same bytes in git: goes", async () => {
      const w = world();
      w.fx.moveTargetOutside({ "docs/demo.mp4": VIDEO.toString("latin1") });
      git(w.fx.project, ["merge", "-q", "--ff-only", w.fx.target], { allowFail: true });
      const b = recorded(w, "rec2", "demo.mp4", Buffer.from(VIDEO.toString("latin1"), "utf8"));
      assert.deepEqual(retiredPaths(await w.pass()), [b.checkout]);
    });

    test("the same name with other bytes elsewhere isn't a copy: held", async () => {
      const w = world();
      const b = recorded(w, "rec3");
      put(w.fx.project, "demo.mp4", Buffer.from([9, 9, 9]));
      const before = snapshot(w, b.checkout);
      assert.deepEqual(retiredPaths(await w.pass()), []);
      assert.deepEqual(snapshot(w, b.checkout), before);
    });

    test("the same length with other bytes elsewhere isn't a copy: held", async () => {
      const w = world();
      const b = recorded(w, "rec4");
      put(w.fx.project, "other.mp4", Buffer.from(VIDEO.map((x) => x ^ 1)));
      assert.deepEqual(retiredPaths(await w.pass()), []);
      assert.ok(existsSync(join(b.checkout, "demo.mp4")));
    });

    test("the only two copies in two finished folders, however the pass orders them: one folder goes, the other holds the last copy", async () => {
      for (let i = 0; i < 4; i++) {
        const w = world();
        const a = recorded(w, `recA${i}`);
        const b = recorded(w, `recB${i}`);
        // The first removal waits for a second, so a folder that was decided but not gone yet is what the other's check meets; a retirer that counted it as staying is caught.
        const real = w.deps.gitRemove;
        let held = 0;
        w.deps.gitRemove = async (args, cwd) => {
          if (++held === 1) await until(() => held > 1, "a second removal", 1500).catch(() => undefined);
          return real(args, cwd);
        };
        const r = await w.pass();
        const survivors = [a, b].filter((x) => existsSync(join(x.checkout, "demo.mp4")));
        assert.equal(survivors.length, 1, `exactly the last copy stays, round ${i}: ${JSON.stringify(r)}`);
        assert.equal(retiredPaths(r).length, 1, "and one folder went");
        assert.equal(readFileSync(join(survivors[0]!.checkout, "demo.mp4")).equals(VIDEO), true);
      }
    });

    test("a copy in a folder with its own hold counts as elsewhere: that folder isn't going", async () => {
      const w = world();
      const a = recorded(w, "recH");
      const held = recorded(w, "recK");
      put(held.checkout, "wip.txt", "only here\n");
      const r = await w.pass();
      assert.deepEqual(retiredPaths(r), [a.checkout]);
      assert.equal(readFileSync(join(held.checkout, "demo.mp4")).equals(VIDEO), true);
    });

    test("a symlink named like a recording is a link: the folder goes, and the file it points at stays", async () => {
      const w = world();
      const b = finished(w, "recL");
      excluded(b, "*.mp4");
      const out = join(w.fx.root, "real.mp4");
      writeFileSync(out, VIDEO);
      symlinkSync(out, join(b.checkout, "demo.mp4"));
      assert.deepEqual(retiredPaths(await w.pass()), [b.checkout]);
      assert.equal(readFileSync(out).equals(VIDEO), true);
    });

    test("a recording that can't be read holds", { skip: process.getuid?.() === 0 && "root reads every file" }, async () => {
      const w = world();
      const b = recorded(w, "recU");
      chmodSync(join(b.checkout, "demo.mp4"), 0o000);
      try {
        assert.deepEqual(retiredPaths(await w.pass()), []);
      } finally {
        chmodSync(join(b.checkout, "demo.mp4"), 0o644);
      }
      assert.ok(existsSync(join(b.checkout, "demo.mp4")));
    });
  });
});

// ---------------------------------------------------------------- the decided rules

describe("the sandbox, by platform", () => {
  test("Linux: an idle chat with its sandbox on doesn't hold", async () => {
    const w = world();
    const b = finished(w, "sbl");
    w.chats.push(quietChat(w, b.checkout, { sandbox: true }));
    assert.deepEqual(retiredPaths(await w.pass()), [b.checkout]);
  });
  test("Linux: a running command holds anyway", async () => {
    const w = world();
    const b = finished(w, "sbr");
    w.chats.push(quietChat(w, b.checkout, { sandbox: true }));
    const c = startIn(b.checkout);
    await scanSees(c.pid!);
    const r = await w.pass();
    assert.deepEqual(retiredPaths(r), []);
    assert.match(reasonOf(r, b.checkout), /sleep/);
    await stop(c);
  });
  test("macOS: the same idle chat holds, and so does one tracking it from elsewhere", async () => {
    for (const asTracker of [false, true]) {
      const w = world();
      w.platform = "darwin";
      const b = finished(w, "sbm");
      w.chats.push(asTracker ? quietChat(w, w.fx.project, { sandbox: true, tracking: [b.checkout] }) : quietChat(w, b.checkout, { sandbox: true }));
      const before = snapshot(w, b.checkout);
      const r = await w.pass();
      assert.deepEqual(retiredPaths(r), []);
      assert.match(heldOf(r, b.checkout)?.reason ?? "", /sandbox/);
      assert.deepEqual(snapshot(w, b.checkout), before);
    }
  });
  test("an unknown platform holds as macOS does: a missing root is proved only on Linux", async () => {
    const w = world();
    w.platform = "freebsd";
    const b = finished(w, "sbf");
    w.chats.push(quietChat(w, b.checkout, { sandbox: true }));
    assert.deepEqual(retiredPaths(await w.pass()), []);
  });
});

describe("what holds is asked before what only waits", () => {
  test("a busy chat and an uncommitted file: held, for the file", async () => {
    const w = world();
    const b = finished(w, "order");
    w.chats.push(quietChat(w, b.checkout, { running: true }));
    writeFileSync(join(b.checkout, "wip.txt"), "only here\n");
    const r = await w.pass();
    assert.match(heldOf(r, b.checkout)?.reason ?? "(not held)", /wip\.txt/);
    assert.equal(waitingOf(r, b.checkout), undefined);
  });
});

describe("never retired, whatever they read", () => {
  const onName = (w: World, name: string) => {
    const dev = w.fx.worktreeOf(name.replaceAll("/", "-"));
    git(w.fx.project, ["worktree", "add", "-q", "-b", name, dev, w.fx.target]);
    w.fx.commitIn(dev, { [`${name.replaceAll("/", "-")}.txt`]: "d\n" }, `on ${name}`);
    git(w.fx.project, ["merge", "-q", "--no-ff", "--no-edit", name]);
    return dev;
  };
  const stays = async (w: World, dev: string, name: string) => {
    const before = snapshot(w, dev);
    const r = await w.pass();
    assert.deepEqual(retiredPaths(r), []);
    assert.equal(heldOf(r, dev), undefined, "on neither list");
    assert.equal(waitingOf(r, dev), undefined, "on neither list");
    assert.deepEqual(snapshot(w, dev), before);
    assert.ok(git(w.fx.project, ["branch", "--list", name]).includes(name));
  };

  for (const name of ["main", "master"])
    test(`a linked worktree on ${name}, on a project that lands elsewhere`, async () => {
      const w = world({ target: "develop" });
      w.deps.targetOf = async () => "develop";
      await stays(w, onName(w, name), name);
    });

  test("the branch origin/HEAD names", async () => {
    const w = world({ remote: true });
    const dev = onName(w, "trunk");
    git(w.fx.project, ["push", "-q", "origin", "trunk"]);
    git(w.fx.project, ["symbolic-ref", "refs/remotes/origin/HEAD", "refs/remotes/origin/trunk"]);
    await stays(w, dev, "trunk");
  });

  test("the branch its project lands on, named by the project only", async () => {
    const w = world({ target: "develop" });
    const dev = onName(w, "release-line");
    w.deps.targetOf = async () => "release-line";
    await stays(w, dev, "release-line");
  });

  test("a tree on no branch, at a commit the target has", async () => {
    const w = world();
    const dev = w.fx.worktreeOf("detached");
    git(w.fx.project, ["worktree", "add", "-q", "--detach", dev, w.fx.target]);
    const before = snapshot(w, dev);
    const r = await w.pass();
    assert.deepEqual(retiredPaths(r), []);
    assert.deepEqual(snapshot(w, dev), before);
  });

  test("the main checkout on a feature branch, however finished", async () => {
    const w = world();
    git(w.fx.project, ["checkout", "-q", "-b", "feat/inmain"]);
    await stays(w, w.fx.project, "feat/inmain");
    assert.ok(existsSync(join(w.fx.project, ".git")));
  });
});

describe("a registered test copy that holds its folder", () => {
  test("a copy a conformance run made", async () => {
    const w = world();
    const b = finished(w, "conform");
    w.copies.set(b.checkout, { id: "c", shareLink: false, ownRun: true });
    let stopped = 0;
    w.deps.copies.teardown = async () => void stopped++;
    const r = await w.pass();
    assert.deepEqual(retiredPaths(r), []);
    assert.equal(stopped, 0, "never stopped");
    assert.ok(existsSync(b.checkout));
  });
  test("a copy on a branch with no commits of its own, which may be someone trying the main branch", async () => {
    const w = world();
    const p = w.fx.worktreeOf("trying");
    git(w.fx.project, ["worktree", "add", "-q", "-b", "feat/trying", p, w.fx.target]);
    w.copies.set(p, { id: "c", shareLink: false, ownRun: false });
    let stopped = 0;
    w.deps.copies.teardown = async () => void stopped++;
    assert.deepEqual(retiredPaths(await w.pass()), []);
    assert.equal(stopped, 0);
    assert.ok(existsSync(p));
  });
});

describe("the lock", () => {
  test("a lock another live process holds: nothing removed, and the pass says the lock looks taken", async () => {
    const w = world();
    const b = finished(w, "lockline");
    const c = startIn(w.fx.state);
    writeFileSync(retireFiles.repoLockFile(join(w.fx.project, ".git")), String(c.pid));
    const before = snapshot(w, b.checkout);
    const r = await w.pass();
    assert.deepEqual(snapshot(w, b.checkout), before);
    assert.ok(r.repos.some((x) => x.repo === w.fx.project && x.lockTaken), `the lock-taken line: ${JSON.stringify(r)}`);
    await stop(c);
  });
});

describe("the first pass's report", () => {
  const report = (w: World) => JSON.parse(readFileSync(w.firstPassPath, "utf8")) as { groups: Record<string, { path: string }[]> };

  test("every worktree and leftover folder in exactly one group; the first pass really retires, with no off step", async () => {
    const w = world();
    const gone = finished(w, "rg-gone");
    const held = finished(w, "rg-held");
    writeFileSync(join(held.checkout, "wip.txt"), "only here\n");
    const waiting = finished(w, "rg-wait");
    w.chats.push(quietChat(w, waiting.checkout, { running: true }));
    const work = w.fx.branch("rg-work", { "w.txt": "w\n" });
    const r = await w.pass();
    assert.deepEqual(retiredPaths(r), [gone.checkout], "no staged first pass: what's finished goes now");
    const g = report(w).groups;
    const has = (name: string, p: string) => (g[name] ?? []).some((x) => x.path === p);
    assert.ok(has("retired", gone.checkout), JSON.stringify(g));
    assert.ok(has("held", held.checkout));
    assert.ok(has("waiting", waiting.checkout));
    assert.ok(has("hasWork", work.checkout));
    const all = Object.values(g).flat().map((x) => x.path).sort();
    assert.deepEqual(all, [gone.checkout, held.checkout, waiting.checkout, work.checkout].sort(), "each in exactly one group");
  });

  test("the queue's own go in a group of their own, retired or held", async () => {
    const w = world();
    const own = finished(w, "resolve-mq_1");
    const ownHeld = finished(w, "resolve-mq_2");
    writeFileSync(join(ownHeld.checkout, "wip.txt"), "only here\n");
    w.queueMade.add(own.checkout);
    w.queueMade.add(ownHeld.checkout);
    const plain = finished(w, "rg-plain");
    await w.pass();
    const g = report(w).groups;
    const of = (name: string) => (g[name] ?? []).map((x) => x.path);
    assert.deepEqual(of("queueOwn").sort(), [own.checkout, ownHeld.checkout].sort(), JSON.stringify(g));
    assert.deepEqual(of("retired"), [plain.checkout], "and in no other group");
    assert.deepEqual(of("held"), []);
  });

  test("a merge thread's branch that looks unmerged, every commit but a merge on the target, retires: folder, branch and a restorable last commit", async () => {
    const w = world();
    const landed = w.fx.branch("landed-part", { "p.txt": "p\n" });
    git(w.fx.project, ["merge", "-q", "--no-ff", "--no-edit", landed.branch]);
    const own = w.fx.branch("resolve-mq_3", { "conflict.txt": "resolved\n" });
    git(w.fx.project, ["merge", "-q", "--no-ff", "--no-edit", own.branch]);
    w.fx.moveTargetOutside({ "later.txt": "later\n" });
    git(own.checkout, ["merge", "-q", "--no-ff", "--no-edit", "-m", "a merge of its own", w.fx.target]);
    w.queueMade.add(own.checkout);
    const tip = git(own.checkout, ["rev-parse", "HEAD"]);
    const r = await w.pass();
    assert.equal(existsSync(own.checkout), false, JSON.stringify(r));
    assert.equal(git(w.fx.project, ["branch", "--list", own.branch]), "");
    assert.equal(git(w.fx.project, ["rev-parse", `refs/sova/retired/${tip}`]), tip);
  });

  test("a branch of a queue chat's with a commit of its own the target lacks stays", async () => {
    const w = world();
    const own = w.fx.branch("resolve-mq_4", { "own.txt": "real work\n" });
    w.queueMade.add(own.checkout);
    const before = snapshot(w, own.checkout);
    assert.deepEqual(retiredPaths(await w.pass()), []);
    assert.deepEqual(snapshot(w, own.checkout), before);
  });
});

describe("the service's gate reads the real install, and only it", () => {
  const facts = (root: string, agentDir: string) => ({ agentDir, home: join(root, "home"), tmp: join(root, "os-tmp") });
  test("code running from a linked worktree is a test copy, on the real agent dir too", () => {
    const w = world();
    const code = join(w.fx.root, "code");
    mkdirSync(code);
    writeFileSync(join(code, ".git"), "gitdir: x\n");
    const g = retirementAllowed({}, { ...facts(w.fx.root, join(w.fx.root, "home/.pi/agent")), codeRoot: code });
    assert.equal(g.on, false);
    assert.equal(!g.on && g.offFor, "test");
  });
  test("code running from the main checkout, on the real agent dir, is on: the control", () => {
    const w = world();
    const code = join(w.fx.root, "code");
    mkdirSync(join(code, ".git"), { recursive: true });
    assert.equal(retirementAllowed({}, { ...facts(w.fx.root, join(w.fx.root, "home/.pi/agent")), codeRoot: code }).on, true);
  });
  test("SOVA_RETIRE=on turns nothing on anywhere it's off", () => {
    const w = world();
    assert.equal(retirementAllowed({ SOVA_RETIRE: "on" }, facts(w.fx.root, join(w.fx.root, "srv/agent"))).on, false);
    assert.equal(retirementAllowed({ SOVA_RETIRE: "on", SOVA_TEST_HOME: "x" }, facts(w.fx.root, join(w.fx.root, "home/.pi/agent"))).on, false);
  });
});

// ---------------------------------------------------------------- attacks: what a careless retirer would delete

describe("attacks", () => {
  /** A project that lands on `develop`: the classifier asks its one seam for the declared target, as the real wiring does. */
  // The seam is the module's, so a project-that-lands-elsewhere case must not leak into the next test: with develop declared, master-based repos read as no target at all.
  const noTargetSeam = () => configureCleanup({ summary: async () => null, sessionFiles: async () => [], readBranch: async () => [] });
  afterEach(noTargetSeam);
  const onDevelop = () => {
    const w = world({ target: "develop" });
    configureCleanup({ summary: async () => null, sessionFiles: async () => [], readBranch: async () => [], targetOf: async () => "develop" });
    return w;
  };

  test("the control for a project that lands elsewhere: a finished branch does retire there", async () => {
    const w = onDevelop();
    const b = finished(w, "dev-control");
    assert.deepEqual(retiredPaths(await w.pass()), [b.checkout]);
  });

  for (const name of ["main", "master"])
    test(`a linked worktree on ${name}, in a project landing on develop, really classified: on neither list`, async () => {
      const w = onDevelop();
      const dev = w.fx.worktreeOf(name);
      git(w.fx.project, ["worktree", "add", "-q", "-b", name, dev, w.fx.target]);
      w.fx.commitIn(dev, { [`${name}.txt`]: "d\n" }, `on ${name}`);
      git(w.fx.project, ["merge", "-q", "--no-ff", "--no-edit", name]);
      const before = snapshot(w, dev);
      const r = await w.pass();
      assert.deepEqual(retiredPaths(r), []);
      assert.equal(heldOf(r, dev), undefined);
      assert.equal(waitingOf(r, dev), undefined);
      assert.deepEqual(snapshot(w, dev), before);
    });

  for (const branch of ["main", "release-1.0"])
    test(`a leftover folder whose record names a protected branch (${branch}): that branch is never deleted`, async () => {
      const w = world();
      git(w.fx.project, ["branch", branch, w.fx.target]);
      if (branch !== "main") {
        git(w.fx.project, ["config", "remote.origin.url", "x"]);
        git(w.fx.project, ["update-ref", `refs/remotes/origin/${branch}`, w.fx.target]);
        git(w.fx.project, ["symbolic-ref", "refs/remotes/origin/HEAD", `refs/remotes/origin/${branch}`]);
      }
      const p = join(w.fx.parent, ".worktrees", "demo-stale");
      mkdirSync(join(p, "node_modules"), { recursive: true });
      w.record(p, branch);
      await w.pass();
      assert.ok(git(w.fx.project, ["branch", "--list", branch]).includes(branch), `${branch} still exists`);
    });

  test("a ledger entry naming a protected branch: finishing it never deletes that branch", async () => {
    const w = world();
    git(w.fx.project, ["branch", "main", w.fx.target]);
    const tip = git(w.fx.project, ["rev-parse", "main"]);
    w.deps.appendLedger([{ v: 1, path: join(w.fx.parent, ".worktrees", "demo-old"), branch: "main", commonDir: canonical(join(w.fx.project, ".git")), tip, merged: "ancestor", branchDeleted: false, at: 1, retired: true, pinned: true }]);
    await w.pass();
    assert.ok(git(w.fx.project, ["branch", "--list", "main"]).includes("main"));
  });

  test("an empty worktree holding a spec draft: the draft isn't read as nothing", async () => {
    const w = world();
    await w.fx.withSpec();
    const p = w.fx.worktreeOf("emptydraft");
    git(w.fx.project, ["worktree", "add", "-q", "-b", "feat/emptydraft", p, w.fx.target]);
    w.fx.draft(p, "emptydraft");
    const r = await w.pass();
    assert.deepEqual(retiredPaths(r), []);
    assert.ok(existsSync(join(p, ".sova/spec/drafts/emptydraft")));
  });

  test("a recording whose blob git has but no ref reaches isn't in git: gc would drop it", async () => {
    const w = world();
    const b = finished(w, "dangling");
    excluded(b, "*.mp4");
    const bytes = Buffer.from("a recording nothing else has");
    put(b.checkout, "demo.mp4", bytes);
    git(b.checkout, ["hash-object", "-w", "demo.mp4"]); // what `git add` then `git reset` leaves.
    await w.pass();
    git(w.fx.project, ["reflog", "expire", "--expire=now", "--all"]);
    git(w.fx.project, ["gc", "-q", "--prune=now"]);
    const oid = spawnSync("git", ["hash-object", "--stdin"], { cwd: w.fx.project, input: bytes, encoding: "utf8" }).stdout.trim();
    const stillThere = existsSync(join(b.checkout, "demo.mp4")) || spawnSync("git", ["cat-file", "-e", oid], { cwd: w.fx.project }).status === 0;
    assert.ok(stillThere, "the last copy of those bytes is gone");
  });

  test("a leftover file whose blob git has but no ref reaches isn't in git, by content", async () => {
    const w = world();
    const p = join(w.fx.parent, ".worktrees", "demo-dangle");
    put(p, "notes.txt", "only here\n");
    w.record(p, "feat/gone");
    spawnSync("git", ["hash-object", "-w", join(p, "notes.txt")], { cwd: w.fx.project });
    await w.pass();
    assert.ok(existsSync(join(p, "notes.txt")), "a dangling object doesn't outlive gc");
  });

  test("a tree whose .git file was deleted, with unique work in it: not read as gone, nothing deleted", async () => {
    const w = world();
    const b = finished(w, "brokenlink");
    writeFileSync(join(b.checkout, "only.txt"), "only here\n");
    rmSync(join(b.checkout, ".git"));
    await w.pass();
    assert.equal(readFileSync(join(b.checkout, "only.txt"), "utf8"), "only here\n");
  });

  test("a saved report that can't be written: nothing goes unrecorded", async () => {
    const w = world();
    const b = finished(w, "noreport");
    const blocked = join(w.fx.state, "not-a-dir");
    writeFileSync(blocked, "x");
    w.deps.pendingFile = () => join(blocked, "retire-pending.json");
    w.deps.firstPassFile = () => join(blocked, "retire-first-pass.json");
    const before = snapshot(w, b.checkout, { pins: "ignore" });
    await w.pass().catch(() => null);
    assert.deepEqual(snapshot(w, b.checkout, { pins: "ignore" }), before);
  });

  test("a scratch copy, on a branch and finished: never retired, and no copy of a recording counts in one", async () => {
    const w = world();
    const b = finished(w, "scratched");
    const id = readFileSync(join(b.checkout, ".git"), "utf8").trim().split("/").pop()!;
    writeFileSync(join(w.fx.project, ".git/worktrees", id, "sova-scratch-copy"), JSON.stringify({ root: w.fx.project, entry: "mq_1" }));
    excluded(b, "*.mp4");
    const bytes = Buffer.from([1, 2, 3, 4, 5, 6]);
    put(b.checkout, "demo.mp4", bytes);
    const other = finished(w, "scratch-other");
    put(other.checkout, "demo.mp4", bytes);
    const r = await w.pass();
    assert.ok(existsSync(b.checkout), "the queue removes its own");
    assert.deepEqual(retiredPaths(r), [], `the copy in a scratch copy doesn't count: ${JSON.stringify(r)}`);
    assert.ok(existsSync(join(other.checkout, "demo.mp4")));
  });

  test("the last copy counted as elsewhere inside another folder's rebuildable output: after both go, the bytes must survive", async () => {
    const w = world();
    const bytes = Buffer.from([8, 8, 8, 8, 1]);
    const a = finished(w, "rebA");
    excluded(a, "*.mp4");
    excluded(a, "build");
    put(a.checkout, "demo.mp4", bytes);
    const b = finished(w, "rebB");
    put(b.checkout, "build/demo.mp4", bytes);
    await w.pass();
    w.now.t += 60 * MIN;
    await w.pass();
    assert.ok([a, b].some((x) => existsSync(join(x.checkout, "demo.mp4")) || existsSync(join(x.checkout, "build/demo.mp4"))), "the last copy went with build output");
  });

  describe("the real chat reader", () => {
    function readerWorld(summary: (p: string) => Promise<SessionSummary | null>) {
      const w = world();
      const b = finished(w, "realreader");
      const file = join(w.fx.state, "chat.jsonl");
      writeFileSync(file, `${JSON.stringify({ type: "session", version: 3, id: "c1", timestamp: "", cwd: b.checkout })}\n`);
      utimesSync(file, new Date(Date.now() - 2 * DAY), new Date(Date.now() - 2 * DAY));
      configureCleanup({ summary, sessionFiles: async () => [file], readBranch: async () => [] });
      w.deps.chats = (paths, exclude) => chatUses(paths, exclude);
      return { w, b };
    }
    const summaryWith = (over: Partial<SessionSummary>) => async () => ({ id: "c1", path: "x", title: "t", cwd: "/", busy: false, live: null, ...over }) as unknown as SessionSummary;

    test("the control: a quiet chat doesn't hold", async () => {
      const { w, b } = readerWorld(summaryWith({}));
      assert.deepEqual(retiredPaths(await w.pass()), [b.checkout]);
    });
    for (const [name, over] of [
      ["busy", { busy: true }],
      ["waiting on an answer it asked for", { activity: { state: "needs-input" } }],
      ["working", { activity: { state: "working" } }],
      ["open in a TUI", { live: { pid: 1 } }],
      ["holding workers", { workers: { total: 1, working: 0 } }],
    ] as [string, Partial<SessionSummary>][])
      test(`${name}: holds, through the real reader`, async () => {
        const { w, b } = readerWorld(summaryWith(over));
        const before = snapshot(w, b.checkout, { pins: "ignore" });
        assert.deepEqual(retiredPaths(await w.pass()), []);
        assert.deepEqual(snapshot(w, b.checkout, { pins: "ignore" }), before);
      });
    test("a chat whose summary can't be read counts against it: a doubt isn't quiet", async () => {
      const { w, b } = readerWorld(async () => null);
      assert.deepEqual(retiredPaths(await w.pass()), [], "summary unknown read as a quiet chat");
      assert.ok(existsSync(b.checkout));
    });
    test("a summary that throws holds", async () => {
      const { w, b } = readerWorld(async () => {
        throw new Error("no index");
      });
      await w.pass();
      assert.ok(existsSync(b.checkout));
    });
  });
});

// ---------------------------------------------------------------- what the mutation pass found unproved

describe("what a broken copy showed nothing else proved", () => {
  /** The module's seam, for a project landing on `develop`. */
  const onDevelop = () => configureCleanup({ summary: async () => null, sessionFiles: async () => [], readBranch: async () => [], targetOf: async () => "develop" });
  afterEach(() => configureCleanup({ summary: async () => null, sessionFiles: async () => [], readBranch: async () => [] }));

  test("a branch moved in the gap git's own delete can't check: the commit in the delete itself refuses it", async () => {
    const w = world();
    const b = w.fx.branch("squashed-late", { "s.txt": "s\n" });
    git(w.fx.project, ["merge", "-q", "--squash", b.branch]);
    git(w.fx.project, ["commit", "-q", "-m", "squash"]);
    let moved = "";
    w.hooks.push((args, _cwd, phase) => {
      const a = verbOf(args);
      if (phase !== "before" || a[0] !== "update-ref" || a[1] !== "-d" || moved) return;
      moved = git(w.fx.project, ["commit-tree", `${b.commit}^{tree}`, "-p", b.commit, "-m", "a commit in the gap"]);
      git(w.fx.project, ["update-ref", `refs/heads/${b.branch}`, moved]);
    });
    await w.pass();
    assert.ok(moved, "the delete was reached");
    assert.equal(git(w.fx.project, ["rev-parse", `refs/heads/${b.branch}`]), moved, "the branch stays at the commit made in the gap");
  });

  test("git exiting 0 while the tree is still listed: not removed, and nothing follows", async () => {
    const w = world();
    const b = finished(w, "lied");
    w.deps.gitRemove = async () => ({ code: 0, stdout: "", stderr: "" });
    const before = snapshot(w, b.checkout, { pins: "ignore" });
    const r = await w.pass();
    assert.deepEqual(retiredPaths(r), []);
    assert.deepEqual(snapshot(w, b.checkout, { pins: "ignore" }), before, "the branch stays, and no ledger line says it went");
  });

  test("a leftover folder with another registered worktree inside: not deleted through it", async () => {
    const w = world();
    const p = join(w.fx.parent, ".worktrees", "demo-holder");
    mkdirSync(p, { recursive: true });
    const inner = join(p, "inner");
    git(w.fx.project, ["worktree", "add", "-q", "-b", "feat/inner", inner, w.fx.target]);
    writeFileSync(join(inner, "only.txt"), "only here\n");
    w.record(p, "feat/gone");
    const r = await w.pass();
    assert.equal(readFileSync(join(inner, "only.txt"), "utf8"), "only here\n");
    assert.match(reasonOf(r, p), /inside it/);
  });

  test("on Linux an idle chat with its sandbox on doesn't keep a leftover either", async () => {
    const w = world();
    const p = join(w.fx.parent, ".worktrees", "demo-sandboxed");
    put(p, "node_modules/a.js", "x\n");
    w.record(p, "feat/gone");
    w.chats.push(quietChat(w, p, { sandbox: true }));
    await w.pass();
    assert.equal(existsSync(p), false);
  });

  test("tmp counts only at the top: a tmp git lists itself deep in a tracked folder keeps the tree", async () => {
    const w = world();
    const b = w.fx.branch("deeptmp", { "sub/keep.txt": "tracked\n" });
    git(w.fx.project, ["merge", "-q", "--no-ff", "--no-edit", b.branch]);
    excluded(b, "tmp");
    put(b.checkout, "sub/tmp/a", "only here\n");
    assert.match(git(b.checkout, ["ls-files", "--others", "--ignored", "--exclude-standard", "--directory"]), /^sub\/tmp\/$/m, "the control: git lists that folder itself");
    assert.deepEqual(retiredPaths(await w.pass()), []);
    assert.equal(readFileSync(join(b.checkout, "sub/tmp/a"), "utf8"), "only here\n");
  });

  test("an .agent below the top, listed by git itself, isn't a test copy's: it keeps the tree", async () => {
    const w = world();
    const b = w.fx.branch("deepagent", { "sub/keep.txt": "tracked\n" });
    git(w.fx.project, ["merge", "-q", "--no-ff", "--no-edit", b.branch]);
    excluded(b, ".agent");
    put(b.checkout, "sub/.agent/sessions/a.jsonl", "only here\n");
    assert.match(git(b.checkout, ["ls-files", "--others", "--ignored", "--exclude-standard", "--directory"]), /^sub\/\.agent\/$/m, "the control: git lists that folder itself");
    assert.deepEqual(retiredPaths(await w.pass()), []);
    assert.equal(readFileSync(join(b.checkout, "sub/.agent/sessions/a.jsonl"), "utf8"), "only here\n");
  });

  test("a leftover whose last commit can't be pinned: neither the folder nor the branch goes", async () => {
    const w = world();
    const b = finished(w, "lnopin");
    git(w.fx.project, ["worktree", "remove", "--force", b.checkout]);
    put(b.checkout, "node_modules/a.js", "x\n");
    provedOurs(w, b.checkout, b.branch, b.commit);
    w.record(b.checkout, b.branch);
    const real = w.deps.gitWrite;
    w.deps.gitWrite = async (args, cwd) => (isPin(args) ? { code: 1, stdout: "", stderr: "fatal: no" } : real(args, cwd));
    await w.pass();
    assert.ok(existsSync(join(b.checkout, "node_modules/a.js")), "the folder stays");
    assert.ok(git(w.fx.project, ["branch", "--list", b.branch]).includes(b.branch), "and the branch");
  });

  test("the branch its project lands on, with the main checkout on another branch: on neither list", async () => {
    const w = world({ target: "develop" });
    onDevelop();
    const dev = w.fx.worktreeOf("develop-line");
    git(w.fx.project, ["checkout", "-q", "-b", "elsewhere"]);
    git(w.fx.project, ["worktree", "add", "-q", dev, "develop"]);
    const before = snapshot(w, dev);
    const r = await w.pass();
    assert.deepEqual(retiredPaths(r), []);
    assert.equal(heldOf(r, dev), undefined);
    assert.equal(waitingOf(r, dev), undefined);
    assert.deepEqual(snapshot(w, dev), before);
  });

  test("a message to a chat whose ledger entry names a protected branch: that branch is left alone", async () => {
    const w = world();
    git(w.fx.project, ["branch", "main", w.fx.target]);
    const path = join(w.fx.parent, ".worktrees", "demo-prot");
    const tip = git(w.fx.project, ["rev-parse", "main"]);
    w.deps.appendLedger([{ v: 1, path, branch: "main", commonDir: canonical(join(w.fx.project, ".git")), tip, merged: "ancestor", branchDeleted: false, at: 1, retired: true, pinned: true }]);
    const r = await bringBack(w.deps, path);
    assert.equal(r.state, "failed", JSON.stringify(r));
    assert.ok(git(w.fx.project, ["branch", "--list", "main"]).includes("main"));
  });
});

// ---------------------------------------------------------------- an edit git has been told not to look at

describe("an edit hidden from git status", () => {
  for (const flag of ["--skip-worktree", "--assume-unchanged"])
    test(`${flag} on a landed branch: retireTree holds for its files, and the edit survives`, async () => {
      const w = world();
      const b = finished(w, "hidden");
      const f = join(b.checkout, "README.md");
      const was = readFileSync(f, "utf8");
      git(b.checkout, ["update-index", flag, "README.md"]);
      writeFileSync(f, `${was}an edit only here\n`);
      assert.equal(git(b.checkout, ["status", "--porcelain"]), "", "the control: git status really doesn't show it, so it can't be what holds");
      const before = snapshot(w, b.checkout, { pins: "ignore" });
      const r = await retireTree(w.deps, w.fx.project, b.checkout);
      assert.equal(r.state, "held", JSON.stringify(r));
      assert.equal(r.state === "held" && r.row.kind, "files", JSON.stringify(r));
      assert.equal(readFileSync(f, "utf8"), `${was}an edit only here\n`, "the edit survives");
      assert.deepEqual(snapshot(w, b.checkout, { pins: "ignore" }), before, "nothing else changed");
      git(b.checkout, ["update-index", flag.replace("--", "--no-"), "README.md"]);
      writeFileSync(f, was);
      assert.deepEqual(retiredPaths(await w.pass()), [b.checkout], "the flag was the reason: cleared, it goes");
    });
});

describe("a drafts folder only the proof can clear", () => {
  test("a dot-folder under drafts: the proof never names it, so a finished tree holds, with the note kept", async () => {
    const w = world();
    await w.fx.withSpec();
    const b = finished(w, "dotdraft");
    put(b.checkout, ".sova/spec/drafts/.old/note.md", "only here\n");
    const r = await retireTree(w.deps, w.fx.project, b.checkout);
    assert.equal(r.state, "held", JSON.stringify(r));
    assert.equal(readFileSync(join(b.checkout, ".sova/spec/drafts/.old/note.md"), "utf8"), "only here\n");
  });

  // The classifier and the proof read at different moments: a draft whose proof fails by the time it's asked must not go on the classifier's word.
  for (const [name, say] of [
    ["the proof names it unproved", async () => ["provedraft"]],
    ["the proof can't be read", async () => { throw new Error("no answer"); }],
  ] as [string, () => Promise<string[]>][])
    test(`the classifier saw nothing left, but ${name} right before the removal: held, the draft kept`, async () => {
      const w = world();
      await w.fx.withSpec();
      const b = w.fx.branch("provedraft", { "e.txt": "e\n" });
      w.fx.draft(b.checkout, "provedraft");
      w.deps.draftsUnproved = say;
      w.deps.classify = (root, only) => classifyRepo(root, { git: execGit, withQueueMade: true, left: async (o) => ({ ...(await branchLeft(o)), drafts: [], whole: "nothing", codeOnly: "nothing", nothingLeft: true }), ...(only ? { only } : {}) });
      git(w.fx.project, ["merge", "-q", "--no-ff", "--no-edit", b.branch]);
      const r = await retireTree(w.deps, w.fx.project, b.checkout);
      assert.equal(r.state, "held", JSON.stringify(r));
      assert.equal(r.state === "held" && r.row.kind, "drafts", JSON.stringify(r));
      assert.ok(existsSync(join(b.checkout, ".sova/spec/drafts/provedraft/draft.json")));
    });

  test("the control: a draft the queue landed, proved by the same reading, goes with the folder", async () => {
    const w = world();
    await w.fx.withSpec();
    const b = w.fx.branch("provedraft", { "e.txt": "e\n" });
    w.fx.draft(b.checkout, "provedraft");
    const draftJson = join(b.checkout, ".sova/spec/drafts/provedraft/draft.json");
    const drafts = w.deps.draftsUnproved;
    // Stands in for the shared proof, which tests elsewhere pin (landed-branch-agreement): only the reading of this file is at issue.
    w.deps.draftsUnproved = async (main, folder, branch) => (existsSync(draftJson) ? [] : drafts(main, folder, branch));
    w.deps.classify = (root, only) => classifyRepo(root, { git: execGit, withQueueMade: true, left: async (o) => ({ ...(await branchLeft(o)), drafts: [], whole: "nothing", codeOnly: "nothing", nothingLeft: true }), ...(only ? { only } : {}) });
    git(w.fx.project, ["merge", "-q", "--no-ff", "--no-edit", b.branch]);
    const r = await retireTree(w.deps, w.fx.project, b.checkout);
    assert.equal(r.state, "retired", JSON.stringify(r));
    assert.equal(existsSync(b.checkout), false);
  });
});

describe("a repository with the same history as another", () => {
  /** A copy of the project sharing its history, as `cp -a` makes one. */
  const sibling = (w: World, name = "demo-old") => {
    const sib = join(w.fx.parent, name);
    cpSync(w.fx.project, sib, { recursive: true, verbatimSymlinks: true });
    return sib;
  };
  /** A repository sharing nothing with the project: the control. */
  const unrelated = (w: World) => {
    const other = join(w.fx.parent, "demo-other");
    mkdirSync(other, { recursive: true });
    git(other, ["init", "-q", "-b", "master"]);
    writeFileSync(join(other, "a.txt"), "another project\n");
    git(other, ["add", "a.txt"]);
    git(other, ["commit", "-q", "-m", "first of another project"]);
    return other;
  };
  const inBothOrders = (name: string, body: (first: (w: World, b: string) => void) => Promise<void>) => {
    for (const [order, list] of [["the owner first", (w: World, o: string) => [w.fx.project, o]], ["the other first", (w: World, o: string) => [o, w.fx.project]]] as const)
      test(`${name} (${order})`, () => body((w, other) => (w.deps.repos = () => list(w, other))));
  };

  // Both spellings of the copy: which repository's path sorts first decides who could claim a doubt, so a copy that sorts first must be the one to skip it.
  for (const [what, make] of [["a copy with the same history", sibling], ["a copy with the same history, sorting before its owner", (w: World) => sibling(w, "0-demo")], ["the control, a repository with no shared history", unrelated]] as const) {
    inBothOrders(`${what}: a live worktree with work of its own lands in its owner's group only`, async (setRepos) => {
      const w = world();
      const other = make(w);
      const b = w.fx.branch("feat", { "w.txt": "work\n" });
      w.record(b.checkout, b.branch);
      setRepos(w, other);
      const before = snapshot(w, b.checkout);
      await w.pass();
      assert.deepEqual(snapshot(w, b.checkout), before, "nothing of it changed");
      assert.deepEqual(placedIn(w, b.checkout).map((x) => [x.repo, x.group]), [[w.fx.project, "hasWork"]], JSON.stringify(placedIn(w, b.checkout)));
      assert.ok(!placedIn(w, b.checkout).some((x) => /\.git/.test(x.reason ?? "")), "and never as something left behind holding a .git");
    });

    inBothOrders(`${what}: a finished worktree retires, once, and only its owner reports it`, async (setRepos) => {
      const w = world();
      const other = make(w);
      const b = finished(w, "done");
      w.record(b.checkout, b.branch);
      setRepos(w, other);
      await w.pass();
      assert.deepEqual(placedIn(w, b.checkout).map((x) => [x.repo, x.group]), [[w.fx.project, "retired"]], JSON.stringify(placedIn(w, b.checkout)));
      assert.equal(existsSync(b.checkout), false);
      assert.equal(w.ledger().filter((e) => e.path === b.checkout).length, 1);
    });
  }

  inBothOrders("a folder with no .git, on a record two repositories could both own: a doubt holds or skips, and removes nothing", async (setRepos) => {
    const w = world();
    const other = sibling(w);
    const p = join(w.fx.parent, ".worktrees", "demo-left");
    put(p, "node_modules/a.js", "x\n");
    w.record(p, "feat/gone");
    setRepos(w, other);
    const before = filesOf(p);
    await w.pass();
    assert.deepEqual(filesOf(p), before, "the folder stays, every file");
    assert.equal(w.ledger().filter((e) => e.path === p).length, 0, "no removal recorded");
    const places = placedIn(w, p);
    assert.deepEqual(places.map((x) => x.group), ["held"], `one repository holds it, the other skips it: ${JSON.stringify(places)}`);
    const row = reportOf(w).repos[places[0]!.repo]!.held!.find((x) => x.path === p)!;
    assert.equal(row.branch, undefined, "with no branch: it may mean something else in either");
    assert.match(places[0]!.reason ?? "", /shares this one's history/);
  });

  inBothOrders("a same-named branch of the other repository's: the record isn't that repository's, so that branch and its commit stay", async (setRepos) => {
    const w = world();
    const other = sibling(w);
    const b = finished(w, "same");
    // The copy's own branch of that name: its own commit, on its own target, so it reads as finished to it.
    git(other, ["checkout", "-q", "-b", b.branch]);
    writeFileSync(join(other, "own.txt"), "the copy's own work\n");
    git(other, ["add", "own.txt"]);
    git(other, ["commit", "-q", "-m", "the copy's own commit"]);
    git(other, ["checkout", "-q", w.fx.target]);
    git(other, ["merge", "-q", "--no-ff", "--no-edit", b.branch]);
    const ownCommit = git(other, ["rev-parse", b.branch]);
    assert.notEqual(ownCommit, b.commit);
    git(w.fx.project, ["worktree", "remove", "--force", b.checkout]);
    put(b.checkout, "node_modules/a.js", "x\n");
    w.record(b.checkout, b.branch);
    setRepos(w, other);
    const before = filesOf(b.checkout);
    await w.pass();
    assert.equal(git(other, ["rev-parse", b.branch]), ownCommit, "its branch stays at its commit");
    assert.equal(git(other, ["cat-file", "-t", ownCommit]), "commit");
    assert.deepEqual(filesOf(b.checkout), before, "and with two possible owners the folder isn't anyone's to delete");
    assert.equal(git(w.fx.project, ["rev-parse", b.branch]), b.commit, "the project's own branch stays too");
    assert.equal(w.ledger().filter((e) => e.path === b.checkout).length, 0);
  });

  describe("a leftover with no .git that only a chat's record names", () => {
    const left = (w: World, name: string) => {
      const b = finished(w, name);
      git(w.fx.project, ["worktree", "remove", "--force", b.checkout]);
      put(b.checkout, "node_modules/a.js", "x\n");
      return b;
    };

    test("the folder goes, but no branch of that name is touched, even with one repository able to own it and the setting on", async () => {
      const w = world();
      const other = unrelated(w);
      const b = left(w, "recordonly");
      w.record(b.checkout, b.branch);
      w.deps.repos = () => [other, w.fx.project];
      const before = git(w.fx.project, ["for-each-ref", "refs/heads"]);
      await w.pass();
      assert.equal(existsSync(b.checkout), false, "the folder goes");
      assert.equal(git(w.fx.project, ["for-each-ref", "refs/heads"]), before, "every branch stays where it was");
      assert.deepEqual(w.writes.filter((x) => deletesBranch(x.args)).map((x) => x.args.join(" ")), [], "no delete was sent");
      assert.equal(w.ledger().at(-1)!.tip, "", "and the ledger records no last commit for it, so nothing later treats that branch as this folder's");
    });

    test("its chat's next message doesn't attach to that branch: the branch is left where it was", async () => {
      const w = world();
      const b = left(w, "recordchat");
      w.record(b.checkout, b.branch);
      await w.pass();
      const r = await bringBack(w.deps, b.checkout);
      assert.deepEqual(w.writes.filter((x) => verbOf(x.args)[0] === "worktree" && verbOf(x.args)[1] === "add" && !x.args.includes("-b")).map((x) => x.args.join(" ")), [], `no folder comes back on a branch it never proved: ${JSON.stringify(r)}`);
      assert.equal(git(w.fx.project, ["rev-parse", b.branch]), b.commit, "the same-named branch didn't move");
    });

    test("that removal's ledger line isn't evidence later: the same folder left again doesn't take the branch either", async () => {
      const w = world();
      const b = left(w, "relic");
      w.record(b.checkout, b.branch);
      await w.pass();
      assert.equal(git(w.fx.project, ["rev-parse", b.branch]), b.commit, "the control: the first removal left it");
      put(b.checkout, "node_modules/b.js", "again\n");
      await w.pass();
      assert.equal(existsSync(b.checkout), false, "the folder goes again");
      assert.equal(git(w.fx.project, ["rev-parse", b.branch]), b.commit, "and the branch still stays");
    });

    test("the control: the same leftover, proved this repository's by its own ledger entry, does lose its branch with the setting on", async () => {
      const w = world();
      const other = unrelated(w);
      const b = left(w, "proved");
      provedOurs(w, b.checkout, b.branch, b.commit);
      w.record(b.checkout, b.branch);
      w.deps.repos = () => [other, w.fx.project];
      await w.pass();
      assert.equal(existsSync(b.checkout), false);
      assert.equal(git(w.fx.project, ["branch", "--list", b.branch]), "", "so the rule above can't pass by never deleting");
      assert.equal(git(w.fx.project, ["rev-parse", `refs/sova/retired/${b.commit}`]), b.commit);
    });
  });
});

describe("a restart in the middle of the first pass", () => {
  const child = join(import.meta.dirname, "worktree-retire-kill.integration.fixture.ts");
  /** Three finished trees (each with what the report lists), one holding work, one with commits of its own. */
  function setup() {
    const w = world();
    const gone = ["alpha", "bravo", "charlie"].map((n) => {
      const b = finished(w, n);
      excluded(b, ".agent");
      put(b.checkout, ".agent/auth.json", "{}\n");
      return b;
    });
    const held = finished(w, "held");
    writeFileSync(join(held.checkout, "wip.txt"), "only here\n");
    const work = w.fx.branch("work", { "w.txt": "w\n" });
    return { w, gone, held, work };
  }
  /** A real process, killed by SIGKILL right after the nth removal is recorded. */
  const killedAfter = async (w: World, n: number) => {
    const c = spawn(process.execPath, [child, w.fx.project, w.fx.target, w.fx.state, `after-ledger-${n}`], { stdio: "ignore" });
    children.push(c);
    await until(() => c.exitCode !== null || c.signalCode !== null, "the child to stop");
    assert.equal(c.signalCode, "SIGKILL", "it died where the test said, not by finishing");
  };
  /** The report with what changes between two equal worlds taken out: their temp roots, and each commit's hash. */
  const comparable = (w: World) => {
    const r = reportOf(w);
    const clean = (v: unknown): unknown => JSON.parse(JSON.stringify(v, (k, x) => (k === "tip" ? undefined : typeof x === "string" ? x.replaceAll(w.fx.root, "<root>") : x)));
    const sorted = (rows: ReportRow[]) => [...rows].sort((a, b) => a.path.localeCompare(b.path));
    return { groups: Object.fromEntries(Object.entries(r.groups).map(([k, rows]) => [k, clean(sorted(rows))])), repos: Object.keys(r.repos).length, listed: clean([...r.list].map((x) => x.path).sort()) };
  };
  const unbroken = async () => {
    const { w } = setup();
    await w.pass();
    return comparable(w);
  };
  const eachInOneGroup = (w: World, paths: readonly string[]) => {
    for (const p of paths) assert.equal(placedIn(w, p).length, 1, `${p}: ${JSON.stringify(placedIn(w, p))}`);
  };

  for (const n of [1, 2])
    test(`stopped right after removal ${n} of 3 is recorded: the report matches an uninterrupted pass, each tree in one group, what went listed`, async () => {
      const want = await unbroken();
      const { w, gone, held, work } = setup();
      await killedAfter(w, n);
      assert.ok(w.ledger().length >= n, "the removal really was recorded before the stop");
      await w.pass();
      assert.deepEqual(comparable(w), want);
      eachInOneGroup(w, [...gone.map((b) => b.checkout), held.checkout, work.checkout]);
      const retired = reportOf(w).groups.retired!;
      assert.deepEqual(retired.map((x) => x.path).sort(), gone.map((b) => b.checkout).sort());
      for (const row of retired) assert.ok(JSON.stringify(row.testCopy ?? {}).includes("auth.json"), `what went from ${row.path} is listed: ${JSON.stringify(row)}`);
    });

  test("stopped between two repositories: the report over both matches an uninterrupted pass", async () => {
    const twoRepos = () => {
      const { w, gone } = setup();
      const other = join(w.fx.parent, "demo-other");
      mkdirSync(other, { recursive: true });
      git(other, ["init", "-q", "-b", "master"]);
      writeFileSync(join(other, "a.txt"), "another project\n");
      git(other, ["add", "a.txt"]);
      git(other, ["commit", "-q", "-m", "first"]);
      const otherTree = join(w.fx.parent, ".worktrees", "demo-other-x");
      git(other, ["worktree", "add", "-q", "-b", "feat/x", otherTree]);
      writeFileSync(join(otherTree, "x.txt"), "x\n");
      git(otherTree, ["add", "x.txt"]);
      git(otherTree, ["commit", "-q", "-m", "x"]);
      git(other, ["merge", "-q", "--no-ff", "--no-edit", "feat/x"]);
      w.deps.repos = () => [w.fx.project, other];
      return { w, gone, other, otherTree };
    };
    const base = twoRepos();
    await base.w.pass();
    const want = comparable(base.w);
    const { w, gone, other, otherTree } = twoRepos();
    // A kill after every removal of the first repository is recorded: its report isn't written, and the second is yet to be read.
    const c = spawn(process.execPath, [child, w.fx.project, w.fx.target, w.fx.state, "after-ledger-3", other], { stdio: "ignore" });
    children.push(c);
    await until(() => c.exitCode !== null || c.signalCode !== null, "the child to stop");
    assert.equal(c.signalCode, "SIGKILL", "it died where the test said");
    await w.pass();
    assert.deepEqual(comparable(w), want);
    eachInOneGroup(w, [...gone.map((b) => b.checkout), otherTree]);
  });

  test("stopped twice in a row: the report still matches", async () => {
    const want = await unbroken();
    const { w, gone, held, work } = setup();
    await killedAfter(w, 1);
    await killedAfter(w, 1);
    await w.pass();
    assert.deepEqual(comparable(w), want);
    eachInOneGroup(w, [...gone.map((b) => b.checkout), held.checkout, work.checkout]);
  });
});
