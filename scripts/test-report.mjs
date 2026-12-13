// The test runner's report for SOVA_OUT (scripts/run-tests.mjs), pure so it can be tested alone.

/**
 * A bun run's report for SOVA_OUT from each file's result: one failure per `(fail) <name> [ms]` line,
 * its message the error lines bun printed since the test before it; a file that failed with no such
 * line is an error named by its file. `failingFiles` lists every failing file, uncapped; `ranFiles` every file it
 * ran, so a merge run can tell a file that passed from one the selection never ran. `passedByFile` names each test
 * bun printed as passed, exactly as printed, under the file that ran it: only what this run printed, so a file whose
 * earlier pass was reused (it did not run) names none.
 */
export function bunReport(results) {
  const failures = [];
  const passedByFile = {};
  let errors = 0;
  for (const r of results) {
    const lines = r.out.split("\n");
    let since = 0;
    let named = 0;
    for (let i = 0; i < lines.length; i++) {
      const m = /^\((pass|fail|skip|todo)\) (.*?)(?: \[[\d.]+m?s\])?$/.exec(lines[i]);
      if (!m) continue;
      if (m[1] === "pass" && !r.reused && m[2]) (passedByFile[r.file] ??= []).push(m[2]);
      if (m[1] === "fail") {
        named++;
        const message = lines.slice(since, i).join("\n").trim();
        failures.push({ name: m[2], file: r.file, ...(message ? { message: message.slice(-2000) } : {}) });
      }
      since = i + 1;
    }
    if (r.code !== 0 && !named) {
      errors++;
      failures.push({ name: r.file, file: r.file, message: r.out.trim().slice(-2000) || `exit ${r.code}` });
    }
  }
  const sum = (k) => results.reduce((n, r) => n + r[k], 0);
  // Every failing file, uncapped (failures stops at 50): what a merge run reruns to tell flaky from broken.
  const failingFiles = [...new Set(results.filter((r) => r.code !== 0).map((r) => r.file))];
  const ranFiles = [...new Set(results.map((r) => r.file))];
  return { passed: sum("pass"), failed: sum("fail"), errors, skipped: sum("skip"), failures, failingFiles, ranFiles, ...(Object.keys(passedByFile).length ? { passedByFile } : {}) };
}

