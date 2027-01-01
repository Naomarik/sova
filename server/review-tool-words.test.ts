// The review tool's words, and every text that tells an agent to use it: an operation or a field named there is one the
// tool takes from that very caller, and each caller's form names nothing it may not use.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { reviewRules } from "../pi-config/extensions/subagents/review-brief.ts";
import { startHandout } from "../pi-config/extensions/subagents/agreed-handout.ts";
import { C, LIST, tree } from "../pi-config/extensions/subagents/tests/agreed-tree.ts";
import { SPEC_AGREED_PARAGRAPH } from "../pi-config/extensions/mode/prompt.ts";
import { fieldsOf, OPS_OF, reviewToolWords } from "./review-tool-words";
import type { ReviewOpName } from "../shared/spec-ledger";

type Schema = { type?: string; enum?: string[]; items?: Schema; properties?: Record<string, Schema>; required?: string[]; additionalProperties?: boolean };
/** What a value breaks of a schema of this tool's few kinds; undefined: nothing. */
function breaks(value: unknown, s: Schema, at = "call"): string | undefined {
  if (s.enum) return s.enum.includes(value as string) ? undefined : `${at}: ${JSON.stringify(value)} is none of ${s.enum.join(", ")}`;
  if (s.type === "array") return Array.isArray(value) ? value.map((v, i) => breaks(v, s.items!, `${at}[${i}]`)).find(Boolean) : `${at}: no list`;
  if (s.type !== "object") return typeof value === s.type ? undefined : `${at}: no ${s.type}`;
  const v = value as Record<string, unknown>;
  const missing = s.required?.find((key) => !(key in v));
  if (missing) return `${at}: no ${missing}`;
  return Object.entries(v).map(([key, x]) => (s.properties![key] ? breaks(x, s.properties![key]!, `${at}.${key}`) : `${at}: ${key} is no field`)).find(Boolean);
}
const calls = (text: string) => [...text.matchAll(/`spec_review (\{.*?\})`/g)].map((m) => JSON.parse(m[1]!) as Record<string, unknown> & { op: ReviewOpName });
const read = (path: string) => readFileSync(new URL(`../pi-config/extensions/${path}`, import.meta.url), "utf8");

test("each caller's form lists its own operations and no field of another's; every operation is somebody's", () => {
  for (const who of Object.keys(OPS_OF) as (keyof typeof OPS_OF)[]) {
    const { description, parameters } = reviewToolWords(who);
    const p = parameters as Schema;
    assert.deepEqual(p.properties!.op!.enum, OPS_OF[who]);
    const used = new Set(["op", ...OPS_OF[who].flatMap((op) => [...fieldsOf(op).needs, ...fieldsOf(op).takes])]);
    assert.deepEqual(Object.keys(p.properties!).filter((f) => !used.has(f)), [], who);
    assert.deepEqual([...used].filter((f) => !p.properties![f]), [], `${who}: each field it can use is described`);
    for (const op of OPS_OF[who]) assert.ok(description.includes(`\n${op} {`), `${who}: ${op}`);
    assert.match(description, /make the same call again/);
  }
  assert.ok(!OPS_OF.reviewer.some((op) => !["take", "begin", "report"].includes(op)), "a reviewer reviews and nothing else");
  assert.ok(!OPS_OF["review-coordinator"].some((op) => ["begin", "report", "result"].includes(op)), "its coordinator reviews nothing");
  for (const who of ["chat", "worker", "coordinator"] as const) assert.match(reviewToolWords(who).description, /never silently weaken the promise.*Landing notes are still recorded apart/);
});

test("every call the briefs spell out is one that caller's form takes", () => {
  const root = mkdtempSync(join(tmpdir(), "review-words-"));
  try {
    const t = tree({ "feature-x": { list: LIST, claims: { "a/b.md": C } } });
    const given = (over: object) => startHandout({ roots: [t.root], worker: { name: "w", writes: true, ...over }, brief: "x" }).standing;
    const texts = [
      ...(["alone", "reviewer", "last"] as const).map((duty) => ["reviewer", reviewRules(duty)] as const),
      ["review-coordinator", reviewRules("coordinator")],
      ["worker", given({})],
      ["coordinator", given({ coordinator: true, divides: true })],
    ] as const;
    for (const [who, text] of texts) {
      const spelled = calls(text);
      assert.ok(spelled.length > 0, who);
      for (const call of spelled) {
        assert.equal(breaks(call, reviewToolWords(who).parameters as Schema, `${who} ${call.op}`), undefined);
        const { needs, takes } = fieldsOf(call.op);
        assert.deepEqual(needs.filter((f) => !(f in call)), [], `${who} ${call.op}: what it needs`);
        assert.deepEqual(Object.keys(call).filter((f) => f !== "op" && !needs.includes(f) && !takes.includes(f)), [], `${who} ${call.op}: what it takes`);
      }
    }
    // A reviewer's example of a difference, which stands apart from a call.
    const found = JSON.parse(`{${/`("found": \[.*?\])`/.exec(reviewRules("alone"))![1]}}`) as { found: unknown };
    assert.equal(breaks(found.found, (reviewToolWords("reviewer").parameters as Schema).properties!.found!), undefined);
    const mistaken = JSON.parse(`{${/`("mistaken": \[.*?\])`/.exec(reviewRules("alone"))![1]}}`) as { mistaken: unknown };
    assert.equal(breaks(mistaken.mistaken, (reviewToolWords("reviewer").parameters as Schema).properties!.mistaken!), undefined);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("every reviewer reads the replies its agreed lines cite before it gives one a result, and never says that a line matches whose reply it can't read", () => {
  for (const duty of ["alone", "reviewer", "last"] as const) {
    const rules = reviewRules(duty), at = rules.indexOf("**The user's replies come first.**");
    assert.match(rules, /\*\*The user's replies come first\.\*\* An agreed line cites them: read them before you give any line a result, since a result stands\. `node "\$core\/sova-spec-draft\.mjs" reworded <draft> --root <project root> --json` gives each cited message\. It has to be the user's own, typed after the choice was shown, and answer it; otherwise the line `differs`\. Where it can't be read, the line is `unchecked`, with why, never `matches`\./, duty);
    assert.ok(at > 0 && at < rules.indexOf("**An agreed line** is judged") && (duty === "reviewer" || at < rules.indexOf("**The last part**")), `${duty}: with the results, not under the last part`);
    assert.equal(rules.split(" reworded <draft>").length, 2, `${duty}: said once`);
  }
  for (const duty of ["alone", "last"] as const) assert.match(reviewRules(duty), /\*\*The agreed lines no promise covers\*\*\. Name in the journey's `why` each line of another group whose reply can't be read \(from `reworded`, as above\)\. Anything the user decided that the list leaves out is a difference too\./);
});

test("two promises that say opposite things are a difference for every reviewer, also in one group; links and shared files are only those take names; a difference on a line has one id", () => {
  for (const duty of ["alone", "reviewer", "last"] as const) {
    const rules = reviewRules(duty), own = rules.split("\n").filter((l) => l.includes("**Two promises that say opposite things**"));
    assert.equal(own.length, 1, duty);
    assert.match(own[0]!, /are a difference of their own, also inside one group, also when the code does as one of them says\. Record it once and name both: the other one in `with: "§…"`/);
    assert.ok(duty === "reviewer" || rules.indexOf(own[0]!) < rules.indexOf("**The last part**"), `${duty}: not under the last part`);
    assert.match(rules, /recorded on an agreed line.*under `still`, by its id/);
  }
  for (const duty of ["alone", "last"] as const) assert.match(reviewRules(duty), /Links and shared files are only those `take` names/);
  assert.doesNotMatch(reviewRules("reviewer"), /shared files/);
});

test("the operations the chat's procedures name are the chat's, with the fields they name", () => {
  const agreed = read("spec/AGREED.md"), writing = read("spec/WRITING.md");
  for (const op of ["plan", "status", "again", "write_open", "answer", "question_answered"] as const) {
    assert.match(agreed, new RegExp(`\`${op}\``), op);
    assert.ok(OPS_OF.chat.includes(op), op);
  }
  for (const [op, fields] of [["sent", ["differences", "to"]], ["shown", ["questions"]], ["second_look", ["difference"]], ["nobody", ["id", "why"]]] as const) {
    assert.ok(agreed.includes(`\`${op} {${fields.join(", ")}}\``), op);
    assert.deepEqual(fieldsOf(op).needs, fields);
  }
  assert.match(writing, /`begin` per §id and `draft`, compare, then `report`: `matches`, `differs` or `unchecked`/);
  assert.deepEqual((reviewToolWords("chat").parameters as Schema).properties!.result!.enum, ["matches", "differs", "unchecked"]);
  assert.ok(SPEC_AGREED_PARAGRAPH.includes("never yourself"));
});
