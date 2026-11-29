// Run: pnpm test -- src/lib/align-links.test.ts
// A question's links as the alignment card draws them: the findings and steps it names, resolved
// in the order written, each once, unknown ids left out; and per step, the open questions it waits
// on (decided and dropped ones add nothing).
import assert from "node:assert/strict";
import { test } from "node:test";
import type { AlignDocInfo, AlignQuestionInfo } from "../../shared/protocol";
import { hasLinks, questionLinks, waitsOn } from "./align-links";

const AT = "2026-02-01T00:00:00.000Z";
const q = (id: string, over: Partial<AlignQuestionInfo> = {}): AlignQuestionInfo => ({
  id,
  topic: `Topic ${id}`,
  ask: `Ask ${id}?`,
  recommendation: { choice: "x", why: "y" },
  ...over,
});
const doc = (questions: AlignQuestionInfo[]): Pick<AlignDocInfo, "findings" | "approach" | "questions"> => ({
  findings: [
    { id: "f1", text: "One." },
    { id: "f2", text: "Two." },
  ],
  approach: [
    { id: "a1", text: "Step one." },
    { id: "a2", text: "Step two." },
  ],
  questions,
});

test("questionLinks: resolves in the written order, each id once, leaving out ids the document lacks", () => {
  const d = doc([]);
  const l = questionLinks(d, { basedOn: ["f2", "f9", "f1", "f2"], shapes: ["a2", "a7"] });
  assert.deepEqual(l, {
    basedOn: [
      { id: "f2", text: "Two." },
      { id: "f1", text: "One." },
    ],
    shapes: [{ id: "a2", text: "Step two." }],
  });
  assert.equal(hasLinks(l), true);
});

test("hasLinks: false with no lists, empty lists, or only unknown ids", () => {
  const d = doc([]);
  for (const links of [{}, { basedOn: [], shapes: [] }, { basedOn: ["f9"], shapes: ["a9"] }]) assert.equal(hasLinks(questionLinks(d, links)), false, JSON.stringify(links));
  assert.equal(hasLinks(questionLinks(d, { shapes: ["a1"] })), true);
});

test("waitsOn: each step lists the open questions that shape it; decided, dropped and unknown steps add nothing", () => {
  const d = doc([
    q("q1", { shapes: ["a1", "a2", "a1"] }),
    q("q2", { shapes: ["a2"], decision: { text: "x", by: "user", at: AT } }),
    q("q3", { shapes: ["a2", "a9"], dropped: { why: "moot", at: AT } }),
    q("q4", { shapes: ["a2"] }),
    q("q5"),
  ]);
  assert.deepEqual(waitsOn(d), {
    a1: [{ id: "q1", topic: "Topic q1", ask: "Ask q1?" }],
    a2: [
      { id: "q1", topic: "Topic q1", ask: "Ask q1?" },
      { id: "q4", topic: "Topic q4", ask: "Ask q4?" },
    ],
  });
});
