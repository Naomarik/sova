// The file of a record: what a stop in the middle leaves, what damage does, and that a reading changes nothing.
import { dropScratchAgentDir, scratchAgentDir } from "../testing/scratch-agent-dir";
import assert from "node:assert/strict";
import { appendFileSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";
import type { LedgerFact, LineBy } from "../../shared/spec-ledger";
import { isUnread, LedgerBroken, LedgerStore } from "./store";

after(dropScratchAgentDir);
const by: LineBy = { role: "chat", session: "s1", chat: "s1", name: "Chat" };
let n = 0;
function fresh() {
  const dir = join(scratchAgentDir, `works-${++n}`), work = "wk_1", file = join(dir, `${work}.jsonl`);
  const open = () => new LedgerStore(() => dir), store = open();
  const add = (fact: LedgerFact, s = store) => s.locked([work], () => s.append(work, fact, by, { draft: "prices", made: "2027-01-01T08:00:00Z" }));
  const kinds = (s = store) => { const l = s.read(work); return l && !isUnread(l) ? l.lines.map((x) => `${x.seq} ${x.kind}`) : l; };
  return { dir, work, file, store, open, add, kinds, text: () => readFileSync(file, "utf8") };
}
const again = (root = "/r"): LedgerFact => ({ kind: "again", root, subjects: ["A1"] });

test("a record begins with its header and its first fact, for its owner alone; facts are numbered by their line", async () => {
  const w = fresh();
  assert.equal(w.store.read(w.work), null);
  await w.add(again());
  await w.add(again("/q"));
  assert.deepEqual(w.kinds(), ["2 again", "3 again"]);
  assert.deepEqual(w.kinds(w.open()), ["2 again", "3 again"], "and so after a restart");
  assert.equal(statSync(w.file).mode & 0o777, 0o600);
  const [header] = w.text().split("\n");
  assert.equal(JSON.parse(header!).draft, "prices");
});

test("a cut-off last line is passed over by a reading, and taken away by the next write", async () => {
  const w = fresh();
  await w.add(again());
  appendFileSync(w.file, '{"seq":3,"kind":"ag');
  const before = w.text(), s = w.open();
  assert.deepEqual(w.kinds(s), ["2 again"]);
  assert.equal(w.text(), before, "reading mended nothing");
  await w.add({ kind: "nobody", root: "/r", promise: "p", why: "w" }, s);
  assert.deepEqual(w.kinds(w.open()), ["2 again", "3 nobody"]);
});

test("a file cut off inside its first line, or empty, is no record yet: the next write starts it", async () => {
  for (const left of ["", '{"v":1,"wor']) {
    const w = fresh();
    mkdirSync(w.dir, { recursive: true });
    writeFileSync(w.file, left);
    assert.equal(w.store.read(w.work), null);
    assert.equal(w.text(), left);
    await w.add(again());
    assert.deepEqual(w.kinds(w.open()), ["2 again"]);
  }
});

for (const [what, line] of [["doesn't parse", "{nonsense}"], ["has another's number", '{"seq":9,"at":"x","by":{"role":"server"},"kind":"again"}'], ["has no kind", '{"seq":3,"at":"x","by":{"role":"server"}}']] as const)
  test(`a whole line that ${what} makes the record damaged: said, never written to again`, async () => {
    const w = fresh();
    await w.add(again());
    appendFileSync(w.file, `${line}\n`);
    const before = w.text(), s = w.open(), got = s.read(w.work);
    assert.ok(isUnread(got) && got.read === "damaged" && /line 3/.test(got.why), JSON.stringify(got));
    await assert.rejects(w.add(again(), s), LedgerBroken);
    assert.equal(w.text(), before);
    const e = (await s.index()).get(w.work)!;
    assert.equal(e.unread?.read, "damaged");
    assert.deepEqual([[...e.roots], [...e.chats]], [["/r"], [["s1", "chat"]]], "it is still known whose it is");
  });

/** A record with a file set, a begin that names it and its review. */
async function reviewed() {
  const w = fresh();
  await w.add({ kind: "files", fh: "h", files: { "a.ts": "1" } });
  await w.add({ kind: "begin", root: "/r", subject: "A1", version: { rev: "r", files: "h", commit: null }, saw: [] });
  await w.add({ kind: "review", begin: 3, verdict: "matches", tried: [{ how: "read", what: "it" }], found: [], still: [], settled: [] });
  return w;
}
test("a line changed by hand marks its own record as damaged, with the line; every other record is read as ever", async () => {
  const w = await reviewed(), whole = w.text(), other = join(w.dir, "wk_2.jsonl"), header = (work: string) => `${JSON.stringify({ v: 1, work, draft: "d", at: "x" })}\n`;
  writeFileSync(other, `${header("wk_2")}${JSON.stringify({ seq: 2, at: "x", by: { role: "server" }, ...again() })}\n`);
  for (const [from, to, line] of [
    ['"kind":"files"', '"kind":"filez"', 3], ['"still":[]', '"still":5', 4], ['"found":[]', '"found":[{"id":1}]', 4], ['"begin":3', '"begin":2', 4], ['"begin":3', '"begin":9', 4],
    ['"files":"h"', '"files":"g"', 3], ['"files":{"a.ts":"1"}', '"files":["a.ts"]', 2], ['"role":"chat"', '"role":"user"', 2], ['"verdict":"matches"', '"verdict":"fine"', 4],
  ] as const) {
    assert.ok(whole.includes(from), from);
    writeFileSync(w.file, whole.replace(from, to));
    const s = w.open(), got = s.read(w.work);
    assert.ok(isUnread(got) && got.read === "damaged" && got.why.startsWith(`line ${line} `), `${to}: ${JSON.stringify(got)}`);
    const all = await s.index();
    assert.deepEqual([all.size, all.get(w.work)?.unread?.read, all.get("wk_2")?.unread], [2, "damaged", undefined], to);
    await assert.rejects(w.add(again(), s), LedgerBroken);
  }
});

test("nothing that wouldn't be read again is ever written", async () => {
  const w = await reviewed(), before = w.text();
  await assert.rejects(w.add({ kind: "review", begin: 2 } as never), /isn't a review as it should be/);
  await assert.rejects(w.add({ kind: "release", assign: 2, why: "ended" }), /points to line 2/);
  assert.equal(w.text(), before);
});

test("a line of a newer Sova isn't damage: the record is read, says so, and gets nothing more", async () => {
  const w = await reviewed();
  appendFileSync(w.file, `${JSON.stringify({ seq: 5, at: "x", by: { role: "server" }, kind: "verdict-of-tomorrow", root: "/later" })}\n`);
  const s = w.open(), got = s.read(w.work);
  assert.ok(got && !isUnread(got) && got.newer && got.lines.length === 4);
  const before = w.text();
  await assert.rejects(w.add(again(), s), (e: Error) => e instanceof LedgerBroken && /newer version of Sova/.test(e.message));
  assert.equal(w.text(), before);
  assert.equal((await s.index()).get(w.work)!.unread, undefined);
});

test("one a newer Sova wrote is left alone", async () => {
  const w = fresh();
  mkdirSync(w.dir, { recursive: true });
  writeFileSync(w.file, '{"v":2,"work":"wk_1","draft":"prices","at":"x"}\n');
  const got = w.store.read(w.work);
  assert.ok(isUnread(got) && got.read === "unreadable");
  await assert.rejects(w.add(again()), LedgerBroken);
});

test("writers take turns, over several records too, whatever order they name them in", async () => {
  const w = fresh(), order: string[] = [];
  const slow = (name: string, works: string[]) => w.store.locked(works, async () => { order.push(`${name}(`); await new Promise((r) => setImmediate(r)); order.push(`${name})`); });
  await Promise.all([slow("a", ["wk_1", "wk_2"]), slow("b", ["wk_2", "wk_1"]), slow("c", ["wk_2"]), w.store.locked(["wk_1"], () => { throw Error("no"); }).catch(() => order.push("failed"))]);
  assert.deepEqual(order.filter((x) => x !== "failed"), ["a(", "a)", "b(", "b)", "c(", "c)"]);
  assert.ok(order.includes("failed"), "one that fails lets the next one in");
});

test("the index knows what is added after it was made, and what is taken away", async () => {
  const w = fresh();
  await w.add(again());
  const at = await w.store.index();
  await w.add({ kind: "begin", root: "/other", subject: "A1", version: { rev: "r", commit: null }, saw: [] });
  await w.add({ kind: "review", begin: 3, verdict: "differs", tried: [], found: [{ id: "find_1", kind: "differs", agreed: "a", built: "b", why: "c" }], still: [], settled: [] });
  await new Promise((r) => setImmediate(r));
  assert.deepEqual([[...at.get(w.work)!.roots], [...at.get(w.work)!.finds]], [["/r", "/other"], ["find_1"]]);
  await w.store.remove(w.work, async () => true);
  assert.equal(at.size, 0);
  assert.deepEqual(readdirSync(w.dir), []);
});
