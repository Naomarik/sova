// Every difference has somebody who can end it, and what was mended is looked at again before the mark, wherever it was
// found and whatever became of the promise or the line since.
import { dropScratchAgentDir } from "../testing/scratch-agent-dir";
import assert from "node:assert/strict";
import { chmodSync, readFileSync, renameSync, rmSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";
import type { HEntry } from "../../shared/harness";
import type { LedgerCaller, ReviewCall, Standing } from "../../shared/spec-ledger";
import { listedDrafts } from "../../pi-config/extensions/spec/core/agreed.mjs";
import { draftSpecHash } from "../spec-drafts-state";
import { headingFor, holds } from "./held";
import { draftNeed } from "../spec-review-needed";
import { catchUp, endCheckOf, prepareMark, recordLanded, saveSnapshot, setSessions, standing } from "./index";
import { progressOf } from "../session-spec-record";
import { review } from "./tool";
import { store } from "./works";
import { differs, Hands, pid, Shop } from "./work.test.helper";

const shops: Shop[] = [];
after(() => { for (const s of shops) s.drop(); dropScratchAgentDir(); });
const TOTAL = pid("total"), TAX = pid("tax");
const tool = (c: LedgerCaller, call: ReviewCall) => review(c, call, () => [{ kind: "user", id: "aaaa1111", blocks: [] } as unknown as HEntry]);
let n = 0;
function shop(names: string[], o: ConstructorParameters<typeof Shop>[1] = {}) {
  const s = new Shop(names, { draft: `ends-${++n}`, ...o }), id = `c${n}`, chat = new Hands(s.chat(id), tool);
  shops.push(s);
  setSessions({ working: () => false, ended: () => false, gone: () => false, workerOf: (_, who) => ({ session: `${id}-${who}`, worker: "ag_01", name: who }) });
  const now = async () => (await standing({ root: s.root, draft: s.draft, work: s.work }, { needed: true })) as Standing;
  return {
    s, id, chat, now, lines: () => { const got = store.read(s.work); return got && "lines" in got ? got.lines : []; }, ann: new Hands({ ...s.seat(`${id}-ann`), name: "Ann", chat: id }, tool), ben: new Hands({ ...s.worker(`${id}-ben`), name: "Ben", chat: id }, tool),
    owed: async () => (await now()).missing.map((m) => m.subject),
    state: async (find: string) => (await now()).findings.find((f) => f.id === find)?.state,
    async mends(find: string, at: string) { await chat.call({ op: "sent", differences: [find], to: "ben" }); await this.ben.call({ op: "result", results: [{ id: at, result: "met", fixes: find }] }); },
  };
}

test("found on the journey and mended in code no promise lists: the journey is owed again, and its next review ends it", async () => {
  const w = shop(["total", "tax"]);
  await w.chat.call({ op: "plan" });
  await w.ann.call({ op: "take" });
  for (const s of [TOTAL, TAX, "A1", "A2"]) await w.ann.reviews(s);
  await w.ann.call({ op: "take" });
  const [a] = await w.ann.reviews("journey", { result: "differs", found: [differs()] });
  assert.deepEqual(await w.owed(), []);
  await w.mends(a!, TOTAL);
  assert.deepEqual(await w.owed(), ["journey"], "nobody has looked at the fix");
  assert.equal((await w.now()).counts.done, 4);
  await w.chat.call({ op: "again" });
  assert.match(await w.ann.call({ op: "take" }), new RegExp(a!));
  await w.ann.reviews("journey", { settled: [a!] });
  assert.deepEqual([await w.state(a!), await w.owed()], ["settled-before", []]);
});

test("settled once, asked again and mended again: the review that said settled doesn't speak for the new fix", async () => {
  const w = shop(["total"]);
  await w.chat.call({ op: "plan" });
  await w.ann.call({ op: "take" });
  await w.ann.reviews(TOTAL);
  const [a] = await w.ann.reviews("A1", { result: "differs", found: [differs()] });
  await w.ann.all();
  await w.mends(a!, TOTAL);
  await w.chat.call({ op: "again" });
  await w.ann.call({ op: "take" });
  await w.ann.reviews("A1", { settled: [a!] });
  await w.ann.all();
  await w.chat.call({ op: "shown", questions: [{ difference: a! }] });
  await w.chat.call({ op: "answer", answers: [{ difference: a!, choice: "change", text: "Not yet right", released: true }] });
  await w.mends(a!, TOTAL);
  assert.equal(await w.state(a!), "changed");
  assert.deepEqual(await w.owed(), ["A1"]);
});

test("the promise it was found on is no longer changed, or its line was replaced: the journey's reviewer is shown it and ends it", async () => {
  const w = shop(["box.total", "box.tax"]), BOX = pid("box.total"), REST = pid("box.tax");
  await w.chat.call({ op: "plan" });
  await w.ann.call({ op: "take" });
  const [a] = await w.ann.reviews(BOX, { result: "differs", found: [differs()] }), [b] = await w.ann.reviews("A1", { result: "differs", found: [differs()] });
  await w.ann.all();
  // Both are mended by taking the change back, and the user takes the line back.
  await w.mends(b!, BOX);
  w.s.says("box.total", w.s.words.get("box.total")!.was);
  await w.mends(a!, BOX);
  w.s.put(`${w.s.dir}/agreed.md`, 'Replies are message ids in chat 01a2b3c4-aaaa-7bbb-8ccc-000000000001.\n\n- ~~A1. You said (bbbb2222): "the box.total is in numbers too".~~\n- A2. You said (bbbb2222): "the box.tax is in numbers too".\n');
  assert.deepEqual((await w.now()).subjects.map((x) => x.subject), [REST, "A2", "journey"]);
  await w.chat.call({ op: "again" });
  assert.deepEqual(await w.owed(), ["journey"]);
  const given = await w.ann.call({ op: "take" });
  for (const x of [a!, b!]) assert.match(given, new RegExp(x));
  await w.ann.reviews("journey", { settled: [a!, b!] });
  assert.deepEqual([await w.state(a!), await w.state(b!), await w.owed()], ["settled-before", "settled-before", []]);
});

test("a fix is given to nobody who reviews the work", async () => {
  const w = shop(["total"]);
  await w.chat.call({ op: "plan" });
  await w.ann.call({ op: "take" });
  const [a] = await w.ann.reviews(TOTAL, { result: "differs", found: [differs()] });
  await assert.rejects(w.chat.call({ op: "sent", differences: [a!], to: "ann" }), /ann reviews this work/);
  assert.equal(await w.state(a!), "found");
});

test("a difference that an earlier work left on an area's heading is shown to the follow-up's journey, which can end it", async () => {
  const w = shop(["box.total"], { lines: ["the total is in numbers too", "it is quick"] }), HEAD = "\u00a7shop/box";
  await w.chat.call({ op: "plan" });
  await w.ann.call({ op: "take" });
  const [a] = await w.ann.reviews("A2", { result: "differs", found: [differs()] });
  assert.equal((await w.now()).findings[0]!.home, HEAD);
  const later = shop(["box.total"], { root: w.s.root });
  const at = `${later.s.dir}/spec/claims/shop/box.json`, rec = JSON.parse(readFileSync(at, "utf8"));
  later.s.put(at, JSON.stringify({ ...rec, [HEAD]: { ...rec[HEAD], openFindings: [a!] } }));
  const draft = later.s.draft;
  await later.chat.call({ op: "plan", draft });
  await later.ann.call({ op: "take" });
  for (const s of [pid("box.total"), "A1"]) await later.ann.reviews(s);
  await later.chat.call({ op: "sent", draft, differences: [a!], to: "ben" });
  await later.ben.call({ op: "result", draft, results: [{ id: pid("box.total"), result: "met", fixes: a! }] });
  assert.match(await later.ann.call({ op: "take" }), new RegExp(a!));
  await later.ann.reviews("journey", { settled: [a!] });
  assert.equal(await w.state(a!), "settled-before", "in the work it was found in");
});

test("what a stop kept from the other work's record is told at the next start, once", async () => {
  const w = shop(["total"]);
  await w.chat.call({ op: "plan" });
  await w.ann.call({ op: "take" });
  const [a] = await w.ann.reviews(TOTAL, { result: "differs", found: [differs()] }), later = shop(["total"], { root: w.s.root });
  later.s.record("total", { openFindings: [a!] });
  await later.chat.call({ op: "plan", draft: later.s.draft });
  // The follow-up's own record has the fix; the server stopped before the other was told.
  await store.locked([later.s.work], () => store.append(later.s.work, { kind: "result", root: w.s.root, items: [{ promise: TOTAL, said: "met", fixes: { find: a!, round: 1 } }] }, { role: "worker", session: "x", name: "Ben" }, { draft: "" }));
  assert.equal(await w.state(a!), "found");
  assert.equal(await catchUp(), 1);
  assert.equal(await w.state(a!), "changed");
  assert.equal(await catchUp(), 0);
});

test("accepted on a promise the work removes afterwards: no decision can go there, so the released answer settles it", async () => {
  const w = shop(["total", "tax"]);
  await w.chat.call({ op: "plan" });
  await w.ann.call({ op: "take" });
  const [a] = await w.ann.reviews(TOTAL, { result: "differs", found: [differs()] });
  await w.ann.all();
  await w.chat.call({ op: "shown", questions: [{ difference: a! }] });
  await w.chat.call({ op: "answer", answers: [{ difference: a!, choice: "accept", text: "Fine" }] });
  w.s.says("total", null);
  assert.match(await w.chat.call({ op: "answer", answers: [{ difference: a!, choice: "accept", text: "Fine", released: true }] }), /no decision is recorded/);
  assert.equal(await w.state(a!), "settled-accepted");
  w.s.removes();
  assert.equal(await w.state(a!), "settled-accepted", "and after the draft is gone");
});

test("an earlier work's difference mended here is owed a review here, whichever of the two records is the longer", async () => {
  const w = shop(["total"]);
  await w.chat.call({ op: "plan" });
  await w.ann.call({ op: "take" });
  const [a] = await w.ann.reviews(TOTAL, { result: "differs", found: [differs()] });
  const root = w.s.root, later = shop(["total"], { root, rec: { total: { openFindings: [a!] } } });
  later.s.record("total", { openFindings: [a!] });
  // The follow-up's record is the longer one by then.
  await later.chat.call({ op: "plan", draft: later.s.draft });
  for (let i = 0; i < 40; i++) await later.chat.call({ op: "intent", draft: later.s.draft, id: TOTAL, reason: `why ${i}` });
  await later.ann.call({ op: "take" });
  await later.ann.reviews(TOTAL, { result: "differs", still: [a!] });
  await later.ann.all();
  assert.deepEqual(await later.owed(), []);
  await later.chat.call({ op: "sent", draft: later.s.draft, differences: [a!], to: "ben" });
  await later.ben.call({ op: "result", draft: later.s.draft, results: [{ id: TOTAL, result: "met", fixes: a! }] });
  assert.deepEqual(await later.owed(), [TOTAL]);
});

test("landed while a worker has the change: its fix is taken with no draft named, also beside another landed draft", async () => {
  const w = shop(["total"]), land = (s: Shop) => { const at = join(s.dir, "draft.json"), d = JSON.parse(readFileSync(at, "utf8")); s.put(at, JSON.stringify({ ...d, landed: { hash: draftSpecHash(join(s.root, ".sova/spec/drafts"), s.draft), commit: "c1" } })); };
  await w.chat.call({ op: "plan" });
  await w.ann.call({ op: "take" });
  const [a] = await w.ann.reviews(TOTAL, { result: "differs", found: [differs()] }), fix: ReviewCall = { op: "result", results: [{ id: TOTAL, result: "met", fixes: a! }] };
  await w.chat.call({ op: "sent", differences: [a!], to: "ben" });
  land(w.s);
  assert.deepEqual(listedDrafts(w.s.root), [], "it landed as it is");
  await w.ben.call(fix);
  assert.equal(await w.state(a!), "changed");
  const other = shop(["total"], { root: w.s.root });
  await w.chat.call({ op: "plan", draft: other.s.draft });
  land(other.s);
  await w.ben.call(fix);
  await assert.rejects(w.ben.call({ op: "result", results: [{ id: TOTAL, result: "met" }] }), (e: Error) => e.message.includes("Name the draft") && e.message.includes(w.s.draft) && e.message.includes(other.s.draft));
});

/** A work that landed with one difference open, and a second draft beside it that lists it. */
async function followed() {
  const w = shop(["total"]);
  await w.chat.call({ op: "plan" });
  await w.ann.call({ op: "take" });
  const [a] = await w.ann.reviews(TOTAL, { result: "differs", found: [differs()] });
  await w.ann.all();
  const later = shop(["total"], { root: w.s.root }), draft = later.s.draft;
  // The first work landed with it open, so the promise the follow-up began from lists it.
  later.s.words.get("total")!.recWas = { code: ["src/total.ts"], openFindings: [a!] };
  later.s.record("total", { openFindings: [a!] });
  later.s.json();
  await later.chat.call({ op: "plan", draft });
  return { w, a: a!, later, draft };
}

test("the draft is gone after its landing: another work's difference it landed with is still known, one nobody has on record is not", async () => {
  const { w, a, later } = await followed(), far = "find_00000000-0000-4000-8000-000000000009";
  await later.ann.all();
  const was = await later.now(), of = (s: Standing) => [s.findings.map((f) => [f.id, f.state, f.work]), s.subjects.find((x) => x.subject === TOTAL)!.open, s.counts.open];
  assert.deepEqual(of(was), [[[a, "found", w.s.work]], [a], 0], "the promise tells of it; the mark counts this work's own");
  await recordLanded(later.s.work, { root: later.s.root, run: "r1", target: "main", commit: "c", pins: {}, open: { [TOTAL]: [a, far] } });
  later.s.removes();
  assert.deepEqual(of(await later.now()), of(was));
  later.s.drop();
  assert.deepEqual(of(await later.now()), of(was), "nor does it need the folder");
});

test("mended in a follow-up: the work it was found in owes no review for that, before the follow-up's review or after", async () => {
  const { w, a, later, draft } = await followed(), { counts } = await w.now();
  await later.ann.all();
  await later.chat.call({ op: "sent", draft, differences: [a], to: "ben" });
  await later.ben.call({ op: "result", draft, results: [{ id: TOTAL, result: "met", fixes: a }] });
  assert.deepEqual(await later.owed(), [TOTAL]);
  assert.equal(await w.state(a), "changed");
  assert.deepEqual((await w.now()).counts, counts);
  await later.chat.call({ op: "again", draft });
  await later.ann.call({ op: "take" });
  await later.ann.reviews(TOTAL, { settled: [a] });
  assert.deepEqual([await w.state(a), (await w.now()).counts], ["settled-before", { ...counts, open: 0, settled: true }]);
});

test("an earlier work's difference found by mistake in a follow-up: what still names it there is owed again, and the work it was found in owes nothing", async () => {
  for (const on of [["total"], ["total", "tax"]]) {
    const w = shop(["total", "tax"]);
    await w.chat.call({ op: "plan" });
    await w.ann.call({ op: "take" });
    const [a] = await w.ann.reviews(TOTAL, { result: "differs", found: [differs()] });
    await w.ann.all();
    await recordLanded(w.s.work, { root: w.s.root, run: "r1", target: "main", commit: "c", pins: {}, open: Object.fromEntries(on.map((x) => [pid(x), [a!]])) });
    // The spec the follow-up begins from lists it, on one record or on two.
    const later = shop(["total", "tax"], { root: w.s.root }), draft = later.s.draft, eve = new Hands({ ...later.s.seat(`${later.id}-eve`), name: "Eve", chat: later.id }, tool);
    for (const x of on) { later.s.words.get(x)!.recWas = { code: [`src/${x}.ts`], openFindings: [a!] }; later.s.record(x, { openFindings: [a!] }); }
    later.s.json();
    await later.chat.call({ op: "plan", draft });
    await later.ann.call({ op: "take" });
    for (const x of ["total", "tax"]) await later.ann.reviews(pid(x), on.includes(x) ? { result: "differs", still: [a!] } : {});
    await later.ann.all();
    assert.deepEqual(await later.owed(), []);
    const { missing } = await w.now();
    await later.chat.call({ op: "second_look", draft, difference: a! });
    await eve.call({ op: "take" });
    await eve.reviews(TOTAL, { mistaken: [{ difference: a!, why: "It is there." }] });
    assert.deepEqual([await later.state(a!), await w.state(a!)], ["settled-mistake", "settled-mistake"]);
    assert.deepEqual(await later.owed(), [...on.slice(1).map(pid), "journey"], `listed on ${on.length}`);
    assert.deepEqual((await w.now()).missing, missing, "another work's review asks none of the first work");
    if (on.length === 1) continue;
    await later.chat.call({ op: "release", draft, reviewer: "Eve" });
    await later.chat.call({ op: "again", draft });
    assert.match((await later.ann.call({ op: "take" })).split("\n\n")[0]!, new RegExp(`- ${TAX}`));
    await later.ann.reviews(TAX);
    await later.ann.all();
    assert.deepEqual(await later.owed(), []);
  }
});

test("no promise covers the line and the area has no heading: the one to add is named, no promise gets the difference, and once added it is reviewed and has it", async () => {
  const w = shop(["total", "tax"], { lines: ["the total is in numbers too", "it is quick"] }), HEAD = "\u00a7shop/shop";
  await w.chat.call({ op: "plan" });
  await w.ann.call({ op: "take" });
  const v = await w.ann.begin("A2"), said = await w.ann.report(v, { result: "differs", found: [differs()] }), a = /find_[\w-]+/.exec(said)![0];
  assert.match(said, new RegExp(`${HEAD} .*has to be added to the draft`));
  const it = async () => (await w.now()).findings.find((f) => f.id === a)!;
  assert.deepEqual([(await it()).home, (await it()).noHeading, (await it()).undecided, (await it()).open], [HEAD, true, true, true]);
  assert.deepEqual((await w.now()).subjects.map((x) => [x.subject, x.open]), [[TAX, []], [TOTAL, []], ["A1", []], ["A2", [a]], ["journey", []]], "no promise has it");
  await w.ann.all();
  await assert.rejects(w.chat.call({ op: "again" }), new RegExp(`Nothing that was reviewed has changed.*Add ${HEAD} to the draft`, "s"));
  w.s.adds("shop", "");
  w.s.put(`${w.s.dir}/spec/claims/shop/shop.md`, `# ${HEAD} \u2014 The shop\n`);
  w.s.put(`${w.s.dir}/spec/claims/shop/shop.json`, JSON.stringify({ [HEAD]: { kind: "behavior", code: [] } }));
  assert.equal((await it()).noHeading, undefined);
  assert.doesNotMatch(await w.chat.call({ op: "again" }), /Add /);
  const given = await w.ann.call({ op: "take" });
  assert.match(given, new RegExp(`- ${HEAD} \\(new\\)`));
  assert.match(given, new RegExp(a), "its reviewer is shown it");
});

test("which heading: that of the area most of the work is in, one there is before one to add; for a promise that goes, its own first", () => {
  const of = (w: ReturnType<typeof shop>, id?: string) => headingFor(holds(w.s.root, w.s.draft)!, id);
  assert.deepEqual(of(shop(["box.a", "box.b", "bag.c"])), { id: "\u00a7shop/box", there: true });
  assert.deepEqual(of(shop(["box.a", "bag.c", "bag.d"])), { id: "\u00a7shop/bag", there: true });
  const mixed = shop(["a", "b", "box.c"]);
  assert.deepEqual(of(mixed), { id: "\u00a7shop/box", there: true });
  assert.deepEqual(of(mixed, "\u00a7shop/a"), { id: "\u00a7shop/shop", there: false });
  assert.deepEqual(of(shop(["a", "b"])), { id: "\u00a7shop/shop", there: false });
  assert.deepEqual(of(shop(["box.a", "box"]), "\u00a7shop/box"), { id: "\u00a7shop/box", there: true }, "a heading is its own");
});

/** What the first work says of its difference now. */
const reads = async (w: { now(): Promise<Standing> }, a: string) => { const f = (await w.now()).findings.find((x) => x.id === a)!; return [f.state, f.open, f.unlanded]; };
const DEC = "dec_00000000-0000-4000-8000-000000000001";
/** Its difference is accepted and released; the decision is on no record yet. */
async function accepted() {
  const it = await followed(), by = { role: "chat" as const, session: it.w.id, chat: it.w.id }, at = { find: it.a, round: 1, source: { from: "reply" as const, session: it.w.id } };
  await store.locked([it.w.s.work], () => store.append(it.w.s.work, { kind: "answer", items: [{ ...at, step: "asked" }, { ...at, step: "given", choice: "accept", decision: DEC, text: "Fine" }, { ...at, step: "released", decision: DEC }] }, by, { draft: "" }));
  const touch = () => it.later.chat.call({ op: "intent", draft: it.draft, id: TOTAL, reason: `why ${Math.random()}` });
  return { ...it, touch, carries: async (on: boolean) => { it.later.s.record("total", { decisions: on ? [{ id: DEC }] : undefined }); await touch(); } };
}

test("left open on the area's heading by earlier work, its promise gone since or never one: the released answer alone settles it, for good, and it comes off the next list", async () => {
  const HEAD = "\u00a7shop/prices";
  for (const gone of [true, false]) {
    const w = shop(["prices.total", "prices.tax"], { lines: ["it is quick"] }), on = gone ? pid("prices.total") : "A1";
    await w.chat.call({ op: "plan" });
    await w.ann.call({ op: "take" });
    const [a] = await w.ann.reviews(on, { result: "differs", found: [differs()] });
    await recordLanded(w.s.work, { root: w.s.root, run: "r1", target: "main", commit: "c", pins: {}, open: { [gone ? on : HEAD]: [a!] } });
    w.s.removes();
    // Later work, in a project whose spec has it on the heading and no such promise any more.
    const later = shop(["prices.tax"], { root: w.s.root }), file = "claims/shop/prices.json", { bodies } = later.s as unknown as { bodies: Record<string, string> };
    const listing = (at: string) => JSON.stringify({ ...JSON.parse(readFileSync(at, "utf8")) as object, [HEAD]: { kind: "behavior", code: [], openFindings: [a] } });
    bodies[file] = listing(join(later.s.dir, "base", file));
    for (const at of [`${later.s.dir}/base/${file}`, `.sova/spec/${file}`]) later.s.put(at, bodies[file]!);
    later.s.put(`${later.s.dir}/spec/${file}`, listing(join(later.s.dir, "spec", file)));
    later.s.json();
    const draft = later.s.draft;
    await later.chat.call({ op: "plan", draft });
    assert.deepEqual(await reads(later, a!), ["found", true, undefined]);
    const said = { op: "answer" as const, draft, answers: [{ difference: a!, choice: "accept" as const, text: "Fine" }] };
    await later.chat.call({ op: "shown", draft, questions: [{ difference: a! }] });
    await later.chat.call(said);
    assert.deepEqual((await reads(later, a!)).slice(1), [true, undefined], "not before it is released");
    assert.match(await later.chat.call({ ...said, answers: [{ ...said.answers[0]!, released: true }] }), /no decision is recorded/);
    for (const x of [later, w]) assert.deepEqual(await reads(x, a!), ["settled-accepted", false, undefined], `${on}, ${x === w ? "the first work" : "the later one"}`);
    assert.match(await later.chat.call({ op: "write_open", draft }), new RegExp(`${HEAD} \\(1 taken off\\)`));
    assert.ok(w.lines().filter((l) => l.kind === "from").length < 2, "told once");
    later.s.removes();
    assert.deepEqual(await reads(w, a!), ["settled-accepted", false, undefined], "the later draft thrown away: no decision of it was what settled this");
  }
});

test("accepted in a follow-up: settled while its draft has the decision, open again without it, and for good once the very version that has it landed", async () => {
  const { w, a, later, carries, touch } = await accepted();
  assert.deepEqual(await reads(w, a), ["accepted", true, undefined]);
  await carries(true);
  assert.deepEqual(await reads(w, a), ["settled-accepted", false, true], "and it says that it hasn't landed");
  assert.deepEqual(await reads(later, a), ["settled-accepted", false, undefined], "the follow-up itself has it");
  const third = shop(["total"], { root: w.s.root, rec: { total: { openFindings: [a] } } });
  await third.chat.call({ op: "plan", draft: third.s.draft });
  assert.deepEqual(await reads(third, a), ["settled-accepted", false, true]);
  await carries(false);
  for (const x of [w, later, third]) assert.deepEqual(await reads(x, a), ["accepted", true, undefined], "the decision was taken out again");
  await carries(true);
  assert.deepEqual(await reads(w, a), ["settled-accepted", false, true]);
  const kept = `${later.s.dir}-kept`;
  renameSync(later.s.dir, kept);
  assert.deepEqual(await reads(w, a), ["accepted", true, undefined], "thrown away");
  renameSync(kept, later.s.dir);
  assert.deepEqual(await reads(w, a), ["settled-accepted", false, true], "and there again");
  await touch();
  const lands = (run: string, pin: string) => recordLanded(later.s.work, { root: w.s.root, run, target: "main", commit: "c", pins: { [TOTAL]: pin }, open: { [TOTAL]: [] } }), pin = () => holds(later.s.root, later.s.draft)!.promises.find((p) => p.id === TOTAL)!.pin!, decided = pin();
  await carries(false);
  const without = pin();
  await carries(true);
  // Told late: it landed before the decision was written.
  await lands("r0", without);
  assert.deepEqual(await reads(w, a), ["settled-accepted", false, true], "what landed hasn't the decision");
  await lands("r1", decided);
  assert.deepEqual(await reads(w, a), ["settled-accepted", false, undefined], "landed");
  later.s.removes();
  assert.deepEqual(await reads(w, a), ["settled-accepted", false, undefined], "for good");
});

/** Landed with a difference open on the total, and a second promise whose review read the total's code too. */
async function landedOpen(more: { on?: string } = {}) {
  // On the line, which no promise carries, it is kept on the area's heading.
  const { on = TOTAL } = more, line = on !== TOTAL, w = line ? shop(["box.total", "box.tax"], { bare: ["box"] }) : shop(["total", "tax"]);
  await w.chat.call({ op: "plan" });
  await w.ann.call({ op: "take" });
  const [a] = await w.ann.reviews(on, { result: "differs", found: [differs()] });
  if (!line) await w.ann.report(await w.ann.begin(TAX, { files: ["src/tax.ts", "src/total.ts"] }));
  await w.ann.all();
  const lists = () => w.chat.call({ op: "write_open" }), pins = () => Object.fromEntries(holds(w.s.root, w.s.draft)!.promises.map((p) => [p.id, p.pin!]));
  await lists();
  await recordLanded(w.s.work, { root: w.s.root, run: "r1", target: "main", commit: "c", pins: pins(), open: {} });
  return {
    ...w, a: a!, lists, asked: () => draftNeed(w.s.root, w.s.draft),
    /** What the next done mark says: nothing asked, given, or what it waits for. */
    async mark() {
      if (!await draftNeed(w.s.root, w.s.draft)) return "asks nothing";
      const got = await prepareMark({ root: w.s.root, branch: "b", commit: "c2", by: w.s.chat(w.id), drafts: [w.s.draft] });
      return "id" in got ? "given" : got.missing!.flatMap((m) => m.missing.map((x) => x.subject ?? x.why));
    },
    async change() {
      await w.chat.call({ op: "shown", questions: [{ difference: a! }] });
      await w.chat.call({ op: "answer", answers: [{ difference: a!, choice: "change", text: "Numbers too", released: true }] });
    },
    fixes: (fix: () => void = () => w.s.code("total", 2)) => { fix(); return w.ben.call({ op: "result", results: [{ id: line ? pid("box.total") : on, result: "met", fixes: a! }] }); },
  };
}
const refreshed = ({ s }: { s: Shop }) => { for (const w of s.words.values()) Object.assign(w, { was: w.now, recWas: w.rec }); s.writes(); s.json(); };

test("a change for a difference, made after the landing in code alone: what it stands on is owed, each other promise whose reviewed code it changed, and the journey; once they are reviewed the work rests again", async () => {
  const w = await landedOpen();
  assert.equal(await w.mark(), "asks nothing");
  w.s.code("tax", 2);
  assert.equal(await w.mark(), "asks nothing", "a later commit with no change on record");
  w.s.code("tax", 1);
  await w.change();
  assert.equal(await w.mark(), "asks nothing", "answered, and nobody has it");
  await w.chat.call({ op: "sent", differences: [w.a], to: "ben" });
  assert.deepEqual([await w.asked(), await w.mark()], [true, "given"], "given out and not made: the rules from before the landing, and nothing is owed by them");
  await w.fixes();
  assert.deepEqual(await w.mark(), [TAX, TOTAL, "journey"]);
  await w.chat.call({ op: "again" });
  await w.ann.call({ op: "take" });
  await w.ann.reviews(TOTAL, { settled: [w.a] });
  assert.deepEqual(await w.mark(), [TAX, "journey"], "that one settled, the rest of what it changed is still owed");
  await w.ann.all();
  assert.equal(await w.mark(), "asks nothing");
  w.s.code("total", 3);
  assert.equal(await w.mark(), "asks nothing", "other commits after it ask for nothing again");
});

test("the change made after a landing and a refresh: a landed promise that the draft no longer changes isn't owed, the journey is", async () => {
  const w = await landedOpen();
  refreshed(w);
  await w.change();
  await w.chat.call({ op: "sent", differences: [w.a], to: "ben" });
  await w.fixes();
  assert.deepEqual(await w.mark(), ["journey"]);
  await w.chat.call({ op: "again" });
  await w.ann.call({ op: "take" });
  await w.ann.reviews("journey", { settled: [w.a] });
  assert.equal(await w.mark(), "asks nothing");
  assert.equal(await w.state(w.a), "settled-changed");
});

test("a change of what an agreed line says, made after the landing: that line is owed; its answer changed to accepted instead, nothing is", async () => {
  for (const accepts of [false, true]) {
    const w = await landedOpen({ on: "A1" });
    await w.change();
    await w.chat.call({ op: "sent", differences: [w.a], to: "ben" });
    assert.equal(await w.asked(), true);
    if (accepts) await w.chat.call({ op: "answer", answers: [{ difference: w.a, choice: "accept", text: "Leave it", released: true }] });
    else {
      await w.fixes(() => {});
      assert.deepEqual(await w.mark(), ["A1"]);
      await w.chat.call({ op: "again" });
      await w.ann.call({ op: "take" });
      await w.ann.reviews("A1", { settled: [w.a] });
      assert.deepEqual(await w.mark(), ["journey"], "as before a landing it comes after what it rests on");
      await w.ann.all();
    }
    assert.equal(await w.mark(), "asks nothing");
  }
});

test("a change made after the landing, its answer changed to accepted afterwards: the code it changed is owed its review all the same; accepted while it was only given out, nothing is", async () => {
  for (const made of [true, false]) {
    const w = await landedOpen();
    await w.change();
    await w.chat.call({ op: "sent", differences: [w.a], to: "ben" });
    if (made) await w.fixes();
    await w.chat.call({ op: "answer", answers: [{ difference: w.a, choice: "accept", text: "Leave it", released: true }] });
    if (!made) { assert.equal(await w.mark(), "asks nothing"); continue; }
    assert.deepEqual(await w.mark(), [TAX, TOTAL, "journey"]);
    await w.chat.call({ op: "again" });
    await w.ann.call({ op: "take" });
    await w.ann.reviews(TOTAL, { settled: [w.a] });
    await w.ann.all();
    assert.equal(await w.mark(), "asks nothing", "and it can always be reviewed");
  }
});

test("a change given out after the landing for a difference that is then found by mistake: nothing is asked for once the look at it is whole", async () => {
  const w = await landedOpen();
  await w.chat.call({ op: "sent", differences: [w.a], to: "ben" });
  assert.equal(await w.asked(), true);
  await w.chat.call({ op: "second_look", difference: w.a });
  await w.ann.call({ op: "take" });
  await w.ann.reviews(TOTAL, { mistaken: [{ difference: w.a, why: "The numbers are there" }] });
  assert.equal(await w.state(w.a), "settled-mistake");
  assert.equal(await w.mark(), "asks nothing");
});

test("a difference of landed work mended in a follow-up's draft: owed once, there", async () => {
  const { w, a, later, draft } = await followed(), need = (x: typeof w) => draftNeed(x.s.root, x.s.draft);
  await recordLanded(w.s.work, { root: w.s.root, run: "r1", target: "main", commit: "c", pins: Object.fromEntries(holds(w.s.root, w.s.draft)!.promises.map((p) => [p.id, p.pin!])), open: { [TOTAL]: [a] } });
  await later.ann.all();
  await later.chat.call({ op: "sent", draft, differences: [a], to: "ben" });
  w.s.code("total", 2);
  await later.ben.call({ op: "result", draft, results: [{ id: TOTAL, result: "met", fixes: a }] });
  assert.deepEqual([await need(w), await need(later)], [false, true]);
  assert.deepEqual(await later.owed(), [TOTAL, "journey"]);
});

/** A work that landed with a difference open, on a promise, from an agreed line or on its area's heading; and a follow-up with a
 * draft of its own that changes another promise and lists that difference as the spec has it. */
async function besides(on: "a promise" | "an agreed line" | "a heading", gone = false, o: { elsewhere?: boolean; bare?: boolean } = {}) {
  const at = on === "a heading" ? "box.total" : "total", w = shop([at], { lines: ["it is in numbers too", "it is quick"] });
  await w.chat.call({ op: "plan" });
  await w.ann.call({ op: "take" });
  const [a] = await w.ann.reviews(on === "a promise" ? pid(at) : "A2", { result: "differs", found: [differs(on === "an agreed line" ? { about: pid(at) } : {})] }) as [string];
  await w.ann.all();
  const home = (await w.now()).findings[0]!.home!;
  assert.equal(home, on === "a heading" ? "\u00a7shop/box" : TOTAL);
  await recordLanded(w.s.work, { root: w.s.root, run: "r1", target: "main", commit: "c", pins: Object.fromEntries(holds(w.s.root, w.s.draft)!.promises.map((p) => [p.id, p.pin!])), open: { [home]: [a] } });
  if (gone) w.s.removes();
  const later = shop([at, "fee"], { ...(o.elsewhere ? {} : { root: w.s.root }), ...(o.bare ? { first: false } : {}) }), t = later.s.words.get(at)!, draft = later.s.draft;
  Object.assign(t, { now: t.was, recWas: { ...t.rec, ...(on === "a heading" ? {} : { openFindings: [a] }) } });
  later.s.record(at, t.recWas!);
  if (on === "a heading") for (const spec of [".sova/spec", `${later.s.dir}/base`, `${later.s.dir}/spec`]) {
    const file = `${spec}/claims/shop/box.json`, rec = JSON.parse(readFileSync(file.startsWith("/") ? file : join(later.s.root, file), "utf8"));
    later.s.put(file, JSON.stringify({ ...rec, [home]: { ...rec[home], openFindings: [a] } }));
  }
  later.s.json();
  if (o.bare) rmSync(`${later.s.dir}/agreed.md`);
  const mark = async () => {
    if (!(await draftNeed(later.s.root, draft))) return "asks nothing";
    const got = await prepareMark({ root: later.s.root, branch: "b", commit: `c${Math.random()}`, by: later.chat.who, drafts: [draft] });
    return "id" in got ? "given" : got.missing![0]!.missing.map((m) => m.subject ?? m.why);
  };
  /** The mark, the tool's status and the Spec tab's End check, which say one thing. */
  const says = async () => {
    const got = await mark(), p = progressOf(await later.now(), (...x) => x.join("/"), { needed: true, gone: false, summary: false })!, status = await later.chat.call({ op: "status", draft });
    assert.match(status, new RegExp(`Reviewed: ${p.done} of ${p.of} `));
    assert.equal(/To review again: the journey as a whole/.test(status), p.again === 1);
    return [got, p.done, p.of, p.again];
  };
  return { w, a, later, draft, home, mark, says, give: () => later.chat.call({ op: "sent", draft, differences: [a], to: "ben" }), fix: async () => { later.s.code(at, Math.random()); await later.ben.call({ op: "result", draft, results: [{ id: home, result: "met", fixes: a }] }); } };
}

test("a landed work's difference mended in a follow-up whose draft doesn't change its promise: the follow-up's journey is owed a review that says what became of it, once, and the first work nothing", async () => {
  for (const on of ["a promise", "an agreed line", "a heading"] as const) for (const gone of [false, true]) for (const first of [false, true]) {
    const name = `${on}, ${gone ? "the first draft gone" : "both drafts there"}, ${first ? "mended before the review" : "after it"}`, it = await besides(on, gone), { w, a, later, draft } = it, rested = async () => { const { done, of, again, matches, differs } = endCheckOf(await w.now()).counts; return [done, of, again, matches, differs]; }, was = await rested();
    await later.chat.call({ op: "plan", draft });
    if (!first) { await later.ann.all(); assert.deepEqual(await it.says(), ["given", 4, 4, 0], name); }
    await it.give();
    if (!first) assert.deepEqual(await it.says(), ["given", 4, 4, 0], `${name}: given out alone it holds nothing`);
    await it.fix();
    if (first) { await later.ann.call({ op: "take" }); for (const s of [pid("fee"), "A1", "A2"]) await later.ann.reviews(s); }
    assert.deepEqual(await it.says(), [["journey"], 3, 4, first ? 0 : 1], name);
    if (!gone) assert.equal(await draftNeed(w.s.root, w.s.draft), false, `${name}: owed once`);
    if (!first) await later.chat.call({ op: "again", draft });
    const given = await later.ann.call({ op: "take" });
    assert.ok(given.includes(a) && given.includes("Built: Words only."), name);
    await assert.rejects(later.ann.reviews("journey"), /was fixed: say whether it is settled, still there, or was found by mistake/, name);
    await later.ann.reviews("journey", { settled: [a] });
    assert.deepEqual([await w.state(a), await rested()], ["settled-before", was], `${name}: the first work's reviews stay as they landed`);
    await later.chat.call({ op: "write_open", draft });
    assert.deepEqual(holds(later.s.root, draft)!.open.get(it.home) ?? [], [], `${name}: this draft carries what settled it`);
    assert.deepEqual(await it.says(), ["given", 4, 4, 0], `${name}: reviewed, it asks for nothing more`);
    await recordLanded(later.s.work, { root: later.s.root, run: "r2", target: "main", commit: "d", pins: Object.fromEntries(holds(later.s.root, draft)!.promises.map((p) => [p.id, p.pin!])), open: {} });
    assert.equal(await it.mark(), "asks nothing", `${name}: landed, it rests`);
    later.s.removes();
    assert.deepEqual(await reads(w, a), ["settled-before", false, undefined], `${name}: for good`);
  }
});

test("that fix looked at and still there: the follow-up is marked done with it open, and a new fix is owed its look again", async () => {
  const it = await besides("a promise"), { w, a, later, draft } = it;
  await later.chat.call({ op: "plan", draft });
  await later.ann.all();
  await it.give(); await it.fix();
  await later.ann.call({ op: "take" });
  await later.ann.reviews("journey", { result: "differs", still: [a] });
  assert.deepEqual([await w.state(a), (await w.now()).findings.find((f) => f.id === a)!.round], ["still", 2]);
  await later.chat.call({ op: "write_open", draft });
  assert.deepEqual([holds(later.s.root, draft)!.open.get(TOTAL), await it.says()], [[a], ["given", 4, 4, 0]]);
  await it.give(); await it.fix();
  assert.deepEqual(await it.says(), [["journey"], 3, 4, 1]);
  await later.ann.call({ op: "take" });
  await later.ann.reviews("journey", { settled: [a] });
  await later.chat.call({ op: "write_open", draft });
  assert.deepEqual([await w.state(a), await it.says()], ["settled-before", ["given", 4, 4, 0]]);
});

test("the same in a follow-up in another folder: owed there, and settled for the first work too", async () => {
  const it = await besides("a promise", false, { elsewhere: true }), { w, a, later, draft } = it;
  assert.notEqual(later.s.root, w.s.root);
  await later.chat.call({ op: "plan", draft });
  await later.ann.all();
  await it.give(); await it.fix();
  assert.deepEqual(await it.says(), [["journey"], 3, 4, 1]);
  assert.equal(await draftNeed(w.s.root, w.s.draft), false);
  await later.ann.call({ op: "take" });
  await later.ann.reviews("journey", { settled: [a] });
  await later.chat.call({ op: "write_open", draft });
  assert.deepEqual([await w.state(a), await it.says()], ["settled-before", ["given", 4, 4, 0]]);
});

test("that fix looked at in the work the difference was found in: it counts for the follow-up too, settled or still there", async () => {
  for (const still of [false, true]) {
    const it = await besides("a promise"), { w, a, later, draft } = it;
    await later.chat.call({ op: "plan", draft });
    await later.ann.all();
    await it.give(); await it.fix();
    assert.deepEqual(await it.mark(), ["journey"]);
    await w.chat.call({ op: "again", draft: w.s.draft });
    await w.ann.call({ op: "take" });
    await w.ann.reviews(TOTAL, still ? { result: "differs", still: [a] } : { settled: [a] });
    assert.equal(await w.state(a), still ? "still" : "settled-before");
    await later.chat.call({ op: "write_open", draft });
    assert.deepEqual(await it.says(), ["given", 4, 4, 0]);
  }
});

test("a follow-up that never had an agreed list is marked done with no check, this fix in it or not; a reviewer it gets all the same is shown it", async () => {
  const it = await besides("a promise", false, { bare: true }), { w, a, later, draft } = it;
  await later.chat.call({ op: "plan", draft });
  await it.give(); await it.fix();
  assert.deepEqual([await it.mark(), await w.state(a)], ["asks nothing", "changed"]);
  assert.match(await later.chat.call({ op: "status", draft }), /The done mark waits for no review of this work now\.$/);
  await later.ann.call({ op: "take" });
  await later.ann.reviews(pid("fee"));
  assert.ok((await later.ann.call({ op: "take" })).includes(a));
  await later.ann.reviews("journey", { settled: [a] });
  assert.equal(await w.state(a), "settled-before");
});

test("accepted after its work landed, the decision written into that same draft: settled while the draft is there, open again once it is thrown away, and for good once it landed again", async () => {
  for (const how of ["thrown away", "landed again", "never landed", "its promise removed, and landed"] as const) {
    const w = shop(["total", "tax"]), lands = (run: string) => recordLanded(w.s.work, { root: w.s.root, run, target: "main", commit: "c", pins: Object.fromEntries(holds(w.s.root, w.s.draft)!.promises.map((p) => [p.id, p.pin!])), open: {} });
    await w.chat.call({ op: "plan" });
    await w.ann.call({ op: "take" });
    const [a] = await w.ann.reviews(TOTAL, { result: "differs", found: [differs()] });
    await w.ann.all();
    if (how !== "never landed") await lands("r1");
    await w.chat.call({ op: "shown", questions: [{ difference: a! }] });
    if (how.includes("removed")) w.s.says("total", null);
    const said = await w.chat.call({ op: "answer", answers: [{ difference: a!, choice: "accept", text: "Fine", released: true }] });
    if (!how.includes("removed")) {
      assert.equal(await w.state(a!), "accepted", how);
      w.s.record("total", { decisions: [{ id: /dec_[\w-]+/.exec(said)![0] }] });
    }
    await saveSnapshot(w.chat.who, "turn-end");
    if (how.includes("again") || how.includes("removed")) await lands("r2");
    assert.equal(await w.state(a!), "settled-accepted", `${how}: the draft is there`);
    w.s.removes();
    assert.equal(await w.state(a!), how === "thrown away" ? "accepted" : "settled-accepted", how);
  }
});

test("an earlier work's fix recorded in a follow-up and sent again is saved once; given out anew, the same call is a new fix, whichever record is the longer", async () => {
  for (const longer of ["the first work's", "the follow-up's"]) {
    const { w, a, later, draft } = await followed(), fix: ReviewCall = { op: "result", draft, results: [{ id: TOTAL, result: "met", fixes: a }] };
    if (longer === "the follow-up's") for (let i = 0; i < 30; i++) await later.chat.call({ op: "intent", draft, id: TOTAL, reason: `why ${i}` });
    assert.equal(w.lines().length > later.lines().length, longer === "the first work's");
    const give = () => later.chat.call({ op: "sent", draft, differences: [a], to: "ben" }), on = () => [later.lines().filter((l) => l.kind === "result").length, w.lines().filter((l) => l.kind === "from").length];
    await give();
    const said = await later.ben.call(fix);
    for (let i = 0; i < 2; i++) assert.equal(await later.ben.call(fix), said);
    assert.deepEqual([on(), await w.state(a)], [[1, 1], "changed"], `${longer} is the longer`);
    await give();
    assert.equal(await w.state(a), "changing");
    await later.ben.call(fix);
    assert.deepEqual([on(), await w.state(a)], [[2, 2], "changed"], `${longer} is the longer, given out anew`);
    await later.ben.call(fix);
    assert.deepEqual(on(), [2, 2]);
  }
});

test("reviewed in a follow-up: the same rule; after it was thrown away the first work goes on from where it was", async () => {
  const settles = async ({ later, a }: Awaited<ReturnType<typeof followed>>) => { const v = await later.ann.begin(TOTAL); await later.ann.report(v, { settled: [a] }); };
  const one = await followed();
  await one.later.chat.call({ op: "sent", draft: one.draft, differences: [one.a], to: "ben" });
  await one.later.ben.call({ op: "result", draft: one.draft, results: [{ id: TOTAL, result: "met", fixes: one.a }] });
  await one.later.ann.call({ op: "take" });
  await settles(one);
  assert.deepEqual(await reads(one.w, one.a), ["settled-before", false, true]);
  assert.deepEqual(await reads(one.later, one.a), ["settled-before", false, undefined]);
  one.later.s.removes();
  assert.deepEqual(await reads(one.w, one.a), ["changed", true, undefined], "open again");
  // The first work's own chat has it mended anew, and its own reviewer settles that.
  await one.w.chat.call({ op: "sent", draft: one.w.s.draft, differences: [one.a], to: "me" });
  await one.w.chat.call({ op: "result", draft: one.w.s.draft, results: [{ id: TOTAL, result: "met", fixes: one.a }] });
  await one.w.chat.call({ op: "again", draft: one.w.s.draft });
  await one.w.ann.call({ op: "take" });
  await one.w.ann.reviews(TOTAL, { settled: [one.a] });
  assert.deepEqual(await reads(one.w, one.a), ["settled-before", false, undefined]);
  const two = await followed();
  await two.later.chat.call({ op: "sent", draft: two.draft, differences: [two.a], to: "ben" });
  await two.later.ben.call({ op: "result", draft: two.draft, results: [{ id: TOTAL, result: "met", fixes: two.a }] });
  await two.later.ann.call({ op: "take" });
  await settles(two);
  await recordLanded(two.later.s.work, { root: two.w.s.root, run: "r1", target: "main", commit: "c", pins: {}, open: { [TOTAL]: [] } });
  two.later.s.removes();
  assert.deepEqual(await reads(two.w, two.a), ["settled-before", false, undefined], "landed first");
});

test("a follow-up's draft that can't be read, or lacks its draft.json, isn't gone; another work under its name is; one landed by hand is known by the promise's own record", { skip: process.getuid?.() === 0 }, async () => {
  const { w, a, later, carries } = await accepted();
  await carries(true);
  const there = ["settled-accepted", false, true], at = `${later.s.dir}/draft.json`, json = readFileSync(at, "utf8");
  chmodSync(later.s.dir, 0o000);
  try { assert.deepEqual(await reads(w, a), there, "not readable"); } finally { chmodSync(later.s.dir, 0o755); }
  rmSync(at);
  assert.deepEqual(await reads(w, a), there, "its draft.json alone is gone");
  later.s.put(at, JSON.stringify({ ...JSON.parse(json), work: "wk_another" }));
  assert.deepEqual(await reads(w, a), ["accepted", true, undefined], "its name was used again");
  // The official record has the decision: it landed, though nobody told the record of it.
  const official = `${w.s.root}/.sova/spec/claims/shop/total.json`, rec = JSON.parse(readFileSync(official, "utf8"));
  w.s.put(official, JSON.stringify({ [TOTAL]: { ...rec[TOTAL], decisions: [{ id: DEC }] } }));
  assert.deepEqual(await reads(w, a), ["settled-accepted", false, undefined]);
});
