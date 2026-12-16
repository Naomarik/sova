// Run: pnpm test -- server/first-start.test.ts. Throwaway agent dirs.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import { decideNewUser } from "./first-start";
import { readMode, writeMode } from "./mode-state";

const root = mkdtempSync(join(tmpdir(), "sova-first-start-"));
after(() => rmSync(root, { recursive: true, force: true }));
let n = 0;
/** An agent dir holding these files (a name ending in "/" is a folder). */
function computer(...files: string[]): string {
  const dir = join(root, `c${++n}`, "agent");
  mkdirSync(dir, { recursive: true });
  for (const f of files) {
    const p = join(dir, f);
    mkdirSync(f.endsWith("/") ? p : dirname(p), { recursive: true });
    if (!f.endsWith("/")) writeFileSync(p, "{}");
  }
  return dir;
}
const modes = (dir: string) => { const m = readMode(join(dir, "mode.json")); return [m.mode, ...m.minorModes]; };
const NEW = ["delegate", "align", "vis"];

test("a computer Sova never ran on: a new user, who starts in delegate, align and vis, and the answer is remembered", () => {
  const dir = computer();
  assert.equal(decideNewUser(dir, {}), "new");
  assert.deepEqual(modes(dir), NEW);
  assert.equal(existsSync(join(dir, "mode.json")), false, "never saved as if they had chosen it");
  // The next start finds what the first one left, and asks nothing again.
  mkdirSync(join(dir, "sova"));
  writeFileSync(join(dir, "sova", "server-running.json"), "{}");
  assert.equal(decideNewUser(dir, {}), "decided");
  assert.deepEqual(modes(dir), NEW);
});

test("an agent dir that isn't there yet is a new user's", () => {
  const dir = join(root, "absent", "agent");
  assert.equal(decideNewUser(dir, {}), "new");
  assert.deepEqual(modes(dir), NEW);
});

for (const leftover of ["mode.json", "subagent-profiles.json", "subagent-profiles-default.json", "subagent-profiles.json.bak", "sova/default-profile.json", "sova/session-profiles.json", "sova/defaults.json", "sova/server-running.json", "sova/chats/", "sova/web-sessions.json", "sova/owned-writes.json"])
  test(`${leftover} left here: someone who used Sova before, whose starting modes stay as they are`, () => {
    const dir = computer(leftover);
    assert.equal(decideNewUser(dir, {}), "existing");
    assert.deepEqual(modes(dir), ["normal"]);
    assert.deepEqual(JSON.parse(readFileSync(join(dir, "mode-first.json"), "utf8")), { version: 1, newUser: false });
    // Remembered: the leftover going away later never makes them new.
    rmSync(join(dir, leftover), { recursive: true });
    assert.equal(decideNewUser(dir, {}), "decided");
    assert.deepEqual(modes(dir), ["normal"]);
  });

test("the state folder, an auth-token, app-server.log, the stall log and pi's own files prove nothing: still a new user", () => {
  const dir = computer("sova/auth-token", "sova/app-server.log", "sova/stalls/", "sessions/--home--/a.jsonl", "settings.json", "auth.json", "models.json", "extensions/");
  assert.equal(decideNewUser(dir, {}), "new");
  assert.deepEqual(modes(dir), NEW);
});

test("an existing user's saved modes are theirs, before and after", () => {
  const dir = computer();
  writeMode({ mode: "delegate", strict: false, minorModes: ["spec"] }, join(dir, "mode.json"));
  const before = readFileSync(join(dir, "mode.json"), "utf8");
  assert.equal(decideNewUser(dir, {}), "existing");
  assert.deepEqual(modes(dir), ["delegate", "spec"]);
  assert.equal(readFileSync(join(dir, "mode.json"), "utf8"), before);
});

test("SOVA_NEW_USER_MODES=off decides and writes nothing, and a file placed by hand still counts", () => {
  const dir = computer();
  assert.equal(decideNewUser(dir, { SOVA_NEW_USER_MODES: "off" }), "off");
  assert.equal(existsSync(join(dir, "mode-first.json")), false);
  assert.deepEqual(modes(dir), ["normal"]);
  writeFileSync(join(dir, "mode-first.json"), JSON.stringify({ version: 1, newUser: true, mode: "delegate", minorModes: ["align", "vis"] }));
  assert.equal(decideNewUser(dir, { SOVA_NEW_USER_MODES: "off" }), "off");
  assert.deepEqual(modes(dir), NEW);
});

test("the test runner switches it off for every test", () => {
  assert.equal(process.env.SOVA_NEW_USER_MODES, "off");
});
