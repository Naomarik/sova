import assert from "node:assert/strict";
import { existsSync, writeFileSync } from "node:fs";
import { describe, test } from "node:test";
import { keepLocalObservations, nameTestsInCheckFile, namedTestsOf, readLocalObservations, type TestResult } from "../../pi-config/extensions/spec/core/checks.mjs";
import { observationStoreOf } from "../spec-observations";
import { APP, settled, setup } from "./testing/scenario-kit";
import { git } from "./testing/repo";
import type { QueueHarness } from "./testing/harness";
import type { Fixture } from "./testing/repo";

/**
 * Named-test results through the real queue on a real repository: a landing's own check run keeps what it observed at
 * once, at the commit it tested, in this machine's local store; the NEXT ordinary landing shares the rows of the
 * revision it builds on into the spec's check file, as part of its one spec commit; and nothing else ever does.
 */

const TOP = "§a/top";
const FILE = "tests/a.txt";
const CASE = "tests/a.txt > a.txt";
const CHECKS = ".sova/spec/checks/a/top.json";
/** This project's own local store, by the id its queue entries carry: the state folder is shared by every fixture of
 *  the file, so a store is only ever found by its project, never by listing the folder. */
function storeOf(project: string): string {
  const file = observationStoreOf(project);
  assert.ok(file, `a store path for project ${project}`);
  return file;
}
const local = (store: string): TestResult[] => {
  assert.ok(existsSync(store), "the project's store exists");
  const read = readLocalObservations(store);
  assert.equal(read.problem, undefined);
  return read.observations;
};
const sharedAt = (fx: Fixture, ref: string): TestResult[] => namedTestsOf(new Map(Object.entries((JSON.parse(fx.fileAt(ref, CHECKS) ?? "{}") as { tests?: Record<string, { named: string[]; results: TestResult[] }> }).tests ?? {})), TOP).results;
const docsOf = (h: QueueHarness, run: string) => h.run(run).steps.find((s) => s.kind === "docs");
const subjects = (fx: Fixture, from: string, to: string) => git(fx.project, ["log", "--format=%s", `${from}..${to}`]).split("\n").filter(Boolean);

/** A project with a spec whose one promise names a test file and a test in it, and a runner that reports per file. */
async function named(): Promise<{ fx: Fixture; h: QueueHarness }> {
  const { fx, h } = await setup({ files: { "unit.by-file": "1\n" } });
  await fx.withSpec();
  fx.commitIn(fx.project, { [CHECKS]: nameTestsInCheckFile(undefined, { [TOP]: [FILE, CASE, "tests/never-run.txt"] }) }, "fixture: the promise names its tests");
  return { fx, h };
}
async function land(fx: Fixture, h: QueueHarness, name: string, line: string) {
  const b = fx.branch(name, { "src/app.txt": APP(line) });
  const e = await h.add({ branch: b.branch });
  const done = await h.waitEntry(e.id, settled);
  assert.equal(done.state, "landed", `${done.state}: ${done.reason}`);
  return { run: done.run!, tip: fx.head(), store: storeOf(done.project) };
}

describe("named-test results through the queue", () => {
  test("a landing's check run keeps what it observed at once, at the commit it tested; with no draft and nothing to share its docs step skips as before", async () => {
    const { fx, h } = await named();
    const before = fx.head();
    const one = await land(fx, h, "one", "line 3 by one");
    assert.equal(docsOf(h, one.run)?.result, "skipped", "no draft and no observation at the revision it builds on: nothing to make official");
    assert.deepEqual(subjects(fx, before, one.tip).filter((s) => s.startsWith("Spec:")), [], "and no spec commit");
    assert.deepEqual(sharedAt(fx, one.tip), [], "the shared check data holds no result: the run that tested this commit could not write into it");
    const rows = local(one.store);
    assert.deepEqual(rows.map((r) => [r.test, r.state, r.revision]), [[FILE, "passing", one.tip], [CASE, "passing", one.tip]], "kept locally, at the tested commit, for the named tests that ran — and none for the one that did not");
    assert.match(rows[0]!.day, /^\d{4}-\d{2}-\d{2}$/);
  });

  test("the next ordinary landing shares the prior revision's results as its one spec commit, with no draft; its own results stay local", async () => {
    const { fx, h } = await named();
    const one = await land(fx, h, "one", "line 3 by one");
    const two = await land(fx, h, "two", "line 3 by two");
    assert.equal(docsOf(h, two.run)?.result, "passed", "a results-only landing still makes its spec commit at the docs step");
    const made = subjects(fx, one.tip, two.tip).filter((s) => s.startsWith("Spec:"));
    assert.equal(made.length, 1, `exactly one spec commit: ${made.join(" | ")}`);
    assert.deepEqual(git(fx.project, ["diff", "--name-only", `${two.tip}~1`, two.tip]).split("\n").filter(Boolean), [CHECKS], "and it changes the check file, nothing else");
    assert.deepEqual(sharedAt(fx, two.tip).map((r) => [r.test, r.state, r.revision]), [[FILE, "passing", one.tip], [CASE, "passing", one.tip]], "the rows of the revision it builds on, at that revision");
    // What ran at the second landing's own commit is local until a later landing carries it.
    assert.equal(two.store, one.store, "one project, one store");
    assert.deepEqual(local(two.store).filter((r) => r.revision === two.tip).map((r) => r.test), [FILE, CASE]);
    assert.ok(sharedAt(fx, two.tip).every((r) => r.revision !== two.tip), "a landing never shares the results of its own commit");
  });

  test("only the revision the landing builds on is shared: results kept at an older ancestor stay local", async () => {
    const { fx, h } = await named();
    const old = fx.head();
    const one = await land(fx, h, "one", "line 3 by one");
    // The store holds a failure at an older ancestor and nothing at the head the next landing builds on.
    const file = one.store;
    const day = local(file)[0]!.day;
    writeFileSync(file, JSON.stringify({ format: "spec-observations-1", observations: [] }));
    assert.equal(keepLocalObservations(file, [{ test: FILE, state: "failed", revision: old, day }]).added, 1);
    const two = await land(fx, h, "two", "line 3 by two");
    assert.equal(docsOf(h, two.run)?.result, "skipped", "nothing was observed at the revision it builds on");
    assert.deepEqual(sharedAt(fx, two.tip), [], "an older ancestor's results are carried by the history but are not this landing's to share");
    assert.deepEqual(subjects(fx, one.tip, two.tip).filter((s) => s.startsWith("Spec:")), []);
    assert.ok(local(file).some((r) => r.revision === old && r.state === "failed"), "they stay in the local store");
  });
});
