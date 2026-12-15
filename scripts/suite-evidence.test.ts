// What a reader may conclude from a run of the extension suites the routine checks reach: the three that an
// import-only entry point runs (scripts/test-report.mjs SUITE_ENTRIES) and the two that are unit files themselves.
// A promise names a test as `<file> > <title>` and a result exists only when the runner's report holds that exact name
// under that file (server/spec-observations.ts). So each case here takes a suite's titles from the suite's own source,
// prints them as Bun does, builds the runner's real report, and asks the real reader what it proves: the suite's own
// cases by their exact titles, and nothing under any other name. Every "proves nothing" below is a pass a weaker rule
// would have invented. The map's shape and the selectors are scripts/suite-entries.test.ts's; Bun's line grammar is
// scripts/test-report.test.ts's.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { observationsFromReport, testInFile, type RunFacts } from "../server/spec-observations";
import { bunReport, SUITE_ENTRIES } from "./test-report.mjs";

const ROOT = resolve(import.meta.dirname, "..");
const read = (file: string) => readFileSync(join(ROOT, file), "utf8");
/** The two extension suites that start nothing: unit files by their own names, each a whole line of the runner's patterns. */
const UNIT_SUITES = ["pi-config/extensions/mode/align-settings.test.ts", "pi-config/extensions/spec/tests/named-tests.test.mjs"];
/** An entry point no map entry holds. */
const STRAY = "scripts/suite-entry-unmapped.integration.test.ts";

/**
 * What a suite's source declares: the titles of its top-level `test("…")` literals, how many cases a top-level loop
 * adds, and each reason a case would have no exact name of its own in a report. Bun folds a case inside another test
 * into its parent and joins one under describe to its group, the reader cuts a title that ends like a duration and
 * drops one over 500 characters, and a title used twice names two cases at once.
 */
function casesOf(source: string): { titles: string[]; problems: string[] } {
  const code = source.replace(/^\s*\/\/.*$/gm, "");
  const calls = [...code.matchAll(/(?<![.\w$])test\(/g)].length;
  const titles = [...code.matchAll(/^test\(("(?:[^"\\\n]|\\.)*")/gm)].map((m) => JSON.parse(m[1] ?? '""') as string);
  const looped = [...code.matchAll(/^\]\) test\(`/gm)].length;
  const problems: string[] = [];
  if (/(?<![.\w$])(?:describe|suite|it)\(/.test(code)) problems.push("a case under describe");
  if (/\.test\(\s*["'`]/.test(code)) problems.push("a case inside another test");
  if (calls !== titles.length + looped) problems.push(`${calls - titles.length - looped} case(s) whose title is not a top-level literal`);
  for (const t of new Set(titles.filter((t, i) => titles.indexOf(t) !== i))) problems.push(`a title used twice: ${t}`);
  for (const t of titles) if (!t || t.length > 500 || / \[[\d.]+m?s\]$/.test(t)) problems.push(`a title the report would not keep whole: ${t}`);
  return { titles, problems };
}

const REVISION = "a".repeat(40);
/** What the reader concludes from a report about the tests `named`, as sorted `<state> <test>` lines. */
const conclude = (report: RunFacts, named: string[], exit: number | null = 0) =>
  observationsFromReport(report, { exit, revision: REVISION, day: "2026-12-15", named }).map((r) => `${r.state} ${r.test}`).sort();
/** Bun's lines for these titles, every other one with the time it took. */
const printed = (titles: string[], mark = "pass") => titles.map((t, i) => `(${mark}) ${t}${i % 2 ? " [0.42ms]" : ""}\n`).join("");
/** A file's result as the runner holds it. */
const result = (file: string, out: string, more: { code?: number; reused?: boolean } = {}) => {
  const count = (mark: string) => out.split("\n").filter((l) => l.startsWith(`(${mark}) `)).length;
  return { file, code: more.code ?? 0, pass: count("pass"), fail: count("fail"), skip: count("skip") + count("todo"), out, ...(more.reused ? { reused: true } : {}) };
};
/** Titles one character away from `t`: its first or last character gone, a space added, its first letter's case changed. */
const near = (t: string) => [t.slice(1), t.slice(0, -1), `${t} `, `${t.slice(0, 1) === t.slice(0, 1).toUpperCase() ? t.slice(0, 1).toLowerCase() : t.slice(0, 1).toUpperCase()}${t.slice(1)}`];
const passing = (tests: string[]) => tests.map((t) => `passing ${t}`).sort();

test("every case of a routed extension suite has one exact name of its own: a top-level literal title, never under describe or inside another test", () => {
  for (const suite of [...SUITE_ENTRIES.map((e) => e.suite), ...UNIT_SUITES]) {
    const { titles, problems } = casesOf(read(suite));
    assert.deepEqual(problems, [], suite);
    assert.ok(titles.length > 0, `${suite}: no title read`);
  }
  // A title is read as the runner prints it, its escapes undone: a reader that found nothing, or the source's spelling, can't pass.
  assert.ok(casesOf(read("pi-config/extensions/mode/align.test.ts")).titles.includes('"1 yes, 2 your rec": decide one, accept the other, the third stays open and blocks implementing'));
  // The rule can fail: each source below holds a case no report would name exactly.
  for (const [why, source] of Object.entries({
    "inside another test": 'test("outer", async (t) => {\n\tawait t.test("inner", () => {});\n});\n',
    "under describe": 'describe("group", () => {\n\ttest("inner", () => {});\n});\n',
    "a title used twice": 'test("same", () => {});\ntest("same", () => {});\n',
    "a title that ends like a duration": 'test("took [5ms]", () => {});\n',
    "a title made at run time": 'const name = "x";\ntest(name, () => {});\n',
  })) assert.notDeepEqual(casesOf(source).problems, [], why);
  assert.deepEqual(casesOf('test("a", () => {});\nfor (const x of [\n\t1,\n]) test(`b ${x}`, () => {});\n').problems, [], "a top-level loop's cases are top-level");
});

test("the two in-process suites are unit files by their own names, each listed whole and in no entry point's keeping; the map is read from no file", () => {
  const globs = /\nconst GLOBS = \[([\s\S]*?)\n\];/.exec(read("scripts/run-tests.mjs"))?.[1] ?? "";
  assert.ok(globs.includes('"scripts/*.test.ts",'), "the runner's patterns were read");
  for (const suite of UNIT_SUITES) {
    assert.ok(globs.includes(`\n  "${suite}",`), `${suite}: a line of its own in the runner's patterns`);
    assert.ok(!suite.endsWith(".integration.test.ts") && !SUITE_ENTRIES.some((e) => e.suite === suite || e.entry === suite), `${suite}: a unit file, in no entry point's keeping`);
  }
  // The map is the code's own literal: the module that holds it imports nothing that could read a spec, a record or a note.
  assert.deepEqual([...read("scripts/test-report.mjs").matchAll(/^import .* from "([^"]+)";$/gm)].map((m) => m[1]), ["node:path"]);
});

test("a clean run through an entry point proves the suite's own cases, each by its exact title under the suite, and nothing under any other name", () => {
  assert.ok(SUITE_ENTRIES.length > 0);
  for (const { entry, suite } of SUITE_ENTRIES) {
    const { titles } = casesOf(read(suite));
    const mine = titles.map((t) => testInFile(suite, t));
    const clean = bunReport([result(entry, printed(titles))]);
    const others = [
      // The entry point ran, and is no result's file.
      entry, ...titles.map((t) => testInFile(entry, t)),
      // One character off is another test.
      ...titles.flatMap((t) => near(t).filter((n) => !titles.includes(n)).map((n) => testInFile(suite, n))),
      // A name for the suite as a whole is no case's name.
      testInFile(suite, suite), testInFile(suite, entry), testInFile(suite, `${suite} passes`),
      // Nor is a title under another suite.
      ...SUITE_ENTRIES.filter((e) => e.suite !== suite).flatMap((e) => titles.map((t) => testInFile(e.suite, t))),
    ];
    assert.ok(others.length > titles.length * 4, "the names that must prove nothing are there");
    assert.deepEqual(conclude(clean, [suite, ...mine, ...others]), passing([suite, ...mine]), suite);
    // One pass that stands for the whole suite, as a wrapper around a second runner prints, proves none of its cases.
    assert.deepEqual(conclude(bunReport([result(entry, `(pass) ${suite} passes\n`)]), mine), [], `${suite}: an aggregate pass`);
    // The same lines from an entry point the map does not hold stay that file's: nothing is the suite's by its titles alone.
    const stray = bunReport([result(STRAY, printed(titles))]);
    assert.deepEqual(conclude(stray, [suite, ...mine, STRAY, testInFile(STRAY, titles[0] ?? "")]), passing([STRAY, testInFile(STRAY, titles[0] ?? "")]), `${suite}: unmapped`);
  }
});

test("a run that did not run the suite clean proves no pass: an earlier pass that stood, a failing case, a crash, a kill, a skipped or todo case", () => {
  for (const { entry, suite } of SUITE_ENTRIES) {
    const { titles } = casesOf(read(suite));
    const [first = "", second = "", ...rest] = titles;
    assert.ok(rest.length > 0, `${suite}: at least three cases`);
    const mine = titles.map((t) => testInFile(suite, t));
    const all = [suite, entry, ...mine, ...titles.map((t) => testInFile(entry, t))];

    // Reused: the file did not run, so it names nothing, and the reader is told so by the suite's own name.
    const stood = bunReport([result(entry, printed(titles), { reused: true })], { list: [{ file: entry }] });
    assert.deepEqual(conclude(stood, all), [], `${suite}: reused`);
    const told = stood.reused;
    assert.ok(told, `${suite}: the report says what was reused`);
    // That refusal is the reader's own: names under a suite it is told was reused prove nothing either.
    const clean = bunReport([result(entry, printed(titles))]);
    assert.deepEqual(conclude({ ...clean, reused: told }, all), [], `${suite}: reused, with names`);
    // It bites because the report names the suite as reused; told only of the entry point, the reader would count the passes.
    assert.deepEqual(conclude({ ...clean, reused: { list: [{ file: entry }] } }, mine), passing(mine), `${suite}: the refusal is by the suite's name`);

    // A failing case: that case and its suite failed; the suite's other cases are not passes of a failing file.
    const red = bunReport([result(entry, `${printed([second, ...rest])}error: boom\n(fail) ${first} [1ms]\n`, { code: 1 })]);
    assert.deepEqual(conclude(red, all, 1), [`failed ${suite}`, `failed ${testInFile(suite, first)}`].sort(), `${suite}: a failing case`);

    // A crash before any case, a load error after some printed as passed, a file killed at its limit: an error under the suite, never a pass.
    for (const out of ["", `${printed(titles)}error: Cannot find module "./gone"\n`, `${printed([first])}run-tests: ${entry} still running after 300 s; killed\n`]) {
      const dead = bunReport([result(entry, out, { code: 1 })]);
      assert.equal(dead.errors, 1, `${suite}: an error`);
      assert.deepEqual(conclude(dead, all, 1), [`failed ${suite}`], `${suite}: crashed or killed`);
    }

    // A skipped or todo case has no result: it is not a pass, and nothing says it failed. The cases that ran keep theirs.
    const partial = bunReport([result(entry, `(skip) ${first}\n(todo) ${second}\n${printed(rest)}`)]);
    assert.equal(partial.skipped, 2);
    assert.deepEqual(conclude(partial, mine), passing(rest.map((t) => testInFile(suite, t))), `${suite}: skipped and todo`);
  }
});
