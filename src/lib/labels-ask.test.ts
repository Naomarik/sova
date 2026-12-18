// Run: pnpm test -- src/lib/labels-ask.test.ts
// The label pairs this page reads (src/lib/labels-ask.ts), for the list place, the top of the list and the labels
// Sova shows, are kept per browser: a load where an extension
// declared them last time starts with them, so its first list read and socket already carry labels and the
// declaration arriving changes nothing. A browser that never had one starts from null: today's URLs.
import assert from "node:assert/strict";
import { test } from "node:test";
import { LABEL_PAIRS_MAX } from "../../shared/session-labels";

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

test("one set for the three places, 16 at most: the owner's, then the top's, then the shown labels'; a shared pair once, what is over not asked; each place keeps its own", () => {
  let heard = 0;
  const off = ask.onLabelsAsk(() => heard++);
  const top = ["desk:client", "team-bar:owner", ...Array.from({ length: 12 }, (_, i) => `desk:k${i}`)];
  const shown = ["boxes:project", "desk:client", "boxes:branch", "boxes:box"];
  ask.setShownLabelsAsk(shown);
  ask.setTopLabelsAsk(top);
  ask.setLabelsAsk("team-bar:owner");
  const asked = ask.labelsAsk()!.split(",");
  assert.deepEqual(asked, ["team-bar:owner", "desk:client", ...top.slice(2), "boxes:project", "boxes:branch"]);
  assert.equal(asked.length, LABEL_PAIRS_MAX);
  assert.deepEqual([ask.readsPair("boxes:branch"), ask.readsPair("boxes:box")], [true, false], "a shown label past the 16 isn't read");
  assert.deepEqual(
    [kept.get(ask.LABELS_READ_KEY), kept.get(ask.LABELS_READ_TOP_KEY), kept.get(ask.LABELS_READ_SHOW_KEY)],
    ["team-bar:owner", top.join(","), shown.join(",")],
  );
  assert.equal(heard, 3);
  ask.setShownLabelsAsk([...shown]);
  assert.equal(heard, 3, "the same shown pairs again change nothing");
  ask.setLabelsAsk(null);
  assert.equal(ask.ownerPairKept(), false);
  ask.setTopLabelsAsk([]);
  assert.equal(ask.labelsAsk(), shown.join(","), "the shown labels alone, once the others name none");
  ask.setShownLabelsAsk([]);
  assert.deepEqual([ask.labelsAsk(), kept.size], [null, 0]);
  // One bad pair would make the server answer everyone's labels with none.
  ask.setTopLabelsAsk([`${"x".repeat(65)}:client`, "..:client", "ab", "desk:client"]);
  ask.setShownLabelsAsk(["boxes:Project", "boxes:project"]);
  assert.equal(ask.labelsAsk(), "desk:client,boxes:project");
  ask.setTopLabelsAsk([]);
  ask.setShownLabelsAsk([]);
  off();
});

test("a pair has landed on a computer once its rows on the page were read with it", () => {
  ask.noteLabelsRead([null], "desk:client");
  ask.noteLabelsRead(["lee"], "desk:client,desk:tag");
  const landed = (pair: string) => [null, "lee", "ana"].map((h) => ask.labelsLanded(pair, h));
  assert.deepEqual([landed("desk:client"), landed("desk:tag")], [[true, true, false], [false, true, false]]);
  ask.setTopLabelsAsk(["desk:client"]);
  assert.equal(ask.labelsMissing(), false);
  ask.setTopLabelsAsk(["desk:client", "desk:tag"]);
  assert.equal(ask.labelsMissing(), true, "another computer's rows don't count");
  ask.setTopLabelsAsk([]);
  ask.noteLabelsRead([null], null);
  assert.equal(ask.labelsLanded("desk:client", null), false);
});
