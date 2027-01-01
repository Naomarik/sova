// What is recorded beside the reviews: results, questions, who has a fix, and with alignments off what the user was asked.
import { dropScratchAgentDir } from "../testing/scratch-agent-dir";
import assert from "node:assert/strict";
import { rmSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";
import type { HEntry } from "../../shared/harness";
import type { LedgerCaller, LedgerLine, ReviewCall, Standing } from "../../shared/spec-ledger";
import { setSessions, standing } from "./index";
import { review } from "./tool";
import { store } from "./works";
import { typedMessage } from "./acts";
import { fold } from "./fold";
import { differs, Hands, pid, Shop } from "./work.test.helper";

const shops: Shop[] = [];
after(() => { for (const s of shops) s.drop(); dropScratchAgentDir(); });
const user = (id: string): HEntry => ({ kind: "user", id, blocks: [] }) as unknown as HEntry, marker = (key: string, targetId: string): HEntry => ({ kind: "state", id: `m-${targetId}`, key, data: { targetId } }) as unknown as HEntry;
let talk: HEntry[] = [user("aaaa1111")], n = 0;
function shop(names: string[], o: ConstructorParameters<typeof Shop>[1] = {}) {
  const s = new Shop(names, { draft: `prices-${++n}`, ...o }), id = `c${n}`, as = (c: LedgerCaller) => new Hands({ ...c, chat: id }, (who: LedgerCaller, call: ReviewCall) => review(who, call, () => talk));
  shops.push(s);
  talk = [user("aaaa1111")];
  const people: Record<string, LedgerCaller> = { ann: s.worker(`${id}-ann`, { name: "Ann", worker: "ag_1" }), ben: s.worker(`${id}-ben`, { name: "Ben", worker: "ag_2" }) };
  setSessions({ working: () => false, ended: () => false, gone: () => false, workerOf: (chat, who) => { const p = Object.values(people).find((x) => x.worker === who || x.name === who); return p && chat === id ? { session: p.session, worker: p.worker!, name: p.name } : { refused: `${who} is no worker of this chat: give its ag_NN.` }; } });
  const now = async () => (await standing({ root: s.root, draft: s.draft }, { needed: true })) as Standing;
  return {
    s, now, id, chat: as(s.chat(id)), ann: as(people.ann!), ben: as(people.ben!), as, reviewer: as(s.seat(`${id}-r`)),
    lines: (): LedgerLine[] => { const got = store.read(s.work); return got && "lines" in got ? [...got.lines] : []; },
    /** One reviewed promise with these differences; the rest matches. */
    async found(...more: Parameters<typeof differs>[0][]) { const c = new Hands({ ...s.chat(id) }, review); await c.call({ op: "plan" }); await this.reviewer.call({ op: "take" }); const ids = await this.reviewer.reviews(TOTAL, { result: "differs", found: more.map((m) => differs(m)) }); await this.reviewer.all(); return ids; },
    state: async (find: string) => (await now()).findings.find((f) => f.id === find)?.state,
  };
}
const refused = (p: Promise<unknown>, why: RegExp) => assert.rejects(p, (e: Error) => { assert.match(e.message, why); assert.match(e.message, /Nothing was saved\.$/); return true; });
const TOTAL = pid("total"), TAX = pid("tax");

test("a builder's results: several in one call, a part never the whole, said again saved once, a later one in place of its earlier", async () => {
  const w = shop(["total", "tax"]);
  const call: ReviewCall = { op: "result", results: [{ id: TOTAL, result: "met", part: "the words" }, { id: TAX, result: "met" }] };
  const said = await w.ann.call(call), had = w.lines().length;
  assert.equal(await w.ann.call(call), said);
  assert.equal(w.lines().length, had);
  await w.ben.call({ op: "result", results: [{ id: TOTAL, result: "not-met" }] });
  await w.ann.call({ op: "result", results: [{ id: TAX, result: "partly" }] });
  assert.deepEqual((await w.now()).results.map((r) => [r.by.name, r.promise, r.said, r.part]), [["Ann", TOTAL, "met", "the words"], ["Ben", TOTAL, "not-met", undefined], ["Ann", TAX, "partly", undefined]]);
  const n = w.lines().length, again = await w.ann.call(call);
  assert.match(again, new RegExp(`newer since.*${TAX} partly.*again: true`, "s"), "a repeat never takes back what was said since");
  assert.deepEqual([w.lines().length, (await w.now()).results.find((r) => r.promise === TAX)!.said], [n, "partly"]);
  for (let i = 0; i < 2; i++) await w.ann.call({ ...call, again: true } as ReviewCall);
  assert.deepEqual([w.lines().length, (await w.now()).results.find((r) => r.promise === TAX)!.said], [n + 1, "met"], "said so, it is recorded anew, once");
  await refused(w.ann.call({ op: "result", results: [{ id: pid("nowhere"), result: "met" }] }), /doesn't change/);
  await refused(w.ann.call({ op: "result", results: [{ id: "A1", result: "met" }] }), /only stopped/);
  await refused(w.ann.call({ op: "result", results: [{ id: TOTAL, result: "stopped" }] }), /what you ask/);
});

test("a worker's question stays through everything but its answer or its own withdrawal; a successor may withdraw it, another worker not", async () => {
  const w = shop(["total", "tax"]), ask: ReviewCall = { op: "result", results: [{ id: "A1", result: "stopped", question: "Which rate?" }] };
  const id = /is (\d+\.0)\./.exec(await w.ann.call(ask))![1]!;
  assert.match(await w.ann.call(ask), new RegExp(id.replace(".", "\\.")), "asked again, the same one");
  await w.ben.call({ op: "result", results: [{ id: "A1", result: "stopped", question: "And the tax?" }] });
  await w.ann.call({ op: "result", results: [{ id: TAX, result: "met" }] });
  await w.ann.call({ op: "result", results: [{ id: TOTAL, result: "met" }] });
  const open = async () => (await w.now()).questions.map((q) => q.text);
  assert.deepEqual(await open(), ["Which rate?", "And the tax?"]);
  await refused(w.ben.call({ op: "withdraw", question: id }), /only who asked/);
  await refused(w.chat.call({ op: "question_answered", question: "99.0" }), /no question 99\.0/);
  await w.chat.call({ op: "question_answered", question: id });
  await w.chat.call({ op: "question_answered", question: id });
  assert.deepEqual([await open(), w.lines().filter((l) => l.kind === "ask-end").length], [["And the tax?"], 1]);
  const next = w.as({ ...w.ben.who, session: "ben-2", took: [w.ben.who.session] });
  await next.call({ op: "withdraw", question: (await w.now()).questions[0]!.id });
  assert.deepEqual(await open(), []);
  assert.match(await w.ann.call(ask), new RegExp(`Question ${id.replace(".", "\\.")} was answered.*again: true`, "s"));
  assert.deepEqual(await open(), [], "an answered question is never asked again by a repeat");
  await w.ann.call({ ...ask, again: true } as ReviewCall);
  assert.deepEqual(await open(), ["Which rate?"]);
});

test("a batch sent again after something else was said: one question, which its one answer ends, and nobody's promise the same", async () => {
  const w = shop(["total", "tax"]), batch: ReviewCall = { op: "result", results: [{ id: TOTAL, result: "stopped", question: "Which rate?" }, { id: TAX, result: "partly" }] };
  const id = /is (\d+\.0)\./.exec(await w.ann.call(batch))![1]!;
  await w.ann.call({ op: "result", results: [{ id: TAX, result: "met" }] });
  assert.match(await w.ann.call(batch), new RegExp(`${TAX} met`));
  assert.deepEqual((await w.now()).questions.map((q) => q.id), [id]);
  await w.chat.call({ op: "question_answered", question: id });
  await w.ann.call(batch);
  assert.deepEqual([(await w.now()).questions, (await w.now()).results.find((r) => r.promise === TAX)!.said], [[], "met"]);
  const why = { op: "nobody" as const, id: TOTAL, why: "Nobody knows the rate." }, lost = /question (\d+\.0)/.exec(await w.chat.call(why))![1]!;
  await w.chat.call({ op: "question_answered", question: lost });
  assert.match(await w.chat.call(why), new RegExp(`Question ${lost.replace(".", "\\.")} was answered`));
  assert.deepEqual((await w.now()).questions, []);
});

test("a stop that comes again in another call is told from a second question by the number it gives, never by its words", async () => {
  const w = shop(["total", "tax"]), stop = (question: string, id = TOTAL, more = {}) => ({ id, result: "stopped" as const, question, ...more }), met = { id: TAX, result: "met" as const };
  const ask = (...results: (ReturnType<typeof stop> | typeof met)[]): ReviewCall => ({ op: "result", results }), anew = (c: ReviewCall) => ({ ...c, again: true }) as ReviewCall;
  const asked = (said: string) => [...said.matchAll(/is (\d+\.\d+)\. It stays open/g)].map((m) => m[1]!), open = async () => (await w.now()).questions.map((q) => q.id), total = async () => (await w.now()).results.find((r) => r.promise === TOTAL)?.said;
  const [id] = asked(await w.ann.call(ask(stop("Which rate?")))), no = id!.replace(".", "\\.");
  // All it has so far, sent again with one more: in the same words or others, in any order, alone with a line of the list.
  const n = w.lines().length, both = new RegExp(`${TOTAL} before: question ${no} \\("Which rate\\?", open\\).*"${no}".*again: true`, "s");
  for (const c of [ask(stop("Which rate?"), met), ask(met, stop("Which rate?")), ask(stop("What is the rate, then?"))]) await refused(w.ann.call(c), both);
  assert.equal(w.lines().length, n);
  // By its number it is that one, and the promise reads stopped.
  await w.ann.call({ op: "result", results: [{ id: TOTAL, result: "met" }] });
  const again = ask(stop(id!), met), said = await w.ann.call(again);
  assert.deepEqual([asked(said), await open(), await total()], [[id], [id], "stopped"]);
  assert.equal(await w.ann.call(again), said, "and sent again");
  // A second question on the same promise, beside the first one.
  const more = ask(stop(id!), stop("And from which day?")), [, second] = asked(await w.ann.call(anew(more)));
  assert.deepEqual(await open(), [id, second]);
  await w.ann.call(anew(more));
  assert.deepEqual(await open(), [id, second], "that call again asks nothing more");
  // Another worker's own question on it is its own.
  const [bens] = asked(await w.ben.call(ask(stop("Which rate?"))));
  assert.deepEqual(await open(), [id, second, bens]);
  for (const q of [id!, second!, bens!]) await w.chat.call({ op: "question_answered", question: q });
  await refused(w.ann.call(ask(stop("Which rate?"), { ...met, result: "partly" } as never)), new RegExp(`question ${no} \\("Which rate\\?", answered\\), question ${second!.replace(".", "\\.")} `));
  assert.match(await w.ann.call(ask(stop(id!), { ...met, result: "partly" } as never)), new RegExp(`Question ${no}, about ${TOTAL}, was answered`));
  assert.deepEqual([await open(), await total()], [[], "stopped"]);
  const next = w.as({ ...w.ann.who, session: "ann-2", took: [w.ann.who.session] });
  await refused(next.call(ask(stop("Which rate?"))), /before: question/);
  // A number that is no question of this worker's on this.
  await refused(w.ann.call(ask(stop(bens!))), /is Ben's/);
  await refused(w.ann.call(ask(stop(id!, TAX))), new RegExp(`Question ${no} is about ${TOTAL}, not ${TAX}`));
  await refused(w.ann.call(ask(stop("99.0"))), /no question 99\.0/);
  // One on a line of the list, and one on a promise because of that line.
  const [line] = asked(await w.ann.call(ask(stop("May it round?", "A1"))));
  await refused(w.ann.call(ask(stop("May it round?", TAX, { line: "A1" }))), new RegExp(`question ${line!.replace(".", "\\.")} `));
  // Later work that took the name: the number of an earlier work's question is none of its own.
  w.s.removes();
  shops.push(new Shop(["total"], { root: w.s.root, draft: w.s.draft, work: `wk_later${n}-0001` }));
  for (const q of [id!, `${w.s.work}:${id}`]) await refused(w.ann.call(ask(stop(q))), new RegExp(`Question ${w.s.work}:${no} is of earlier work`));
});

test("a promise nobody can take is a question of the coordinator's, and of no plain worker's", async () => {
  const w = shop(["total"]), lead = w.as({ ...w.ann.who, coordinator: true }), call: ReviewCall = { op: "nobody", id: TOTAL, why: "Nobody here knows it." };
  await refused(w.ann.call(call), /can't use nobody/);
  await lead.call(call);
  await lead.call(call);
  assert.deepEqual((await w.now()).questions.map((q) => [q.kind, q.promise, q.text]), [["nobody", TOTAL, "Nobody here knows it."]]);
});

test("one open question that nobody can take a promise: another is refused with its number, whoever asks and in whatever words; once it is answered a new one can be asked", async () => {
  const w = shop(["total", "tax"]), lead = w.as({ ...w.ann.who, coordinator: true }), call = (why: string, id = TOTAL, more = {}) => ({ op: "nobody", id, why, ...more }) as ReviewCall;
  const open = async () => (await w.now()).questions.map((q) => [q.id, q.text]), one = (said: string) => /question (\d+\.0)/.exec(said)![1]!, no = (id: string) => id.replace(".", "\\.");
  const said = await lead.call(call("Nobody knows the rate.")), id = one(said), n = w.lines().length;
  // In other words, in the same by another, and meant as one more.
  for (const c of [() => lead.call(call("The rate is known to nobody.")), () => w.chat.call(call("Nobody knows the rate.")), () => w.chat.call(call("No one here has the table.", TOTAL, { again: true }))])
    await refused(c(), new RegExp(`question ${no(id)} from Ann already asks .*${TOTAL}.*"Nobody knows the rate\\.".*until the user answers`));
  assert.equal(await lead.call(call("Nobody knows the rate.")), said, "the very same call again answers as it did");
  assert.deepEqual([w.lines().length, await open()], [n, [[id, "Nobody knows the rate."]]]);
  // Another promise has its own, and a worker's stop on this one is another thing.
  const tax = one(await w.chat.call(call("Nobody knows the rate.", TAX)));
  await w.ben.call({ op: "result", results: [{ id: TOTAL, result: "stopped", question: "Which rate?" }] });
  assert.equal((await open()).length, 3);
  await w.chat.call({ op: "question_answered", question: id });
  assert.match(await lead.call(call("Nobody knows the rate.")), new RegExp(`Question ${no(id)} was answered.*again: true`, "s"), "a repeat asks an answered one no second time");
  const next = one(await w.chat.call(call("The new one left.")));
  assert.deepEqual((await open()).map(([q]) => q).filter((q) => q === next || q === tax).length, 2);
  await refused(lead.call(call("Nobody knows the rate.", TOTAL, { again: true })), new RegExp(`question ${no(next)} `));
  await w.chat.call({ op: "question_answered", question: next });
  assert.notEqual(one(await lead.call(call("Nobody knows the rate.", TOTAL, { again: true }))), next);
});

test("a fix is recorded by who has it, the chat for one it makes itself, and by nobody else", async () => {
  const w = shop(["total"]), [a, b] = await w.found({}, {}), fix = (id: string): ReviewCall => ({ op: "result", results: [{ id: TOTAL, result: "met", part: "the numbers", fixes: id }] });
  await refused(w.ann.call(fix(a!)), /wasn't given to anyone/);
  await refused(w.chat.call({ op: "sent", differences: [a!], to: "Zoe" }), /no worker of this chat/);
  await w.chat.call({ op: "sent", differences: [a!], to: "ag_1" });
  const had = w.lines().length;
  await w.chat.call({ op: "sent", differences: [a!], to: "Ann" });
  assert.equal(w.lines().length, had);
  await refused(w.ben.call(fix(a!)), /was given to Ann, not to you/);
  assert.equal(await w.state(a!), "changing");
  await w.as({ ...w.ben.who, session: "ann-2", took: [w.ann.who.session] }).call(fix(a!));
  assert.equal(await w.state(a!), "changed");
  await w.chat.call({ op: "sent", differences: [b!], to: "me" });
  await w.chat.call(fix(b!));
  assert.equal(await w.state(b!), "changed");
  // Said again nothing is added; given out anew, the same words are a fix of their own.
  const n = w.lines().length;
  await w.chat.call(fix(b!));
  assert.equal(w.lines().length, n);
  await w.chat.call({ op: "sent", differences: [b!], to: "me" });
  assert.equal(await w.state(b!), "changing");
  await w.chat.call(fix(b!));
  assert.equal(await w.state(b!), "changed");
});

test("with alignments off: put to the user, answered, released, each once; an accept waits for its decision on the record", async () => {
  const w = shop(["total"]), [a, b] = await w.found({ line: "A1" }, {});
  await w.chat.call({ op: "shown", questions: [{ difference: a! }, { difference: b! }] });
  await w.chat.call({ op: "shown", questions: [{ difference: a! }] });
  assert.deepEqual([await w.state(a!), await w.state(b!), w.lines().filter((l) => l.kind === "answer").length], ["asked", "asked", 1]);
  const answers = [{ difference: a!, choice: "accept" as const, text: "Fine, it's enough" }, { difference: b!, choice: "change" as const, text: "Numbers too" }];
  const wait = await w.chat.call({ op: "answer", answers });
  assert.match(wait, /waits until the user says go ahead/);
  assert.doesNotMatch(wait, /dec_|write_open/);
  assert.deepEqual([await w.state(a!), await w.state(b!)], ["waiting", "waiting"]);
  await refused(w.chat.call({ op: "sent", differences: [b!], to: "ag_1" }), /isn't released yet/);
  const free = answers.map((x) => ({ ...x, released: true })), said = await w.chat.call({ op: "answer", answers: free }), had = w.lines().length;
  assert.equal(await w.chat.call({ op: "answer", answers: free }), said, "with the same decision, word for word");
  assert.equal(w.lines().length, had);
  assert.deepEqual([await w.state(a!), await w.state(b!)], ["accepted", "to-change"]);
  assert.match(said, /decision 'prices-\d+' --id '§shop\/total' --from-align '\{"spec":"§shop\/total".*"statement":"Keep what was built\.","ask":"Is what was built here fine\?"/);
  assert.doesNotMatch(said, /enough|Numbers|Words only/, "neither the user's words nor the reviewer's are in what gets published");
  assert.equal(said.match(/dec_[0-9a-f-]{36}/g)!.length, 1);
  assert.match(said, /accepted\. First record it on the promise, as it is here, then call write_open for prices-\d+\. Do both before the branch is next marked done\.\nnode /);
  assert.equal(said.match(/write_open/g)!.length, 1, "the one to be changed has no decision to record");
  await refused(w.chat.call({ op: "sent", differences: [a!], to: "ag_1" }), /nothing to change/);
  w.s.record("total", { decisions: [{ id: /dec_[0-9a-f-]{36}/.exec(said)![0] }] });
  assert.equal(await w.state(a!), "settled-accepted");
  await refused(w.chat.call({ op: "answer", answers: [{ difference: a!, choice: "change", text: "No" }] }), /is settled: accepted. To ask again/);
});

test("the question goes into the spec as the chat put it to the user, and never one with somebody's words, an id or a path in it", async () => {
  const w = shop(["total"]), [a] = await w.found({}), ask = (q: string) => w.chat.call({ op: "shown", questions: [{ difference: a!, ask: q }] });
  for (const q of ['Is "words only" fine?', "Is “words only” fine?", "Is «words only» fine?", "Keep the total\nas it is?", "As in ~/notes?", `Is ${a} fine?`, "As al_7 said?",
    "Is 'words only' fine?", "Is ’words only’ fine?", "Is `words only` fine?", "'Words only', is that fine?", "Keep the customers' total?"]) await refused(ask(q), /published spec/);
  await refused(w.chat.call({ op: "shown", questions: [{ difference: a! }, { difference: a! }] }), /twice/);
  assert.equal(w.lines().some((l) => l.kind === "answer"), false, "nothing was saved");
  const say = async () => (await w.chat.call({ op: "answer", answers: [{ difference: a!, choice: "accept", text: "Fine", released: true }] })).match(/"ask":"([^"]*)"/)![1];
  await ask("Is the total in words alone fine?");
  await ask("Is the total in words alone fine?");
  await w.chat.call({ op: "shown", questions: [{ difference: a! }] });
  assert.equal(w.lines().filter((l) => l.kind === "answer").length, 1, "said again, it is on record already");
  await ask("Can the customer's total stay in words, or don’t they read it?");
  assert.equal(await say(), "Can the customer'\\''s total stay in words, or don’t they read it?", "an apostrophe inside a word is none");
});

test("another answer takes the place of the one before it, and the old one's release releases nothing", async () => {
  const w = shop(["total"]), [a] = await w.found({}), say = (choice: "accept" | "change", text: string, released = false) => w.chat.call({ op: "answer", answers: [{ difference: a!, choice, text, released }] });
  await say("accept", "Fine", true);
  assert.equal(await w.state(a!), "accepted");
  await say("change", "No, change it");
  const f = (await w.now()).findings[0]!;
  assert.deepEqual([f.state, f.round, f.rounds[0]!.answer?.text], ["waiting", 1, "No, change it"]);
  assert.deepEqual(w.lines().flatMap((l) => (l.kind === "answer" ? l.items.map((i) => i.step) : [])), ["asked", "given", "released", "replaced", "given"]);
});

test("an accepted difference on an area's heading needs no decision: its release settles it", async () => {
  const w = shop(["shop.total"], { lines: ["anything"] });
  await w.chat.call({ op: "plan" });
  await w.reviewer.call({ op: "take" });
  await w.reviewer.reviews(pid("shop.total"));
  const [a] = await w.reviewer.reviews("A1", { result: "differs", found: [differs()] });
  assert.equal((await w.now()).findings[0]!.home, "§shop/shop");
  assert.match(await w.chat.call({ op: "answer", answers: [{ difference: a!, choice: "accept", text: "Fine", released: true }] }), /no decision is recorded/);
  assert.equal(await w.state(a!), "settled-accepted");
});

test("with alignments off and the landed work's draft cleaned away: asked, answered and given all the same; the decision waits for a follow-up's draft", async () => {
  const w = shop(["total", "tax"]), [a, b] = await w.found({ line: "A1" }, {}), say = (more: object = {}) => w.chat.call({ op: "answer", answers: [{ difference: a!, choice: "accept", text: "Keep it", released: true }], ...more });
  await w.chat.call({ op: "shown", questions: [{ difference: a!, ask: "Is one total enough?" }] });
  w.s.removes();
  await w.chat.call({ op: "shown", questions: [{ difference: b! }] });
  const kept = async (id: string) => ((await standing({ root: w.s.root, draft: w.s.draft, work: w.s.work }, { needed: true })) as Standing).findings.find((f) => f.id === id)!.state;
  const gone = await say();
  assert.match(gone, /accepted\. This work's draft is gone, so its decision has no place yet: begin a follow-up draft, then make this same call again with that draft's name, and you get the command that records it, with write_open to call after it\./);
  assert.equal(await say({ draft: w.s.draft }), gone, "named or not");
  assert.equal(await kept(a!), "accepted");
  await w.chat.call({ op: "answer", answers: [{ difference: b!, choice: "change", text: "Numbers", released: true }] });
  await w.chat.call({ op: "sent", differences: [b!], to: "ag_1" });
  assert.equal(await kept(b!), "changing");
  // Another chat can't, and a difference nobody has on record is none.
  const other = new Hands(w.s.chat("other"), (who, call) => review(who, call, () => talk));
  await refused(other.call({ op: "answer", answers: [{ difference: a!, choice: "change", text: "No" }] }), /There is no draft/);
  await refused(w.chat.call({ op: "shown", questions: [{ difference: "find_nowhere" }] }), /There is no draft/);
  // The follow-up begins from a spec that lists the one to change, and changes nothing of that promise yet: whoever has
  // it can record the fix before a word is reworded.
  const f = new Shop(["total", "fee"], { root: w.s.root, draft: `${w.s.draft}-next` }), t = f.words.get("total")!, rec = { code: ["src/total.ts"], openFindings: [b!] };
  shops.push(f);
  Object.assign(t, { now: t.was, rec, recWas: rec });
  f.writes(); f.json();
  await refused(other.call({ op: "answer", answers: [{ difference: a!, choice: "change", text: "No" }] }), /is no difference of/);
  assert.match(await say(), new RegExp(`then call write_open for ${f.draft}\\. Do both before the branch is next marked done\\.\nnode .* decision '${f.draft}' .*"ask":"Is one total enough\\?"`), "with no draft named, the one that is there, and the question as it was asked before the clean-up");
  assert.match(await w.ann.call({ op: "result", results: [{ id: TOTAL, result: "met", fixes: b! }] }), /Saved/);
  assert.equal(await kept(b!), "changed");
});

test("accepted under a draft that lacks its promise and doesn't list it: recorded, and it waits for a draft that has the promise", async () => {
  const w = shop(["total"]), [a] = await w.found({}), other = new Shop(["fee"], { root: w.s.root, draft: `${w.s.draft}-other` });
  shops.push(other);
  // Another draft's spec has no such promise: one from before it, or of another project.
  const lacks = () => { for (const side of ["base", "spec"]) for (const x of ["md", "json"]) rmSync(join(other.dir, side, `claims/shop/total.${x}`), { force: true }); };
  lacks();
  const say = (draft: string) => w.chat.call({ op: "answer", draft, answers: [{ difference: a!, choice: "accept", text: "Fine", released: true }] });
  const said = await say(other.draft);
  assert.doesNotMatch(said, /no decision is recorded/);
  assert.match(said, new RegExp(`${other.draft} doesn't have ${TOTAL}.*Make this same call again with ${w.s.draft},.*the command that records it, with write_open to call after it\\.`, "s"));
  assert.equal(await w.state(a!), "accepted", "no decision is on any promise yet");
  assert.equal(w.lines().some((l) => l.kind === "from"), false);
  const right = await say(w.s.draft);
  assert.match(right, new RegExp(`decision '${w.s.draft}' --id '${TOTAL}'`));
  w.s.record("total", { decisions: [{ id: /dec_[0-9a-f-]{36}/.exec(right)![0] }] });
  lacks();
  assert.equal(await w.state(a!), "settled-accepted");
});

test("an earlier work's question is ended by its number, its draft gone and its name used again; where two works have that number, it is named with its work", async () => {
  const ask = (q: string): ReviewCall => ({ op: "result", results: [{ id: TOTAL, result: "stopped", question: q }] }), idIn = (said: string) => /is (\d+\.0)\./.exec(said)![1]!;
  const w = shop(["total"]), id = idIn(await w.ann.call(ask("Which rate?"))), open = (s: Shop) => { const got = store.read(s.work); return got && "lines" in got ? [...fold(got.lines).questions].map((q) => q.text) : []; };
  w.s.removes();
  const f = new Shop(["total", "fee"], { root: w.s.root, draft: w.s.draft, work: `wk_again${n}-0001` });
  shops.push(f);
  const said = await w.ben.call(ask("Which fee?"));
  assert.match(said, new RegExp(`Your question about ${TOTAL} is ${f.work}:${id.replace(".", "\\.")}\\.`), "two works have that number, so it is given with its work");
  await refused(w.chat.call({ op: "question_answered", question: id }), new RegExp(`${id.replace(".", "\\.")} is a question of 2 works: make the call again with ${w.s.work}:${id} \\("Which rate\\?", open\\) or ${f.work}:${id}`));
  await refused(w.chat.call({ op: "question_answered", question: "99.0", draft: w.s.draft }), /no question 99\.0 here\. Open ones: wk_/);
  assert.match(await w.chat.call({ op: "question_answered", question: `${w.s.work}:${id}` }), new RegExp(`question ${w.s.work}:${id} is answered`));
  assert.deepEqual([open(w.s), open(f)], [[], ["Which fee?"]]);
  // The first call as it was made when there was one work: which of them it was, its number alone doesn't say.
  await refused(w.chat.call({ op: "question_answered", question: id }), new RegExp(`"Which rate\\?", answered\\) or .*"Which fee\\?", open\\)`));
  await refused(w.ben.call({ op: "withdraw", question: id }), /is a question of 2 works/);
  assert.deepEqual(open(f), ["Which fee?"], "nobody answered it");
  assert.match(await w.chat.call({ op: "status" }), new RegExp(`- ${f.work}:${id} from `));
  await w.chat.call({ op: "question_answered", question: `${f.work}:${id}` });
  assert.deepEqual(open(f), []);
  await refused(new Hands(w.s.chat("other"), review).call({ op: "question_answered", question: `${w.s.work}:${id}` }), /no question/);
});

test("two folders with one draft name and one number: a named root tells which question is meant", async () => {
  const ask = (q: string): ReviewCall => ({ op: "result", results: [{ id: TOTAL, result: "stopped", question: q }] }), w = shop(["total"]), other = new Shop(["total"], { draft: w.s.draft, work: `wk_other${n}-0001` });
  shops.push(other);
  const id = /is (\d+\.0)\./.exec(await w.ann.call(ask("Which rate?")))![1]!, both = new Hands({ ...w.chat.who, roots: [w.s.root, other.root] }, review), there = new Hands({ ...w.ann.who, roots: [other.root] }, review);
  await there.call(ask("Which fee?"));
  const open = (s: Shop) => { const got = store.read(s.work); return got && "lines" in got ? [...fold(got.lines).questions].map((q) => q.text) : []; };
  await refused(both.call({ op: "question_answered", question: id }), /is a question of 2 works/);
  for (let i = 0; i < 2; i++) await both.call({ op: "question_answered", question: id, root: other.root });
  assert.deepEqual([open(w.s), open(other)], [["Which rate?"], []]);
  await refused(both.call({ op: "question_answered", question: "99.0", root: other.root }), /no question 99\.0 here\.?/);
});

test("a choice left to the chat is never put to the user", async () => {
  const w = shop(["total"]), [a] = await w.found({ kind: "choice" });
  await refused(w.chat.call({ op: "shown", questions: [{ difference: a! }] }), /Choices made/);
  await refused(w.chat.call({ op: "answer", answers: [{ difference: a!, choice: "accept", text: "ok" }] }), /asks nothing/);
});

test("an answer rests on a message the user typed here, never on one that was sent into the chat", () => {
  const branch = [user("aaaa1111"), user("bbbb2222"), marker("sova-session-sent", "bbbb2222")];
  assert.ok("refused" in typedMessage(branch));
  assert.deepEqual(typedMessage(branch, "aaaa"), { id: "aaaa1111" });
  assert.ok("refused" in typedMessage(branch, "cccc"));
  assert.ok("refused" in typedMessage([]));
});

test("a reason is of the version it was given for, once; it is no review", async () => {
  const w = shop(["total"]), call: ReviewCall = { op: "intent", id: TOTAL, reason: "It was agreed.", draft: w.s.draft };
  await w.ann.call(call);
  await w.ann.call(call);
  await w.ann.call({ ...call, authored: true });
  w.s.says("total", "Other words.");
  await w.ann.call(call);
  const s = await w.now();
  assert.deepEqual(s.reasons.map((r) => [r.why, r.authored]), [["It was agreed.", undefined], ["It was agreed.", true], ["It was agreed.", undefined]]);
  assert.notEqual(s.reasons[0]!.pin, s.reasons[2]!.pin);
  assert.equal(s.subjects[0]!.state, "never");
  assert.match(await w.ann.call({ op: "intent", id: TOTAL, reason: "Why." }), /official promise/);
  // Sent again after another reason, it is no newer one unless that is meant.
  for (const at of [{ draft: w.s.draft }, {}]) {
    const one: ReviewCall = { op: "intent", id: TOTAL, reason: "First.", ...at }, reasons = async () => (at.draft ? (await w.now()).reasons : []).map((r) => r.why).slice(-3);
    await w.ann.call(one);
    await w.ann.call({ ...one, reason: "Second." });
    assert.match(await w.ann.call(one), /nothing was added[^]*newer since, which stands: "Second\."[^]*again: true/);
    if (at.draft) assert.deepEqual(await reasons(), ["It was agreed.", "First.", "Second."]);
    assert.match(await w.ann.call({ ...one, again: true }), /^Saved/);
    if (at.draft) assert.deepEqual(await reasons(), ["First.", "Second.", "First."]);
  }
});
