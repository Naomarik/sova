// The two numbers Land's confirm says where a branch's files carry promises (§chat.composer/land-confirm): the ones a
// kept check no longer covers, and the ones with no check at all. A caution that holds nothing: this module touches no
// readiness, order or decision. Real repositories in a temp folder; the spec's checks are written as a landing writes
// them (§tools.spec/kept-check).
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, beforeEach, test } from "node:test";
import { forgetSpecFreshness, specFreshnessOf } from "./spec-freshness";

const tmp = realpathSync(mkdtempSync(join(tmpdir(), "sova-spec-fresh-")));
after(() => rmSync(tmp, { recursive: true, force: true }));
beforeEach(() => forgetSpecFreshness());
let n = 0;

const put = (root: string, rel: string, text: string): void => { mkdirSync(dirname(join(root, rel)), { recursive: true }); writeFileSync(join(root, rel), text); };
function git(root: string, ...args: string[]): string {
  return execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", "-c", "init.defaultBranch=main", "-C", root, ...args], { encoding: "utf8" }).trim();
}
const oidOf = (root: string, rev: string, path: string): string => git(root, "rev-parse", `${rev}:${path}`);

/** A repository with a spec of two promises, two code files, and the check a landing kept for the first at `main`. */
function repo(o: { checked?: boolean } = {}) {
  const root = realpathSync(mkdtempSync(join(tmp, `r${n++}-`)));
  put(root, "src/one.ts", "export const one = 1;\n");
  put(root, "src/two.ts", "export const two = 1;\n");
  put(root, ".sova/spec/manifest.json", JSON.stringify({ formatVersion: 1, claims: {
    "§a/area": { kind: "surface", authority: "accepted" },
    "§a.area/one": { kind: "behavior", authority: "accepted", requires: [], code: ["src/one.ts"] },
    "§a.area/two": { kind: "behavior", authority: "accepted", requires: [], code: ["src/two.ts"] },
  } }, null, 2) + "\n");
  put(root, ".sova/spec/claims/a/area.md", "# §a/area — Area\n\nThe area.\n\n## §a.area/one — One\n\nThe first promise.\n\n## §a.area/two — Two\n\nThe second promise.\n");
  git(root, "init", "-q");
  git(root, "add", "-A");
  git(root, "commit", "-q", "-m", "base");
  if (o.checked !== false) {
    const oid = oidOf(root, "HEAD", "src/one.ts");
    put(root, ".sova/spec/checks/a/area.json", JSON.stringify({ "§a.area/one": { by: "op", at: "2026-12-01T10:00:00.000Z", commit: git(root, "rev-parse", "HEAD"),
      recordSha: "unused-by-these-numbers", wordsSha256: "unused-by-these-numbers", files: [{ path: "src/one.ts", state: "present", oid, sha256: "0".repeat(64) }], note: "read it" } }, null, 2) + "\n");
    git(root, "add", "-A");
    git(root, "commit", "-q", "-m", "the check the landing kept");
  }
  const base = git(root, "rev-parse", "--abbrev-ref", "HEAD");
  // The branch: both files the promises map change, and nothing else does.
  git(root, "checkout", "-q", "-b", "feat/x");
  put(root, "src/one.ts", "export const one = 2;\n");
  put(root, "src/two.ts", "export const two = 2;\n");
  git(root, "add", "-A");
  git(root, "commit", "-q", "-m", "the branch's work");
  return { root, base, head: git(root, "rev-parse", "HEAD") };
}

test("a check that names the bytes the branch replaced is checked before it; a promise with no check has none", async () => {
  const { root, base, head } = repo();
  assert.deepEqual(await specFreshnessOf(root, head, base), { checkedBefore: 1, unchecked: 1 });
});

test("a promise whose file the branch did not change isn't carried, and its numbers don't count it", async () => {
  const { root, base, head } = repo({ checked: false });
  const before = await specFreshnessOf(root, head, base);
  assert.deepEqual(before, { checkedBefore: 0, unchecked: 2 }, "both changed files carry an unchecked promise");
  // Revert one file on a new commit: now only §a.area/two's promise is carried.
  put(root, "src/one.ts", "export const one = 1;\n");
  git(root, "add", "-A");
  git(root, "commit", "-q", "-m", "one is back");
  forgetSpecFreshness();
  assert.deepEqual(await specFreshnessOf(root, git(root, "rev-parse", "HEAD"), base), { checkedBefore: 0, unchecked: 1 });
});

test("nothing to say: no spec, or a branch that maps no promise, answers undefined", async () => {
  const bare = realpathSync(mkdtempSync(join(tmp, `b${n++}-`)));
  put(bare, "src/x.ts", "export const x = 1;\n");
  git(bare, "init", "-q");
  git(bare, "add", "-A");
  git(bare, "commit", "-q", "-m", "one");
  assert.equal(await specFreshnessOf(bare, git(bare, "rev-parse", "HEAD"), "main"), undefined, "no spec, no line");

  const { root, base, head } = repo();
  // A branch off the same base that changes only a file no record maps: it carries no promise.
  git(root, "checkout", "-q", "-b", "feat/other", base);
  put(root, "src/other.ts", "export const other = 1;\n");
  git(root, "add", "-A");
  git(root, "commit", "-q", "-m", "an unmapped file");
  assert.equal(await specFreshnessOf(root, git(root, "rev-parse", "HEAD"), base), undefined, "a branch mapping no promise shows no line");
  assert.deepEqual(await specFreshnessOf(root, head, base), { checkedBefore: 1, unchecked: 1 }, "the branch with promises still answers");
});
