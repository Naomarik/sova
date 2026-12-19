// Run: pnpm test -- src/lib/label-show.test.ts
// The labels Sova shows (src/lib/label-show.ts, §app.extensions/shown-labels): the `labels` place's answer over its
// edges (a bad entry dropped alone and quietly, an unknown `on` word ignored, the first 4 read, a key named twice kept
// once; only a malformed answer is a fault);
// what a value must be to be drawn (no invisible or direction-changing character, never one of Sova's own row
// words), a linked computer's and this one's alike; and what a row and a header draw from every extension together
// (extensions in their order, at most 4 on a row and 6 in a header, a label the page doesn't read never shown).
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { SessionSummary } from "../../shared/protocol";
import {
  HEAD_LABELS_MAX,
  headItems,
  headLabelsText,
  LABEL_SHOW_MAX,
  labelsTitle,
  restoreShown,
  ROW_LABELS_MAX,
  rowItems,
  rowLabelsText,
  sameItems,
  showableValue,
  shownPairs,
  validateShowAnswer,
  type ShownLabel,
} from "./label-show";
import { parentLookup } from "./list-place";
import { ROW_SOVA_WORDS } from "./row-place";
import { CARD_FACT_NAMES } from "./row-card";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const boxes = { id: "boxes", title: "Boxes" };
const row = (over: Partial<SessionSummary> = {}): SessionSummary =>
  ({ id: "s-1", path: "/state/sessions/s.jsonl", cwd: "/w", title: "S", createdAt: "", lastActiveAt: "", model: null, ...over }) as SessionSummary;
const entry = (key: string, on: unknown = ["row", "head"], name: unknown = key[0]!.toUpperCase() + key.slice(1)) => ({ key, name, on });
const all = () => true;

describe("an answer", () => {
  test("a good one: each entry under the declaring extension, in its order, where it shows", () => {
    const got = validateShowAnswer({ show: [entry("project"), entry("branch", ["row"]), entry("box", ["head"])] }, boxes);
    assert.deepEqual(got, {
      answer: [
        { extension: "boxes", extensionTitle: "Boxes", key: "project", name: "Project", row: true, head: true },
        { extension: "boxes", extensionTitle: "Boxes", key: "branch", name: "Branch", row: true, head: false },
        { extension: "boxes", extensionTitle: "Boxes", key: "box", name: "Box", row: false, head: true },
      ],
      bad: false,
      malformed: false,
      dropped: 0,
    });
  });

  test("each bad entry is dropped alone and quietly: no fault (nothing toward the mute), the good ones stay", () => {
    const bad: unknown[] = [
      null,
      "project",
      [],
      entry("Project"), // a key by the label rule: lower case
      entry("-x"),
      entry("k".repeat(33)),
      { name: "Project", on: ["row"] },
      entry("project", ["row"], ""),
      entry("project", ["row"], "P".repeat(17)),
      entry("project", ["row"], " Project"),
      entry("project", ["row"], "Pro<b>ject</b>"),
      entry("project", ["row"], "Pro\u200bject"),
      entry("project", ["row"], 7),
      entry("project", "row"),
      entry("project", []),
      entry("project", ["row", 1]),
      entry("project", Array.from({ length: 9 }, () => "row")),
      // An entry that reads as one of Sova's own row words is refused, every one of them.
      ...ROW_SOVA_WORDS.filter((w) => w.length <= 16 && /^[\p{L}\p{N} .,:;!?()/+#%_-]+$/u.test(w)).map((w) => entry("project", ["row"], w)),
      entry("project", ["row"], "5m ago"),
      // Nor one of the names Sova gives its own facts, on the details card or in the header, in any case.
      ...[...CARD_FACT_NAMES, "Host", "computer", "FOLDER"].map((n) => entry("project", ["row"], n)),
    ];
    for (const b of bad) {
      const got = validateShowAnswer({ show: [b, entry("branch")] }, boxes);
      assert.deepEqual(
        [got.answer.map((l) => l.key), got.bad, got.malformed, got.dropped],
        [["branch"], false, false, 1],
        `${JSON.stringify(b)} is dropped alone`,
      );
    }
  });

  test("the card's own fact names are all reserved: every name row-card gives a fact is in CARD_FACT_NAMES", () => {
    const card = readFileSync(join(import.meta.dirname, "row-card.ts"), "utf8");
    const named = [...card.matchAll(/facts\.push\(\{\s*label: ([^,]+),/g)].map((m) => m[1]!);
    assert.ok(named.length >= 9, "the scan finds the card's facts");
    for (const expr of named) {
      if (expr === "l.name") continue; // the shown labels themselves
      const words = [...expr.matchAll(/"([^"]+)"/g)].map((m) => m[1]!);
      assert.ok(words.length > 0, `a fact named by ${expr}: name it in CARD_FACT_NAMES and use a literal`);
      for (const w of words) assert.ok((CARD_FACT_NAMES as readonly string[]).includes(w), `${w} is reserved`);
    }
  });

  test("a place this Sova doesn't know is ignored: beside a known one it changes nothing, alone the entry shows nowhere, no fault", () => {
    const got = validateShowAnswer({ show: [entry("project", ["row", "sidebar"]), entry("branch", ["sidebar"])] }, boxes);
    assert.deepEqual([got.answer.map((l) => [l.key, l.row, l.head]), got.bad], [[["project", true, false]], false]);
  });

  test(`the first ${LABEL_SHOW_MAX} entries are read, a key named twice keeps its first; neither is a fault`, () => {
    const keys = ["a", "b", "c", "d", "e"];
    const over = validateShowAnswer({ show: keys.map((k) => entry(k)) }, boxes);
    assert.deepEqual([over.answer.map((l) => l.key), over.bad, over.dropped], [keys.slice(0, LABEL_SHOW_MAX), false, 1]);
    const twice = validateShowAnswer({ show: [entry("a", ["row"], "First"), entry("a", ["head"], "Second")] }, boxes);
    assert.deepEqual([twice.answer.map((l) => l.name), twice.bad, twice.dropped], [["First"], false, 1]);
  });

  test("null (a 204) shows nothing and is no fault; anything not that shape is dropped whole", () => {
    assert.deepEqual(validateShowAnswer(null, boxes), { answer: [], bad: false, malformed: false, dropped: 0 });
    assert.deepEqual(validateShowAnswer({ show: [] }, boxes), { answer: [], bad: false, malformed: false, dropped: 0 });
    for (const m of [undefined, "x", 3, [], {}, { show: {} }, { show: "project" }]) {
      const got = validateShowAnswer(m, boxes);
      assert.deepEqual([got.malformed, got.bad], [true, true], JSON.stringify(m));
    }
  });

  test("the pairs read: the declaring extension's own, in order, once each; kept ones checked again by the same rules", () => {
    const shown = validateShowAnswer({ show: [entry("project"), entry("branch")] }, boxes).answer;
    assert.deepEqual(shownPairs(shown), ["boxes:project", "boxes:branch"]);
    assert.deepEqual(restoreShown(JSON.parse(JSON.stringify(shown))), shown, "kept as they were");
    assert.deepEqual(restoreShown([{ ...shown[0], name: "TUI" }, { ...shown[1], extension: "../x" }, { ...shown[1], row: false, head: false }, "x"]), []);
    assert.deepEqual(restoreShown({}), []);
  });
});

describe("a value", () => {
  test("drawn only as a stored value holding nothing invisible or direction-changing", () => {
    for (const ok of ["web-shop", "fix-rounding", "kim--fix-rounding", "Proyecto ñandú", "日本語", "a <b>c</b> & d", "x".repeat(64)]) assert.equal(showableValue(ok), true, ok);
    const hidden = [
      "\u200b", // zero-width space
      "\u200c", // zero-width non-joiner
      "\u200d", // zero-width joiner
      "\u2060", // word joiner
      "\ufeff", // byte-order mark
      "\u00ad", // soft hyphen
      "\u200e", // left-to-right mark
      "\u200f", // right-to-left mark
      "\u202a", "\u202b", "\u202c", "\u202d", "\u202e", // embeddings and overrides
      "\u2066", "\u2067", "\u2068", "\u2069", // isolates
      "\u061c", // Arabic letter mark
      "\u3164", // Hangul filler
      "\ufe0f", // variation selector
      "\u2028", "\u2029", "\n", "\t", "\u0007", "\u0085",
    ];
    for (const c of hidden) {
      assert.equal(showableValue(`web${c}shop`), false, `U+${c.codePointAt(0)!.toString(16)} inside`);
      assert.equal(showableValue(`${c}web-shop`), false, `U+${c.codePointAt(0)!.toString(16)} first`);
    }
    for (const no of [undefined, null, 5, "", "  ", " web-shop", "x".repeat(65)]) assert.equal(showableValue(no), false, JSON.stringify(no));
  });

  test("never one that reads exactly like Sova's own row words", () => {
    for (const w of [...ROW_SOVA_WORDS, "tui", "5m ago", "Mar 4", "2 queued"]) assert.equal(showableValue(w), false, w);
    assert.equal(showableValue("TUI work"), true, "only the exact word");
  });
});

describe("what a row and a header draw", () => {
  const ext = (id: string, keys: string[], on: string[] = ["row", "head"]) =>
    validateShowAnswer({ show: keys.map((k) => entry(k, on)) }, { id, title: id.toUpperCase() }).answer;
  const shown: ShownLabel[] = [...ext("boxes", ["project", "branch", "box"]), ...ext("desk", ["client", "stage", "due"])];
  const labels = { boxes: { project: "web-shop", branch: "fix-rounding", box: "kim--fix" }, desk: { client: "acme", stage: "review", due: "fri" } };

  test(`extensions in their order, each one's in its answer's order, at most ${ROW_LABELS_MAX} on a row and ${HEAD_LABELS_MAX} in a header`, () => {
    const s = row({ labels });
    assert.deepEqual(rowItems(shown, s, { reads: all }).map((i) => `${i.extension}:${i.key}`), ["boxes:project", "boxes:branch", "boxes:box", "desk:client"]);
    assert.deepEqual(headItems(shown, s, { reads: all }).map((i) => i.value), ["web-shop", "fix-rounding", "kim--fix", "acme", "review", "fri"]);
    // A label the row doesn't carry, or can't show, gives its place to the next.
    const holes = row({ labels: { boxes: { project: "web-shop", branch: "\u202efix" }, desk: { client: "acme", stage: "TUI", due: "fri" } } });
    assert.deepEqual(rowItems(shown, holes, { reads: all }).map((i) => i.value), ["web-shop", "acme", "fri"]);
  });

  test("each label shows only where it is named, only through the page's reads, and only from its own extension's labels", () => {
    const placed = [...ext("boxes", ["project"], ["row"]), ...ext("boxes2", ["branch"], ["head"])];
    const s = row({ labels: { boxes: { project: "web-shop", branch: "nope" }, boxes2: { branch: "fix", project: "nope" } } });
    assert.deepEqual([rowItems(placed, s, { reads: all }).map((i) => i.value), headItems(placed, s, { reads: all }).map((i) => i.value)], [["web-shop"], ["fix"]]);
    // One past the page's 16 isn't read, so isn't shown.
    assert.deepEqual(rowItems(shown, row({ labels }), { reads: (p) => p !== "boxes:branch" }).map((i) => i.key), ["project", "box", "client", "stage"]);
    // A row with none of them draws nothing, and nothing is drawn while nothing is shown.
    assert.deepEqual([rowItems(shown, row(), { reads: all }), headItems([], row({ labels }), { reads: all })], [[], []]);
  });

  test("a linked computer's row shows the same way, read by this computer's pairs", () => {
    const peer = row({ path: "/peer/sessions/r.jsonl", labels: { boxes: { project: "api" }, other: { project: "nope" } } });
    assert.deepEqual(rowItems(shown, peer, { reads: all }).map((i) => [i.extension, i.value]), [["boxes", "api"]]);
  });

  test("a helper chat shows the labels of the chat that started it; its own win", () => {
    const parent = row({ id: "p-1", labels });
    const helper = row({ id: "h-1", path: "/state/sessions/h.jsonl", workerSession: true, workerOf: { id: "p-1", path: parent.path } });
    const up = parentLookup([parent, helper]);
    assert.deepEqual(rowItems(shown, helper, { reads: all, parentOf: up }).map((i) => i.value), ["web-shop", "fix-rounding", "kim--fix", "acme"]);
    const own = row({ ...helper, labels: { boxes: { project: "mine" } } });
    assert.equal(rowItems(shown, own, { reads: all, parentOf: parentLookup([parent, own]) })[0]!.value, "mine");
    assert.deepEqual(rowItems(shown, helper, { reads: all }), [], "no lookup: its own labels only");
  });

  test("the words: the row's values, the header's names and values, and the hover's sources", () => {
    const items = rowItems(shown, row({ labels: { boxes: { project: "web-shop", branch: "fix-rounding" }, desk: { client: "acme" } } }), { reads: all });
    assert.equal(rowLabelsText(items), "web-shop · fix-rounding · acme");
    assert.equal(headLabelsText(items), "Project web-shop · Branch fix-rounding · Client acme");
    assert.equal(labelsTitle(items), "Project web-shop · Branch fix-rounding · From BOXES · Client acme · From DESK");
    assert.equal(sameItems(items, items.map((i) => ({ ...i }))), true);
    assert.equal(sameItems(items, items.map((i, n) => (n === 2 ? { ...i, value: "acme2" } : i))), false);
  });
});
