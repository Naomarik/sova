// Every pi-config extension suite starts on a throwaway home, never the user's: ext-suites.mjs puts one in
// the environment each suite starts with (suiteHome, below; ext-suites-home.integration.test.ts drives
// it), and each suite's own commands set one up too, so a suite run by hand from its README line gets one
// as well. The homes: claude-code/tests/hermetic-env.mjs, and the sandbox's tests/redteam-home.mjs (outside
// /tmp, which the sandbox replaces; its header says why). This guard reads pi-config/README.md's Tests
// block and fails on a command that could start without one:
//   node --test …   without `--import` of one of them (node passes it to each file)
//   bun …           started bare: Bun reads HOME once, at start, so an in-process change is too late (and
//                   hermetic-env refuses there); it runs through `node <claude-code/tests/with-home.mjs> bun …`,
//                   which puts the home in its environment first
//   node <script>   whose first import is neither; or, for a script
//                   with a --live mode that needs the real login (subagents' smoke tests), whose first
//                   statement after its imports is `if (!LIVE) await import(<one of them>)`, run without --live
//   anything else   an unknown runner
// NO_HOME names the only commands that need none, each with its reason.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { describe, test } from "node:test";
import { scratchRoot } from "../../server/test-scratch.ts";
import { expandArgs, SUITE_DROPPED_ENV, suiteHome, suiteOf } from "./lib.mjs";

const ROOT = resolve(import.meta.dirname, "..", "..");
const HERMETIC = "pi-config/extensions/claude-code/tests/hermetic-env.mjs";
const HOMES = [HERMETIC, "pi-config/extensions/sandbox/tests/redteam-home.mjs"];
/** Commands that start no test and read no home, by script (root-relative), with why. */
const NO_HOME: Record<string, string> = {
  "pi-config/extensions/claude-code/provider/typecheck.mjs": "runs the repo's pinned tsc over one file: a type check, no test, no home read or written",
};

/** The extensions with a line in the Tests block. */
export function suiteNames(readme: string): string[] {
  return [...readme.matchAll(/^cd extensions\/([^ /]+) && /gm)].map((m) => m[1] ?? "");
}

/** The first `import` of a module, its specifier (a side-effect import or `… from "x"`), else null. */
export function firstImport(text: string): string | null {
  for (const line of text.split("\n")) {
    const m = /^import\s+(?:[^'"]*?\sfrom\s+)?["']([^"']+)["']/.exec(line);
    if (m) return m[1] ?? null;
    if (/^(?:export|const|let|var|function|class|await|async)\b/.test(line)) return null;
  }
  return null;
}

/** The home module a script loads before its own code: its first import, or the `--live`-gated dynamic import
 *  that is its first statement after the imports (a live run uses the real login on purpose). */
export function homeImport(text: string): string | null {
  const first = firstImport(text);
  if (first && !first.startsWith("node:")) return first;
  const lines = text.split("\n").filter((l) => l.trim() && !/^\s*(?:\/\/|\/\*|\*)/.test(l));
  const body = lines.filter((l) => !/^import\s/.test(l) && !/^\s+[^\s]/.test(l) && !/^\}/.test(l)).filter((l) => !/^const LIVE = process\.argv\.includes\("--live"\);$/.test(l));
  const m = /^if \(!(?:LIVE|process\.argv\.includes\("--live"\))\) await import\(["']([^"']+)["']\);$/.exec(body[0] ?? "");
  return m?.[1] ?? first;
}

/** Each Tests-block command that could start without a throwaway home: "<ext>: <command>: why". */
export function homeless(root: string, readme: string): string[] {
  const out: string[] = [];
  const rel = (p: string) => relative(root, p);
  for (const ext of suiteNames(readme)) {
    const suite = suiteOf(readme, ext);
    if (!suite) { out.push(`${ext}: its line does not parse`); continue; }
    const cwd = join(root, "pi-config", suite.dir);
    for (const argv of suite.commands) {
      const say = (why: string) => out.push(`${ext}: ${argv.join(" ")}: ${why}`);
      const [cmd, ...args] = expandArgs(argv, cwd);
      const flag = (name: string) => { const v = args[args.indexOf(name) + 1]; return args.includes(name) && v ? rel(resolve(cwd, v)) : null; };
      if (cmd === "node" && args.includes("--test")) {
        const home = flag("--import");
        if (!home || !HOMES.includes(home)) say(`node --test needs --import ${relative(cwd, join(root, HERMETIC))} (or sandbox's tests/redteam-home.mjs)`);
      } else if (cmd === "bun") {
        say(`bun reads HOME at start: run it through node ${relative(cwd, join(root, "pi-config/extensions/claude-code/tests/with-home.mjs"))}`);
      } else if (cmd === "node") {
        const script = args.find((a) => !a.startsWith("-"));
        if (!script) { say("no script"); continue; }
        const file = resolve(cwd, script);
        if (NO_HOME[rel(file)]) continue;
        if (!existsSync(file)) { say(`${script} does not exist`); continue; }
        const first = homeImport(readFileSync(file, "utf8"));
        if (args.includes("--live")) { say("a --live run uses the real home"); continue; }
        const home = first && (first.startsWith(".") ? rel(resolve(dirname(file), first)) : first);
        if (!home || !HOMES.includes(home)) say(`${rel(file)}'s first import is ${first ?? "none"}, not ${HOMES.join(" or ")}`);
      } else say(`unknown runner ${cmd}`);
    }
  }
  return out;
}

describe("every extension suite starts on a throwaway home", () => {
  const readme = readFileSync(join(ROOT, "pi-config", "README.md"), "utf8");

  test("no command of pi-config/README.md's Tests block can start without one", () => {
    // Not by scanning nothing: Sova's suites, each command of them read.
    assert.ok(suiteNames(readme).length >= 20, `the Tests block lists ${suiteNames(readme).length} suites`);
    assert.deepEqual(homeless(ROOT, readme), []);
  });

  test("each kind of homeless command is caught, and each with a home passes", () => {
    const root = scratchRoot("suite-homes-");
    const ext = join(root, "pi-config", "extensions");
    const write = (p: string, text: string) => { mkdirSync(dirname(join(ext, p)), { recursive: true }); writeFileSync(join(ext, p), text); };
    write("claude-code/tests/hermetic-env.mjs", "");
    write("claude-code/provider/typecheck.mjs", "");
    write("claude-code/tests/with-home.mjs", 'import "./hermetic-env.mjs";\n');
    write("sandbox/tests/redteam-home.mjs", "");
    write("good/tests/run.mjs", '// a comment\nimport "../../claude-code/tests/hermetic-env.mjs"; // first\nimport x from "node:fs";\n');
    write("good/tests/red.mjs", 'import "../../sandbox/tests/redteam-home.mjs";\n');
    write("bad/tests/run.mjs", 'import { readdirSync } from "node:fs";\nimport "../../claude-code/tests/hermetic-env.mjs";\n');
    write("bad/tests/none.mjs", "console.log(1);\n");
    const block = (lines: string[]) => `# x\n\n## Tests\n\n\`\`\`sh\n${lines.join("\n")}\n\`\`\`\n`;
    const good = block([
      "cd extensions/good && node --test --import ../claude-code/tests/hermetic-env.mjs a.test.ts && node tests/run.mjs && node tests/red.mjs",
      "cd extensions/good && node ../claude-code/tests/with-home.mjs bun test --preload ../claude-code/tests/hermetic-env.mjs ./b.test.ts",
      "cd extensions/btw && node ../claude-code/provider/typecheck.mjs ../../btw/btw.ts",
    ]);
    assert.deepEqual(homeless(root, good), []);
    // Every command of a line is read, not only the first.
    const all = homeless(root, block(["cd extensions/bad && node --test a.test.ts && bun test ./c.test.ts && node tests/none.mjs"]));
    assert.equal(all.length, 3, all.join("\n"));
    const first = (cmd: string) => homeless(root, block([`cd extensions/bad && ${cmd}`]))[0] ?? "(none)";
    assert.match(first("node --test a.test.ts"), /needs --import/);
    assert.match(first("node --test --import ./other.mjs b.test.ts"), /needs --import/);
    assert.match(first("bun test ./c.test.ts"), /run it through node \.\.\/claude-code\/tests\/with-home\.mjs/);
    assert.match(first("bun test --preload ../claude-code/tests/hermetic-env.mjs ./c.test.ts"), /bun reads HOME at start/);
    assert.match(first("node tests/run.mjs"), /first import is node:fs/);
    assert.match(first("node tests/none.mjs"), /first import is none/);
    assert.match(first("node tests/gone.mjs"), /does not exist/);
    assert.match(first("npx vitest"), /unknown runner npx/);
  });

  test("homeImport: the first import, or a --live-gated dynamic import first after the imports", () => {
    const gated = 'import a from "node:fs";\nimport { b,\n  c } from "./runtime.mjs";\n// why\nconst LIVE = process.argv.includes("--live");\nif (!LIVE) await import("../h.mjs");\nrun();';
    assert.equal(homeImport(gated), "../h.mjs");
    assert.equal(homeImport('import a from "node:fs";\nif (!process.argv.includes("--live")) await import("../h.mjs");'), "../h.mjs");
    assert.equal(homeImport('import a from "node:fs";\nrun();\nif (!LIVE) await import("../h.mjs");'), "node:fs", "after other code it is too late");
    assert.equal(homeImport('import a from "node:fs";\nif (LIVE) await import("../h.mjs");'), "node:fs", "only the offline run's gate");
  });

  test("firstImport reads past comments and stops at code", () => {
    assert.equal(firstImport('// x\n/* y */\nimport "./a.mjs";\nimport "./b.mjs";'), "./a.mjs");
    assert.equal(firstImport('import { a, b } from "./a.mjs";'), "./a.mjs");
    assert.equal(firstImport("import x from 'node:fs';"), "node:fs");
    assert.equal(firstImport('const a = 1;\nimport "./late.mjs";'), null);
  });
});

describe("suiteHome", () => {
  test("a fresh home under the temp dir, in the environment, and nothing that names a real directory", () => {
    const from: Record<string, string> = { PATH: "/bin", HOME: "/home/someone", PI_CODING_AGENT_DIR: "/home/someone/.pi/agent", CLAUDE_CONFIG_DIR: "/c", XDG_CONFIG_HOME: "/x", GIT_DIR: "/g", NODE_TEST_CONTEXT: "child", GIT_CEILING_DIRECTORIES: "/elsewhere" };
    const a = suiteHome(from);
    const b = suiteHome(from);
    try {
      assert.notEqual(a.root, b.root, "each suite its own");
      assert.ok(a.root.startsWith(`${realpathSync(tmpdir())}/`), a.root);
      assert.equal(a.env.HOME, join(a.root, "home"));
      assert.equal(a.env.USERPROFILE, a.env.HOME);
      // hermetic-env.mjs keeps a home whose HOME is <SOVA_TEST_HOME>/home rather than making another.
      assert.equal(a.env.SOVA_TEST_HOME, a.root);
      assert.ok(existsSync(join(a.root, "home", ".pi", "agent")) && existsSync(join(a.root, "home", ".claude")));
      for (const name of SUITE_DROPPED_ENV) assert.equal(a.env[name], undefined, name);
      assert.equal(a.env.PATH, "/bin");
      assert.deepEqual(a.env.GIT_CEILING_DIRECTORIES?.split(":"), [a.root, dirname(a.root), "/elsewhere"]);
      assert.equal(from.HOME, "/home/someone", "the caller's env is left as it was");
    } finally {
      a.remove();
      b.remove();
    }
    assert.ok(!existsSync(a.root) && !existsSync(b.root), "remove() takes the whole root");
  });
});
