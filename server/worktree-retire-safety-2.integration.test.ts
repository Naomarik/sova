// §chat.worktrees/retirement and §chat.worktrees/cleanup: deletion safety, part 2 of 3 (a branch that moves, a delete that stops part way, leftover folders, passes at once and restarts, the leftover proof, the operator's decisions, Remove on a Worktrees row).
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

// ---------------------------------------------------------------- the branch that moves

describe("a branch moved between check and delete", () => {
  test("stays, at the new commit, the reason in the ledger's branchDeleted; the old commit is pinned", async () => {
    const w = world();
    const b = finished(w, "racer");
    let newer = "";
    w.hooks.push((args, _cwd, phase) => {
      if (phase !== "after" || !isRemove(args) || newer) return;
      newer = git(w.fx.project, ["commit-tree", `${b.commit}^{tree}`, "-p", b.commit, "-m", "a commit in the gap"]);
      git(w.fx.project, ["update-ref", `refs/heads/${b.branch}`, newer]);
    });
    const r = await w.pass();
    assert.ok(newer, "the removal ran, so the gap happened");
    assert.equal(git(w.fx.project, ["rev-parse", `refs/heads/${b.branch}`]), newer, "the branch stays at its new commit");
    assert.equal(git(w.fx.project, ["rev-parse", `refs/sova/retired/${b.commit}`]), b.commit);
    assert.equal(r.repos[0]!.retired.find((t) => t.path === b.checkout)?.branchDeleted, false);
    assert.equal(w.ledger().find((e) => e.path === b.checkout)!.branchDeleted, false);
    await w.pass();
    assert.equal(git(w.fx.project, ["rev-parse", `refs/heads/${b.branch}`]), newer, "and a later pass leaves it: it moved since");
  });

  test("moved to a commit the target already has, which git's -d would take: it still stays", async () => {
    const w = world();
    const b = finished(w, "racer3");
    const onTarget = w.fx.moveTargetOutside({ "t.txt": "t\n" });
    let moved = false;
    w.hooks.push((args, _cwd, phase) => {
      if (phase !== "after" || !isRemove(args) || moved) return;
      moved = true;
      git(w.fx.project, ["update-ref", `refs/heads/${b.branch}`, onTarget]);
    });
    await w.pass();
    assert.ok(moved);
    assert.equal(git(w.fx.project, ["rev-parse", `refs/heads/${b.branch}`]), onTarget, "a branch that moved in between stays");
  });

  test("the branch checked out somewhere else by then: stays", async () => {
    const w = world();
    const b = finished(w, "racer2");
    const elsewhere = join(w.fx.root, "elsewhere");
    w.hooks.push((args, _cwd, phase) => {
      if (phase === "after" && isRemove(args) && !existsSync(elsewhere)) git(w.fx.project, ["worktree", "add", "-q", elsewhere, b.branch]);
    });
    await w.pass();
    assert.ok(existsSync(join(elsewhere, ".git")));
    assert.ok(git(w.fx.project, ["branch", "--list", b.branch]).includes(b.branch), "another folder has it");
  });
});

// ---------------------------------------------------------------- a delete that stops part way

describe("a delete that stops part way", () => {
  /** A writer refilling the folder as git deletes it, as a running test copy does: git's list loses it, files stay. */
  const refillWith = (w: World, b: { checkout: string }, rel: string, text: string) =>
    w.hooks.push((args, _cwd, phase) => {
      if (phase !== "after" || !isRemove(args)) return;
      const f = join(b.checkout, rel);
      mkdirSync(dirname(f), { recursive: true });
      writeFileSync(f, text);
    });

  test("a recreated .agent, all throwaway: finished under the leftover proof", async () => {
    const w = world();
    const b = finished(w, "refilled");
    refillWith(w, b, ".agent/sessions/x.jsonl", "{}\n");
    const r = await w.pass();
    assert.equal(existsSync(b.checkout), false, `the partial delete is finished: ${JSON.stringify(r)}`);
    assert.equal(w.ledger().length, 1);
    assert.equal(r.repos[0]!.retired[0]!.finished, true);
    assert.equal(git(w.fx.project, ["branch", "--list", b.branch]), "");
  });

  test("a recreated .agent with a live record naming a live process: held, what remains named, the branch kept", async () => {
    const w = world();
    const b = finished(w, "refilled-live");
    const c = startIn(w.fx.state);
    refillWith(w, b, ".agent/sessions/live/s.json", JSON.stringify({ pid: c.pid }));
    const r = await w.pass();
    assert.ok(existsSync(join(b.checkout, ".agent/sessions/live/s.json")), "a live writer's files are never pulled out from under it");
    assert.match(heldOf(r, b.checkout)?.reason ?? "", /\.agent/);
    assert.ok(git(w.fx.project, ["branch", "--list", b.branch]).includes(b.branch), "the branch stays until the folder's done");
    w.hooks.length = 0;
    await stop(c);
    await w.pass();
    assert.equal(existsSync(b.checkout), false, "once it's no longer live, the next pass finishes it");
    assert.equal(git(w.fx.project, ["branch", "--list", b.branch]), "", "and its branch");
  });

  test("an unknown file written in the gap: held, never deleted", async () => {
    const w = world();
    const b = finished(w, "refilled-unique");
    refillWith(w, b, "notes-from-the-gap.md", "only here\n");
    const r = await w.pass();
    assert.equal(readFileSync(join(b.checkout, "notes-from-the-gap.md"), "utf8"), "only here\n");
    assert.match(heldOf(r, b.checkout)?.reason ?? "", /notes-from-the-gap/);
    assert.ok(git(w.fx.project, ["branch", "--list", b.branch]).includes(b.branch));
    w.hooks.length = 0;
    await w.pass();
    assert.equal(readFileSync(join(b.checkout, "notes-from-the-gap.md"), "utf8"), "only here\n", "and every later pass holds it too");
  });

  test("a chat quiet in it doesn't stop the proof: finished, and its next message brings the folder back", async () => {
    const w = world();
    const b = finished(w, "refilled-chat");
    w.chats.push(quietChat(w, b.checkout));
    refillWith(w, b, ".agent/sessions/x.jsonl", "{}\n");
    const r = await w.pass();
    assert.equal(existsSync(b.checkout), false, JSON.stringify(r));
    assert.equal((await bringBack(w.deps, b.checkout)).state, "back");
  });

  test("held, no chat runs there: an open goes home and a message moves one still open; once the folder's gone, bring-back", async () => {
    const w = world();
    const b = finished(w, "refilled-held");
    refillWith(w, b, "notes-from-the-gap.md", "only here\n");
    const r = await w.pass();
    assert.ok(heldOf(r, b.checkout));
    assert.equal(w.ledger().at(-1)?.partial, true);
    const ledger = () => w.ledger();
    assert.equal(inHeldPartialFolder(join(b.checkout), ledger), true, "an open goes to the home folder");
    assert.equal(retiredFallbackFacts(b.checkout, ledger), undefined, "and no banner promises a message brings it back");

    const open = { sessionId: "lee-open", cwd: b.checkout, cwdFallback: null };
    assert.equal(needsBringBack(open, ledger), true);
    assert.equal(needsBringBack({ ...open, running: true }, ledger), false, "never pulled out from under a turn");
    assert.equal(needsBringBack({ ...open, cwd: w.fx.parent, cwdFallback: { original: b.checkout, cwd: w.fx.parent } }, ledger), false, "already home");
    let reopened = 0;
    assert.equal((await bringBackForChat({ mirror: open, reopenHere: async () => void reopened++ }, w.deps)).state, "failed");
    assert.equal(reopened, 1);
    assert.match(takeRetireLines("lee-open") ?? "", /home folder/);
    assert.ok(existsSync(join(b.checkout, "notes-from-the-gap.md")), "and nothing was deleted");
    assert.equal((await bringBack(w.deps, b.checkout)).state, "none", "nothing comes back on top of it");

    // A folder with a live .git again isn't what the delete left.
    git(w.fx.project, ["worktree", "add", "-q", "--detach", join(w.fx.parent, ".worktrees", "other-live")]);
    rmSync(b.checkout, { recursive: true });
    assert.equal(inHeldPartialFolder(b.checkout, ledger), false);
    assert.deepEqual(retiredFallbackFacts(b.checkout, ledger), { branch: b.branch, target: "master" }, "gone: the banner says a message brings it back");
    w.hooks.length = 0;
    await w.pass();
    assert.equal(git(w.fx.project, ["branch", "--list", b.branch]), "", "its branch finishes once the folder's gone");
    assert.equal(w.ledger().at(-1)?.branchDeleted, true);
    assert.equal((await bringBack(w.deps, b.checkout)).state, "back");
  });

  test("an older partial entry never deletes a branch when something newer speaks for its path", async () => {
    const w = world();
    const b = finished(w, "refilled-old");
    refillWith(w, b, "notes-from-the-gap.md", "only here\n");
    await w.pass();
    const old = w.ledger().at(-1)!;
    rmSync(b.checkout, { recursive: true });
    w.hooks.length = 0;
    const { partial: _partial, retired: _retired, ...byHand } = old;
    appendLedger([{ ...byHand, at: old.at + 1, branchDeleted: true }], w.ledgerFile);
    await w.pass();
    assert.ok(git(w.fx.project, ["branch", "--list", b.branch]).includes(b.branch));
  });

  test("Remove Worktree shares the rule: a quiet chat doesn't stop finishing the folder it was asked to remove, a running one does", async () => {
    const w = world();
    setRealRetireDeps(w.deps);
    try {
      const record = (b: { checkout: string; branch: string }) => ({ path: b.checkout, branch: b.branch, base: git(w.fx.project, ["rev-list", "--max-parents=0", w.fx.target]), target: w.fx.target });
      const quiet = finished(w, "remove-quiet");
      w.chats.push(quietChat(w, quiet.checkout));
      refillWith(w, quiet, ".agent/sessions/x.jsonl", "{}\n");
      await removeWorktree(record(quiet), w.fx.project, w.deps.gitWrite);
      assert.equal(existsSync(quiet.checkout), false);
      w.hooks.length = 0;
      const busy = finished(w, "remove-busy");
      w.chats.push(quietChat(w, busy.checkout, { running: true }));
      refillWith(w, busy, ".agent/sessions/x.jsonl", "{}\n");
      await assert.rejects(removeWorktree(record(busy), w.fx.project, w.deps.gitWrite), /running/);
      assert.ok(existsSync(join(busy.checkout, ".agent/sessions/x.jsonl")));
    } finally {
      setRealRetireDeps(null);
    }
  });

  test("git's own delete failing outright, no partial: refused, as it was", async () => {
    const w = world();
    const b = finished(w, "refused");
    w.deps.gitRemove = async () => ({ code: 128, stdout: "", stderr: "fatal: no" });
    const before = snapshot(w, b.checkout, { pins: "ignore" });
    const r = await w.pass();
    assert.match(heldOf(r, b.checkout)?.reason ?? "", /Git refused/);
    assert.deepEqual(snapshot(w, b.checkout, { pins: "ignore" }), before);
    assert.equal(w.ledger().length, 0);
  });
});

// ---------------------------------------------------------------- leftover folders

describe("a leftover folder", () => {
  /** A folder left behind: named by a chat's record, inside the worktrees location, nothing in git's list, no .git, branch gone. */
  function leftover(w: World, name: string, files: Record<string, string> = { "node_modules/a.js": "x\n" }, o: { record?: boolean } = {}): string {
    const b = w.fx.branch(name, { [`${name}.txt`]: `${name}\n` });
    git(w.fx.project, ["merge", "-q", "--no-ff", "--no-edit", b.branch]);
    const keep = join(w.fx.root, `keep-${name}`);
    mkdirSync(keep);
    for (const [rel, text] of Object.entries(files)) {
      mkdirSync(dirname(join(keep, rel)), { recursive: true });
      writeFileSync(join(keep, rel), text);
    }
    git(w.fx.project, ["worktree", "remove", "--force", b.checkout]);
    git(w.fx.project, ["branch", "-D", b.branch]);
    renameSync(keep, b.checkout);
    if (o.record !== false) w.record(b.checkout, b.branch);
    return b.checkout;
  }

  test("the control: throwaway files only, in the location, on record: it goes, and the ledger says leftover", async () => {
    const w = world();
    const p = leftover(w, "lc", { "node_modules/a.js": "x\n", ".agent/sessions/s.jsonl": "{}\n" });
    const r = await w.pass();
    assert.ok(r.repos.some((x) => x.leftovers.includes(p)), JSON.stringify(r.repos.map((x) => x.held)));
    assert.equal(existsSync(p), false);
    assert.equal(w.ledger().at(-1)!.merged, "leftover");
  });

  test("a copy of a tracked file, by content, is no hold; the same name with other bytes is", async () => {
    const w = world();
    const same = leftover(w, "ls", { "README.md": "# demo\n" });
    const other = leftover(w, "lo", { "README.md": "# demo, with an edit only here\n" });
    const r = await w.pass();
    assert.equal(existsSync(same), false);
    assert.equal(readFileSync(join(other, "README.md"), "utf8"), "# demo, with an edit only here\n");
    assert.match(heldOf(r, other)?.reason ?? "", /README\.md/);
  });

  test("no record: never touched, not even named", async () => {
    const w = world();
    const p = leftover(w, "ln", undefined, { record: false });
    const before = filesOf(p);
    const r = await w.pass();
    assert.deepEqual(filesOf(p), before);
    assert.ok(!JSON.stringify(r).includes(p), "a folder no record names isn't Sova's to mention");
  });

  test("a folder of patch files beside the worktrees, on no record: never touched", async () => {
    const w = world();
    const p = join(w.fx.parent, ".worktrees", "delegate-mode-series");
    mkdirSync(p, { recursive: true });
    writeFileSync(join(p, "0001.patch"), "a patch\n");
    await w.pass();
    assert.equal(readFileSync(join(p, "0001.patch"), "utf8"), "a patch\n");
  });

  test("on record but outside the worktrees location: never touched", async () => {
    const w = world();
    const p = join(w.fx.root, "elsewhere", "demo-out");
    mkdirSync(join(p, "node_modules"), { recursive: true });
    writeFileSync(join(p, "node_modules/a.js"), "x\n");
    w.record(p, "feat/gone");
    const before = filesOf(p);
    await w.pass();
    assert.deepEqual(filesOf(p), before);
  });

  test("on record, a path that climbs out of the location by ..: never touched", async () => {
    const w = world();
    const p = join(w.fx.root, "climbed");
    mkdirSync(join(p, "node_modules"), { recursive: true });
    writeFileSync(join(p, "node_modules/a.js"), "x\n");
    mkdirSync(join(w.fx.parent, ".worktrees"), { recursive: true });
    w.record(`${join(w.fx.parent, ".worktrees")}/../../climbed`, "feat/gone");
    const before = filesOf(p);
    await w.pass();
    assert.deepEqual(filesOf(p), before);
  });

  test("on record, the worktrees location itself or something deep inside a folder there: never touched", async () => {
    const w = world();
    const loc = join(w.fx.parent, ".worktrees");
    const deep = join(loc, "demo-x", "sub");
    mkdirSync(join(deep, "node_modules"), { recursive: true });
    writeFileSync(join(deep, "node_modules/a.js"), "x\n");
    w.record(loc, "feat/gone");
    w.record(deep, "feat/gone");
    await w.pass();
    assert.equal(readFileSync(join(deep, "node_modules/a.js"), "utf8"), "x\n");
  });

  test("the folder itself a symlink: neither it nor what it points at is touched", async () => {
    const w = world();
    const outside = join(w.fx.root, "outside-dir");
    mkdirSync(join(outside, "node_modules"), { recursive: true });
    writeFileSync(join(outside, "node_modules/a.js"), "x\n");
    const link = join(w.fx.parent, ".worktrees", "demo-linked");
    mkdirSync(dirname(link), { recursive: true });
    symlinkSync(outside, link);
    w.record(link, "feat/gone");
    await w.pass();
    assert.ok(lstatSync(link).isSymbolicLink(), "the link stays");
    assert.equal(readFileSync(join(outside, "node_modules/a.js"), "utf8"), "x\n");
  });

  test("the folder a symlink to another folder in the location: the real folder is untouched", async () => {
    const w = world();
    const real = leftover(w, "linktarget", undefined, { record: false });
    const link = join(w.fx.parent, ".worktrees", "demo-pointer");
    symlinkSync(real, link);
    w.record(link, "feat/gone");
    await w.pass();
    assert.ok(existsSync(join(real, "node_modules/a.js")));
    assert.ok(lstatSync(link).isSymbolicLink());
  });

  for (const rel of ["node_modules/escape", ".agent/escape", "escape"]) {
    test(`a symlink inside at ${rel} pointing out: what it points at is never deleted, and the link isn't followed`, async () => {
      const w = world();
      const p = leftover(w, `esc-${rel.replace(/\W/g, "")}`);
      const outside = join(w.fx.root, `outside-${rel.replace(/\W/g, "")}`);
      mkdirSync(outside, { recursive: true });
      writeFileSync(join(outside, "precious.txt"), "precious\n");
      mkdirSync(dirname(join(p, rel)), { recursive: true });
      symlinkSync(outside, join(p, rel));
      await w.pass();
      assert.equal(readFileSync(join(outside, "precious.txt"), "utf8"), "precious\n");
      assert.equal(existsSync(p), false, "the leftover itself went: links are deleted, not followed");
    });
  }

  test("a process with its cwd in the folder a symlink inside points at doesn't confuse it; one inside does", async () => {
    const w = world();
    const p = leftover(w, "lproc");
    const c = startIn(join(p, "node_modules"));
    await scanSees(c.pid!);
    const before = filesOf(p);
    const r = await w.pass();
    assert.deepEqual(filesOf(p), before);
    assert.match(reasonOf(r, p), /sleep/);
    await stop(c);
    await w.pass();
    assert.equal(existsSync(p), false, "the reason cleared");
  });

  test("git still registers it: not a leftover", async () => {
    const w = world();
    const b = finished(w, "lreg");
    writeFileSync(join(b.checkout, "only.txt"), "only\n");
    w.record(b.checkout, b.branch);
    const r = await w.pass();
    assert.ok(!r.repos.some((x) => x.leftovers.includes(b.checkout)));
    assert.ok(existsSync(join(b.checkout, "only.txt")));
  });

  test("it holds a .git of its own: not a leftover", async () => {
    const w = world();
    const p = leftover(w, "lgit");
    git(p, ["init", "-q"]);
    const r = await w.pass();
    assert.ok(existsSync(join(p, ".git/HEAD")), "a repository of its own is someone's work");
    assert.ok(!r.repos.some((x) => x.leftovers.includes(p)));
  });

  test("a live worktree of another clone with the same history sits there: not ours", async () => {
    const w = world();
    const clone = join(w.fx.root, "other-clone");
    git(w.fx.root, ["clone", "-q", w.fx.project, clone]);
    const theirs = join(w.fx.parent, ".worktrees", "demo-theirs");
    git(clone, ["worktree", "add", "-q", "-b", "feat/theirs", theirs, "HEAD"]);
    writeFileSync(join(theirs, "unsaved.txt"), "only here\n");
    w.record(theirs, "feat/theirs");
    await w.pass();
    assert.equal(readFileSync(join(theirs, "unsaved.txt"), "utf8"), "only here\n");
  });

  test("its branch still has work: not a leftover", async () => {
    const w = world();
    const p = leftover(w, "lbr");
    const side = join(w.fx.root, "lbr-side");
    git(w.fx.project, ["worktree", "add", "-q", "-b", "feat/lbr", side, w.fx.target]);
    w.fx.commitIn(side, { "work.txt": "work only on this branch\n" }, "work");
    git(w.fx.project, ["worktree", "remove", side]);
    const r = await w.pass();
    assert.ok(existsSync(p), "the branch name has a commit the target lacks");
    assert.match(reasonOf(r, p), /something to land/);
  });

  test("a quiet chat's folder in it: it goes, the branch goes, and that chat's next message brings it back", async () => {
    const w = world();
    const p = leftover(w, "lchat");
    provedOurs(w, p, "feat/lchat", git(w.fx.project, ["rev-parse", w.fx.target]));
    w.chats.push(quietChat(w, p));
    await w.pass();
    assert.equal(existsSync(p), false, "having a folder there isn't using it");
    const back = await bringBack(w.deps, p);
    assert.equal(back.state, "back", JSON.stringify(back));
    assert.ok(existsSync(join(p, ".git")));
  });

  // The review's check: what most real leftovers are.
  test("only tracked copies and an archived chat idle past 10 minutes: retirePass removes it, and the chat's next message brings it back", async () => {
    const w = world();
    const tracked = readFileSync(join(w.fx.project, "README.md"), "utf8");
    const p = leftover(w, "larchived", { "README.md": tracked, "node_modules/a.js": "x\n" });
    provedOurs(w, p, "feat/larchived", git(w.fx.project, ["rev-parse", w.fx.target]));
    const chat = quietChat(w, p, { archived: true, lastActiveAt: w.now.t - 11 * MIN });
    w.chats.push(chat);
    const r = await w.pass();
    assert.ok(r.repos[0]!.leftovers.includes(p), JSON.stringify(r));
    assert.equal(existsSync(p), false);
    assert.equal(w.ledger().at(-1)?.merged, "leftover");
    const mirror = { sessionId: "lee-archived", cwd: w.fx.parent, cwdFallback: { original: p, cwd: w.fx.parent } };
    assert.equal(needsBringBack(mirror, () => w.ledger()), true, "the message gate asks");
    let reopened = 0;
    const got = await bringBackForChat({ mirror, reopenHere: async () => void reopened++ }, w.deps);
    assert.equal(got.state, "back", JSON.stringify(got));
    assert.equal(reopened, 1, "it reopens in its folder");
    assert.equal(readFileSync(join(p, "README.md"), "utf8"), tracked);
    assert.equal(git(p, ["rev-parse", "HEAD"]), git(w.fx.project, ["rev-parse", w.fx.target]), "fresh from the target");
    assert.match(takeRetireLines("lee-archived") ?? "", /It's back at/);
  });

  test("its branch still there at a finished commit: pinned, and gone with the folder", async () => {
    const w = world();
    const b = finished(w, "lbranch");
    git(w.fx.project, ["worktree", "remove", "--force", b.checkout]);
    mkdirSync(b.checkout);
    provedOurs(w, b.checkout, b.branch, b.commit);
    w.record(b.checkout, b.branch);
    w.chats.push(quietChat(w, b.checkout, { archived: true }));
    const tip = git(w.fx.project, ["rev-parse", b.branch]);
    await w.pass();
    assert.equal(existsSync(b.checkout), false);
    assert.equal(git(w.fx.project, ["branch", "--list", b.branch]), "");
    assert.equal(git(w.fx.project, ["rev-parse", `refs/sova/retired/${tip}`]), tip);
    const e = w.ledger().at(-1)!;
    assert.equal(e.branchDeleted, true, "the ledger says the branch went, as a later wake-up would read it");
    assert.equal(e.pinned, true);
    assert.equal((await bringBack(w.deps, b.checkout)).state, "back");
  });

  test("a stop right after the delete still records it, so the chat comes back", async () => {
    const w = world();
    const p = leftover(w, "lstop");
    provedOurs(w, p, "feat/lstop", git(w.fx.project, ["rev-parse", w.fx.target]));
    w.chats.push(quietChat(w, p));
    const append = w.deps.appendLedger;
    w.deps.appendLedger = () => { throw new Error("stopped here"); };
    await w.pass();
    assert.equal(existsSync(p), false);
    assert.equal(w.ledger().filter((e) => e.path === p && e.merged === "leftover").length, 0, "the stop came first");
    w.deps.appendLedger = append;
    await w.pass();
    assert.equal(w.ledger().at(-1)?.path, p, "read back by the next wake-up");
    assert.equal((await bringBack(w.deps, p)).state, "back");
  });

  // Each alone: an archived chat doesn't soften any of them, and the reason names it.
  const holds: [string, (w: World, p: string) => void, RegExp][] = [
    ["a running chat", (w, p) => void w.chats.push(quietChat(w, p, { running: true, archived: true })), /running/],
    ["a chat open in a TUI", (w, p) => void w.chats.push(quietChat(w, p, { tui: true, archived: true })), /TUI/],
    ["a chat with workers", (w, p) => void w.chats.push(quietChat(w, p, { workers: 1, archived: true })), /workers/],
    ["a chat active 9 minutes ago", (w, p) => void w.chats.push(quietChat(w, p, { lastActiveAt: w.now.t - 9 * MIN, archived: true })), /last 10 minutes/],
    ["a chat elsewhere tracking it, running", (w, p) => void w.chats.push(quietChat(w, w.fx.project, { tracking: [p], running: true })), /running/],
    ["on macOS, a chat with its sandbox on, long idle", (w, p) => {
      w.platform = "darwin";
      w.chats.push(quietChat(w, p, { sandbox: true, archived: true }));
    }, /sandbox/],
    ["a chat file that can't be read", (w) => {
      const chats = w.deps.chats;
      w.deps.chats = async (a, b) => ({ ...(await chats(a, b)), unreadable: ["/x.jsonl"] });
    }, /couldn't be read/],
    ["a unique file, with a quiet chat", (w, p) => {
      w.chats.push(quietChat(w, p, { archived: true }));
      writeFileSync(join(p, "mine.txt"), "only here\n");
    }, /mine\.txt/],
  ];
  for (const [name, arrange, reason] of holds)
    test(`held: ${name}`, async () => {
      const w = world();
      const p = leftover(w, "lhold");
      arrange(w, p);
      const before = filesOf(p);
      const r = await w.pass();
      assert.deepEqual(filesOf(p), before);
      assert.match(reasonOf(r, p), reason);
      assert.equal(w.ledger().length, 0);
    });

  test("held: a live process inside, with a quiet chat", async () => {
    const w = world();
    const p = leftover(w, "lproc");
    w.chats.push(quietChat(w, p, { archived: true }));
    const c = startIn(p);
    const before = filesOf(p);
    const r = await w.pass();
    assert.deepEqual(filesOf(p), before);
    assert.match(reasonOf(r, p), /process/);
    await stop(c);
    await w.pass();
    assert.equal(existsSync(p), false, "and it goes once the process has");
  });

  test("held: an open queue entry for its branch", async () => {
    const w = world();
    const b = finished(w, "lentry");
    git(w.fx.project, ["worktree", "remove", "--force", b.checkout]);
    mkdirSync(b.checkout);
    w.record(b.checkout, b.branch);
    w.entries.set(b.branch, { id: "mq_1", state: "checking" });
    const r = await w.pass();
    assert.ok(existsSync(b.checkout));
    assert.match(reasonOf(r, b.checkout), /queue entry/);
  });

  test("a live record in it naming a live process: not touched", async () => {
    const w = world();
    const c = startIn(w.fx.root);
    const p = leftover(w, "llive", { ".agent/sessions/live/s.json": JSON.stringify({ pid: c.pid }) });
    const before = filesOf(p);
    await w.pass();
    assert.deepEqual(filesOf(p), before);
  });

  test("a spec draft not proved landed is no throwaway", async () => {
    const w = world();
    const p = leftover(w, "ldraft", { ".sova/spec/drafts/x/draft.json": "{}\n", ".sova/spec/drafts/x/spec/manifest.json": "{}\n" });
    const before = filesOf(p);
    const r = await w.pass();
    assert.deepEqual(filesOf(p), before);
    assert.ok(!r.repos.some((x) => x.leftovers.includes(p)));
  });

  test("a file of no known kind is held, named in words", async () => {
    const w = world();
    const p = leftover(w, "lwhy", { "thesis.txt": "only here\n" });
    const r = await w.pass();
    assert.match(reasonOf(r, p), /thesis\.txt/);
    assert.equal(readFileSync(join(p, "thesis.txt"), "utf8"), "only here\n");
  });

  test("a recreated .agent alone in a folder a ledger entry names: it goes", async () => {
    const w = world();
    const b = finished(w, "lagent");
    assert.deepEqual(retiredPaths(await w.pass()), [b.checkout]);
    mkdirSync(join(b.checkout, ".agent/sessions"), { recursive: true });
    writeFileSync(join(b.checkout, ".agent/sessions/x.jsonl"), "{}\n");
    await w.pass();
    assert.equal(existsSync(b.checkout), false);
  });
});

// ---------------------------------------------------------------- locks and restarts

describe("two passes at once", () => {
  test("each tree goes once: one ledger line each, no second removal", async () => {
    const w = world();
    const bs = ["c1", "c2", "c3"].map((n) => finished(w, n));
    await Promise.all([w.pass(), w.pass(), w.pass()]);
    assert.deepEqual(w.ledger().map((e) => e.branch).sort(), bs.map((b) => b.branch).sort());
    assert.equal(w.writes.filter((x) => isRemove(x.args)).length, bs.length, "one removal per tree");
  });

  test("a pass and archive's removal at once: one removal, one ledger line", async () => {
    const w = world();
    const b = finished(w, "racing");
    await Promise.all([w.pass(), retireNow(w.fx.project, b.checkout, "x", w.deps)]);
    assert.equal(w.ledger().filter((e) => e.path === b.checkout).length, 1);
    assert.equal(w.writes.filter((x) => isRemove(x.args)).length, 1);
  });

  test("archive's removal while this process's pass holds the lock: it's told so, and the pass keeps the lock to the end", async () => {
    const w = world();
    const a = finished(w, "lockheld");
    const lock = join(git(w.fx.project, ["rev-parse", "--path-format=absolute", "--git-common-dir"]), "sova-retire.lock");
    let release = () => {};
    const held = new Promise<void>((done) => (release = done));
    let inRemove = false;
    const real = w.deps.gitRemove;
    w.deps.gitRemove = async (args, cwd) => {
      inRemove = true;
      await held;
      return real(args, cwd);
    };
    const pass = w.pass();
    await until(() => inRemove, "the pass to reach its removal");
    const other = finished(w, "lockother");
    const r = await retireNow(w.fx.project, other.checkout, "x", w.deps);
    assert.equal(r.state, "kept", JSON.stringify(r));
    assert.ok(existsSync(other.checkout));
    assert.ok(existsSync(lock), "being turned away didn't drop the pass's lock");
    release();
    await pass;
    assert.equal(existsSync(lock), false, "the pass dropped it when done");
  });

  test("a lock another live process holds: this pass does nothing to that repository", async () => {
    const w = world();
    const b = finished(w, "foreign");
    const c = startIn(w.fx.state);
    const lock = join(git(w.fx.project, ["rev-parse", "--path-format=absolute", "--git-common-dir"]), "sova-retire.lock");
    writeFileSync(lock, String(c.pid));
    const before = snapshot(w, b.checkout);
    await w.pass();
    assert.deepEqual(snapshot(w, b.checkout), before);
    await stop(c);
    assert.deepEqual(retiredPaths(await w.pass()), [b.checkout], "its owner died: the lock is taken over");
    assert.equal(existsSync(lock), false, "and dropped");
  });

  test("a lock holding rubbish keeps the repository held rather than guessing", async () => {
    const w = world();
    const b = finished(w, "rubbish");
    const lock = join(git(w.fx.project, ["rev-parse", "--path-format=absolute", "--git-common-dir"]), "sova-retire.lock");
    writeFileSync(lock, "not a pid");
    await w.pass();
    assert.ok(existsSync(b.checkout));
  });

  test("never more than 3 removals at a time", async () => {
    const w = world();
    for (const n of ["m1", "m2", "m3", "m4", "m5", "m6", "m7"]) finished(w, n);
    let flying = 0;
    let most = 0;
    const real = w.deps.gitRemove;
    // The first three removals wait, so a pool of one is caught, and a fourth running meanwhile is seen.
    let seen = 0;
    let openUp = () => {};
    const three = new Promise<void>((done) => (openUp = done));
    w.deps.gitRemove = async (args, cwd) => {
      most = Math.max(most, ++flying);
      if (++seen === 3) setTimeout(openUp, 1500); // long enough for a fourth to start, had the limit let it: the absence a limit promises.
      if (seen <= 3) await Promise.race([three, new Promise((r) => setTimeout(r, 15_000))]);
      const r = await real(args, cwd);
      flying--;
      return r;
    };
    await w.pass();
    assert.equal(w.ledger().length, 7);
    assert.ok(most <= 3, `${most} at once`);
    assert.ok(most > 1, "and they did overlap, so the count means something");
  });

  test("a held lock on the branch's ref: git refuses the delete, nothing's forced, a later pass finishes", async () => {
    const w = world();
    const b = finished(w, "reflock");
    const lock = join(git(w.fx.project, ["rev-parse", "--path-format=absolute", "--git-common-dir"]), "refs/heads", `${b.branch}.lock`);
    mkdirSync(dirname(lock), { recursive: true });
    writeFileSync(lock, "");
    await w.pass();
    assert.equal(git(w.fx.project, ["rev-parse", `refs/sova/retired/${b.commit}`]), b.commit);
    assert.ok(git(w.fx.project, ["branch", "--list", b.branch]).includes(b.branch), "git refused; it isn't forced");
    rmSync(lock);
    await w.pass();
    assert.equal(git(w.fx.project, ["branch", "--list", b.branch]), "", "the branch goes on a later pass, reading git again");
  });
});

describe("a restart in the middle of a pass", () => {
  /** A pass cut at one write, as a stop would, then a new pass with nothing remembered but the disk. */
  const cutAt = async (w: World, when: (args: readonly string[]) => boolean) => {
    const write = w.deps.gitWrite;
    const remove = w.deps.gitRemove;
    const cut = (real: Git): Git => async (args, cwd) => {
      if (when(args)) throw new Error("stopped");
      return real(args, cwd);
    };
    w.deps.gitWrite = cut(write);
    w.deps.gitRemove = cut(remove);
    await w.pass().catch(() => null);
    w.deps.gitWrite = write;
    w.deps.gitRemove = remove;
  };

  test("stopped before the folder went: the next pass retires it as any other", async () => {
    const w = world();
    const b = finished(w, "rs1");
    await cutAt(w, isRemove);
    assert.ok(existsSync(b.checkout));
    assert.deepEqual(retiredPaths(await w.pass()), [b.checkout]);
    assert.equal(git(w.fx.project, ["branch", "--list", b.branch]), "");
    assert.equal(w.ledger().filter((e) => e.path === b.checkout).length, 1);
  });

  test("stopped after the folder went, before the branch: the branch still goes, pinned, with one ledger line, and a chat can come back", async () => {
    const w = world();
    const b = finished(w, "rs2");
    await cutAt(w, (a) => !!deletesBranch(a));
    assert.equal(existsSync(b.checkout), false);
    await w.pass();
    assert.equal(git(w.fx.project, ["branch", "--list", b.branch]), "");
    assert.equal(git(w.fx.project, ["rev-parse", `refs/sova/retired/${b.commit}`]), b.commit);
    assert.equal(w.ledger().filter((e) => e.path === b.checkout).length, 1);
    assert.equal((await bringBack(w.deps, b.checkout)).state, "back");
  });

  test("a stale lock from the process that stopped doesn't stop the next pass", async () => {
    const w = world();
    const b = finished(w, "rs3");
    const dead = spawnSync("true").pid;
    writeFileSync(join(git(w.fx.project, ["rev-parse", "--path-format=absolute", "--git-common-dir"]), "sova-retire.lock"), String(dead));
    assert.deepEqual(retiredPaths(await w.pass()), [b.checkout]);
  });

  test("a saved list that's corrupt or lost loses nothing: the reading decides", async () => {
    const w = world();
    const b = finished(w, "rs4");
    const c = quietChat(w, b.checkout, { running: true });
    w.chats.push(c);
    await w.pass();
    assert.ok(existsSync(w.pendingPath), "the wait is reported to disk");
    assert.match(readFileSync(w.pendingPath, "utf8"), /running/);
    writeFileSync(w.pendingPath, "{not json");
    assert.deepEqual(retiredPaths(await w.pass()), []);
    rmSync(w.pendingPath);
    c.running = false;
    assert.deepEqual(retiredPaths(await w.pass()), [b.checkout]);
  });

  test("a saved list that names a branch with work never makes it go", async () => {
    const w = world();
    const b = w.fx.branch("rs5", { "w.txt": "w\n" });
    writeFileSync(w.pendingPath, JSON.stringify({ v: 1, repos: { x: { main: w.fx.project, held: [], waiting: [{ path: b.checkout, branch: b.branch, why: "waiting" }] } } }));
    assert.deepEqual(retiredPaths(await w.pass()), []);
    assert.ok(existsSync(b.checkout));
  });
});

// ---------------------------------------------------------------- a test copy's own folder

describe("a test copy stops itself when its folder disappears", () => {
  const fixture = join(import.meta.dirname, "own-folder-guard.integration.fixture.ts");
  const start = (checkout: string) => {
    const c = spawn(process.execPath, [fixture], { env: { ...process.env, PI_CODING_AGENT_DIR: join(checkout, ".agent") }, stdio: "ignore" });
    children.push(c);
    return c;
  };
  const exited = (c: ChildProcess) => until(() => c.exitCode !== null || c.signalCode !== null, "the copy to stop");

  test("deleted while it runs: it stops, and the folder stays gone", async () => {
    const w = world();
    const checkout = w.fx.worktreeOf("hermetic");
    git(w.fx.project, ["worktree", "add", "-q", "-b", "feat/hermetic", checkout, w.fx.target]);
    const c = start(checkout);
    await until(() => existsSync(join(checkout, ".agent/sessions/writer.jsonl")), "the writer writing");
    git(w.fx.project, ["worktree", "remove", "--force", "--force", checkout]);
    rmSync(checkout, { recursive: true, force: true });
    await exited(c);
    rmSync(checkout, { recursive: true, force: true });
    await new Promise((r) => setTimeout(r, 100)); // the writer wrote every 20 ms, so 100 ms holds several writes had it lived
    assert.equal(existsSync(checkout), false, "nothing refilled it");
  });

  test("the folder already gone when it starts: it stops without creating it", async () => {
    const w = world();
    const checkout = w.fx.worktreeOf("hermetic-gone");
    const c = start(checkout);
    await exited(c);
    assert.equal(existsSync(checkout), false);
  });

  test("the control: its folder there, it keeps running", async () => {
    const w = world();
    const checkout = w.fx.worktreeOf("hermetic-stays");
    git(w.fx.project, ["worktree", "add", "-q", "-b", "feat/hermetic-stays", checkout, w.fx.target]);
    const c = start(checkout);
    await until(() => existsSync(join(checkout, ".agent/sessions/writer.jsonl")), "the writer writing");
    await new Promise((r) => setTimeout(r, 1500)); // past the guard's 1 s check, so a guard that stops everything has shown itself
    assert.equal(c.exitCode, null);
    assert.equal(c.signalCode, null);
    await stop(c);
  });
});

// ---------------------------------------------------------------- the proof, each condition alone

// A partial delete reaches the proof with no list before it, so each of its conditions has to stand by itself: the pass
// above can't show that, because the candidates' own filter catches some of the same folders first.
describe("the leftover proof: each condition alone stops it", () => {
  function fixture() {
    const w = world();
    const loc = join(w.fx.parent, ".worktrees");
    const path = join(loc, "demo-proof");
    mkdirSync(join(path, "node_modules"), { recursive: true });
    writeFileSync(join(path, "node_modules/a.js"), "x\n");
    const input: LeftoverInput = {
      path,
      main: w.fx.project,
      recorded: true,
      branchFinished: async () => true,
      draftsUnproved: async () => [],
      processes: [],
      chats: [],
      now: 100 * MIN,
      alive: () => false,
      git: realGit,
    };
    return { w, loc, path, input };
  }

  test("the control: every proof holds", async () => {
    assert.equal(await leftoverRefusal(fixture().input), null);
  });
  test("no record", async () => {
    const { input } = fixture();
    assert.match((await leftoverRefusal({ ...input, recorded: false })) ?? "", /record/);
  });
  test("a symlink, even to a folder that would pass", async () => {
    const { input, loc, path } = fixture();
    const link = join(loc, "demo-link");
    symlinkSync(path, link);
    assert.match((await leftoverRefusal({ ...input, path: link })) ?? "", /symlink/);
  });
  test("a plain file", async () => {
    const { input, loc } = fixture();
    const file = join(loc, "demo-file");
    writeFileSync(file, "x");
    assert.match((await leftoverRefusal({ ...input, path: file })) ?? "", /folder/);
  });
  test("outside the location, and deeper inside it", async () => {
    const { w, input, path } = fixture();
    const out = join(w.fx.root, "demo-outside");
    mkdirSync(out);
    assert.match((await leftoverRefusal({ ...input, path: out })) ?? "", /location/);
    assert.match((await leftoverRefusal({ ...input, path: join(path, "node_modules") })) ?? "", /location/);
  });
  test("a .git folder, and a .git file pointing at a live admin folder", async () => {
    const { w, input, path } = fixture();
    git(path, ["init", "-q"]);
    assert.match((await leftoverRefusal(input)) ?? "", /\.git/);
    rmSync(join(path, ".git"), { recursive: true });
    const live = join(w.fx.root, "worktrees", "x");
    mkdirSync(live, { recursive: true });
    writeFileSync(join(path, ".git"), `gitdir: ${live}\n`);
    assert.match((await leftoverRefusal(input)) ?? "", /\.git/);
    writeFileSync(join(path, ".git"), `gitdir: ${join(w.fx.root, "worktrees", "gone")}\n`);
    assert.equal(await leftoverRefusal(input), null, "a pointer to an admin folder that's gone holds nothing: a partial delete leaves it");
  });
  test("git still lists it", async () => {
    const { w, input, loc } = fixture();
    const p = join(loc, "demo-listed");
    git(w.fx.project, ["worktree", "add", "-q", "-b", "feat/listed", p, w.fx.target]);
    rmSync(join(p, ".git"));
    assert.match((await leftoverRefusal({ ...input, path: p })) ?? "", /lists/);
  });
  test("its branch has something left, or asking throws", async () => {
    const { w, input } = fixture();
    git(w.fx.project, ["branch", "feat/some", w.fx.target]);
    assert.equal(await leftoverRefusal({ ...input, branch: "feat/some" }), null);
    assert.match((await leftoverRefusal({ ...input, branch: "feat/some", branchFinished: async () => false })) ?? "", /something to land/);
    assert.match((await leftoverRefusal({ ...input, branch: "feat/some", branchFinished: async () => { throw new Error("?"); } })) ?? "", /something to land/);
  });
  test("processes: unreadable, a cwd inside, an open file inside by another path to it", async () => {
    const { w, input, path } = fixture();
    assert.match((await leftoverRefusal({ ...input, processes: [{ pid: 0, command: "x", paths: [], unreadable: "can't read" }] })) ?? "", /can't read/);
    assert.match((await leftoverRefusal({ ...input, processes: [{ pid: 9, command: "sleep", paths: [join(path, "node_modules")] }] })) ?? "", /sleep/);
    const link = join(w.fx.root, "via");
    symlinkSync(path, link);
    assert.match((await leftoverRefusal({ ...input, processes: [{ pid: 9, command: "cat", paths: [join(link, "node_modules/a.js")] }] })) ?? "", /cat/);
    assert.equal(await leftoverRefusal({ ...input, processes: [{ pid: 9, command: "next", paths: [`${path}-er`] }] }), null, "a longer name next door isn't inside");
  });
  test("a live record under its .agent; a dead one is throwaway", async () => {
    const { input: base, path } = fixture();
    const input: LeftoverInput = { ...base, finished: { heldByRealChat: async () => false, recordingElsewhere: async () => false } };
    mkdirSync(join(path, ".agent/sessions/live"), { recursive: true });
    writeFileSync(join(path, ".agent/sessions/live/s.json"), JSON.stringify({ pid: 4242 }));
    assert.equal(await leftoverRefusal(input), null, "its process is gone");
    assert.match((await leftoverRefusal({ ...input, alive: () => true })) ?? "", /4242/);
  });
  test("a chat's folder inside: only one using it now refuses", async () => {
    const { input, path } = fixture();
    const quiet: LeftoverChat = { name: "c", cwd: join(path, "node_modules"), tracks: [], running: false, tui: false, workers: 0, sandbox: false, lastActiveAt: input.now - 10 * MIN };
    assert.equal(await leftoverRefusal({ ...input, chats: [quiet] }), null, "quiet for exactly 10 minutes: its next message brings the folder back");
    const refuses: [Partial<LeftoverChat>, RegExp][] = [
      [{ running: true }, /running/],
      [{ tui: true }, /TUI/],
      [{ workers: 1 }, /workers/],
      [{ lastActiveAt: input.now - 10 * MIN + 1 }, /10 minutes/],
      [{ cwd: null, tracks: [path], running: true }, /running/],
    ];
    for (const [over, why] of refuses) assert.match((await leftoverRefusal({ ...input, chats: [{ ...quiet, ...over }] })) ?? "", why);
    assert.equal(await leftoverRefusal({ ...input, chats: [{ ...quiet, cwd: `${path}-er`, running: true }] }), null, "a longer name next door isn't inside");
  });
  test("a draft not proved landed, or asking throws", async () => {
    const { input, path } = fixture();
    mkdirSync(join(path, ".sova/spec/drafts/x"), { recursive: true });
    writeFileSync(join(path, ".sova/spec/drafts/x/draft.json"), "{}\n");
    assert.equal(await leftoverRefusal(input), null, "proved: it goes with the folder");
    assert.match((await leftoverRefusal({ ...input, draftsUnproved: async () => ["x"] })) ?? "", /draft/);
    assert.match((await leftoverRefusal({ ...input, draftsUnproved: async () => { throw new Error("?"); } })) ?? "", /draft/);
  });
  test("a file git doesn't have, by content", async () => {
    const { input, path } = fixture();
    writeFileSync(join(path, "README.md"), "# demo\n");
    assert.equal(await leftoverRefusal(input), null, "a copy of what git has");
    writeFileSync(join(path, "README.md"), "# demo, edited\n");
    assert.match((await leftoverRefusal(input)) ?? "", /README\.md/);
  });
  test("a symlink inside isn't followed for its content, and doesn't count as the folder's", async () => {
    const { w, input, path } = fixture();
    const outside = join(w.fx.root, "outside.txt");
    writeFileSync(outside, "only out here\n");
    symlinkSync(outside, join(path, "pointer"));
    assert.equal(await leftoverRefusal(input), null);
  });
});

describe("who can be a leftover: found from records and the ledger, and only those", () => {
  const repoOf = async (w: World) => (await classifyRepo(w.fx.project, { git: execGit, only: [] }))!;
  const rec = (w: World, path: string, base = git(w.fx.project, ["rev-list", "--max-parents=0", w.fx.target])): TreeRecord => ({ path, branch: "feat/x", base, session: "s" });

  test("a record inside the location: yes; outside, deeper, itself, or one with another repository's base: no", async () => {
    const w = world();
    const loc = join(w.fx.parent, ".worktrees");
    const inside = join(loc, "demo-in");
    const deep = join(inside, "sub");
    const outside = join(w.fx.root, "demo-out");
    const foreign = join(loc, "other-in");
    for (const p of [deep, outside, foreign]) mkdirSync(p, { recursive: true });
    const found = await leftoverCandidates(w.deps, await repoOf(w), [rec(w, inside), rec(w, deep), rec(w, outside), rec(w, loc), rec(w, foreign, "1".repeat(40))]);
    assert.deepEqual(found.map((x) => x.path), [inside]);
  });
  test("a folder in the location on no record: no, however finished it looks", async () => {
    const w = world();
    mkdirSync(join(w.fx.parent, ".worktrees", "demo-none", "node_modules"), { recursive: true });
    assert.deepEqual(await leftoverCandidates(w.deps, await repoOf(w), []), []);
  });
  test("a folder git lists: no", async () => {
    const w = world();
    const b = w.fx.branch("listed", { "l.txt": "l\n" });
    assert.deepEqual(await leftoverCandidates(w.deps, await repoOf(w), [rec(w, b.checkout)]), []);
  });
  test("a ledger entry of this repository names it: yes; of another: no", async () => {
    const w = world();
    const repo = await repoOf(w);
    const p = join(w.fx.parent, ".worktrees", "demo-led");
    const q = join(w.fx.parent, ".worktrees", "demo-other");
    mkdirSync(p, { recursive: true });
    mkdirSync(q, { recursive: true });
    const entry = (path: string, commonDir: string): RemovedWorktree => ({ v: 1, path, branch: "feat/x", commonDir, tip: "a".repeat(40), merged: "ancestor", branchDeleted: true, at: 1 });
    w.deps.appendLedger([entry(p, repo.commonDir), entry(q, "/somewhere/else/.git")]);
    assert.deepEqual((await leftoverCandidates(w.deps, repo, [])).map((x) => x.path), [p]);
  });
});

// ---------------------------------------------------------------- killed in the middle

describe("a process killed in the middle of a pass, for real", () => {
  const child = join(import.meta.dirname, "worktree-retire-kill.integration.fixture.ts");
  for (const at of ["after-pin", "before-remove", "after-remove", "before-branch-delete"]) {
    test(`SIGKILL ${at}: nothing is lost, the lock doesn't stick, and the next pass finishes with one ledger line`, async () => {
      const w = world();
      const b = finished(w, "killed");
      const c = spawn(process.execPath, [child, w.fx.project, w.fx.target, w.fx.state, at], { stdio: "ignore" });
      children.push(c);
      await until(() => c.exitCode !== null || c.signalCode !== null, "the child to stop");
      assert.equal(c.signalCode, "SIGKILL", "it died where the test said, not by finishing");
      assert.equal(git(w.fx.project, ["cat-file", "-t", b.commit]), "commit");
      w.now.t += 2 * MIN;
      await w.pass();
      assert.equal(existsSync(b.checkout), false, "the folder went");
      assert.equal(git(w.fx.project, ["branch", "--list", b.branch]), "", "and the branch");
      assert.equal(git(w.fx.project, ["rev-parse", `refs/sova/retired/${b.commit}`]), b.commit, "pinned");
      assert.equal(w.ledger().filter((e) => e.path === b.checkout).length, 1, "one line");
      assert.equal((await bringBack(w.deps, b.checkout)).state, "back", "and a chat can still come back");
    });
  }
});

// ---------------------------------------------------------------- the operator's two decisions

describe("sova_archive with worktrees: remove, on a test copy of Sova", () => {
  // The runner names its whole throwaway home as test data, and each fixture lives in it. A hermetic server's real
  // worktrees don't, so this says "this repository is outside" the only way it can be true here.
  const named = { home: process.env.SOVA_TEST_HOME, data: process.env.SOVA_TEST_DATA };
  before(() => {
    delete process.env.SOVA_TEST_HOME;
    delete process.env.SOVA_TEST_DATA;
    assert.equal(retirementAllowed().on, false, "still a test copy with those gone");
  });
  after(() => {
    if (named.home !== undefined) process.env.SOVA_TEST_HOME = named.home;
    if (named.data !== undefined) process.env.SOVA_TEST_DATA = named.data;
  });

  /** The real tool, the real refusal, the real removal: this test process is a test copy, as a hermetic server is. */
  function archiveTool(w: World, session: { id: string; cwd: string }, trees: { path: string; branch: string }[]) {
    const path = join(w.fx.state, `${session.id}.jsonl`);
    const base = git(w.fx.project, ["rev-list", "--max-parents=0", w.fx.target]);
    const entries = [{ type: "custom", customType: "worktrees", data: { version: 1, trees: trees.map((t) => ({ ...t, base, baseBranch: w.fx.target, status: "active", session: session.id, how: "created", at: 1 })) } }];
    writeFileSync(path, [{ type: "session", version: 3, id: session.id, timestamp: "", cwd: session.cwd }, ...entries].map((e) => JSON.stringify(e)).join("\n") + "\n");
    const summary = { id: session.id, path, title: "One", cwd: session.cwd, busy: false, live: null } as unknown as SessionSummary;
    configureCleanup({ summary: async () => summary, sessionFiles: async () => [path], readBranch: async () => entries });
    const archived: string[] = [];
    const host = {
      request: async (_path: string, init?: RequestInit) => {
        archived.push(String(JSON.parse(String(init?.body)).path));
        return Response.json({ ok: true });
      },
      overseerId: () => "ov",
      confirmed: () => null,
      caps: () => DEFAULT_CAPS,
      session: async (ref: string) => (ref === session.id ? summary : null),
      attended: () => true,
      worktrees: archiveWorktrees(async () => entries),
    } as unknown as OverseerToolHost;
    const tool = overseerTools(host, new TurnLimits()).find((t) => t.name === "sova_archive")!;
    const call = () => tool.execute("tc", { sessions: [session.id], worktrees: "remove" }, undefined, undefined, undefined as never).then((r) => (r.content[0] as { text: string }).text, (e: Error) => `ERROR: ${e.message}`);
    return { call, archived, path };
  }

  test("a finished worktree in a repository outside its test data: kept, said so, and the session still archives", async () => {
    const w = world();
    const b = finished(w, "outside");
    const t = archiveTool(w, { id: "s1", cwd: w.fx.project }, [{ path: b.checkout, branch: b.branch }]);
    const before = snapshot(w, b.checkout);
    const out = await t.call();
    assert.deepEqual(t.archived, [t.path], "the session is archived");
    assert.match(out, /archived/);
    assert.match(out, /kept, this is a test copy of Sova/);
    assert.ok(out.includes(b.checkout), "it names the worktree");
    assert.deepEqual(snapshot(w, b.checkout), before, "nothing of the worktree or its branch moved");
  });

  test("the same with uncommitted work in it: the kept worktree can't stop the archive, and the work stays", async () => {
    const w = world();
    const b = finished(w, "outside-dirty");
    writeFileSync(join(b.checkout, "wip.txt"), "only here\n");
    const t = archiveTool(w, { id: "s2", cwd: w.fx.project }, [{ path: b.checkout, branch: b.branch }]);
    const out = await t.call();
    assert.deepEqual(t.archived, [t.path]);
    assert.match(out, /kept, this is a test copy of Sova/);
    assert.equal(readFileSync(join(b.checkout, "wip.txt"), "utf8"), "only here\n");
  });

  test("a worktree whose folder is in its test data but whose repository isn't: kept", async () => {
    const w = world();
    const b = finished(w, "half-outside");
    const t = archiveTool(w, { id: "s3", cwd: w.fx.project }, [{ path: b.checkout, branch: b.branch }]);
    process.env.SOVA_TEST_DATA = b.checkout;
    try {
      assert.match(await t.call(), /kept, this is a test copy of Sova/);
      assert.ok(existsSync(b.checkout));
    } finally {
      delete process.env.SOVA_TEST_DATA;
    }
  });

  test("the control: folder and repository both in its test data, it does remove", async () => {
    const w = world();
    const b = finished(w, "inside");
    const t = archiveTool(w, { id: "s4", cwd: w.fx.project }, [{ path: b.checkout, branch: b.branch }]);
    process.env.SOVA_TEST_DATA = w.fx.root;
    try {
      const out = await t.call();
      assert.match(out, /removed/, out);
      assert.equal(existsSync(b.checkout), false);
    } finally {
      delete process.env.SOVA_TEST_DATA;
    }
  });
});

describe("an install on a PI_CODING_AGENT_DIR of its own", () => {
  /** A place that is no temp dir, no checkout and no `~/.pi/agent`, read with no test signal: what such an install sees. */
  const asInstall = (w: World) => retirementAllowed({}, { agentDir: join(w.fx.root, "srv", "agent"), home: join(w.fx.root, "home"), tmp: join(w.fx.root, "os-tmp"), codeRoot: join(w.fx.root, "installed") });

  test("retirement stays off and touches nothing, and it says so for this install", async () => {
    const w = world();
    const gate = asInstall(w);
    assert.equal(gate.on, false);
    assert.equal(!gate.on && gate.offFor, "install");
    const b = finished(w, "installcase");
    w.deps.allowed = () => gate;
    const before = snapshot(w, b.checkout);
    const r = await w.pass();
    assert.match(r.off ?? "", /off for this install/i);
    assert.deepEqual(snapshot(w, b.checkout), before);
    assert.deepEqual(w.writes, []);
    const view = retirementViewOf(w.fx.project, { gate, ledger: [], pending: { v: 1, repos: {} } as never });
    assert.match(view.off ?? "", /off for this install/i, "the status says so");
    assert.equal(view.offFor, "install");
  });

  test("its service never starts: no wake-up runs a pass, no lock is taken", async () => {
    const w = world();
    const b = finished(w, "installservice");
    w.deps.allowed = () => asInstall(w);
    let asked = 0;
    const real = w.deps.classify;
    w.deps.classify = (root, only) => {
      asked++;
      return real(root, only);
    };
    const lockFile = join(w.fx.state, "machine.lock");
    const service = startWorktreeRetirer({ deps: w.deps, startDelayMs: 0, lockFile });
    assert.match(service.off ?? "", /off for this install/i);
    service.wake("a landing");
    await new Promise((r) => setTimeout(r, 50)); // past the 0 ms start delay a running service would have used
    service.stop();
    assert.equal(asked, 0);
    assert.equal(existsSync(lockFile), false);
    assert.ok(existsSync(b.checkout));
  });

  test("per-row removal still works there: a project page's Remove Worktree isn't the service", async () => {
    const w = world();
    const b = finished(w, "installrow");
    w.deps.allowed = () => asInstall(w);
    await removeWorktree({ path: b.checkout, branch: b.branch, base: git(w.fx.project, ["rev-list", "--max-parents=0", w.fx.target]), target: w.fx.target }, w.fx.project);
    assert.equal(existsSync(b.checkout), false);
    assert.equal(git(w.fx.project, ["rev-parse", `refs/sova/retired/${b.commit}`]), b.commit, "pinned, as any removal is");
    // Its refusal holds there too.
    const c = finished(w, "installrow2");
    writeFileSync(join(c.checkout, "wip.txt"), "only here\n");
    await assert.rejects(removeWorktree({ path: c.checkout, branch: c.branch, base: b.commit, target: w.fx.target }, w.fx.project), /uncommitted/);
    assert.ok(existsSync(join(c.checkout, "wip.txt")));
  });
});

// ---------------------------------------------------------------- Remove on a Worktrees row

describe("Remove on a Worktrees row", () => {
  const facts = (w: World, agentDir: string) => ({ agentDir, home: join(w.fx.root, "home"), tmp: join(w.fx.root, "os-tmp"), codeRoot: join(w.fx.root, "installed") });
  const INSTALL = (w: World) => retirementAllowed({}, facts(w, join(w.fx.root, "srv", "agent")));

  for (const hold of HOLDS) {
    test(`on an install, ${hold.name} still holds, nothing touched, and the reason clearing lets it go`, async () => {
      const w = world();
      const b = finished(w, "rowheld");
      const clear = await hold.make(w, b);
      const before = snapshot(w, b.checkout);
      const r = await removeFinished(b.checkout, w.deps, INSTALL(w));
      assert.equal(r.ok, false, JSON.stringify(r));
      assert.match(!r.ok ? r.error : "", /Nothing was removed/);
      assert.match(!r.ok ? r.error : "", hold.says);
      assert.deepEqual(snapshot(w, b.checkout), before);
      await clear();
      const again = await removeFinished(b.checkout, w.deps, INSTALL(w));
      assert.equal(again.ok, true, JSON.stringify(again));
      assert.equal(existsSync(b.checkout), false);
    });
  }

  test("on an install, a tree with something left is refused: a real commit, an unproved draft, a merge of an unlanded branch", async () => {
    const w = world();
    await w.fx.withSpec();
    const work = w.fx.branch("rowwork", { "w.txt": "w\n" });
    const drafted = finished(w, "rowdraft");
    w.fx.draft(drafted.checkout, "rowdraft");
    const other = w.fx.branch("rowunlanded", { "u.txt": "u\n" });
    const taker = finished(w, "rowtaker");
    git(taker.checkout, ["merge", "-q", "--no-ff", "--no-edit", other.branch]);
    for (const b of [work, drafted, taker]) {
      const before = snapshot(w, b.checkout);
      const r = await removeFinished(b.checkout, w.deps, INSTALL(w));
      assert.equal(r.ok, false, `${b.branch}: ${JSON.stringify(r)}`);
      assert.deepEqual(snapshot(w, b.checkout), before, b.branch);
    }
  });

  test("on an install, what isn't a worktree of the repository is refused: the main checkout, a folder inside a tree, a link to one, a way round by .., a leftover, nowhere", async () => {
    const w = world();
    const b = finished(w, "rowpaths");
    const link = join(w.fx.parent, ".worktrees", "demo-rowlink");
    symlinkSync(b.checkout, link);
    const stray = join(w.fx.parent, ".worktrees", "demo-stray");
    mkdirSync(stray);
    writeFileSync(join(stray, "notes.md"), "only here\n");
    const before = snapshot(w, b.checkout);
    const main = filesOf(w.fx.project);
    for (const path of [w.fx.project, join(b.checkout, "node_modules"), link, `${b.checkout}/../demo-rowpaths`, stray, join(w.fx.root, "nowhere"), "/", w.fx.parent]) {
      const r = await removeFinished(path, w.deps, INSTALL(w));
      assert.equal(r.ok, false, `${path}: ${JSON.stringify(r)}`);
    }
    assert.deepEqual(snapshot(w, b.checkout), before);
    assert.deepEqual(filesOf(w.fx.project), main);
    assert.equal(readFileSync(join(stray, "notes.md"), "utf8"), "only here\n");
  });

  test("the real install, a test server and SOVA_RETIRE=off each refuse, with nothing read that could act", async () => {
    const w = world();
    const b = finished(w, "rowgates");
    const real = retirementAllowed({}, { agentDir: join(w.fx.root, "home", ".pi", "agent"), home: join(w.fx.root, "home"), tmp: join(w.fx.root, "os-tmp"), codeRoot: join(w.fx.root, "installed") });
    assert.equal(real.on, true, "the control: this really reads as the real install");
    const off = retirementAllowed({ SOVA_RETIRE: "off" }, facts(w, join(w.fx.root, "home", ".pi", "agent")));
    const test_ = retirementAllowed({ SOVA_TEST_HOME: w.fx.root }, facts(w, join(w.fx.root, "srv", "agent")));
    const before = snapshot(w, b.checkout);
    for (const gate of [real, off, test_]) {
      const r = await removeFinished(b.checkout, w.deps, gate);
      assert.equal(r.ok, false);
      assert.deepEqual(snapshot(w, b.checkout), before);
    }
    assert.deepEqual(w.writes, []);
  });

  test("the route on a real test server: 409, and a finished worktree of a repository outside it stays; bad bodies are 400", { timeout: 120_000 }, async () => {
    const w = world();
    const b = finished(w, "rowroute");
    const before = snapshot(w, b.checkout);
    const server = await startHermeticServer();
    try {
      const post = (body: unknown) => fetch(`${server.base}/api/worktrees/remove`, { method: "POST", headers: { "content-type": "application/json", "x-sova-token": server.token }, body: JSON.stringify(body) });
      const res = await post({ path: b.checkout });
      assert.equal(res.status, 409, await res.clone().text());
      assert.match(((await res.json()) as { error: string }).error, /Nothing was removed/);
      assert.deepEqual(snapshot(w, b.checkout), before);
      assert.equal((await post({ path: "relative/path" })).status, 400);
      assert.equal((await post({ path: 7 })).status, 400);
      assert.equal((await post({})).status, 400);
      assert.deepEqual(snapshot(w, b.checkout), before);
    } finally {
      await server.stop();
    }
  });
});
