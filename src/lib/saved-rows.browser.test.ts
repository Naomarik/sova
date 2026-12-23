// Run: pnpm test src/lib/saved-rows.browser.test.ts (Solid's reactive build).
import assert from "node:assert/strict";
import { test } from "node:test";
import { createRoot, createSignal } from "solid-js";
import type { SovaEvent } from "../../shared/harness-wire";
import { followSavedRows, noteSavedRows, savedRows, savesRow } from "./saved-rows";

if (!import.meta.resolve("solid-js").endsWith("/dist/solid.js")) throw new Error("run with --conditions=browser");

test("a finished message or tool saved a row; what streams, an unwritten message and a tool inside another didn't", () => {
  const tool: Extract<SovaEvent, { type: "tool.end" }> = { type: "tool.end", callId: "c", isError: false, output: "", images: [] };
  const cases: [SovaEvent, boolean][] = [
    [{ type: "message.end", role: "assistant", entryId: "a1", parts: [], stop: "ok" }, true],
    [{ type: "message.end", role: "user", entryId: "u1" }, true],
    [tool, true],
    [{ ...tool, isError: true }, true],
    [{ type: "message.end", role: "assistant", parts: [], stop: "error" }, false],
    [{ ...tool, parentCallId: "p" }, false],
    [{ type: "message.start", role: "assistant", parts: [] }, false],
    [{ type: "part.delta", kind: "text", delta: "x" }, false],
    [{ type: "part.end", kind: "text", text: "x" }, false],
    [{ type: "tool.update", callId: "c", output: "", images: [] }, false],
    [{ type: "run.start" }, false],
  ];
  for (const [ev, saved] of cases) assert.equal(savesRow(ev), saved, JSON.stringify(ev));
});

/** A follower with its switches, and how many reads it asked for. The timers are the test's. */
function follow(t: { mock: { timers: { enable(o: { apis: ["setTimeout"] }): void } } }, watchedAtFirst = true) {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const [saved, setSaved] = createSignal(3);
  const [watched, setWatched] = createSignal(watchedAtFirst);
  let reads = 0;
  const { caughtUp, dispose } = createRoot((dispose) => ({ ...followSavedRows({ saved, watched, read: () => reads++, waitMs: 1000 }), dispose }));
  return { save: () => setSaved((n) => n + 1), setWatched, caughtUp, dispose, reads: () => reads };
}

test("rows saved close together are one read, a second after the first; a steady stream still reads every second", (t) => {
  const f = follow(t);
  t.mock.timers.tick(5000);
  assert.equal(f.reads(), 0, "nothing saved, nothing read");
  f.save();
  t.mock.timers.tick(400);
  f.save();
  assert.equal(f.reads(), 0);
  t.mock.timers.tick(600);
  assert.equal(f.reads(), 1);
  for (let i = 0; i < 30; i++) {
    f.save();
    t.mock.timers.tick(100);
  }
  assert.equal(f.reads(), 4);
  f.dispose();
});

test("unwatched it reads nothing, not even a read already due, and catches up once at once when watched again", (t) => {
  const f = follow(t);
  f.save();
  f.setWatched(false);
  f.save();
  t.mock.timers.tick(5000);
  assert.equal(f.reads(), 0);
  f.setWatched(true);
  assert.equal(f.reads(), 1);
  t.mock.timers.tick(5000);
  f.setWatched(false);
  f.setWatched(true);
  assert.equal(f.reads(), 1, "nothing was saved in between");
  f.dispose();
});

test("a read for another reason takes the saved rows in, and closing drops the one due", (t) => {
  const f = follow(t);
  f.save();
  f.caughtUp();
  t.mock.timers.tick(5000);
  assert.equal(f.reads(), 0);
  f.save();
  f.dispose();
  t.mock.timers.tick(5000);
  assert.equal(f.reads(), 0);
});

test("each chat has its own count", () => {
  noteSavedRows("/a");
  noteSavedRows("/a");
  assert.deepEqual([savedRows("/a"), savedRows("/b")], [2, 0]);
});
