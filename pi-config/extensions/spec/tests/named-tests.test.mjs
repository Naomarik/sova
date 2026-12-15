// Named tests: the tests a promise names live in its check file beside the check, each result a trusted runner hands
// in is one observation kept for good, and one derivation says what the observations mean at the revision being read.
// Evidence only: nothing here can make a promise checked or a check stale, and nothing runs a name.
// Node stdlib only; every fixture is a throwaway folder.
import { test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  OBSERVATIONS_FORMAT, TESTS_KEY, bindingOf, checkMarkOf, groupByCheckFile, keepLocalObservations, localResultsOf, mergeCheckFile,
  nameTestsInCheckFile, namedTestList, namedTestsOf, observationsAt, observationsOf, readCheckData, readCheckFile, readChecks,
  readLocalObservations, readNamedTests, recordResultsInCheckFile, resultProblems, resultsBetween, testNameOf, testStateAt,
  testsText, withRecordTests, writeCheckFile,
} from "../core/checks.mjs";
import { fieldShape } from "../core/fields.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const roots = [];
process.on("exit", () => { for (const r of roots) rmSync(r, { recursive: true, force: true }); });
const scratch = () => { const r = mkdtempSync(join(tmpdir(), "spec-named-tests-")); roots.push(r); return r; };
const put = (root, rel, text) => { const p = join(root, rel); mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, text); };

const ID = "§g.dep/build", OTHER = "§g.dep/cache";
const R1 = "1".repeat(40), R2 = "2".repeat(40), R3 = "3".repeat(40);
const T = "tests/build.test.ts", U = "tests/cache.test.ts > keeps one copy";
const obs = (test, state, revision, day) => ({ test, state, revision, day });
/** A check file's text naming these tests on ID, with these observations recorded one batch at a time. */
function fileWith(names, ...batches) {
  let text = nameTestsInCheckFile(undefined, { [ID]: names });
  for (const b of batches) text = recordResultsInCheckFile(text, b).text;
  return text;
}
const entryOf = (text, id = ID) => namedTestsOf(new Map(Object.entries(JSON.parse(text)[TESTS_KEY] ?? {})), id);
const stateOf = (text, revision, id = ID) => testStateAt(entryOf(text, id), revision);

// ---------------------------------------------------------------- naming

test("named-tests: union keeps exact names, leaves results alone and reads record-only names as missing", () => {
  const results = [obs(T, "passing", R1, "2026-12-01")];
  const saved = new Map([[ID, { named: [U, T], results }]]);
  const records = {
    [ID]: { tests: [T, "x", "x", "X", "y ", "😀", "\ue000"] },
    [OTHER]: { tests: ["x ", T], results },
    "§g/empty": { tests: [] },
  };
  const merged = withRecordTests(saved, records);
  assert.deepEqual(merged, withRecordTests(saved, new Map(Object.entries(records))));
  assert.deepEqual(merged.get(ID).named, ["X", T, U, "x", "\ue000", "😀"]);
  assert.equal(merged.get(ID).results, results);
  assert.deepEqual(merged.get(OTHER), { named: [T], results: [] });
  assert.equal(testStateAt(merged.get(OTHER), R1).state, "missing");
  assert.equal(merged.has("§g/empty"), false);
  assert.deepEqual(saved, new Map([[ID, { named: [U, T], results }]]));
});

test("named-tests: records accept only arrays of exact names, with errors by id", () => {
  const errors = (kind, tests) => {
    const found = [];
    fieldShape({ kind, tests }, ID, (code, message, id) => found.push({ code, message, id }));
    return found;
  };
  for (const kind of ["behavior", "surface"]) {
    for (const tests of [undefined, [], [T, T, U, "x".repeat(500)]]) assert.deepEqual(errors(kind, tests), []);
    for (const bad of ["", " ", " x", "x ", "x\ny", "x".repeat(501), 3, null, {}])
      assert.match(errors(kind, [T, bad])[0].message, /tests\[1\]/);
  }
  for (const [kind, tests] of [["note", [T]], ["section", []], ["behavior", T], ["behavior", null], ["surface", [false]]]) {
    const [error] = errors(kind, tests);
    assert.equal(error.code, "record-invalid");
    assert.equal(error.id, ID);
    assert.match(error.message, /tests/);
  }
});

test("named-tests: naming a test says what shows the behavior, not that it ran", () => {
  const text = nameTestsInCheckFile(undefined, { [ID]: [U, T, T, `  ${T}  `] });
  assert.deepEqual(JSON.parse(text), { [TESTS_KEY]: { [ID]: { named: [T, U] } } }, "names only, each once, in code-point order, and no result");
  assert.deepEqual(stateOf(text, R1), { state: "missing", tests: [{ test: T, state: "missing" }, { test: U, state: "missing" }] }, "a named test that never ran is missing, never passing");
  assert.deepEqual(readChecksOf(text), [], "a promise that names tests has no check for it");
});
function readChecksOf(text) {
  const root = scratch();
  put(root, ".sova/spec/checks/g/dep.json", text);
  return [...readChecks(root).keys()];
}

test("named-tests: a name is one printable line, kept verbatim, and never run", () => {
  assert.equal(testNameOf("a/b.test.ts > does  it"), "a/b.test.ts > does  it", "kept exactly, inner spacing and all");
  for (const bad of ["", "   ", " padded", "padded ", "two\nlines", "tab\there", "nul\0", "x".repeat(501), 7, null, undefined, ["a"]]) assert.equal(testNameOf(bad), null, JSON.stringify(bad));
  // A name that would be a command to a shell is a string like any other: kept, derived, and nothing happens.
  const root = scratch(), marker = join(root, "ran");
  const hostile = `$(touch ${marker}); touch ${marker} #`;
  const named = nameTestsInCheckFile(undefined, { [ID]: [hostile] });
  const { text, recorded } = recordResultsInCheckFile(named, [obs(hostile, "passing", R1, "2026-12-01")]);
  assert.equal(recorded.length, 1);
  assert.equal(stateOf(text, R1).tests[0].test, hostile, "kept exactly as named");
  assert.equal(testsText(stateOf(text, R1)), "tests passing");
  assert.equal(existsSync(marker), false, "naming, recording and deriving ran nothing");
});

test("named-tests: the tools that keep and derive results cannot start a process", () => {
  const named = readFileSync(resolve(HERE, "../core/named-tests.mjs"), "utf8"), checks = readFileSync(resolve(HERE, "../core/checks.mjs"), "utf8");
  assert.doesNotMatch(named, /^\s*import\s|\bimport\(|\brequire\(/m, "the derivation imports nothing at all");
  assert.doesNotMatch(named, /child_process|\bexec\w*\(|\bspawn\w*\(/, "and names no way to run anything");
  const imports = [...checks.matchAll(/^import .* from "([^"]+)";$/gm)].map((m) => m[1]).sort();
  assert.deepEqual(imports, ["./layout.mjs", "./named-tests.mjs", "node:crypto", "node:fs", "node:path"], "the check file's reader and writer import files and hashes only");
  assert.doesNotMatch(checks, /child_process|\bexec\w*\(|\bspawn\w*\(/);
});

// ---------------------------------------------------------------- observations

test("named-tests: a result is an observation of a test at a revision on a day — a rerun at a later revision keeps the earlier one", () => {
  const first = fileWith([T], [obs(T, "passing", R1, "2026-12-01")]);
  const second = recordResultsInCheckFile(first, [obs(T, "failed", R2, "2026-12-02")]);
  assert.deepEqual(second.recorded, [{ id: ID, test: T, state: "failed" }]);
  assert.deepEqual(entryOf(second.text).results, [obs(T, "passing", R1, "2026-12-01"), obs(T, "failed", R2, "2026-12-02")], "both observations are kept, the earlier one untouched");
  assert.equal(stateOf(second.text, R1).state, "passing", "read at the first revision, its own observation still answers");
  assert.equal(stateOf(second.text, R2).state, "failed");
  // The same revision on another day is another observation; so is another revision on the same day.
  const third = recordResultsInCheckFile(second.text, [obs(T, "passing", R1, "2026-12-03"), obs(T, "passing", R3, "2026-12-02")]);
  assert.equal(third.recorded.length, 2);
  assert.equal(entryOf(third.text).results.length, 4);
});

test("named-tests: one test at one revision on one day is one result, and a failure there beats a pass in either order", () => {
  const passThenFail = fileWith([T], [obs(T, "passing", R1, "2026-12-01")], [obs(T, "failed", R1, "2026-12-01")]);
  const failThenPass = fileWith([T], [obs(T, "failed", R1, "2026-12-01")], [obs(T, "passing", R1, "2026-12-01")]);
  assert.deepEqual(entryOf(passThenFail).results, [obs(T, "failed", R1, "2026-12-01")], "one result at that key, the failure");
  assert.equal(failThenPass, passThenFail, "the same bytes whichever was recorded first");
  // The later pass recorded nothing; the later failure did.
  assert.deepEqual(recordResultsInCheckFile(fileWith([T], [obs(T, "failed", R1, "2026-12-01")]), [obs(T, "passing", R1, "2026-12-01")]).recorded, []);
  assert.deepEqual(recordResultsInCheckFile(fileWith([T], [obs(T, "passing", R1, "2026-12-01")]), [obs(T, "failed", R1, "2026-12-01")]).recorded, [{ id: ID, test: T, state: "failed" }]);
  // Another day or another revision is another result, untouched by it.
  const more = fileWith([T], [obs(T, "passing", R1, "2026-12-02"), obs(T, "passing", R2, "2026-12-01"), obs(T, "failed", R1, "2026-12-01")]);
  assert.deepEqual(entryOf(more).results.map((r) => r.state), ["failed", "passing", "passing"]);
});

test("named-tests: the same test, revision, day and outcome twice is one observation", () => {
  const once = fileWith([T], [obs(T, "passing", R1, "2026-12-01")]);
  const again = recordResultsInCheckFile(once, [obs(T, "passing", R1, "2026-12-01"), obs(T, "passing", R1, "2026-12-01")]);
  assert.deepEqual(again.recorded, [], "a rerun that observed the same thing records nothing new");
  assert.equal(again.text, once, "and changes no byte");
  assert.equal(entryOf(again.text).results.length, 1, "so a count of observations is not inflated");
  assert.deepEqual(again.matched, [T], "though the runner's test was matched to a promise");
});

test("named-tests: recording is the same in any order, byte for byte", () => {
  const all = [obs(T, "failed", R2, "2026-12-02"), obs(U, "passing", R1, "2026-12-01"), obs(T, "passing", R1, "2026-12-01"), obs(T, "passing", R2, "2026-12-02"), obs(U, "failed", R1, "2026-11-30")];
  const forward = fileWith([T, U], all), backward = fileWith([T, U], [...all].reverse()), oneByOne = fileWith([T, U], ...all.map((o) => [o]));
  assert.equal(backward, forward);
  assert.equal(oneByOne, forward);
  assert.deepEqual(entryOf(forward).results.map((r) => [r.test, r.day, r.revision.slice(0, 1), r.state]), [
    [T, "2026-12-01", "1", "passing"], [T, "2026-12-02", "2", "failed"],
    [U, "2026-11-30", "1", "failed"], [U, "2026-12-01", "1", "passing"],
  ], "kept in one order (test, day, revision), the pass and the failure of one day and revision being one result");
});

test("named-tests: a result holds only the test, passing or failed, the revision and the day", () => {
  const text = fileWith([T], [{ ...obs(T, "passing", R1, "2026-12-01"), command: "rm -rf /", output: "ok", by: "someone", durationMs: 12 }]);
  assert.deepEqual(JSON.parse(text)[TESTS_KEY][ID].results, [{ test: T, state: "passing", revision: R1, day: "2026-12-01" }]);
});

test("named-tests: what is not an observation is refused and reported, never stored", () => {
  const named = nameTestsInCheckFile(undefined, { [ID]: [T] });
  const cases = [
    [obs(T, "skipped", R1, "2026-12-01"), "not passing or failed"],
    [obs(T, "passed", R1, "2026-12-01"), "not passing or failed"],
    [obs(T, "passing", R1.slice(0, 7), "2026-12-01"), "no revision"],
    [obs(T, "passing", R1.toUpperCase().replace(/1/g, "A"), "2026-12-01"), "no revision"],
    [obs(T, "passing", "HEAD", "2026-12-01"), "no revision"],
    [obs(T, "passing", R1, "2026-02-30"), "no day"],
    [obs(T, "passing", R1, "2026-12-01T10:00:00Z"), "no day"],
    [obs("two\nlines", "passing", R1, "2026-12-01"), "malformed"],
    [{ ...obs(T, "passing", R1, "2026-12-01"), id: OTHER }, "not named"],
    [{ ...obs("tests/unnamed.test.ts", "passing", R1, "2026-12-01"), id: ID }, "not named"],
    [{ ...obs(T, "passing", R1, "2026-12-01"), id: 4 }, "malformed"],
  ];
  for (const [row, reason] of cases) {
    const r = recordResultsInCheckFile(named, [row]);
    assert.deepEqual(r.refused.map((x) => x.reason), [reason], JSON.stringify(row));
    assert.equal(r.text, named, `nothing stored: ${JSON.stringify(row)}`);
    assert.deepEqual(r.recorded, []);
  }
  // A batch taken whole or not at all asks first; a test nobody names is no error, only unmatched.
  assert.deepEqual(resultProblems([obs(T, "passing", R1, "2026-12-01"), obs(T, "maybe", R1, "2026-12-01"), "x"]).map((p) => [p.index, p.reason]), [[1, "not passing or failed"], [2, "malformed"]]);
  assert.deepEqual(resultProblems([obs(T, "passing", R1, "2026-12-01"), obs("tests/unnamed.test.ts", "failed", R1, "2026-12-01")]), []);
  assert.deepEqual(resultProblems({ nope: true }).map((p) => p.reason), ["not a list of results"]);
  const stray = recordResultsInCheckFile(named, [obs("tests/unnamed.test.ts", "failed", R1, "2026-12-01"), obs(T, "passing", R1, "2026-12-01")]);
  assert.deepEqual(stray.matched, [T], "a result whose test no promise names is reported by its absence from `matched`");
  assert.deepEqual(stray.refused, []);
  assert.deepEqual(entryOf(stray.text).results, [obs(T, "passing", R1, "2026-12-01")], "and is not kept under any promise");
});

test("named-tests: two identities that differ only by a trailing space are two tests — nothing is trimmed into a match", () => {
  const named = nameTestsInCheckFile(undefined, { [ID]: [U, `${T} `, ` ${T}`] });
  assert.deepEqual(entryOf(named).named, [U], "a padded name is no name: it is not quietly kept as its trimmed form");
  const spaced = `${U} `;
  // The runner reports the padded identity: it attaches to nothing and is reported, never joined to the unpadded name.
  const r = recordResultsInCheckFile(named, [obs(spaced, "passing", R1, "2026-12-01")]);
  assert.deepEqual(r.recorded, []);
  assert.deepEqual(r.matched, [], "unmatched");
  assert.deepEqual(r.refused, [{ id: null, test: spaced, reason: "malformed" }], "and said so, with the identity as it was given");
  assert.equal(r.text, named);
  assert.deepEqual(resultProblems([obs(spaced, "passing", R1, "2026-12-01")]).map((p) => p.reason), ["no exact test name"], "the batch check and the recording agree");
  assert.equal(stateOf(named, R1).state, "missing", "the promise's own test still has no result");
  // Case and inner spacing are identity too.
  for (const near of [U.toUpperCase(), U.replace(" > ", ">"), U.replace("keeps", "keeps ")]) {
    const x = recordResultsInCheckFile(named, [obs(near, "passing", R1, "2026-12-01")]);
    assert.deepEqual([x.recorded, x.matched, x.refused], [[], [], []], `${near}: a well-formed name nobody names is unmatched`);
  }
  // A local observation under a near name is not the promise's either.
  assert.deepEqual(localResultsOf(entryOf(named), [obs(spaced, "failed", R1, "2026-12-01"), obs(U.toUpperCase(), "failed", R1, "2026-12-01")]), []);
});

test("named-tests: one runner result reaches every promise in the file that names its test, and only those", () => {
  let text = nameTestsInCheckFile(undefined, { [ID]: [T], [OTHER]: [T, U], "§g.dep/idle": ["tests/idle.test.ts"] });
  const r = recordResultsInCheckFile(text, { revision: R1, day: "2026-12-01", results: [{ test: T, state: "passing" }] });
  assert.deepEqual(r.recorded.map((x) => x.id), [ID, OTHER]);
  assert.equal(stateOf(r.text, R1).state, "passing");
  assert.equal(stateOf(r.text, R1, OTHER).state, "partial", "the other promise names a second test that has not run");
  assert.equal(stateOf(r.text, R1, "§g.dep/idle").state, "missing");
});

test("named-tests: a result kept in a file by hand that is not one reads as no result", () => {
  const text = JSON.stringify({ [TESTS_KEY]: { [ID]: { named: [T, U], results: [obs(T, "passing", "abc1234", "2026-12-01"), obs(U, "ok", R1, "2026-12-01"), { test: U }, "passing", null] }, notAnId: { named: [T] } } });
  assert.deepEqual(entryOf(text), { named: [T, U], results: [] });
  assert.equal(stateOf(text, R1).state, "missing", "a broken result is never repaired into a pass");
});

// ---------------------------------------------------------------- the derivation at a revision

test("named-tests: every named test passing at the revision read is passing, with the day it ran", () => {
  const text = fileWith([T, U], [obs(T, "passing", R1, "2026-12-01"), obs(U, "passing", R1, "2026-12-02")]);
  assert.deepEqual(stateOf(text, R1), { state: "passing", tests: [{ test: T, state: "passing", revision: R1, day: "2026-12-01" }, { test: U, state: "passing", revision: R1, day: "2026-12-02" }] });
  assert.equal(testsText(stateOf(text, R1)), "tests passing");
});

test("named-tests: conflicting observations at one revision read failed, in both orders", () => {
  const failedFirst = fileWith([T], [obs(T, "failed", R1, "2026-12-01"), obs(T, "passing", R1, "2026-12-01")]);
  const passingFirst = fileWith([T], [obs(T, "passing", R1, "2026-12-01"), obs(T, "failed", R1, "2026-12-01")]);
  assert.equal(stateOf(failedFirst, R1).state, "failed");
  assert.equal(stateOf(passingFirst, R1).state, "failed");
  assert.deepEqual(stateOf(failedFirst, R1), stateOf(passingFirst, R1), "the two orders read exactly alike");
  // The derivation itself does not lean on the kept order either: an entry handed in unsorted reads the same.
  const raw = (results) => testStateAt({ named: [T], results }, R1).state;
  assert.equal(raw([obs(T, "failed", R1, "2026-12-01"), obs(T, "passing", R1, "2026-12-02")]), "failed");
  assert.equal(raw([obs(T, "passing", R1, "2026-12-02"), obs(T, "failed", R1, "2026-12-01")]), "failed", "a later pass at the same revision does not erase the failure there");
  assert.equal(testStateAt({ named: [T], results: [obs(T, "passing", R1, "2026-12-02"), obs(T, "failed", R1, "2026-12-01")] }, R1).tests[0].day, "2026-12-01", "and the day shown is the failure's");
});

test("named-tests: any failure at the revision read means the promise's tests are not all passing", () => {
  const text = fileWith([T, U], [obs(T, "passing", R1, "2026-12-01"), obs(U, "failed", R1, "2026-12-01")]);
  assert.equal(stateOf(text, R1).state, "failed");
  assert.equal(testsText(stateOf(text, R1)), "tests failed");
  // A failure is said even when another named test has no result or an old one.
  assert.equal(testStateAt({ named: [T, U, "c"], results: [obs(U, "failed", R1, "2026-12-01")] }, R1).state, "failed");
  assert.equal(testStateAt({ named: [T, U], results: [obs(T, "passing", R2, "2026-12-01"), obs(U, "failed", R1, "2026-12-01")] }, R1).state, "failed");
});

test("named-tests: with no observation at the revision read a test is stale, names the newest observation's revision, and never reads passing", () => {
  const text = fileWith([T], [obs(T, "passing", R1, "2026-12-01"), obs(T, "passing", R2, "2026-12-03")]);
  const at3 = stateOf(text, R3);
  assert.deepEqual(at3, { state: "stale", tests: [{ test: T, state: "stale", revision: R2, day: "2026-12-03", observed: "passing" }] });
  assert.equal(testsText(at3), "tests stale (ran at 2222222)", "the line says which revision it ran at");
  assert.notEqual(at3.state, "passing");
  assert.ok(at3.tests.every((t) => t.state !== "passing"), "no test of it reads passing either");
  // An unknown revision can match nothing: everything is stale.
  for (const unknown of [null, undefined, "", "HEAD", R2.slice(0, 7)]) assert.equal(stateOf(text, unknown).state, "stale", String(unknown));
  // One stale test among current passes makes the promise stale, not passing.
  const mixed = fileWith([T, U], [obs(T, "passing", R3, "2026-12-04"), obs(U, "passing", R2, "2026-12-03")]);
  assert.equal(stateOf(mixed, R3).state, "stale");
  // What the stale revision observed follows the same failure rule, in either order; a stale failure is still stale.
  const a = testStateAt({ named: [T], results: [obs(T, "failed", R2, "2026-12-03"), obs(T, "passing", R2, "2026-12-03")] }, R3);
  const b = testStateAt({ named: [T], results: [obs(T, "passing", R2, "2026-12-03"), obs(T, "failed", R2, "2026-12-03")] }, R3);
  assert.deepEqual(a, b);
  assert.deepEqual(a.tests[0], { test: T, state: "stale", revision: R2, day: "2026-12-03", observed: "failed" });
  assert.equal(a.state, "stale");
  // Two revisions on the newest day: days order runs, revisions don't, so the failed one is named whatever the order.
  const sameDay = [obs(T, "passing", R1, "2026-12-03"), obs(T, "failed", R2, "2026-12-03")];
  assert.equal(testStateAt({ named: [T], results: sameDay }, R3).tests[0].revision, R2);
  assert.equal(testStateAt({ named: [T], results: [...sameDay].reverse() }, R3).tests[0].revision, R2);
});

test("named-tests: named tests with no result at all are missing", () => {
  const text = nameTestsInCheckFile(undefined, { [ID]: [T, U] });
  assert.equal(stateOf(text, R1).state, "missing");
  assert.equal(testsText(stateOf(text, R1)), "tests missing");
});

test("named-tests: some named tests with results and some without is partial", () => {
  const current = fileWith([T, U], [obs(T, "passing", R1, "2026-12-01")]);
  assert.deepEqual(stateOf(current, R1), { state: "partial", tests: [{ test: T, state: "passing", revision: R1, day: "2026-12-01" }, { test: U, state: "missing" }] });
  assert.equal(testsText(stateOf(current, R1)), "tests partial");
  assert.equal(stateOf(current, R2).state, "partial", "an old result beside a missing one is still partial, never passing");
});

test("named-tests: a promise that names no test reads no tests linked", () => {
  for (const entry of [undefined, null, {}, { named: [] }, namedTestsOf(new Map(), ID), namedTestsOf(undefined, ID)]) {
    assert.deepEqual(testStateAt(entry, R1), { state: "none", tests: [] });
  }
  assert.equal(testsText(testStateAt(undefined, R1)), "no tests linked");
  // A test that stopped being named keeps its history but no longer speaks for the promise.
  const unnamed = nameTestsInCheckFile(fileWith([T], [obs(T, "passing", R1, "2026-12-01")]), { [ID]: [] });
  assert.equal(stateOf(unnamed, R1).state, "none");
  assert.deepEqual(entryOf(unnamed).results, [obs(T, "passing", R1, "2026-12-01")], "what ran is not unsaid by renaming what should run");
});

test("named-tests: the results of a period are those dated from its first day to before its end", () => {
  const text = fileWith([T, U], [obs(T, "passing", R1, "2026-11-30"), obs(T, "failed", R1, "2026-12-01"), obs(T, "passing", R2, "2026-12-02"), obs(U, "passing", R2, "2026-12-02"), obs(T, "passing", R3, "2026-12-03")]);
  const entry = entryOf(text);
  const period = resultsBetween(entry, { from: "2026-12-01", before: "2026-12-03" });
  assert.deepEqual(period.map((r) => [r.day, r.test, r.state]), [["2026-12-01", T, "failed"], ["2026-12-02", T, "passing"], ["2026-12-02", U, "passing"]], "both days of the period, the earlier one not erased by the later run");
  assert.equal(resultsBetween(entry, { from: "2026-12-03" }).length, 1, "the end day itself is outside; an open end takes the rest");
  assert.equal(resultsBetween(entry, { before: "2026-12-01" }).length, 1);
  assert.equal(resultsBetween(entry).length, 5);
  // A rerun that observed the same thing on the same day does not add to the period.
  const rerun = recordResultsInCheckFile(text, [obs(T, "failed", R1, "2026-12-01")]).text;
  assert.equal(resultsBetween(entryOf(rerun), { from: "2026-12-01", before: "2026-12-03" }).length, 3);
});

// ---------------------------------------------------------------- kept locally, shared by a landing

test("named-tests: an observation kept locally and not yet shared reads local at the revision it ran, never as shared or current", () => {
  const shared = entryOf(fileWith([T, U], [obs(T, "passing", R1, "2026-12-01")]));
  const local = [obs(T, "passing", R1, "2026-12-01"), obs(T, "failed", R2, "2026-12-02"), obs(U, "passing", R2, "2026-12-02"), obs("tests/unnamed.test.ts", "passing", R2, "2026-12-02")];
  assert.deepEqual(localResultsOf(shared, local), [
    { test: T, state: "local", observed: "failed", revision: R2, day: "2026-12-02" },
    { test: U, state: "local", observed: "passing", revision: R2, day: "2026-12-02" },
  ], "the one a landing already shared is not local, and a test the promise does not name is not its result");
  // What is shared says the same with or without the local store: local is never counted as shared or as current.
  assert.equal(testStateAt(shared, R2).state, "partial", "at the local run's own revision the promise is still not passing");
  assert.deepEqual(testStateAt(shared, R2).tests.map((t) => t.state), ["stale", "missing"]);
  assert.ok(localResultsOf(shared, local).every((r) => r.state === "local"), "a local pass is never the word passing");
  assert.deepEqual(localResultsOf(shared, []), []);
  assert.deepEqual(localResultsOf(undefined, local), [], "a promise that names no test has no local result");
  // Local observations follow the same key rule: a failure at one test, revision and day beats a pass, in any order.
  const clash = [obs(T, "passing", R2, "2026-12-02"), obs(T, "failed", R2, "2026-12-02")];
  assert.deepEqual(localResultsOf(shared, clash), localResultsOf(shared, [...clash].reverse()));
  assert.equal(localResultsOf(shared, clash)[0].observed, "failed");
});

test("named-tests: a shared pass never hides a local failure at the same test, revision and day", () => {
  const shared = entryOf(fileWith([T, U], [obs(T, "passing", R1, "2026-12-01"), obs(U, "passing", R1, "2026-12-01")]));
  const local = [obs(T, "failed", R1, "2026-12-01"), obs(U, "passing", R1, "2026-12-01")];
  assert.equal(testStateAt(shared, R1).state, "passing", "the shared results alone read passing");
  // The failure stays visible and stays local: it is neither hidden as already shared nor turned into a shared failure.
  assert.deepEqual(localResultsOf(shared, local), [{ test: T, state: "local", observed: "failed", revision: R1, day: "2026-12-01" }], "only the identical row (the pass of U) counts as already shared");
  const reading = testStateAt(shared, R1, local);
  assert.equal(reading.state, "local", "the promise's tests are not all passing");
  assert.notEqual(reading.state, "passing");
  assert.notEqual(reading.state, "failed", "and the local failure is not counted as a shared one");
  assert.deepEqual(reading.tests, [{ test: T, state: "local", revision: R1, day: "2026-12-01", observed: "failed" }, { test: U, state: "passing", revision: R1, day: "2026-12-01" }]);
  assert.equal(testsText(reading), "tests failed locally (not shared)");
  // The same whichever store is read first, and for a local failure on another day at that revision.
  assert.deepEqual(testStateAt(shared, R1, [...local].reverse()), reading);
  assert.equal(testStateAt(shared, R1, [obs(T, "failed", R1, "2026-12-02")]).state, "local");
  // A local failure at another revision is not this revision's: it is shown in the local list, and changes no state.
  assert.equal(testStateAt(shared, R1, [obs(T, "failed", R2, "2026-12-01")]).state, "passing");
  assert.equal(localResultsOf(shared, [obs(T, "failed", R2, "2026-12-01")]).length, 1);
  // A local pass never lifts anything: shared failed stays failed, missing stays missing, stale stays stale.
  const failedShared = entryOf(fileWith([T], [obs(T, "failed", R1, "2026-12-01")]));
  assert.equal(testStateAt(failedShared, R1, [obs(T, "passing", R1, "2026-12-01")]).state, "failed");
  assert.deepEqual(localResultsOf(failedShared, [obs(T, "passing", R1, "2026-12-01")]).map((r) => r.observed), ["passing"], "the differing local row is still shown, as local");
  assert.equal(testStateAt(entryOf(nameTestsInCheckFile(undefined, { [ID]: [T] })), R1, [obs(T, "passing", R1, "2026-12-01")]).state, "missing");
  assert.equal(testStateAt(failedShared, R2, [obs(T, "passing", R2, "2026-12-02")]).state, "stale");
  // The bound on the local store never lets go of that local failure for the pass the check file holds at its key.
  const file = join(scratch(), "observations.json");
  keepLocalObservations(file, local);
  assert.deepEqual(keepLocalObservations(file, [], { max: 0, shared: shared.results }), { kept: 1, added: 0, ignored: 0, dropped: 1 });
  assert.deepEqual(readLocalObservations(file).observations, [obs(T, "failed", R1, "2026-12-01")]);
});

test("named-tests: the local store keeps each observation at once and loses none", () => {
  const dir = scratch(), file = join(dir, "state", "observations.json");
  assert.deepEqual(readLocalObservations(file), { observations: [] }, "no store yet holds nothing, and that is no problem");
  assert.deepEqual(keepLocalObservations(file, [obs(T, "passing", R1, "2026-12-01"), obs(U, "failed", R1, "2026-12-01"), obs(T, "maybe", R1, "2026-12-01"), obs(T, "passing", "abc1234", "2026-12-01"), "x"]), { kept: 2, added: 2, ignored: 3, dropped: 0 });
  assert.equal(JSON.parse(readFileSync(file, "utf8")).format, OBSERVATIONS_FORMAT);
  // A later run at another revision adds to it; the same observation again changes nothing; a failure replaces a pass.
  assert.deepEqual(keepLocalObservations(file, [obs(T, "passing", R2, "2026-12-02")]), { kept: 3, added: 1, ignored: 0, dropped: 0 });
  const bytes = readFileSync(file, "utf8");
  assert.deepEqual(keepLocalObservations(file, [obs(T, "passing", R2, "2026-12-02"), obs(U, "passing", R1, "2026-12-01")]), { kept: 3, added: 0, ignored: 0, dropped: 0 }, "a pass never replaces the failure kept at that key");
  assert.equal(readFileSync(file, "utf8"), bytes);
  assert.deepEqual(keepLocalObservations(file, [obs(T, "failed", R2, "2026-12-02")]), { kept: 3, added: 1, ignored: 0, dropped: 0 });
  assert.deepEqual(readLocalObservations(file).observations, [obs(T, "passing", R1, "2026-12-01"), obs(T, "failed", R2, "2026-12-02"), obs(U, "failed", R1, "2026-12-01")]);
  // A landing shares one revision's observations only.
  assert.deepEqual(observationsAt(readLocalObservations(file).observations, R1), [obs(T, "passing", R1, "2026-12-01"), obs(U, "failed", R1, "2026-12-01")]);
  assert.deepEqual(observationsAt(readLocalObservations(file).observations, R3), [], "a revision nothing ran at shares nothing");
  assert.deepEqual(observationsAt(readLocalObservations(file).observations, R1.slice(0, 7)), [], "nor does part of a revision");
  assert.deepEqual(observationsOf([obs(T, "passing", R1, "2026-12-01"), { test: T }]), [obs(T, "passing", R1, "2026-12-01")]);
});

test("named-tests: a full local store lets go of the oldest results a landing already shared, and never of an unshared one", () => {
  const file = join(scratch(), "observations.json");
  const days = ["2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04"];
  const rows = days.map((day) => obs(T, "passing", R1, day));
  keepLocalObservations(file, rows);
  // Bound of three with two of them shared: the oldest shared one goes, the unshared ones all stay.
  const shared = [rows[0], rows[2]];
  assert.deepEqual(keepLocalObservations(file, [obs(U, "failed", R2, "2026-12-05")], { max: 4, shared }), { kept: 4, added: 1, ignored: 0, dropped: 1 });
  assert.deepEqual(readLocalObservations(file).observations.map((r) => r.day), ["2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05"]);
  // Nothing shared is left to drop but one: the store stays over its bound rather than lose the only copy of a result.
  assert.deepEqual(keepLocalObservations(file, [obs(U, "failed", R3, "2026-12-06")], { max: 2, shared }), { kept: 4, added: 1, ignored: 0, dropped: 1 });
  assert.deepEqual(readLocalObservations(file).observations.map((r) => r.day), ["2026-12-02", "2026-12-04", "2026-12-05", "2026-12-06"]);
  assert.deepEqual(keepLocalObservations(file, [], { max: 1, shared }), { kept: 4, added: 0, ignored: 0, dropped: 0 }, "with only unshared rows left, none is dropped");
});

test("named-tests: a local store that is a link, not a store, or without an absolute path is refused and left as it is", () => {
  const dir = scratch(), real = join(dir, "real.json"), link = join(dir, "link.json"), broken = join(dir, "broken.json"), other = join(dir, "other.json");
  keepLocalObservations(real, [obs(T, "passing", R1, "2026-12-01")]);
  const bytes = readFileSync(real, "utf8");
  symlinkSync(real, link);
  writeFileSync(broken, "{ secret-inside");
  writeFileSync(other, JSON.stringify({ observations: [obs(T, "passing", R1, "2026-12-01")] }));
  for (const [file, code] of [[link, "observations-unreadable"], [broken, "observations-not-json"], [other, "observations-not-json"], ["relative/store.json", "observations-unreadable"], [dir, "observations-unreadable"]]) {
    const read = readLocalObservations(file);
    assert.deepEqual([read.observations, read.problem.code], [[], code], file);
    assert.ok(!read.problem.message.includes(dir) && !read.problem.message.includes("secret"), "no path and no contents in the words");
    const kept = keepLocalObservations(file, [obs(U, "failed", R2, "2026-12-02")]);
    assert.deepEqual([kept.added, kept.problem.code], [0, code], `nothing is written to ${file}`);
  }
  assert.equal(readFileSync(real, "utf8"), bytes, "the file behind the link is untouched");
  assert.equal(readFileSync(broken, "utf8"), "{ secret-inside", "and a file that is not a store is not overwritten");
});

// ---------------------------------------------------------------- beside the check, never part of it

const REC = { kind: "behavior", authority: "accepted", requires: [], code: ["src/build.ts"], evidence: "reviewed" };
const WORDS = "A build runs once per commit.";
const CHECK = { by: "checker", at: "2026-12-01T09:00:00.000Z", commit: R1, ...bindingOf(REC, WORDS), files: [{ path: "src/build.ts", state: "present", sha256: "a".repeat(64), oid: "b".repeat(40) }], note: "read it against the file" };
const marksIn = (text) => { const j = JSON.parse(text); return checkMarkOf(new Map(Object.entries(j).filter(([k]) => k.startsWith("§"))), ID, REC, WORDS); };

test("named-tests: a passing test never turns unchecked into checked", () => {
  const text = fileWith([T], [obs(T, "passing", R1, "2026-12-01")]);
  assert.equal(stateOf(text, R1).state, "passing");
  assert.deepEqual(marksIn(text), { check: "unchecked" });
  assert.deepEqual(Object.keys(JSON.parse(text)), [TESTS_KEY], "recording a result wrote no check");
});

test("named-tests: a failing test never makes a check stale, and recording one changes no check", () => {
  const checked = mergeCheckFile(undefined, { [ID]: CHECK });
  const named = nameTestsInCheckFile(checked, { [ID]: [T] });
  const failed = recordResultsInCheckFile(named, [obs(T, "failed", R1, "2026-12-01")]).text;
  assert.equal(stateOf(failed, R1).state, "failed");
  assert.deepEqual(marksIn(failed), { check: "checked", at: "2026-12-01", by: "checker" });
  assert.deepEqual(JSON.parse(failed)[ID], CHECK, "the check is the one that was kept, field for field");
  assert.deepEqual(bindingOf(REC, WORDS), { recordSha: CHECK.recordSha, recordShas: CHECK.recordShas, wordsSha256: CHECK.wordsSha256 }, "and neither fingerprint reads the results");
});

test("named-tests: a checks-only landing keeps the named tests and every result already kept", () => {
  const before = recordResultsInCheckFile(nameTestsInCheckFile(mergeCheckFile(undefined, { [ID]: CHECK, [OTHER]: CHECK }), { [ID]: [T], [OTHER]: [U] }), [obs(T, "passing", R1, "2026-12-01"), obs(U, "failed", R1, "2026-12-01")]).text;
  const fresh = { ...CHECK, by: "second", at: "2026-12-05T09:00:00.000Z", commit: R2 };
  const after = mergeCheckFile(before, { [ID]: fresh });
  assert.deepEqual(JSON.parse(after)[TESTS_KEY], JSON.parse(before)[TESTS_KEY], "names and results are exactly as they were");
  assert.deepEqual(JSON.parse(after)[ID], fresh, "the promise it checked has its new check");
  assert.deepEqual(JSON.parse(after)[OTHER], CHECK, "and its neighbour's check is untouched");
  // A check can't be used to write over the named tests, whatever the landing hands in.
  const sneaky = mergeCheckFile(before, { [TESTS_KEY]: {}, notAnId: CHECK });
  assert.equal(sneaky, before);
});

test("named-tests: a promotion that changes only decisions writes nothing — the check and the results stay byte for byte", () => {
  const before = recordResultsInCheckFile(nameTestsInCheckFile(mergeCheckFile(undefined, { [ID]: CHECK }), { [ID]: [T] }), [obs(T, "passing", R1, "2026-12-01")]).text;
  assert.equal(mergeCheckFile(before, {}), before, "no check to write leaves the file as it is");
  assert.equal(nameTestsInCheckFile(before, {}), before);
  assert.equal(recordResultsInCheckFile(before, []).text, before);
  // The record with a decision added still binds the kept check, and its result is still read.
  const decided = { ...REC, decisions: [{ id: "dec_1b4e28ba-2fa1-41d2-883f-0016d3cca427", statement: "Build once per commit.", recordedBy: "writer", at: "2026-12-04" }] };
  const j = JSON.parse(before);
  assert.deepEqual(checkMarkOf(new Map([[ID, j[ID]]]), ID, decided, WORDS), { check: "checked", at: "2026-12-01", by: "checker" });
  assert.equal(stateOf(before, R1).state, "passing");
});

test("named-tests: a promise that is removed takes its check and its named tests with it, and nothing else", () => {
  const before = recordResultsInCheckFile(nameTestsInCheckFile(mergeCheckFile(undefined, { [ID]: CHECK, [OTHER]: CHECK }), { [ID]: [T], [OTHER]: [U] }), [obs(T, "passing", R1, "2026-12-01"), obs(U, "passing", R1, "2026-12-01")]).text;
  const after = JSON.parse(mergeCheckFile(before, {}, [ID]));
  assert.deepEqual(Object.keys(after), [TESTS_KEY, OTHER]);
  assert.deepEqual(Object.keys(after[TESTS_KEY]), [OTHER]);
  assert.deepEqual(after[TESTS_KEY][OTHER].results, [obs(U, "passing", R1, "2026-12-01")]);
  // The last one gone leaves no empty key behind.
  assert.equal(mergeCheckFile(JSON.stringify(after), {}, [OTHER]), "{}\n");
});

test("named-tests: a reader that knows only checks reads a file with named tests exactly as before", () => {
  const root = scratch();
  const text = recordResultsInCheckFile(nameTestsInCheckFile(mergeCheckFile(undefined, { [ID]: CHECK }), { [ID]: [T], [OTHER]: [U] }), [obs(T, "passing", R1, "2026-12-01")]).text;
  put(root, ".sova/spec/checks/g/dep.json", text);
  const checks = readChecks(root);
  assert.deepEqual([...checks.keys()], [ID], "the reserved key is no promise, and a promise with tests but no check has none");
  assert.deepEqual(checks.get(ID), CHECK);
  const tests = readNamedTests(root);
  assert.deepEqual([...tests.keys()], [ID, OTHER]);
  assert.deepEqual(namedTestList(tests), [T, U], "what a runner is asked to run: every named test once");
  assert.deepEqual([...groupByCheckFile({ [ID]: 1, [OTHER]: 2, "§h/x": 3 })], [["checks/g/dep.json", { [ID]: 1, [OTHER]: 2 }], ["checks/h/x.json", { "§h/x": 3 }]], "a promise's tests live in the file its check lives in");
});

// ---------------------------------------------------------------- never through a symbolic link

/** Another project whose check file holds a check and a passing result for the same id. */
function foreignSpec() {
  const other = scratch();
  put(other, ".sova/spec/checks/g/dep.json", recordResultsInCheckFile(nameTestsInCheckFile(mergeCheckFile(undefined, { [ID]: CHECK }), { [ID]: [T] }), [obs(T, "passing", R1, "2026-12-01")]).text);
  return other;
}

test("named-tests: a checks folder that is a symbolic link is not read, and the reader says so", () => {
  const other = foreignSpec(), root = scratch();
  mkdirSync(join(root, ".sova/spec"), { recursive: true });
  symlinkSync(join(other, ".sova/spec/checks"), join(root, ".sova/spec/checks"), "dir");
  const d = readCheckData(root);
  assert.equal(d.checks.size, 0, "another project's check is never served under this one's id");
  assert.equal(d.tests.size, 0, "nor its named tests and results");
  assert.deepEqual(d.problems.map((p) => [p.code, p.path]), [["checks-not-a-directory", ".sova/spec/checks"]]);
  assert.match(d.problems[0].message, /were not read/);
  assert.equal(readChecks(root).size, 0);
  assert.equal(readNamedTests(root).size, 0);
  // A plain file where the folder should be is reported the same way.
  const flat = scratch();
  put(flat, ".sova/spec/checks", "{}");
  assert.deepEqual(readCheckData(flat).problems.map((p) => p.code), ["checks-not-a-directory"]);
});

test("named-tests: a spec folder reached through a symbolic link is not read, at any depth below the root", () => {
  const other = foreignSpec();
  const spec = scratch();
  mkdirSync(join(spec, ".sova"));
  symlinkSync(join(other, ".sova/spec"), join(spec, ".sova/spec"), "dir");
  assert.deepEqual(readCheckData(spec).problems.map((p) => [p.code, p.path]), [["spec-not-a-directory", ".sova/spec"]]);
  const above = scratch();
  symlinkSync(join(other, ".sova"), join(above, ".sova"), "dir");
  const d = readCheckData(above);
  assert.deepEqual(d.problems.map((p) => [p.code, p.path]), [["spec-not-a-directory", ".sova"]]);
  assert.equal(d.checks.size + d.tests.size, 0);
  // No spec at all is not a problem, and a real one reads with none.
  assert.deepEqual(readCheckData(scratch()), { checks: new Map(), tests: new Map(), problems: [] });
  const real = readCheckData(other);
  assert.deepEqual(real.problems, []);
  assert.equal(real.checks.size, 1);
  assert.equal(real.tests.size, 1);
});

test("named-tests: a link inside the checks folder is not read and is named, and the files beside it are still read", () => {
  const other = foreignSpec(), root = scratch();
  put(root, ".sova/spec/checks/h/own.json", nameTestsInCheckFile(undefined, { "§h/own": [T] }));
  symlinkSync(join(other, ".sova/spec/checks/g"), join(root, ".sova/spec/checks/g"), "dir");
  symlinkSync(join(other, ".sova/spec/checks/g/dep.json"), join(root, ".sova/spec/checks/h/dep.json"));
  symlinkSync(join(root, "nowhere"), join(root, ".sova/spec/checks/h/dangling.json"));
  const d = readCheckData(root);
  assert.deepEqual([...d.tests.keys()], ["§h/own"], "what is really this project's is read");
  assert.equal(d.checks.size, 0, "and the other project's check is not served");
  assert.deepEqual(d.problems.map((p) => [p.code, p.path]), [
    ["checks-link-not-read", ".sova/spec/checks/g"],
    ["checks-link-not-read", ".sova/spec/checks/h/dangling.json"],
    ["checks-link-not-read", ".sova/spec/checks/h/dep.json"],
  ], "each link is named by its place in this project, so the folder never reads as simply having no checks");
  for (const p of d.problems) {
    assert.ok(!p.path.startsWith("/") && !p.message.includes(other) && !p.message.includes(root), `no absolute path and no link target: ${p.message}`);
  }
  // The two maps alone still answer for a good tree exactly as before.
  assert.deepEqual([...readNamedTests(root).keys()], ["§h/own"]);
});

test("named-tests: a folder or file under checks that cannot be read is named, never read as holding nothing", (t) => {
  if (process.platform === "win32" || process.getuid?.() === 0) return t.skip("permissions do not stop this user from reading");
  const root = scratch(), text = nameTestsInCheckFile(mergeCheckFile(undefined, { [ID]: CHECK }), { [ID]: [T] });
  put(root, ".sova/spec/checks/g/dep.json", text);
  put(root, ".sova/spec/checks/locked/area.json", text.replaceAll(ID, "§locked/area"));
  put(root, ".sova/spec/checks/h/sealed.json", text.replaceAll(ID, "§h/sealed"));
  chmodSync(join(root, ".sova/spec/checks/locked"), 0o000);
  chmodSync(join(root, ".sova/spec/checks/h/sealed.json"), 0o000);
  t.after(() => { chmodSync(join(root, ".sova/spec/checks/locked"), 0o700); chmodSync(join(root, ".sova/spec/checks/h/sealed.json"), 0o600); });
  const d = readCheckData(root);
  assert.deepEqual([...d.checks.keys()], [ID], "the readable file is read");
  assert.deepEqual(d.problems.map((p) => [p.code, p.path]), [["checks-unreadable", ".sova/spec/checks/h/sealed.json"], ["checks-unreadable", ".sova/spec/checks/locked"]]);
  assert.ok(d.problems.every((p) => !p.message.includes(root)), "by its place in the project, never an absolute path");
});

test("named-tests: a check file that is not a JSON object is named, and its promises read unchecked, never as a record", () => {
  const root = scratch(), secret = "by-the-author-only";
  put(root, ".sova/spec/checks/g/dep.json", nameTestsInCheckFile(mergeCheckFile(undefined, { [ID]: CHECK }), { [ID]: [T] }));
  put(root, ".sova/spec/checks/h/cut.json", `{ "§h/cut": { "by": "${secret}", "at": "2026-12-01T09:00:00.000Z"`);
  put(root, ".sova/spec/checks/h/list.json", JSON.stringify([{ "§h/list": CHECK }]));
  put(root, ".sova/spec/checks/h/empty.json", "");
  put(root, ".sova/spec/checks/h/notes.txt", "not a check file at all");
  const d = readCheckData(root);
  assert.deepEqual(d.problems.map((p) => [p.code, p.path]), [
    ["checks-not-json", ".sova/spec/checks/h/cut.json"],
    ["checks-not-json", ".sova/spec/checks/h/empty.json"],
    ["checks-not-json", ".sova/spec/checks/h/list.json"],
  ], "each by its place in the project; a file that is not .json was never a check file");
  assert.ok(d.problems.every((p) => !p.path.startsWith("/") && !p.message.includes(root) && !p.message.includes(secret)), "no absolute path and nothing of the file's contents");
  // Its promises have no check: the file is not repaired, and nothing in it becomes a check or a named test.
  assert.deepEqual([...d.checks.keys()], [ID], "the well-formed file beside it is read");
  assert.deepEqual([...d.tests.keys()], [ID]);
  assert.deepEqual(checkMarkOf(d.checks, "§h/cut", REC, WORDS), { check: "unchecked" });
  assert.deepEqual(checkMarkOf(d.checks, "§h/list", REC, WORDS), { check: "unchecked" });
  assert.deepEqual(testStateAt(namedTestsOf(d.tests, "§h/cut"), R1), { state: "none", tests: [] });
  // A well-formed tree reports nothing.
  rmSync(join(root, ".sova/spec/checks/h"), { recursive: true });
  assert.deepEqual(readCheckData(root).problems, []);
});

test("named-tests: a check file is never written or read through a symbolic link", () => {
  const other = foreignSpec(), theirs = readFileSync(join(other, ".sova/spec/checks/g/dep.json"), "utf8");
  const refused = (fn) => assert.throws(fn, (e) => e.code === "checks-not-a-directory" && typeof e.path === "string");
  // The checks folder is a link.
  const a = scratch();
  mkdirSync(join(a, ".sova/spec"), { recursive: true });
  symlinkSync(join(other, ".sova/spec/checks"), join(a, ".sova/spec/checks"), "dir");
  refused(() => writeCheckFile(a, ".sova/spec/checks/g/dep.json", "{}\n"));
  refused(() => writeCheckFile(a, ".sova/spec/checks/new/area.json", "{}\n"));
  refused(() => readCheckFile(a, ".sova/spec/checks/g/dep.json"));
  // The file itself is a link.
  const b = scratch();
  mkdirSync(join(b, ".sova/spec/checks/g"), { recursive: true });
  symlinkSync(join(other, ".sova/spec/checks/g/dep.json"), join(b, ".sova/spec/checks/g/dep.json"));
  refused(() => writeCheckFile(b, ".sova/spec/checks/g/dep.json", "{}\n"));
  refused(() => readCheckFile(b, ".sova/spec/checks/g/dep.json"));
  // A path that climbs out is refused too.
  refused(() => writeCheckFile(b, ".sova/spec/checks/../../../escaped.json", "{}\n"));
  assert.equal(readFileSync(join(other, ".sova/spec/checks/g/dep.json"), "utf8"), theirs, "the other project's file is untouched");
  assert.equal(existsSync(join(other, ".sova/spec/checks/new")), false, "and no folder was made through the link");
  // A plain tree is written, folders and all, and read back.
  const c = scratch();
  writeCheckFile(c, ".sova/spec/checks/g/dep.json", "{}\n");
  assert.equal(readCheckFile(c, ".sova/spec/checks/g/dep.json").toString("utf8"), "{}\n");
  assert.equal(readCheckFile(c, ".sova/spec/checks/g/none.json"), null, "an absent file is absent, not refused");
});
