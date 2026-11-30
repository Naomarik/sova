// Run: pnpm test -- src/lib/align-links.test.ts
// A question's links as the alignment card draws them: the findings and steps it names, resolved
// in the order written, each once, unknown ids left out, and the one closed line naming them; and
// per step, the open questions it waits on (decided and dropped ones add nothing) and its one marker.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { AlignDocInfo, AlignQuestionInfo } from "../../shared/protocol";
import { linksLine, questionLinks, waitsOn, waitsOnMarker, type AlignLinkTarget } from "./align-links";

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
  assert.equal(linksLine(l), "Based on 2 findings · shapes 1 step", "counts only the ids the document holds");
});

test("linksLine: rule over findings {0,1,n} × steps {0,1,n} — names only the parts it has, plurals by count, first word capitalised, none with no link", () => {
  const items = (prefix: string, n: number): AlignLinkTarget[] => Array.from({ length: n }, (_, i) => ({ id: `${prefix}${i + 1}`, text: "t" }));
  const findings: Record<number, string> = { 1: "1 finding", 3: "3 findings" };
  const steps: Record<number, string> = { 1: "1 step", 3: "3 steps" };
  for (const f of [0, 1, 3]) {
    for (const a of [0, 1, 3]) {
      const line = linksLine({ basedOn: items("f", f), shapes: items("a", a) });
      const want = f && a ? `Based on ${findings[f]} · shapes ${steps[a]}` : f ? `Based on ${findings[f]}` : a ? `Shapes ${steps[a]}` : null;
      assert.equal(line, want, `${f} findings, ${a} steps`);
    }
  }
});

test("linksLine: no line with no lists, empty lists, or only unknown ids", () => {
  const d = doc([]);
  for (const links of [{}, { basedOn: [], shapes: [] }, { basedOn: ["f9"], shapes: ["a9"] }]) assert.equal(linksLine(questionLinks(d, links)), null, JSON.stringify(links));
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

test("waitsOnMarker: one marker per step naming every question it waits on, in order", () => {
  const w = (id: string) => ({ id, topic: `Topic ${id}`, ask: `Ask ${id}?` });
  assert.deepEqual(waitsOnMarker([w("q3")]), { text: "waits on q3", label: "Waits on q3" });
  assert.deepEqual(waitsOnMarker([w("q1"), w("q2")]), { text: "waits on q1, q2", label: "Waits on q1, q2" });
});
