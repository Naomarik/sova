// Long documents in parts with Sova's footer, the passages a find returns, and the small cache.
import assert from "node:assert/strict";
import { test } from "node:test";
import { DocCache, findPassages, PART, partOf, type WebDoc } from "./parts";

const footerNext = (footer: string): number | null => {
  const m = /offset (\d+) to continue/.exec(footer);
  return m ? Number(m[1]) : null;
};

test("following each footer's offset reads the whole text exactly once, in parts of at most PART characters", () => {
  const line = (i: number) => `Line ${i}: ${"word ".repeat(i % 37)}é日🙂\n`;
  const texts = [
    "",
    "short",
    "x".repeat(PART),
    "x".repeat(PART + 1),
    Array.from({ length: 6000 }, (_, i) => line(i)).join(""),
    "y".repeat(PART * 3 + 17), // no line or space to cut at
    `${"z ".repeat(PART)}tail`,
  ];
  for (const text of texts) {
    let offset: number | null = 0;
    let read = "";
    let parts = 0;
    while (offset !== null) {
      const p = partOf({ text }, offset);
      assert.ok(p.text.length <= PART, `part of ${p.text.length}`);
      assert.equal(p.start, offset);
      read += p.text;
      offset = footerNext(p.footer);
      assert.ok(++parts < 100);
      if (offset !== null) assert.ok(offset > p.start, "the offset moves on");
      else assert.match(p.footer, /the end|All \d+ characters|no readable text/);
    }
    assert.equal(read, text);
  }
});

test("an offset past the end says so; a part is cut at a line end when one is near", () => {
  assert.match(partOf({ text: "abc" }, 10).footer, /past the end \(3 characters\)/);
  const text = `${"a".repeat(PART - 100)}\n${"b".repeat(500)}`;
  const p = partOf({ text }, 0);
  assert.equal(p.end, PART - 99);
  assert.ok(p.text.endsWith("\n"));
});

test("find returns each place the phrase appears, with its offset, else paragraphs with most of its words", () => {
  const text = `Intro paragraph.\n\nThe Deadline is 45 s for Read.\n\nOther text.\n\n${"pad ".repeat(500)}\n\nAnother deadline is 20 s.`;
  const hits = findPassages(text, "deadline", 8, 40);
  assert.equal(hits.length, 2);
  for (const h of hits) assert.ok(text.slice(h.at).startsWith(h.text.slice(0, 5)), "the offset points at the passage");
  assert.match(hits[0]!.text, /Deadline is 45/);
  assert.match(hits[1]!.text, /deadline is 20/);
  const words = findPassages(text, "read timeout deadline 45");
  assert.equal(words.length >= 1, true);
  assert.match(words[0]!.text, /45 s for Read/);
  assert.deepEqual(findPassages(text, "absent phrase"), []);
  assert.deepEqual(findPassages(text, "  "), []);
});

const doc = (url: string, size: number): WebDoc => ({ url, finalUrl: url, title: "", kind: "page", via: "test", text: "x".repeat(size), notes: [] });

test("the cache keeps the most recently used documents within its count, size and age", () => {
  let now = 0;
  const cache = new DocCache(2, 100, 1000, () => now);
  cache.set("a", doc("a", 10));
  cache.set("b", doc("b", 10));
  assert.ok(cache.get("a")); // a is now the most recent
  cache.set("c", doc("c", 10));
  assert.equal(cache.get("b"), undefined);
  assert.ok(cache.get("a") && cache.get("c"));
  cache.set("big", doc("big", 95)); // over the size: the older ones go, the newest stays
  assert.ok(cache.get("big"));
  assert.equal(cache.get("a"), undefined);
  now = 2000;
  assert.equal(cache.get("big"), undefined, "too old");
});
