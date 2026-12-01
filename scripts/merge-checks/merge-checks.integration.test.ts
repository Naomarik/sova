// The merge checks as the queue runs them: a process in the tree it checks, its inputs in SOVA_MERGE_*,
// its report in SOVA_OUT. Each with nothing to do exits 0 and says why; each that runs reports counts.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";
import { scratchRoot } from "../../server/test-scratch.ts";
import { copyFromRepo, importClosure, REPO, RUNNER_FILES } from "../runner-copy.test.helper.ts";

const HERE = import.meta.dirname;
const script = (name: string) => join(HERE, `${name}.mjs`);

function repo() {
  const root = scratchRoot("mc-int-");
  const tree = join(root, "tree");
  mkdirSync(tree);
  const git = (...a: string[]) => execFileSync("git", ["-c", "user.email=t@example.com", "-c", "user.name=t", ...a], { cwd: tree, encoding: "utf8" }).trim();
  git("init", "-q", "-b", "master");
  writeFileSync(join(tree, "a.txt"), "a\n");
  git("add", "a.txt");
  git("commit", "-qm", "base");
  const base = git("rev-parse", "HEAD");
  return { root, tree, git, base };
}

/** This process's environment without what makes a check run as the queue's own (SOVA_VERB=merge and SOVA_MERGE_*, set
 *  when these tests run as a merge check themselves; SOVA_MERGE_PICKED=1 when the merge thread picked it): a case that
 *  wants one sets it. */
function cleanEnv(): NodeJS.ProcessEnv {
  const env = { ...process.env };
  delete env.SOVA_VERB;
  for (const k of Object.keys(env)) if (k.startsWith("SOVA_MERGE_")) delete env[k];
  return env;
}

function runCheck(name: string, tree: string, root: string, changed: string[], base: string, extra: Record<string, string> = {}) {
  const list = join(root, `changed-${name}.txt`);
  writeFileSync(list, changed.join("\n"));
  const out = join(root, `out-${name}-${Math.random().toString(36).slice(2)}.json`);
  const r = spawnSync(process.execPath, [script(name)], { cwd: tree, encoding: "utf8", env: { ...cleanEnv(), SOVA_MERGE_BASE: base, SOVA_MERGE_CHANGED: list, SOVA_OUT: out, ...extra } });
  let report: Record<string, unknown> | null = null;
  try { report = JSON.parse(readFileSync(out, "utf8")); } catch { /* none */ }
  return { code: r.status, out: `${r.stdout}${r.stderr}`, report };
}

describe("merge checks", () => {
  test("each check with nothing to do exits 0 and reports why it skipped", () => {
    const { root, tree, base } = repo();
    const cases: [string, RegExp][] = [
      ["ext-suites", /no change to a pi-config extension/],
      ["playbook-tests", /no change to a playbook in playbooks\//],
      ["spec-replay", /no change to the spec core/],
      ["statecharts", /no change to the statecharts/],
      ["spec", /no \.sova\/spec in this tree/],
      ["leak-scan", /no origin\/master: nothing would be published/],
      ["e2e", /no walkthrough selected/],
    ];
    for (const [name, why] of cases) {
      const r = runCheck(name, tree, root, ["server/x.ts"], base);
      assert.equal(r.code, 0, `${name}: ${r.out}`);
      assert.equal(r.report?.passed, 0);
      assert.equal(r.report?.failed, 0);
      assert.match(String(r.report?.skipped), why);
    }
  });

  test("e2e runs only walkthroughs under scripts/e2e of this tree: anything else selected fails, nothing built", () => {
    const { root, tree, base } = repo();
    const list = join(root, "c.txt");
    writeFileSync(list, "a.txt");
    const out = join(root, "e2e-out.json");
    const r = spawnSync(process.execPath, [script("e2e"), "../evil.mjs", "scripts/e2e/missing.mjs"], { cwd: tree, encoding: "utf8", env: { ...cleanEnv(), SOVA_MERGE_BASE: base, SOVA_MERGE_CHANGED: list, SOVA_OUT: out } });
    assert.equal(r.status, 1);
    assert.ok(!r.stdout.includes("pnpm run build"));
    const rep = JSON.parse(readFileSync(out, "utf8"));
    assert.equal(rep.failed, 2);
    assert.deepEqual(rep.failures.map((f: { name: string }) => f.name), ["../evil.mjs", "scripts/e2e/missing.mjs"]);
  });

  test("a triggered check whose tree lacks its runner skips, naming what is missing", () => {
    const { root, tree, base } = repo();
    assert.match(String(runCheck("spec-replay", tree, root, ["pi-config/extensions/spec/core/a.mjs"], base).report?.skipped), /no tests\/replay\/replay\.test\.mjs/);
    assert.match(String(runCheck("statecharts", tree, root, ["statecharts/src/a.cljs"], base).report?.skipped), /no scripts\/build-statecharts\.mjs/);
  });

  test("ext-suites runs each changed extension's README line and fails on a failing command", () => {
    const { root, tree, base } = repo();
    const ext = join(tree, "pi-config", "extensions");
    mkdirSync(join(ext, "good"), { recursive: true });
    mkdirSync(join(ext, "bad"), { recursive: true });
    writeFileSync(join(ext, "good", "t.mjs"), "console.log('good ran')\n");
    writeFileSync(join(ext, "bad", "t.mjs"), "process.exit(3)\n");
    writeFileSync(join(tree, "pi-config", "README.md"), "# pi-config\n\n## Tests\n\n```sh\ncd extensions/good && node t.mjs\ncd extensions/bad && node t.mjs\n```\n");
    const ok = runCheck("ext-suites", tree, root, ["pi-config/extensions/good/x.ts"], base);
    assert.equal(ok.code, 0, ok.out);
    assert.ok(ok.out.includes("good ran"));
    assert.partialDeepStrictEqual(ok.report, { passed: 1, failed: 0 });
    const bad = runCheck("ext-suites", tree, root, ["pi-config/extensions/good/x.ts", "pi-config/extensions/bad/x.ts"], base);
    assert.equal(bad.code, 1);
    assert.partialDeepStrictEqual(bad.report, { passed: 1, failed: 1 });
    assert.partialDeepStrictEqual((bad.report?.failures as { name: string; message: string }[])[0], { name: "pi-config bad: node t.mjs", message: "exit 3" });
    const none = runCheck("ext-suites", tree, root, ["pi-config/extensions/other/x.ts"], base);
    assert.equal(none.code, 0);
    assert.match(String(none.report?.skipped), /no Tests line for other/);
  });

  test("playbook-tests runs the tests/ folder of each changed playbook that has one, and fails on a failing file", () => {
    const { root, tree, base } = repo();
    const put = (p: string, text: string) => {
      mkdirSync(join(tree, p, ".."), { recursive: true });
      writeFileSync(join(tree, p), text);
    };
    put("playbooks/good/tests/a.test.mjs", "import { test } from 'node:test';\ntest('good ran', () => {});\n");
    put("playbooks/good/tests/helper.mjs", "throw new Error('not a test file');\n");
    put("playbooks/bad/tests/a.test.mjs", "import { test } from 'node:test';\ntest('bad', () => { throw new Error('bad failed'); });\n");
    put("playbooks/plain/PLAYBOOK.md", "# plain\n");
    const ok = runCheck("playbook-tests", tree, root, ["playbooks/good/PLAYBOOK.md", "playbooks/plain/PLAYBOOK.md"], base);
    assert.equal(ok.code, 0, ok.out);
    assert.ok(ok.out.includes("good ran"));
    assert.partialDeepStrictEqual(ok.report, { passed: 1, failed: 0, notes: ["no tests/ folder: plain"] });
    const bad = runCheck("playbook-tests", tree, root, ["playbooks/good/scripts/x.mjs", "playbooks/bad/tests/a.test.mjs"], base);
    assert.equal(bad.code, 1, bad.out);
    assert.partialDeepStrictEqual(bad.report, { passed: 1, failed: 1 });
    assert.partialDeepStrictEqual((bad.report?.failures as { name: string }[])[0], { name: "playbook bad: node --test playbooks/bad/tests/*.test.mjs", file: "playbooks/bad/tests" });
    const none = runCheck("playbook-tests", tree, root, ["playbooks/plain/PLAYBOOK.md", "system-playbooks/good/tests/a.test.mjs"], base);
    assert.equal(none.code, 0);
    assert.match(String(none.report?.skipped), /no tests\/ folder in the changed playbooks \(plain\)/);
  });

  test("leak-scan against origin: a clean range passes, a planted name fails without printing it, no names file fails closed", () => {
    const { root, tree, git, base } = repo();
    const origin = join(root, "origin.git");
    execFileSync("git", ["init", "-q", "--bare", origin]);
    git("remote", "add", "origin", origin);
    git("push", "-q", "origin", "master");
    git("fetch", "-q", "origin");
    const names = join(root, "names.json");
    const TERM = "Quokka-Tower-9";
    writeFileSync(names, JSON.stringify({ privateNames: [TERM] }, null, 1));
    writeFileSync(join(tree, "b.txt"), "plain\n");
    git("add", "b.txt");
    git("commit", "-qm", "clean");
    const clean = runCheck("leak-scan", tree, root, ["b.txt"], base, { SOVA_LEAK_NAMES: names });
    assert.equal(clean.code, 0, clean.out);
    assert.partialDeepStrictEqual(clean.report, { passed: 1, failed: 0 });
    writeFileSync(join(tree, "c.txt"), `hello ${TERM}\n`);
    git("add", "c.txt");
    git("commit", "-qm", "leaky");
    const hit = runCheck("leak-scan", tree, root, ["c.txt"], base, { SOVA_LEAK_NAMES: names });
    assert.equal(hit.code, 1);
    assert.ok(!hit.out.toLowerCase().includes(TERM.toLowerCase()));
    assert.ok(!JSON.stringify(hit.report).toLowerCase().includes(TERM.toLowerCase()));
    assert.equal(hit.report?.failed, 1);
    const closed = runCheck("leak-scan", tree, root, ["c.txt"], base, { SOVA_LEAK_NAMES: join(root, "missing.json") });
    assert.equal(closed.code, 2);
    assert.equal(closed.report?.failed, 1);
    // As the queue's check, a project with no names yet is scanned for secrets only, and says the push is held.
    const asCheck = runCheck("leak-scan", tree, root, ["c.txt"], base, { SOVA_LEAK_NAMES: join(root, "missing.json"), SOVA_VERB: "merge" });
    assert.equal(asCheck.code, 0);
    assert.match(String((asCheck.report?.notes as string[])[0]), /private names not set up yet.*push is held/);
    // An empty list is an answer: the project has no private names; secrets only, nothing held.
    const emptyNames = join(root, "empty.json");
    writeFileSync(emptyNames, JSON.stringify({ privateNames: [] }));
    const empty = runCheck("leak-scan", tree, root, ["c.txt"], base, { SOVA_LEAK_NAMES: emptyNames, SOVA_VERB: "merge" });
    assert.equal(empty.code, 0);
    assert.deepEqual(empty.report?.notes, []);
    writeFileSync(join(tree, "d.txt"), `key = "sk-${"a".repeat(40)}"\n`);
    git("add", "d.txt");
    git("commit", "-qm", "secret");
    const secret = runCheck("leak-scan", tree, root, ["d.txt"], base, { SOVA_LEAK_NAMES: join(root, "missing.json"), SOVA_VERB: "merge" });
    assert.equal(secret.code, 1);
  });

  test("spec: a tree with a spec is checked by the spec tools; missing tools fail rather than pass", () => {
    const { root, tree, base } = repo();
    mkdirSync(join(tree, ".sova", "spec", "claims"), { recursive: true });
    const r = runCheck("spec", tree, root, ["a.txt"], base, { SOVA_SPEC_CORE: join(root, "no-core") });
    assert.equal(r.code, 1);
    assert.match(String((r.report?.failures as { message: string }[])[0]?.message), /spec tools aren't at/);
  });

  test("every optional check Sova declares, run bare as a trial runs it (no selection) on a branch with nothing for it, exits 0 and says why it skipped", () => {
    // A trial picks every optional check with no selection (queue.ts optionalPicks). Each of Sova's runs here in a tree
    // holding its own scripts (each file its command names, with their imports) and the test runner, at the target's
    // tip: the branch changes nothing, every tracked file reads as changed and the check as picked, as a trial says.
    // A new optional check that fails without a selection fails this test by name.
    const def = JSON.parse(readFileSync(join(REPO, ".sova/project.json"), "utf8"));
    const optional = (def.merge.checks as { id: string; run: string[]; optional?: boolean }[]).filter((c) => c.optional);
    assert.ok(optional.map((c) => c.id).includes("integration-group"));
    const root = scratchRoot("mc-bare-");
    const tree = join(root, "tree");
    const isFile = (a: string) => !a.startsWith("-") && !!statSync(join(REPO, a), { throwIfNoEntry: false })?.isFile();
    copyFromRepo(tree, [...new Set([...RUNNER_FILES, ".sova/project.json", ...importClosure(optional.flatMap((c) => c.run.filter(isFile)))])]);
    const git = (...a: string[]) => execFileSync("git", ["-c", "user.email=t@example.com", "-c", "user.name=t", ...a], { cwd: tree, encoding: "utf8" }).trim();
    git("init", "-q", "-b", "master");
    git("add", "-A");
    git("commit", "-qm", "target");
    const tip = git("rev-parse", "HEAD");
    const list = join(root, "changed.txt");
    writeFileSync(list, `${git("ls-tree", "-r", "--name-only", "HEAD")}\n`);
    for (const c of optional) {
      assert.ok(!c.run.join(" ").includes("${"), `${c.id} takes no template a bare run can't fill`);
      const out = join(root, `out-${c.id}.json`);
      const env: NodeJS.ProcessEnv = { ...cleanEnv(), SOVA_VERB: "merge", SOVA_MERGE_BASE: tip, SOVA_MERGE_TIP: tip, SOVA_MERGE_TARGET: "master", SOVA_MERGE_CHANGED: list, SOVA_MERGE_PICKED: "1", SOVA_OUT: out };
      delete env.SOVA_TEST_FILE;
      const [cmd = "", ...args] = c.run;
      const r = spawnSync(cmd, args, { cwd: tree, encoding: "utf8", env, timeout: 120_000 });
      let report: Record<string, unknown> | null = null;
      try { report = JSON.parse(readFileSync(out, "utf8")); } catch { /* none */ }
      assert.equal(r.status, 0, `${c.id} run bare: ${r.stdout}${r.stderr}`);
      assert.equal(report?.passed, 0, c.id);
      assert.equal(report?.failed, 0, c.id);
      assert.equal(typeof report?.skipped === "string" && report.skipped.length > 0, true, `${c.id} says why it skipped: ${JSON.stringify(report)}`);
    }
  });
});
