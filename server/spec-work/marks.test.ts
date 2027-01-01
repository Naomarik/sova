// The done mark over the record, what landed, and which records go. A mark is made in two steps; only a complete one counts.
import { dropScratchAgentDir } from "../testing/scratch-agent-dir";
import assert from "node:assert/strict";
import { chmodSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";
import type { Standing } from "../../shared/spec-ledger";
import { completeMark, forget, linkReplies, markOf, openMarks, prepareMark, recordLanded, standing, undoMark } from "./index";
import { review } from "./tool";
import { store } from "./works";
import { differs, Hands, pid, Shop } from "./work.test.helper";

const shops: Shop[] = [];
after(() => { for (const s of shops) s.drop(); dropScratchAgentDir(); });
const TOTAL = pid("total");
let n = 0;
function shop(names: string[], o: ConstructorParameters<typeof Shop>[1] = {}) {
  const s = new Shop(names, { draft: `marks-${++n}`, ...o }), id = `c${n}`;
  shops.push(s);
  const chat = new Hands(s.chat(id), review), reviewer = new Hands({ ...s.seat(`${id}-r`), chat: id }, review);
  return {
    s, id, chat, reviewer, lines: () => { const got = store.read(s.work); return got && "lines" in got ? [...got.lines] : []; },
    prepare: (commit = "c1") => prepareMark({ root: s.root, branch: "feat/x", commit, by: { ...s.chat(id), call: "call_1" }, drafts: [s.draft] }),
    now: async () => (await standing({ root: s.root, draft: s.draft, work: s.work }, { needed: true })) as Standing,
    async ready() { await chat.call({ op: "plan", draft: s.draft }); await reviewer.all(); },
  };
}
const why = (got: Awaited<ReturnType<typeof prepareMark>>) => ("refused" in got ? got.refused : assert.fail("it was prepared"));
const idOf = (got: Awaited<ReturnType<typeof prepareMark>>) => ("id" in got ? got.id : assert.fail(got.refused));

test("the mark waits for the division, each result, the journey and the lists; it names what is missing, ten at most", async () => {
  const names = Array.from({ length: 9 }, (_, i) => `p-${"abcdefghi"[i]}`), w = shop(names);
  assert.match(why(await w.prepare()), /isn't divided/);
  await w.chat.call({ op: "plan" });
  assert.match(why(await w.prepare()), /§shop\/p-a: no review yet, .*, and 9 more/);
  await w.reviewer.call({ op: "take" });
  for (const x of names.slice(1)) await w.reviewer.reviews(pid(x));
  for (let i = 1; i <= 9; i++) await w.reviewer.reviews(`A${i}`);
  await w.chat.begin(pid("p-a"), { draft: w.s.draft }).then((v) => w.chat.report(v));
  assert.match(why(await w.prepare()), /p-a: only a review that doesn't count.*the journey/);
  const [a] = await w.reviewer.reviews(pid("p-a"), { result: "differs", found: [differs()] });
  await w.reviewer.all();
  const lists = await w.prepare();
  assert.match(why(lists), /p-a: its list of open differences isn't up to date/);
  assert.deepEqual("missing" in lists && lists.missing!.map((m) => m.missing.map((x) => x.subject)), [[pid("p-a")]]);
  await w.chat.call({ op: "write_open" });
  const got = await w.prepare();
  assert.deepEqual("counts" in got && got.counts, { matches: 8, differs: 1, unchecked: 0, open: 1 }, `an open difference holds nothing: ${a}`);
  assert.equal((await w.now()).mark, undefined);
});

test("two steps, each once: complete counts, a stop between is found at the start and undone, and what is undone never counts", async () => {
  const w = shop(["total"]);
  await w.ready();
  const id = idOf(await w.prepare());
  assert.deepEqual((await openMarks()).filter((m) => m.id === id).map((m) => m.commit), ["c1"]);
  assert.equal((await markOf(id) as { state: string }).state, "prepared");
  await completeMark(id);
  await completeMark(id);
  assert.equal(w.lines().filter((l) => l.kind === "mark").length, 2);
  assert.deepEqual((await openMarks()).filter((m) => m.id === id), []);
  assert.deepEqual(await markOf(id), { state: "complete", changed: [] });
  const next = idOf(await w.prepare("c2"));
  await undoMark(next, "undone");
  await completeMark(next);
  assert.equal((await markOf(next) as { state: string }).state, "undone");
  assert.equal((await w.now()).mark!.id, id, "the one before it stands");
  await undoMark(id, "taken-back");
  assert.equal((await w.now()).mark, undefined);
  assert.equal(await markOf("none"), null);
});

test("whether it still holds: a decision and a list change nothing; other words, a new promise and one no longer changed do", async () => {
  const w = shop(["total", "tax"]);
  await w.ready();
  const id = idOf(await w.prepare()), changed = async () => (await markOf(id) as { changed: string[] }).changed;
  await completeMark(id);
  w.s.record("total", { decisions: [{ id: "dec_1" }], openFindings: ["find_1"] });
  assert.deepEqual(await changed(), []);
  w.s.adds("fee", "The fee.");
  w.s.says("tax", "The tax is shown.");
  w.s.words.get("tax")!.now = w.s.words.get("tax")!.was;
  w.s.writes();
  assert.deepEqual((await changed()).sort(), [pid("fee"), pid("tax")]);
  await undoMark(id, "promise-changed");
  assert.equal((await w.now()).mark!.ended, "promise-changed", "its step stays ticked");
});

test("one mark over every draft of a worktree, or none", async () => {
  const w = shop(["total"]), other = shop(["total"], { root: w.s.root });
  await w.ready();
  const mark = () => prepareMark({ root: w.s.root, branch: "b", commit: "c", by: w.s.chat(w.id), drafts: [w.s.draft, other.s.draft] });
  assert.match(why(await mark()), new RegExp(`^The review isn't complete: ${other.s.draft}, .*isn't divided`));
  assert.equal(w.lines().filter((l) => l.kind === "mark").length, 0, "nothing is prepared in the one that is ready");
  await other.chat.call({ op: "plan", draft: other.s.draft });
  await other.reviewer.all();
  const got = await mark(), id = idOf(got);
  assert.equal("counts" in got && got.counts.matches, 2);
  await completeMark(id);
  assert.deepEqual([w, other].map((x) => x.lines().filter((l) => l.kind === "mark").length), [2, 2]);
});

test("a review that comes in during a mark lands before it or after it, whole", async () => {
  const w = shop(["total"]);
  await w.ready();
  w.s.code("total", 2);
  await w.chat.call({ op: "again" });
  await w.reviewer.call({ op: "take" });
  const v = await w.reviewer.begin(TOTAL), [mark] = await Promise.all([w.prepare(), w.reviewer.report(v)]);
  assert.match(why(mark), /code changed|journey/);
  await w.reviewer.all();
  assert.ok("id" in await w.prepare());
});

test("a landing is recorded once for its run, and only on a record there is", async () => {
  const w = shop(["total"]), landed = { root: w.s.root, run: "r1", target: "main", commit: "c9", pins: { [TOTAL]: "p" }, open: { [TOTAL]: [] } };
  assert.equal(await recordLanded(w.s.work, landed), false);
  await w.chat.call({ op: "plan" });
  assert.equal(await recordLanded(w.s.work, landed), true);
  await recordLanded(w.s.work, landed);
  await recordLanded(w.s.work, { ...landed, run: "r2" });
  assert.deepEqual((await w.now()).landed.map((l) => l.run), ["r1", "r2"]);
});

test("a mark, and what a reply asked, are tied to that reply once", async () => {
  const w = shop(["total"]);
  await w.chat.call({ op: "plan" });
  await w.reviewer.call({ op: "take" });
  const [a] = await w.reviewer.reviews(TOTAL, { result: "differs", found: [differs()] });
  await w.reviewer.all();
  await w.chat.call({ op: "write_open" });
  await completeMark(idOf(await w.prepare()));
  await w.chat.call({ op: "shown", questions: [{ difference: a! }] });
  await linkReplies("someone-else", "e0");
  await linkReplies(w.id, "e1");
  await linkReplies(w.id, "e2");
  const s = await w.now();
  assert.deepEqual([s.mark!.reply?.entry, s.findings[0]!.rounds[0]!.asked!.reply?.entry], ["e1", "e1"]);
});

test("a record goes only when its work never landed and neither its draft nor any of its chats is there; never when that can't be seen", async () => {
  const none = async () => false, gone = async (w: { s: Shop }, exists: (s: string) => Promise<boolean> = none) => (await forget(exists)).includes(w.s.work);
  const [landed, kept, chatty, blind, lost] = [shop(["total"]), shop(["total"]), shop(["total"]), shop(["total"]), shop(["total"])];
  for (const w of [landed, kept, chatty, blind, lost]) await w.chat.call({ op: "plan" });
  await recordLanded(landed.s.work, { root: landed.s.root, run: "r", target: "main", commit: "c", pins: {}, open: {} });
  for (const w of [landed, chatty, lost]) w.s.drop();
  const drafts = join(blind.s.root, ".sova/spec/drafts");
  chmodSync(drafts, 0o000);
  try {
    const went = await forget(async (s) => { if (s === "boom") throw Error("no"); return s === chatty.id; });
    assert.deepEqual([landed, kept, chatty, blind, lost].map((w) => went.includes(w.s.work)), [false, false, false, false, true]);
    assert.equal(store.read(lost.s.work), null);
    assert.equal(await gone(chatty, async () => { throw Error("the disk is away"); }), false);
  } finally { chmodSync(drafts, 0o755); }
  assert.equal(await gone(chatty), true);
});
