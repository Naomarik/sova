// The test runner's report for SOVA_OUT (scripts/run-tests.mjs), pure so it can be tested alone.
import { relative, resolve } from "node:path";

// One static import per entry, no tests of its own. The entry's suffix gives it its tier;
// a result belongs to the suite it imports. Never infer this from a printed test name.
export const SUITE_ENTRIES = [
  { entry: "scripts/suite-entry-align.integration.test.ts", suite: "pi-config/extensions/mode/align.test.ts" },
  { entry: "scripts/suite-entry-check-fingerprint.integration.test.ts", suite: "pi-config/extensions/spec/tests/check-fingerprint.test.mjs" },
  { entry: "scripts/suite-entry-decision-entries.integration.test.ts", suite: "pi-config/extensions/spec/tests/decision-entries.test.mjs" },
];
const suiteOf = (file) => SUITE_ENTRIES.find(({ entry, suite }) => file === entry || file === suite);

/** A rerun names the original suite. Either name (even both together) runs its entry once. */
export function selectedFiles(root, names) {
  const seen = new Set();
  return names.flatMap((name) => {
    const pair = suiteOf(relative(root, resolve(root, name)));
    if (!pair) return [name];
    if (seen.has(pair)) return [];
    seen.add(pair);
    return [pair.entry];
  });
}

/** Both the entry and the suite ran, but only the suite has results. */
export function ranFiles(files) {
  return [...new Set(files.flatMap((file) => {
    const pair = suiteOf(file);
    return pair ? [pair.entry, pair.suite] : [file];
  }))];
}
const resultFile = (file) => suiteOf(file)?.suite ?? file;

/**
 * A bun run's report for SOVA_OUT from each file's result: one failure per `(fail) <name> [ms]` line,
 * its message the error lines bun printed since the test before it; a file that failed with no such
 * line is an error named by its file. `failingFiles` lists every failing file, uncapped; `ranFiles` every file it
 * ran, so a merge run can tell a file that passed from one the selection never ran. `passedByFile` names each test
 * bun printed as passed, exactly as printed, under the file that ran it, and only for a file whose own result says so:
 * it ran in this run (never one whose earlier pass was reused), exited 0 and counted at least one pass. A `(pass)`
 * line in the output of any other file (one that failed, skipped everything, or only printed such text) names nothing.
 * `failedByFile` names each test bun printed as failed, exactly as printed, under its file, and every one of them:
 * the report written to SOVA_OUT keeps at most 50 `failures` (run-tests.mjs cuts that list for display), so this is
 * where a failing test beyond the fiftieth is still named, and its failure recorded against an earlier pass.
 */
export function bunReport(results, reused) {
  const failures = [];
  const passedByFile = {};
  const failedByFile = {};
  let errors = 0;
  for (const r of results) {
    const file = resultFile(r.file);
    const lines = r.out.split("\n");
    let since = 0;
    let named = 0;
    const passes = r.code === 0 && r.pass > 0 && !r.reused;
    for (let i = 0; i < lines.length; i++) {
      const m = /^\((pass|fail|skip|todo)\) (.*?)(?: \[[\d.]+m?s\])?$/.exec(lines[i]);
      if (!m) continue;
      if (m[1] === "pass" && passes && m[2]) (passedByFile[file] ??= []).push(m[2]);
      if (m[1] === "fail") {
        named++;
        if (!r.reused && m[2]) (failedByFile[file] ??= []).push(m[2]);
        const message = lines.slice(since, i).join("\n").trim();
        failures.push({ name: m[2], file, ...(message ? { message: message.slice(-2000) } : {}) });
      }
      since = i + 1;
    }
    if (r.code !== 0 && !named) {
      errors++;
      failures.push({ name: file, file, message: r.out.trim().slice(-2000) || `exit ${r.code}` });
    }
  }
  const sum = (k) => results.reduce((n, r) => n + r[k], 0);
  // Every failing file, uncapped (failures stops at 50): what a merge run reruns to tell flaky from broken.
  const failingFiles = [...new Set(results.filter((r) => r.code !== 0).map((r) => resultFile(r.file)))];
  return {
    passed: sum("pass"), failed: sum("fail"), errors, skipped: sum("skip"), failures, failingFiles,
    ranFiles: ranFiles(results.map((r) => r.file)),
    ...(Object.keys(passedByFile).length ? { passedByFile } : {}),
    ...(Object.keys(failedByFile).length ? { failedByFile } : {}),
    ...(reused ? { reused: { ...reused, list: reused.list.map((r) => ({ ...r, file: resultFile(r.file) })) } } : {}),
  };
}

