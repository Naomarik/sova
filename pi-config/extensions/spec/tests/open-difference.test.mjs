// q8: the agreed stamp reads older than the text only for the fixed open-difference sentence, word for word
// (hard-wrapped prose matches at single line breaks and list-item indentation; blank lines do not).
import { test } from "node:test";
import assert from "node:assert/strict";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { hasOpenDifference } from "../core/open-difference.mjs";
import { graphAt } from "../core/sova-spec.mjs";

const FIXED = (what) => `It was agreed that ${what}; this is not settled yet.`;

test("q8 positive: the fixed sentence pattern reads as open, alone or inside a promise's prose", () => {
  for (const text of [
    FIXED("Word export too"),
    FIXED("30 days of history are kept"),
    `Built as asked. ${FIXED("more was promised")}`,
    FIXED("the file a.ts exports"),
    `${FIXED("the file a.ts exports")} More prose.`,
    `The doc feature exports to PDF only. ${FIXED("the doc feature exports to PDF and to Word")}`,
  ]) assert.equal(hasOpenDifference(text), true, text);
});

test("q8 positive: hard-wrapped at several places and inside a list item, still reads as open", () => {
  for (const text of [
    // Wrapped inside the fixed phrase itself.
    "It was agreed that Word export too; this is not\nsettled yet.",
    "It was agreed\nthat Word export too; this\n  is not settled yet.",
    // Wrapped across the what-was-agreed part with indentation, after a built sentence.
    "The doc feature exports to PDF only.\nIt was agreed that the doc feature\n  exports to PDF and to Word; this is\n  not settled yet.",
    // Windows line endings and tabs.
    "The doc feature exports to PDF only.\r\nIt was agreed that the doc feature\r\n\texports to PDF and to Word;\r\n\tthis is not settled yet.",
    // Inside a list item, wrapped on continuation lines.
    "- The doc feature exports to PDF only. It was agreed\n  that the doc feature exports to PDF and to Word; this is not\n  settled yet.\n- Another item.",
    "1. First line of the item.\n   The doc feature exports to PDF only.\n   It was agreed that the doc feature exports to PDF and to Word;\n   this is not settled yet.",
  ]) assert.equal(hasOpenDifference(text), true, text);
});

test("q8 negative: ordinary wording never triggers the older stamp", () => {
  for (const text of [
    "Built as asked; what was agreed was more, and it is not settled yet.",
    "The answer is unanswered.",
    "This promise is unsettled.",
    "The user has not answered.",
    "They haven't answered yet.",
    "The choice was made without an answer.",
    "awaiting an answer from the user",
    "It was agreed that Word too; this is not settled yet", // missing final period
    "It was agreed that a; b; this is not settled yet.", // ';' inside the what-part
    "It was agreed that a. Then b; this is not settled yet.", // a period breaks the one sentence
    "it was agreed that Word too; this is not settled yet.", // wrong case
    "It was agreed that Word too; this is not settled yet.X", // not the end of a sentence
  ]) assert.equal(hasOpenDifference(text), false, text);
});

test("q8 negative: a blank line never wraps the fixed sentence together", () => {
  for (const text of [
    "It was agreed that a\n\nb; this is not settled yet.",
    "It was agreed that a\r\n \r\nb; this is not settled yet.",
    "The doc feature exports to PDF only.\n\nIt was agreed that the doc feature exports to PDF and to Word;\n\nthis is not settled yet.",
    "It was agreed that the doc feature exports to PDF and to Word;\n\n  this is not settled yet.",
  ]) assert.equal(hasOpenDifference(text), false, text);
});

test("q8 negative: no promise in the repo's current official claims contains the fixed sentence", () => {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), "../../../..");
  const g = graphAt(root);
  assert.ok(g && g.ctx.decls.size > 0, "the repo's claims were read");
  const open = [...g.ctx.decls].filter(([, d]) => hasOpenDifference(d.text)).map(([id]) => id);
  assert.deepEqual(open, [], `${g.ctx.decls.size} current promises checked; none reads as open`);
});
