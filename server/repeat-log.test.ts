// Run: pnpm test server/repeat-log.test.ts. A warning that repeats goes out once a minute with its count, on an
// injected clock and timer.
import assert from "node:assert/strict";
import { test } from "node:test";
import { RepeatLog } from "./repeat-log";

function rig() {
  const lines: string[] = [];
  let t = 0;
  const timers: { at: number; fn: () => void }[] = [];
  const log = new RepeatLog({ write: (l) => lines.push(l), now: () => t, later: (ms, fn) => void timers.push({ at: t + ms, fn }) });
  /** Move the clock to `to`, firing each timer due on the way, in order. */
  const to = (at: number) => {
    for (;;) {
      timers.sort((a, b) => a.at - b.at);
      const next = timers[0];
      if (!next || next.at > at) break;
      timers.shift();
      t = next.at;
      next.fn();
    }
    t = at;
  };
  return { log, lines, to };
}

test("a line said 1000 times a minute for 3 minutes writes one line a minute, each with how many it stands for", () => {
  const r = rig();
  for (let ms = 0; ms < 180_000; ms += 60) {
    r.to(ms);
    r.log.say("[mesh] relay listener: EADDRNOTAVAIL");
  }
  r.to(240_000);
  assert.deepEqual(r.lines, [
    "[mesh] relay listener: EADDRNOTAVAIL",
    "[mesh] relay listener: EADDRNOTAVAIL (999 more times in the last 60 s)",
    "[mesh] relay listener: EADDRNOTAVAIL (1000 more times in the last 60 s)",
    "[mesh] relay listener: EADDRNOTAVAIL (1000 more times in the last 60 s)",
  ]);
  const said = 180_000 / 60;
  assert.equal(1 + 999 + 1000 + 1000, said, "every one counted, none twice");
});

test("a line that stops leaves its count within the minute; one said once is written once; another line is its own", () => {
  const r = rig();
  r.log.say("a");
  r.to(10_000);
  r.log.say("a");
  r.log.say("b");
  r.to(59_999);
  assert.deepEqual(r.lines, ["a", "b"]);
  r.to(60_000);
  assert.deepEqual(r.lines, ["a", "b", "a (1 more time in the last 60 s)"]);
  r.to(600_000);
  assert.equal(r.lines.length, 3, "nothing held, nothing more");
  r.log.say("a");
  assert.equal(r.lines.at(-1), "a", "a minute and more after its last line, at once again");
});
