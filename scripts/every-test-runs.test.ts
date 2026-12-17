// Every test file in the repository runs somewhere, or is on the short run-by-hand list with why
// (scripts/run-by-hand-tests.json). The test files: every tracked or new (not ignored) `*.test.*` file, and
// each pi-config extension's entry scripts (`<ext>/test.mjs`, `<ext>/tests/*.mjs` that no other code file
// names: a helper is named by what loads it). What runs them:
//   - Sova's runner (scripts/run-tests.mjs): the files its GLOBS match;
//   - a wrapper it runs: a file those globs match whose code holds the test's repo-root path as a whole
//     string literal (a FILES entry, runNodeTests(["x.test.mjs"]); quoted segments joined by commas count:
//     join(REPO, "scripts", "install.test.sh")). Comments, a test's own name and a longer string around
//     the path never count;
//   - a pi-config extension suite: its line in pi-config/README.md's Tests block, and what its runner
//     scripts load (string literals naming an existing file; a runner filtering `.test.ts` names loads every
//     `*.test.ts` in the extension folder and in each subfolder it names);
//   - a merge check that runs a set of its own (OTHER_RUNNERS).
// It fails on a file none of them reaches that isn't on the list, and on a list entry that is stale (it
// matches no file, or a file a runner reaches in full), lacks a reason or a run line, or names a test its
// file doesn't have.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { describe, test } from "node:test";
import { expandArgs, suiteOf } from "./merge-checks/lib.mjs";
import { globRe } from "./test-groups.mjs";

const ROOT = resolve(import.meta.dirname, "..");
const read = (p: string) => readFileSync(join(ROOT, p), "utf8");

/** Merge checks that run a set of tests of their own, each with the script that does (it must exist). */
const OTHER_RUNNERS = [
  { files: "playbooks/*/tests/*.test.mjs", runner: "scripts/merge-checks/playbook-tests.mjs" },
  { files: "pi-config/extensions/spec/tests/replay/replay.test.mjs", runner: "scripts/merge-checks/spec-replay.mjs" },
];

type Entry = { glob: string; reason?: string; run?: string; tests?: string[] };

const isTestFile = (f: string) => /\.test\.(?:[cm]?[jt]sx?|sh)$/.test(f);
const isCode = (f: string) => /\.(?:[cm]?[jt]sx?)$/.test(f) && !f.endsWith(".d.ts") && !f.endsWith(".d.mts");

/** The repository's files: tracked, plus new ones git doesn't ignore. */
function repoFiles(): string[] {
  return execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", "-z"], { cwd: ROOT, encoding: "utf8", maxBuffer: 256 << 20 })
    .split("\0")
    .filter((f) => f && existsSync(join(ROOT, f)));
}

/** Sova's runner's globs, read from scripts/run-tests.mjs (it exports nothing: running it starts a run). */
export function runnerGlobs(text: string): string[] {
  const m = /\nconst GLOBS = \[([\s\S]*?)\n\];/.exec(text);
  return m ? [...(m[1] ?? "").matchAll(/^\s*"([^"]+)",/gm)].map((x) => x[1] ?? "") : [];
}

/** A file's text with quoted path segments joined (`"a", "b.mjs"` reads as `a/b.mjs`). */
const joined = (text: string) => text.replace(/["'`]\s*,\s*["'`]/g, "/");
/** Code, not comments: a comment that mentions a path doesn't run or load it. A comment starts at a line's start or
 *  after a space or punctuation, never inside a path (`"playbooks/*\/tests"` or `"http://x"` hold no comment). */
const uncommented = (t: string) => t.replace(/(^|[\s;,(){}[\]])\/\*[\s\S]*?\*\//gm, "$1").replace(/(^|\s)\/\/.*$/gm, "$1");
/** The path-shaped string literals of a file's code, raw and with quoted segments joined: a whole literal of path
 *  characters between two of the same quote (so a stray quote elsewhere can't shift the pairing), never a test's or
 *  suite's name. */
export function codeLiterals(text: string): Set<string> {
  const code = uncommented(text).replace(/\b(?:test|it|describe|suite)(?:\.\w+)?\(\s*(["'`])[^"'`\n]*\1/g, "");
  return new Set([code, joined(code)].flatMap((t) => [...t.matchAll(/(["'`])([\w./@+-]+)\1/g)].map((m) => m[2] ?? "")));
}

/** What a pi-config extension suite reaches: the files its Tests-block commands name, and what they load. */
export function suiteReach(root: string, readme: string): Set<string> {
  const reached = new Set<string>();
  const queue: string[] = [];
  const reach = (abs: string) => {
    const rel = relative(root, abs);
    if (reached.has(rel) || !existsSync(abs) || !statSync(abs).isFile()) return;
    reached.add(rel);
    if (isCode(abs)) queue.push(abs);
  };
  for (const line of readme.matchAll(/^cd extensions\/([^ /]+) && /gm)) {
    const suite = suiteOf(readme, line[1] ?? "");
    if (!suite) continue;
    const cwd = join(root, "pi-config", suite.dir);
    for (const argv of suite.commands) {
      const args = expandArgs(argv, cwd).slice(1);
      for (let i = 0; i < args.length; i++) {
        const a = args[i] ?? "";
        if (a === "--import" || a === "--preload") reach(resolve(cwd, args[++i] ?? ""));
        else if (!a.startsWith("-")) reach(resolve(cwd, a));
      }
    }
  }
  const extRoot = (abs: string) => {
    const m = /^(.*\/pi-config\/extensions\/[^/]+)\//.exec(abs);
    return m?.[1] ?? dirname(abs);
  };
  while (queue.length) {
    const file = queue.shift()!;
    const text = readFileSync(file, "utf8");
    const base = extRoot(file);
    // Raw (a list of names) and joined (path.join("tests", "seam.mjs")).
    const literals = [...new Set([text, joined(text)].flatMap((t) => [...t.matchAll(/["'`]([^"'`\n$]+)["'`]/g)].map((m) => m[1] ?? "")))];
    for (const lit of literals) {
      if (!/\.(?:[cm]?[jt]sx?)$/.test(lit)) continue;
      for (const from of [dirname(file), base, join(base, "tests")]) reach(resolve(from, lit));
    }
    if (/endsWith\(\s*["']\.test\.ts["']\s*\)/.test(text)) {
      const dirs = [base, ...literals.map((l) => resolve(base, l)).filter((d) => d.startsWith(`${base}/`) && existsSync(d) && statSync(d).isDirectory())];
      for (const d of dirs) for (const f of readdirSync(d)) if (f.endsWith(".test.ts")) reach(join(d, f));
    }
  }
  return reached;
}

/** Each pi-config extension's entry scripts: `<ext>/test.mjs`, and each `<ext>/tests/*.mjs` no other code file names. */
export function extensionEntries(files: string[], text: (f: string) => string): string[] {
  const code = files.filter((f) => f.startsWith("pi-config/extensions/") && isCode(f));
  const candidates = files.filter((f) => /^pi-config\/extensions\/[^/]+\/(?:test\.mjs|tests\/[^/]+\.mjs)$/.test(f) && !isTestFile(f));
  const named = new Set<string>();
  const nameRe = (c: string) => new RegExp(`(?:^|[^\\w.-])${c.slice(c.lastIndexOf("/") + 1).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`);
  const res = new Map(candidates.map((c) => [c, nameRe(c)]));
  for (const f of code) {
    const t = uncommented(text(f));
    for (const c of candidates) if (c !== f && res.get(c)!.test(t)) named.add(c);
  }
  return candidates.filter((c) => !named.has(c) || c.endsWith("/test.mjs"));
}

describe("every test runs somewhere", () => {
  const files = repoFiles();
  const globs = runnerGlobs(read("scripts/run-tests.mjs"));
  const byRunner = files.filter((f) => globs.some((g) => globRe(g).test(f)));
  const wrapperPaths = new Set(byRunner.flatMap((f) => [...codeLiterals(read(f))]));
  const suites = suiteReach(ROOT, read("pi-config/README.md"));
  const tests = [...new Set([...files.filter(isTestFile), ...extensionEntries(files, read)])].sort();
  const list: Entry[] = JSON.parse(read("scripts/run-by-hand-tests.json")).files;
  /** How a file runs, or null. */
  const runner = (f: string) =>
    globs.some((g) => globRe(g).test(f)) ? "Sova's runner"
    : suites.has(f) ? "an extension suite"
    : OTHER_RUNNERS.some((o) => globRe(o.files).test(f)) ? "a merge check"
    : wrapperPaths.has(f) ? "a wrapper"
    : null;

  test("the inputs are real: the runner's globs, the extension suites, the test files", () => {
    assert.ok(globs.length >= 20, `scripts/run-tests.mjs GLOBS read as ${globs.length} globs`);
    assert.ok(byRunner.length >= 500, `${byRunner.length} files under Sova's runner`);
    assert.ok(suites.size >= 200, `${suites.size} files reached by extension suites`);
    for (const o of OTHER_RUNNERS) assert.ok(existsSync(join(ROOT, o.runner)), `${o.runner} exists`);
    // Known members of each way, so a reader that finds nothing can't pass.
    for (const f of ["server/chat-host.test.ts", "pi-config/extensions/claude-code/provider/bridge.test.ts", "pi-config/extensions/subagents/fork/background.test.ts", "pi-config/extensions/sandbox/tests/naive.mjs", "pi-config/extensions/llm-inflight/tests/pi-e2e.mjs", "pi-config/install.test.mjs"]) assert.ok(tests.includes(f) || files.includes(f), `${f} exists`);
    assert.equal(runner("server/chat-host.test.ts"), "Sova's runner");
    assert.equal(runner("pi-config/extensions/claude-code/provider/bridge.test.ts"), "an extension suite", "claude-code's runner loads provider/*.test.ts");
    assert.equal(runner("pi-config/extensions/subagents/fork/background.test.ts"), "an extension suite", "subagents' runner loads fork/*.test.ts");
    assert.equal(runner("pi-config/extensions/sandbox/tests/naive.mjs"), "an extension suite", "sandbox's run.mjs names its suites");
    assert.equal(runner("pi-config/extensions/llm-inflight/tests/pi-e2e.mjs"), "an extension suite", "llm-inflight's runner imports it");
    assert.equal(runner("pi-config/install.test.mjs"), "a wrapper");
  });

  test("a wrapper names its file in code: a comment, a test's name or a longer string never counts", () => {
    const f = "services/whatsapp/test/zz-example.test.mjs"; // no such file: this guard's own literals run nothing
    assert.ok(codeLiterals(`const FILES = [\n  "${f}",\n];`).has(f), "a FILES entry");
    assert.ok(codeLiterals(`runNodeTests(["${f}"]);`).has(f), "a runNodeTests argument");
    assert.ok(codeLiterals('spawnSync("bash", [join(REPO, "scripts", "install.test.sh")]);').has("scripts/install.test.sh"), "joined segments");
    assert.ok(codeLiterals(`const g = "playbooks/*/tests/*.test.mjs";\nconst FILES = ["${f}"];\n/** a comment */`).has(f), "a glob's /* opens no comment");
    for (const text of [`// ${f}`, `/* ${f} */`, `/**\n * runs ${f}\n */`, `const x = 1; // ${f}`, `test("${f}", () => {});`, `describe('${f}', () => {});`, `const why = "${f} needs baileys";`])
      assert.ok(!codeLiterals(text).has(f), `not from: ${text}`);
  });

  test("each test file has a runner, or is on the run-by-hand list", () => {
    const onList = (f: string) => list.some((e) => !e.tests && globRe(e.glob).test(f));
    const orphans = tests.filter((f) => !runner(f) && !onList(f));
    assert.deepEqual(orphans, [], "these test files run nowhere: give each a runner, or put it on scripts/run-by-hand-tests.json with why and how to run it");
  });

  test("the run-by-hand list is short, current and says why", () => {
    for (const e of list) {
      const hits = tests.filter((f) => globRe(e.glob).test(f));
      assert.ok(hits.length > 0, `${e.glob}: matches no test file (stale)`);
      assert.ok(e.reason?.trim(), `${e.glob}: no reason`);
      assert.ok(e.run?.trim(), `${e.glob}: no run line`);
      if (e.tests) {
        // A partial entry: its file runs, and only the tests it names are left out.
        for (const f of hits) {
          assert.ok(runner(f), `${f}: a partial entry's file must still have a runner`);
          for (const name of e.tests) assert.ok(read(f).includes(name), `${f}: no test named ${JSON.stringify(name)}`);
        }
      } else for (const f of hits) assert.equal(runner(f), null, `${f}: on the list, but ${runner(f)} runs it`);
    }
  });
});
