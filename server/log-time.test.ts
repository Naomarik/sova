// Run: pnpm test server/log-time.test.ts. Server log lines carry their time, except where the journal stamps them.
import assert from "node:assert/strict";
import { test } from "node:test";
import { installLogTime, stamped, wantsLogTime } from "./log-time";

test("a line carries its time unless its stream is the journal's; an inherited JOURNAL_STREAM naming another stream doesn't count", () => {
  const streams = (fd: number) => (fd === 1 ? "12:100" : "12:200");
  assert.equal(wantsLogTime(1, {}, streams), true, "a launchd log file, a terminal, the installer's background start");
  assert.equal(wantsLogTime(1, { JOURNAL_STREAM: "12:100" }, streams), false, "the systemd unit: the journal stamps each line");
  assert.equal(wantsLogTime(2, { JOURNAL_STREAM: "12:100" }, streams), true, "only the stream that is the journal's");
  assert.equal(wantsLogTime(1, { JOURNAL_STREAM: "12:999" }, streams), true, "started from a unit, output elsewhere: the variable is inherited");
  assert.equal(wantsLogTime(1, { JOURNAL_STREAM: "12:100" }, () => null), true, "a stream that can't be read is stamped");
});

test("the time leads the line, and a format string still formats its arguments", () => {
  const out: unknown[][] = [];
  const log = stamped((...a) => void out.push(a), () => "2026-12-09T10:11:12.345Z");
  log("[mesh] relay listener: %s", "EADDRNOTAVAIL");
  log({ a: 1 }, "x");
  log();
  assert.deepEqual(out, [
    ["2026-12-09T10:11:12.345Z [mesh] relay listener: %s", "EADDRNOTAVAIL"],
    ["2026-12-09T10:11:12.345Z", { a: 1 }, "x"],
    ["2026-12-09T10:11:12.345Z"],
  ]);
});

test("installing stamps each console method whose stream isn't the journal's, and only those", () => {
  const out: [string, unknown[]][] = [];
  const fake = Object.fromEntries(["log", "info", "debug", "warn", "error"].map((m) => [m, (...a: unknown[]) => void out.push([m, a])])) as unknown as Console;
  const done = installLogTime({ JOURNAL_STREAM: "12:200" }, () => new Date(0), (fd) => (fd === 1 ? "12:100" : "12:200"), fake);
  assert.deepEqual(done, ["log", "info", "debug"], "stderr is the journal's here: warn and error are left as they are");
  fake.log("a");
  fake.warn("b");
  assert.deepEqual(out, [["log", ["1970-01-01T00:00:00.000Z a"]], ["warn", ["b"]]]);
});
