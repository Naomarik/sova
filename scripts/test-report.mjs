// The test runner's report for SOVA_OUT (scripts/run-tests.mjs), pure so it can be tested alone.

/**
 * A bun run's report for SOVA_OUT from each file's result: one failure per `(fail) <name> [ms]` line,
 * its message the error lines bun printed since the test before it; a file that failed with no such
 * line is an error named by its file. `failingFiles` lists every failing file, uncapped; `ranFiles` every file it
 * ran, so a merge run can tell a file that passed from one the selection never ran. `passedByFile` names each test
 * bun printed as passed, exactly as printed, under the file that ran it, and only for a file whose own result says so:
 * it ran in this run (never one whose earlier pass was reused), exited 0 and counted at least one pass. A `(pass)`
 * line in the output of any other file (one that failed, skipped everything, or only printed such text) names nothing.
 *
 * A limit a reader of named-test results must know: the report written to SOVA_OUT keeps at most 50 `failures`
 * (run-tests.mjs cuts the list; `failingFiles` stays whole). A failing test beyond those 50 is therefore named nowhere
 * in the report: a promise that names `<file> > <name>` for it gets no result of its own from that run (its file, when
 * named, still reads failed, and none of that file's tests can read passing from the run, since a failing file names
 * no pass). What the run cannot do is overturn an earlier pass of that same test at the same revision.
 */
export function bunReport(results) {
  const failures = [];
  const passedByFile = {};
  let errors = 0;
  for (const r of results) {
    const lines = r.out.split("\n");
    let since = 0;
    let named = 0;
    const passes = r.code === 0 && r.pass > 0 && !r.reused;
    for (let i = 0; i < lines.length; i++) {
      const m = /^\((pass|fail|skip|todo)\) (.*?)(?: \[[\d.]+m?s\])?$/.exec(lines[i]);
      if (!m) continue;
      if (m[1] === "pass" && passes && m[2]) (passedByFile[r.file] ??= []).push(m[2]);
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

