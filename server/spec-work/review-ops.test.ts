// The review as chats and reviewers make it: divided, given out, begun, reported, made again. Nobody is asked who they are.
import { dropScratchAgentDir, scratchAgentDir } from "../testing/scratch-agent-dir";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { appendFileSync, chmodSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";
import type { HEntry } from "../../shared/harness";
import type { LedgerCaller, LedgerLine, Standing } from "../../shared/spec-ledger";
import { checkLines } from "../../src/lib/spec-work";
import { progressOf } from "../session-spec-record";
import { releaseSeat, seatFor, setSessions, standing, worksOf } from "./index";
import { store } from "./works";
import { review } from "./tool";
import { differs, Hands, pid, Shop } from "./work.test.helper";

const shops: Shop[] = [], running = new Set<string>(), over = new Set<string>();
after(() => { for (const s of shops) s.drop(); dropScratchAgentDir(); });
setSessions({ working: (s) => running.has(s), ended: (s) => over.has(s), gone: () => false, workerOf: () => ({ refused: "nobody" }) });
let n = 0;
function shop(names: string[], o: ConstructorParameters<typeof Shop>[1] = {}) {
  const s = new Shop(names, { draft: `prices-${++n}`, ...o }), as = (c: LedgerCaller) => new Hands(c, review), id = `c${n}`;
  shops.push(s);
  running.clear();
  const lines = (): LedgerLine[] => { const got = store.read(s.work); return got && "lines" in got ? [...got.lines] : []; };
  return {
    s, as, lines, kinds: () => lines().map((l) => l.kind), chat: as(s.chat(id)), alone: as({ ...s.seat(`${id}-r1`), chat: id }),
    seat: (name: string, duty: "alone" | "reviewer" | "last" | "coordinator" = "reviewer") => as({ ...s.seat(`${id}-${name}`, duty), chat: id, name }),
    now: async () => (await standing({ root: s.root, draft: s.draft }, { needed: true })) as Standing,
    state: async (subject: string) => ((await standing({ root: s.root, draft: s.draft }, { needed: true })) as Standing).subjects.find((x) => x.subject === subject)?.state,
  };
}
const refused = (p: Promise<unknown>, why: RegExp) => assert.rejects(p, (e: Error) => { assert.match(e.message, why); assert.match(e.message, /Nothing was saved\.$/); return true; });
const many = (k: number) => Array.from({ length: k }, (_, i) => `p-${String.fromCharCode(97 + Math.floor(i / 26))}${String.fromCharCode(97 + (i % 26))}`);
const TOTAL = pid("total"), TAX = pid("tax");

test("small work: one group settled at once, one reviewer who takes it, then the journey, and everything has its result", async () => {
  const w = shop(["total", "tax"]);
  const plan = await w.chat.call({ op: "plan" });
  assert.match(plan, /Settled: 1 group/);
  assert.equal(await w.chat.call({ op: "plan" }), plan, "asked again it is the same");
  const first = await w.alone.call({ op: "take" });
  assert.match(first, /The total is shown in words and numbers\./);
  assert.match(first, /the tax is in numbers too/);
  assert.equal(await w.alone.call({ op: "take" }), first, "the same work until it is done");
  assert.equal(w.kinds().filter((k) => k === "assign").length, 1);
  await refused(w.alone.call({ op: "begin", id: "journey" }), /wasn't given to you/);
  assert.deepEqual(await w.alone.all(), [[TAX, TOTAL, "A1", "A2"], ["journey"]]);
  const s = await w.now();
  assert.deepEqual([s.missing, s.counts.done, s.counts.matches, s.completed?.counts.matches], [[], 5, 2, 2]);
  assert.match(await w.alone.call({ op: "take" }), /nothing to take/);
});

test("who calls decides what they may do: a builder takes nothing, a reviewer does nothing else, a chat's own review doesn't count", async () => {
  const w = shop(["total"]);
  await w.chat.call({ op: "plan" });
  const builder = w.as(w.s.worker("b1"));
  await refused(builder.call({ op: "take" }), /can't use take/);
  await refused(w.alone.call({ op: "result", results: [{ id: TOTAL, result: "met" }] }), /nothing but review/);
  await refused(w.alone.call({ op: "begin", id: TOTAL }), /wasn't given to you/);
  await refused(w.seat("lead", "coordinator").call({ op: "take" }), /nothing but review/);
  const v = await w.chat.begin(TOTAL, { draft: w.s.draft });
  await refused(builder.report(v), /no version begin gave you/);
  assert.match(await w.chat.report(v), /doesn't count for the done mark/);
  assert.equal(await w.state(TOTAL), "never");
  await refused(w.chat.call({ op: "report", version: v } as never), /report needs result/);
});

test("the same call again answers what was saved; another result for one version is refused", async () => {
  const w = shop(["total"]);
  await w.chat.call({ op: "plan" });
  await w.alone.call({ op: "take" });
  const v = await w.alone.begin(TOTAL);
  assert.equal(await w.alone.begin(TOTAL), v);
  const said = { result: "differs" as const, found: [differs()] }, first = await w.alone.report(v, said), had = w.lines().length;
  assert.equal(await w.alone.report(v, said), first, "with the same ids");
  assert.equal(w.lines().length, had);
  await refused(w.alone.report(v), /This result stands/);
  assert.match(await w.alone.call({ op: "begin", id: TOTAL }), /has your result already/, "so it isn't told to begin that one again");
  // Another one reported with that version: the refusal says whose it is, and the one meant is still without a result.
  const line = await w.alone.begin("A1");
  await refused(w.alone.report(v), new RegExp(`Version ${v} is of ${TOTAL}, which has its result: differs\\. To report another one, use the version its own begin gave you`));
  assert.equal(await w.state("A1"), "never");
  assert.match(await w.alone.report(line), /Saved: A1 matches/);
  const own = await w.chat.begin(TOTAL, { draft: w.s.draft });
  await w.chat.report(own);
  await refused(w.chat.report(own, said), new RegExp(`To change this result, begin ${TOTAL} again`));
  const twice = await Promise.all([w.alone.call({ op: "begin", id: "A1" }), w.alone.call({ op: "begin", id: "A1" })]);
  assert.equal(twice[0], twice[1]);
});

const kinds = (w: ReturnType<typeof shop>, kind: string) => w.lines().filter((l) => l.kind === kind).length;
test("a saved result sent again is answered as saved, also where the list, its promises or the division are others since", async () => {
  const w = shop(["total", "tax"], { lines: ["one", "two"] });
  await w.chat.call({ op: "plan" });
  await w.alone.call({ op: "take" });
  const v = await w.alone.begin(TOTAL), said = { result: "differs" as const, found: [differs({ line: "A2", with: TAX })] }, first = await w.alone.report(v, said), had = kinds(w, "review"), [find] = first.match(/find_[\w-]+/g)!;
  const same = async (when: string) => { assert.match(await w.alone.report(v, said), new RegExp(`^Saved: ${TOTAL} differs\\.[^]*${find}`), when); assert.equal(kinds(w, "review"), had, when); };
  w.s.list(["one", "two"].slice(0, 1));
  await same("the line it names is gone");
  w.s.says("total", null);
  await same("the work removes the promise, so what was found has another home");
  w.s.words.delete("tax");
  w.s.writes();
  await same("the other promise it names is gone");
  await refused(w.alone.report(v), /This result stands/);
});

test("the journey's result sent again after the groups changed is of the links it named then", async () => {
  const names = many(12), w = shop(names, { rec: Object.fromEntries(names.map((x, i) => [x, { code: [`src/${x}.ts`], ...(i === 11 ? { requires: [pid(names[0]!)] } : {}) }])) });
  await w.chat.call({ op: "plan" });
  const lead = w.seat("lead", "coordinator"), end = w.seat("end", "last");
  await lead.call({ op: "settle", move: [{ ids: [pid(names[11]!)], to: "alone" }] });
  await w.seat("r1").all();
  await end.call({ op: "take" });
  for (const l of w.s.lines.map((_, i) => `A${i + 1}`)) await end.reviews(l).catch(() => []);
  const v = await end.begin("journey"), first = await end.report(v, { links: ["L1"] });
  await lead.call({ op: "settle", move: [{ ids: [pid(names[11]!)], to: (await w.now()).plan!.groups.find((g) => g.promises.includes(pid(names[0]!)))!.g }] });
  const had = kinds(w, "review");
  assert.equal((await end.report(v, { links: ["L1"] })).split("\n")[0], first.split("\n")[0]);
  assert.equal(kinds(w, "review"), had);
});

test("words, the record or code that changed since begin: begin again. A decision or a new commit alone: not", async () => {
  const w = shop(["total"]);
  await w.chat.call({ op: "plan" });
  await w.alone.call({ op: "take" });
  const words = await w.alone.begin(TOTAL);
  w.s.says("total", "The total is shown in words.");
  await refused(w.alone.report(words), /changed since you began/);
  const code = await w.alone.begin(TOTAL);
  w.s.code("total", 2);
  await refused(w.alone.report(code), /Code you read for it changed/);
  const good = await w.alone.begin(TOTAL);
  w.s.record("total", { decisions: [{ id: "dec_1" }] });
  assert.match(await w.alone.report(good), /Saved/);
});

test("what a report has to say", async () => {
  const w = shop(["total"]);
  await w.chat.call({ op: "plan" });
  await w.alone.call({ op: "take" });
  const v = await w.alone.begin(TOTAL);
  await refused(w.alone.report(v, { tried: [] }), /what you tried/);
  await refused(w.alone.report(v, { result: "unchecked" }), /what stopped you/);
  await refused(w.alone.report(v, { result: "differs" }), /at least one difference/);
  await refused(w.alone.report(v, { found: [differs()] }), /so it differs/);
  await refused(w.alone.report(v, { result: "differs", still: ["find_none"] }), /isn't one begin showed you/);
  await refused(w.alone.report(v, { result: "differs", found: [differs({ line: "A9" })] }), /no line A9/);
  assert.match(await w.alone.report(v, { found: [differs({ kind: "choice" })] }), /a choice left to the chat/);
});

test("a promise with 361 files, one with none, and one whose code can't be read", async () => {
  const code = Array.from({ length: 361 }, (_, i) => `src/many/f${i}.ts`), w = shop(["total", "tax", "fee"], { rec: { total: { code }, tax: { code: [] }, fee: { code: ["src/link.ts"] } } });
  for (const f of code) w.s.put(f, f);
  symlinkSync(join(w.s.root, "src/tax.ts"), join(w.s.root, "src/link.ts"));
  await w.chat.call({ op: "plan" });
  await w.alone.call({ op: "take" });
  await w.alone.reviews(TOTAL);
  await w.alone.reviews(TAX);
  assert.deepEqual([await w.state(TOTAL), await w.state(TAX)], ["matches", "matches"]);
  assert.equal(w.kinds().filter((k) => k === "files").length, 1);
  const v = await w.alone.begin(pid("fee"));
  await refused(w.alone.report(v), /only unchecked/);
  await w.alone.report(v, { result: "unchecked", why: "Its code is a link." });
  assert.equal(await w.state(pid("fee")), "unchecked");
  w.s.put("src/many/f360.ts", "another");
  assert.equal(await w.state(TOTAL), "code");
  await refused(w.chat.call({ op: "begin", id: TAX, draft: w.s.draft, files: ["../out.ts"] }), /no path below/);
});

test("a reviewer that ends: what it reported stays, the rest goes to the next, and nothing it had begun can be saved", async () => {
  const w = shop(["total", "tax"]), next = w.seat("r2", "alone");
  await w.chat.call({ op: "plan" });
  running.add(w.alone.who.session);
  await w.alone.call({ op: "take" });
  await w.alone.reviews(TOTAL);
  const v = await w.alone.begin(TAX);
  await refused(next.call({ op: "take" }), /Still missing/);
  running.clear();
  const given = await next.call({ op: "take" });
  assert.match(given, new RegExp(`- ${TAX} `));
  assert.ok(!given.split("\n\n")[0]!.includes(TOTAL));
  await refused(w.alone.report(v), /taken back from you/);
  assert.equal(await w.state(TOTAL), "matches");
  assert.deepEqual([await worksOf(w.alone.who.session, []), await worksOf(w.chat.who.session, []), await worksOf("a-stranger", [])].map((x) => x.map((r) => r.wrote)), [["worker"], ["chat"], []]);
  const line = async () => { const g = (await w.now()).groups[0]!; return [g.reviewers.map((r) => [r.name, r.holds, r.working, r.ended]), g.waits]; };
  assert.deepEqual(await line(), [[[w.alone.who.name, false, false, false], ["r2", true, false, false]], undefined], "between two turns it still has its part");
  over.add(next.who.session);
  assert.deepEqual(await line(), [[[w.alone.who.name, false, false, false], ["r2", true, false, true]], true], "one that is over has nothing any more: it waits for a reviewer");
  over.clear();
  await next.all();
  assert.equal((await w.now()).groups[0]!.waits, undefined, "nothing is left to review");
});

test("the page's line of a group: its reviewer between two turns, then over, which leaves the group waiting", async () => {
  const names = many(12), w = shop(names, { lines: ["one"] }), r1 = w.seat("r1");
  await w.chat.call({ op: "plan" });
  await w.seat("lead", "coordinator").call({ op: "settle", move: [{ ids: [pid(names[11]!)], to: "alone" }] });
  const line = async () => checkLines(progressOf(await w.now(), (...x) => x.join("/"), { needed: true, gone: false, summary: false })!).find((l) => l.key === "group:1")!.text;
  running.add(r1.who.session);
  await r1.call({ op: "take" });
  assert.equal(await line(), "Group 1 \u00b7 10 promises \u00b7 0 reviewed \u00b7 r1 \u00b7 running");
  running.clear();
  assert.equal(await line(), "Group 1 \u00b7 10 promises \u00b7 0 reviewed \u00b7 r1 \u00b7 between turns");
  over.add(r1.who.session);
  try { assert.equal(await line(), "Group 1 \u00b7 10 promises \u00b7 0 reviewed \u00b7 r1 \u00b7 ended \u00b7 waiting for a reviewer"); } finally { over.clear(); }
});

test("work is taken back when the chat asks, by name or number, and when a successor starts", async () => {
  const w = shop(["total"]);
  await w.chat.call({ op: "plan" });
  await w.alone.call({ op: "take" });
  const v = await w.alone.begin(TOTAL);
  await refused(w.chat.call({ op: "release", reviewer: "Zoe" }), /has taken nothing/);
  assert.match(await w.chat.call({ op: "release", reviewer: w.alone.who.worker! }), /Free again: .*total, A1/);
  await refused(w.alone.report(v), /taken back/);
  await w.alone.call({ op: "take" });
  await releaseSeat(w.alone.who.seat!);
  assert.equal(w.lines().filter((l) => l.kind === "release").at(-1)!.why, "handed-over");
  assert.equal(w.lines().filter((l) => l.kind === "release").length, 2);
});

test("status counts the agreed lines and the journey beside the promises, and names each line that couldn't be checked", async () => {
  const w = shop(["total"], { lines: ["one", "two", "three"] }), says = async () => (await w.chat.call({ op: "status" })).split("\n\n").find((x) => x.startsWith("Reviewed:"));
  await w.chat.call({ op: "plan" });
  assert.equal(await says(), "Reviewed: 0 of 5 (promises, agreed lines and the journey). Promises: 0 match the code, 0 differ, 0 couldn't be checked. Agreed lines: 0 match, 0 differ, 0 couldn't be checked.");
  await w.alone.call({ op: "take" });
  const cant = { result: "unchecked" as const, why: "the reply can't be read" };
  await w.alone.reviews(TOTAL);
  await w.alone.reviews("A1");
  for (const a of ["A2", "A3"]) await w.alone.reviews(a, cant);
  await w.alone.call({ op: "take" });
  await w.alone.reviews("journey", cant);
  assert.equal(await says(), "Reviewed: 5 of 5 (promises, agreed lines and the journey). Promises: 1 match the code, 0 differ, 0 couldn't be checked. Agreed lines: 1 match, 0 differ, 2 couldn't be checked (A2, A3). The whole journey couldn't be checked.");
});

test("a saved review of a reviewer that ended still counts", async () => {
  const w = shop(["total"]);
  await w.chat.call({ op: "plan" });
  await w.alone.call({ op: "take" });
  await w.alone.reviews(TOTAL);
  await w.chat.call({ op: "release", reviewer: w.alone.who.worker! });
  assert.equal(await w.state(TOTAL), "matches");
});

test("work with agreed lines says to read the replies they cite before one gets a result; with none left it doesn't", async () => {
  const w = shop(["total", "tax"]), first = new RegExp(`Before you give an agreed line its result, run reworded ${w.s.draft} as your instructions say and read the replies it cites\\.`);
  await w.chat.call({ op: "plan" });
  assert.match((await w.alone.call({ op: "take" })).split("# The promises")[0]!, first);
  await w.alone.reviews("A1");
  assert.match(await w.alone.call({ op: "take" }), first);
  await w.alone.reviews("A2");
  assert.doesNotMatch(await w.alone.call({ op: "take" }), /reworded/, "its promises cite none");
  for (const id of [TOTAL, TAX]) await w.alone.reviews(id);
  assert.doesNotMatch(await w.alone.call({ op: "take" }), /reworded/, "nor does the journey");
});

test("large work: its coordinator settles the groups, at most six reviewers are at work, and the last part comes when every group is done", async () => {
  const names = many(75), w = shop(names, { lines: ["everything is in numbers"] });
  assert.match(await w.chat.call({ op: "plan" }), /Proposed, not settled: 8 groups/);
  const lead = w.seat("lead", "coordinator");
  await refused(w.seat("r1").call({ op: "take" }), /hasn't settled/);
  await refused(lead.call({ op: "settle", move: [{ ids: [pid(names[0]!)], to: "last" }] }), /only agreed lines/);
  await refused(lead.call({ op: "settle", move: [{ ids: ["A1"], to: "g1" }, { ids: ["A1"], to: "g2" }] }), /moved twice/);
  const some = await lead.call({ op: "settle", tooLarge: [{ group: "g1", why: "two flows in one" }], move: [{ ids: [pid(names[0]!), pid(names[1]!)], to: "the second flow" }, { ids: ["A1"], to: "g2" }] });
  assert.match(some, /Settled: 9 groups/);
  assert.match(some, /g9 \(weight \d+, part of the area of g1\)/);
  const had = w.lines().length;
  await lead.call({ op: "settle" });
  assert.equal(w.lines().length, had, "nothing more to settle, nothing written");
  const crew = Array.from({ length: 7 }, (_, i) => w.seat(`r${i + 1}`));
  for (const r of crew.slice(0, 6)) { running.add(r.who.session); await r.call({ op: "take" }); }
  running.add(crew[6]!.who.session);
  await refused(crew[6]!.call({ op: "take" }), /6 reviewers are at work/);
  await refused(w.seat("end", "last").call({ op: "take" }), /6 reviewers|Still missing/);
  running.delete(crew[0]!.who.session);
  assert.match(await crew[6]!.call({ op: "take" }), /group g7/, "a free group before one that somebody holds");
  running.clear();
  for (const r of crew) await r.all();
  const s = await w.now();
  assert.deepEqual([s.groups.every((g) => g.reviewed === g.promises), s.counts.done, s.missing.map((m) => m.subject)], [true, 76, ["journey"]]);
  assert.match(await crew[0]!.call({ op: "take" }), /nothing to take now/, "the last part isn't theirs");
  assert.deepEqual(await w.seat("end", "last").all(), [["journey"]]);
  assert.deepEqual((await w.now()).missing, []);
});

test("the last reviewer reads the links that cross groups and the agreed lines no group has, and names the links it checked", async () => {
  const names = many(12), w = shop(names, { lines: ["one", "two"], rec: Object.fromEntries(names.map((x, i) => [x, { code: [`src/${x}.ts`], ...(i === 11 ? { requires: [pid(names[0]!)] } : {}) }])) });
  await w.chat.call({ op: "plan" });
  await w.seat("lead", "coordinator").call({ op: "settle", move: [{ ids: [pid(names[11]!)], to: "alone" }] });
  await w.seat("r1").all();
  const end = w.seat("end", "last"), said = await end.call({ op: "take" });
  assert.match(said, /L1: §shop\/p-al \(matches\) depends on §shop\/p-aa \(matches\)/);
  assert.doesNotMatch(said, /No link crosses/);
  assert.match(said, /- A1\n- A2\n- the journey/);
  await refused(end.call({ op: "begin", id: "journey" }), /The journey comes last.*A1, A2/);
  await end.reviews("A1");
  const [clash] = await end.reviews("A2", { result: "differs", found: [differs({ about: pid(names[0]!), with: pid(names[1]!) })] });
  await refused(end.reviews("journey", { links: ["L7"] }), /no link that crosses/);
  const [far] = await end.reviews("journey", { result: "differs", links: ["L1"], found: [differs({ about: "§shop/elsewhere" })] }).catch(() => []);
  assert.equal(far, undefined, "a promise that isn't there is refused");
  await end.reviews("journey", { links: ["L1"] });
  const s = await w.now(), f = s.findings.find((x) => x.id === clash)!;
  assert.deepEqual([f.home, f.with, f.line, s.links], [pid(names[0]!), pid(names[1]!), "A2", { of: [[pid(names[11]!), pid(names[0]!)]], checked: 1 }]);
});

test("a difference recorded on an agreed line first is named on its promise by its id: one difference, and naming it changes nothing of it", async () => {
  const w = shop(["total", "tax"]);
  await w.chat.call({ op: "plan" });
  await w.alone.call({ op: "take" });
  const [a] = await w.alone.reviews("A1", { result: "differs", found: [differs()] }), was = (await w.now()).findings[0]!;
  const v = await w.alone.begin(TOTAL);
  // To end it, or to call it none, is for a review that was shown it.
  await refused(w.alone.report(v, { settled: [a!] }), /isn't one begin showed you for §shop\/total.*A1/s);
  await refused(w.alone.report(v, { mistaken: [{ difference: a!, why: "It is there." }] }), /isn't one begin showed you for §shop\/total.*A1/s);
  const said = await w.alone.report(v, { still: [a!] }), had = w.lines().length;
  assert.match(said, /Saved: §shop\/total matches/);
  assert.equal(await w.alone.report(v, { still: [a!] }), said, "the same call again");
  assert.equal(w.lines().length, had);
  const now = await w.now();
  assert.deepEqual(now.findings, [was], "one difference, as it was: its round, its state and where it is kept");
  assert.deepEqual(now.subjects.find((x) => x.subject === TOTAL)!.reviews[0]!.still, [{ find: a!, round: 1 }]);
  await w.alone.all();
  assert.deepEqual([(await w.now()).missing, (await w.now()).findings.length], [[], 1]);
});

test("under still goes what begin showed, or what differs from an agreed line, was found in this work, is open and wasn't fixed since; nothing else", async () => {
  const w = shop(["total", "tax"]), fixes = (find: string, round: number) => store.locked([w.s.work], () => store.append(w.s.work, { kind: "result", root: w.s.root, items: [{ promise: TOTAL, said: "met", fixes: { find, round } }] }, { role: "worker", session: "fixer", name: "Ben" }, { draft: "" }));
  const no = async (find: string, why = /still takes those, and one that differs from an agreed line, was found in this work, is open and wasn't fixed since\./) => { const v = await w.chat.begin(TAX, { draft: w.s.draft }); await refused(w.chat.report(v, { still: [find] }), /isn't one begin showed you for §shop\/tax/); await refused(w.chat.report(v, { still: [find] }), why); };
  const line = async () => (await w.now()).findings.find((f) => f.id === a)!;
  await w.chat.call({ op: "plan" });
  await w.alone.call({ op: "take" });
  const [own] = await w.alone.reviews(TOTAL, { result: "differs", found: [differs()] });
  const [a, choice] = await w.alone.reviews("A1", { result: "differs", found: [differs(), differs({ kind: "choice" })] });
  await no("find_none"); await no(own!); await no(choice!);
  // Another work's, which this draft doesn't list.
  const other = shop(["fee"]);
  await other.chat.call({ op: "plan" });
  await other.alone.call({ op: "take" });
  const [theirs] = await other.alone.reviews("A1", { result: "differs", found: [differs()] });
  await no(theirs!);
  await w.alone.all();
  await fixes(a!, 1);
  await no(a!, /this one was fixed, and the review of A1 says whether it is still there/);
  // The line's own review says that it is still there: a new round with no fix in it yet, and it can be named again.
  w.s.code("total", 2); w.s.code("tax", 2);
  await w.chat.call({ op: "again" });
  await w.alone.call({ op: "take" });
  await w.alone.reviews("A1", { result: "differs", still: [a!] });
  const second = await line();
  assert.equal(second.round, 2);
  await w.alone.reviews(TAX, { still: [a!] });
  assert.deepEqual(await line(), second);
  await w.alone.all();
  assert.deepEqual((await w.now()).missing, [], "the fix of the round before asks for no other review of the promise that names it");
  // A fix in this round does, once: that review needn't speak of it, for the line's own ends it.
  await fixes(a!, 2);
  w.s.code("total", 3);
  assert.ok((await w.now()).missing.some((m) => m.subject === TAX), "what it names was fixed since");
  await w.chat.call({ op: "again" });
  await w.alone.call({ op: "take" });
  await w.alone.reviews(TAX);
  await w.alone.reviews("A1", { settled: [a!] });
  await no(a!, /this one is settled/);
  await w.alone.all();
  assert.deepEqual((await w.now()).missing, []);
});

test("with no fix on record, a line's review settles what it found once the code it was found on changed: a promise's review that only named it doesn't count as the last that found it, one that was shown it does", async () => {
  // `shown`: the difference is about the promise, so its review is shown it, and found it again on its own code.
  for (const shown of [false, true]) {
    const w = shop(["total", "tax"]), line = () => w.alone.begin("A1", { files: ["src/tax.ts"] });
    await w.chat.call({ op: "plan" });
    await w.alone.call({ op: "take" });
    const [a] = (await w.alone.report(await line(), { result: "differs", found: [differs(shown ? { about: TOTAL } : {})] })).match(/find_[\w-]+/g)!;
    await w.alone.reviews(TOTAL, { still: [a!] });
    await w.alone.all();
    const settles = async () => { await w.chat.call({ op: "again" }); await w.alone.call({ op: "take" }); return w.alone.report(await line(), { settled: [a!] }); };
    w.s.code("tax", 2);
    if (shown) {
      await refused(settles(), /Nothing changed since/);
      w.s.code("total", 2);
    }
    assert.match(await settles().catch((e: Error) => e.message), /Saved: A1 matches/, String(shown));
    assert.equal((await w.now()).findings[0]!.state, "settled-before");
  }
});

test("named under still where begin didn't show it, an accepted one that isn't on its promise yet and one to be changed stay as they are: round, answer and state, and still one question", async () => {
  const typed = [{ kind: "user", id: "aaaa1111", blocks: [] }] as unknown as HEntry[];
  for (const [choice, state] of [["accept", "accepted"], ["change", "to-change"]] as const) {
    const w = shop(["total", "tax"]), chat = new Hands(w.chat.who, (who, call) => review(who, call, () => typed));
    await chat.call({ op: "plan" });
    await w.alone.call({ op: "take" });
    const [a] = await w.alone.reviews("A1", { result: "differs", found: [differs({ about: TOTAL })] });
    await chat.call({ op: "shown", questions: [{ difference: a! }] });
    await chat.call({ op: "answer", answers: [{ difference: a!, choice, text: "As I said", released: true }] });
    const was = (await w.now()).findings, asked = () => w.lines().filter((l) => l.kind === "answer").length, had = asked();
    assert.deepEqual([was.length, was[0]!.state, was[0]!.round, was[0]!.rounds[0]!.answer?.choice], [1, state, 1, choice]);
    assert.match(await w.alone.report(await w.alone.begin(TAX), { still: [a!] }), /Saved: §shop\/tax matches/);
    assert.deepEqual([(await w.now()).findings, asked()], [was, had], choice);
  }
});

test("a second look at a difference that its promise names too can be finished: the line's review ends it, and the promise's then names nothing", async () => {
  const w = shop(["total"]);
  await w.chat.call({ op: "plan" });
  await w.alone.call({ op: "take" });
  const [a] = await w.alone.reviews("A1", { result: "differs", found: [differs()] });
  await w.alone.reviews(TOTAL, { still: [a!] });
  await w.alone.all();
  await w.chat.call({ op: "second_look", difference: a! });
  const eve = w.seat("eve", "alone"), given = await eve.call({ op: "take" });
  assert.match(given, /a second look/);
  await eve.reviews("A1", { mistaken: [{ difference: a!, why: "The numbers are there." }] });
  await refused(eve.reviews(TOTAL, { still: [a!] }), /isn't one begin showed you.*settled/s);
  await eve.reviews(TOTAL);
  await eve.all();
  const end = await w.now();
  assert.deepEqual([end.findings.map((f) => f.state), end.missing], [["settled-mistake"], []]);
});

test("a fix: whoever has it records it, the subject is reviewed again by someone else, and only that round ends", async () => {
  const w = shop(["total", "tax"]);
  await w.chat.call({ op: "plan" });
  await w.alone.call({ op: "take" });
  const [a, b] = await w.alone.reviews(TOTAL, { result: "differs", found: [differs({ line: "A1" }), differs()] });
  await w.alone.reviews(TAX);
  await w.alone.reviews("A1", { result: "differs", still: [a!] });
  await w.alone.reviews("A2");
  await w.alone.all();
  await refused(w.chat.call({ op: "again" }), /Nothing that was reviewed has changed/);
  assert.equal(w.kinds().filter((k) => k === "plan" || k === "again").length, 1);
  await store.locked([w.s.work], () => {
    const add = (fact: Parameters<typeof store.append>[1]) => store.append(w.s.work, fact, { role: "worker", session: "fixer", name: "Ben" }, { draft: "" });
    add({ kind: "sent", items: [{ find: a!, round: 1, to: "fixer", name: "Ben" }] });
    add({ kind: "result", root: w.s.root, items: [{ promise: TOTAL, said: "met", fixes: { find: a!, round: 1 } }] });
  });
  w.s.code("total", 2);
  await refused(w.alone.call({ op: "take" }), /Still missing: §shop\/total/);
  assert.match(await w.chat.call({ op: "again" }), new RegExp(`${TOTAL}: code it was read with changed`));
  const had = w.lines().length;
  await w.chat.call({ op: "again" });
  assert.equal(w.lines().length, had);
  const given = await w.alone.call({ op: "take" });
  assert.match(given, /a second review/);
  assert.match(given, /Fixed by Ben/);
  const v = await w.alone.begin(TOTAL);
  await refused(w.alone.report(v, { result: "differs", still: [b!] }), /was fixed: say whether/);
  await w.alone.report(v, { result: "differs", settled: [a!], still: [b!] });
  const s = await w.now();
  assert.deepEqual(s.findings.map((f) => [f.id === a, f.state, f.round]), [[true, "settled-before", 1], [false, "found", 1]]);
  assert.deepEqual(await w.alone.all(), [["A1"], ["journey"]], "the line whose review named it too, though it is settled; then the journey, last");
  assert.deepEqual((await w.now()).missing, []);
});

test("the last part says that no link crosses the groups and that they share no changed code, so nobody looks for them", async () => {
  const LINKS = /No link crosses the groups\. There is none to look for\./, FILES = /No changed code file is listed by promises of more than one group\. There is none to look for\./;
  const one = shop(["total", "tax"]);
  await one.chat.call({ op: "plan" });
  assert.doesNotMatch(await one.alone.call({ op: "take" }), /No link crosses|No changed code/, "only the last part has them");
  for (const s of [TAX, TOTAL, "A1", "A2"]) await one.alone.reviews(s);
  const last = await one.alone.call({ op: "take" });
  assert.match(last, LINKS); assert.match(last, FILES);
  // Groups of a team, in a repository that says which files changed.
  const names = many(12), w = shop(names, { lines: ["one"] }), git = (...a: string[]) => execFileSync("git", ["-c", "user.name=f", "-c", "user.email=f@example.invalid", ...a], { cwd: w.s.root, stdio: "ignore" });
  git("init", "-q", "-b", "main"); git("add", "src"); git("commit", "-qm", "one"); w.s.code(names[0]!, 2);
  await w.chat.call({ op: "plan" });
  await w.seat("lead", "coordinator").call({ op: "settle", move: [{ ids: [pid(names[11]!)], to: "alone" }] });
  await w.seat("r1").all();
  const given = await w.seat("end", "last").call({ op: "take" });
  assert.match(given, LINKS); assert.match(given, FILES);
});

test("a fixer can't say its own fix is settled; a fix that came after begin asks for a new begin; with nothing changed nothing is settled", async () => {
  const w = shop(["total"]);
  await w.chat.call({ op: "plan" });
  await w.alone.call({ op: "take" });
  const [a] = await w.alone.reviews(TOTAL, { result: "differs", found: [differs()] });
  await w.alone.all();
  const mine = await w.chat.begin(TOTAL, { draft: w.s.draft });
  await refused(w.chat.report(mine, { settled: [a!] }), /Nothing changed since/);
  await store.locked([w.s.work], () => store.append(w.s.work, { kind: "result", root: w.s.root, items: [{ promise: TOTAL, said: "met", fixes: { find: a!, round: 1 } }] }, { role: "chat", session: w.chat.who.session, name: "Chat" }, { draft: "" }));
  await refused(w.chat.report(mine, { result: "differs", still: [a!] }), /moved on since you began/);
  const later = await w.chat.begin(TOTAL, { draft: w.s.draft });
  await refused(w.chat.report(later, { settled: [a!] }), /fixed by you/);
  assert.match(await w.chat.report(later), /Saved/, "who fixed it needn't speak of it");
  assert.equal((await w.now()).findings[0]!.state, "changed");
});

test("an agreed line whose fix changed nothing of the line is still reviewed again", async () => {
  const w = shop(["total"]);
  await w.chat.call({ op: "plan" });
  await w.alone.call({ op: "take" });
  await w.alone.reviews(TOTAL);
  const [a] = await w.alone.reviews("A1", { result: "differs", found: [differs()] });
  await w.alone.all();
  await store.locked([w.s.work], () => store.append(w.s.work, { kind: "result", root: w.s.root, items: [{ promise: TOTAL, said: "met", fixes: { find: a!, round: 1 } }] }, { role: "worker", session: "fixer", name: "Ben" }, { draft: "" }));
  assert.equal(await w.state("A1"), "differs");
  const owed = await w.now();
  assert.deepEqual([owed.missing.map((m) => m.subject), owed.counts.done, owed.counts.again, owed.counts.of], [["A1"], 2, 1, 3], "owed a review, it doesn't count as reviewed, and the mark waits for it");
  await refused(w.seat("r2", "alone").call({ op: "take" }), /Still missing: A1/);
  assert.match(await w.chat.call({ op: "again" }), /A1: a difference on it was fixed/);
  const given = await w.alone.call({ op: "take" });
  assert.ok(given.includes(a!));
  await w.alone.reviews("A1", { settled: [a!] });
  await w.alone.all();
  assert.deepEqual((await w.now()).missing, []);
  assert.equal((await w.now()).findings[0]!.state, "settled-before");
});

test("what changed after its review is given to nobody until the chat calls again: plan, status and the refusal of take say so, and only then", async () => {
  const w = shop(["total", "tax"]), FIRST = /spec_review with op "again"/, lead = w.seat("lead", "coordinator");
  const says = async () => [await w.chat.call({ op: "plan" }), await w.chat.call({ op: "status" })];
  const call = (who: string, ids: string, have: string) => `${who} spec_review with op "again" first: until then no reviewer is given ${ids}, which ${have} to be reviewed again.`;
  for (const t of await says()) assert.doesNotMatch(t, FIRST, "a first review");
  await w.alone.call({ op: "take" });
  await w.alone.reviews(TAX);
  for (const t of await says()) assert.doesNotMatch(t, FIRST, "half of a first review");
  await w.alone.all();
  for (const t of await says()) assert.doesNotMatch(t, FIRST, "all reviewed");
  w.s.code("total", 2);
  const [plan, status] = await says() as [string, string];
  assert.ok(plan.endsWith(`\n\n${call("Call", TOTAL, "has")}\n\nStart one worker with review: "${w.s.draft}" (it built, coordinated and wrote none of it).`), plan);
  assert.ok(status.includes(`To review again: ${TOTAL} (its code changed since its review: src/total.ts); the journey as a whole (the journey: what it was reviewed on has changed). ${call("Call", TOTAL, "has")}`), status);
  assert.ok((await lead.call({ op: "status" })).includes(call("The chat has to call", TOTAL, "has")));
  const next = w.seat("next", "alone");
  await refused(next.call({ op: "take" }), new RegExp(`Still missing: ${TOTAL}\\. The chat has to call spec_review with op "again" first: .* End your turn and say so\\.`));
  // Called as they say, it is given out, and nothing says it any more.
  await w.chat.call({ op: "again" });
  for (const t of await says()) assert.doesNotMatch(t, FIRST, "asked for");
  assert.match(await next.call({ op: "take" }), /a second review in group/);
  await next.all();
  // One changed again and one never reviewed: only the first needs the call.
  w.s.code("tax", 3);
  w.s.list([...w.s.lines, "in colour"]);
  for (const t of await says()) assert.ok(t.includes(call("Call", TAX, "has")), t);
  w.s.code("total", 3);
  for (const t of await says()) assert.ok(t.includes(call("Call", `${TAX}, ${TOTAL}`, "have")), t);
  // While its list is gone, again is refused as plan is: status doesn't send the chat there.
  w.s.list([]);
  assert.doesNotMatch(await w.chat.call({ op: "status" }), FIRST);
});
test("a set that changes: what there is keeps its place and its reviews, and the journey is asked again", async () => {
  const w = shop(["total"]);
  await w.chat.call({ op: "plan" });
  await w.alone.all();
  w.s.adds("tax", "The tax is shown.");
  await refused(w.alone.call({ op: "take" }), /call plan again/);
  assert.match(await w.chat.call({ op: "plan" }), /Settled: 1 group/);
  assert.deepEqual([await w.state(TOTAL), await w.state(TAX), await w.state("journey")], ["matches", "never", "words"]);
  assert.deepEqual(await w.alone.all(), [[TAX], ["journey"]]);
});

test("again divides anew by itself when the list or the promises grew, and says what has no result yet", async () => {
  const w = shop(["total"]);
  await w.chat.call({ op: "plan" });
  await w.alone.all();
  w.s.list([...w.s.lines, "the total is in bold"]);
  const said = await w.chat.call({ op: "again" });
  assert.match(said, /^With no result yet: A2\.\nThen the journey/);
  assert.equal(await w.chat.call({ op: "again" }), said);
  assert.deepEqual([w.kinds().filter((k) => k === "plan").length, w.kinds().filter((k) => k === "again").length], [2, 0]);
  assert.deepEqual(await w.alone.all(), [["A2", "journey"]]);
  w.s.says("total", "The total, reworded.");
  w.s.adds("tax", "The tax is shown.");
  assert.match(await w.chat.call({ op: "again" }), /To be reviewed again:\n- §shop\/total: its words changed\nWith no result yet: §shop\/tax\./);
  assert.deepEqual(await w.alone.all(), [[TOTAL, TAX], ["journey"]]);
  assert.deepEqual((await w.now()).missing, []);
});

test("a second chat gets the division there is; a copy of the draft that came to differ is reviewed apart", async () => {
  const w = shop(["total"]), copy = shop(["total"], { draft: w.s.draft, work: w.s.work });
  await w.chat.call({ op: "plan" });
  assert.match(await w.as(w.s.chat("someone-else")).call({ op: "plan" }), /Settled/);
  assert.equal(w.kinds().filter((k) => k === "plan").length, 1);
  await w.alone.all();
  assert.deepEqual((await w.now()).missing, []);
  copy.s.says("total", "The total is shown otherwise.");
  assert.match((await copy.now()).missing[0]!.why, /isn't divided/);
  await copy.chat.call({ op: "plan" });
  assert.equal(await copy.state(TOTAL), "never");
  assert.equal(await w.state(TOTAL), "matches");
});

test("a difference in an earlier work's promise is shown to its follow-up, whose review settles it there too", async () => {
  const w = shop(["total"]);
  await w.chat.call({ op: "plan" });
  await w.alone.call({ op: "take" });
  const [a] = await w.alone.reviews(TOTAL, { result: "differs", found: [differs()] });
  const later = shop(["total"], { rec: { total: { openFindings: [a!] } } });
  later.s.record("total", {});
  await later.chat.call({ op: "plan" });
  assert.ok((await later.alone.call({ op: "take" })).includes(a!));
  later.s.code("total", 2);
  await later.alone.reviews(TOTAL, { settled: [a!] });
  const first = (await w.now()).findings[0]!, there = (await later.now()).findings[0]!;
  assert.deepEqual([first.state, first.work, there.state, there.work], ["settled-before", w.s.work, "settled-before", w.s.work]);
  assert.equal(later.lines().filter((l) => l.kind === "review").length, 1);
  assert.equal(w.lines().at(-1)!.kind, "from");
  // As if Sova had stopped after the review was saved and before the first work was told.
  await store.locked([w.s.work], () => { const file = join(scratchAgentDir, "sova/spec-work", `${w.s.work}.jsonl`), text = readFileSync(file, "utf8").trimEnd(); writeFileSync(file, `${text.slice(0, text.lastIndexOf("\n"))}\n`); });
  assert.equal((await w.now()).findings[0]!.state, "found");
  await later.chat.call({ op: "plan" });
  await later.chat.call({ op: "plan" });
  assert.deepEqual([(await w.now()).findings[0]!.state, w.lines().filter((l) => l.kind === "from").length], ["settled-before", 1]);
});

test("a damaged record refuses every call and says so; one that isn't there yet has nothing to report on", async () => {
  const w = shop(["total"]);
  await refused(w.chat.call({ op: "status" }), /Nothing is on record/);
  await w.chat.call({ op: "plan" });
  appendFileSync(join(scratchAgentDir, "sova/spec-work", `${w.s.work}.jsonl`), "{oops}\n");
  await refused(w.alone.call({ op: "take" }), /damaged/);
  await refused(w.chat.call({ op: "plan" }), /damaged/);
  const seat = await seatFor(w.chat.who, { draft: w.s.draft, duty: "alone" });
  assert.ok("refused" in seat && /damaged/.test(seat.refused), "and no reviewer is started on it");
});

test("of several drafts a call with no name is of the one that is this chat's: never by guess where two are, or none", async () => {
  const main = shop(["total"]), tree = shop(["tax"]), me = "01a2b3c4-aaaa-7bbb-8ccc-0000000000ff", none = (k: number) => assert.equal(main.lines().length + tree.lines().length, k);
  const heads = (w: typeof main, chat: string) => w.s.put(join(w.s.dir, "agreed.md"), `Replies are message ids in chat ${chat}.\n\n- A1. You said (bbbb2222): "in numbers".\n`);
  const both = main.as({ ...main.s.chat(me), roots: [main.s.root, tree.s.root] }), ben = main.as({ ...main.s.worker("ben"), chat: me, roots: [main.s.root, tree.s.root] });
  await refused(both.call({ op: "plan" }), /Name the draft/);
  heads(tree, me);
  none(0);
  assert.match(await both.call({ op: "plan" }), /tax/);
  await ben.call({ op: "result", results: [{ id: TAX, result: "met" }] });
  assert.ok(tree.kinds().includes("result"), "its worker's call too");
  assert.equal(main.lines().length, 0);
  // Its own folder has one of its own as well: it has to say which.
  heads(main, me);
  await refused(both.call({ op: "plan" }), new RegExp(`${main.s.draft} in .*${tree.s.draft} in`));
  heads(main, "01a2b3c4-aaaa-7bbb-8ccc-0000000000ee");
  assert.match(await both.call({ op: "status" }), /tax/);
  // One it took over and wrote on is its own from then.
  await both.call({ op: "plan", draft: main.s.draft });
  await refused(both.call({ op: "status" }), /Name the draft/);
});

test("a call names its draft where it has to, and only in a folder of its own", async () => {
  const w = shop(["total"]), other = shop(["tax"]);
  const both = w.as({ ...w.chat.who, roots: [w.s.root, other.s.root] });
  await refused(both.call({ op: "plan" }), new RegExp(`${w.s.draft} in .*${other.s.draft} in`));
  assert.match(await both.call({ op: "plan", draft: other.s.draft }), /Settled/);
  await refused(w.chat.call({ op: "plan", draft: other.s.draft }), /There is no draft/);
  await refused(w.chat.call({ op: "plan", root: other.s.root }), /outside this session's folder/);
});

test("an older draft gets its identity with the first thing recorded, and keeps it", async () => {
  const w = shop(["total"], { work: null });
  assert.equal((JSON.parse(readFileSync(join(w.s.dir, "draft.json"), "utf8")) as { work?: string }).work, undefined);
  const got = await seatFor(w.chat.who, { draft: w.s.draft, duty: "alone" });
  assert.ok("seat" in got && got.seat.work === w.s.work && /^wk_[\w-]{36}$/.test(w.s.work));
  await w.chat.call({ op: "plan" });
  assert.equal("seat" in got && got.seat.work, w.s.work);
  assert.deepEqual(readdirSync(join(w.s.root, ".sova/spec/drafts")), [w.s.draft], "no lock is left");
  assert.ok("refused" in await seatFor(w.chat.who, { draft: "nowhere", duty: "alone" }));
  assert.ok("refused" in await seatFor(w.s.worker("b1"), { draft: w.s.draft, duty: "alone" }));
});

test("a review of the official promise is the chat's own record, and says nothing of a draft", async () => {
  const w = shop(["total"]);
  const said = await w.chat.call({ op: "begin", id: TOTAL });
  assert.match(said, new RegExp(`official promise. ${w.s.draft} changes it too`));
  const v = /report with version ([\w-]+)/.exec(said)![1]!;
  assert.equal(await w.chat.begin(TOTAL), v);
  await w.chat.report(v, { result: "differs", found: [differs({ kind: "stale" })] });
  assert.ok(v.startsWith("chat_"));
  await w.chat.call({ op: "plan" });
  assert.equal(await w.state(TOTAL), "never");
  assert.equal((await w.now()).findings.length, 0);
});

test("the last reviewer is shown changed code that promises of several groups list, and is told when Git can't say", async () => {
  const names = many(12), w = shop(names, { rec: Object.fromEntries(names.map((x) => [x, { code: ["src/all.ts", `src/${x}.ts`] }])) }), git = (...a: string[]) => execFileSync("git", ["-c", "user.name=f", "-c", "user.email=f@example.invalid", ...a], { cwd: w.s.root, stdio: "pipe" });
  w.s.put("src/all.ts", "1");
  await w.chat.call({ op: "plan" });
  await w.seat("lead", "coordinator").call({ op: "settle" });
  await w.seat("r1").all();
  assert.match(await w.seat("end", "last").call({ op: "take" }), /can't be told/);
  writeFileSync(join(w.s.root, ".gitignore"), ".sova/spec/drafts/\n");
  git("init", "-q", "-b", "main"); git("add", "-A"); git("commit", "-qm", "one"); git("checkout", "-qb", "feat");
  w.s.put("src/all.ts", "2");
  const said = await w.seat("end", "last").call({ op: "take" });
  assert.match(said, /^src\/all\.ts: §shop\/p-aa, /m);
  assert.doesNotMatch(said, /^src\/p-aa\.ts: /m);
  rmSync(join(w.s.root, ".git"), { recursive: true });
});

test("a draft whose folder can't be read: said, never thrown; what is on record stays to be seen, and no mark is given", { skip: process.getuid?.() === 0 }, async () => {
  const w = shop(["total"]);
  await w.chat.call({ op: "plan" });
  await w.alone.call({ op: "take" });
  await w.alone.reviews(TOTAL, { result: "differs", found: [differs()] });
  for (const part of ["spec", "base", "reports"]) {
    const at = join(w.s.dir, part);
    w.s.put(join(w.s.dir, "reports/x.md"), "x");
    chmodSync(at, 0o000);
    try {
      const s = await w.now();
      assert.deepEqual([s.subjects.filter((x) => x.kind === "promise").map((x) => x.subject), s.findings.length], [[TOTAL], 1], part);
      if (part !== "reports") assert.match(s.missing[0]!.why, /^the draft can't be read whole/, part);
      assert.match(await w.chat.call({ op: "status" }), part === "reports" ? /No result yet/ : /can't be read whole/);
    } finally { chmodSync(at, 0o755); }
  }
});

test("the agreed list alone is gone or emptied: its lines are held against the kept one, nothing is divided without it, and back it is as before", async () => {
  const w = shop(["total"]), at = join(w.s.dir, "agreed.md"), list = readFileSync(at, "utf8");
  await w.chat.call({ op: "plan" });
  await w.alone.all();
  const was = await w.now(), seen = (s: Standing) => [s.subjects.map((x) => [x.subject, x.state]), s.counts, s.plan!.covers];
  assert.equal(was.counts.done, 3);
  for (const gone of [() => rmSync(at), () => writeFileSync(at, "")]) {
    gone();
    const s = await w.now();
    assert.deepEqual(seen(s), seen(was));
    assert.deepEqual(s.missing, [{ why: "its agreed list is gone: put agreed.md back" }]);
    await refused(w.chat.call({ op: "plan", draft: w.s.draft }), /list is gone/);
    w.s.says("total", "The total, said otherwise.");
    assert.deepEqual((await w.now()).subjects.map((x) => x.state), ["words", "matches", "words"], "a promise reworded since still says so");
    w.s.says("total", "The total is shown in words and numbers.");
    writeFileSync(at, list);
    assert.deepEqual([seen(await w.now()), (await w.now()).missing], [seen(was), []]);
  }
  const never = shop(["tax"], { first: false });
  rmSync(join(never.s.dir, "agreed.md"));
  await never.chat.call({ op: "plan", draft: never.s.draft });
  assert.deepEqual((await never.now()).subjects.map((x) => x.subject), [TAX, "journey"]);
});

test("ten short promises in three new areas are one reviewer's work: their headings are only titles, and are reviewed with them", async () => {
  const names = ["date.set", "list.order", "list.used", "used.hide", "used.back", "week.apart", "week.window", "week.order", "week.undated", "week.used"];
  const w = shop(names, { lines: ["it is quick"], bare: ["date", "used", "week"] });
  assert.match(await w.chat.call({ op: "plan" }), /Settled: 1 group/);
  const s = await w.now(), heads = ["date", "used", "week"].map(pid);
  assert.equal(s.subjects.filter((x) => x.kind === "promise").length, 13);
  for (const h of heads) assert.ok(s.plan!.groups[0]!.promises.includes(h), h);
  await w.alone.all();
  assert.deepEqual((await w.now()).missing, []);
  // One with words of its own counts as any promise does.
  const full = shop([...names, "list"], { lines: ["it is quick"] });
  assert.match(await full.chat.call({ op: "plan" }), /Proposed, not settled: 2 groups/);
});

test("the journey goes by who is in which group: a promise moved after it asks for it again, the same division settled again doesn't", async () => {
  const names = many(14), w = shop(names, { lines: ["it is quick"], rec: { [names[0]!]: { requires: [pid(names[1]!)] } } }), lead = w.seat("lead", "coordinator"), last = w.seat("end", "last");
  await w.chat.call({ op: "plan" });
  await lead.call({ op: "settle" });
  await w.seat("r1").all();
  await last.all();
  assert.deepEqual((await w.now()).missing, []);
  await lead.call({ op: "settle" });
  assert.deepEqual((await w.now()).missing, [], "nothing moved");
  const to = (await w.now()).plan!.groups.find((g) => !g.promises.includes(pid(names[1]!)))!.g;
  await lead.call({ op: "settle", move: [{ ids: [pid(names[1]!)], to }] });
  const s = await w.now();
  assert.deepEqual([s.missing.map((m) => m.subject), s.links.of.length], [["journey"], 1]);
  await w.chat.call({ op: "again" });
  assert.match(await last.call({ op: "take" }), /L1: /);
});

test("one result for each thing given out: a second begin of it is good for nothing once it has one, and the refusal says where a later find goes", async () => {
  const w = shop(["total", "tax"]);
  await w.chat.call({ op: "plan" });
  await w.alone.call({ op: "take" });
  const first = await w.alone.begin(TOTAL), other = await w.alone.begin(TOTAL, { files: ["src/tax.ts"] });
  assert.notEqual(first, other);
  const said = await w.alone.report(first);
  await refused(w.alone.report(other, { result: "differs", found: [differs()] }), new RegExp(`${TOTAL} has your result already: matches\\..*second look.*once something changed`));
  await w.alone.all();
  await refused(w.alone.report(other), /has your result already/);
  assert.equal((await w.alone.report(first)).split("\n")[0], said.split("\n")[0], "the same call again is answered as before");
  assert.deepEqual([(await w.now()).missing, (await w.now()).subjects.find((x) => x.subject === TOTAL)!.reviews.length], [[], 1]);
  // Given out anew it takes a new one.
  w.s.code("total", 2);
  await w.chat.call({ op: "again" });
  await w.alone.call({ op: "take" });
  await w.alone.reviews(TOTAL);
  assert.equal((await w.now()).subjects.find((x) => x.subject === TOTAL)!.reviews.length, 2);
});

test("never more than six hold work: a seventh takes the place of one that isn't running, which gets nothing back while they are six", async () => {
  const w = shop(many(75), { lines: ["it is quick"] }), crew = Array.from({ length: 8 }, (_, i) => w.seat(`r${i + 1}`)), runs = (k: number, on = true) => (on ? running.add(crew[k]!.who.session) : running.delete(crew[k]!.who.session));
  await w.chat.call({ op: "plan" });
  await w.seat("lead", "coordinator").call({ op: "settle" });
  for (let k = 0; k < 6; k++) { runs(k); await crew[k]!.call({ op: "take" }); }
  const done = pid(many(75)[0]!), holds = async () => new Set((await w.now()).groups.flatMap((g) => g.reviewers.filter((r) => r.holds).map((r) => r.name)));
  await crew[0]!.reviews(done);
  runs(6);
  await refused(crew[6]!.call({ op: "take" }), /6 reviewers are at work/);
  runs(0, false);
  assert.match(await crew[6]!.call({ op: "take" }), /group g7/);
  assert.deepEqual([...await holds()].sort(), ["r2", "r3", "r4", "r5", "r6", "r7"]);
  runs(0);
  await refused(crew[0]!.call({ op: "take" }), /6 reviewers are at work/);
  await refused(crew[0]!.call({ op: "begin", id: pid(many(75)[1]!) }), /wasn't given to you|nothing more/);
  assert.match(await crew[1]!.call({ op: "take" }), /group g2/, "one that goes on goes on");
  assert.ok((await w.now()).subjects.find((x) => x.subject === done)!.current, "what it had reported stays");
  // With one of them done there is room again, and what it left is free.
  runs(6, false);
  await w.chat.call({ op: "release", reviewer: "r7" });
  assert.match(await crew[0]!.call({ op: "take" }), /group g1/);
});
