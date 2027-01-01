// The lists of open differences on a draft's records, and when what a draft holds is saved.
import { dropScratchAgentDir } from "../testing/scratch-agent-dir";
import assert from "node:assert/strict";
import { appendFileSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";
import type { LedgerCaller, Standing } from "../../shared/spec-ledger";
import type { Git } from "../../pi-config/extensions/worktrees/git.ts";
import { stateRoot } from "../state-root";
import { removeTree } from "../worktree-remove";
import { beforeRemoval, keptDraft, prepareMark, saveSnapshot, standing, wantedLists, worksOf } from "./index";
import { review } from "./tool";
import { store } from "./works";
import { differs, Hands, pid, Shop } from "./work.test.helper";

const shops: Shop[] = [];
after(() => { for (const s of shops) s.drop(); dropScratchAgentDir(); });
const TOTAL = pid("total"), TAX = pid("tax"), FAR = "find_00000000-0000-4000-8000-000000000001";
let n = 0;
function shop(names: string[], o: ConstructorParameters<typeof Shop>[1] = {}) {
  const s = new Shop(names, { draft: `lists-${++n}`, ...o }), id = `c${n}`;
  shops.push(s);
  const chat = new Hands(s.chat(id), review), reviewer = new Hands({ ...s.seat(`${id}-r`), chat: id }, review);
  return {
    s, id, chat, reviewer,
    async found(name: string, ...more: Parameters<typeof differs>[0][]) { await chat.call({ op: "plan" }); await reviewer.call({ op: "take" }); return reviewer.reviews(pid(name), { result: "differs", found: more.map((m) => differs(m)) }); },
    write: () => chat.call({ op: "write_open" }),
    list: (name: string) => (JSON.parse(readFileSync(join(s.dir, `spec/claims/shop/${name.split("/").at(-1)!.split(".")[0]}.json`), "utf8")) as Record<string, { openFindings?: string[] }>)[name.startsWith("§") ? name : pid(name)]?.openFindings,
    now: async () => (await standing({ root: s.root, draft: s.draft, work: s.work }, { needed: true })) as Standing,
    fix: (find: string, at: string) => store.locked([s.work], () => store.append(s.work, { kind: "result", root: s.root, items: [{ promise: at, said: "met", fixes: { find, round: 1 } }] }, { role: "worker", session: "fixer", name: "Ben" }, { draft: "" })),
  };
}

test("each open difference stands on its promise by its id; a choice doesn't; one that is settled here comes off; written again nothing moves", async () => {
  const w = shop(["total", "tax"]), ids = await w.found("total", {}, { kind: "choice" }, { kind: "stale" });
  assert.match(await w.write(), /§shop\/total \(2 added\)/);
  assert.deepEqual(w.list("total"), [ids[0], ids[2]].sort());
  assert.equal(w.list("tax"), undefined);
  assert.match(await w.write(), /Nothing changed/);
  await w.fix(ids[0]!, TOTAL);
  w.s.record("total", { openFindings: w.list("total") });
  w.s.code("total", 2);
  await w.chat.call({ op: "again" });
  await w.reviewer.reviews(TAX);
  await w.reviewer.reviews("A1");
  await w.reviewer.reviews("A2");
  await w.reviewer.call({ op: "take" });
  await w.reviewer.reviews(TOTAL, { result: "differs", settled: [ids[0]!], still: [ids[2]!] });
  assert.match(await w.write(), /1 taken off/);
  assert.deepEqual(w.list("total"), [ids[2]]);
});

test("writing the lists puts no review out of date, and the mark's own question finds them right", async () => {
  const w = shop(["total"]), [a] = await w.found("total", {});
  await w.reviewer.all();
  await w.write();
  assert.deepEqual((await w.now()).missing, []);
  const want = (await wantedLists(w.s))({ base: {}, now: { [TOTAL]: [a!] }, records: new Set([TOTAL]) }).lists;
  assert.deepEqual(want, { [TOTAL]: [a] });
});

test("an id nobody here knows stays, wherever it stands; one written by hand that is known, and isn't open there, goes", async () => {
  const w = shop(["total", "tax"]), [a] = await w.found("total", {}), wanted = await wantedLists(w.s), want = (r: Parameters<typeof wanted>[0]) => wanted(r).lists, records = new Set([TOTAL, TAX]);
  assert.deepEqual(want({ base: { [TAX]: [FAR] }, now: {}, records }), { [TAX]: [FAR], [TOTAL]: [a] });
  assert.deepEqual(want({ base: {}, now: { [TAX]: [FAR, a!] }, records }), { [TAX]: [FAR], [TOTAL]: [a] });
});

test("a difference on a promise the draft removes goes to its area's heading", async () => {
  const w = shop(["shop.total"]), [a] = await w.found("shop.total", {});
  w.s.says("shop.total", null);
  assert.deepEqual((await wantedLists(w.s))({ base: { [pid("shop.total")]: [FAR] }, now: {}, records: new Set(["§shop/shop"]) }).lists, { "§shop/shop": [FAR, a].sort() });
});

test("one an earlier work left open stays in every draft but the one that has what settled it", async () => {
  const first = shop(["total"]), [a] = await first.found("total", {}), base = { [TOTAL]: [a!] }, records = new Set([TOTAL]);
  const later = shop(["total"], { rec: { total: { openFindings: [a!] } } }), other = shop(["total"], { rec: { total: { openFindings: [a!] } } });
  await later.chat.call({ op: "plan" });
  await other.chat.call({ op: "plan" });
  await later.reviewer.call({ op: "take" });
  later.s.code("total", 2);
  await later.reviewer.reviews(TOTAL, { settled: [a!] });
  assert.deepEqual((await wantedLists(later.s))({ base, now: base, records }).lists, {});
  assert.deepEqual((await wantedLists(other.s))({ base, now: base, records }).lists, base);
});

test("an accept settles in the draft that has its decision, there and in the work it was found in", async () => {
  const first = shop(["total"]), [a] = await first.found("total", {}), dec = "dec_00000000-0000-4000-8000-000000000001", source = { from: "reply" as const, session: "c" }, at = { find: a!, round: 1, source };
  await store.locked([first.s.work], () => store.append(first.s.work, { kind: "answer", items: [{ ...at, step: "asked" }, { ...at, step: "given", choice: "accept", decision: dec }, { ...at, step: "released", decision: dec }] }, { role: "chat", session: "c", chat: "c" }, { draft: "" }));
  assert.equal((await first.now()).findings[0]!.state, "accepted");
  const later = shop(["total"], { rec: { total: { openFindings: [a!], decisions: [{ id: dec }] } } }), base = { [TOTAL]: [a!] };
  later.s.words.get("total")!.recWas = { code: ["src/total.ts"], openFindings: [a!] };
  later.s.writes();
  later.s.json();
  await later.chat.call({ op: "plan" });
  assert.deepEqual((await wantedLists(later.s))({ base, now: base, records: new Set([TOTAL]) }).lists, {});
  assert.equal((await first.now()).findings[0]!.state, "settled-accepted");
});

test("what a draft holds is saved at a turn's end for the chat it is of, in what changed; the list whole, however long", async () => {
  const long = "x".repeat(90_000), w = shop(["total"], { lines: [long] }), me: LedgerCaller = { ...w.chat.who, session: "01a2b3c4-aaaa-7bbb-8ccc-000000000001", chat: "01a2b3c4-aaaa-7bbb-8ccc-000000000001" };
  await saveSnapshot(w.chat.who, "turn-end");
  assert.equal(await keptDraft(w.s.work, w.s.root), null, "its list names another chat");
  await saveSnapshot(me, "turn-end");
  await saveSnapshot(me, "turn-end");
  const lines = () => { const got = store.read(w.s.work); return got && "lines" in got ? got.lines : []; };
  assert.equal(lines().length, 1);
  w.s.says("total", "The total, said otherwise.");
  await saveSnapshot(me, "turn-end");
  const last = lines().at(-1)!;
  assert.ok(last.kind === "snapshot" && last.rows && !last.list);
  const kept = await keptDraft(w.s.work, w.s.root);
  assert.ok(kept && "was" in kept && kept.list!.text.includes(long) && kept.was.firstWording && kept.was.promises && !kept.was.division);
  assert.deepEqual((await worksOf(me.session, [])).map((x) => x.work), [], "saving it says nothing of who wrote");
  assert.deepEqual((await worksOf("nobody", [w.s.root])).map((x) => [x.work, x.wrote]), [[w.s.work, undefined]]);
  await saveSnapshot(w.chat.who, "turn-end", [{ root: w.s.root, draft: w.s.draft, at: Date.now() }]);
  assert.equal(lines().length, 2, "once it touched the draft itself, it is saved for it too, and nothing had changed");
});

test("before a worktree goes, what its drafts hold is saved; afterwards nothing is missing", async () => {
  const w = shop(["total"]);
  await w.chat.call({ op: "plan" });
  await w.reviewer.all();
  w.s.adds("tax", "The tax is shown.");
  await beforeRemoval(w.s.root);
  w.s.drop();
  const kept = await keptDraft(w.s.work, w.s.root);
  assert.ok(kept && "was" in kept);
  assert.deepEqual(kept.rows!.rows.map((r) => [r.id, r.change]), [[TAX, "added"], [TOTAL, "rewritten"]]);
  const s = await w.now();
  assert.deepEqual([s.completed?.counts.matches, s.subjects.find((x) => x.subject === TOTAL)!.outdated], [1, undefined]);
});

test("whichever way Sova removes a folder, what its drafts hold is saved first; a save that can't be made is said and keeps nothing there", async () => {
  const git = (folder: string): Git => async (args) => { if (args[1] === "remove") rmSync(folder, { recursive: true }); return { code: 0, stdout: "", stderr: "" }; };
  const go = (w: { s: Shop }) => removeTree({ path: w.s.root, main: "/", git: git(w.s.root) });
  const w = shop(["total"]), broken = shop(["total"]), warn = console.warn, said: string[] = [];
  for (const x of [w, broken]) { await x.chat.call({ op: "plan" }); x.s.adds("tax", "The tax is shown."); x.s.list(["the total is in numbers too", "the tax is shown apart"]); }
  assert.deepEqual(await go(w), { state: "removed" });
  const kept = await keptDraft(w.s.work, w.s.root);
  assert.ok(kept && "was" in kept);
  assert.deepEqual([kept.rows!.rows.map((r) => r.id), kept.list!.text.includes("A2.")], [[TAX, TOTAL], true]);
  appendFileSync(join(stateRoot(), "spec-work", `${broken.s.work}.jsonl`), "{\n");
  console.warn = (...a: unknown[]) => { said.push(a.join(" ")); };
  try { assert.deepEqual(await go(broken), { state: "removed" }); } finally { console.warn = warn; }
  assert.match(said.join("\n"), new RegExp(`without a last save of its draft ${broken.s.draft}: .*damaged`));
});

test("a draft caught while its folder is being deleted loses no promise from what is kept; one that was really taken out is saved so", async () => {
  const w = shop(["total", "tax"]), rows = async () => { const k = await keptDraft(w.s.work, w.s.root); return k && "rows" in k ? k.rows!.rows.map((r) => `${r.id} ${r.change}`) : k; };
  await w.chat.call({ op: "plan" });
  const was = await rows();
  for (const x of ["md", "json"]) rmSync(join(w.s.dir, `spec/claims/shop/total.${x}`));
  const saved = beforeRemoval(w.s.root);
  await new Promise((done) => setTimeout(done, 60));
  rmSync(join(w.s.dir, "spec/claims"), { recursive: true });
  await saved;
  assert.deepEqual(await rows(), was, "it was still going");
  w.s.says("total", null);
  await beforeRemoval(w.s.root);
  assert.deepEqual(await rows(), [`${TAX} rewritten`, `${TOTAL} removed`]);
});

test("the answer names an area's heading among the records it wrote, for it needs a note too; a promise alone is not called one", async () => {
  const w = shop(["box.total", "box.tax"], { lines: ["it is quick"] }), HEAD = "\u00a7shop/box";
  await w.found("box.total", {});
  const first = await w.write();
  assert.match(first, /Record your notes after this\.$/);
  assert.doesNotMatch(first, /heading/);
  await w.reviewer.reviews(pid("box.tax"));
  const [b] = await w.reviewer.reviews("A1", { result: "differs", found: [differs()] });
  assert.match(await w.write(), new RegExp(`${HEAD} \\(1 added\\)\\. Record your notes after this\\. ${HEAD} is an area's heading: it needs your note too, like any promise\\.$`));
  assert.deepEqual(JSON.parse(readFileSync(join(w.s.dir, "spec/claims/shop/box.json"), "utf8"))[HEAD].openFindings, [b]);
});

test("where no heading is there for it, the lists and the mark name the one to add, and no promise gets the difference; once added it is there", async () => {
  const w = shop(["total", "tax"], { lines: ["it is quick"] }), HEAD = "\u00a7shop/shop", add = () => { w.s.put(`${w.s.dir}/spec/claims/shop/shop.md`, `# ${HEAD} — Shop\n`); w.s.put(`${w.s.dir}/spec/claims/shop/shop.json`, JSON.stringify({ [HEAD]: { kind: "behavior", code: [] } })); };
  await w.found("total", {});
  await w.reviewer.reviews(TAX);
  const [b] = await w.reviewer.reviews("A1", { result: "differs", found: [differs()] });
  await w.reviewer.all();
  const named = new RegExp(`Add ${HEAD} to the draft first`);
  await assert.rejects(w.write(), named);
  assert.deepEqual([w.list("total"), w.list("tax")], [undefined, undefined], "nothing was written");
  const mark = await prepareMark({ root: w.s.root, branch: "feat/x", commit: "c", by: w.chat.who, drafts: [w.s.draft] });
  assert.match("refused" in mark ? mark.refused : "", named);
  add();
  await w.write();
  assert.deepEqual([w.list(HEAD), w.list("tax")], [[b], undefined]);
});

test("a promise the draft removes that stands alone: its open difference waits for the heading too, also one nobody here knows", async () => {
  const w = shop(["total", "tax"]), { lists, lacks } = (await wantedLists(w.s))({ base: { [pid("gone")]: [FAR] }, now: {}, records: new Set([TOTAL, TAX]) });
  assert.deepEqual([lists, lacks], [{}, ["\u00a7shop/shop"]]);
});
