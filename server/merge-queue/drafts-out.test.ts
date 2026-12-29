import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, describe, test } from "node:test";
import { draftsNeutral, keepTargetDrafts } from "./drafts-out";
import { realGit } from "./guard";
import { copyDraftForRun } from "./landed-drafts";
import { promoteDocs, pushedWithoutDrafts } from "./publish";
import { landedReceiptOf, receiptStoreOf, storedDraftJson, storeLandedReceipt } from "../spec-drafts-state";

/** al_1: a branch's committed spec drafts never reach the target through the queue's merge (drafts-out.ts), and a
 *  landing's receipt for a tracked draft.json lives outside the tree (spec-drafts-state.ts receipt store). */

const roots: string[] = [];
after(() => {
  for (const r of roots) rmSync(r, { recursive: true, force: true });
});
const ENV = { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t", GIT_CONFIG_NOSYSTEM: "1" };
function sh(cwd: string, ...args: string[]): string {
  const r = spawnSync("git", ["-c", "commit.gpgsign=false", "-c", "core.hooksPath=/dev/null", "-c", "maintenance.auto=false", "-c", "gc.auto=0", ...args], { cwd, encoding: "utf8", env: ENV });
  if (r.status !== 0) throw new Error(`git ${args.join(" ")}: ${r.stderr}`);
  return r.stdout.trim();
}
const run = async (args: string[], cwd: string, env?: Record<string, string>) => {
  const r = spawnSync("git", ["-c", "commit.gpgsign=false", "-c", "core.hooksPath=/dev/null", ...args], { cwd, encoding: "utf8", env: { ...ENV, ...env } });
  return { code: r.status, out: `${r.stdout}${r.stderr}` };
};
function put(root: string, files: Record<string, string>): void {
  for (const [p, t] of Object.entries(files)) {
    mkdirSync(dirname(join(root, p)), { recursive: true });
    writeFileSync(join(root, p), t);
  }
}
function commit(root: string, files: Record<string, string>, msg: string, gone: string[] = []): string {
  put(root, files);
  for (const g of gone) sh(root, "rm", "-r", "-q", "--", g);
  sh(root, "add", "-A");
  sh(root, "commit", "-q", "-m", msg);
  return sh(root, "rev-parse", "HEAD");
}
function repo(): string {
  const root = mkdtempSync(join(process.env.TMPDIR ?? tmpdir(), "drafts-out-"));
  roots.push(root);
  sh(root, "init", "-q", "-b", "master");
  return root;
}
const D = ".sova/spec/drafts";
const tree = (root: string, rev: string, path = D) => {
  const r = spawnSync("git", ["ls-tree", "-r", rev, "--", path], { cwd: root, encoding: "utf8" });
  return r.stdout.trim();
};

describe("the target's drafts folder, whatever the branch did (drafts-out.ts)", () => {
  test("keepTargetDrafts: a conflicted old draft and a new one of the branch's: the index and folder end exactly the target's", async () => {
    const root = repo();
    commit(root, { "a.txt": "a\n", [`${D}/legacy/spec/x.md`]: "old\n" }, "base");
    sh(root, "checkout", "-q", "-b", "feat");
    commit(root, { [`${D}/legacy/spec/x.md`]: "branch\n", [`${D}/mine/spec/y.md`]: "mine\n", "b.txt": "b\n" }, "branch");
    sh(root, "checkout", "-q", "master");
    const target = commit(root, { [`${D}/legacy/spec/x.md`]: "target\n" }, "target");
    const m = await run(["merge", "--no-ff", "--no-commit", "feat"], root);
    assert.notEqual(m.code, 0, "the old draft conflicts");
    assert.equal(await keepTargetDrafts(run, root, target), true);
    assert.equal(sh(root, "diff", "--name-only", "--diff-filter=U"), "", "nothing left unmerged");
    sh(root, "commit", "-q", "--no-edit");
    assert.equal(tree(root, "HEAD"), tree(root, target), "the drafts folder is the target's, blob for blob");
    assert.equal(readFileSync(join(root, D, "legacy/spec/x.md"), "utf8"), "target\n");
    assert.equal(existsSync(join(root, D, "mine")), false, "the branch's draft is left out of the folder too");
    assert.equal(sh(root, "show", "HEAD:b.txt"), "b", "the branch's code merged");
    assert.equal(await keepTargetDrafts(run, root, target), false, "already the target's: nothing to do");
  });

  test("draftsNeutral: a commit that changes no draft is its own stand-in; one that does gets the merge base's drafts, the same every time", async () => {
    const root = repo();
    commit(root, { "a.txt": "a\n", [`${D}/old/spec/x.md`]: "old\n" }, "base");
    const mb = sh(root, "rev-parse", "HEAD");
    sh(root, "checkout", "-q", "-b", "feat");
    const code = commit(root, { "b.txt": "b\n" }, "code only");
    assert.equal(await draftsNeutral(run, root, { base: "master", commit: code }), code);
    const c = commit(root, { [`${D}/old/spec/x.md`]: "edited\n", [`${D}/new/spec/y.md`]: "new\n", "c.txt": "c\n" }, "drafts and code");
    const stand = await draftsNeutral(run, root, { base: "master", commit: c });
    assert.notEqual(stand, c);
    assert.equal(sh(root, "rev-parse", `${stand}^1`), c, "its one parent is the commit");
    assert.equal(tree(root, stand), tree(root, mb), "its drafts are the merge base's");
    assert.equal(sh(root, "diff", "--name-only", c, stand, "--", ".", `:(exclude)${D}`), "", "everything else is the commit's");
    assert.equal(await draftsNeutral(run, root, { base: "master", commit: c }), stand, "the same stand-in again");
  });

  test("a draft that landed, then edited on the branch: merging the stand-in never carries the edit onto the official claim (git's rename detection)", async () => {
    const root = repo();
    const claim = "# §b/doc\n\nThe doc feature does its one thing, described at length so git pairs the files.\n";
    commit(root, { "a.txt": "a\n" }, "base");
    sh(root, "checkout", "-q", "-b", "feat");
    const c1 = commit(root, { [`${D}/doc/spec/claims/b/doc.md`]: claim }, "draft");
    sh(root, "checkout", "-q", "master");
    // The first landing: the merge with the draft left out, then the docs commit (the same bytes, now official).
    sh(root, "merge", "-q", "--no-ff", "--no-commit", c1);
    await keepTargetDrafts(run, root, "HEAD");
    sh(root, "commit", "-q", "--no-edit");
    const landed = commit(root, { ".sova/spec/claims/b/doc.md": claim }, "Spec: land draft doc");
    sh(root, "checkout", "-q", "feat");
    const c2 = commit(root, { [`${D}/doc/spec/claims/b/doc.md`]: claim.replace("its one thing", "two things"), "b.txt": "b\n" }, "edit");
    sh(root, "checkout", "-q", "master");
    // A plain merge of the commit would rewrite the official claim by itself.
    const plain = await run(["merge-tree", "--write-tree", landed, c2], root);
    assert.match(sh(root, "show", `${plain.out.split("\n")[0]}:.sova/spec/claims/b/doc.md`), /two things/, "the hazard is real");
    const stand = await draftsNeutral(run, root, { base: landed, commit: c2 });
    const m = await run(["merge-tree", "--write-tree", landed, stand], root);
    assert.equal(m.code, 0);
    const t = m.out.split("\n")[0]!;
    assert.match(sh(root, "show", `${t}:.sova/spec/claims/b/doc.md`), /its one thing/, "the official claim is as the target has it");
    assert.equal(sh(root, "show", `${t}:b.txt`), "b", "the branch's code merged");
  });
});

describe("what a request or push publishes (publish.ts pushedWithoutDrafts)", () => {
  test("the head itself, never a host-only copy: one still carrying its own drafts or editing an old one is refused; one that removes an old one is pushed as it is", async () => {
    const root = repo();
    const base = commit(root, { "a.txt": "a\n", [`${D}/old/spec/x.md`]: "old\n", [`${D}/gone/spec/z.md`]: "gone\n" }, "base");
    sh(root, "checkout", "-q", "-b", "feat");
    const git = async (args: string[], cwd: string, opts?: { env?: NodeJS.ProcessEnv }) => {
      const r = spawnSync("git", args, { cwd, encoding: "utf8", env: { ...ENV, ...opts?.env } });
      return { code: r.status ?? 1, stdout: r.stdout, stderr: r.stderr };
    };
    const carrying = commit(root, { [`${D}/mine/spec/y.md`]: "mine\n", "b.txt": "b\n" }, "work");
    const refused = await pushedWithoutDrafts(git, root, { branch: "feat", head: carrying, base, target: "master" });
    assert.ok("why" in refused && /still carries its spec drafts in git \(mine\)/.test(refused.why), JSON.stringify(refused));
    const aside = commit(root, {}, "Spec drafts set aside for landing: mine", [`${D}/mine`]);
    assert.deepEqual(await pushedWithoutDrafts(git, root, { branch: "feat", head: aside, base, target: "master" }), { sha: aside }, "set aside: the head itself");
    const removed = commit(root, {}, "drop an old draft", [`${D}/gone`]);
    assert.deepEqual(await pushedWithoutDrafts(git, root, { branch: "feat", head: removed, base, target: "master" }), { sha: removed }, "an old draft's removal is pushed, and lands");
    const edited = commit(root, { [`${D}/old/spec/x.md`]: "edited\n" }, "edit an old draft");
    const no = await pushedWithoutDrafts(git, root, { branch: "feat", head: edited, base, target: "master" });
    assert.ok("why" in no && /old spec draft master already has \(old\)/.test(no.why), JSON.stringify(no));
  });

  test("a branch whose drafts are the target's (every project without a spec) publishes its own head, whatever the remote: pushBranch then refuses in its own words", async () => {
    const root = repo();
    const base = commit(root, { "a.txt": "a\n" }, "base");
    sh(root, "checkout", "-q", "-b", "feat");
    const head = commit(root, { "b.txt": "b\n" }, "work");
    const git = async (args: string[], cwd: string, opts?: { env?: NodeJS.ProcessEnv }) => {
      const r = spawnSync("git", args, { cwd, encoding: "utf8", env: { ...ENV, ...opts?.env } });
      return { code: r.status ?? 1, stdout: r.stdout, stderr: r.stderr };
    };
    // No remote at all, then one that can't be read: never this step's refusal ("origin can't be read"), which would
    // replace pushBranch's "no remote named origin" or "held: …".
    assert.deepEqual(await pushedWithoutDrafts(git, root, { branch: "feat", head, base }), { sha: head });
    sh(root, "remote", "add", "origin", `${root}-missing.git`);
    assert.deepEqual(await pushedWithoutDrafts(git, root, { branch: "feat", head, base }), { sha: head });
  });
});

test("publishing a commit Land couldn't set the drafts aside on: done now an agreed list and reports beside the draft never count as uncommitted, ignored or not; another uncommitted file still waits", async () => {
  for (const ignored of [true, false]) {
    const main = repo();
    commit(main, { ".sova/spec/claims/a.md": "# a\n" }, "base");
    const base = sh(main, "rev-parse", "HEAD");
    const wt = join(dirname(main), `${main.split("/").pop()}-pub`);
    roots.push(wt);
    sh(main, "worktree", "add", "-q", "-b", "feat", wt);
    const head = commit(wt, { [`${D}/doc/draft.json`]: "{}\n", "c.txt": "c\n" }, "feat");
    put(wt, { [`${D}/doc/agreed.md`]: "- A1. x\n", [`${D}/doc/first-wording/m`]: "first", [`${D}/doc/reports/check.md`]: "checked\n", ...(ignored ? { [`${D}/doc/.gitignore`]: "/.gitignore\n/agreed.md\n/first-wording/\n/reports/\n" } : {}) });
    if (!ignored) put(wt, { "stray.txt": "x\n" });
    const r = await promoteDocs(realGit, main, { branch: "feat", commit: head, mergeSha: head, tip: head, runId: "mr_1", worktree: wt, base });
    if (ignored) {
      assert.equal(r.kind, "none", JSON.stringify(r));
      assert.equal(sh(wt, "ls-files", "--", D), "", "the draft is set aside");
      assert.equal(sh(wt, "status", "--porcelain"), "");
    } else assert.ok(r.kind === "wait" && /uncommitted file/.test(r.why), JSON.stringify(r));
    assert.deepEqual(["agreed.md", "first-wording/m", "reports/check.md"].map((n) => readFileSync(join(wt, D, "doc", n), "utf8")), ["- A1. x\n", "first", "checked\n"]);
  }
});

describe("the receipt store (a tracked draft.json's landing, outside the tree)", () => {
  test("written to the worktree's own git dir, read back as the draft's receipt and promotions; draft.json and git status untouched", async () => {
    const main = repo();
    commit(main, { "a.txt": "a\n" }, "base");
    const wt = join(dirname(main), `${main.split("/").pop()}-wt`);
    roots.push(wt);
    sh(main, "worktree", "add", "-q", "-b", "feat", wt);
    const draft = join(wt, D, "doc");
    put(wt, { [`${D}/doc/draft.json`]: JSON.stringify({ name: "doc", promotions: [{ at: "x" }] }) + "\n", [`${D}/doc/spec/claims/b/doc.md`]: "# §b/doc\n" });
    sh(wt, "add", "-A");
    sh(wt, "commit", "-q", "-m", "draft");
    const before = readFileSync(join(draft, "draft.json"), "utf8");
    const store = receiptStoreOf(draft);
    assert.equal(store, join(sh(wt, "rev-parse", "--absolute-git-dir"), "sova", "landed-drafts.json"));
    const receipt = { commit: "a".repeat(40), target: "master", hash: "b".repeat(64), at: "now", by: "merge-queue mr_1" };
    assert.equal(storeLandedReceipt(draft, receipt, [{ at: "x" }, { at: "y" }]), true);
    assert.equal(storeLandedReceipt(draft, receipt, [{ at: "y" }]), false, "the same again: nothing written");
    assert.equal(readFileSync(join(draft, "draft.json"), "utf8"), before, "draft.json as committed");
    assert.equal(sh(wt, "status", "--porcelain", "--untracked-files=all"), "", "the folder reads clean");
    assert.deepEqual(landedReceiptOf(draft), receipt);
    assert.deepEqual(storedDraftJson(draft)?.promotions, [{ at: "x" }, { at: "y" }], "draft.json's own first, each once");
    assert.equal(receiptStoreOf(join(main, D, "doc")), join(main, ".git", "sova", "landed-drafts.json"), "the main checkout's own git dir");
    // A run's copy of the draft carries the stored receipt in its draft.json; the folder keeps none.
    const to = join(wt, "..", `${main.split("/").pop()}-copy`, "doc");
    roots.push(dirname(to));
    copyDraftForRun(draft, to);
    const copied = JSON.parse(readFileSync(join(to, "draft.json"), "utf8"));
    assert.deepEqual(copied.landed, receipt);
    assert.deepEqual(copied.promotions, [{ at: "x" }, { at: "y" }]);
  });
});
