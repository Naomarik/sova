// A chat's commands noting their sessions for the macOS throttler (server/agent-cpu-mac/sessions.ts), and where the
// note goes in a hosted chat's command prefix (server/process-priority.ts). Files only, in this test's own folders;
// the line itself runs in real shells in agent-cpu-mac.integration.test.ts.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";
import { chatSessionLine, CPU_NOTES_ENV, closeNotes, forgetSession, openNotes, readSessions, sessionLine, sessionsDirOf, SESSIONS_SUBDIR } from "./agent-cpu-mac/sessions";
import { hostedCommandPrefix } from "./process-priority";
import { scratchRoot } from "./test-scratch";

const root = scratchRoot("mac-sessions-");
after(() => rmSync(root, { recursive: true, force: true }));
const chatId = `chat-${process.pid}`;

test("the line notes the shell's pid in the folder while it is there, the folder quoted whatever it holds", () => {
  assert.equal(sessionLine("/t/a b"), "if [ -d '/t/a b' ]; then { true >| '/t/a b'/$$; } 2>/dev/null || true; fi");
  assert.equal(sessionLine("/t/it's"), "if [ -d '/t/it'\\''s' ]; then { true >| '/t/it'\\''s'/$$; } 2>/dev/null || true; fi");
  assert.ok(sessionsDirOf(chatId).endsWith(join(chatId, "tmp", SESSIONS_SUBDIR)), sessionsDirOf(chatId));
});

test("a chat's commands carry the line on macOS only when the chat was launched with the limit on; the folder, made while it is on, decides", () => {
  const on = { [CPU_NOTES_ENV]: "1" };
  assert.equal(chatSessionLine({ platform: "darwin", chatId, env: on }), sessionLine(sessionsDirOf(chatId)));
  // Launched with the limit off: its commands run exactly as they always did.
  assert.equal(chatSessionLine({ platform: "darwin", chatId, env: {} }), undefined);
  assert.equal(chatSessionLine({ platform: "darwin", chatId, env: { [CPU_NOTES_ENV]: "0" } }), undefined);
  assert.equal(chatSessionLine({ platform: "linux", chatId, env: on }), undefined);
  assert.equal(chatSessionLine({ platform: "darwin", chatId: "", env: on }), undefined);
  const dir = join(root, "open", SESSIONS_SUBDIR);
  openNotes(dir);
  assert.ok(existsSync(dir));
  writeFileSync(join(dir, "42"), "");
  closeNotes(dir);
  assert.equal(existsSync(dir), false);
});

test("the notes are the pid-named files with their times; a forgotten one is gone", () => {
  const dir = join(root, "notes");
  mkdirSync(dir, { recursive: true });
  for (const n of ["123", "456", "x7", ".tmp"]) writeFileSync(join(dir, n), "");
  utimesSync(join(dir, "123"), new Date(1_700_000_000_000), new Date(1_700_000_000_000));
  const got = readSessions(dir).sort((a, b) => a.pid - b.pid);
  assert.deepEqual(got.map((n) => n.pid), [123, 456]);
  assert.equal(got[0]!.at, 1_700_000_000_000);
  forgetSession(dir, 123);
  assert.deepEqual(readSessions(dir).map((n) => n.pid), [456]);
  assert.deepEqual(readSessions(join(root, "none")), []);
});

test("a hosted chat's commands run the note first, then the renice line and the configured prefix; with no note, as before", () => {
  const note = sessionLine("/t");
  const before = hostedCommandPrefix("export X=1", undefined);
  assert.equal(hostedCommandPrefix("export X=1", note), before ? `${note}\n${before}` : note);
  assert.equal(hostedCommandPrefix(undefined, note), hostedCommandPrefix(undefined, undefined) ? `${note}\n${hostedCommandPrefix(undefined, undefined)}` : note);
  assert.ok(before?.endsWith("export X=1"));
});
