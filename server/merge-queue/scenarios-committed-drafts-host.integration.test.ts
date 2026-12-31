import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";
import { APP, setup } from "./testing/scenario-kit";
import { git } from "./testing/repo";
import type { QueueHarness } from "./testing/harness";
import type { Fixture } from "./testing/repo";
import { draftsLeft } from "../spec-drafts-state";
import { draftsLeftOutWords } from "../../shared/merge-queue";
import { landedWorksOf } from "./landed-works";
import { writeOverride } from "./strategy";
import { ancestor, assertSetAside, catchUp, clean, commitDrafts, DRAFTS, draftTree, firstWording, keptFiles, oldDraftOnTarget, specKeptInGit, writeList, writeReports } from "./testing/committed-drafts.test.helper";

/**
 * Spec drafts a project keeps in git (al_1 revision 2), landed the host's way: a request (pull request) or a pushed
 * branch, which the host then merges with a merge commit, a squash or a rebase. At Land Sova sets the branch's drafts
 * aside on the branch, adds the official-spec commit and pushes the branch exactly as it is: the pushed head is the
 * chat's head, it holds no draft of the branch's own (its history still does), and whichever way the host merges,
 * the target gets no draft path and the branch reads merged. Then a plain catch-up keeps the kept draft, an uncommitted
 * edit to it lands with Land Again (pushed on top of what is there), and a draft landed without its specs lands later.
 * The real queue, a bare origin, a stand-in gh.
 */

const HERE = new URL(".", import.meta.url).pathname;
const BIN = join(process.env.TMPDIR ?? "/tmp", `sova-standin-gh-${process.pid}`);
mkdirSync(BIN, { recursive: true });
if (!existsSync(join(BIN, "gh"))) symlinkSync(join(HERE, "testing/stand-in-gh.mjs"), join(BIN, "gh"));
process.env.PATH = `${BIN}:${process.env.PATH ?? ""}`;
const hostDeps = () => ({ hostRepo: async () => ({ kind: "github", host: "github.com", path: "o/r", web: "https://github.com/o/r" }) });

type How = "github-pr" | "push-branch";
type HostMerge = "merge" | "squash" | "rebase";
type Q = {
  publish: (id: string, t: { title: string; body: string; draft: boolean }) => Promise<unknown>;
  updateLocalMain: () => Promise<unknown>;
  pollHost: () => Promise<void>;
  store: { dir: string };
};
const qOf = (h: QueueHarness) => h.queue() as unknown as Q;

let sides = 0;
/** A side worktree of the project detached at `ref` (fetched from origin first). */
function side(fx: Fixture, ref: string): string {
  const dir = join(fx.root, `host-${++sides}`);
  git(fx.project, ["fetch", "-q", "origin", "+refs/heads/*:refs/remotes/origin/*"]);
  git(fx.project, ["worktree", "add", "-q", "--detach", dir, ref]);
  return dir;
}

/** The host merges `branch` into the target on origin, its way; → the target's new head on origin. */
function hostMerges(fx: Fixture, branch: string, how: HostMerge): string {
  if (how === "rebase") {
    const s = side(fx, `origin/${branch}`);
    git(s, ["rebase", "-q", `origin/${fx.target}`]);
    git(s, ["push", "-q", "origin", `HEAD:refs/heads/${fx.target}`]);
    return git(s, ["rev-parse", "HEAD"]);
  }
  const s = side(fx, `origin/${fx.target}`);
  if (how === "merge") git(s, ["merge", "-q", "--no-ff", "-m", "host merge", `origin/${branch}`]);
  else {
    git(s, ["merge", "-q", "--squash", `origin/${branch}`]);
    git(s, ["commit", "-q", "-m", "host squash"]);
  }
  git(s, ["push", "-q", "origin", `HEAD:refs/heads/${fx.target}`]);
  return git(s, ["rev-parse", "HEAD"]);
}

/** Someone else's work reaches the target on origin. */
function moveOrigin(fx: Fixture): void {
  const s = side(fx, `origin/${fx.target}`);
  writeFileSync(join(s, `outside-${sides}.txt`), "other work\n");
  git(s, ["add", "--", `outside-${sides}.txt`]);
  git(s, ["commit", "-q", "-m", "other work on origin"]);
  git(s, ["push", "-q", "origin", `HEAD:refs/heads/${fx.target}`]);
}

/** The stand-in host marks the open request of `branch` merged at `sha`. */
function requestMerged(fx: Fixture, branch: string, sha: string): void {
  const file = join(fx.root, "gh-state.json");
  const st = JSON.parse(readFileSync(file, "utf8")) as { prs: { head: string; state: string; mergedAt?: string; mergeCommit?: string }[] };
  const pr = st.prs.find((p) => p.head === branch && p.state === "OPEN");
  assert.ok(pr, `an open request for ${branch}`);
  Object.assign(pr, { state: "MERGED", mergedAt: new Date().toISOString(), mergeCommit: sha });
  writeFileSync(file, JSON.stringify(st, null, 2));
}

async function hostSetup(how: How) {
  const { fx, h } = await setup({}, () => ({ deps: hostDeps() as never }));
  await specKeptInGit(fx);
  process.env.GH_STANDIN_STATE = join(fx.root, "gh-state.json");
  process.env.GH_STANDIN_ORIGIN = fx.origin;
  writeOverride(qOf(h).store.dir, how);
  oldDraftOnTarget(fx);
  return { fx, h, old: draftTree(fx, fx.target, fx.origin) };
}

/** Land `branch` the host way (published: a request opened, or the branch pushed); → the pushed head. */
async function publish(fx: Fixture, h: QueueHarness, how: How, branch: string, o: { withoutSpecs?: boolean } = {}): Promise<{ id: string; pushed: string }> {
  const e = await h.add({ branch, session: "s-doc", ...o });
  const ready = await h.waitEntry(e.id, (x) => ["request-review", "requested", "pushed", "landed", "needs-fix", "conflict", "with-chat"].includes(x.state), 30_000);
  if (ready.state === "request-review") await qOf(h).publish(e.id, { title: "Doc", body: "Opened by Sova", draft: false });
  const want = how === "github-pr" ? "requested" : "pushed";
  const published = await h.waitEntry(e.id, (x) => (x.state as string) === want || ["needs-fix", "conflict", "with-chat"].includes(x.state) || (how === "push-branch" && x.state === "request-review" && !!x.reason), 30_000);
  assert.equal(published.state, want, `${published.state}: ${published.reason}`);
  const pushed = git(fx.origin, ["rev-parse", `refs/heads/${branch}`]);
  assert.equal(pushed, git(fx.project, ["rev-parse", `refs/heads/${branch}`]), "the branch is pushed exactly as it is: the pushed head is the chat's head");
  return { id: e.id, pushed };
}

/** The host merges; the request reads landed (github-pr); local main follows origin's. → origin's new target head. */
async function merged(fx: Fixture, h: QueueHarness, how: How, hm: HostMerge, branch: string, id: string): Promise<string> {
  const sha = hostMerges(fx, branch, hm);
  if (how === "github-pr") {
    requestMerged(fx, branch, sha);
    await qOf(h).pollHost();
    const e = await h.waitEntry(id, (x) => x.state === "landed" || x.state === "closed");
    assert.equal(e.state, "landed", `the request reads merged: ${e.state}`);
  }
  await qOf(h).updateLocalMain();
  assert.equal(fx.head(), sha, "local main follows origin's");
  return sha;
}

const claimOn = (fx: Fixture, ref: string, name: string) => git(fx.origin, ["show", `${ref}:.sova/spec/claims/b/${name}.md`], { allowFail: true }) || null;
/** The branch reads merged: a trial merge of it into the target changes nothing (server/nothing-left.ts codeLeft's trial). */
const readsMerged = (fx: Fixture, branch: string) => git(fx.project, ["merge-tree", "--write-tree", fx.target, `refs/heads/${branch}`]).split("\n")[0] === fx.tree();

for (const how of ["github-pr", "push-branch"] as const) {
  for (const hm of ["merge", "squash", "rebase"] as const) {
    test(`${how}, the host merges by ${hm}: set aside, pushed as is, no draft path on the target; catch-up keeps the kept draft; an uncommitted edit lands with Land Again`, async () => {
      const { fx, h, old } = await hostSetup(how);
      const b = fx.branch("doc", { "src/app.txt": APP("line 3 changed") });
      fx.draft(b.checkout, "doc");
      const chat = commitDrafts(b.checkout, "doc: its spec draft");
      const spec = keptFiles(b.checkout, "doc", { receipt: false });

      const first = await publish(fx, h, how, b.branch);
      assertSetAside(b.checkout, b.branch, chat, ["doc"], ["legacy"]);
      assert.deepEqual(draftTree(fx, first.pushed, fx.origin), old, "the pushed head holds no draft of the branch's own");
      assert.notEqual(git(fx.origin, ["log", "--format=%H", first.pushed, "--", `${DRAFTS}/doc`]), "", "the draft's own commits stay in the pushed history");
      assert.match(claimOn(fx, first.pushed, "doc") ?? "", /does its one thing/, "the pushed branch carries the official spec");

      const tip = await merged(fx, h, how, hm, b.branch, first.id);
      // The host's own commit differs from the run's: the draft's work is told what the run published, at the host's commit.
      // A pushed branch is never seen to land, so nothing is told of one.
      const e = await h.waitEntry(first.id, (x) => x.state === (how === "github-pr" ? "landed" : "pushed"));
      assert.deepEqual(landedWorksOf(qOf(h).store.dir, e).map((x) => [x.landed.commit, Object.keys(x.landed.pins), x.landed.open]), how === "github-pr" ? [[tip, ["§b/doc"], { "§b/doc": [] }]] : []);
      assert.deepEqual(draftTree(fx, tip, fx.origin), old, `the host's ${hm} adds no draft path to the target`);
      assert.match(claimOn(fx, tip, "doc") ?? "", /does its one thing/, "the docs reached the target");
      assert.equal(git(fx.origin, ["show", `${tip}:src/app.txt`]), APP("line 3 changed").trim(), "the code reached the target");
      assert.ok(readsMerged(fx, b.branch), `after a host ${hm} the branch reads merged`);
      assert.deepEqual(keptFiles(b.checkout, "doc", { receipt: false }), spec, "the draft stays in the folder");
      assert.deepEqual(await draftsLeft(b.checkout, ancestor), [], "and reads as landed");
      assert.equal(clean(b.checkout), "");

      moveOrigin(fx);
      await qOf(h).updateLocalMain();
      const kept = keptFiles(b.checkout, "doc");
      const up = catchUp(b.checkout, fx.target);
      assert.equal(up.status, 0, up.out);
      assert.deepEqual(keptFiles(b.checkout, "doc"), kept, "a plain catch-up leaves the kept draft as it was");
      assert.equal(clean(b.checkout), "");

      fx.editDraft(b.checkout, "doc", "The doc feature now does two things.");
      fx.noteDraft(b.checkout, "doc");
      assert.equal(clean(b.checkout), "", "an edit to a kept draft is never an uncommitted file");
      fx.commitIn(b.checkout, { "src/list.txt": "alpha\nbravo\ncharlie\ndelta\n" }, "doc: a second thing");
      const second = await publish(fx, h, how, b.branch);
      assert.ok(fx.isAncestor(first.pushed, second.pushed), "Land Again pushes on top of what is there");
      const again = await merged(fx, h, how, hm, b.branch, second.id);
      assert.deepEqual(draftTree(fx, again, fx.origin), old, "still no draft path on the target");
      assert.match(claimOn(fx, again, "doc") ?? "", /now does two things/, "the edit made official");
      assert.equal(git(fx.origin, ["show", `${again}:src/list.txt`]), "alpha\nbravo\ncharlie\ndelta", "the code change reached the target");
      assert.ok(readsMerged(fx, b.branch), "reads merged again");
      assert.match(keptFiles(b.checkout, "doc")["spec/claims/b/doc.md"] ?? "", /now does two things/, "the edit stays in the folder");
      const up2 = catchUp(b.checkout, fx.target);
      assert.equal(up2.status, 0, up2.out);
      assert.match(keptFiles(b.checkout, "doc")["spec/claims/b/doc.md"] ?? "", /now does two things/);
      assert.equal(clean(b.checkout), "");
    });
  }
}

for (const how of ["github-pr", "push-branch"] as const) {
  describe(`${how}: old drafts, and drafts landed without their specs`, () => {
    test("Land Without Its Specs sets the draft aside and makes nothing official; the draft lands later", async () => {
      const { fx, h, old } = await hostSetup(how);
      const b = fx.branch("doc", { "src/app.txt": APP("line 3 changed") });
      fx.draft(b.checkout, "doc");
      const chat = commitDrafts(b.checkout, "doc: its spec draft");
      const spec = keptFiles(b.checkout, "doc", { receipt: false });
      const first = await publish(fx, h, how, b.branch, { withoutSpecs: true });
      assertSetAside(b.checkout, b.branch, chat, ["doc"], ["legacy"]);
      const tip = await merged(fx, h, how, "merge", b.branch, first.id);
      assert.deepEqual(draftTree(fx, tip, fx.origin), old);
      assert.equal(claimOn(fx, tip, "doc"), null, "nothing made official");
      assert.equal(git(fx.origin, ["show", `${tip}:src/app.txt`]), APP("line 3 changed").trim(), "the code landed");
      assert.deepEqual(keptFiles(b.checkout, "doc", { receipt: false }), spec);
      assert.deepEqual(await draftsLeft(b.checkout, ancestor), ["doc"], "the draft still reads as not landed");

      moveOrigin(fx);
      await qOf(h).updateLocalMain();
      const up = catchUp(b.checkout, fx.target);
      assert.equal(up.status, 0, up.out);
      assert.deepEqual(keptFiles(b.checkout, "doc", { receipt: false }), spec, "a catch-up keeps it");

      const later = await publish(fx, h, how, b.branch);
      const tip2 = await merged(fx, h, how, "merge", b.branch, later.id);
      assert.match(claimOn(fx, tip2, "doc") ?? "", /does its one thing/, "the draft landed later");
      assert.deepEqual(draftTree(fx, tip2, fx.origin), old);
      assert.deepEqual(await draftsLeft(b.checkout, ancestor), []);
      assert.equal(clean(b.checkout), "");
    });

    test("an agreed list, first wording and reports beside the draft, ignored or not: published, never pushed, left as they are", async () => {
      for (const ignored of [true, false]) {
        const { fx, h, old } = await hostSetup(how);
        const b = fx.branch("doc", { "src/app.txt": APP("line 3 changed") });
        fx.draft(b.checkout, "doc");
        writeList(b.checkout, "doc");
        writeReports(b.checkout, "doc");
        if (ignored) firstWording(b.checkout, "doc");
        else {
          const dir = join(b.checkout, DRAFTS, "doc");
          mkdirSync(join(dir, "first-wording/claims/b"), { recursive: true });
          writeFileSync(join(dir, "first-wording/claims/b/doc.md"), "# §b/doc\n\nThe doc feature does its one thing.\n");
        }
        if (ignored) commitDrafts(b.checkout, "doc: its spec draft");
        else {
          git(b.checkout, ["add", "--", `${DRAFTS}/doc/draft.json`, `${DRAFTS}/doc/base`, `${DRAFTS}/doc/spec`]);
          git(b.checkout, ["commit", "-q", "-m", "doc: its spec draft"]);
        }
        const before = keptFiles(b.checkout, "doc", { receipt: false });
        const { pushed } = await publish(fx, h, how, b.branch);
        assert.deepEqual(draftTree(fx, pushed, fx.origin), old);
        assert.equal(git(fx.origin, ["log", "--format=%H", pushed, "--", ...["agreed.md", "first-wording", "reports", ".gitignore"].map((n) => `${DRAFTS}/doc/${n}`)]), "", "in no pushed commit");
        assert.match(claimOn(fx, pushed, "doc") ?? "", /does its one thing/);
        assert.ok(before["agreed.md"] && before["first-wording/claims/b/doc.md"] && before["reports/check.md"] && before["reports/worker.md"]);
        assert.deepEqual(keptFiles(b.checkout, "doc", { receipt: false }), before);
        if (ignored) assert.equal(clean(b.checkout), "");
      }
    });

    test("q8: a branch's removal of an old draft lands", async () => {
      const { fx, h } = await hostSetup(how);
      const r = fx.branch("cleanup", { "src/app.txt": APP("line 3 changed") });
      git(r.checkout, ["rm", "-r", "-q", "--", `${DRAFTS}/legacy`]);
      git(r.checkout, ["commit", "-q", "-m", "cleanup: the old draft goes"]);
      const removed = await publish(fx, h, how, r.branch);
      const tip = await merged(fx, h, how, "merge", r.branch, removed.id);
      assert.deepEqual(draftTree(fx, tip, fx.origin), [], "the old draft is gone from the target");
    });

    test("q8: a branch's edit of an old draft is left out of the pushed branch and named", async () => {
      const { fx: fx2, h: h2, old } = await hostSetup(how);
      const md = `${DRAFTS}/legacy/spec/claims/b/legacy.md`;
      const e = fx2.branch("edit", { "src/app.txt": APP("line 3 changed"), [md]: "# §b/legacy\n\nThe branch's word on legacy.\n" });
      const edited = await publish(fx2, h2, how, e.branch);
      assert.deepEqual(draftTree(fx2, edited.pushed, fx2.origin), old, "the pushed branch leaves the old draft as the target has it");
      const tip2 = await merged(fx2, h2, how, "merge", e.branch, edited.id);
      assert.deepEqual(draftTree(fx2, tip2, fx2.origin), old, "the target's old draft unchanged");
      assert.equal(git(fx2.origin, ["show", `${tip2}:src/app.txt`]), APP("line 3 changed").trim());
      const entry = await h2.entry(edited.id);
      const left = entry.landed?.draftsLeftOut ?? (entry as { request?: { draftsLeftOut?: string[] } }).request?.draftsLeftOut;
      assert.deepEqual(left, ["legacy"], `the landing records what was left out: ${JSON.stringify(entry)}`);
      assert.equal(draftsLeftOutWords(left), "Its change to legacy was left out: old drafts on main are only changed there.", "and the card says so");
    });
  });
}
