import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";
import { APP, settled, setup } from "./testing/scenario-kit";
import { git, REPO_ROOT } from "./testing/repo";
import type { QueueHarness } from "./testing/harness";
import type { Fixture } from "./testing/repo";
import { draftsLeft } from "../spec-drafts-state";
import { writeOverride } from "./strategy";

/**
 * Spec drafts a project keeps in git (al_1): no ignore rule for `.sova/spec/drafts/`, so a branch commits its drafts.
 * When the queue lands it, the branch's own drafts are made official and no draft folder of the branch reaches the
 * target; drafts the target already carries are left exactly as they are and never made official; a conflict in
 * draft files only never stops a landing (b1: a branch that landed a draft, then edits it, lands again). Asserted
 * on the landed tree, never on messages. The real queue on a real git repository.
 */

const DRAFTS = ".sova/spec/drafts";
const ancestor = async (commit: string, ref: string, cwd: string) => {
  try {
    git(cwd, ["merge-base", "--is-ancestor", commit, ref]);
    return true;
  } catch {
    return false;
  }
};

/** The fixture's spec with no ignore rule for drafts anywhere (what every project outside Sova's own repo has). */
async function specKeptInGit(fx: Fixture): Promise<void> {
  await fx.withSpec();
  writeFileSync(join(fx.project, ".gitignore"), ".setup-done\nnode_modules/\n.agent/\n");
  git(fx.project, ["rm", "-q", "--", ".sova/spec/.gitignore"]);
  git(fx.project, ["add", ".gitignore"]);
  git(fx.project, ["commit", "-q", "-m", "fixture: drafts are not ignored"]);
  if (fx.opts.remote !== false) git(fx.project, ["push", "-q", "origin", fx.target]);
  assert.equal(git(fx.project, ["check-ignore", "-q", "--no-index", `${DRAFTS}/x/draft.json`], { allowFail: true }), "");
}

/** Commit every draft file in `cwd` (what a chat does when it commits its work). */
function commitDrafts(cwd: string, message: string, more: string[] = []): string {
  git(cwd, ["add", "--", DRAFTS, ...more]);
  git(cwd, ["commit", "-q", "-m", message]);
  return git(cwd, ["rev-parse", "HEAD"]);
}

/** Every draft path in `ref`'s tree, with its blob: what the landed tree carries under .sova/spec/drafts. */
const draftTree = (fx: Fixture, ref: string, repo = fx.project): string[] =>
  git(repo, ["ls-tree", "-r", ref, "--", DRAFTS]).split("\n").filter(Boolean);
const claimAt = (fx: Fixture, ref: string, name: string) => fx.fileAt(ref, `.sova/spec/claims/b/${name}.md`);
const clean = (cwd: string) => git(cwd, ["status", "--porcelain", "--untracked-files=all"]);

async function land(h: QueueHarness, branch: string) {
  const e = await h.add({ branch });
  // A conflict waits for the merge thread: it counts as settled here, and fails the landing.
  const done = await h.waitEntry(e.id, (x) => settled(x) || x.state === "conflict");
  assert.equal(done.state, "landed", `${done.state}: ${done.reason}`);
  return done;
}

/** A target that already carries a committed draft `legacy`, never made official (q1): committed before drafts on the
 *  main branch stayed out of commits, so forced past the main checkout's own ignore rule (q4). */
function oldDraftOnTarget(fx: Fixture): string {
  fx.draft(fx.project, "legacy", "The legacy feature, drafted long ago.");
  git(fx.project, ["add", "-f", "--", `${DRAFTS}/legacy`]);
  git(fx.project, ["commit", "-q", "-m", "an old draft committed on the target"]);
  const sha = fx.head();
  assert.equal(git(fx.project, ["ls-files", "--", `${DRAFTS}/.gitignore`]), "", "the main checkout's ignore rule is never committed");
  if (fx.opts.remote !== false) git(fx.project, ["push", "-q", "origin", fx.target]);
  return sha;
}

describe("drafts committed on the branch (no ignore rule), landed by the queue", () => {
  test("made official, and no draft folder reaches the target; the branch folder reads landed and clean", async () => {
    const { fx, h } = await setup();
    await specKeptInGit(fx);
    const base = fx.head();
    const b = fx.branch("doc", { "src/app.txt": APP("line 3 changed") });
    fx.draft(b.checkout, "doc");
    const committed = commitDrafts(b.checkout, "doc: its spec draft");
    assert.equal(clean(b.checkout), "", "the chat committed everything");
    await land(h, b.branch);
    const tip = fx.head();
    assert.equal(git(fx.project, ["rev-parse", `refs/heads/${b.branch}`]), committed, "no Sova commit on the branch");
    assert.match(claimAt(fx, tip, "doc") ?? "", /The doc feature does its one thing/, "the draft is official on the target");
    assert.deepEqual(draftTree(fx, tip), [], "no draft path on the target");
    assert.ok(!git(fx.project, ["diff", "--name-only", base, tip]).split("\n").some((p) => p.startsWith(`${DRAFTS}/`)), "the landing adds no draft path");
    assert.ok(existsSync(join(b.checkout, DRAFTS, "doc", "draft.json")), "q3: the draft stays in the branch folder");
    assert.deepEqual(await draftsLeft(b.checkout, ancestor), [], "the draft reads as landed");
    assert.equal(clean(b.checkout), "", "a6: the landing leaves the branch folder with nothing uncommitted (its tracked draft files as committed)");
    // The live checkout of the target follows it, with no draft folder either.
    assert.ok(!existsSync(join(fx.project, DRAFTS, "doc")), "no draft in the target's checkout");
  });

  test("the chat's own draft tool, in the branch folder, reads the queue-landed committed draft as promoted; an edit brings it back", async () => {
    const { fx, h } = await setup();
    await specKeptInGit(fx);
    const b = fx.branch("doc", { "src/app.txt": APP("line 3 changed") });
    fx.draft(b.checkout, "doc");
    commitDrafts(b.checkout, "doc: its spec draft");
    await land(h, b.branch);
    const tip = fx.head();
    const core = (...args: string[]) => {
      const r = spawnSync(process.execPath, [join(REPO_ROOT, "pi-config/extensions/spec/core/sova-spec-draft.mjs"), ...args, "--root", b.checkout, "--json"], { cwd: b.checkout, encoding: "utf8" });
      return JSON.parse(r.stdout) as Record<string, any>;
    };
    const row = (core("drafts").drafts as { name: string; state: string; pending: string[]; official: boolean; reasons: string[] }[]).find((d) => d.name === "doc");
    assert.ok(row, "the draft is listed");
    assert.equal(row.state, "promoted", JSON.stringify(row));
    assert.deepEqual(row.pending, []);
    assert.equal(row.official, true);
    assert.ok(row.reasons.some((r) => r.startsWith(`landed on ${fx.target} at`)), JSON.stringify(row.reasons));
    const st = core("status", "doc");
    assert.ok(st.ids.length > 0 && st.ids.every((i: { current: string }) => i.current === "already-current"), JSON.stringify(st.ids));
    assert.equal(st.landed?.commit, tip, "the receipt names the landing's commit");
    assert.equal(clean(b.checkout), "", "reading it changed nothing");
    // Edited after its landing: pending again.
    fx.editDraft(b.checkout, "doc", "The doc feature now does two things.");
    const again = (core("drafts").drafts as { name: string; pending: string[] }[]).find((d) => d.name === "doc");
    assert.deepEqual(again?.pending, ["§b/doc"], JSON.stringify(again));
  });

  test("a target that carries old drafts: kept exactly as it has them, never made official, never the branch's", async () => {
    const { fx, h } = await setup();
    await specKeptInGit(fx);
    oldDraftOnTarget(fx);
    const before = draftTree(fx, fx.head());
    assert.ok(before.length > 0);
    const b = fx.branch("doc", { "src/app.txt": APP("line 3 changed") });
    fx.draft(b.checkout, "doc");
    commitDrafts(b.checkout, "doc: its spec draft");
    const done = await land(h, b.branch);
    const tip = fx.head();
    assert.deepEqual(draftTree(fx, tip), before, "the target's old drafts untouched, and nothing added beside them");
    assert.match(claimAt(fx, tip, "doc") ?? "", /does its one thing/, "the branch's own draft made official");
    assert.equal(claimAt(fx, tip, "legacy"), null, "the old draft is never made official");
    const docs = h.run(done.run!).steps.find((s) => s.kind === "docs");
    assert.equal(docs?.result, "passed");
    // q1: the old draft the branch inherited from the target is never the branch's: the folder lists no draft left.
    assert.deepEqual(await draftsLeft(b.checkout, ancestor), [], "neither the landed draft nor the inherited one reads as left behind");
  });

  test("one commit per branch (merge.squash): the same, the landing holds no draft path", async () => {
    const { fx, h } = await setup({ merge: { squash: true } });
    await specKeptInGit(fx);
    oldDraftOnTarget(fx);
    const base = fx.head();
    const before = draftTree(fx, base);
    const b = fx.branch("doc", { "src/app.txt": APP("line 3 changed") });
    fx.draft(b.checkout, "doc");
    commitDrafts(b.checkout, "doc: its spec draft");
    await land(h, b.branch);
    const tip = fx.head();
    assert.equal(fx.firstParentSince(base).length, 1, "one commit");
    assert.equal(Number(git(fx.project, ["rev-list", "--count", "--merges", `${base}..${tip}`])), 0, "no merge commit");
    assert.deepEqual(draftTree(fx, tip), before);
    assert.match(claimAt(fx, tip, "doc") ?? "", /does its one thing/);
    assert.equal(fx.fileAt(tip, "src/app.txt"), APP("line 3 changed"), "the code landed");
    assert.equal(clean(b.checkout), "");
    assert.ok(!(await draftsLeft(b.checkout, ancestor))?.includes("doc"), "the draft reads landed after a one-commit landing too");
  });

  test("b1: a branch that landed draft D commits an edit to D and a code change: Land Again lands, not a conflict", async () => {
    const { fx, h } = await setup();
    await specKeptInGit(fx);
    const b = fx.branch("doc", { "src/app.txt": APP("line 3 changed") });
    fx.draft(b.checkout, "doc");
    commitDrafts(b.checkout, "doc: its spec draft");
    await land(h, b.branch);
    assert.deepEqual(draftTree(fx, fx.head()), []);

    fx.editDraft(b.checkout, "doc", "The doc feature now does two things.");
    fx.noteDraft(b.checkout, "doc");
    writeFileSync(join(b.checkout, "src/list.txt"), "alpha\nbravo\ncharlie\ndelta\n");
    const again = commitDrafts(b.checkout, "doc: a second thing", ["src/list.txt"]);
    const second = await land(h, b.branch);
    assert.equal(h.run(second.run!).steps.find((s) => s.kind === "docs")?.result, "passed", "Land Again made the edit official in its own docs commit");
    const tip = fx.head();
    assert.equal(git(fx.project, ["rev-parse", `refs/heads/${b.branch}`]), again, "no Sova commit on the branch");
    assert.match(claimAt(fx, tip, "doc") ?? "", /now does two things/, "the edit made official");
    assert.equal(fx.fileAt(tip, "src/list.txt"), "alpha\nbravo\ncharlie\ndelta\n", "the code change landed");
    assert.deepEqual(draftTree(fx, tip), [], "still no draft path on the target");
    assert.deepEqual(await draftsLeft(b.checkout, ancestor), []);
    assert.equal(clean(b.checkout), "");
  });

  test("b1, the draft alone: a landed draft edited with no code change lands the edit by its docs commit, never by the merge", async () => {
    const { fx, h } = await setup();
    await specKeptInGit(fx);
    const b = fx.branch("doc", { "src/app.txt": APP("line 3 changed") });
    fx.draft(b.checkout, "doc");
    commitDrafts(b.checkout, "doc: its spec draft");
    await land(h, b.branch);
    const first = fx.head();
    fx.editDraft(b.checkout, "doc", "The doc feature now does two things.");
    fx.noteDraft(b.checkout, "doc");
    commitDrafts(b.checkout, "doc: only the draft changes");
    const done = await land(h, b.branch);
    const tip = fx.head();
    assert.equal(h.run(done.run!).steps.find((s) => s.kind === "docs")?.result, "passed", "the docs step made it official");
    assert.match(claimAt(fx, tip, "doc") ?? "", /now does two things/);
    assert.deepEqual(git(fx.project, ["diff", "--name-only", first, tip]).split("\n").filter((p) => !p.startsWith(".sova/spec/")), [], "nothing but the spec changed");
    // The merge alone (first parent of the docs commit, or the target itself) never wrote the claim.
    const merged = git(fx.project, ["log", "--format=%H", "--grep=^Sova-Spec-Landing:", "-1", tip]);
    assert.ok(merged, "a docs commit landed");
    assert.match(fx.fileAt(`${merged}^`, ".sova/spec/claims/b/doc.md") ?? "", /does its one thing/, "before the docs commit the claim was still the first landing's");
    assert.deepEqual(draftTree(fx, tip), []);
    assert.equal(clean(b.checkout), "");
  });

  test("landed without its specs: the drafts made nothing official, and still no draft folder reaches the target", async () => {
    const { fx, h } = await setup();
    await specKeptInGit(fx);
    const b = fx.branch("doc", { "src/app.txt": APP("line 3 changed") });
    fx.draft(b.checkout, "doc");
    commitDrafts(b.checkout, "doc: its spec draft");
    const e = await h.add({ branch: b.branch, withoutSpecs: true });
    const done = await h.waitEntry(e.id, (x) => settled(x) || x.state === "conflict");
    assert.equal(done.state, "landed", `${done.state}: ${done.reason}`);
    const tip = fx.head();
    assert.equal(claimAt(fx, tip, "doc"), null, "nothing made official");
    assert.equal(fx.fileAt(tip, "src/app.txt"), APP("line 3 changed"), "the code landed");
    assert.deepEqual(draftTree(fx, tip), [], "no draft path on the target");
    assert.deepEqual(await draftsLeft(b.checkout, ancestor), ["doc"], "the draft still reads as not landed");
  });

  test("a conflict in draft files only (an old draft of the target, edited on both sides) never stops the landing", async () => {
    const { fx, h } = await setup();
    await specKeptInGit(fx);
    oldDraftOnTarget(fx);
    const md = `${DRAFTS}/legacy/spec/claims/b/legacy.md`;
    const b = fx.branch("doc", { "src/app.txt": APP("line 3 changed"), [md]: "# §b/legacy\n\nThe branch's word on legacy.\n" });
    fx.draft(b.checkout, "doc");
    commitDrafts(b.checkout, "doc: its spec draft");
    // Edited on the target outside the queue (forced: the main checkout ignores its drafts folder, q4).
    writeFileSync(join(fx.project, md), "# §b/legacy\n\nThe target's word on legacy.\n");
    git(fx.project, ["add", "-f", "--", md]);
    git(fx.project, ["commit", "-q", "-m", "outside the queue: the target's word on legacy"]);
    if (fx.opts.remote !== false) git(fx.project, ["push", "-q", "origin", fx.target]);
    const targetDrafts = draftTree(fx, fx.head());
    await land(h, b.branch);
    const tip = fx.head();
    assert.deepEqual(draftTree(fx, tip), targetDrafts, "the target's drafts as the target had them");
    assert.match(fx.fileAt(tip, md) ?? "", /The target's word/);
    assert.equal(claimAt(fx, tip, "legacy"), null, "a draft the target tracks is never the branch's, even edited: never made official");
    assert.match(claimAt(fx, tip, "doc") ?? "", /does its one thing/);
    assert.equal(fx.fileAt(tip, "src/app.txt"), APP("line 3 changed"));
  });
});

// The host strategies: the docs commit reaches the pushed branch (q9), and the host merges that branch. Nothing of
// the branch's draft folders may ride along to the target.
const HERE = new URL(".", import.meta.url).pathname;
const BIN = join(process.env.TMPDIR ?? "/tmp", `sova-standin-gh-${process.pid}`);
mkdirSync(BIN, { recursive: true });
if (!existsSync(join(BIN, "gh"))) symlinkSync(join(HERE, "testing/stand-in-gh.mjs"), join(BIN, "gh"));
process.env.PATH = `${BIN}:${process.env.PATH ?? ""}`;
const hostDeps = () => ({ hostRepo: async () => ({ kind: "github", host: "github.com", path: "o/r", web: "https://github.com/o/r" }) });

let hostMerges = 0;
function mergeOnOrigin(fx: Fixture, branch: string): string {
  const side = join(fx.root, `host-merge-${++hostMerges}`);
  git(fx.project, ["fetch", "-q", "origin"]);
  git(fx.project, ["worktree", "add", "-q", "--detach", side, `origin/${fx.target}`]);
  git(side, ["fetch", "-q", "origin", `+refs/heads/${branch}:refs/remotes/origin/${branch}`]);
  git(side, ["merge", "-q", "--no-ff", "-m", "host merge", `origin/${branch}`]);
  const sha = git(side, ["rev-parse", "HEAD"]);
  git(side, ["push", "-q", "origin", `HEAD:refs/heads/${fx.target}`]);
  return sha;
}

type Q = { publish: (id: string, t: { title: string; body: string; draft: boolean }) => Promise<unknown>; updateLocalMain: () => Promise<unknown>; store: { dir: string } };

/** Land `branch` the host way: published (a request opened, or the branch pushed), then merged on origin by the host. */
async function publishAndMerge(fx: Fixture, h: QueueHarness, how: "github-pr" | "push-branch", branch: string): Promise<string> {
  const q = h.queue() as unknown as Q;
  const e = await h.add({ branch, session: "s-doc" });
  const ready = await h.waitEntry(e.id, (x) => ["request-review", "requested", "pushed", "landed", "needs-fix", "conflict"].includes(x.state));
  if (ready.state === "request-review") await q.publish(e.id, { title: "Doc", body: "Opened by Sova", draft: false });
  const want = how === "github-pr" ? "requested" : "pushed";
  const published = await h.waitEntry(e.id, (x) => (x.state as string) === want || x.state === "needs-fix" || x.state === "conflict");
  assert.equal(published.state, want, `${published.state}: ${published.reason}`);
  const sha = mergeOnOrigin(fx, branch);
  await q.updateLocalMain();
  return sha;
}

async function hostSetup(how: "github-pr" | "push-branch") {
  const { fx, h } = await setup({}, () => ({ deps: hostDeps() as never }));
  await specKeptInGit(fx);
  process.env.GH_STANDIN_STATE = join(fx.root, "gh-state.json");
  process.env.GH_STANDIN_ORIGIN = fx.origin;
  writeOverride((h.queue() as unknown as Q).store.dir, how);
  return { fx, h };
}

for (const how of ["github-pr", "push-branch"] as const) {
  describe(`drafts committed on a ${how} branch`, () => {
    test("the branch the host merges carries the official docs and no draft folder of its own", async () => {
      const { fx, h } = await hostSetup(how);
      oldDraftOnTarget(fx);
      const before = draftTree(fx, fx.head());
      const b = fx.branch("doc", { "src/app.txt": APP("line 3 changed") });
      fx.draft(b.checkout, "doc");
      commitDrafts(b.checkout, "doc: its spec draft");
      const sha = await publishAndMerge(fx, h, how, b.branch);
      assert.deepEqual(draftTree(fx, sha, fx.origin), before, "the host's merge adds no draft path to the target");
      assert.match(git(fx.origin, ["show", `${sha}:.sova/spec/claims/b/doc.md`]), /does its one thing/, "the docs reached the target");
      assert.equal(git(fx.origin, ["show", `${sha}:src/app.txt`]), APP("line 3 changed").trim(), "the code reached the target");
      assert.ok(existsSync(join(b.checkout, DRAFTS, "doc", "draft.json")), "the draft stays in the branch folder");
      assert.ok(draftTree(fx, `refs/heads/${b.branch}`).length > 0, "and stays tracked on the chat's branch");
      assert.equal(clean(b.checkout), "", "nothing left uncommitted in the branch folder");
    });
  });
}

test("push-branch, b1: the branch edits its landed draft and its code; Land Again pushes fast-forward and the host's merge adds no draft path", async () => {
  const { fx, h } = await hostSetup("push-branch");
  const b = fx.branch("doc", { "src/app.txt": APP("line 3 changed") });
  fx.draft(b.checkout, "doc");
  commitDrafts(b.checkout, "doc: its spec draft");
  const first = await publishAndMerge(fx, h, "push-branch", b.branch);
  assert.deepEqual(draftTree(fx, first, fx.origin), []);
  const pushed = git(fx.origin, ["rev-parse", `refs/heads/${b.branch}`]);

  fx.editDraft(b.checkout, "doc", "The doc feature now does two things.");
  fx.noteDraft(b.checkout, "doc");
  writeFileSync(join(b.checkout, "src/list.txt"), "alpha\nbravo\ncharlie\ndelta\n");
  commitDrafts(b.checkout, "doc: a second thing", ["src/list.txt"]);
  const second = await publishAndMerge(fx, h, "push-branch", b.branch);
  const now = git(fx.origin, ["rev-parse", `refs/heads/${b.branch}`]);
  assert.notEqual(now, pushed);
  assert.equal(spawnSync("git", ["merge-base", "--is-ancestor", pushed, now], { cwd: fx.origin }).status, 0, "the second push is a fast-forward of the first");
  assert.deepEqual(draftTree(fx, second, fx.origin), [], "still no draft path on the target");
  assert.match(git(fx.origin, ["show", `${second}:.sova/spec/claims/b/doc.md`]), /now does two things/, "the edit made official");
  assert.equal(git(fx.origin, ["show", `${second}:src/list.txt`]), "alpha\nbravo\ncharlie\ndelta", "the code change reached the target");
  assert.equal(clean(b.checkout), "");
});
