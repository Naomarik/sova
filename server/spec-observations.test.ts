// What a test run observed for the tests a project's promises name: the rule that turns a runner's report into
// observations, and the wrapper that keeps them at once in the local store. Nothing is guessed: every case below that
// "yields nothing" is one where a weaker rule would have invented a pass. Real repositories in a temp folder.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import { nameTestsInCheckFile, readLocalObservations, testStateAt } from "../pi-config/extensions/spec/core/checks.mjs";
import { cleanRevisionOf, observationsFromReport, observationStoreOf, observationsToShare, observed, readRunFacts, testInFile, TEST_IN_FILE, utcDayOf, type RunFacts } from "./spec-observations";
import { stateRoot } from "./state-root";

const tmp = realpathSync(mkdtempSync(join(tmpdir(), "sova-spec-observations-")));
after(() => rmSync(tmp, { recursive: true, force: true }));
let n = 0;
const put = (root: string, rel: string, text: string): void => { mkdirSync(dirname(join(root, rel)), { recursive: true }); writeFileSync(join(root, rel), text); };
const git = (root: string, ...args: string[]): string =>
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", "-c", "init.defaultBranch=main", "-C", root, ...args], { encoding: "utf8" }).trim();

const R = "a".repeat(40);
const DAY = "2026-12-14";
const FILE = "server/build.test.ts";
const CASE = testInFile(FILE, "build > runs once");
const at = (report: RunFacts | null, named: string[], exit: number | null = 0) => observationsFromReport(report, { exit, revision: R, day: DAY, named }).map((r) => [r.test, r.state]);
const ran = (more: Partial<RunFacts> = {}): RunFacts => ({ ranFiles: [FILE], failingFiles: [], failures: [], passedByFile: { [FILE]: ["build > runs once"] }, ...more });

test("a project's store is one file under the server's state, whatever its id looks like", () => {
  const dir = join(stateRoot(), "spec-observations");
  assert.equal(observationStoreOf("proj_1a2b"), join(dir, "proj_1a2b.json"));
  // A project the queue knows by its folder has that path for an id: it names a file by its digest, never a place.
  const byPath = observationStoreOf("/home/someone/work/../../etc/project");
  assert.match(byPath ?? "", /spec-observations\/by-[0-9a-f]{40}\.json$/);
  assert.equal(dirname(byPath!), dir);
  assert.equal(observationStoreOf("/home/someone/work/../../etc/project"), byPath, "the same id is the same store");
  assert.notEqual(observationStoreOf("/home/someone/other"), byPath);
  assert.equal(dirname(observationStoreOf("../escape")!), dir);
  assert.equal(observationStoreOf(""), null);
});

test("a test in its file is named by the file, a fixed separator and the runner's exact name", () => {
  assert.equal(TEST_IN_FILE, " > ");
  assert.equal(CASE, "server/build.test.ts > build > runs once");
  // The identity is built, never split back: a name holding the separator is still one test of that one file.
  assert.equal(testInFile("a.test.ts", "x > y > z"), "a.test.ts > x > y > z");
});

test("a named test passes when the runner named it as passed under its file, and a named file when the run exited 0 with a pass in it", () => {
  assert.deepEqual(at(ran(), [FILE, CASE]), [[CASE, "passing"], [FILE, "passing"]]);
  const [row] = observationsFromReport(ran(), { exit: 0, revision: R, day: DAY, named: [CASE] });
  assert.deepEqual(row, { test: CASE, state: "passing", revision: R, day: DAY }, "an observation holds the test, the outcome, the revision and the day, nothing else");
});

test("a failure is kept for the test the runner named and for its file", () => {
  const failed = ran({ failingFiles: [FILE], failures: [{ name: "build > runs once", file: FILE }], passedByFile: { [FILE]: ["build > other"] } });
  assert.deepEqual(at(failed, [FILE, CASE, testInFile(FILE, "build > other")], 1), [[CASE, "failed"], [FILE, "failed"]], "a passed name under a file that failed is no observation");
  // A name the runner reported as both failed and passed in one run is failed.
  assert.deepEqual(at(ran({ failures: [{ name: "build > runs once", file: FILE }] }), [CASE], 1), [[CASE, "failed"]]);
  // A file that crashed with no failing test named is failed as a file; its tests have no result of their own.
  assert.deepEqual(at({ ranFiles: [FILE], failingFiles: [FILE], failures: [{ name: FILE, file: FILE }] }, [FILE, CASE], 1), [[FILE, "failed"]]);
});

test("nothing is guessed: no pass from an exit code, a count, a reused file, another name or another file", () => {
  // Exit 0 and the file ran, but the runner named no passed test in it.
  assert.deepEqual(at({ ranFiles: [FILE], failingFiles: [], failures: [] }, [FILE, CASE]), []);
  assert.deepEqual(at({ ranFiles: [FILE], failingFiles: [], failures: [], passedByFile: { "server/other.test.ts": ["x"] } }, [FILE, CASE]), []);
  // The run failed somewhere: a file is not passing on its own say-so then, though a test it named as passed is.
  assert.deepEqual(at(ran({ failingFiles: ["server/other.test.ts"] }), [FILE, CASE], 1), [[CASE, "passing"]]);
  assert.deepEqual(at(ran(), [FILE], null), [], "a run that timed out or was stopped has no exit to stand on");
  // The file was not run: an earlier pass on identical code stood.
  assert.deepEqual(at(ran({ reused: { list: [{ file: FILE }] } }), [FILE, CASE]), []);
  // The runner does not say which files it ran: a passed name under a file it never said it ran is no observation.
  assert.deepEqual(at({ failingFiles: [], failures: [], passedByFile: { [FILE]: ["build > runs once"] } }, [FILE, CASE]), []);
  // A file that ran and skipped everything, whose output merely held a pass line: the runner names no pass for it.
  assert.deepEqual(at({ ranFiles: [FILE], failingFiles: [], failures: [] }, [FILE, testInFile(FILE, "foo")]), []);
  // A failure named under the file without the file being listed as failing still makes its passes no observation.
  assert.deepEqual(at(ran({ failures: [{ name: "build > other", file: FILE }] }), [FILE, CASE], 1), []);
  // A name is the runner's own, whole: a near match is another test.
  for (const near of ["build > runs once ", "Build > runs once", "runs once", "build > runs once [1ms]"]) assert.deepEqual(at(ran(), [testInFile(FILE, near)]), [], near);
  assert.deepEqual(at(ran(), ["./server/build.test.ts", "build.test.ts", "build > runs once"]), [], "nor a file by another spelling, nor a name without its file");
  // No report, or no named test: nothing.
  assert.deepEqual(at(null, [FILE]), []);
  assert.deepEqual(at(ran(), []), []);
  // A test nobody names is no observation, however it went.
  assert.deepEqual(at(ran({ failingFiles: ["x.test.ts"], failures: [{ name: "boom", file: "x.test.ts" }] }), [CASE], 1), [[CASE, "passing"]]);
});

test("a runner's report file is read leniently, and what it does not say stays unsaid", () => {
  const dir = mkdtempSync(join(tmp, "facts-")), f = join(dir, "out.json");
  assert.equal(readRunFacts(f), null);
  writeFileSync(f, "{ not json");
  assert.equal(readRunFacts(f), null);
  writeFileSync(f, JSON.stringify({ passed: 3, failed: 0 }));
  assert.deepEqual(readRunFacts(f), { failingFiles: [], failures: [] }, "counts alone name no file and no test");
  assert.deepEqual(at(readRunFacts(f), [FILE, CASE]), []);
  writeFileSync(f, JSON.stringify({ passed: 1, failed: 1, ranFiles: [FILE, "b.test.ts", 4], failures: [{ name: "b fails", file: "b.test.ts", message: "boom" }, { bogus: 1 }], passedByFile: { [FILE]: ["build > runs once", 9], "": ["x"] }, reused: { files: 1, of: 3, list: [{ file: "c.test.ts" }, {}] } }));
  assert.deepEqual(readRunFacts(f), { ranFiles: [FILE, "b.test.ts"], failingFiles: ["b.test.ts"], failures: [{ name: "b fails", file: "b.test.ts" }], passedByFile: { [FILE]: ["build > runs once"] }, reused: { list: [{ file: "c.test.ts" }] } });
  writeFileSync(f, JSON.stringify({ passed: 0, failed: 2, failures: [{ name: "one", file: "b.test.ts" }], failedByFile: { "b.test.ts": ["one", "two", 3], "c.test.ts": [] } }));
  assert.deepEqual(readRunFacts(f), { failingFiles: ["b.test.ts"], failures: [{ name: "one", file: "b.test.ts" }], failedByFile: { "b.test.ts": ["one", "two"] } });
});

/** A committed project whose spec names a file and one test in it. */
/** `record`: the tests the promise's own record names. `checks`: the names its check file keeps; null is a check file
 *  as a landing that kept no names wrote it: the check alone. */
const manifestOf = (record?: string[]): string => JSON.stringify({ formatVersion: 1, claims: { "§a/area": { kind: "surface", authority: "accepted", ...(record && { tests: record }) } } }, null, 2) + "\n";
function project(o: { record?: string[]; checks?: string[] | null } = {}) {
  const root = realpathSync(mkdtempSync(join(tmp, `p${n++}-`)));
  const checks = o.checks === undefined ? [FILE, CASE] : o.checks;
  put(root, "server/build.test.ts", "// a test\n");
  put(root, ".sova/spec/manifest.json", manifestOf(o.record));
  put(root, ".sova/spec/claims/a/area.md", "# §a/area — Area\n\nThe area.\n");
  put(root, ".sova/spec/checks/a/area.json", checks ? nameTestsInCheckFile(undefined, { "§a/area": checks }) : JSON.stringify({ "§a/area": { by: "ana", at: "2026-12-01T10:00:00Z", recordSha: "0".repeat(64), wordsSha256: "1".repeat(64) } }, null, 2) + "\n");
  git(root, "init", "-q");
  git(root, "add", "-A");
  git(root, "commit", "-q", "-m", "base");
  return { root, head: git(root, "rev-parse", "HEAD"), store: join(realpathSync(mkdtempSync(join(tmp, "state-"))), "spec-observations", "p.json") };
}
const result = (code: number | null, report: RunFacts | null = ran()) => ({ code, report });
const factsOf = (x: { code: number | null; report: RunFacts | null }) => ({ report: x.report, exit: x.code });
const kept = (store: string) => readLocalObservations(store).observations.map((r) => [r.test, r.state, r.revision, r.day]);
const NOW = () => Date.parse("2026-12-14T23:59:59Z");

test("a run in a clean checkout keeps what it observed at once, at that checkout's full revision and the UTC day", async () => {
  const { root, head, store } = project();
  assert.equal(await cleanRevisionOf(root), head);
  assert.equal(utcDayOf(NOW()), DAY);
  const out = await observed({ projectId: "p", checkout: root, store, factsOf, now: NOW }, async () => result(0));
  assert.deepEqual(out, result(0), "the run's own result is handed back untouched");
  assert.deepEqual(kept(store), [[FILE, "passing", head, DAY], [CASE, "passing", head, DAY]]);
  // A second full run the same day adds nothing new; a failing one replaces the pass at that key; another day adds a row.
  await observed({ projectId: "p", checkout: root, store, factsOf, now: NOW }, async () => result(0));
  assert.equal(kept(store).length, 2);
  await observed({ projectId: "p", checkout: root, store, factsOf, now: NOW }, async () => result(1, ran({ failingFiles: [FILE], failures: [{ name: "build > runs once", file: FILE }], passedByFile: undefined })));
  assert.deepEqual(kept(store), [[FILE, "failed", head, DAY], [CASE, "failed", head, DAY]]);
  await observed({ projectId: "p", checkout: root, store, factsOf, now: () => Date.parse("2026-12-15T00:00:00Z") }, async () => result(0));
  assert.deepEqual(kept(store).map((r) => [r[1], r[3]]), [["failed", DAY], ["passing", "2026-12-15"], ["failed", DAY], ["passing", "2026-12-15"]]);
  // What a landing building on that revision may share: its rows, and no other revision's.
  assert.equal(observationsToShare("p", head, store).length, 4);
  assert.deepEqual(observationsToShare("p", "b".repeat(40), store), []);
  assert.deepEqual(observationsToShare("p", head.slice(0, 12), store), []);
});

/** Sixty failures in the named file, the named test the sixtieth: what the runner printed, and the fifty a report keeps. */
const SIXTY = [...Array.from({ length: 59 }, (_, i) => `build > other ${i + 1}`), "build > runs once"];
const cappedRun = (more: Partial<RunFacts> = {}): RunFacts => ({ ranFiles: [FILE], failingFiles: [FILE], failures: SIXTY.slice(0, 50).map((name) => ({ name, file: FILE })), ...more });
const readingOf = (store: string, head: string) => testStateAt({ named: [FILE, CASE], results: readLocalObservations(store).observations }, head);

test("a failure past the fifty a report keeps still overturns an earlier pass of that test at that revision", async () => {
  const { root, head, store } = project();
  await observed({ projectId: "p", checkout: root, store, factsOf, now: NOW }, async () => result(0));
  assert.deepEqual(kept(store), [[FILE, "passing", head, DAY], [CASE, "passing", head, DAY]], "the earlier pass, at this test, revision and day");
  // The same day, the same revision: the test fails, as the sixtieth failure of its file.
  const run = cappedRun({ failedByFile: { [FILE]: SIXTY } });
  assert.ok(!run.failures.some((f) => f.name === "build > runs once"), "the report's own list of failures was cut before it");
  await observed({ projectId: "p", checkout: root, store, factsOf, now: NOW }, async () => result(1, run));
  assert.deepEqual(kept(store), [[FILE, "failed", head, DAY], [CASE, "failed", head, DAY]], "the failure is recorded and beats the pass kept at that key");
  const reading = readingOf(store, head);
  assert.equal(reading.state, "failed");
  assert.deepEqual(reading.tests.map((t) => [t.test, t.state]), [[FILE, "failed"], [CASE, "failed"]], "the name reads failed at that revision, not passing, and so does its file");
  // The rule itself: every name in failedByFile is a failure of that file, whatever `failures` kept.
  assert.deepEqual(at(run, [CASE, testInFile(FILE, "build > other 59"), testInFile(FILE, "build > other 1")], 1).map((r) => r[1]), ["failed", "failed", "failed"]);
  assert.deepEqual(at({ ranFiles: [FILE], failingFiles: [], failures: [], failedByFile: { [FILE]: ["build > runs once"] }, passedByFile: { [FILE]: ["build > other"] } }, [FILE, CASE, testInFile(FILE, "build > other")], 1), [[CASE, "failed"]], "a file with a named failure names no pass, listed as failing or not");
});

test("a report with no failedByFile reads exactly as before: a failing test it left out has no result of its own", async () => {
  const { root, head, store } = project();
  await observed({ projectId: "p", checkout: root, store, factsOf, now: NOW }, async () => result(0));
  await observed({ projectId: "p", checkout: root, store, factsOf, now: NOW }, async () => result(1, cappedRun()));
  assert.deepEqual(kept(store), [[FILE, "failed", head, DAY], [CASE, "passing", head, DAY]], "its file reads failed; the test keeps what was observed before, since this report never named it");
  // The failures such a report does keep are taken from it, as they always were.
  assert.deepEqual(at(cappedRun(), [testInFile(FILE, "build > other 1"), testInFile(FILE, "build > other 50"), testInFile(FILE, "build > other 51")], 1), [[testInFile(FILE, "build > other 1"), "failed"], [testInFile(FILE, "build > other 50"), "failed"]]);
  assert.deepEqual(at(ran({ failingFiles: [FILE], failures: [{ name: "build > runs once", file: FILE }] }), [FILE, CASE], 1), [[CASE, "failed"], [FILE, "failed"]]);
});

test("a tree that is at no revision keeps nothing: a tracked file modified before, after, or a revision that moved", async () => {
  const dirty = project();
  put(dirty.root, "server/build.test.ts", "// edited, not committed\n");
  assert.equal(await cleanRevisionOf(dirty.root), null);
  await observed({ projectId: "p", checkout: dirty.root, store: dirty.store, factsOf, now: NOW }, async () => result(0));
  assert.equal(existsSync(dirty.store), false, "tests that ran over an uncommitted edit are not that revision's tests");

  const edited = project();
  await observed({ projectId: "p", checkout: edited.root, store: edited.store, factsOf, now: NOW }, async () => (put(edited.root, "server/build.test.ts", "// rewritten by the run\n"), result(0)));
  assert.equal(existsSync(edited.store), false, "nor a run that left a tracked file changed");

  const moved = project();
  await observed({ projectId: "p", checkout: moved.root, store: moved.store, factsOf, now: NOW }, async () => (git(moved.root, "commit", "-q", "--allow-empty", "-m", "moved"), result(0)));
  assert.equal(existsSync(moved.store), false, "nor one whose checkout moved to another revision meanwhile");

  // An untracked file is in no revision either way: it does not make the tree another tree.
  const untracked = project();
  put(untracked.root, "notes.txt", "scratch\n");
  await observed({ projectId: "p", checkout: untracked.root, store: untracked.store, factsOf, now: NOW }, async () => result(0));
  assert.equal(kept(untracked.store).length, 2);

  const none = realpathSync(mkdtempSync(join(tmp, "nogit-")));
  assert.equal(await cleanRevisionOf(none), null, "a folder that is no repository is at no revision");
});

test("a run that is not eligible, has no report, or whose project names no test keeps nothing — and never fails the run", async () => {
  const { root, store } = project();
  let asked = 0;
  await observed({ projectId: "p", checkout: root, store, eligible: false, factsOf, now: NOW, git: async () => (asked++, { code: 1, stdout: "", stderr: "" }) }, async () => result(0));
  assert.equal(asked, 0, "a dry run's tree is not even looked at");
  await observed({ projectId: "p", checkout: root, store, factsOf, now: NOW }, async () => result(0, null));
  await observed({ projectId: null, checkout: root, factsOf, now: NOW }, async () => result(0));
  assert.equal(existsSync(store), false);

  const unnamed = project();
  rmSync(join(unnamed.root, ".sova/spec/checks"), { recursive: true });
  git(unnamed.root, "commit", "-q", "-am", "no named test");
  await observed({ projectId: "p", checkout: unnamed.root, store: unnamed.store, factsOf, now: NOW }, async () => result(0));
  assert.equal(existsSync(unnamed.store), false, "only named tests are observations");

  // The run's own failure is the caller's; the store's trouble never is.
  await assert.rejects(observed({ projectId: "p", checkout: root, store, factsOf, now: NOW }, async () => { throw new Error("the runner broke"); }), /the runner broke/);
  const blocked = join(realpathSync(mkdtempSync(join(tmp, "blocked-"))), "store.json");
  mkdirSync(blocked);
  assert.deepEqual(await observed({ projectId: "p", checkout: root, store: blocked, factsOf, now: NOW }, async () => result(0)), result(0));
  assert.deepEqual(await observed({ projectId: "p", checkout: root, store, now: NOW, factsOf: () => { throw new Error("unreadable report"); } }, async () => result(0)), result(0));
});

const ONLY = testInFile(FILE, "build > keeps its cache");
/** A clean run of the file that passed three tests: the one the fixture's check file names, one more, and one nobody names. */
const three = async () => result(0, ran({ passedByFile: { [FILE]: ["build > runs once", "build > keeps its cache", "build > nobody names this"] } }));

test("a test only a promise's record names is kept at the clean revision, beside the ones its check file names; a name neither gives is not", async () => {
  // The record names one test the check file also keeps and one it doesn't: one list, each name once.
  const both = project({ record: [CASE, ONLY] });
  await observed({ projectId: "p", checkout: both.root, store: both.store, factsOf, now: NOW }, three);
  assert.deepEqual(kept(both.store), [[FILE, "passing", both.head, DAY], [ONLY, "passing", both.head, DAY], [CASE, "passing", both.head, DAY]]);

  // The check file as a landing that kept no names wrote it: the record's own list is the only link, and it is enough.
  const legacy = project({ record: [ONLY], checks: null });
  await observed({ projectId: "p", checkout: legacy.root, store: legacy.store, factsOf, now: NOW }, three);
  assert.deepEqual(kept(legacy.store), [[ONLY, "passing", legacy.head, DAY]], "the file and the other tests are named by nothing");
  await observed({ projectId: "p", checkout: legacy.root, store: legacy.store, factsOf, now: NOW }, async () => result(1, ran({ failingFiles: [FILE], failures: [{ name: "build > keeps its cache", file: FILE }], passedByFile: undefined })));
  assert.deepEqual(kept(legacy.store), [[ONLY, "failed", legacy.head, DAY]], "its failure is kept the same way, over the pass");

  // Exact identity: a record's name that differs by one character is another test, which the runner never ran.
  const near = project({ record: [testInFile(FILE, "build > Keeps its cache")], checks: null });
  await observed({ projectId: "p", checkout: near.root, store: near.store, factsOf, now: NOW }, three);
  assert.equal(existsSync(near.store), false);
});

test("a record names a test as the revision holds it: an uncommitted record keeps nothing, and a spec in no revision names nothing", async () => {
  // A name written into the record and not committed: the tree is at no revision, so the run keeps nothing.
  const edited = project({ checks: null });
  put(edited.root, ".sova/spec/manifest.json", manifestOf([ONLY]));
  await observed({ projectId: "p", checkout: edited.root, store: edited.store, factsOf, now: NOW }, three);
  assert.equal(existsSync(edited.store), false);
  // Committed, the same name is kept at the revision that holds it.
  git(edited.root, "commit", "-q", "-am", "name a test");
  await observed({ projectId: "p", checkout: edited.root, store: edited.store, factsOf, now: NOW }, three);
  assert.deepEqual(kept(edited.store), [[ONLY, "passing", git(edited.root, "rev-parse", "HEAD"), DAY]]);

  // A spec that is in the folder and in no revision: untracked files leave the tree clean, and their records name nothing.
  const loose = realpathSync(mkdtempSync(join(tmp, `p${n++}-`)));
  put(loose, "server/build.test.ts", "// a test\n");
  git(loose, "init", "-q");
  git(loose, "add", "-A");
  git(loose, "commit", "-q", "-m", "base");
  put(loose, ".sova/spec/manifest.json", manifestOf([ONLY]));
  put(loose, ".sova/spec/claims/a/area.md", "# §a/area — Area\n\nThe area.\n");
  const store = join(realpathSync(mkdtempSync(join(tmp, "state-"))), "spec-observations", "p.json");
  assert.equal(await cleanRevisionOf(loose), git(loose, "rev-parse", "HEAD"));
  await observed({ projectId: "p", checkout: loose, store, factsOf, now: NOW }, three);
  assert.equal(existsSync(store), false);
});
