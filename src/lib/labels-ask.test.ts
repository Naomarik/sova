// Run: pnpm test -- src/lib/labels-ask.test.ts
// The label pairs this page reads (src/lib/labels-ask.ts) are kept per browser: a load where an extension
// declared them last time starts with them, so its first list read and socket already carry labels and the
// declaration arriving changes nothing. A browser that never had one starts from null: today's URLs.
import assert from "node:assert/strict";
import { test } from "node:test";

const kept = new Map<string, string>([["sova:labels-read", "team-bar:owner"]]);
(globalThis as { localStorage?: unknown }).localStorage = {
  getItem: (k: string) => kept.get(k) ?? null,
  setItem: (k: string, v: string) => void kept.set(k, v),
  removeItem: (k: string) => void kept.delete(k),
};
const ask = await import("./labels-ask");

test("the pairs kept from last time are read at load, and every row read carries them", () => {
  assert.equal(ask.labelsAsk(), "team-bar:owner");
  assert.equal(ask.withLabels("/api/sessions"), "/api/sessions?labels=team-bar%3Aowner");
  assert.equal(ask.withLabels("/api/sessions/summary?id=a"), "/api/sessions/summary?id=a&labels=team-bar%3Aowner");
});

test("the same pairs again change nothing; new ones are kept; none clears the key and today's URLs come back", () => {
  let heard = 0;
  const off = ask.onLabelsAsk(() => heard++);
  ask.setLabelsAsk("team-bar:owner");
  assert.equal(heard, 0, "no reconnect, no re-read");
  ask.setLabelsAsk("people:owner");
  assert.equal(kept.get(ask.LABELS_READ_KEY), "people:owner");
  ask.setLabelsAsk(null);
  assert.equal(kept.has(ask.LABELS_READ_KEY), false);
  assert.equal(ask.withLabels("/api/sessions"), "/api/sessions");
  assert.equal(heard, 2);
  off();
});

test("one set for both places, 16 at most: the owner's first, a shared pair once, what is over not asked; each place keeps its own", () => {
  let heard = 0;
  const off = ask.onLabelsAsk(() => heard++);
  const top = ["desk:client", "team-bar:owner", ...Array.from({ length: 16 }, (_, i) => `desk:k${i}`)];
  ask.setTopLabelsAsk(top);
  ask.setLabelsAsk("team-bar:owner");
  const asked = ask.labelsAsk()!.split(",");
  assert.deepEqual([asked.length, asked.slice(0, 3)], [ask.LABELS_ASK_MAX, ["team-bar:owner", "desk:client", "desk:k0"]]);
  assert.deepEqual([ask.readsPair("desk:k13"), ask.readsPair("desk:k14")], [true, false]);
  assert.deepEqual([kept.get(ask.LABELS_READ_KEY), kept.get(ask.LABELS_READ_TOP_KEY)], ["team-bar:owner", top.join(",")]);
  assert.equal(heard, 2);
  ask.setLabelsAsk(null);
  assert.equal(ask.ownerPairKept(), false);
  ask.setTopLabelsAsk([]);
  assert.deepEqual([ask.labelsAsk(), kept.size], [null, 0]);
  off();
});

test("a pair has landed once a read that named it was answered, this computer's and linked ones each on their own", () => {
  ask.noteLabelsRead("here", "desk:client");
  assert.deepEqual([ask.labelsLanded("desk:client", false), ask.labelsLanded("desk:client", true), ask.labelsLanded("desk:tag", false)], [true, false, false]);
  ask.noteLabelsRead("here", null);
  assert.equal(ask.labelsLanded("desk:client", false), false);
});
