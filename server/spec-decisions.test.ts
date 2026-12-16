import { test } from "node:test";
import assert from "node:assert/strict";
import { applyAlignCall } from "../pi-config/extensions/mode/align.ts";
import type { HEntry } from "../shared/harness";
import { randomUUID } from "node:crypto";
import { captureSpecChoices, resolveSpecQuestion, specDecisions } from "./spec-decisions";
import { closeLinkedCards } from "./spec-decision-proof";
import { alignDocsIn } from "./align-state";

test("an undelivered decision batch retries once with the same identity; successful wakes deduplicate", async () => {
  const ids: string[] = [];
  const epoch = randomUUID();
  const work = { root: "/example", sessionId: "owner" };
  const port = {
    history: async () => ({ path: "chat", branch: [] }),
    send: async (path: string, text: string, id: string) => {
      ids.push(id);
      assert.equal(path, "chat");
      assert.match(text, /Keep changes\?/);
      assert.match(text, /Which color\?/);
      if (ids.length === 1) throw new Error("offline");
    },
  };
  await assert.rejects(specDecisions(work, epoch, [question, { ...question, topic: "Which color?" }], undefined, port), /offline/);
  for (let n = 0; n < 2; n++) assert.equal((await specDecisions(work, epoch, [], undefined, port)).open.length, 2);
  assert.equal(ids.length, 2);
  assert.equal(ids[0], ids[1]);
});

const question = { token: "a".repeat(16), id: "§app/shell", topic: "Keep changes?", premise: "one" };
const message = (id: string, kind: "user" | "assistant", text: string): HEntry => ({ id, parentId: null, kind, blocks: [{ type: "text", text }] });
const ask = message("ask", "assistant", `Spec ${question.token}: ${question.topic}`);
const user = message("user", "user", `Spec ${question.token}: Keep changes`);
const answer = (...history: HEntry[]) => resolveSpecQuestion(question, "owner", history).map(m => m.statement);

test("one reply to one batch settles both tokens durably, binding the statement and entry to each choice", async () => {
  const epoch = randomUUID();
  const work = { root: "/example", sessionId: "owner" };
  const branch: HEntry[] = [];
  const port = { history: async () => ({ path: "chat", branch }), send: async () => {} };
  const issues = [question, { ...question, topic: "Which color?" }];
  const { open } = await specDecisions(work, epoch, issues, issues, port);
  const [one, two] = open.map(line => line.split(" (")[0]!);
  assert.notEqual(one, two);
  const reply = (id: string, color: string) => message(id, "user", `${one}: Keep changes\n${two}: ${color}`);
  branch.push(message("ask", "assistant", open.join("\n")), reply("user", "Blue"));
  const reload = () => specDecisions(work, epoch, [], issues, port);
  const result = await reload();
  assert.deepEqual(result.answers.map(a => a.statement), ["Keep changes", "Blue"]);
  assert.deepEqual(result.open, []);
  assert.notEqual(result.answers[0]!.source, result.answers[1]!.source);
  assert.deepEqual(await reload(), result);
  branch[1] = reply("user", "Green");
  assert.notEqual((await reload()).answers[1]?.source, result.answers[1]!.source);
  branch[1] = reply("another", "Blue");
  assert.notEqual((await reload()).answers[0]?.source, result.answers[0]!.source);
});

test("an unused prior Align answer cannot settle an identical question about changed implementation", async () => {
  const epoch = randomUUID();
  const work = { root: "/example", sessionId: "owner" };
  const branch: HEntry[] = [];
  const port = { history: async () => ({ path: "chat", branch }), send: async () => {} };
  const old = { ...question, premise: "implementation-A" };
  const oldRound = await specDecisions(work, epoch, [old], [old], port);
  const tag = oldRound.open[0]!.split(" (")[0]!;
  const env = { now: "2026-01-01T00:00:00Z", readFile: () => "" };
  const q = { topic: tag, ask: question.topic, spec: question.id, recommendation: { choice: "Keep changes", why: "Preserve work." } };
  const created = applyAlignCall([], { ops: [{ op: "create", title: "File", summary: "Keep work.", questions: [q] }] }, env).details;
  const doc = created.doc!;
  const decided = applyAlignCall([doc], { doc: doc.id, ops: [{ op: "decide", q: "q1", decision: "Keep changes", basis: "stated" }] }, env).details;
  const align = (id: string, details: unknown): HEntry => ({ kind: "tool-result", tool: "align", id, parentId: null, blocks: [], details });
  branch.push(align("open", created), message("user", "user", "Keep changes"), align("decided", decided));
  const next = { ...old, premise: "implementation-B" };
  const result = await specDecisions(work, epoch, [next], [next], port);
  assert.deepEqual(result.answers, []);
  assert.equal(result.open.length, 1);
  assert.notEqual(result.open[0], oldRound.open[0]);
  const original = await specDecisions(work, epoch, [], [old], port);
  assert.deepEqual(original.answers.map(a => a.statement), ["Keep changes"]);
});

test("a Spec answer needs a live exact question then a personal choice, not a go-ahead, model answer, or sent message", () => {
  assert.deepEqual(answer(ask, user), ["Keep changes"]);
  assert.deepEqual(answer(user, ask), []);
  assert.deepEqual(answer(ask, message("go", "user", "land it")), []);
  assert.deepEqual(answer(ask, message("other", "user", "Spec wrong: Keep changes")), []);
  assert.deepEqual(answer(ask, message("fake", "assistant", `Spec ${question.token}: Keep changes`)), []);
  assert.deepEqual(answer(ask, user, { kind: "state", id: "sent", parentId: "user", key: "sova-session-sent", data: { targetId: "user" } }), []);
  assert.deepEqual(answer(ask), []);
  for (const phrase of ["go ahead", "land it", "you decide"]) {
    assert.deepEqual(answer(ask, message("user", "user", `Spec ${question.token}: ${phrase}`)), []);
  }
});

test("Align needs the original target, the live ask, a personal reply and user basis, not a decision a model filed", () => {
  const env = { now: "2026-01-01T00:00:00Z", readFile: () => "" };
  const q = { topic: "Keep", ask: question.topic, spec: question.id, recommendation: { choice: "Keep changes", why: "Preserve work." } };
  const created = applyAlignCall([], { ops: [{ op: "create", title: "File", summary: "Keep work.", questions: [q] }] }, env).details;
  const doc = created.doc!;
  const align = (id: string, details: unknown): HEntry => ({ kind: "tool-result", tool: "align", id, parentId: null, blocks: [], details });
  const open = align("open", created);
  const decided = (basis: string) => align("decided", applyAlignCall([doc], { doc: doc.id, ops: [{ op: "decide", q: "q1", decision: "Keep changes", basis }] }, env).details);
  const choice = decided("stated");
  assert.deepEqual(answer(open, user, choice), ["Keep changes"]);
  assert.deepEqual(answer(open, choice), []);
  assert.deepEqual(answer(user, open, choice), []);
  assert.deepEqual(answer(open, user, decided("delegated")), []);
  assert.deepEqual(answer(open, user, choice, open), []);
  assert.deepEqual(resolveSpecQuestion({ ...question, id: "§app/other" }, "owner", [open, user, choice]), []);
});

function alignment() {
  const env = { now: "2026-01-01T00:00:00Z", readFile: () => "" };
  const q = { topic: "Keep", ask: question.topic, spec: question.id, recommendation: { choice: "Keep changes", why: "Preserve work." } };
  const open = applyAlignCall([], { ops: [{ op: "create", title: "File", summary: "Keep work.", questions: [q] }] }, env).details;
  const doc = open.doc!;
  const decided = applyAlignCall([doc], { doc: doc.id, ops: [{ op: "accept", qs: ["q1"] }] }, env).details;
  const align = (id: string, details: unknown): HEntry => ({ kind: "tool-result", tool: "align", id, parentId: null, blocks: [], details });
  const branch = [align("open", open)];
  const pick = message("pick", "user", `${doc.id}: take your recommendation on q1.`);
  const { target, text, ...fields } = decided.doc!.questions[0]!.decision! as import("../pi-config/extensions/mode/align.ts").RecordedDecision;
  assert.equal(target, question.id);
  const after = { decisions: [{ ...fields, statement: text }] };
  const sent: string[] = [];
  const port = { history: async () => ({ path: "chat", branch }), send: async (_: string, prompt: string) => { sent.push(prompt); } };
  return { branch, pick, answer: align("decided", decided), sent, port, after };
}
const work = { root: "/example", sessionId: "owner" };

test("Align's exported answer binds once to the exact change; a rewind revokes it", async () => {
  const epoch = randomUUID();
  const { branch, pick, answer, sent, port, after } = alignment();
  branch.push(pick, answer);
  captureSpecChoices(epoch, work.sessionId, branch);
  const check = (record = after, premise = "one") => specDecisions(work, epoch, [], [{ ...question, premise, after: record }], port);
  assert.deepEqual((await check({ decisions: [{ ...after.decisions[0]!, rationale: "altered" }] })).answers, []);
  assert.deepEqual((await check()).answers.map(a => a.statement), ["Keep changes"]);
  assert.deepEqual((await check(after, "two")).answers, []);
  assert.equal(sent.length, 0);
  branch.pop();
  assert.equal((await check()).open.length, 1);
  assert.equal(sent.length, 1);
});

test("a linked card's personal pick closes the same Spec issue across retries without a tagged reply", async () => {
  const epoch = randomUUID();
  const { branch, pick, answer, sent, port } = alignment();
  const run = () => specDecisions(work, epoch, [question], [question], port);
  await Promise.all([run(), run()]);
  assert.equal(sent.length, 1);
  assert.match(sent[0]!, /Already open: al_1 q1/);
  branch.push(pick, answer);
  assert.deepEqual((await run()).answers.map(a => a.statement), ["Keep changes"]);
  assert.equal(sent.length, 1);
});

test("a mode switch does not split the card from its Spec issue: chat and picks close it once, even with Align off", async () => {
  for (const useCard of [false, true]) {
    const epoch = randomUUID();
    const { branch, pick, port } = alignment();
    const run = () => specDecisions(work, epoch, [question], [question], port);
    const [line] = (await run()).open;
    branch.push({ kind: "state", key: "mode", id: "switch", parentId: "open", data: { mode: "normal", active: { minorModes: [] } } });
    branch.push(useCard ? pick : message("reply", "user", `${line!.split(" (")[0]}: Keep changes`));
    const close = () => closeLinkedCards(captureSpecChoices(epoch, work.sessionId, branch), branch, "2026-01-01T01:00:00Z");
    const [data] = close();
    assert.equal(data?.doc?.questions[0]?.decision?.text, "Keep changes");
    branch.push({ kind: "state", key: "align-doc", id: "card", parentId: "switch", data });
    assert.deepEqual(close(), []);
    assert.equal(alignDocsIn(branch)[0]?.questions[0]?.decision?.text, "Keep changes");
    assert.deepEqual((await run()).answers.map(a => a.statement), ["Keep changes"]);
    const doc = data!.doc!;
    const reopened = applyAlignCall([doc], { doc: doc.id, ops: [{ op: "reopen", q: "q1" }] }, { now: "2026-01-01T02:00:00Z", readFile: () => "" }).details;
    branch.push({ kind: "tool-result", id: "reopen", parentId: "card", tool: "align", blocks: [], details: reopened });
    assert.equal((await run()).open.length, 1);
    assert.deepEqual(close(), []);
  }
});

test("conflicting answers get one clarification, settled only by a reply to that round", async () => {
  const epoch = randomUUID();
  const branch: HEntry[] = [], ids: string[] = [];
  const port = { history: async () => ({ path: "chat", branch }), send: async (_: string, _text: string, id: string) => { ids.push(id); } };
  const run = () => specDecisions(work, epoch, [question], [question], port);
  const initial = (await run()).open[0]!;
  const code = initial.split(" (")[0]!;
  branch.push(message("a", "assistant", initial), message("x", "user", `${code}: Keep`), message("y", "user", `${code}: Discard`));
  const clarification = (await run()).open[0]!;
  assert.notEqual(initial, clarification);
  assert.deepEqual((await run()).answers, []);
  branch.push(message("b", "assistant", clarification), message("z", "user", `${clarification.split(" (")[0]}: Keep`));
  assert.deepEqual((await run()).answers.map(a => a.statement), ["Keep"]);
  assert.equal(ids.length, 2);
  assert.notEqual(ids[0], ids[1]);
});
