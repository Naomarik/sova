// A difference found by mistake: who may say so, the one second look the chat may ask for, and that the user's answer stands.
import { dropScratchAgentDir } from "../testing/scratch-agent-dir";
import assert from "node:assert/strict";
import { after, test } from "node:test";
import type { AlignDocument } from "../../pi-config/extensions/mode/align.ts";
import type { HEntry } from "../../shared/harness";
import type { ReviewCall, LedgerCaller, Standing } from "../../shared/spec-ledger";
import { prepareMark, putCard, setSessions, standing, wantedLists } from "./index";
import { review } from "./tool";
import { store } from "./works";
import { differs, Hands, pid, Shop } from "./work.test.helper";

const shops: Shop[] = [];
after(() => { for (const s of shops) s.drop(); dropScratchAgentDir(); });
const TOTAL = pid("total"), refused = (p: Promise<unknown>, why: RegExp) => assert.rejects(p, (e: Error) => { assert.match(e.message, why); return true; });
let n = 0;
async function looked(o: { crew?: number } = {}) {
  const s = new Shop(["total", "tax"], { draft: `look-${++n}` }), id = `c${n}`, tool = (c: LedgerCaller, call: ReviewCall) => review(c, call, () => [{ kind: "user", id: "aaaa1111", blocks: [] } as unknown as HEntry]);
  shops.push(s);
  setSessions({ working: () => false, ended: () => false, gone: () => false, workerOf: (_, who) => ({ session: `${id}-ben`, worker: who, name: "Ben" }) });
  const chat = new Hands(s.chat(id), tool), ann = new Hands({ ...s.seat(`${id}-ann`), name: "Ann", chat: id }, tool), eve = new Hands({ ...s.seat(`${id}-eve`), name: "Eve", chat: id }, tool), ben = new Hands({ ...s.worker(`${id}-ben`), name: "Ben", chat: id }, tool);
  await chat.call({ op: "plan" });
  await ann.call({ op: "take" });
  const [a] = await ann.reviews(TOTAL, { result: "differs", found: [differs()] });
  // Eve is a reviewer of this work too: she takes what Ann left.
  if ((o.crew ?? 2) > 1) await eve.all();
  await ann.all();
  const now = async () => (await standing({ root: s.root, draft: s.draft, work: s.work }, { needed: true })) as Standing;
  return { s, id, chat, ann, eve, ben, a: a!, now, finding: async () => (await now()).findings.find((f) => f.id === a)!, look: () => chat.call({ op: "second_look", difference: a! }), looks: () => { const got = store.read(s.work); return got && "lines" in got ? got.lines.filter((l) => l.kind === "look").length : 0; } };
}

test("the chat asks once; another reviewer takes it before anything else, and with why it was none it ends, off the list, and the journey comes again", async () => {
  const w = await looked();
  await w.look();
  await w.look();
  assert.equal(w.looks(), 1, "asked again before anybody looked, it is the same look");
  assert.match(await w.ann.call({ op: "take" }), /nothing to take/, "not by the one who found it");
  const given = await w.eve.call({ op: "take" });
  assert.match(given, /a second look/);
  assert.match(given, new RegExp(`${w.a} is no difference. Look for yourself`));
  const v = await w.eve.begin(TOTAL);
  await refused(w.eve.report(v, { mistaken: [{ difference: w.a, why: " " }] }), /Say why/);
  const said = { mistaken: [{ difference: w.a, why: "The numbers are on the next page." }] }, first = await w.eve.report(v, said);
  assert.equal(await w.eve.report(v, said), first);
  const f = await w.finding();
  assert.deepEqual([f.state, f.open, f.listed, f.rounds[0]!.ended?.mistaken, f.rounds[0]!.ended?.why, f.rounds[0]!.ended?.by.name], ["settled-mistake", false, false, true, "The numbers are on the next page.", "Eve"]);
  assert.deepEqual((await wantedLists(w.s))({ base: {}, now: { [TOTAL]: [w.a] }, records: new Set([TOTAL]) }).lists, {});
  assert.deepEqual((await w.now()).missing.map((m) => m.subject), ["journey"]);
  assert.match(await w.chat.call({ op: "status" }), /Found by mistake .*\n- find_\S+ on §shop\/total: The numbers are on the next page\./);
  await refused(w.look(), /settled already/);
});

test("a look that finds it again leaves it as it is, and is the only one while nothing changed; one that nobody finished goes to the next", async () => {
  const w = await looked();
  await w.look();
  await w.eve.call({ op: "take" });
  await w.chat.call({ op: "release", reviewer: "Eve" });
  assert.equal(await w.look().then(() => w.looks()), 1, "it is still waiting for somebody");
  assert.match(await w.eve.call({ op: "take" }), /a second look/);
  await w.eve.reviews(TOTAL, { result: "differs", still: [w.a] });
  assert.deepEqual([(await w.finding()).state, (await w.finding()).round], ["found", 1]);
  await refused(w.look(), /looked at a second time already/);
  w.s.code("total", 2);
  await refused(w.look(), /changed since .* Use the op "again" instead/);
  await w.chat.call({ op: "again" });
  await w.eve.call({ op: "take" });
  await w.eve.reviews(TOTAL, { result: "differs", still: [w.a] });
  await w.look();
  assert.equal(w.looks(), 2, "after a change it may be asked for again");
});

test("where the promise's review and the line's both name it, the look gives both anew, so neither goes on saying it differs", async () => {
  const w = await looked();
  w.s.code("total", 2);
  await w.chat.call({ op: "again" });
  await w.ann.call({ op: "take" });
  await w.ann.reviews(TOTAL, { result: "differs", found: [differs({ line: "A1" })] });
  const b = (await w.now()).findings.at(-1)!.id;
  w.s.list([...w.s.lines.slice(0, 0), "the total is in numbers as well", w.s.lines[1]!]);
  await w.chat.call({ op: "again" });
  await w.ann.call({ op: "take" });
  await w.ann.reviews("A1", { result: "differs", still: [b] });
  await w.ann.all();
  await w.chat.call({ op: "second_look", difference: b });
  const given = await w.eve.call({ op: "take" });
  assert.match(given, /- §shop\/total \(changed\)\n- A1/);
  await w.eve.reviews(TOTAL, { result: "differs", still: [w.a], mistaken: [{ difference: b, why: "It is there." }] });
  assert.match(await w.eve.call({ op: "take" }), /§shop\/total \(changed\): has its result\n- A1/);
  await w.eve.reviews("A1");
  const s = await w.now(), of = (x: string) => s.subjects.find((y) => y.subject === x)!.state;
  assert.deepEqual([of("A1"), s.findings.find((f) => f.id === b)!.state, s.missing.map((m) => m.subject)], ["matches", "settled-mistake", ["journey"]]);
});

test("a look cut short after one half: the other review, which still names what was none, is owed again, and whoever takes it ends that; the half that was done isn't asked again", async () => {
  for (const [half, left] of [[TOTAL, "A1"], ["A1", TOTAL]] as const) {
    const w = await looked(), owed = async () => (await w.now()).missing.map((m) => m.subject), why = "It is there.";
    // The line's review names it too, of the line as it is worded since.
    w.s.list(["the total is in numbers as well", w.s.lines[1]!]);
    await w.chat.call({ op: "plan" });
    await w.chat.call({ op: "again" }).catch(() => {});
    await w.ann.call({ op: "take" });
    await w.ann.reviews("A1", { result: "differs", found: [differs({ about: TOTAL })] });
    const b = (await w.now()).findings.at(-1)!.id;
    w.s.code("total", 2);
    await w.chat.call({ op: "again" });
    await w.ann.call({ op: "take" });
    await w.ann.reviews(TOTAL, { result: "differs", still: [w.a, b] });
    await w.ann.all();
    assert.deepEqual(await owed(), []);
    await w.chat.call({ op: "second_look", difference: b });
    await w.eve.call({ op: "take" });
    const more = half === TOTAL ? { result: "differs" as const, still: [w.a] } : {};
    await w.eve.reviews(half, { ...more, mistaken: [{ difference: b, why }] });
    // Her turn ends here.
    assert.deepEqual([(await w.now()).findings.find((f) => f.id === b)!.state, await owed()], ["settled-mistake", [left, "journey"]], `${left} is left`);
    assert.match(await w.chat.call({ op: "status" }), new RegExp(`To review again: ${left} \\(a difference it names was found by mistake`));
    assert.match(JSON.stringify(await prepareMark({ root: w.s.root, branch: "b", commit: "c", by: w.s.chat(w.id), drafts: [w.s.draft] })), new RegExp(`${left}: a difference it names was found by mistake, and it wasn't reviewed again: call spec_review with op \\\\"again`));
    await w.chat.call({ op: "release", reviewer: "Eve" });
    const said = await w.chat.call({ op: "again" });
    assert.match(said, new RegExp(`- ${left}: a difference it names was found by mistake`));
    assert.doesNotMatch(said, new RegExp(`- ${half}:`));
    const given = await w.ann.call({ op: "take" });
    assert.match(given, new RegExp(`- ${left}[^]*Since then a difference it names was found by mistake\\.`));
    assert.doesNotMatch(given.split("\n\n")[0]!, new RegExp(`- ${half}`));
    await w.ann.reviews(left, left === TOTAL ? { result: "differs", still: [w.a] } : {});
    assert.deepEqual(await owed(), ["journey"]);
    await w.ann.all();
    assert.deepEqual([await owed(), (await w.now()).subjects.find((x) => x.subject === "A1")!.state], [[], "matches"]);
    await refused(w.chat.call({ op: "again" }), /Nothing that was reviewed has changed/);
  }
});

test("who found it can't take it back, nor who fixed it, nor anyone nobody gave the work; the only reviewer there is may", async () => {
  const w = await looked(), say = { mistaken: [{ difference: w.a, why: "It is there." }] };
  w.s.code("total", 2);
  await w.chat.call({ op: "again" });
  await w.ann.call({ op: "take" });
  await refused(w.ann.reviews(TOTAL, say), /You found .* yourself/);
  await refused(w.chat.report(await w.chat.begin(TOTAL, { draft: w.s.draft }), say), /was given this/);
  const alone = await looked({ crew: 1 });
  await alone.look();
  assert.match(await alone.ann.call({ op: "take" }), /a second look/);
  await alone.ann.reviews(TOTAL, { mistaken: [{ difference: alone.a, why: "It is there." }] });
  assert.equal((await alone.finding()).state, "settled-mistake");
});

test("a difference with a fix waiting may turn out never to have been one", async () => {
  const w = await looked();
  await w.chat.call({ op: "sent", differences: [w.a], to: "ag_9" });
  await w.ben.call({ op: "result", results: [{ id: TOTAL, result: "met", fixes: w.a }] });
  await w.chat.call({ op: "again" });
  await w.eve.call({ op: "take" });
  const v = await w.eve.begin(TOTAL);
  await refused(w.eve.report(v), /settled, still there, or was found by mistake/);
  await w.eve.report(v, { mistaken: [{ difference: w.a, why: "It was there before the fix." }] });
  assert.equal((await w.finding()).state, "settled-mistake");
});

test("once the user has answered, their answer stands: no look is asked for, and one under way can't end it", async () => {
  const w = await looked();
  await w.look();
  await w.eve.call({ op: "take" });
  const v = await w.eve.begin(TOTAL);
  await w.chat.call({ op: "answer", answers: [{ difference: w.a, choice: "change", text: "Change it" }] });
  await refused(w.look(), /has answered/);
  await refused(w.eve.report(v, { mistaken: [{ difference: w.a, why: "None." }] }), /their answer stands\. Report again without it/);
  await w.eve.report(v, { result: "differs", still: [w.a] });
  assert.equal((await w.finding()).state, "waiting");
});

test("on a card: its open question is named with why; dropped, nothing moves; answered instead, the answer counts, in a round of its own", async () => {
  for (const ends of ["dropped", "answered"] as const) {
    const w = await looked(), doc = { id: "al_1", title: "t", questions: [{ id: "q1", topic: "t", ask: "a", recommendation: { choice: "c", why: "w" }, finding: w.a }], phase: "open", rev: 1, createdAt: "2027-01-01T08:00:00Z", differences: { draft: w.s.draft } } as unknown as AlignDocument;
    await putCard(w.chat.who, { doc });
    await w.look();
    await w.eve.call({ op: "take" });
    await w.eve.reviews(TOTAL, { mistaken: [{ difference: w.a, why: "It is there." }] });
    const got = await putCard(w.chat.who, { doc });
    assert.deepEqual("mistaken" in got && got.mistaken, { q1: "It is there." });
    assert.deepEqual([(await w.finding()).state, (await w.finding()).open], ["settled-mistake", false], "its open question holds nothing");
    if (ends === "dropped") doc.questions[0]!.dropped = { why: "It is there.", at: "" };
    else { doc.questions[0]!.decision = { id: "dec_00000000-0000-4000-8000-00000000000a", text: "Change it", ask: "a", basis: "stated", recordedBy: "c", at: "", outcome: "change" }; doc.differences!.released = ["dec_00000000-0000-4000-8000-00000000000a"]; }
    const after = await putCard(w.chat.who, { doc: { ...doc, rev: 3 } }), f = await w.finding();
    assert.equal("mistaken" in after, false);
    assert.deepEqual([f.state, f.dropped, f.round], ends === "dropped" ? ["settled-mistake", undefined, 1] : ["to-change", undefined, 2]);
  }
});

test("answered in an earlier round, or answered and then asked again: it is the user's to end, never found by mistake", async () => {
  for (const after of ["a failed fix", "asked again"] as const) {
    const w = await looked();
    await w.chat.call({ op: "answer", answers: [{ difference: w.a, choice: "change", text: "Change it back", released: true }] });
    if (after === "a failed fix") {
      await w.chat.call({ op: "sent", differences: [w.a], to: "ag_9" });
      await w.ben.call({ op: "result", results: [{ id: TOTAL, result: "met", fixes: w.a }] });
      w.s.code("total", 2);
      await w.chat.call({ op: "again" });
      await w.eve.call({ op: "take" });
      await refused(w.eve.report(await w.eve.begin(TOTAL), { mistaken: [{ difference: w.a, why: "None." }] }), /their answer stands/);
      await w.eve.reviews(TOTAL, { result: "differs", still: [w.a] });
    } else await w.chat.call({ op: "shown", questions: [{ difference: w.a }] });
    await refused(w.look(), /their answer stands/);
    assert.equal((await w.finding()).state, after === "a failed fix" ? "still" : "asked", after);
  }
});
