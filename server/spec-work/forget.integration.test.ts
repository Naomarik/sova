// The record of work in a worktree of its own, once Sova removed that worktree: in real repositories, by the one removal step.
import { dropScratchAgentDir, scratchAgentDir } from "../testing/scratch-agent-dir";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";
import { scratchRoot } from "../test-scratch";
import { longGit, removeTree } from "../worktree-remove";
import { forget } from "./index";
import { review } from "./tool";
import { Hands, Shop } from "./work.test.helper";

after(() => dropScratchAgentDir());
let n = 0;
/** Work on record in a worktree, its chat deleted, and another chat there. */
async function work() {
  const main = join(scratchRoot("forget-"), "shop"), root = join(main, "../trees/one"), git = (...a: string[]) => execFileSync("git", ["-c", "user.name=f", "-c", "user.email=f@example.invalid", ...a], { cwd: main, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  mkdirSync(main, { recursive: true });
  git("init", "-q", "-b", "main"); writeFileSync(join(main, ".gitignore"), ".sova/\nsrc/\n"); git("add", ".gitignore"); git("commit", "-qm", "one");
  const adds = () => git("worktree", "add", "-q", root, "-B", "feat/one");
  adds();
  const s = new Shop(["total"], { draft: "mine", root, work: `wk_${++n}0000000` });
  await new Hands(s.chat(`f${n}`), review).call({ op: "plan" });
  for (const dir of [join(scratchAgentDir, "sessions/--shop--"), process.env.SOVA_CHAT_HOMES!]) mkdirSync(dir, { recursive: true });
  writeFileSync(join(scratchAgentDir, "sessions/--shop--/2027-01-01T08-00-00-000Z_another.jsonl"), "{}\n");
  return { s, main, root, git, adds, removes: () => removeTree({ path: root, main, git: longGit }) };
}

test("a worktree Sova removed takes its work's record with it, but only while its project is there", async () => {
  const w = await work();
  assert.deepEqual(await forget(), [], "the draft is there");
  assert.deepEqual(await w.removes(), { state: "removed" });
  renameSync(w.main, `${w.main}.away`);
  assert.deepEqual(await forget(), [], "its project is away");
  mkdirSync(w.main);
  assert.deepEqual(await forget(), [], "an empty folder where its project was");
  writeFileSync(join(w.main, "notes.txt"), "x");
  assert.deepEqual(await forget(), [], "something else where its project was");
  rmSync(w.main, { recursive: true });
  renameSync(`${w.main}.away`, w.main);
  assert.deepEqual(await forget(), [w.s.work]);
});

test("a worktree that only isn't there keeps the record: gone by other hands, moved, or brought back after Sova removed it and away since", async () => {
  const gone = await work(), moved = await work(), back = await work();
  rmSync(gone.root, { recursive: true });
  assert.deepEqual(await forget(), [], "deleted by hand, git lists it still");
  gone.git("worktree", "prune");
  moved.git("worktree", "move", moved.root, `${moved.root}-moved`);
  await back.removes();
  back.adds();
  renameSync(back.root, `${back.root}.away`);
  assert.deepEqual(await forget(), []);
  renameSync(`${back.root}.away`, back.root);
  assert.deepEqual(await forget(), [], "there, and with no folder for drafts");
  assert.deepEqual(await back.removes(), { state: "removed" });
  assert.deepEqual(await forget(), [back.s.work]);
});

test("taken off git's list while its folder was away already: nobody saw it go", async () => {
  const w = await work();
  renameSync(w.root, `${w.root}.away`);
  assert.deepEqual(await w.removes(), { state: "removed" });
  assert.deepEqual(await forget(), []);
});

test("a removal that didn't happen says nothing", async () => {
  const w = await work();
  writeFileSync(join(w.root, "mine.txt"), "x");
  assert.equal((await w.removes()).state, "refused");
  renameSync(w.root, `${w.root}.away`);
  assert.deepEqual(await forget(), []);
});
