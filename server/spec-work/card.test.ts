// The card of differences and the record: what each change of the card leaves there, and what a card may not do.
import { dropScratchAgentDir, scratchAgentDir } from "../testing/scratch-agent-dir";
import assert from "node:assert/strict";
import { appendFileSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";
import type { AlignDocument, AlignQuestion } from "../../pi-config/extensions/mode/align.ts";
import type { AnswerItem, LedgerCaller, LedgerLine, Standing } from "../../shared/spec-ledger";
import { holds } from "./held";
import { putCard, recordLanded, setSessions, standing } from "./index";
import { review } from "./tool";
import { store } from "./works";
import { differs, Hands, pid, Shop } from "./work.test.helper";

const shops: Shop[] = [], gone = new Set<string>();
after(() => { for (const s of shops) s.drop(); dropScratchAgentDir(); });
const TOTAL = pid("total");
let n = 0, decs = 0;
const dec = () => `dec_00000000-0000-4000-8000-${String(++decs).padStart(12, "0")}`;
const decision = (outcome: "accept" | "change", text = outcome === "accept" ? "Keep it" : "Change it") => ({ id: dec(), text, ask: "Fine?", basis: "stated" as const, recordedBy: "the chat", at: "2027-01-01T09:00:00Z", outcome });
async function card(...more: Parameters<typeof differs>[0][]) {
  const s = new Shop(["total"], { draft: `card-${++n}` }), id = `c${n}`, me: LedgerCaller = s.chat(id), chat = new Hands(me, review), reviewer = new Hands({ ...s.seat(`${id}-r`), chat: id }, review);
  shops.push(s);
  setSessions({ working: () => false, ended: () => false, gone: async (x) => gone.has(x), workerOf: (_, who) => (who === "ag_1" || who === "Ann" ? { session: `${id}-ann`, worker: "ag_1", name: "Ann" } : who === "ag_2" || who === "Rita" ? { session: `${id}-r`, worker: "ag_2", name: "Rita" } : { refused: `${who} is no worker of this chat: give its ag_NN.` }) });
  await chat.call({ op: "plan" });
  await reviewer.call({ op: "take" });
  const ids = await reviewer.reviews(TOTAL, { result: "differs", found: (more.length ? more : [{}]).map((m) => differs(m)) });
  await reviewer.all();
  const doc = { id: "al_1", title: "Places that differ", summary: "", findings: [], approach: [], rejected: [], phase: "open", next: { f: 0, a: 0, x: 0, q: ids.length }, rev: 1, createdAt: "2027-01-01T08:30:00Z", updatedAt: "", differences: { draft: s.draft },
    questions: ids.map((finding, i): AlignQuestion => ({ id: `q${i + 1}`, topic: "t", ask: "Fine?", recommendation: { choice: "Change it", why: "w" }, finding })) } as unknown as AlignDocument;
  const lines = (): LedgerLine[] => { const got = store.read(s.work); return got && "lines" in got ? [...got.lines] : []; };
  return {
    s, id, ids, doc, chat, reviewer, me, lines, left: [] as string[],
    /** One change of the card, as align makes it: with no question left open every answer is released, and what the record
     * answers is on the card. `of`: an older one the chat went back to. */
    async put(act: (d: AlignDocument) => void = () => {}, o: { as?: LedgerCaller; cards?: { card: string; made: string; title: string }[]; drops?: string[]; of?: AlignDocument } = {}) {
      const at = o.of ?? doc;
      act(at); at.rev++;
      if (at.questions.every((q) => q.decision || q.dropped)) release(at);
      const got = await putCard(o.as ?? me, { doc: at, cards: o.cards ?? [], ...(o.drops ? { drops: o.drops } : {}) });
      if ("work" in got) { at.differences!.work = got.work; for (const q of at.questions) { const has = got.sent[q.id]; if (has && q.fix) Object.assign(q.fix, { to: has.to, worker: has.name }); } }
      return got;
    },
    steps: () => lines().flatMap((l) => (l.kind === "answer" ? l.items : [])) as AnswerItem[],
    now: async () => (await standing({ root: s.root, draft: s.draft, work: s.work }, { needed: true })) as Standing,
    state: async (i = 0) => { const f = (await standing({ root: s.root, draft: s.draft, work: s.work }, { needed: true }) as Standing).findings.find((x) => x.id === ids[i])!; return `${f.state} ${f.round}`; },
    /** Fixed by whoever has it, and reviewed again. */
    async mended(settles: boolean, i = 0) {
      await new Hands({ ...s.worker(`${id}-ann`, { name: "Ann" }), chat: id }, review).call({ op: "result", results: [{ id: TOTAL, result: "met", fixes: ids[i]! }] });
      s.code("total", ++decs);
      await chat.call({ op: "again" });
      await reviewer.call({ op: "take" });
      await reviewer.reviews(TOTAL, settles ? { settled: [ids[i]!] } : { result: "differs", still: [ids[i]!] });
      await reviewer.all();
    },
  };
}
const Q = (d: AlignDocument, i = 0) => d.questions[i]!;
const answers = (outcome: "accept" | "change", i = 0) => (d: AlignDocument) => { Q(d, i).decision = decision(outcome); };
const release = (d: AlignDocument) => { d.differences!.released = d.questions.flatMap((q) => (q.decision?.id ? [q.decision.id] : [])); };
const reopen = (i = 0) => (d: AlignDocument) => { const q = Q(d, i); q.decisionHistory = [...(q.decisionHistory ?? []), q.decision!]; delete q.decision; delete q.fix; };
const sends = (i = 0, worker = "ag_1") => (d: AlignDocument) => { Q(d, i).fix = { decision: Q(d, i).decision!.id!, step: "sent", at: "", worker }; };
const refusal = (got: unknown, why: RegExp) => { assert.ok(got && typeof got === "object" && "refused" in got, JSON.stringify(got)); assert.match((got as { refused: string }).refused, why); };

test("asked, answered, released, given to a worker: each step once, whichever call brings it, and the same card again adds nothing", async () => {
  const w = await card({ line: "A1" }, {});
  const first = await w.put();
  assert.ok("work" in first && first.work === w.s.work);
  assert.deepEqual(first.findings[w.ids[0]!], { line: "A1", agreed: "Numbers too." });
  assert.equal(await w.state(), "asked 1");
  await w.put(answers("change"));
  assert.equal(await w.state(), "waiting 1");
  await w.put(release);
  assert.equal(await w.state(), "to-change 1");
  const got = await w.put(sends());
  assert.deepEqual("work" in got && [got.sent.q1!.to, got.sent.q1!.name, got.answers.q1!.released, got.answers.q2], [`${w.id}-ann`, "Ann", true, null]);
  assert.equal(await w.state(), "changing 1");
  const had = w.lines().length;
  await w.put();
  await w.put((d) => { Q(d).fix!.to = `${w.id}-ann`; Q(d).fix!.worker = "Ann, as she was called then"; });
  assert.equal(w.lines().length, had, "a fix the record named before isn't looked up again");
  await w.put(answers("accept", 1));
  assert.equal(await w.state(1), "accepted 1", "with no question left open every answer is released");
  assert.deepEqual(w.steps().map((s) => s.step), ["asked", "asked", "given", "released", "given", "released"]);
});

test("nothing is recorded where the card says something that can't be", async () => {
  const w = await card({}, { kind: "choice" });
  refusal(await w.put(), /q2 asks about .* a choice left to you/);
  assert.equal(w.steps().length, 0);
  w.doc.questions.pop();
  refusal(await w.put((d) => { d.questions.push({ ...Q(d), id: "q9", finding: "find_none" }); }), /no difference of this work/);
  w.doc.questions.pop();
  refusal(await w.put((d) => { d.questions.push({ ...Q(d), id: "q9" }); }), /the same difference/);
  w.doc.questions.pop();
  await w.put((d) => { answers("change")(d); release(d); });
  const had = w.lines().length;
  refusal(await w.put(sends(0, "Zoe")), /no worker of this chat/);
  assert.equal(w.lines().length, had);
  await w.put(sends(0, "me"));
  assert.equal((await w.now()).findings[0]!.rounds[0]!.sent!.to, w.id);
});

test("a change is given to nobody who reviews the work, by name or ag_NN; to another worker it is", async () => {
  const w = await card();
  await w.put((d) => { answers("change")(d); release(d); });
  const had = w.lines().length;
  for (const who of ["Rita", "ag_2"]) refusal(await w.put(sends(0, who)), /Rita reviews this work, so it can't have a change to make: give it to somebody else/);
  assert.deepEqual([w.lines().length, await w.state()], [had, "to-change 1"], "nothing of it is on record");
  await w.put(sends());
  assert.equal(await w.state(), "changing 1");
});

test("a second round on the same question: it still differs, is asked again, and is settled there; the first stays", async () => {
  const w = await card();
  await w.put((d) => { answers("change")(d); sends()(d); });
  await w.mended(false);
  assert.equal(await w.state(), "still 2");
  await w.put();
  assert.equal(await w.state(), "still 2", "the old answer is no answer to the new round");
  await w.put(reopen());
  assert.equal(await w.state(), "still 2");
  await w.put(answers("accept"));
  assert.equal(await w.state(), "accepted 2");
  const f = (await w.now()).findings[0]!;
  assert.deepEqual([f.rounds[0]!.answer?.choice, f.rounds[0]!.ended?.settled, f.rounds[1]!.answer?.choice], ["change", false, "accept"]);
});

test("an open question whose difference was settled meanwhile asks nothing new; reopened after it was settled, it does", async () => {
  const w = await card();
  await w.put((d) => { answers("change")(d); sends()(d); });
  await w.mended(true);
  const had = w.steps().length;
  await w.put();
  assert.deepEqual([w.steps().length, await w.state()], [had, "settled-changed 1"]);
  await w.put(reopen());
  assert.equal(await w.state(), "asked 2");
});

test("reopened and answered anew in one call, while a worker had the change: a round of its own", async () => {
  const w = await card();
  await w.put((d) => { answers("change")(d); sends()(d); });
  await w.put((d) => { reopen()(d); answers("accept")(d); });
  assert.equal(await w.state(), "accepted 2");
  assert.equal((await w.now()).findings[0]!.rounds[0]!.sent!.name, "Ann");
});

test("a chat that went back sends an older card: what that one lacks stays as it is; what it says itself is taken", async () => {
  const w = await card(), before = structuredClone(w.doc);
  await w.put();
  await w.put(answers("change"));
  await putCard(w.me, { doc: { ...before, rev: 2 } });
  assert.equal(await w.state(), "to-change 1", "a card that doesn't know the answer takes none back");
  const again = { ...structuredClone(before), rev: 3 };
  Q(again).decision = decision("accept");
  await w.put(() => {}, { of: again });
  assert.equal(await w.state(), "accepted 1");
  assert.deepEqual(w.steps().map((s) => s.step), ["asked", "given", "released", "replaced", "given", "released"]);
  await putCard(w.me, { doc: w.doc });
  assert.equal(await w.state(), "accepted 1", "an answer that was replaced doesn't come back");
});

test("gone back to before an answer was changed: nothing of the older answer is released or given to a worker, and the next question isn't held up", async () => {
  const w = await card({}, {});
  await w.put((d) => { answers("change")(d); release(d); });
  const before = structuredClone(w.doc), older = Q(before).decision!.id;
  await w.put(reopen());
  await w.put(answers("accept"));
  const held = w.lines().length, later = Q(w.doc).decision!.id;
  const got = await w.put(release, { of: before });
  assert.deepEqual("work" in got && [got.answers.q1!.decision, got.answers.q1!.released], [later, false], "what it is told is the record's");
  refusal(await w.put(sends(), { of: before }), /q1's change can't be given from here: the record of this work has the user's answer "Keep it", not released yet, which this card doesn't: the chat went back to before it\. That answer stands until the user gives another one here/);
  assert.equal(w.lines().length, held);
  delete Q(before).fix;
  // The last open question answered there: that one is released, the older answer isn't.
  await w.put(answers("change", 1), { of: before });
  assert.deepEqual([await w.state(), await w.state(1)], ["waiting 1", "to-change 1"]);
  await w.put(sends(1), { of: before });
  assert.equal(await w.state(1), "changing 1");
  // Answered again, then released and given, as ever.
  await w.put((d) => { reopen()(d); answers("change")(d); }, { of: before });
  await w.put(sends(), { of: before });
  assert.equal(await w.state(), "changing 1");
  assert.ok(!w.steps().some((s) => s.step === "released" && s.decision === older && s !== w.steps().find((x) => x.decision === older && x.step === "released")), "the older one was released once, when it stood");
});

test("gone back to before an answer: a question can't be dropped there; one that was dropped then and answered since stays answered", async () => {
  const w = await card();
  await w.put();
  const before = structuredClone(w.doc);
  await w.put((d) => { answers("change")(d); sends()(d); });
  refusal(await w.put((d) => { Q(d).dropped = { why: "not needed", at: "" }; }, { of: before, drops: ["q1"] }), /q1 can't be dropped from here: the record of this work has the user's answer "Change it", which this card doesn't/);
  assert.equal(await w.state(), "changing 1");
  await w.put(() => {}, { of: before });
  assert.equal(await w.state(), "changing 1", "another call on a card that had it dropped takes nothing back");
  await w.put((d) => { Q(d).decisionHistory = [Q(d).decision!]; delete Q(d).decision; delete Q(d).fix; Q(d).dropped = { why: "no", at: "" }; }, { drops: ["q1"] });
  assert.deepEqual([w.steps().at(-1)!.step, (await w.now()).findings[0]!.rounds[0]!.answer], ["dropped", undefined], "where the chat has the answer it can");
});

test("gone back to before a change went to another worker: that card gives it back to nobody; a new fix moves it", async () => {
  const w = await card();
  await w.put((d) => { answers("change")(d); sends(0, "me")(d); });
  const before = structuredClone(w.doc);
  await w.put(sends());
  const held = w.lines().length, has = async () => (await w.now()).findings[0]!.rounds[0]!.sent!.name;
  await w.put(() => {}, { of: before });
  assert.deepEqual([w.lines().length, await has()], [held, "Ann"]);
  await w.put(sends(0, "me"), { of: before });
  assert.equal(await has(), "Chat");
});

test("a fix of an answer the next review has overtaken is refused, not left out in silence", async () => {
  const w = await card();
  await w.put((d) => { answers("change")(d); sends()(d); });
  await w.mended(false);
  refusal(await w.put(sends()), /q1's answer doesn't stand any more on the record of this work: reopen it and ask the user again first/);
});

test("a card reaches its own work's differences and those its draft or the draft's base lists, never another work's by its id", async () => {
  const w = await card({ line: "A1" }), b = new Shop(["ship"], { draft: `card-${n}-b` });
  shops.push(b);
  const mine = b.chat(w.id), ask = (who: LedgerCaller, draft: string) => putCard(who, { doc: { ...structuredClone(w.doc), id: "al_2", createdAt: "2027-01-01T11:00:00Z", differences: { draft } } });
  for (const who of [b.chat("nobody"), mine, { ...mine, roots: [b.root, w.s.root] }]) {
    await new Hands(who, review).call({ op: "plan", draft: b.draft });
    refusal(await ask(who, b.draft), /is no difference of this work/);
  }
  refusal(await putCard(b.chat("nobody"), { doc: { ...w.doc, differences: { draft: w.s.draft, work: w.s.work } } }), /There is no draft/);
  assert.equal(w.steps().length, 0, "nothing on the other work's record");
  // A follow-up begun from a spec that lists it, which doesn't change that promise yet.
  const f = new Shop(["total", "fee"], { root: w.s.root, draft: `card-${n}-f` }), t = f.words.get("total")!, rec = { code: ["src/total.ts"], openFindings: [w.ids[0]!] };
  Object.assign(t, { now: t.was, rec, recWas: rec });
  f.writes(); f.json();
  assert.ok("work" in await ask({ ...w.me, session: "another", chat: "another" }, f.draft));
  assert.equal(await w.state(), "asked 1");
});

test("one chat with a draft of the same name in two projects: the card is about the work whose differences it names, also one a follow-up only lists", async () => {
  const w = await card({}), b = new Shop(["ship"], { draft: w.s.draft }), c = new Shop(["ship"], { draft: `${w.s.draft}-next` });
  shops.push(b, c);
  const both = (x: Shop) => ({ ...w.me, roots: [b.root, x.root] }), ask = (x: Shop, more: object = {}) => putCard(both(x), { doc: { ...structuredClone(w.doc), differences: { draft: x.draft }, ...more } });
  // Nothing it names is of either: it says what the chat can do about it, which isn't naming a folder.
  refusal(await ask(w.s, { questions: [{ ...Q(w.doc), finding: "find_nowhere" }] }), /is in 2 folders, and the differences asked about don't tell which.*Ask about the differences of one piece of work/);
  const got = await ask(w.s);
  assert.equal("work" in got && got.work, w.s.work, JSON.stringify(got));
  assert.equal(await w.state(), "asked 1");
  // A follow-up that lists it, beside another project's draft of that name.
  const f = new Shop(["total", "fee"], { root: w.s.root, draft: c.draft }), t = f.words.get("total")!, rec = { code: ["src/total.ts"], openFindings: [w.ids[0]!] };
  Object.assign(t, { now: t.was, rec, recWas: rec });
  f.writes(); f.json();
  const next = await putCard({ ...w.me, roots: [c.root, f.root] }, { doc: { ...structuredClone(w.doc), id: "al_2", createdAt: "2027-01-01T12:00:00Z", differences: { draft: f.draft } } });
  assert.equal("work" in next && next.work, f.work, JSON.stringify(next));
});

test("the card of a landed work gives a change, made in a follow-up whose draft leaves that promise alone: the follow-up's journey is owed the look at it, and the card's work has how it ended", async () => {
  const w = await card(), a = w.ids[0]!;
  await w.chat.call({ op: "write_open" });
  await recordLanded(w.s.work, { root: w.s.root, run: "r1", target: "main", commit: "c", pins: Object.fromEntries(holds(w.s.root, w.s.draft)!.promises.map((p) => [p.id, p.pin!])), open: { [TOTAL]: [a] } });
  const s = new Shop(["total", "fee"], { root: w.s.root, draft: `${w.s.draft}-next` }), t = s.words.get("total")!, draft = s.draft;
  shops.push(s);
  Object.assign(t, { now: t.was, rec: { ...t.rec, openFindings: [a] }, recWas: { ...t.rec, openFindings: [a] } });
  s.writes(); s.json();
  const rita = new Hands({ ...s.seat(`${w.id}-r2`), chat: w.id }, review), owed = async () => ((await standing({ root: s.root, draft }, { needed: true })) as Standing).missing.map((m) => m.subject);
  await w.chat.call({ op: "plan", draft });
  await rita.all();
  await w.put(answers("change")); await w.put(release); await w.put(sends());
  assert.deepEqual([await w.state(), await owed()], ["changing 1", []]);
  await new Hands({ ...s.worker(`${w.id}-ann`, { name: "Ann" }), chat: w.id }, review).call({ op: "result", draft, results: [{ id: TOTAL, result: "met", fixes: a }] });
  assert.deepEqual([await w.state(), await owed()], ["changed 1", ["journey"]]);
  await rita.call({ op: "take" });
  await rita.reviews("journey", { settled: [a] });
  await w.chat.call({ op: "write_open", draft });
  assert.deepEqual([await w.state(), await owed()], ["settled-changed 1", []]);
});
test("a card from before differences were recorded takes its answers, also where its draft is gone or two projects have one of that name", async () => {
  const w = await card({}), b = new Shop(["ship"], { draft: w.s.draft }), g = new Shop(["total"], { draft: `${w.s.draft}-gone` });
  shops.push(b, g);
  g.removes();
  const old = (draft: string) => ({ ...structuredClone(w.doc), rev: 2, differences: { draft }, questions: w.doc.questions.map(({ finding: _, ...q }) => q) }) as AlignDocument;
  for (const [what, who, doc] of [["there", w.me, old(w.s.draft)], ["two projects", { ...w.me, roots: [w.s.root, b.root] }, old(w.s.draft)], ["gone", g.chat("old"), old(g.draft)]] as [string, LedgerCaller, AlignDocument][]) {
    answers("change")(doc);
    const got = await putCard(who, { doc });
    assert.ok("answers" in got && !got.answers.q1, `${what}: ${JSON.stringify(got)}`);
  }
  refusal(await putCard(w.me, { doc: { ...old("nowhere"), rev: 1 } }), /There is no draft nowhere/);
});

test("a question dropped asks at once; opened again, or asked anew by another, it is asked", async () => {
  const w = await card();
  await w.put();
  await w.put((d) => { Q(d).dropped = { why: "not needed", at: "" }; });
  assert.deepEqual([await w.state(), (await w.now()).findings[0]!.dropped], ["dropped 1", true]);
  await w.put((d) => { delete Q(d).dropped; });
  assert.deepEqual([await w.state(), (await w.now()).findings[0]!.dropped], ["asked 1", undefined]);
  await w.put((d) => { Q(d).dropped = { why: "asked better", at: "" }; d.questions.push({ ...Q(d), id: "q2", dropped: undefined }); });
  assert.equal(await w.state(), "asked 1");
  await w.put();
  assert.equal(w.steps().length, 3, "and it isn't dropped again by the old question");
});

test("an open question pointed at another difference: the one it left is no longer asked about, unless another question asks it; pointed back, it is", async () => {
  const w = await card({}, {}, {});
  w.doc.questions.pop();
  await w.put();
  const points = (i: number, to: number) => w.put((d) => { const q = Q(d, i); w.left = [q.finding!]; q.finding = w.ids[to]!; }, { get drops() { return w.left; } });
  await points(0, 2);
  assert.deepEqual([await w.state(0), await w.state(1), await w.state(2)], ["dropped 1", "asked 1", "asked 1"]);
  const had = w.steps().length;
  await w.put(() => {}, { drops: w.left });
  assert.equal(w.steps().length, had, "once");
  await points(0, 0);
  assert.deepEqual([await w.state(0), await w.state(2)], ["asked 1", "dropped 1"]);
  // The same call gives the difference it leaves a question of its own.
  await w.put((d) => { d.questions.push({ ...Q(d), id: "q4" }); Q(d).finding = w.ids[2]!; }, { drops: [w.ids[0]!] });
  assert.deepEqual([await w.state(0), await w.state(2)], ["asked 1", "asked 1"]);
  // A card the chat went back to lacks a question: that takes nothing back.
  await w.put((d) => { d.questions.splice(1, 1); });
  assert.equal(await w.state(1), "asked 1");
});

test("one card for a work: a second one of the chat's is refused while the first is there; another chat's until that chat is gone", async () => {
  const w = await card();
  await w.put();
  const second = { ...structuredClone(w.doc), id: "al_2", createdAt: "2027-01-01T10:00:00Z" }, had = w.lines().length;
  refusal(await putCard(w.me, { doc: second, cards: [{ card: "al_1", made: w.doc.createdAt, title: w.doc.title }] }), /al_1 "Places that differ" is this work's card/);
  assert.equal(w.lines().length, had);
  assert.ok("work" in await putCard(w.me, { doc: second }), "a history that was switched has no first card any more");
  const other = { ...w.s.chat("other") };
  refusal(await putCard(other, { doc: { ...second, id: "al_7" } }), /Another chat has/);
  gone.add(w.id);
  assert.ok("work" in await putCard(other, { doc: { ...second, id: "al_7" } }));
});

test("with alignments on the card is where the user answers: the ops for a reply are refused", async () => {
  const w = await card();
  await w.put();
  await assert.rejects(w.chat.call({ op: "shown", questions: [{ difference: w.ids[0]! }] }), /has a card of differences/);
  await w.put((d) => { answers("change")(d); });
  await assert.rejects(w.chat.call({ op: "sent", differences: [w.ids[0]!], to: "ag_1" }), /align's fix/);
});

test("a card whose worktree is gone still records on its work", async () => {
  const w = await card();
  await w.put();
  w.s.drop();
  assert.ok("work" in await w.put((d) => { answers("accept")(d); }));
  assert.equal(await w.state(), "accepted 1");
});

test("a record that can't take it says so, and refuses nothing of the card itself", async () => {
  const w = await card();
  await w.put();
  appendFileSync(join(scratchAgentDir, "sova/spec-work", `${w.s.work}.jsonl`), "{oops}\n");
  const got = await w.put(answers("change"));
  assert.ok("unrecorded" in got && /damaged/.test(got.unrecorded));
});
