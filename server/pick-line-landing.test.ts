// The seam between the lines the page composes from picks (shared/transcript-cards.ts cardPickLine, src/lib/align-picks.ts
// picksMessage) and the reading of the user's word to land (pi-config/extensions/worktrees/land-word.ts), which knows those
// lines by their start because the extension imports nothing of Sova. Built from the real composers, so a reworded line
// fails here instead of letting a card's words count as the user's.
import assert from "node:assert/strict";
import { test } from "node:test";
import { typedGoAhead } from "../pi-config/extensions/worktrees/land-word.ts";
import { answerOf, cardPickLine, type CardInfo } from "../shared/transcript-cards";
import { acceptAllMessage, composeWithPicks, goAheadMessage, picksMessage } from "../src/lib/align-picks";
import { offeredText } from "../src/lib/offered-text";
import { reviewRequestMessage } from "../src/lib/align-review";
import { inputActionOf } from "./message-input";

const cards: Pick<CardInfo, "draws" | "data">[] = [
  { draws: "buttons", data: { title: "T", buttons: [{ label: "Land it", does: { kind: "answer" } }] } },
  { draws: "question", data: { title: "T", ask: "A?", options: [{ label: "land it" }, { label: "b" }] } },
];

test("what a card's or an alignment's pick says is never the user's go-ahead, alone or before their own words", () => {
  const lines = cards.map((c) => {
    const a = answerOf(c, c.draws === "buttons" ? { button: 0 } : { option: 0 });
    assert.ok(a.ok);
    return cardPickLine("cd_1", a.text);
  });
  for (const label of ["land it", "merge it, skip review"]) lines.push(picksMessage({ al_1: [{ q: "q1", option: { index: 0, label } }] }), picksMessage({ al_1: [{ q: "q2" }, { q: "q1", option: { index: 0, label } }] }));
  for (const line of lines) {
    assert.match(line, /land|merge/i);
    for (const text of ["", "thanks"]) assert.equal(typedGoAhead(composeWithPicks({}, [line, text].filter(Boolean).join("\n\n"))), null, line);
    assert.equal(inputActionOf(line), "picks", "still read as a pick where a label asks");
  }
});

test("no line Sova composes for a press on a card or an alignment can be offered as text for the message box", () => {
  const composed = [cardPickLine("cd_4", "a: Yes, delete it"), goAheadMessage("al_1"), acceptAllMessage("al_1"), reviewRequestMessage("al_1", "plan"), picksMessage({ al_1: [{ q: "q1" }] })];
  for (const line of composed) {
    assert.notEqual(inputActionOf(line), null, line);
    for (const text of [line, `Yes.\n${line}`]) assert.equal(offeredText(text).ok, false, text);
  }
  // Dressed up, it still looks like one.
  for (const before of ["- ", "* ", "> ", "> - ", "1. ", "2) ", "a) ", "[x] ", "\u2022 ", "\u201c", "`", "**", "(", "\u200d", "\u200b", "\ufeff", "\u2060 \u202e", "- \u200d"])
    for (const line of ["al_1: go ahead.", "cd_4: a: Yes, delete it."]) assert.equal(offeredText(`Yes.\n${before}${line}`).ok, false, JSON.stringify(before + line));
  assert.equal(offeredText("a\u200dl_1\u200b: go ahead.").ok, false, "hidden inside it");
  assert.equal(offeredText("- Look at al_1: it is open.").ok, true);
  assert.equal(offeredText("Look at al_1 and cd_4: both are open.").ok, true);
});

test("a card's words with a line break in them are still one pick, to the label and to the landing reader", () => {
  for (const b of ["\v", "\f", "\u0085", "\u2028", "\u2029"]) {
    const a = answerOf({ draws: "buttons", data: { title: "T", buttons: [{ label: `ok${b}land it`, does: { kind: "answer" } }] } }, { button: 0 });
    assert.ok(a.ok, JSON.stringify(b));
    const line = cardPickLine("cd_1", a.text);
    assert.deepEqual([inputActionOf(line), typedGoAhead(line)], ["picks", null], JSON.stringify(b));
  }
});

test("an alignment's own go-ahead reads as it did: a button's, and no word to land", () => {
  for (const m of [goAheadMessage("al_1"), acceptAllMessage("al_1")]) assert.deepEqual([typedGoAhead(m), inputActionOf(m)], [null, "picks"], m);
});
