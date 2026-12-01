// Runs standalone `node --test` files (tests that live outside Sova's runner globs: pi-config's installer,
// the hermetic agent dir script, the WhatsApp sender, the site's screens tooling) as one test of a thin
// *.integration.test.ts wrapper. The child inherits this process's environment, so it runs on the
// throwaway home the runner made for the wrapper; each file is named literally in its wrapper, which is
// how the every-test-has-a-runner guard finds it.
import { strict as assert } from "node:assert";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const REPO = join(dirname(fileURLToPath(import.meta.url)), "..");

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");

/**
 * `node --test <files>` from `cwd` (repo-relative); fails with the child's output unless every test passed and none
 * was skipped. `skip`: whole test names left out on purpose (each on the run-by-hand list), each still a test in `files`.
 */
export function runNodeTests(files: string[], opts: { cwd?: string; timeoutMs?: number; skip?: string[] } = {}): { pass: number } {
  const cwd = join(REPO, opts.cwd ?? ".");
  const timeout = opts.timeoutMs ?? 240_000;
  const skip = opts.skip ?? [];
  const skipArgs = skip.map((name) => `--test-skip-pattern=/^${escape(name)}$/`);
  const r = spawnSync("node", ["--test", "--test-reporter=tap", ...skipArgs, ...files], { cwd, encoding: "utf8", timeout, env: process.env });
  const out = `${r.stdout ?? ""}\n${r.stderr ?? ""}`;
  const count = (k: string) => Number(new RegExp(`^# ${k} (\\d+)$`, "m").exec(r.stdout ?? "")?.[1] ?? NaN);
  // Each failing test's block (`not ok` up to its closing `...`, nested ones included), then the end of the output.
  const failures = (r.stdout ?? "").match(/^\s*not ok [\s\S]*?^\s*\.\.\.$/gm) ?? [];
  const tail = `${failures.join("\n").slice(0, 8000)}\n--- end of output ---\n${out.slice(-3000)}`;
  assert.equal(r.error, undefined, `node --test could not run: ${r.error?.message}\n${tail}`);
  assert.equal(r.status, 0, `node --test ${files.join(" ")} failed (exit ${r.status}, signal ${r.signal}):\n${tail}`);
  assert.equal(count("fail"), 0, tail);
  assert.equal(count("skipped"), 0, `a test was skipped:\n${tail}`);
  // --test-skip-pattern drops a test from the report altogether: each name left out must still name a test.
  const sources = files.map((f) => readFileSync(join(cwd, f), "utf8")).join("\n");
  for (const name of skip) assert.ok(sources.includes(name), `no test named ${JSON.stringify(name)} is left to skip in ${files.join(", ")}`);
  assert.equal(count("todo"), 0, `a test is todo:\n${tail}`);
  const pass = count("pass");
  assert.ok(pass > 0, `no test passed:\n${tail}`);
  return { pass };
}
