// Ending one of the merge queue's chats (retireChat): a scratch session is left exactly as it is, never stopped or
// archived, whatever asked; any other chat is archived as before.
import assert from "node:assert/strict";
import { test } from "node:test";
import { retireChat, type RetireDeps } from "./retire";

function deps(o: { scratch?: boolean; busy?: boolean } = {}): { log: string[]; d: RetireDeps } {
  const log: string[] = [];
  const d: RetireDeps = {
    busy: () => !!o.busy,
    abort: async (p) => void log.push(`abort ${p}`),
    archive: async (p) => (log.push(`archive ${p}`), { ok: true }),
    ...(o.scratch !== undefined ? { scratch: () => o.scratch! } : {}),
    log: () => undefined,
    waitMs: 0,
    sleep: async () => undefined,
  };
  return { log, d };
}

test("a scratch session is kept: nothing stopped or archived, even mid-turn", async () => {
  const { log, d } = deps({ scratch: true, busy: true });
  assert.equal(await retireChat("/s/a.jsonl", d), "scratch-kept");
  assert.deepEqual(log, []);
});

test("an ordinary chat is archived as before", async () => {
  const { log, d } = deps({ scratch: false });
  assert.equal(await retireChat("/s/b.jsonl", d), "archived");
  assert.deepEqual(log, ["archive /s/b.jsonl"]);
});
