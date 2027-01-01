// The done mark over the record, what landed, and which records go. A mark is made in two steps; only a complete one counts.
import { dropScratchAgentDir, scratchAgentDir } from "../testing/scratch-agent-dir";
import assert from "node:assert/strict";
import { appendFileSync, chmodSync, cpSync, mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import type { HEntry } from "../../shared/harness";
import type { Standing } from "../../shared/spec-ledger";
import { reviewedLine } from "../../shared/mark-line";
import { setProjectSessionRoots } from "../paths";
import { completeMark, forget, keptDraft, linkReplies, markOf, openMarks, prepareMark, recordLanded, standing, undoMark } from "./index";
import { stateRoot } from "../state-root";
import { review } from "./tool";
import { store } from "./works";
import { differs, Hands, pid, type Rec, Shop } from "./work.test.helper";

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

/** A chat's branch: what its user said, its calls, and its replies. */
const said = (id: string): HEntry => ({ kind: "user", id, parentId: null, blocks: [] }), calls = (id: string, call: string): HEntry => ({ kind: "assistant", id, parentId: null, blocks: [{ type: "text", text: "One moment." }, { type: "toolCall", id: call, name: "spec_review", arguments: {} }] }) as HEntry,
  reply = (id: string, more: object = {}): HEntry => ({ kind: "assistant", id, parentId: null, blocks: [{ type: "text", text: "Here they are." }], ...more }) as HEntry;
test("a mark, and what a reply asked, are tied once to the reply that ended their own turn; to none where that turn was cut short", async () => {
  const w = shop(["total", "tax"]);
  await w.chat.call({ op: "plan" });
  await w.reviewer.call({ op: "take" });
  const [a] = await w.reviewer.reviews(TOTAL, { result: "differs", found: [differs()] }), [b] = await w.reviewer.reviews(pid("tax"), { result: "differs", found: [differs()] });
  await w.reviewer.all();
  await w.chat.call({ op: "write_open" });
  await completeMark(idOf(await w.prepare()));
  const shows = (call: string, find: string) => new Hands({ ...w.chat.who, call }, review).call({ op: "shown", questions: [{ difference: find }] });
  await shows("call_2", a!);
  await shows("call_4", b!);
  // The mark's turn was stopped before its reply; what was shown has its reply, after another call; the last turn is still going on.
  const branch = [said("u1"), calls("m1", "call_1"), said("u2"), calls("m2", "call_2"), calls("m3", "call_3"), reply("r1"), said("u3"), reply("r2"), said("u4"), calls("m4", "call_4")];
  const seen = async () => { const s = await w.now(); return [s.mark!.reply?.entry, ...s.findings.map((f) => f.rounds[0]!.asked!.reply?.entry)]; };
  await linkReplies("someone-else", branch);
  assert.deepEqual(await seen(), [undefined, undefined, undefined]);
  await linkReplies(w.id, branch);
  assert.deepEqual(await seen(), [undefined, "r1", undefined]);
  await linkReplies(w.id, [...branch, reply("r3", { stop: "aborted" })]);
  assert.deepEqual(await seen(), [undefined, "r1", undefined], "a reply that was cut off showed nobody knows what");
  await linkReplies(w.id, [...branch, reply("r4"), said("u5"), reply("r5")]);
  await linkReplies(w.id, [...branch, reply("r6")]);
  assert.deepEqual(await seen(), [undefined, "r1", "r4"]);
});

test("every promise matches and no agreed line could be checked: status, the mark's counts and its words say the same number", async () => {
  const w = shop(["total"], { lines: ["one", "two", "three", "four"] }), cant = { result: "unchecked" as const, why: "the reply can't be read" };
  await w.chat.call({ op: "plan" });
  await w.reviewer.call({ op: "take" });
  await w.reviewer.reviews(TOTAL);
  for (const a of ["A1", "A2", "A3", "A4"]) await w.reviewer.reviews(a, cant);
  await w.reviewer.all();
  const said = await w.chat.call({ op: "status" }), got = await w.prepare();
  assert.match(said, /Promises: 1 match the code, 0 differ, 0 couldn't be checked\. Agreed lines: 0 match, 0 differ, 4 couldn't be checked \(A1, A2, A3, A4\)\. The whole journey matches\./);
  assert.ok("counts" in got);
  assert.deepEqual([got.counts.unchecked, got.counts.lines, got.counts.all], [0, 4, undefined]);
  assert.equal(reviewedLine(got.counts), "Reviewed. 4 couldn't be checked.");
});

test("what the mark keeps of the review beside the promises' results, over every draft it covers", async () => {
  const counts = async (w: ReturnType<typeof shop>, drafts = [w.s.draft]) => { const got = await prepareMark({ root: w.s.root, branch: "b", commit: "c", by: w.s.chat(w.id), drafts }); return "counts" in got ? got.counts : assert.fail(got.refused); };
  const clean = shop(["total"]), mixed = shop(["total", "tax"], { root: clean.s.root });
  await clean.ready();
  assert.deepEqual(await counts(clean), { matches: 1, differs: 0, unchecked: 0, open: 0, all: true });
  await mixed.chat.call({ op: "plan", draft: mixed.s.draft });
  await mixed.reviewer.call({ op: "take" });
  await mixed.reviewer.reviews(TOTAL, { result: "differs", found: [differs({ kind: "stale" })] });
  await mixed.reviewer.reviews(pid("tax"), { found: [differs({ kind: "choice" })] });
  await mixed.reviewer.reviews("A1", { result: "unchecked", why: "No phone here" });
  await mixed.reviewer.reviews("A2");
  await mixed.reviewer.call({ op: "take" });
  await mixed.reviewer.reviews("journey", { result: "unchecked", why: "No phone here" });
  await mixed.chat.call({ op: "write_open", draft: mixed.s.draft });
  const own = { matches: 1, differs: 1, unchecked: 0, open: 1, stale: true, journey: true, choices: 1, lines: 1 };
  assert.deepEqual(await counts(mixed), own);
  assert.equal(reviewedLine(await counts(mixed)), "Reviewed. 1 difference is still open. 1 choice came out differently. 1 couldn't be checked. The whole journey couldn't be checked.");
  assert.deepEqual(await counts(mixed, [clean.s.draft, mixed.s.draft]), { ...own, matches: 2 });
  // What both list is one difference, and what the other of them found isn't from earlier work.
  const [found] = (await mixed.now()).findings.map((x) => x.id), lost = "find_00000000-0000-4000-8000-000000000001";
  clean.s.words.get("total")!.recWas = { code: ["src/total.ts"], openFindings: [found!, lost] };
  clean.s.record("total", { openFindings: [found!, lost] });
  clean.s.json();
  assert.deepEqual(await counts(clean), { matches: 1, differs: 0, unchecked: 0, open: 0, earlier: 2 });
  assert.deepEqual(await counts(mixed, [clean.s.draft, mixed.s.draft]), { ...own, matches: 2, earlier: 1 });
});

const SESSIONS = join(scratchAgentDir, "sessions"), HOMES = process.env.SOVA_CHAT_HOMES!;
const put = (path: string, text = "{}\n") => { mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, text); return path; };
/** A chat's conversation, as a chat with no home has it. */
const chatFile = (id: string, end = ".jsonl") => put(join(SESSIONS, "--shop--", `2027-01-01T08-00-00-000Z_${id}${end}`));

test("a record goes only when its work never landed and neither its draft nor any of its chats is there; never when that can't be seen", async () => {
  const [landed, kept, chatty, blind, lost] = [shop(["total"]), shop(["total"]), shop(["total"]), shop(["total"]), shop(["total"])];
  for (const w of [landed, kept, chatty, blind, lost]) await w.chat.call({ op: "plan" });
  await recordLanded(landed.s.work, { root: landed.s.root, run: "r", target: "main", commit: "c", pins: {}, open: {} });
  for (const w of [landed, chatty, lost]) w.s.removes();
  const drafts = join(blind.s.root, ".sova/spec/drafts"), chat = chatFile(chatty.id);
  mkdirSync(HOMES, { recursive: true });
  chmodSync(drafts, 0o000);
  try {
    const went = await forget();
    assert.deepEqual([landed, kept, chatty, blind, lost].map((w) => went.includes(w.s.work)), [false, false, false, false, true]);
    assert.equal(store.read(lost.s.work), null);
  } finally { chmodSync(drafts, 0o755); }
  rmSync(chat);
  chatFile("somebody-else");
  assert.ok((await forget()).includes(chatty.s.work));
});

test("a project or its disk that is away keeps every record: a draft is gone only where the folder it was in can be looked into", { skip: process.getuid?.() === 0 }, async () => {
  chatFile("somebody-else");
  mkdirSync(HOMES, { recursive: true });
  const away: Record<string, (w: ReturnType<typeof shop>) => () => void> = {
    "its project moved": ({ s: { root } }) => (renameSync(root, `${root}.away`), () => renameSync(`${root}.away`, root)),
    "an empty folder where its disk was": ({ s: { root } }) => (renameSync(root, `${root}.away`), mkdirSync(root), () => { rmSync(root, { recursive: true }); renameSync(`${root}.away`, root); }),
    "something else where its project was": ({ s: { root } }) => (renameSync(root, `${root}.away`), put(join(root, "lost+found/notes.txt")), () => { rmSync(root, { recursive: true }); renameSync(`${root}.away`, root); }),
    "a file where its project was": ({ s: { root } }) => (renameSync(root, `${root}.away`), writeFileSync(root, ""), () => { rmSync(root); renameSync(`${root}.away`, root); }),
    "its .sova folder set aside": ({ s: { root } }) => (renameSync(join(root, ".sova"), join(root, "aside")), () => renameSync(join(root, "aside"), join(root, ".sova"))),
    "a folder above it shut": ({ s: { root } }) => (chmodSync(join(root, ".sova"), 0o000), () => chmodSync(join(root, ".sova"), 0o755)),
    "the draft under another name": ({ s: { dir } }) => (renameSync(dir, `${dir}-renamed`), () => rmSync(`${dir}-renamed`, { recursive: true })),
  };
  for (const [what, take] of Object.entries(away)) {
    const w = shop(["total"]);
    await w.chat.call({ op: "plan" });
    const { work } = w.s, back = take(w);
    try { assert.deepEqual(await forget(), [], what); } finally { back(); }
    w.s.removes();
    assert.deepEqual(await forget(), [work], `${what}, then the draft deleted`);
  }
});

test("a draft that comes back, or a record written to, before it is removed stays", async () => {
  chatFile("somebody-else");
  mkdirSync(HOMES, { recursive: true });
  const comes: Record<string, (w: ReturnType<typeof shop>, kept: string) => unknown> = {
    "the draft is back": ({ s: { dir } }, kept) => cpSync(kept, dir, { recursive: true }),
    "something was recorded": ({ s }) => store.append(s.work, { kind: "nobody", root: s.root, promise: TOTAL, why: "why" }, { role: "server" }, { draft: "" }),
  };
  for (const [what, back] of Object.entries(comes)) {
    const w = shop(["total"]), { work } = w.s, kept = `${w.s.root}/kept`;
    await w.chat.call({ op: "plan" });
    cpSync(w.s.dir, kept, { recursive: true });
    w.s.removes();
    // Somebody else is writing to the record when the sweep comes to it, and the draft is back before that is done.
    let free!: () => void;
    const busy = store.locked([work], () => new Promise<void>((done) => { free = done; })), sweep = forget();
    await new Promise((r) => setTimeout(r, 300));
    back(w, kept);
    free();
    await busy;
    assert.deepEqual(await sweep, [], what);
    assert.ok(store.read(work), what);
    w.s.removes();
    assert.deepEqual(await forget(), [work], `${what}, and gone again`);
  }
});

test("a chat is there wherever its conversation is, archived and packed ones included; a place that can't be looked at says of no chat that it is gone", async () => {
  chatFile("another");
  const places: Record<string, (id: string) => string> = {
    "its file": (id) => chatFile(id), "its file, packed": (id) => chatFile(id, ".jsonl.gz"), "a file at the top": (id) => put(join(SESSIONS, `2027_${id}.jsonl`)),
    "its home": (id) => (put(join(HOMES, id, "home.json")), join(HOMES, id)), "its home, packed": (id) => put(join(HOMES, `${id}.tar.gz`)),
    "packed elsewhere": (id) => put(join(scratchAgentDir, "sova/compressed-sessions.json"), JSON.stringify({ v: 1, chats: { [id]: {} } })),
    "a project's folder": (id) => { const dir = join(scratchAgentDir, "project/sessions"); put(join(dir, `2027_${id}.jsonl`)); setProjectSessionRoots(() => [dir]); return join(dir, `2027_${id}.jsonl`); },
  };
  const gone = async () => { const w = shop(["total"]); await w.chat.call({ op: "plan" }); w.s.removes(); return w; };
  for (const [where, make] of Object.entries(places)) {
    const w = await gone(), at = make(w.id);
    assert.deepEqual(await forget(), [], where);
    rmSync(at, { recursive: true });
    assert.deepEqual(await forget(), [w.s.work], `${where}, deleted`);
  }
  const half = shop(["total"]);
  await half.chat.call({ op: "plan" });
  rmSync(join(half.s.dir, "draft.json"));
  assert.deepEqual(await forget(), [], "a draft that lost its draft.json may be this work's");
  const w = await gone(), shut = join(SESSIONS, "--shop--"), store_ = join(scratchAgentDir, "sova/compressed-sessions.json");
  for (const dir of [shut, HOMES, SESSIONS]) {
    chmodSync(dir, 0o000);
    try { assert.deepEqual(await forget(), [], `${dir} is shut`); } finally { chmodSync(dir, 0o755); }
  }
  setProjectSessionRoots(() => [join(scratchAgentDir, "away/sessions")]);
  assert.deepEqual(await forget(), [], "a project that isn't there now");
  mkdirSync(join(scratchAgentDir, "young"));
  setProjectSessionRoots(() => [join(scratchAgentDir, "young/sessions")]);
  put(store_, "{");
  assert.deepEqual(await forget(), [], "what was packed can't be read");
  rmSync(store_);
  assert.deepEqual(await forget(), [w.s.work]);
});

test("relabelled after its review, as a chat is told to before the landing: still reviewed, markable, and a mark holds; what it promises, its kind, links or code list changed: not", async () => {
  const w = shop(["total", "tax"]), labels = { authority: "accepted", evidence: "reviewed" };
  w.s.record("total", { authority: "migrated", evidence: "unreviewed" });
  await w.ready();
  const pin = async () => { const k = await keptDraft(w.s.work, w.s.root); return k && "rows" in k ? k.rows!.rows.find((r) => r.id === TOTAL)!.pin : assert.fail("no rows"); }, owed = async () => (await w.now()).missing.map((m) => m.subject), was = await pin();
  w.s.record("total", labels);
  assert.deepEqual(await owed(), []);
  const id = idOf(await w.prepare());
  await completeMark(id);
  w.s.record("total", { evidence: "verified" });
  w.s.record("tax", { authority: "accepted" });
  assert.deepEqual([await markOf(id), (await w.now()).mark?.ended], [{ state: "complete", changed: [] }, undefined]);
  // The version as a landing names it is the whole record still, labels included, and is kept so.
  await w.chat.call({ op: "intent", draft: w.s.draft, id: TOTAL, reason: "why" });
  assert.notEqual(await pin(), was);
  const before = { ...w.s.words.get("total")!.rec };
  for (const change of [{ kind: "surface" }, { requires: [pid("tax")] }, { code: ["src/total.ts", "src/tax.ts"] }] as Rec[]) {
    w.s.record("total", change);
    assert.ok((await owed()).includes(TOTAL) || "requires" in change, JSON.stringify(change));
    assert.deepEqual((await markOf(id) as { changed: string[] }).changed, [TOTAL], JSON.stringify(change));
    assert.equal((await w.now()).subjects.find((s) => s.subject === TOTAL)!.state, "words", JSON.stringify(change));
    w.s.words.get("total")!.rec = { ...before };
    w.s.writes();
    assert.deepEqual(await owed(), []);
  }
  w.s.says("total", "The total, said otherwise.");
  assert.deepEqual(await owed(), [TOTAL, "journey"]);
});

test("a label alone is no change that could settle a difference, and a label set while a review runs doesn't send the reviewer back", async () => {
  const w = shop(["total"]);
  await w.chat.call({ op: "plan" });
  await w.reviewer.call({ op: "take" });
  const v = await w.reviewer.begin(TOTAL);
  w.s.record("total", { evidence: "reviewed" });
  const [a] = (await w.reviewer.report(v, { result: "differs", found: [differs()] })).match(/find_[\w-]+/g)!;
  await w.reviewer.all();
  w.s.says("total", "The total, said otherwise.");
  await w.chat.call({ op: "again" });
  w.s.says("total", "The total is shown in words and numbers.");
  w.s.record("total", { evidence: "verified" });
  await w.reviewer.call({ op: "take" });
  await assert.rejects(w.reviewer.reviews(TOTAL, { settled: [a!] }), /Nothing changed since/);
});

test("a record with a line of a newer Sova still says what it has; nothing is added, no mark is given, and it is never cleared away", async () => {
  const w = shop(["total"]);
  await w.ready();
  const lines = w.lines();
  appendFileSync(join(stateRoot(), "spec-work", `${w.s.work}.jsonl`), `${JSON.stringify({ seq: lines.length + 2, at: "x", by: { role: "server" }, kind: "tomorrow" })}\n`);
  const s = await w.now();
  assert.deepEqual([s.newer, s.counts.matches, s.missing], [true, 1, []]);
  assert.match(why(await w.prepare()), /from a newer version of Sova/);
  await assert.rejects(w.chat.call({ op: "intent", draft: w.s.draft, id: TOTAL, reason: "why" }), /from a newer version of Sova.*Nothing was saved/);
  assert.match(await w.chat.call({ op: "status" }), /Reviewed: 3 of 3/);
  // Beside one that goes, so that what keeps it is the newer line.
  const lost = shop(["total"]);
  await lost.chat.call({ op: "plan" });
  for (const x of [w, lost]) x.s.removes();
  chatFile("another");
  mkdirSync(HOMES, { recursive: true });
  const went = await forget();
  assert.deepEqual([w, lost].map((x) => went.includes(x.s.work)), [false, true]);
});
