// Run: pnpm test:int -- server/spec-open-lists.integration.test.ts. In real repositories: the lists of a branch the user
// approved for landing stay as they are while that approval stands, asked at the moment of writing.
import { dropScratchAgentDir } from "./testing/scratch-agent-dir";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import { registerQueueReading } from "./nothing-left";
import { type OpenLists, readOpenLists, writeOpenLists } from "./spec-open-lists";
import { scratchRoot } from "./test-scratch";

after(dropScratchAgentDir);
const ID = "§a/top", F = "find_00000000-0000-4000-8000-000000000001";

test("a draft of an approved branch isn't written, in a worktree or the main checkout, until the approval ends", async () => {
  const main = realpathSync(scratchRoot("spec-open-approved-")), git = (cwd: string, ...a: string[]) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", "-C", cwd, ...a], { encoding: "utf8" });
  git(main, "init", "-q", "-b", "main"); git(main, "commit", "-q", "--allow-empty", "-m", "base");
  const tree = join(main, "trees/one"), sub = join(tree, "packages/app");
  git(main, "worktree", "add", "-q", tree, "-b", "feat/one");
  for (const root of [main, tree, sub]) for (const side of ["base", "spec"]) for (const [rel, text] of [["manifest.json", JSON.stringify({ formatVersion: 1, claims: { [ID]: { kind: "behavior" } } })], ["claims/a/top.md", `# ${ID}\n\nTop.\n`]] as const) {
    const file = join(root, ".sova/spec/drafts/work", side, rel);
    mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, text);
  }
  let approved: string[] = [], asked = 0;
  const undo = registerQueueReading(main, { landings: () => ({ pins: [], landed: [] }), approvedAt: () => false, stands: b => (asked++, approved.includes(b)) });
  const write = async (root: string, on = true) => { const r = await writeOpenLists(root, "work", (): OpenLists => (on ? { [ID]: [F] } : {})); return "refused" in r ? r.refused : "written"; };
  const has = (root: string) => { const r = readOpenLists(root, "work"); return "why" in r ? r.why : Object.keys(r.now).length; };
  approved = ["feat/one"];
  assert.match(await write(tree), /^feat\/one is approved for landing, so its drafts stay as they are\./);
  assert.match(await write(sub), /^feat\/one is approved/, "a project in a folder below it too");
  assert.deepEqual([has(tree), has(sub)], [0, 0]);
  assert.equal(await write(main), "written", "another branch's approval holds nothing here");
  approved = ["main"];
  assert.match(await write(main, false), /^main is approved/);
  approved = [];
  assert.deepEqual([await write(tree), await write(sub), has(tree), has(sub), asked], ["written", "written", 1, 1, 6]);
  // Approved while the writer waited for the drafts: what counts is the moment it writes.
  approved = [];
  const late = writeOpenLists(tree, "work", () => ({}));
  approved = ["feat/one"];
  assert.ok("refused" in await late);
  undo();
  assert.equal(await write(tree, false), "written", "a project with no queue has no approval");
});
