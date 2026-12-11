// Run: pnpm test src/lib/light-rows.test.ts. What the session pane holds of its light rows (LightTranscript)
// and how each answer lands on it: the next ask names the last row held and the row set its copy came from,
// an answer of the rows after it appends them, and the whole branch — a first read, a rewind, a fork, an
// older server's answer — replaces what was held.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { LightTranscript, TranscriptItem } from "../../shared/protocol";
import { lightAsk, mergeLight, type LightHeld } from "./light-rows";

const row = (id: string): TranscriptItem => ({ id, kind: "user" });
const answer = (items: TranscriptItem[], extra: Partial<LightTranscript> = {}): LightTranscript => ({ items, context: null, set: "s1", whole: true, ...extra });
const ids = (held: LightHeld) => held.items?.map((it) => it.id);

describe("lightAsk", () => {
  test("the first read asks for the whole branch", () => {
    assert.equal(lightAsk({ items: null }), null);
  });

  test("after an answer, the rows after the last one held, naming its row set", () => {
    const held = mergeLight({ items: null }, answer([row("a"), row("b")]));
    assert.deepEqual(lightAsk(held), { after: "b", set: "s1" });
  });

  test("an empty branch has no row to ask after, so the whole branch again", () => {
    assert.equal(lightAsk(mergeLight({ items: null }, answer([]))), null);
  });

  test("a server that sends no row set gets asked for the whole branch each time", () => {
    const held = mergeLight({ items: null }, { items: [row("a")], context: null });
    assert.equal(held.set, undefined);
    assert.equal(lightAsk(held), null);
  });
});

describe("mergeLight", () => {
  test("the first answer is what the pane holds", () => {
    const held = mergeLight({ items: null }, answer([row("a"), row("b")]));
    assert.deepEqual(ids(held), ["a", "b"]);
    assert.equal(held.set, "s1");
  });

  test("an answer of the rows after the last one held appends them, keeping the rows held", () => {
    const a = row("a");
    const b = row("b");
    const held = mergeLight({ items: null }, answer([a, b]));
    const next = mergeLight(held, answer([row("c")], { whole: false }));
    assert.deepEqual(ids(next), ["a", "b", "c"]);
    assert.equal(next.items?.[0], a, "the same row objects, not copies");
    assert.equal(next.items?.[1], b);
    assert.equal(next.set, "s1");
  });

  test("an empty append changes no row", () => {
    const held = mergeLight({ items: null }, answer([row("a")]));
    const next = mergeLight(held, answer([], { whole: false }));
    assert.deepEqual(ids(next), ["a"]);
    assert.equal(next.items, held.items, "the same list");
  });

  test("the whole branch replaces them: a rewind, a fork, or a row set built again", () => {
    const held = mergeLight({ items: null }, answer([row("a"), row("b"), row("c")]));
    // A rewind: the branch is a and one row that isn't the b the pane held.
    const rewound = mergeLight(held, answer([row("a"), row("d")], { set: "s2" }));
    assert.deepEqual(ids(rewound), ["a", "d"]);
    assert.equal(rewound.set, "s2");
  });

  test("an older server's answer replaces them too: no whole, no set", () => {
    const held = mergeLight({ items: null }, answer([row("a"), row("b")]));
    const next = mergeLight(held, { items: [row("a"), row("b"), row("c")], context: null });
    assert.deepEqual(ids(next), ["a", "b", "c"]);
    assert.equal(next.set, undefined, "and the next ask is the whole branch");
  });

  test("a row the answer repeats is kept once", () => {
    const held = mergeLight({ items: null }, answer([row("a"), row("b")]));
    const next = mergeLight(held, answer([row("b"), row("c")], { whole: false }));
    assert.deepEqual(ids(next), ["a", "b", "c"]);
  });

  test("rows after the pane's copy land in the answer's order", () => {
    const held = mergeLight({ items: null }, answer([row("a")]));
    const next = mergeLight(held, answer([row("b"), row("c"), row("d")], { whole: false }));
    assert.deepEqual(ids(next), ["a", "b", "c", "d"]);
  });
});
