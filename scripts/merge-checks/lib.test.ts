import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";
import { scratchRoot } from "../../server/test-scratch.ts";
import { changedExtensions, changedPlaybooks, context, expandArgs, opt, suiteOf, touchesSpecReplay, touchesStatecharts } from "./lib.mjs";

const README = `# pi-config

## Tests

\`\`\`sh
node --test install.test.mjs
cd extensions/worktrees && node --test --import ../claude-code/tests/hermetic-env.mjs state.test.ts git.test.ts && node tests/run.mjs
cd extensions/spec && node --test --test-concurrency=4 tests/*.test.mjs
\`\`\`
`;

describe("merge-checks lib", () => {
  test("suiteOf reads an extension's commands from the README's Tests block, and null for none", () => {
    assert.deepEqual(suiteOf(README, "worktrees"), { dir: "extensions/worktrees", commands: [["node", "--test", "--import", "../claude-code/tests/hermetic-env.mjs", "state.test.ts", "git.test.ts"], ["node", "tests/run.mjs"]] });
    assert.equal(suiteOf(README, "nope"), null);
    assert.equal(suiteOf("# no tests block", "worktrees"), null);
  });

  test("expandArgs expands one star in the last segment, sorted, and keeps a pattern with no hit", () => {
    const root = scratchRoot("mc-lib-");
    mkdirSync(join(root, "tests"));
    for (const f of ["b.test.mjs", "a.test.mjs", "c.txt"]) writeFileSync(join(root, "tests", f), "");
    assert.deepEqual(expandArgs(["--test", "tests/*.test.mjs"], root), ["--test", "tests/a.test.mjs", "tests/b.test.mjs"]);
    assert.deepEqual(expandArgs(["none/*.x"], root), ["none/*.x"]);
  });

  test("which changes trigger which checks", () => {
    assert.deepEqual(changedExtensions(["pi-config/extensions/spec/a.ts", "pi-config/extensions/mode/b.ts", "pi-config/README.md", "server/x.ts", "pi-config/extensions/spec/c.ts"]), ["mode", "spec"]);
    assert.deepEqual(changedPlaybooks(["playbooks/ab-cycle/scripts/a.mjs", "playbooks/ab-cycle/tests/b.test.mjs", "playbooks/other/PLAYBOOK.md", "playbooks/README.md", "system-playbooks/release/PLAYBOOK.md", ".sova/playbooks/x/PLAYBOOK.md", "server/playbooks.ts"]), ["ab-cycle", "other"]);
    assert.equal(touchesSpecReplay("pi-config/extensions/spec/core/x.mjs"), true);
    assert.equal(touchesSpecReplay("pi-config/extensions/mode/spec-guard.ts"), true);
    assert.equal(touchesSpecReplay("pi-config/extensions/spec/tools.ts"), false);
    assert.equal(touchesStatecharts("statecharts/src/a.cljs"), true);
    assert.equal(touchesStatecharts("scripts/statecharts-test.mjs"), true);
    assert.equal(touchesStatecharts("server/statecharts-replay.ts"), true);
    assert.equal(touchesStatecharts("src/statecharts/x.ts"), false);
  });

  test("opt reads a flag's value and never takes the next flag as one", () => {
    assert.equal(opt(["--base", "abc", "--x"], "--base"), "abc");
    assert.equal(opt(["--base", "--x"], "--base", "d"), "d");
  });

  test("context: SOVA_MERGE_BASE and SOVA_MERGE_CHANGED win; else the merge base with the target and git's diff", () => {
    const root = scratchRoot("mc-ctx-");
    const git = (...a: string[]) => execFileSync("git", ["-c", "user.email=t@example.com", "-c", "user.name=t", ...a], { cwd: root, encoding: "utf8" }).trim();
    git("init", "-q", "-b", "master");
    writeFileSync(join(root, "a.txt"), "a\n");
    git("add", "a.txt");
    git("commit", "-qm", "base");
    const base = git("rev-parse", "HEAD");
    git("checkout", "-qb", "feat");
    writeFileSync(join(root, "b.txt"), "b\n");
    git("add", "b.txt");
    git("commit", "-qm", "feat");
    const own = context([], {}, root);
    assert.equal(own.base, base);
    assert.deepEqual(own.changed, ["b.txt"]);
    assert.equal(own.out, null);
    const list = join(root, "changed.txt");
    writeFileSync(list, "x/y.ts\n\nz.md\n");
    const given = context([], { SOVA_MERGE_BASE: "deadbeef", SOVA_MERGE_CHANGED: list, SOVA_OUT: "/o.json" }, root);
    assert.partialDeepStrictEqual(given, { base: "deadbeef", changed: ["x/y.ts", "z.md"], out: "/o.json" });
  });
});
