import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";
import { APP, settled, setup, STATE } from "./testing/scenario-kit";
import { type Fixture, git } from "./testing/repo";
import { commitDrafts, specKeptInGit } from "./testing/committed-drafts.test.helper";
import { compareVersion } from "../spec-comparison";
import { projectKey } from "./store";
import { LANDED_DRAFTS_FILE, type LandedDraftsRecord } from "./landed-drafts";
import { landedWorksOf, landingsOnFile, tellLanded } from "./landed-works";

/** What a landing says to a piece of work's record: the real queue on the real run, on real git. */

const FIND = "find_3f9a1c2b-7d4e-4a60-9b1c-2f0e5d6a7b8c";
const draftFile = (checkout: string, name: string) => join(checkout, ".sova/spec/drafts", name, "draft.json");
const workOf = (checkout: string, name: string): string => JSON.parse(readFileSync(draftFile(checkout, name), "utf8")).work;
/** A branch with one draft of a new promise, a difference open on it when asked. */
function branchWith(fx: Fixture, name: string, open: string[] = [], app = "line 3 changed") {
  const b = fx.branch(name, { "src/app.txt": APP(app) });
  fx.draft(b.checkout, name);
  if (open.length) {
    const file = join(b.checkout, ".sova/spec/drafts", name, `spec/claims/b/${name}.json`), id = `§b/${name}`;
    const records = JSON.parse(readFileSync(file, "utf8"));
    writeFileSync(file, `${JSON.stringify({ [id]: { ...records[id], openFindings: open } }, null, 2)}\n`);
    fx.noteDraft(b.checkout, name);
  }
  return b;
}
const dirOf = (fx: Fixture) => join(STATE, "merge-queue", projectKey(fx.project));

describe("what a landing tells the work's record", () => {
  test("a run that landed says its promises, their versions and what is open on each; the same is read from the files alone", async () => {
    const { fx, h } = await setup();
    await fx.withSpec();
    const b = branchWith(fx, "doc", [FIND]);
    const landed = await h.waitEntry((await h.add({ branch: b.branch })).id, settled), run = landed.runs.at(-1)!;
    assert.equal(landed.state, "landed", `${landed.state}: ${landed.reason}`);
    const kept = (JSON.parse(readFileSync(join(h.runDir(run), LANDED_DRAFTS_FILE), "utf8")) as LandedDraftsRecord).drafts.doc!;
    assert.deepEqual([kept.work, kept.open], [workOf(b.checkout, "doc"), { "§b/doc": [FIND] }]);
    const want = [{ work: kept.work, landed: { root: b.checkout, run, target: fx.target, commit: fx.head(), landedAt: landed.landed!.at, approvedAt: landed.approval.at, pins: kept.pins, open: kept.open } }];
    assert.deepEqual(landedWorksOf(dirOf(fx), landed), want);
    assert.ok(Object.keys(kept.pins!).includes("§b/doc"));
    // A start where the line is missing reads the same from the history.
    const told: unknown[] = [];
    await tellLanded(dirOf(fx), landingsOnFile(dirOf(fx)), async (work, l) => void told.push({ work, landed: l }), assert.fail);
    assert.deepEqual(told, want);
    // One that can't be told doesn't stop the rest.
    const said: string[] = [];
    await tellLanded(dirOf(fx), [landed, landed], async () => { throw new Error("no room"); }, (s) => said.push(s));
    assert.equal(said.length, 2);
  });

  test("a promise with nothing open says so; one approved before it had an identity takes the folder's, while it is still as it landed", async () => {
    const { fx, h } = await setup();
    await fx.withSpec();
    const b = branchWith(fx, "old"), file = draftFile(b.checkout, "old"), { work, ...without } = JSON.parse(readFileSync(file, "utf8"));
    writeFileSync(file, `${JSON.stringify(without, null, 2)}\n`);
    const landed = await h.waitEntry((await h.add({ branch: b.branch })).id, settled);
    assert.deepEqual(landedWorksOf(dirOf(fx), landed), [], "no work named anywhere: nothing is said");
    writeFileSync(file, `${JSON.stringify({ ...JSON.parse(readFileSync(file, "utf8")), work }, null, 2)}\n`);
    assert.deepEqual(landedWorksOf(dirOf(fx), landed).map((x) => [x.work, x.landed.open]), [[work, { "§b/old": [] }]]);
    fx.editDraft(b.checkout, "old", "Something newer.");
    assert.deepEqual(landedWorksOf(dirOf(fx), landed), [], "edited since: it isn't what landed");
  });

  test("two drafts of one branch are told each to its own work; one that can't take it stops neither the other nor a later branch", async () => {
    const { fx, h } = await setup();
    await fx.withSpec();
    const b = branchWith(fx, "one");
    fx.draft(b.checkout, "two");
    const e = await h.waitEntry((await h.add({ branch: b.branch })).id, settled), told: string[] = [], said: string[] = [];
    assert.equal(e.state, "landed", `${e.state}: ${e.reason}`);
    const [one, two] = ["one", "two"].map((name) => workOf(b.checkout, name));
    assert.deepEqual(landedWorksOf(dirOf(fx), e).map((x) => [x.work, Object.keys(x.landed.pins)]), [[one, ["§b/one"]], [two, ["§b/two"]]]);
    await tellLanded(dirOf(fx), [e], async (work) => { if (work === one) throw new Error("damaged"); told.push(work); }, (s) => said.push(s));
    assert.deepEqual([told, said.length], [[two], 1]);
  });

  for (const kept of ["ignored by Git", "in Git"] as const) test(`a label the landing gave a record that had none reads as landed in the branch's folder, never as a conflict: drafts ${kept}`, async () => {
    const { fx, h } = await setup();
    await (kept === "in Git" ? specKeptInGit(fx) : fx.withSpec());
    const b = fx.branch("bare", { "src/app.txt": APP("line 3 changed") }), id = "§b/bare";
    fx.draft(b.checkout, "bare");
    const file = join(b.checkout, ".sova/spec/drafts/bare/spec/claims/b/bare.json"), { authority: _, ...record } = JSON.parse(readFileSync(file, "utf8"))[id];
    writeFileSync(file, `${JSON.stringify({ [id]: record }, null, 2)}\n`);
    fx.noteDraft(b.checkout, "bare");
    if (kept === "in Git") commitDrafts(b.checkout, "bare: its draft");
    const e = await h.waitEntry((await h.add({ branch: b.branch })).id, settled);
    assert.equal(e.state, "landed", `${e.state}: ${e.reason}`);
    assert.equal(JSON.parse(fx.fileAt(fx.head(), ".sova/spec/claims/b/bare.json")!)[id].authority, "accepted");
    git(b.checkout, ["merge", "-q", "--no-edit", fx.target]);
    assert.equal(JSON.parse(readFileSync(file, "utf8"))[id].authority, undefined, "the draft's own record stays as it was");
    assert.equal(compareVersion(b.checkout, "bare", id)!.status, "current");
  });

  test("a run whose check failed after it made the specs official says nothing, nor does merging that branch by hand", async () => {
    const { fx, h } = await setup();
    await fx.withSpec();
    const b = fx.branch("red", { "src/app.txt": APP("line 3 changed"), "tests/b.txt": "fail\n" });
    fx.draft(b.checkout, "red");
    const e = await h.waitEntry((await h.add({ branch: b.branch })).id, settled), before = fx.head();
    assert.notEqual(e.state, "landed");
    const kept = JSON.parse(readFileSync(join(h.runDir(e.runs.at(-1)!), LANDED_DRAFTS_FILE), "utf8")) as LandedDraftsRecord;
    assert.ok(kept.drafts.red!.pins!["§b/red"], "the run had made it official in its own copy");
    const told: unknown[] = [], tell = async () => tellLanded(dirOf(fx), [...landingsOnFile(dirOf(fx)), await h.entry(e.id)], async (work) => void told.push(work), assert.fail);
    await tell();
    git(fx.project, ["merge", "-q", "--no-ff", "-m", "by hand", b.branch]);
    assert.notEqual(fx.head(), before);
    await h.queue().view({ fresh: true });
    await tell();
    assert.deepEqual(told, []);
  });

  test("Land without specs, and anything but the run that landed, certify nothing", async () => {
    const { fx, h } = await setup();
    await fx.withSpec();
    const b = branchWith(fx, "bare");
    const bare = await h.waitEntry((await h.add({ branch: b.branch, withoutSpecs: true })).id, settled);
    assert.equal(bare.state, "landed", `${bare.state}: ${bare.reason}`);
    assert.deepEqual(landedWorksOf(dirOf(fx), bare), []);
    const good = branchWith(fx, "good", [], "line 3 again");
    const landed = await h.waitEntry((await h.add({ branch: good.branch })).id, settled);
    assert.equal(landedWorksOf(dirOf(fx), landed).length, 1);
    // The same run's files, had it not landed or had something else landed.
    for (const other of [{ ...landed, state: "with-chat" as const }, { ...landed, landed: { ...landed.landed!, sha: "f".repeat(40) } }, { ...landed, runs: [] }, { ...landed, landed: undefined }])
      assert.deepEqual(landedWorksOf(dirOf(fx), other), []);
    assert.ok(existsSync(join(h.runDir(landed.runs.at(-1)!), LANDED_DRAFTS_FILE)));
  });
});
