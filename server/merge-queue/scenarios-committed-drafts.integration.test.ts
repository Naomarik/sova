import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, test } from "node:test";
import { APP, LIST_PLUS, resolution, settled, setup } from "./testing/scenario-kit";
import { git, REPO_ROOT, until } from "./testing/repo";
import type { QueueHarness } from "./testing/harness";
import type { Fixture } from "./testing/repo";
import { draftsLeft } from "../spec-drafts-state";
import { draftsLeftOutWords } from "../../shared/merge-queue";
import { ancestor, assertSetAside, catchUp, claimAt, clean, commitDrafts, DRAFTS, draftTree, firstWording, keptFiles, oldDraftOnTarget, raceInFolder, specKeptInGit, writeList, writeReports } from "./testing/committed-drafts.test.helper";

/**
 * Spec drafts a project keeps in git (al_1 revision 2), landed by the queue on this machine: a merge commit, or one
 * commit per branch. A branch commits its draft; at Land Sova sets it aside on the branch (one commit, the files kept
 * in the folder out of git), makes it official, and the target never gets a draft path. From then on a plain catch-up
 * leaves the kept draft alone, an uncommitted edit to it lands with Land Again, and a draft landed without its specs
 * lands later. Old drafts the target carries are never Sova's to touch; a branch's removal of one lands, its edit is
 * left out and named (q8). The chat acting in the same instant as Land gets "busy", nothing changed. Asserted on trees
 * and files (git ls-tree), never on Sova's messages but the one the card owes the user. The real queue on real git.
 */

type Route = "merge-commit" | "one-commit";
const ROUTES: Route[] = ["merge-commit", "one-commit"];
const routeSetup = (route: Route) => setup(route === "one-commit" ? { merge: { squash: true } } : {});

async function land(h: QueueHarness, branch: string, o: { withoutSpecs?: boolean } = {}) {
  const e = await h.add({ branch, ...o });
  // A conflict waits for the merge thread: it counts as settled here, and fails the landing.
  const done = await h.waitEntry(e.id, (x) => settled(x) || x.state === "conflict");
  assert.equal(done.state, "landed", `${done.state}: ${done.reason}`);
  return done;
}

/** A target that carries old draft `legacy`, and a branch with a code change and its own committed draft `doc`. */
async function committedDraftBranch(fx: Fixture) {
  await specKeptInGit(fx);
  oldDraftOnTarget(fx);
  const old = draftTree(fx, fx.head());
  assert.ok(old.length > 0);
  const b = fx.branch("doc", { "src/app.txt": APP("line 3 changed") });
  fx.draft(b.checkout, "doc");
  const chat = commitDrafts(b.checkout, "doc: its spec draft");
  assert.equal(clean(b.checkout), "", "the chat committed everything");
  return { b, chat, old, spec: keptFiles(b.checkout, "doc", { receipt: false }) };
}

for (const route of ROUTES) {
  describe(`a committed draft landed by the queue (${route})`, () => {
    test("set aside at Land, made official, no draft path on the target; a plain catch-up keeps it; an uncommitted edit lands with Land Again", async () => {
      const { fx, h } = await routeSetup(route);
      const { b, chat, old, spec } = await committedDraftBranch(fx);
      const base = fx.head();
      const done = await land(h, b.branch);
      const tip = fx.head();
      const aside = assertSetAside(b.checkout, b.branch, chat, ["doc"], ["legacy"]);
      assert.equal(git(fx.project, ["rev-parse", `refs/heads/${b.branch}`]), aside, "the set-aside commit is the branch's head");
      assert.equal(done.commit, aside, "the set-aside commit is what landed");
      if (route === "merge-commit") assert.ok(fx.isAncestor(aside, tip), "a merge-commit landing has the branch in the target's history");
      else assert.equal(fx.firstParentSince(base).length, 1, "one commit");
      assert.deepEqual(draftTree(fx, tip), old, "the target's drafts are its old ones, nothing beside them");
      assert.match(claimAt(fx, tip, "doc") ?? "", /The doc feature does its one thing/, "the draft is official on the target");
      assert.equal(claimAt(fx, tip, "legacy"), null, "an old draft is never made official");
      assert.equal(fx.fileAt(tip, "src/app.txt"), APP("line 3 changed"), "the code landed");
      assert.deepEqual(keptFiles(b.checkout, "doc", { receipt: false }), spec, "the draft's files stay in the folder as committed");
      assert.deepEqual(await draftsLeft(b.checkout, ancestor), [], "it reads as landed");
      assert.ok(!existsSync(join(fx.project, DRAFTS, "doc")), "no draft in the target's checkout");

      // Catch up with plain git after the target moved on: the kept draft is untouched.
      fx.moveTargetOutside();
      const landedCopy = keptFiles(b.checkout, "doc");
      const up = catchUp(b.checkout, fx.target);
      assert.equal(up.status, 0, up.out);
      assert.deepEqual(keptFiles(b.checkout, "doc"), landedCopy, "the catch-up left the kept draft as it was");
      assert.equal(clean(b.checkout), "");
      assert.deepEqual(await draftsLeft(b.checkout, ancestor), []);

      // Edit the kept draft where it is (no commit), commit a code change, Land Again.
      fx.editDraft(b.checkout, "doc", "The doc feature now does two things.");
      fx.noteDraft(b.checkout, "doc");
      assert.equal(clean(b.checkout), "", "an edit to a kept draft is never an uncommitted file");
      fx.commitIn(b.checkout, { "src/list.txt": "alpha\nbravo\ncharlie\ndelta\n" }, "doc: a second thing");
      await land(h, b.branch);
      const again = fx.head();
      assert.match(claimAt(fx, again, "doc") ?? "", /now does two things/, "the newer text made official");
      assert.equal(fx.fileAt(again, "src/list.txt"), "alpha\nbravo\ncharlie\ndelta\n", "the code change landed");
      assert.deepEqual(draftTree(fx, again), old, "still no draft path on the target but its old ones");
      assert.match(keptFiles(b.checkout, "doc")["spec/claims/b/doc.md"] ?? "", /now does two things/, "the edit stays in the folder");
      assert.deepEqual(await draftsLeft(b.checkout, ancestor), []);
      assert.equal(clean(b.checkout), "");
      const second = catchUp(b.checkout, fx.target);
      assert.equal(second.status, 0, second.out);
      assert.match(keptFiles(b.checkout, "doc")["spec/claims/b/doc.md"] ?? "", /now does two things/, "a second catch-up keeps it too");
    });

    test("Land Without Its Specs sets the draft aside too and makes nothing official; the draft lands later with a plain Land", async () => {
      const { fx, h } = await routeSetup(route);
      const { b, chat, old, spec } = await committedDraftBranch(fx);
      await land(h, b.branch, { withoutSpecs: true });
      const tip = fx.head();
      assertSetAside(b.checkout, b.branch, chat, ["doc"], ["legacy"]);
      assert.equal(claimAt(fx, tip, "doc"), null, "nothing made official");
      assert.equal(fx.fileAt(tip, "src/app.txt"), APP("line 3 changed"), "the code landed");
      assert.deepEqual(draftTree(fx, tip), old, "no draft path on the target but its old ones");
      assert.deepEqual(keptFiles(b.checkout, "doc", { receipt: false }), spec, "the draft stays in the folder");
      assert.deepEqual(await draftsLeft(b.checkout, ancestor), ["doc"], "and still reads as not landed");

      fx.moveTargetOutside();
      const up = catchUp(b.checkout, fx.target);
      assert.equal(up.status, 0, up.out);
      assert.deepEqual(keptFiles(b.checkout, "doc", { receipt: false }), spec, "a catch-up keeps it");
      assert.equal(clean(b.checkout), "");

      // Later, with nothing new committed: Land makes it official.
      await land(h, b.branch);
      const later = fx.head();
      assert.match(claimAt(fx, later, "doc") ?? "", /does its one thing/, "the draft landed later");
      assert.deepEqual(draftTree(fx, later), old);
      assert.deepEqual(await draftsLeft(b.checkout, ancestor), []);
      assert.equal(clean(b.checkout), "");
    });

    test("q8: a branch that removes an old draft of the target: the removal lands", async () => {
      const { fx, h } = await routeSetup(route);
      await specKeptInGit(fx);
      oldDraftOnTarget(fx);
      const b = fx.branch("cleanup", { "src/app.txt": APP("line 3 changed") });
      git(b.checkout, ["rm", "-r", "-q", "--", `${DRAFTS}/legacy`]);
      git(b.checkout, ["commit", "-q", "-m", "cleanup: the old draft goes"]);
      const chat = git(b.checkout, ["rev-parse", "HEAD"]);
      await land(h, b.branch);
      const tip = fx.head();
      assert.deepEqual(draftTree(fx, tip), [], "the old draft is gone from the target");
      assert.equal(claimAt(fx, tip, "legacy"), null, "and was never made official");
      assert.equal(fx.fileAt(tip, "src/app.txt"), APP("line 3 changed"));
      assert.equal(git(fx.project, ["rev-parse", `refs/heads/${b.branch}`]), chat, "no draft of the branch's own: nothing set aside, no Sova commit on the branch");
    });
  });
}

describe("old drafts on the target, and the folder at the instant of Land", () => {
  test("q8: a branch's edit to an old draft (the target edited it too) is left out and named; the landing goes on", async () => {
    const { fx, h } = await setup();
    await specKeptInGit(fx);
    oldDraftOnTarget(fx);
    const md = `${DRAFTS}/legacy/spec/claims/b/legacy.md`;
    const b = fx.branch("doc", { "src/app.txt": APP("line 3 changed"), [md]: "# §b/legacy\n\nThe branch's word on legacy.\n" });
    fx.draft(b.checkout, "doc");
    const chat = commitDrafts(b.checkout, "doc: its spec draft");
    // Edited on the target outside the queue as well (forced: the main checkout ignores its drafts folder, q4): a
    // conflict in draft files only.
    writeFileSync(join(fx.project, md), "# §b/legacy\n\nThe target's word on legacy.\n");
    git(fx.project, ["add", "-f", "--", md]);
    git(fx.project, ["commit", "-q", "-m", "outside the queue: the target's word on legacy"]);
    const targetDrafts = draftTree(fx, fx.head());
    const done = await land(h, b.branch);
    const tip = fx.head();
    assertSetAside(b.checkout, b.branch, chat, ["doc"], ["legacy"]);
    assert.deepEqual(draftTree(fx, tip), targetDrafts, "the target's old draft as the target had it");
    assert.match(fx.fileAt(tip, md) ?? "", /The target's word/);
    assert.equal(claimAt(fx, tip, "legacy"), null, "never made official");
    assert.match(claimAt(fx, tip, "doc") ?? "", /does its one thing/, "the branch's own draft made official");
    assert.equal(fx.fileAt(tip, "src/app.txt"), APP("line 3 changed"));
    assert.deepEqual(done.landed?.draftsLeftOut, ["legacy"], "the landing records what was left out");
    assert.equal(draftsLeftOutWords(done.landed?.draftsLeftOut), "Its change to legacy was left out: old drafts on main are only changed there.", "and the card says so");
  });

  test("a branch with no draft in git (none, or drafts the project ignores): no Sova commit on the branch, the landing as before", async () => {
    for (const kind of ["no spec", "ignored drafts"] as const) {
      const { fx, h } = await setup();
      if (kind === "ignored drafts") await fx.withSpec();
      const b = fx.branch("plain", { "src/app.txt": APP("line 3 changed") });
      if (kind === "ignored drafts") fx.draft(b.checkout, "plain");
      const chat = git(b.checkout, ["rev-parse", "HEAD"]);
      const done = await land(h, b.branch);
      assert.equal(git(fx.project, ["rev-parse", `refs/heads/${b.branch}`]), chat, `${kind}: the branch is as the chat left it`);
      assert.equal(done.commit, chat, kind);
      assert.ok(fx.isAncestor(chat, fx.head()), kind);
      assert.deepEqual(draftTree(fx, fx.head()), [], kind);
      if (kind === "ignored drafts") assert.match(claimAt(fx, fx.head(), "plain") ?? "", /does its one thing/, "an untracked draft lands as in Sova's own project");
    }
  });

  test("a code conflict the merge thread resolves: the resolution of the set-aside commit lands, no draft path on the target", async () => {
    let called = 0;
    const { fx, h } = await setup({}, {
      thread: {
        conflict: async (h, e, ev) => {
          called++;
          assert.deepEqual(ev.files, ["src/list.txt"], "only the code conflicts, never a draft");
          const c = resolution(h.fx, e.commit, "src/list.txt", LIST_PLUS("delta\necho"));
          await h.resolve(e.id, { verdict: "no-behaviour-change", files: ["src/list.txt"], ours: "master adds delta", theirs: "the branch adds echo", proposal: "keep both", commit: c });
        },
      },
    });
    await specKeptInGit(fx);
    oldDraftOnTarget(fx);
    const old = draftTree(fx, fx.head());
    const a = fx.branch("a", { "src/list.txt": LIST_PLUS("delta") });
    const b = fx.branch("doc", { "src/list.txt": LIST_PLUS("echo") });
    fx.draft(b.checkout, "doc");
    const chat = commitDrafts(b.checkout, "doc: its spec draft");
    const ea = await h.add({ branch: a.branch });
    await h.pause("doc waits until a landed");
    const eb = await h.add({ branch: b.branch });
    assertSetAside(b.checkout, b.branch, chat, ["doc"], ["legacy"]);
    assert.equal((await h.waitEntry(ea.id, settled)).state, "landed");
    await h.resume();
    const done = await h.waitEntry(eb.id, settled);
    assert.equal(done.state, "landed", `${done.state}: ${done.reason}`);
    assert.equal(called, 1);
    const tip = fx.head();
    assert.equal(fx.fileAt(tip, "src/list.txt"), LIST_PLUS("delta\necho"));
    assert.deepEqual(draftTree(fx, tip), old, "no draft path on the target but its old ones");
    assert.match(claimAt(fx, tip, "doc") ?? "", /does its one thing/, "the draft made official");
    assert.equal(claimAt(fx, tip, "legacy"), null);
    assert.deepEqual(await draftsLeft(b.checkout, ancestor), []);
    const up = catchUp(b.checkout, fx.target);
    assert.equal(up.status, 0, up.out);
    assert.ok(existsSync(join(b.checkout, DRAFTS, "doc", "draft.json")), "a catch-up keeps the kept draft");
  });

  test("a Land of a commit below the tip (no set-aside there): the safety net still leaves the drafts out of the target", async () => {
    const { fx, h } = await setup();
    const { b, chat, old } = await committedDraftBranch(fx);
    const later = fx.commitIn(b.checkout, { "src/list.txt": "alpha\nbravo\ncharlie\nlater\n" }, "doc: later work");
    const e = await h.add({ branch: b.branch, commit: chat });
    const done = await h.waitEntry(e.id, (x) => settled(x) || x.state === "conflict");
    assert.equal(done.state, "landed", `${done.state}: ${done.reason}`);
    assert.equal(done.commit, chat, "the commit Land named");
    assert.equal(git(fx.project, ["rev-parse", `refs/heads/${b.branch}`]), later, "the branch untouched: only a tip is set aside");
    const tip = fx.head();
    assert.deepEqual(draftTree(fx, tip), old, "no draft path on the target but its old ones");
    assert.match(claimAt(fx, tip, "doc") ?? "", /does its one thing/, "the draft made official");
    assert.equal(fx.fileAt(tip, "src/list.txt"), "alpha\nbravo\ncharlie\n", "only what Land named");
  });

  test("a15: a one-commit Land below the tip leaves the draft in the branch's git; once the folder is at rest after the landing, Sova sets it aside", async () => {
    const { fx, h } = await setup({ merge: { squash: true } });
    const { b, chat, old } = await committedDraftBranch(fx);
    const later = fx.commitIn(b.checkout, { "src/list.txt": "alpha\nbravo\ncharlie\nlater\n" }, "doc: later work");
    const e = await h.add({ branch: b.branch, commit: chat });
    const done = await h.waitEntry(e.id, (x) => settled(x) || x.state === "conflict");
    assert.equal(done.state, "landed", `${done.state}: ${done.reason}`);
    assert.deepEqual(draftTree(fx, fx.head()), old);
    // The after-landing pass (server/settle-drafts.ts) runs in the background: wait for its commit.
    await until("the safety net set the draft aside", () => git(b.checkout, ["ls-files", "--", `${DRAFTS}/doc`]) === "" || null, 30_000);
    assertSetAside(b.checkout, b.branch, later, ["doc"], ["legacy"]);
    assert.deepEqual(await draftsLeft(b.checkout, ancestor), [], "it reads as landed");
    fx.moveTargetOutside();
    const up = catchUp(b.checkout, fx.target);
    assert.equal(up.status, 0, up.out);
    assert.ok(existsSync(join(b.checkout, DRAFTS, "doc", "spec/claims/b/doc.md")), "a catch-up keeps it from then on");
  });

  test("the chat's typed go-ahead (worktree land) sets the drafts aside as the Land button does", async () => {
    const { fx, h } = await setup();
    const { b, chat, old } = await committedDraftBranch(fx);
    const did = await h.typed({ branch: b.branch, commit: chat });
    assert.ok(did.some((d) => /queued/.test(d)), did.join("; "));
    const v = await h.view();
    const id = [...v.checking, ...v.waiting].find((x) => x.branch === b.branch)?.id ?? v.current?.entry;
    assert.ok(id, "an entry");
    const done = await h.waitEntry(id, (x) => settled(x) || x.state === "conflict");
    assert.equal(done.state, "landed", `${done.state}: ${done.reason}`);
    const aside = assertSetAside(b.checkout, b.branch, chat, ["doc"], ["legacy"]);
    assert.equal(done.commit, aside, "the set-aside commit is what landed");
    assert.deepEqual(draftTree(fx, fx.head()), old);
    assert.match(claimAt(fx, fx.head(), "doc") ?? "", /does its one thing/);
  });

  test("an agreed list and reports beside the draft never count as uncommitted files, with no ignore file at all: Land taken, kept and in no commit", async () => {
    const { fx, h } = await setup();
    const { b, old } = await committedDraftBranch(fx);
    writeList(b.checkout, "doc");
    writeReports(b.checkout, "doc");
    mkdirSync(join(b.checkout, DRAFTS, "doc", "first-wording/claims/b"), { recursive: true });
    writeFileSync(join(b.checkout, DRAFTS, "doc", "first-wording/claims/b/doc.md"), "# §b/doc\n\nThe doc feature does its one thing.\n");
    assert.match(clean(b.checkout), /agreed\.md/, "Git still shows them");
    await land(h, b.branch);
    assert.deepEqual(draftTree(fx, fx.head()), old);
    assert.equal(git(fx.project, ["log", "--all", "--format=%H", "--", `${DRAFTS}/doc/agreed.md`, `${DRAFTS}/doc/first-wording`, `${DRAFTS}/doc/reports`, `${DRAFTS}/doc/.gitignore`]), "", "in no commit of any branch");
    const kept = keptFiles(b.checkout, "doc");
    assert.equal(kept["agreed.md"], "- A1. x\n");
    assert.match(kept["first-wording/claims/b/doc.md"] ?? "", /does its one thing/);
    assert.equal(kept["reports/worker.md"], "# Report: worker\n");
    assert.equal(kept["reports/division.md"], "- A1: worker\n");
    assert.equal(kept["reports/check.md"], "checked\n");
    assert.deepEqual(await draftsLeft(b.checkout, ancestor), []);
  });

  test("kept-beside files tracked, staged or modified in Git never count as uncommitted at Land; a non-covering ignore file changes nothing", async () => {
    for (const mode of ["tracked-modified", "staged", "non-covering-ignore"] as const) {
      const { fx, h } = await setup();
      const { b, old } = await committedDraftBranch(fx);
      writeList(b.checkout, "doc");
      writeReports(b.checkout, "doc");
      if (mode === "tracked-modified") {
        git(b.checkout, ["add", "-f", "--", `${DRAFTS}/doc/agreed.md`, `${DRAFTS}/doc/reports`]);
        git(b.checkout, ["commit", "-q", "-m", "doc: kept files tracked"]);
        writeFileSync(join(b.checkout, DRAFTS, "doc", "agreed.md"), "- A1. changed\n");
      } else if (mode === "staged") {
        git(b.checkout, ["add", "-f", "--", `${DRAFTS}/doc/agreed.md`, `${DRAFTS}/doc/reports`]);
      } else {
        writeFileSync(join(b.checkout, DRAFTS, "doc", ".gitignore"), "# covers nothing\n");
      }
      await land(h, b.branch);
      assert.deepEqual(draftTree(fx, fx.head()), old, mode);
      assert.equal(readFileSync(join(b.checkout, DRAFTS, "doc", "reports", "check.md"), "utf8"), "checked\n", mode);
    }
  });

  test("the folder busy at Land (git's index lock): refused as busy, nothing changed; Land afterwards goes through", async () => {
    const { fx, h } = await setup();
    const { b, chat, spec } = await committedDraftBranch(fx);
    const lock = `${git(b.checkout, ["rev-parse", "--path-format=absolute", "--git-path", "index"])}.lock`;
    mkdirSync(dirname(lock), { recursive: true });
    writeFileSync(lock, "");
    const target = fx.head();
    const r = await h.tryAdd({ branch: b.branch });
    assert.equal(r.ok, false, "refused");
    if (!r.ok) assert.match(r.message, /busy/i, r.message);
    assert.equal(git(fx.project, ["rev-parse", `refs/heads/${b.branch}`]), chat, "the branch unchanged");
    assert.equal(fx.head(), target, "the target unchanged");
    assert.notEqual(git(b.checkout, ["ls-files", "--", `${DRAFTS}/doc`]), "", "the draft still tracked");
    assert.deepEqual(keptFiles(b.checkout, "doc", { receipt: false }), spec);
    assert.ok(!existsSync(join(b.checkout, DRAFTS, "doc", ".gitignore")), "no ignore file left behind");
    rmSync(lock);
    assert.equal(clean(b.checkout), "", "nothing changed in the folder");
    await land(h, b.branch);
    assertSetAside(b.checkout, b.branch, chat, ["doc"], ["legacy"]);
  });

  test("the chat commits in the same instant as Land: refused as busy, nothing changed", async () => {
    const { fx, h } = await setup();
    const { b, chat, spec } = await committedDraftBranch(fx);
    const marker = raceInFolder(fx, b.checkout, "echo chat > chat.txt && git add chat.txt && git commit -q -m 'chat: same instant'");
    const target = fx.head();
    const r = await h.tryAdd({ branch: b.branch });
    assert.ok(existsSync(marker), "the race was staged: the chat committed while Sova's private index was written");
    assert.equal(r.ok, false, "refused");
    if (!r.ok) assert.match(r.message, /busy/i, r.message);
    const head = git(b.checkout, ["rev-parse", "HEAD"]);
    assert.equal(git(b.checkout, ["log", "-1", "--format=%s", head]), "chat: same instant", "the branch holds the chat's commit, nothing of Sova's");
    assert.equal(git(b.checkout, ["rev-parse", "HEAD^"]), chat);
    assert.equal(fx.head(), target, "the target unchanged");
    assert.notEqual(git(b.checkout, ["ls-files", "--", `${DRAFTS}/doc`]), "", "the draft still tracked");
    assert.deepEqual(keptFiles(b.checkout, "doc", { receipt: false }), spec);
    assert.ok(!existsSync(join(b.checkout, DRAFTS, "doc", ".gitignore")), "no ignore file left behind");
    assert.equal(clean(b.checkout), "", "nothing changed in the folder");
  });

  test("the chat stages a file in the same instant as Land: Sova's commit takes only the drafts, the file stays staged and lands nowhere", async () => {
    const { fx, h } = await setup();
    const { b, chat, old } = await committedDraftBranch(fx);
    const marker = raceInFolder(fx, b.checkout, "echo chat > staged.txt && git add staged.txt");
    const e = await h.add({ branch: b.branch });
    // The run then finds the staged file and hands the branch back to its chat, as for any uncommitted file.
    const done = await h.waitEntry(e.id, (x) => settled(x) || x.state === "conflict");
    assert.ok(existsSync(marker), "the race was staged");
    const aside = git(fx.project, ["rev-parse", `refs/heads/${b.branch}`]);
    assert.equal(git(b.checkout, ["rev-parse", `${aside}^`]), chat);
    const changed = git(b.checkout, ["diff", "--name-only", chat, aside]).split("\n").filter(Boolean);
    assert.ok(changed.length > 0 && changed.every((p) => p.startsWith(`${DRAFTS}/doc/`)), `only the draft left git: ${JSON.stringify(changed)}`);
    assert.equal(git(b.checkout, ["diff", "--cached", "--name-only"]), "staged.txt", "the chat's file is still staged, and only it");
    assert.equal(fx.fileAt(fx.head(), "staged.txt"), null, "the chat's file landed nowhere");
    assert.equal(done.commit, aside);
    assert.deepEqual(draftTree(fx, fx.head()), old, "no draft path on the target but its old ones");
  });

  test("the chat's own draft tool, in the branch folder, reads the landed draft as promoted; an edit brings it back", async () => {
    const { fx, h } = await setup();
    const { b } = await committedDraftBranch(fx);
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
    const st = core("status", "doc");
    assert.ok(st.ids.length > 0 && st.ids.every((i: { current: string }) => i.current === "already-current"), JSON.stringify(st.ids));
    assert.equal(st.landed?.commit, tip, "the receipt names the landing's commit");
    assert.equal(clean(b.checkout), "", "reading it changed nothing");
    fx.editDraft(b.checkout, "doc", "The doc feature now does two things.");
    const again = (core("drafts").drafts as { name: string; pending: string[] }[]).find((d) => d.name === "doc");
    assert.deepEqual(again?.pending, ["§b/doc"], JSON.stringify(again));
  });
});
