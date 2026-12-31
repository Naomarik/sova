// The composer's waiting badge and its dialog (§chat.composer/waiting-badge, §chat.composer/waiting-dialog):
// the counts, the ring's context arc, the numeral, the looks, the name, the rows' small glyph, and the dialog's grouping.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, test } from "node:test";
import type { AlignDocInfo, AlignQuestionInfo } from "../../shared/protocol";
import type { CardInfo } from "../../shared/transcript-cards";
import type { AlignEntry } from "./align";
import { contextReading } from "./context";
import {
  alignmentLine,
  cardNumeral,
  dash,
  countSize,
  countText,
  countY,
  dotXs,
  newestFirst,
  nextOpenTopic,
  arcStep,
  contextArc,
  contextClause,
  contextFraction,
  RING_ARC,
  ROW_ARC,
  ROW_CIRCUMFERENCE,
  rowCountSize,
  SIGIL_PX,
  sigilCountSize,
  rowGlyphLabel,
  rowDotXs,
  ROW_DOT_R,
  ROW_DOT_Y,
  ROW_R,
  RING_R,
  RING_CIRCUMFERENCE,
  waitingAlignments,
  waitingCounts,
  waitingExtensionCards,
  waitingLabel,
  waitingLook,
  waitingTitle,
} from "./waiting";

const q = (id: string, state: "open" | "decided" | "dropped", topic = id): AlignQuestionInfo => ({
  id,
  topic,
  ask: `${topic}?`,
  recommendation: { choice: "a", why: "" },
  ...(state === "decided" ? { decision: { text: "a", by: "user" as const, at: "2026-10-01T00:00:00Z" } } : {}),
  ...(state === "dropped" ? { dropped: { why: "n/a", at: "2026-10-01T00:00:00Z" } } : {}),
});

const doc = (id: string, questions: AlignQuestionInfo[], phase: AlignDocInfo["phase"] = "open"): AlignDocInfo => ({
  id,
  title: `Title ${id}`,
  summary: "",
  findings: [],
  approach: [],
  rejected: [],
  questions,
  phase,
  next: { f: 1, a: 1, x: 1, q: questions.length + 1 },
  rev: 1,
  createdAt: "2026-10-01T00:00:00Z",
  updatedAt: "2026-10-01T00:00:00Z",
});
const entry = (d: AlignDocInfo, rowId = `row-${d.id}`): AlignEntry => ({ doc: d, rowId });

// The reference glyph's example: 2 alignments, 5 live questions, 2 decided, 3 open.
const two = [entry(doc("al_1", [q("q1", "decided"), q("q2", "open"), q("q3", "dropped")])), entry(doc("al_2", [q("q1", "decided"), q("q2", "open"), q("q3", "open")]))];

describe("the counts", () => {
  test("open alignments, their decided and live questions, and the open ones; dropped questions count nowhere", () => {
    assert.deepEqual(waitingCounts(two, 1), { alignments: 2, decided: 2, total: 5, open: 3, cards: 1 });
  });

  test("done and dropped alignments are not counted; implementing ones are", () => {
    const list = [...two, entry(doc("al_3", [q("q1", "open")], "done")), entry(doc("al_4", [q("q1", "open")], "dropped")), entry(doc("al_5", [q("q1", "decided")], "implementing"))];
    assert.deepEqual(waitingCounts(list, 0), { alignments: 3, decided: 3, total: 6, open: 3, cards: 0 });
  });
});

describe("a card of differences is optional: nothing here counts it", () => {
  const card = entry({ ...doc("al_9", [q("q1", "open"), q("q2", "decided")]), differences: { draft: "saved-views" } });
  test("alone, the badge has nothing to say and the dialog nothing to list; beside others, only they count", () => {
    assert.deepEqual(waitingCounts([card], 0), { alignments: 0, decided: 0, total: 0, open: 0, cards: 0 });
    assert.equal(waitingLook(waitingCounts([card], 0), true), "context");
    assert.deepEqual(waitingAlignments([card]), []);
    assert.deepEqual(waitingCounts([card, ...two], 1), waitingCounts(two, 1));
    assert.deepEqual(waitingAlignments([...two, card]), waitingAlignments(two));
  });
});

describe("the ring", () => {
  test("the track is 270° of a radius-14 circle, as the reference draws it", () => {
    assert.equal(dash(RING_ARC), "65.97 87.96");
    assert.equal(RING_CIRCUMFERENCE.toFixed(2), "87.96");
  });

  test("the arc is the context window used, of the ring's 270°: 40% is 26.39", () => {
    assert.equal(dash(contextArc({ tokens: 80_000, window: 200_000 })), "26.39 87.96");
    assert.equal(contextArc({ tokens: 0, window: 200_000 }), 0);
    assert.equal(contextArc({ tokens: 200_000, window: 200_000 }), RING_ARC);
    assert.equal(contextArc({ tokens: 300_000, window: 200_000 }), RING_ARC, "past the window: a full arc, never more");
  });

  test("no arc without a reading, or without a window to measure against; never NaN", () => {
    assert.equal(contextArc(null), 0);
    assert.equal(contextArc(undefined), 0);
    assert.equal(contextFraction({ tokens: 5_000, window: null }), 0);
    assert.equal(contextFraction({ tokens: 5_000, window: 0 }), 0);
  });

  test("the arc's step: accent under 80%, warn from 80%, error from 95%", () => {
    assert.equal(arcStep({ tokens: 79_999, window: 100_000 }), "");
    assert.equal(arcStep({ tokens: 80_000, window: 100_000 }), "context-warn");
    assert.equal(arcStep({ tokens: 95_000, window: 100_000 }), "context-error");
    assert.equal(arcStep({ tokens: 99_000, window: null }), "");
    assert.equal(arcStep(null), "");
  });

  test("the dots: one per open alignment, centred, 6 apart; closer past 6, inside the ring", () => {
    assert.deepEqual(dotXs(0), []);
    assert.deepEqual(dotXs(1), [0]);
    assert.deepEqual(dotXs(2), [-3, 3]);
    assert.deepEqual(dotXs(3), [-6, 0, 6]);
    assert.equal(dotXs(6).at(-1), 15);
    const many = dotXs(11);
    assert.equal(many.length, 11);
    assert.ok(Math.max(...many.map(Math.abs)) <= 15, "stays within the ring's width");
  });
});

describe("the numeral", () => {
  test("I, II, III, IV, then V+; nothing at 0", () => {
    assert.deepEqual([0, 1, 2, 3, 4, 5, 6, 40].map(cardNumeral), ["", "I", "II", "III", "IV", "V+", "V+", "V+"]);
    assert.equal(cardNumeral(-1), "");
  });
});

describe("the look", () => {
  test("hidden with nothing to list and no context reading; the ring and its arc alone with a reading", () => {
    assert.equal(waitingLook(waitingCounts([], 0)), "hidden");
    assert.equal(waitingLook(waitingCounts([], 0), true), "context");
    assert.equal(waitingLook(waitingCounts([], 2), true), "cards", "a card waiting is drawn whatever the reading");
    assert.equal(waitingLook(waitingCounts([entry(doc("al_1", [q("q1", "decided")]))], 0), true), "faded", "faded stays faded with a reading");
  });

  test("the track and numeral alone with only cards", () => {
    assert.equal(waitingLook(waitingCounts([entry(doc("al_1", [q("q1", "open")], "done"))], 0)), "hidden", "a done alignment is nothing to list");
    assert.equal(waitingLook(waitingCounts([], 2)), "cards");
  });

  test("faded when nothing is undecided and no card waits; full otherwise", () => {
    const decided = [entry(doc("al_1", [q("q1", "decided")]))];
    assert.equal(waitingLook(waitingCounts(decided, 0)), "faded");
    assert.equal(waitingLook(waitingCounts([entry(doc("al_1", []))], 0)), "faded", "no questions yet: nothing to decide");
    assert.equal(waitingLook(waitingCounts(decided, 1)), "full", "a card waiting is something waiting");
    assert.equal(waitingLook(waitingCounts(two, 0)), "full");
  });
});

describe("the name", () => {
  test("with a reading, the context clause leads; with nothing waiting it stands alone", () => {
    const ctx = { tokens: 48_000, window: 200_000 };
    assert.equal(waitingLabel(waitingCounts(two, 1), ctx), "Context: 24% used, as of the last reply · 3 questions open in 2 alignments, 1 card waiting — show what's waiting");
    assert.equal(waitingLabel(waitingCounts([], 0), ctx), "Context: 24% used, as of the last reply — show what's waiting");
    assert.equal(waitingLabel(waitingCounts([], 0), { tokens: 900, window: 200_000 }), "Context: <1% used, as of the last reply — show what's waiting");
  });

  test("the counts in words, singular and plural, empty parts left out", () => {
    assert.equal(waitingLabel(waitingCounts(two, 1)), "3 questions open in 2 alignments, 1 card waiting — show what's waiting");
    assert.equal(waitingLabel(waitingCounts([entry(doc("al_1", [q("q1", "open")]))], 0)), "1 question open in 1 alignment — show what's waiting");
    assert.equal(waitingLabel(waitingCounts([], 3)), "3 cards waiting — show what's waiting");
    assert.equal(waitingLabel(waitingCounts([entry(doc("al_1", [q("q1", "decided")]))], 0)), "All questions decided in 1 alignment — show what's waiting");
    assert.equal(waitingLabel(waitingCounts([entry(doc("al_1", [])), entry(doc("al_2", []))], 0)), "2 alignments open — show what's waiting");
  });
});

describe("the dialog", () => {
  test("alignments: open ones only, those with an open question first, each group the last touched first", () => {
    // Entries come oldest-touched first.
    const list = [entry(doc("al_1", [q("q1", "open")])), entry(doc("al_2", [q("q1", "decided")])), entry(doc("al_3", [q("q1", "open")], "done")), entry(doc("al_4", [q("q1", "open")])), entry(doc("al_5", []))];
    assert.deepEqual(waitingAlignments(list).map((e) => e.doc.id), ["al_4", "al_1", "al_5", "al_2"]);
  });

  test("an alignment's line: decided of live, and its next open question's topic in question order", () => {
    const d = doc("al_1", [q("q1", "decided", "Budget"), q("q2", "dropped", "Gone"), q("q3", "open", "Queue shape"), q("q4", "open", "Later")]);
    assert.equal(nextOpenTopic(d), "Queue shape");
    assert.deepEqual(alignmentLine(d), { decided: 1, live: 3, next: "Next: Queue shape" });
    assert.deepEqual(alignmentLine(doc("al_2", [q("q1", "decided")])), { decided: 1, live: 1, next: "All decided" });
  });

  test("option cards newest first; equal times keep the later one first", () => {
    const cards = [
      { id: "of_1", at: "2026-10-01T10:00:00Z" },
      { id: "of_2", at: "2026-10-03T10:00:00Z" },
      { id: "of_3", at: "2026-10-02T10:00:00Z" },
      { id: "of_4", at: "2026-10-03T10:00:00Z" },
    ];
    assert.deepEqual(newestFirst(cards).map((c) => c.id), ["of_4", "of_2", "of_3", "of_1"]);
    assert.deepEqual(cards.map((c) => c.id), ["of_1", "of_2", "of_3", "of_4"], "the input is left as it was");
  });

  test("the title counts the items", () => {
    assert.equal(waitingTitle(3), "Waiting on you · 3");
    assert.equal(waitingTitle(0), "Waiting on you", "nothing waiting: no count beside the empty line");
  });
});

describe("the badge's place in the box", () => {
  // The badge's own rule in waiting.css: the geometry is driven in a browser; this holds the anchor.
  const css = readFileSync(new URL("../waiting.css", import.meta.url), "utf8");
  const rule = /\n\.waiting-badge \{([^}]*)\}/.exec(css)?.[1] ?? "";
  const decl = (prop: string) => new RegExp(`(^|;|\\s)${prop}\\s*:\\s*([^;]+);`).exec(rule)?.[2]?.trim();

  test("pinned to the box's bottom, never its top: a multi-line message keeps it on the last line", () => {
    assert.ok(rule, "the .waiting-badge rule is in waiting.css");
    assert.equal(decl("position"), "absolute");
    assert.equal(decl("bottom"), "var(--stroke-icon)");
    assert.equal(decl("top"), undefined);
  });

  test("one line tall inside the border, so a one-line box is exactly its band and stays centred", () => {
    assert.equal(decl("height"), "calc(var(--control-md) - 2 * var(--stroke-icon))");
    assert.equal(decl("place-items"), "center");
  });
});

describe("countSize: the middle number's size", () => {
  test("14 units for one digit, 11.5 for two, 9.2 for 99+", () => {
    assert.equal(countSize(3), 14);
    assert.equal(countSize(9), 14);
    assert.equal(countSize(20), 11.5);
    assert.equal(countSize(99), 11.5);
    assert.equal(countSize(120), 9.2);
  });
  test("above 99 it reads 99+; at 0 there is no number (faded draws none)", () => {
    assert.equal(countText(0), "");
    assert.equal(countText(1), "1");
    assert.equal(countText(20), "20");
    assert.equal(countText(99), "99");
    assert.equal(countText(120), "99+");
  });
  test("its baseline sits 0.36 × its size below the centre", () => {
    assert.deepEqual([countY(3), countY(20), countY(120)], [5, 4.1, 3.3]);
  });
});

describe("the context reading the glyph draws", () => {
  const live = { tokens: 10, window: 100 };
  const listed = { tokens: 50, window: 100 };
  test("the open session's live value wins over the list's", () => {
    assert.deepEqual(contextReading(live, listed), live);
    assert.deepEqual(contextReading(undefined, listed), listed);
    assert.deepEqual(contextReading(null, listed), listed);
  });
  test("just compacted, or with no window, there is none", () => {
    assert.equal(contextReading("compacted", listed), null);
    assert.equal(contextReading(undefined, { tokens: 50, window: null }), null);
    assert.equal(contextReading({ tokens: 10, window: null }), null);
    assert.equal(contextReading(undefined), null);
  });
});

describe("a session row's glyph", () => {
  test("the same open 270°, on a radius-9.2 ring", () => {
    assert.equal(dash(ROW_ARC, ROW_CIRCUMFERENCE), "43.35 57.81");
    assert.equal(dash(contextArc({ tokens: 1, window: 2 }, ROW_ARC), ROW_CIRCUMFERENCE), "21.68 57.81");
  });
  test("its number: 12.5px for one digit, 10.5 for two, 8 for 99+", () => {
    assert.deepEqual([1, 9, 10, 99, 100].map(rowCountSize), [9.2, 9.2, 7.56, 7.56, 6.05]);
  });
  test("the sidebar's sigil: drawn at SIGIL_PX, its number drawn at the 22px glyph's size", () => {
    assert.ok(SIGIL_PX < 22, "smaller than the row glyph elsewhere");
    for (const n of [1, 9, 10, 99, 100]) assert.ok(Math.abs((sigilCountSize(n) * SIGIL_PX) / 22 - rowCountSize(n)) < 0.01, `${n}`);
  });
  test("its words: the context clause, then the open questions; empty with neither", () => {
    const ctx = { tokens: 48_000, window: 200_000 };
    assert.equal(rowGlyphLabel(ctx, 4), "Context: 24% used, as of the last reply · 4 open questions");
    assert.equal(rowGlyphLabel(ctx, 0), "Context: 24% used, as of the last reply");
    assert.equal(rowGlyphLabel(null, 1), "1 open question");
    assert.equal(rowGlyphLabel(null, 0), "");
    // The sidebar's sigil: open alignments with nothing undecided say so, its dots alone otherwise unexplained.
    assert.equal(rowGlyphLabel(ctx, 0, 2), "Context: 24% used, as of the last reply · 2 alignments open, all decided");
    assert.equal(rowGlyphLabel(null, 3, 1), "3 open questions", "questions say it all");
  });
  test("the sidebar sigil's dots: the composer's, at the row ring's scale", () => {
    const scale = ROW_R / RING_R;
    assert.ok(Math.abs(ROW_DOT_Y - 17 * scale) < 0.01 && ROW_DOT_Y > ROW_R, `under the ring (${ROW_DOT_Y})`);
    assert.ok(Math.abs(ROW_DOT_R - 2 * scale) < 0.01);
    assert.deepEqual(rowDotXs(0), []);
    assert.deepEqual(rowDotXs(1), [0]);
    for (const n of [2, 3, 6, 11]) {
      const xs = rowDotXs(n);
      assert.equal(xs.length, n);
      dotXs(n).forEach((x, i) => assert.ok(Math.abs(xs[i]! - x * scale) < 0.01, `${n} dots, dot ${i}`));
    }
  });
  test("the clause floors the percentage, and says <1 under 1%", () => {
    assert.equal(contextClause({ tokens: 199_999, window: 200_000 }), "Context: 99% used, as of the last reply");
    assert.equal(contextClause({ tokens: 1, window: 200_000 }), "Context: <1% used, as of the last reply");
  });
});

test("an extension's card waits while it is open and takes an answer, and not while its extension can't be answered", () => {
  const card = (id: string, over: Partial<CardInfo> = {}): CardInfo => ({ id, type: "notes.ask", title: "Ask", draws: "buttons", answerMode: "at-once", placement: "anchored", data: { title: `Card ${id}` }, at: `2026-12-23T00:00:0${id.at(-1)}Z`, by: { kind: "agent" }, state: "open", ...over });
  const of = {
    owner: (type: string) => (type === "project.ask" ? undefined : { id: type.split(".")[0]!, title: type.split(".")[0]!.toUpperCase() }),
    down: (type: string) => type === "off.ask",
    changed: (id: string) => id === "changed",
  };
  const cards = [
    card("cd_1"),
    card("cd_2", { answerMode: "gather", data: null }),
    card("cd_3", { state: "answered" }),
    card("cd_4", { answerMode: "none" }),
    card("cd_5", { type: "project.ask" }),
    card("cd_6", { type: "off.ask" }),
    card("cd_7", { type: "changed.ask" }),
    card("cd_8", { type: "changed.ask", draws: "view" }),
  ];
  const waiting = waitingExtensionCards(cards, of);
  assert.deepEqual(waiting.map((c) => [c.id, c.title, c.from]), [["cd_1", "Card cd_1", "NOTES"], ["cd_2", "Ask", "NOTES"], ["cd_7", "Card cd_7", "CHANGED"]]);
  assert.deepEqual(newestFirst(waiting).map((c) => c.id), ["cd_7", "cd_2", "cd_1"]);
});
