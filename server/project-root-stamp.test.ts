// projectOf keeps its answer while the folders it rests on stand (idle CPU a8): each case is a move it must see (Git
// asked again, with the new answer) or a stand-still it must not pay for (no Git at all).
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { clearProjectCache, projectOf, projectRootWork } from "./project-root";

const env = { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" };
const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, env, stdio: "ignore" });

test("projectOf: past its brief bound, an unmoved folder asks no Git; a new nested repository, a linked worktree's move or a folder going asks again", async () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "sova-project-root-")));
  try {
    const main = join(root, "repo");
    const sub = join(main, "src", "deep");
    mkdirSync(sub, { recursive: true });
    git(main, "init", "-q", "-b", "master");
    writeFileSync(join(main, "a.txt"), "a\n");
    git(main, "add", "-A");
    git(main, "commit", "-q", "-m", "one");
    const wt = join(root, "wt");
    git(main, "worktree", "add", "-q", "-b", "feat/x", wt);
    clearProjectCache();
    let now = 0;
    const of = async (p: string) => projectOf(p, { now: () => now });
    const asks = async (p: string, expectAsk: boolean, what: string) => {
      const before = projectRootWork.finds;
      now += 60_000;
      const r = await of(p);
      assert.equal(projectRootWork.finds - before, expectAsk ? 1 : 0, what);
      return r;
    };
    for (const p of [sub, wt, root]) await of(p);
    for (let i = 0; i < 5; i++) {
      assert.deepEqual(await asks(sub, false, "a folder in a checkout, unmoved"), { state: "ok", root: main, name: "repo", git: true });
      assert.equal((await asks(wt, false, "a linked worktree, unmoved")).state, "ok");
      assert.deepEqual(await asks(root, false, "a plain folder, unmoved"), { state: "ok", root, name: root.split("/").pop(), git: false });
    }
    // Files written in the folders move nothing it rests on.
    writeFileSync(join(sub, "b.txt"), "b\n");
    writeFileSync(join(wt, "c.txt"), "c\n");
    await asks(sub, false, "a file written: no Git");
    await asks(wt, false, "a file written in a worktree: no Git");
    // A repository made between the folder and its checkout's top: its own project now.
    git(join(main, "src"), "init", "-q", "-b", "master");
    assert.deepEqual(await asks(sub, true, "a nested repository asks again"), { state: "ok", root: join(main, "src"), name: "src", git: true });
    // A plain folder that becomes a repository.
    git(root, "init", "-q", "-b", "master");
    assert.equal((await asks(root, true, "a plain folder made a repository")).state, "ok");
    // A folder that goes.
    rmSync(sub, { recursive: true, force: true });
    assert.equal((await asks(sub, true, "a folder gone asks again")).state, "missing");
    await asks(sub, false, "and then stands");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("projectOf: an answer Git didn't give (a timeout, a failed spawn) never stands on the stamp; Git's own 'not a repository' does", async () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "sova-project-root-")));
  try {
    const main = join(root, "repo");
    mkdirSync(main);
    git(main, "init", "-q", "-b", "master");
    const plain = join(root, "plain");
    mkdirSync(plain);
    clearProjectCache();
    let now = 0;
    let failNext = true;
    let calls = 0;
    const real = (args: string[], cwd: string) =>
      new Promise<{ code: number; stdout: string; stderr: string }>((done) => {
        try {
          done({ code: 0, stdout: execFileSync("git", args, { cwd, env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }), stderr: "" });
        } catch (err) {
          const e = err as { status?: number; stderr?: string };
          done({ code: e.status ?? -1, stdout: "", stderr: String(e.stderr ?? "") });
        }
      });
    const flaky = (args: string[], cwd: string) => {
      calls++;
      if (failNext) {
        failNext = false;
        return Promise.resolve({ code: -1, stdout: "", stderr: "" }); // timed out
      }
      return real(args, cwd);
    };
    const of = (p: string) => projectOf(p, { now: () => now, git: flaky });
    assert.deepEqual(await of(main), { state: "ok", root: main, name: "repo", git: false }, "the timeout's answer, for now");
    now += 60_000;
    const again = await of(main);
    assert.deepEqual(again, { state: "ok", root: main, name: "repo", git: true }, "past the bound, Git is asked again: not kept on the stamp");
    const n = calls;
    now += 60_000;
    await of(main);
    assert.equal(calls, n, "Git's own answer stands on the stamp");
    // Git's own "not a git repository" stands too (the folder sits outside every repository: the scratch dir).
    await of(plain);
    const m = calls;
    now += 60_000;
    assert.equal(((await of(plain)) as { git: boolean }).git, false);
    assert.equal(calls, m, "a definitive 'not a repository' stands");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("projectOf: a Git runner that fails rejects the call alone (no unhandled rejection) and is asked again next time", async () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "sova-project-root-")));
  const unhandled: unknown[] = [];
  const seen = (err: unknown) => void unhandled.push(err);
  process.on("unhandledRejection", seen);
  try {
    clearProjectCache();
    let asked = 0;
    const failing = async () => {
      asked++;
      throw new Error("spawn failed");
    };
    await assert.rejects(projectOf(root, { git: failing }), /spawn failed/);
    await new Promise((res) => setImmediate(res)); // an unhandled rejection is reported once the microtasks drain
    assert.deepEqual(unhandled, [], "no derived promise left rejecting unhandled");
    await assert.rejects(projectOf(root, { git: failing }), /spawn failed/);
    assert.equal(asked, 2, "a failed read is never kept");
  } finally {
    process.off("unhandledRejection", seen);
    rmSync(root, { recursive: true, force: true });
  }
});
