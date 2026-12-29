// q8: the agreed stamp reads older than the text only for the fixed open-difference sentence, word for word.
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
    "It was agreed that a\nb; this is not settled yet.", // a newline breaks it
    "it was agreed that Word too; this is not settled yet.", // wrong case
    "It was agreed that Word too; this is not settled yet.X", // not the end of a sentence
  ]) assert.equal(hasOpenDifference(text), false, text);
});

test("q8 negative: no promise in the repo's current official claims contains the fixed sentence", () => {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), "../../../..");
  const g = graphAt(root);
  assert.ok(g && g.ctx.decls.size > 0, "the repo's claims were read");
  const open = [...g.ctx.decls].filter(([, d]) => hasOpenDifference(d.text)).map(([id]) => id);
  assert.deepEqual(open, [], `${g.ctx.decls.size} current promises checked; none reads as open`);
});
