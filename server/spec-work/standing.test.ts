// What a record says of a draft: whether each version there now was reviewed, and beside it how far each difference is.
import { dropScratchAgentDir } from "../testing/scratch-agent-dir";
import assert from "node:assert/strict";
import { after, test } from "node:test";
import type { AnswerItem, Finding, FindingState, LedgerFact, LedgerLine, LineBy, Standing, Verdict } from "../../shared/spec-ledger";
import { ReviewedCode } from "../session-spec-code";
import { divide } from "./division";
import { fold, roundOf } from "./fold";
import { holds, lineRev, rowsOf, sha } from "./held";
import { type Now, Reviewed, standingOf, stateOf, subjectsOf } from "./standing";
import { pid, Shop } from "./work.test.helper";

const shops: Shop[] = [];
after(() => { for (const s of shops) s.drop(); dropScratchAgentDir(); });
const REVIEWER: LineBy = { role: "worker", session: "rev", chat: "chat-1", name: "Ann", duty: "alone" }, CHAT: LineBy = { role: "chat", session: "chat-1", chat: "chat-1", name: "Chat" }, FIXER: LineBy = { role: "worker", session: "fix", chat: "chat-1", name: "Ben" };

/** Lines written straight to a record in memory, as the ops write them. */
class Book {
  lines: LedgerLine[] = [];
  readonly shop: Shop;
  constructor(names: string[], o: ConstructorParameters<typeof Shop>[1] = {}) { shops.push(this.shop = new Shop(names, o)); }
  add(fact: LedgerFact, by: LineBy = CHAT) { const seq = this.lines.length + 2; this.lines = [...this.lines, { seq, at: `t${seq}`, by, ...fact } as LedgerLine]; return seq; }
  get held() { return holds(this.shop.root, this.shop.draft)!; }
  snapshot() { return this.add({ kind: "snapshot", root: this.shop.root, rows: rowsOf(this.held) }); }
  plan() { const h = this.held; return this.add({ kind: "plan", ...divide(this.shop.root, { promises: h.promises.map((p) => ({ ...p, words: p.size.words, changed: p.size.changed })), lines: h.lines, listers: h.listers }, []) }); }
  now(o: Partial<Now> = {}): Now { return { root: this.shop.root, held: holds(this.shop.root, this.shop.draft), there: true, commit: "c1", code: new ReviewedCode(), needed: true, foreign: new Map(), working: () => false, ended: () => false, ...o }; }
  async review(subject: string, verdict: Verdict, o: { given?: boolean; by?: LineBy; found?: Partial<Finding>[]; still?: string[]; settled?: string[]; links?: [string, string][]; commit?: string } = {}) {
    const given = o.given ?? true, assign = given ? this.add({ kind: "assign", root: this.shop.root, plan: 2, to: "rev", seat: "seat", job: { why: "last" }, subjects: [subject] }, REVIEWER) : undefined;
    const f = fold(this.lines), code = new ReviewedCode(), files = Object.fromEntries(await Promise.all((this.held.promises.find((p) => p.id === subject)?.code ?? []).map(async (x) => [x, await code.file(this.shop.root, x)] as const))), fh = sha(JSON.stringify(files));
    if (Object.keys(files).length) this.add({ kind: "files", fh, files });
    const rev = await new Reviewed(f, this.now(), subjectsOf(f, this.now())).rev(subject);
    const by = o.by ?? (given ? REVIEWER : CHAT), at = (find: string) => ({ find, round: roundOf(fold(this.lines).findings.get(find)!).n });
    const begin = this.add({ kind: "begin", root: this.shop.root, subject, ...(assign ? { assign } : {}), version: { rev: rev!, ...(Object.keys(files).length ? { files: fh } : {}), commit: o.commit ?? "c1" }, saw: [] }, by);
    return this.add({ kind: "review", begin, verdict, tried: [{ how: "read", what: "it" }], found: (o.found ?? []).map((x, i) => ({ id: `find_${this.lines.length}_${i}`, kind: "differs", home: subject, agreed: "a", built: "b", why: "w", ...x })), still: (o.still ?? []).map(at), settled: (o.settled ?? []).map(at), ...(given ? { moves: true as const } : {}), ...(o.links ? { links: o.links } : {}) }, by);
  }
  answer(...items: (Partial<AnswerItem> & Pick<AnswerItem, "find" | "step">)[]) { return this.add({ kind: "answer", items: items.map((i) => ({ round: 1, source: { from: "reply", session: "chat-1" }, ...i })) }); }
  standing(o: Partial<Now> = {}): Promise<Standing> { return standingOf({ header: { v: 1, work: this.shop.work, draft: this.shop.draft, at: "t1" }, lines: this.lines }, this.now(o)); }
  async states(o: Partial<Now> = {}) { return Object.fromEntries((await this.standing(o)).subjects.map((s) => [s.subject, s.state])); }
}
const TOTAL = pid("total"), TAX = pid("tax");

test("a review speaks for the version it read: its words, its record and its code; a decision, a test's name or the open list changes nothing", async () => {
  const b = new Book(["total", "tax"]);
  b.plan();
  assert.deepEqual(await b.states(), { [TAX]: "never", [TOTAL]: "never", A1: "never", A2: "never", journey: "never" });
  for (const s of [TOTAL, TAX, "A1", "A2", "journey"]) await b.review(s, "matches");
  const all = await b.standing();
  assert.deepEqual([all.counts.done, all.counts.of, all.counts.matches, all.missing], [5, 5, 2, []]);
  b.shop.record("total", { decisions: [{ id: "dec_1" }], tests: ["a.test.ts"], openFindings: ["find_x"] });
  assert.deepEqual((await b.standing()).missing, []);
  b.shop.says("total", "The total is shown in words.");
  assert.deepEqual(await b.states(), { [TOTAL]: "words", [TAX]: "matches", A1: "matches", A2: "matches", journey: "words" }, "the journey goes by the reviews it was made on");
  b.shop.code("tax", 2);
  const now = await b.standing();
  assert.deepEqual([now.subjects.find((s) => s.subject === TAX)!.state, now.subjects.find((s) => s.subject === TAX)!.files, now.counts.again, now.counts.done], ["code", ["src/tax.ts"], 3, 2]);
  assert.deepEqual(now.missing.map((m) => m.subject), [TAX, TOTAL, "journey"]);
  assert.equal(now.completed?.counts.matches, 2, "once complete, it stays so");
});

test("couldn't check speaks for its commit alone; a file that can't be read is said, never taken for a change", async () => {
  const b = new Book(["total"]);
  b.plan();
  await b.review(TOTAL, "unchecked");
  assert.equal((await b.states())[TOTAL], "unchecked");
  const later = (await b.standing({ commit: "c2" })).subjects[0]!;
  assert.deepEqual([later.state, later.outdated, later.current], ["never", true, false]);
  await b.review(TOTAL, "matches");
  const unread = { file: async () => { throw Error("a link"); } } as unknown as ReviewedCode;
  assert.equal((await b.states({ code: unread }))[TOTAL], "code-unreadable");
});

test("where the work has to be reviewed only a review Sova gave out counts; elsewhere the chat's own speaks, and not again once divided work has landed", async () => {
  const b = new Book(["total"]);
  b.plan();
  await b.review(TOTAL, "matches", { given: false });
  const s = (await b.standing()).subjects[0]!;
  assert.deepEqual([s.state, s.reviews.map((r) => r.counts)], ["never", [false]]);
  assert.equal((await b.states({ needed: false }))[TOTAL], "matches");
  await b.review(TOTAL, "differs", { found: [{}] });
  await b.review(TOTAL, "matches", { given: false });
  assert.equal((await b.states({ needed: false }))[TOTAL], "differs", "one that was given out stands while it is current");
  b.shop.code("total", 2);
  await b.review(TOTAL, "matches", { given: false });
  assert.equal((await b.states({ needed: false }))[TOTAL], "matches");
  b.add({ kind: "landed", root: b.shop.root, run: "r1", target: "main", commit: "c9", pins: {}, open: {} }, { role: "server" });
  assert.equal((await b.states({ needed: false }))[TOTAL], "code");
});

test("a division that lacks a promise, a line or a link of the draft no longer covers it", async () => {
  const b = new Book(["total", "tax"]);
  b.plan();
  assert.equal((await b.standing()).plan!.covers, true);
  b.shop.says("tax", "The tax is shown, reworded.");
  assert.equal((await b.standing()).plan!.covers, true, "new words are no new promise");
  b.shop.record("tax", { requires: [TOTAL] });
  assert.equal((await b.standing()).plan!.covers, false);
  assert.match((await b.standing()).missing[0]!.why, /no longer covers/);
  b.plan();
  b.shop.adds("fee", "The fee is shown.");
  assert.equal((await b.standing()).plan!.covers, false);
});

test("a difference goes from found to settled: each step it can be at, in the order they come", async () => {
  const b = new Book(["total"]);
  b.snapshot();
  await b.review(TOTAL, "differs", { found: [{ id: "find_a" }] });
  const is = async (state: FindingState, open = true) => { const f = (await b.standing()).findings[0]!; assert.deepEqual([f.state, f.open], [state, open]); return f; };
  await is("found");
  b.answer({ find: "find_a", step: "asked" });
  await is("asked");
  b.answer({ find: "find_a", step: "given", choice: "change", decision: "dec_1" });
  await is("waiting");
  b.answer({ find: "find_a", step: "released", decision: "dec_1" });
  await is("to-change");
  b.add({ kind: "sent", items: [{ find: "find_a", round: 1, to: "fix", name: "Ben" }] });
  await is("changing");
  b.add({ kind: "result", root: b.shop.root, items: [{ promise: TOTAL, said: "met", fixes: { find: "find_a", round: 1 } }] }, FIXER);
  await is("changed");
  await b.review(TOTAL, "differs", { still: ["find_a"] });
  const again = await is("still");
  assert.deepEqual([again.round, again.rounds[0]!.ended?.settled, again.rounds[0]!.answer?.choice], [2, false, "change"], "the first round stays with how it ended");
  b.answer({ find: "find_a", round: 2, step: "asked" }, { find: "find_a", round: 2, step: "given", choice: "accept", decision: "dec_2" }, { find: "find_a", round: 2, step: "released", decision: "dec_2" });
  await is("accepted");
  b.shop.record("total", { decisions: [{ id: "dec_2" }] });
  await is("settled-accepted", false);
  b.snapshot();
  b.answer({ find: "find_a", round: 2, step: "asked" });
  assert.equal((await is("asked")).round, 3, "asked again once settled, a round of its own, which no review said still differs");
});

test("an answer that is replaced, withdrawn or dropped with its question no longer stands; a dropped one asks, also in its next round", async () => {
  const b = new Book(["total"]);
  b.snapshot();
  await b.review(TOTAL, "differs", { found: [{ id: "find_a" }] });
  const state = async () => (await b.standing()).findings[0]!;
  b.answer({ find: "find_a", step: "asked" }, { find: "find_a", step: "given", choice: "accept", decision: "dec_1" });
  b.answer({ find: "find_a", step: "replaced", decision: "dec_1" }, { find: "find_a", step: "given", choice: "change", decision: "dec_2" });
  b.answer({ find: "find_a", step: "released", decision: "dec_1" });
  assert.equal((await state()).state, "waiting", "a release of the old answer releases nothing");
  b.answer({ find: "find_a", step: "asked" });
  assert.equal((await state()).state, "asked");
  b.answer({ find: "find_a", step: "dropped", why: "not needed" });
  assert.deepEqual([(await state()).state, (await state()).dropped, (await state()).rounds[0]!.dropped?.why], ["dropped", true, "not needed"]);
  b.add({ kind: "sent", items: [{ find: "find_a", round: 1, to: "fix", name: "Ben" }] });
  assert.deepEqual([(await state()).state, (await state()).dropped], ["changing", true]);
  b.add({ kind: "result", root: b.shop.root, items: [{ promise: TOTAL, said: "met", fixes: { find: "find_a", round: 1 } }] }, FIXER);
  await b.review(TOTAL, "differs", { still: ["find_a"] });
  assert.deepEqual([(await state()).round, (await state()).state], [2, "dropped"]);
});

test("a question reopened while somebody has the change is open again: a new round, and the old one keeps who had it", async () => {
  const b = new Book(["total"]);
  b.snapshot();
  await b.review(TOTAL, "differs", { found: [{ id: "find_a" }] });
  b.answer({ find: "find_a", step: "asked" }, { find: "find_a", step: "given", choice: "change", decision: "dec_1" }, { find: "find_a", step: "released", decision: "dec_1" });
  b.add({ kind: "sent", items: [{ find: "find_a", round: 1, to: "fix", name: "Ben" }] });
  b.answer({ find: "find_a", step: "asked" });
  const f = async () => (await b.standing()).findings[0]!;
  assert.deepEqual([(await f()).state, (await f()).round, (await f()).rounds[0]!.sent?.name], ["asked", 2, "Ben"]);
  b.add({ kind: "result", root: b.shop.root, items: [{ promise: TOTAL, said: "met", fixes: { find: "find_a", round: 1 } }] }, FIXER);
  assert.equal((await f()).state, "asked", "a late fix of the old round ends nothing in the new one");
});

test("of two differences on one promise a review settles one; still there with nothing mended changes nothing; a simple fix is one fixed before it was asked", async () => {
  const b = new Book(["total"]);
  b.snapshot();
  await b.review(TOTAL, "differs", { found: [{ id: "find_a" }, { id: "find_b" }, { id: "find_c", kind: "choice", home: undefined }] });
  b.add({ kind: "sent", items: [{ find: "find_a", round: 1, to: "fix", name: "Ben" }] });
  b.add({ kind: "result", root: b.shop.root, items: [{ promise: TOTAL, said: "partly", fixes: { find: "find_a", round: 1 } }] }, FIXER);
  assert.equal((await b.standing()).findings[0]!.state, "changing", "only met is a fix");
  b.add({ kind: "result", root: b.shop.root, items: [{ promise: TOTAL, said: "met", part: "the numbers", fixes: { find: "find_a", round: 1 } }] }, FIXER);
  await b.review(TOTAL, "differs", { settled: ["find_a"], still: ["find_b"] });
  const s = await b.standing();
  assert.deepEqual(s.findings.map((f) => [f.id, f.state, f.round, f.open, f.listed]), [["find_a", "settled-before", 1, false, false], ["find_b", "found", 1, true, true], ["find_c", "found", 1, false, false]]);
  assert.deepEqual([s.counts.open, s.subjects[0]!.open], [1, ["find_b"]]);
});

test("a review that doesn't count moves no round, and what it newly found is open all the same", async () => {
  const b = new Book(["total"]);
  b.snapshot();
  b.plan();
  await b.review(TOTAL, "differs", { found: [{ id: "find_a" }] });
  b.add({ kind: "sent", items: [{ find: "find_a", round: 1, to: "fix", name: "Ben" }] });
  b.add({ kind: "result", root: b.shop.root, items: [{ promise: TOTAL, said: "met", fixes: { find: "find_a", round: 1 } }] }, FIXER);
  await b.review(TOTAL, "matches", { given: false, settled: ["find_a"], by: FIXER });
  await b.review(TOTAL, "differs", { given: false, still: ["find_a"], found: [{ id: "find_b" }] });
  const s = await b.standing();
  assert.deepEqual(s.findings.map((f) => [f.id, f.state, f.round]), [["find_a", "changed", 1], ["find_b", "found", 1]]);
});

test("a worker's later result on a promise takes the place of all it said of it; its question lives on until that question ends", async () => {
  const b = new Book(["total", "tax"]);
  const said = async () => (await b.standing()).results.map((r) => [r.promise, r.said, r.part, r.by.name]);
  const asked = b.add({ kind: "result", root: b.shop.root, items: [{ promise: TOTAL, said: "stopped", question: "Which rate?", line: "A2" }, { promise: TAX, said: "met", part: "the box" }] }, FIXER);
  b.add({ kind: "result", root: b.shop.root, items: [{ promise: TOTAL, said: "met", part: "the words" }, { promise: TOTAL, said: "partly", part: "the numbers" }] }, FIXER);
  b.add({ kind: "result", root: b.shop.root, items: [{ promise: TOTAL, said: "not-met" }] }, REVIEWER);
  assert.deepEqual(await said(), [[TAX, "met", "the box", "Ben"], [TOTAL, "met", "the words", "Ben"], [TOTAL, "partly", "the numbers", "Ben"], [TOTAL, "not-met", undefined, "Ann"]]);
  b.add({ kind: "landed", root: b.shop.root, run: "r1", target: "main", commit: "c9", pins: {}, open: {} }, { role: "server" });
  assert.deepEqual((await b.standing()).questions.map((q) => [q.id, q.text, q.line]), [[`${asked}.0`, "Which rate?", "A2"]], "a later result and a landing end nothing");
  b.add({ kind: "ask-end", ask: `${asked}.0`, how: "answered" });
  assert.deepEqual((await b.standing()).questions, []);
});

test("differs and all it found settled since; with a choice left as it is, not", async () => {
  const b = new Book(["total", "tax"]);
  b.snapshot();
  b.plan();
  await b.review(TOTAL, "differs", { found: [{ id: "find_a" }] });
  await b.review(TAX, "differs", { found: [{ id: "find_b" }, { id: "find_c", kind: "choice", home: undefined }] });
  const accept = (find: string, d: string) => b.answer({ find, step: "asked" }, { find, step: "given", choice: "accept", decision: d }, { find, step: "released", decision: d });
  accept("find_a", "dec_1");
  accept("find_b", "dec_2");
  b.shop.record("total", { decisions: [{ id: "dec_1" }] });
  b.shop.record("tax", { decisions: [{ id: "dec_2" }] });
  const s = await b.standing(), at = (id: string) => s.subjects.find((x) => x.subject === id)!;
  assert.deepEqual([at(TOTAL).state, at(TOTAL).settledSince, at(TAX).settledSince], ["differs", true, undefined]);
});

test("a draft that is gone is known from its last snapshot; a checkout that is gone reads as changed in nothing", async () => {
  const b = new Book(["total"]);
  b.add({ kind: "snapshot", root: b.shop.root, list: b.held.list!, rows: rowsOf(b.held) });
  b.plan();
  await b.review(TOTAL, "matches");
  b.shop.removes();
  assert.equal((await b.states())[TOTAL], "matches");
  const gone = (await b.standing({ there: false })).subjects.find((s) => s.subject === TOTAL)!;
  assert.deepEqual([gone.state, gone.outdated, gone.reviews.length], ["never", undefined, 1]);
});

test("a mark counts until it is taken back; one that a promise changed under stays, as ended", async () => {
  const b = new Book(["total"]), revs = () => Object.fromEntries(b.held.promises.map((p) => [p.id, p.rev]));
  const mark = (id: string) => { const at = { kind: "mark" as const, id, root: b.shop.root, branch: "feat/x", commit: "c1", works: [b.shop.work] }; b.add({ ...at, step: "prepared", revs: revs(), counts: { matches: 1, differs: 0, unchecked: 0, open: 0 } }); return () => b.add({ ...at, step: "complete" }); };
  const first = mark("m1");
  assert.equal((await b.standing()).mark, undefined, "prepared alone is none");
  first();
  assert.deepEqual([(await b.standing()).mark?.counts?.matches, (await b.standing()).mark?.ended], [1, undefined]);
  b.shop.record("total", { decisions: [{ id: "dec_1" }] });
  assert.equal((await b.standing()).mark?.ended, undefined);
  b.shop.adds("tax", "The tax is shown.");
  assert.equal((await b.standing()).mark?.ended, "promise-changed", "a promise it never covered");
  mark("m2");
  b.add({ kind: "unmark", mark: "m2", why: "undone" });
  assert.equal((await b.standing()).mark?.id, "m1");
  mark("m3")();
  b.add({ kind: "unmark", mark: "m3", why: "taken-back" });
  assert.equal((await b.standing()).mark, undefined, "no earlier mark stands in for one that is taken back");
  const at = b.lines.at(-1)!.at;
  assert.deepEqual((await b.standing()).markTaken, { at });
  mark("m4");
  b.add({ kind: "unmark", mark: "m4", why: "undone" });
  assert.equal((await b.standing()).markTaken?.at, at, "one that never came to be changes nothing");
  mark("m1")();
  assert.deepEqual([(await b.standing()).mark?.id, (await b.standing()).markTaken], ["m1", undefined], "marked again, nothing is taken back");
  b.add({ kind: "unmark", mark: "m1", why: "new-commit" });
  assert.deepEqual([(await b.standing()).mark?.ended, (await b.standing()).markTaken], ["new-commit", undefined]);
  b.add({ kind: "unmark", mark: "m1", why: "taken-back" });
  const last = b.lines.at(-1)!.at;
  assert.deepEqual([(await b.standing()).mark, (await b.standing()).markTaken], [undefined, { at: last }]);
  b.shop.removes();
  assert.deepEqual((await b.standing()).markTaken, { at: last }, "also with the draft gone");
});

test("an agreed line's review goes by the line's text; a line that is replaced has no subject any more", async () => {
  const b = new Book(["total"], { lines: ["numbers", "words"] });
  b.plan();
  await b.review("A1", "matches");
  b.shop.list(["numbers, and the tax", "words"]);
  assert.equal((await b.states()).A1, "words");
  assert.equal(b.held.lines[0]!.rev, lineRev(b.held.lines[0]!.text));
  b.shop.put(`${b.shop.dir}/agreed.md`, '- A1. ~~You said (bbbb2222): "numbers"~~ (replaced by A2)\n- A2. You said (bbbb2222): "words".\n');
  assert.deepEqual(b.held.lines.map((l) => l.id), ["A2"]);
});

test("the state of one difference needs its record alone", () => {
  assert.equal(stateOf({ finding: { id: "f", kind: "differs", agreed: "", built: "", why: "" }, subject: "A1", root: "/", seq: 2, at: "", by: CHAT, decided: new Set(), rounds: [{ n: 1, began: { seq: 2, at: "" } }] }, fold([])), "found");
});
