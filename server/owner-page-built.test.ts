// Run: pnpm exec tsx --test server/owner-page-built.test.ts. The owner page's "What's been built"
// (§app.owner-page/content) reads a build's merged state from git, as the project page does: a
// branch merged once and given new commits since is in progress, not finished, whatever
// the build's statechart recorded. A throwaway PI_CODING_AGENT_DIR, workspace and git repo in the OS temp
// dir, deleted after; no model is called.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import type { OwnerHome } from "../shared/owner";

const root = realpathSync(mkdtempSync(join(tmpdir(), "sova-owner-built-")));
process.env.PI_CODING_AGENT_DIR = join(root, "agent");
mkdirSync(join(root, "agent", "sessions"), { recursive: true });
after(() => rmSync(root, { recursive: true, force: true }));

const orgs = await import("./orgs");
const owner = await import("./owner");
const owner_page = await import("./owner-page");
const { ownerView } = owner_page;
const { seedBuild } = await import("./org-test-fixtures");

const repo = join(root, "repo");
mkdirSync(repo);
const git = (...args: string[]) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.test", "-c", "commit.gpgsign=false", ...args], { cwd: repo, encoding: "utf8" }).trim();
git("init", "-q", "-b", "main");
writeFileSync(join(repo, "a.txt"), "a\n");
git("add", "a.txt");
git("commit", "-q", "-m", "a");
const base = git("rev-parse", "HEAD");
// sova/again: merged into main, then a new commit; sova/done: merged and left alone.
for (const b of ["again", "done"]) {
  git("checkout", "-q", "-b", `sova/${b}`, base);
  writeFileSync(join(repo, `${b}.txt`), "1\n");
  git("add", `${b}.txt`);
  git("commit", "-q", "-m", b);
  git("checkout", "-q", "main");
  git("merge", "-q", "--no-ff", "-m", `merge ${b}`, `sova/${b}`);
}
git("checkout", "-q", "sova/again");
writeFileSync(join(repo, "again.txt"), "2\n");
git("commit", "-q", "-am", "again 2");
git("checkout", "-q", "main");

const org = await orgs.createOrg({ name: "Builds Co", dir: join(root, "ws") });
const p = await orgs.addProject(org.id, { name: "Shop", root: repo });
const kim = await orgs.addPerson(org.id, { name: "Kim Lee", role: "Coach" });
owner.setOwner(org.id, kim.id);
const tree = (b: string) => ({ path: join(root, `gone-${b}`), branch: `sova/${b}`, base, target: "main" });
for (const b of ["again", "done"]) await seedBuild(org.id, p.id, { sessionId: `c-${b}`, kind: "coding", createdAt: "2026-09-22T00:00:00.000Z", worktree: tree(b), merged: { commit: "def", at: "2026-09-23T00:00:00.000Z" } });

test("a merged branch with new commits is in progress, not finished; git decides over the record", async () => {
  const home = (await ownerView(org.id)) as OwnerHome;
  const shop = home.projects.find((x) => x.name === "Shop")!;
  assert.deepEqual([shop.finished, shop.inProgress], [1, 1]);
});

test("a read git fails at stands for the same minute as any other, and no longer: git runs once in it", async () => {
  const bin = join(root, "bin");
  mkdirSync(bin);
  const real = process.env.PATH!.split(":").map((d) => join(d, "git")).find((f) => existsSync(f))!;
  const fails = (bad: boolean) => writeFileSync(join(bin, "git"), `#!/bin/sh\necho >> '${root}/runs'\n${bad ? 'case "$*" in *--is-ancestor*) exit 128;; esac\n' : ""}exec '${real}' "$@"\n`, { mode: 0o755 });
  const runs = () => (existsSync(join(root, "runs")) ? readFileSync(join(root, "runs"), "utf8").length : 0);
  const PATH = process.env.PATH;
  const at = Date.now() + 3_600_000;
  const counts = async (now: number) => (({ finished, inProgress }) => [finished, inProgress])((await owner_page.ownerHome(org.id, now)).projects.find((x) => x.name === "Shop")!);
  git("commit", "-q", "--allow-empty", "-m", "the target moves"); // no reading kept from before answers
  try {
    fails(true);
    process.env.PATH = `${bin}:${PATH}`;
    assert.deepEqual(await counts(at), [0, 2], "git can't say merged, and the record isn't taken for it");
    const first = runs();
    assert.ok(first > 0);
    await counts(at + 1000);
    fails(false);
    assert.deepEqual(await counts(at + 60_000), [0, 2]);
    assert.equal(runs(), first, "not once more in the minute");
    assert.deepEqual(await counts(at + 60_001), [1, 1], "nor does the failure outlive it, though nothing moved");
  } finally {
    process.env.PATH = PATH;
  }
});
