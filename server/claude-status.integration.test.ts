// Whether Claude Code says it is signed in (server/claude-status.ts claudeLoggedIn), asked of stand-in programs that
// print what `claude auth status --json` might: only its own `loggedIn` true or false is an answer, read past a notice
// printed before it; anything else is null. One answer is kept 30 s per program. Each stand-in logs its runs to a file.
import { dropScratchAgentDir } from "./testing/scratch-agent-dir"; // first: the agent dir before product modules load
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { claudeLoggedIn, LOGGED_IN_TTL_MS } from "./claude-status";

const root = mkdtempSync(join(tmpdir(), "sova-claude-status-"));
after(() => {
  rmSync(root, { recursive: true, force: true });
  dropScratchAgentDir();
});
let n = 0;
/** A stand-in `claude` running `body` (sh), which logs its arguments on each run; its path and its run count. */
function program(body: string) {
  const file = join(root, `claude-${++n}`);
  const log = `${file}.runs`;
  writeFileSync(file, `#!/bin/sh\necho "$*" >> '${log}'\n${body}\n`);
  chmodSync(file, 0o755);
  return { file, runs: () => (existsSync(log) ? readFileSync(log, "utf8").trim().split("\n") : []) };
}
const T = 1_000_000_000;

test("only Claude Code's own loggedIn true or false is an answer, after any notice before it", async () => {
  // [what it prints and does, the answer]
  const cases: [string, boolean | null][] = [
    [`echo '{"loggedIn": true, "authMethod": "claude.ai"}'`, true],
    [`echo '{"loggedIn": false}'; exit 1`, false],
    [`echo 'A new version of Claude Code is available.'; echo '{"loggedIn": true}'`, true],
    [`echo '{"loggedIn": "yes"}'`, null],
    [`echo '{"authMethod": "none"}'`, null],
    [`echo "error: unknown command 'auth'"; exit 1`, null],
    [`exit 2`, null],
  ];
  for (const [body, answer] of cases) {
    const p = program(body);
    assert.equal(await claudeLoggedIn(p.file, T), answer, body);
    assert.deepEqual(p.runs(), ["auth status --json"], body);
  }
});

test("a program that can't be run, or doesn't answer in time, says nothing", async () => {
  assert.equal(await claudeLoggedIn(join(root, "no-such-claude"), T), null);
  // Held open far past the deadline the test gives; the answer comes at the deadline.
  assert.equal(await claudeLoggedIn(program(`exec sleep 30`).file, T, 300), null);
});

test("one answer is kept 30 s for its program: asked again after that, for another program, or when the clock went back", async () => {
  const a = program(`echo '{"loggedIn": true}'`);
  const b = program(`echo '{"loggedIn": false}'`);
  assert.equal(await claudeLoggedIn(a.file, T), true);
  assert.equal(await claudeLoggedIn(a.file, T + LOGGED_IN_TTL_MS - 1), true);
  assert.equal(a.runs().length, 1, "kept within 30 s");
  assert.equal(await claudeLoggedIn(a.file, T + LOGGED_IN_TTL_MS), true);
  assert.equal(a.runs().length, 2, "asked again at 30 s");
  assert.equal(await claudeLoggedIn(b.file, T + LOGGED_IN_TTL_MS), false, "another program has its own answer");
  assert.equal(await claudeLoggedIn(a.file, T + LOGGED_IN_TTL_MS), true);
  assert.equal(a.runs().length, 3, "the one kept answer is the last program's");
  assert.equal(await claudeLoggedIn(a.file, T), true);
  assert.equal(a.runs().length, 4, "a clock that went back asks again");
});
