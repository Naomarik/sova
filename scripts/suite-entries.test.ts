import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { test } from "node:test";
import { globRegex, runnerGlobs } from "../server/harness/boundary-scan";
import { bunReport, selectedFiles, SUITE_ENTRIES } from "./test-report.mjs";

const root = resolve(import.meta.dirname, "..");
const read = (file: string) => readFileSync(join(root, file), "utf8");

test("each suite has one integration entry, importing only that suite, and no second route through the globs", () => {
  const globs = runnerGlobs(read("scripts/run-tests.mjs")).map(globRegex);
  const discovered = (file: string) => globs.some((g) => g.test(file));
  const entries = readdirSync(import.meta.dirname).filter((f) => f.startsWith("suite-entry-")).map((f) => `scripts/${f}`);
  assert.deepEqual(SUITE_ENTRIES.map((x) => x.entry).sort(), entries.sort());
  assert.equal(new Set(SUITE_ENTRIES.map((x) => x.suite)).size, entries.length);
  for (const { entry, suite } of SUITE_ENTRIES) {
    assert.ok(entry.endsWith(".integration.test.ts") && discovered(entry), entry);
    assert.ok(existsSync(join(root, suite)) && !discovered(suite), suite);
    const code = read(entry).replace(/^\s*\/\/.*$/gm, "").trim();
    assert.equal(code, `import "${relative(import.meta.dirname, join(root, suite))}";`, entry);
  }
});

test("either spelling reruns the entry once; only the suite has results, including failures and reuse", () => {
  for (const { entry, suite } of SUITE_ENTRIES) {
    const names = [entry, suite].flatMap((f) => [f, `./${f}`, join(root, f)]);
    for (const selection of [...names.map((n) => [n]), names]) assert.deepEqual(selectedFiles(root, selection), [entry]);
    const file = { file: entry, code: 0, pass: 1, fail: 0, skip: 1, out: "(pass) ok\n(skip) later\n(todo) next\n" };
    const clean = bunReport([file]);
    assert.deepEqual(clean.ranFiles, [entry, suite]);
    assert.deepEqual(clean.passedByFile, { [suite]: ["ok"] });
    assert.equal(clean.passed, 1);
    assert.equal(clean.skipped, 1);
    const failed = bunReport([{ ...file, code: 1, fail: 1, out: file.out + "(fail) broken\n" }]);
    assert.deepEqual(failed.failingFiles, [suite]);
    assert.deepEqual(failed.failures, [{ file: suite, name: "broken" }]);
    assert.deepEqual(failed.failedByFile, { [suite]: ["broken"] });
    assert.equal(failed.passedByFile, undefined);
    assert.deepEqual(selectedFiles(root, failed.failingFiles), [entry]);
    const killed = bunReport([{ ...file, code: 1, out: "(pass) ok\nkilled" }]);
    assert.equal(killed.errors, 1);
    assert.deepEqual(killed.failures, [{ file: suite, name: suite, message: "(pass) ok\nkilled" }]);
    assert.equal(killed.passedByFile, undefined);
    const cached = bunReport([{ ...file, skip: 0, reused: true }], { list: [{ file: entry }] });
    assert.deepEqual(cached.reused?.list, [{ file: suite }]);
    assert.equal(cached.passedByFile, undefined);
  }
});

test("an unmapped entry earns no result for any suite, even with the same title", () => {
  const file = "scripts/suite-entry-unmapped.integration.test.ts";
  const r = bunReport([{ file, code: 0, pass: 1, fail: 0, skip: 0, out: "(pass) ok\n" }]);
  assert.deepEqual(r.ranFiles, [file]);
  assert.deepEqual(r.passedByFile, { [file]: ["ok"] });
});
