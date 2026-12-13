import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { bunReport } from "./test-report.mjs";

const out = (s: string) => s.replace(/^\n/, "");

describe("bunReport (run-tests' SOVA_OUT)", () => {
  test("names each failing test with the error bun printed above it, and sums the counts", () => {
    const r = bunReport([
      {
        file: "a.test.ts", code: 1, pass: 1, fail: 1, skip: 1,
        out: out(`
a.test.ts:
error: expect(received).toBe(expected)

Expected: 2
Received: 1
(fail) grp > one fails [0.15ms]
(pass) grp > ok
(skip) sk
`),
      },
      { file: "b.test.ts", code: 0, pass: 3, fail: 0, skip: 0, out: "(pass) x\n(pass) y\n(pass) z\n" },
    ]);
    assert.equal(r.passed, 4);
    assert.equal(r.failed, 1);
    assert.equal(r.skipped, 1);
    assert.equal(r.errors, 0);
    assert.equal(r.failures.length, 1);
    const [f] = r.failures;
    assert.ok(f);
    assert.equal(f.name, "grp > one fails");
    assert.equal(f.file, "a.test.ts");
    assert.ok(f.message?.includes("Received: 1"));
    assert.ok(!f.message?.includes("(pass)"));
    assert.deepEqual(r.failingFiles, ["a.test.ts"]);
  });

  test("a second failure's message holds only what came after the test before it", () => {
    const r = bunReport([{ file: "a.test.ts", code: 1, pass: 0, fail: 2, skip: 0, out: "boom one\n(fail) first\nboom two\n(fail) second [3ms]\n" }]);
    assert.deepEqual(r.failures.map((f: { name: string; message?: string }) => [f.name, f.message]), [["first", "boom one"], ["second", "boom two"]]);
  });

  test("a file that failed with no failing test (a crash, a kill) is an error named by its file", () => {
    const r = bunReport([{ file: "c.test.ts", code: 1, pass: 0, fail: 0, skip: 0, out: "run-tests: c.test.ts still running after 300 s; killed\n" }]);
    assert.equal(r.errors, 1);
    assert.deepEqual(r.failures, [{ name: "c.test.ts", file: "c.test.ts", message: "run-tests: c.test.ts still running after 300 s; killed" }]);
    assert.deepEqual(r.failingFiles, ["c.test.ts"]);
  });

  test("every failing file is listed even past the 50-failure cap the writer applies", () => {
    const many = Array.from({ length: 60 }, (_, i) => ({ file: `f${i}.test.ts`, code: 1, pass: 0, fail: 1, skip: 0, out: `(fail) t${i}\n` }));
    const r = bunReport(many);
    assert.equal(r.failingFiles.length, 60);
    assert.equal(r.failures.length, 60);
  });

  test("names each passed test exactly as bun printed it, under its file (passedByFile), only for a file that ran, exited 0 and counted a pass", () => {
    const r = bunReport([
      { file: "a.test.ts", code: 0, pass: 2, fail: 0, skip: 1, out: "(pass) grp > ok [0.21ms]\n(skip) sk\n(pass) grp > a (b) [c] > d\n" },
      { file: "b.test.ts", code: 0, pass: 1, fail: 0, skip: 0, out: "(pass) ok\n" },
      // A file that skipped everything and merely printed such a line: zero passed tests is zero named passes.
      { file: "skipped.test.ts", code: 0, pass: 0, fail: 0, skip: 2, out: "(skip) one\n(pass) foo\n(skip) two\n" },
      // A file that failed: its passes are not named (its result is not a pass), its failure still is.
      { file: "failing.test.ts", code: 1, pass: 1, fail: 1, skip: 0, out: "(pass) grp > ok\n(fail) grp > one fails\n" },
      // A file whose earlier pass stood: it did not run, whatever text it carries.
      { file: "reused.test.ts", code: 0, pass: 4, fail: 0, skip: 0, reused: true, out: "(pass) printed by an earlier run\n" },
      { file: "silent.test.ts", code: 0, pass: 0, fail: 0, skip: 0, out: "" },
    ]);
    assert.deepEqual(r.passedByFile, { "a.test.ts": ["grp > ok", "grp > a (b) [c] > d"], "b.test.ts": ["ok"] });
    assert.deepEqual(r.failures.map((f: { name: string; file: string }) => [f.file, f.name]), [["failing.test.ts", "grp > one fails"]]);
    // A run that printed no passed test has no such key at all: its report reads exactly as before.
    assert.equal("passedByFile" in bunReport([{ file: "c.test.ts", code: 1, pass: 0, fail: 1, skip: 0, out: "(fail) x\n" }]), false);
  });

  test("names every failed test under its file (failedByFile), beyond the fifty kept for display", () => {
    const sixty = Array.from({ length: 60 }, (_, i) => `(fail) case ${i + 1} [1ms]`).join("\n");
    const r = bunReport([
      { file: "big.test.ts", code: 1, pass: 0, fail: 60, skip: 0, out: `${sixty}\n` },
      { file: "ok.test.ts", code: 0, pass: 1, fail: 0, skip: 0, out: "(pass) fine\n" },
      { file: "reused.test.ts", code: 0, pass: 1, fail: 0, skip: 0, reused: true, out: "(fail) printed by an earlier run\n" },
      { file: "crash.test.ts", code: 1, pass: 0, fail: 0, skip: 0, out: "segfault\n" },
    ]);
    assert.deepEqual(Object.keys(r.failedByFile ?? {}), ["big.test.ts"], "a file that crashed with no failing test names none; a reused file ran nothing");
    assert.equal(r.failedByFile?.["big.test.ts"]?.length, 60);
    assert.equal(r.failedByFile?.["big.test.ts"]?.[59], "case 60", "the sixtieth failure is named exactly as printed");
    assert.equal(r.failures.filter((f: { file: string }) => f.file === "big.test.ts").length, 60, "the report itself still lists them; the runner cuts that list when it writes it");
    // A run with no failed test has no such key: its report reads exactly as before.
    assert.equal("failedByFile" in bunReport([{ file: "ok.test.ts", code: 0, pass: 1, fail: 0, skip: 0, out: "(pass) fine\n" }]), false);
  });

  test("lists every file it ran, passing or not (ranFiles): a reader can tell a file that ran from one never selected", () => {
    const r = bunReport([
      { file: "a.test.ts", code: 0, pass: 1, fail: 0, skip: 0, out: "(pass) a\n" },
      { file: "b.integration.test.ts", code: 1, pass: 0, fail: 1, skip: 0, out: "(fail) b\n" },
    ]);
    assert.deepEqual(r.ranFiles, ["a.test.ts", "b.integration.test.ts"]);
  });
});
