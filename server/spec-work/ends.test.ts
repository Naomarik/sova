// Every difference has somebody who can end it, and what was mended is looked at again before the mark, wherever it was
// found and whatever became of the promise or the line since.
import { dropScratchAgentDir } from "../testing/scratch-agent-dir";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";
import type { HEntry } from "../../shared/harness";
import type { LedgerCaller, ReviewCall, Standing } from "../../shared/spec-ledger";
import { listedDrafts } from "../../pi-config/extensions/spec/core/agreed.mjs";
import { draftSpecHash } from "../spec-drafts-state";
import { headingFor, holds } from "./held";
import { catchUp, recordLanded, setSessions, standing } from "./index";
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
  setSessions({ working: () => false, gone: () => false, workerOf: (_, who) => ({ session: `${id}-${who}`, worker: "ag_01", name: who }) });
  const now = async () => (await standing({ root: s.root, draft: s.draft, work: s.work }, { needed: true })) as Standing;
  return {
    s, id, chat, now, ann: new Hands({ ...s.seat(`${id}-ann`), name: "Ann", chat: id }, tool), ben: new Hands({ ...s.worker(`${id}-ben`), name: "Ben", chat: id }, tool),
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
  later.s.record("total", { openFindings: [a!] });
  await later.chat.call({ op: "plan", draft });
  return { w, a: a!, later, draft };
}

test("the draft is gone after its landing: another work's difference it landed with is still known, one nobody has on record is not", async () => {
  const { w, a, later } = await followed(), far = "find_00000000-0000-4000-8000-000000000009";
  await later.ann.all();
  const was = await later.now(), of = (s: Standing) => [s.findings.map((f) => [f.id, f.state, f.work]), s.subjects.find((x) => x.subject === TOTAL)!.open, s.counts.open];
  assert.deepEqual(of(was), [[[a, "found", w.s.work]], [a], 1]);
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
  assert.deepEqual([await w.state(a), (await w.now()).counts], ["settled-before", { ...counts, open: 0 }]);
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
