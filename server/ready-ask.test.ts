// Run: pnpm test server/ready-ask.test.ts
// Asking extensions about a finished branch (§app.extensions/ready-ask): what each kind of answer is kept as and reads as,
// for which commit, who is asked again and when. The program is a function; the store is the real one on a scratch file.
import { scratchAgentDir } from "./testing/scratch-agent-dir";
import assert from "node:assert/strict";
import { join } from "node:path";
import { mock, test } from "node:test";
import { cautionLineWords, READY_ASK_MS } from "../shared/ready-asks";
import { extensionCautions, failedAnswerText, type FinishedBranch, markedTrees, plainLine, readyAnswer, type ReadyAsker, ReadyAsks } from "./ready-ask";
import { fileLandingStore } from "./ready-to-land";

const C1 = "1".repeat(40);
const C2 = "2".repeat(40);
const TREE = "/wt/a";
const at = (path = TREE) => ({ session: "s1", path });
let n = 0;

type Program = (body: Record<string, unknown>) => unknown;
function rig(programs: Record<string, Program>) {
  const file = join(scratchAgentDir, `ready-${++n}.json`);
  const store = fileLandingStore(() => file);
  const state = new Map<string, ReadyAsker["state"]>();
  const asked: { ext: string; url: string; headers: Record<string, string>; body: Record<string, unknown> }[] = [];
  const changed: string[] = [];
  /** Where each marked tree's head is, when not at its mark. */
  const heads = new Map<string, string>();
  const reads: string[] = [];
  const starts = new Map<string, number>();
  const askers = () => Object.keys(programs).map((id): ReadyAsker => ({ id, title: id[0]!.toUpperCase() + id.slice(1), api: `http://${id}`, state: state.get(id) ?? "on", start: starts.get(id) ?? 0 }));
  const seam: { branch?: () => Promise<unknown>; up?: () => Promise<void> } = {};
  const make = () => new ReadyAsks({
    askers,
    store,
    marks: (project) => markedTrees(store).filter((t) => project === undefined || (project === "/q") === (t.path === "/wt/b")),
    branch: async (t): Promise<FinishedBranch | undefined> => {
      reads.push(t.path);
      await seam.branch?.();
      const m = store.mark(t.session, t.path);
      return m && { session: t.session, path: t.path, project: t.path === "/wt/b" ? "/q" : "/p", branch: "feat/a", commit: heads.get(t.path) ?? m.commit, base: "b".repeat(40) };
    },
    up: async () => seam.up?.(),
    changed: (s) => void changed.push(s),
    now: () => 5,
    fetch: (async (url: string, init: RequestInit) => {
      const ext = new URL(url).hostname;
      asked.push({ ext, url, headers: init.headers as Record<string, string>, body: JSON.parse(String(init.body)) as Record<string, unknown> });
      const answer = await new Promise<unknown>((done, no) => {
        init.signal?.addEventListener("abort", () => no(new Error("aborted")));
        Promise.resolve().then(() => programs[ext]!(asked.at(-1)!.body)).then(done, no);
      });
      return answer instanceof Response ? answer : Response.json(answer);
    }) as typeof fetch,
  });
  let engine = make();
  const mark = (commit = C1, path = TREE) => store.setMark("s1", path, { branch: "feat/a", commit, at: 1 });
  mark();
  return {
    store, state, asked, changed, mark, heads, reads, starts, seam,
    get asks() { return engine; },
    restart: () => void (engine = make()),
    lines: (head = C1, path = TREE) =>
      extensionCautions(askers(), store.mark("s1", path)?.said, head, (ext) => store.covers(ext, "/p"), { id: "s1", path: "/s/1.jsonl" }).map((c) => { const w = cautionLineWords(c); return w.lead + w.rest; }),
  };
}
const says = (state: string, summary = "why"): Program => () => ({ state, summary });

test("the question names the branch, its commit, where its work starts and the chat, with no credential", async () => {
  const x = rig({ guard: says("pass") });
  await x.asks.ask(at(), C1);
  assert.equal(x.asked[0]!.url, "http://guard/api/asks/ready");
  assert.deepEqual(x.asked[0]!.body, { moment: "ready", project: "/p", branch: "feat/a", commit: C1, base: "b".repeat(40), chat: "s1" });
  assert.deepEqual(Object.keys(x.asked[0]!.headers).sort(), ["accept", "content-type", "x-sova-asker"]);
  assert.equal(x.asked[0]!.headers["x-sova-asker"], "sova");
  assert.deepEqual(x.changed, ["s1"]);
});

test("each answer reads its own way, and nothing but pass reads as passed", async () => {
  const cases: [Program, string[]][] = [
    [says("pass"), ["Guard: passed · why"]],
    [says("running"), ["Guard: still running · why"]],
    [says("fail"), ["Guard: failed · why"]],
    [says("unsure"), ["Guard: unsure · why"]],
    [says("couldnt-run"), ["Guard: couldn't run · why"]],
    [() => ({}), []],
    [() => { throw new Error("ECONNREFUSED"); }, ["Guard: not checked, it isn't answering."]],
    ...[says("passed"), says("PASS"), says("pass", ""), says("pass", " \n "), () => ({ state: "pass" }), () => ({ summary: "why" }), () => ({ pass: true }), () => [], () => null, () => "pass", () => new Response("no", { status: 500 }), () => new Response("<html>", { status: 200 }), () => new Response(null, { status: 302, headers: { location: "http://x/" } }), () => ({ state: "pass", summary: "x".repeat(20_000) })].map((p): [Program, string[]] => [p, ["Guard: not checked, its answer made no sense."]]),
  ];
  for (const [i, [program, want]] of cases.entries()) {
    const x = rig({ guard: program });
    await x.asks.ask(at(), C1);
    assert.deepEqual(x.lines(), want, `case ${i}`);
  }
});

test("off, slow, wrong and {} are four different things, one extension's trouble is no other's, and the order is the list's", async () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    const x = rig({ off: says("pass"), slow: () => new Promise(() => {}), wrong: () => ({ ok: 1 }), none: () => ({}), good: says("pass") });
    x.state.set("off", "off");
    const asking = x.asks.ask(at(), C1);
    for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r));
    assert.deepEqual(x.lines(), ["Wrong: not checked, its answer made no sense.", "Good: passed · why"], "those that answered show while another is awaited");
    mock.timers.tick(READY_ASK_MS);
    await asking;
    const rest = ["Slow: not checked, it took too long.", "Wrong: not checked, its answer made no sense.", "Good: passed · why"];
    assert.deepEqual(x.lines(), rest, "off, and never having covered the project: nothing");
    assert.ok(!x.asked.some((a) => a.ext === "off"), "off isn't asked");
    x.store.setCovers("off", "/p", true);
    assert.deepEqual(x.lines(), ["Off: not checked, it's off.", ...rest]);
  } finally {
    mock.timers.reset();
  }
});

test("turned off after it answered it reads off, never its old answer; on again, that answer; {} ends what it covered", async () => {
  let answer: unknown = { state: "pass", summary: "fine" };
  const x = rig({ guard: () => answer });
  await x.asks.ask(at(), C1);
  x.state.set("guard", "off");
  assert.deepEqual(x.lines(), ["Guard: not checked, it's off."]);
  x.state.set("guard", "down");
  assert.deepEqual(x.lines(), ["Guard: not checked, it isn't answering."]);
  x.state.set("guard", "on");
  assert.deepEqual(x.lines(), ["Guard: passed · fine"]);
  answer = {};
  await x.asks.ask(at(), C1);
  assert.deepEqual(x.lines(), []);
  x.state.set("guard", "off");
  assert.deepEqual(x.lines(), []);
});

test("an answer is one commit's: elsewhere nothing is said yet, a late one for an older commit is dropped, a mark taken back takes it", async () => {
  const waits: ((v: unknown) => void)[] = [];
  const x = rig({ guard: () => new Promise((r) => waits.push(r)) });
  const settle = () => new Promise((r) => setImmediate(r));
  const first = x.asks.ask(at(), C1);
  await settle();
  x.mark(C2);
  const second = x.asks.ask(at(), C2);
  await settle();
  waits[1]!({ state: "pass", summary: "new" });
  await second;
  waits[0]!({ state: "fail", summary: "old" });
  await first;
  assert.deepEqual(x.lines(C2), ["Guard: passed · new"]);
  assert.deepEqual(x.lines(C1), ["Guard: nothing said yet for 1111111."]);
  // Taken back while asked, and marked again before the answer: neither gets it.
  const third = x.asks.ask(at(), C2);
  await settle();
  x.store.clearMark("s1", TREE);
  waits[2]!({ state: "pass", summary: "gone" });
  await third;
  assert.equal(x.store.mark("s1", TREE), undefined, "an answer makes no mark");
  x.mark(C2);
  assert.deepEqual(x.lines(C2), [], "the mark taken back took its answers");
});

test("the newest question's outcome shows, a failed one included, and it survives a restart", async () => {
  let program: Program = says("pass");
  const x = rig({ guard: (b) => program(b) });
  await x.asks.ask(at(), C1);
  program = () => { throw new Error("gone"); };
  await x.asks.ask(at(), C1);
  assert.deepEqual(x.lines(), ["Guard: not checked, it isn't answering."]);
  program = says("running");
  await x.asks.ask(at(), C1);
  x.restart();
  assert.deepEqual(x.lines(), ["Guard: still running · why"]);
});

test("asked to be read again: only that extension, about every marked branch of the project it names; one reading at a time", async () => {
  const x = rig({ guard: says("pass"), other: says("pass") });
  x.mark(C1, "/wt/b");
  x.restart();
  await x.asks.askAgain("guard", "/q");
  assert.deepEqual(x.asked.map((a) => [a.ext, a.body.project]), [["guard", "/q"]]);
  x.asked.length = 0;
  const all = x.asks.askAgain("guard");
  void x.asks.askAgain("guard", "/q");
  void x.asks.askAgain("guard", "/q");
  await all;
  assert.deepEqual(x.asked.map((a) => a.body.project), ["/p", "/q", "/q"], "what came meanwhile is one reading more");
});

const tick = async (n = 5) => { for (let i = 0; i < n; i++) await new Promise((r) => setImmediate(r)); };

test("no answer for the commit: asked once in a start of its program, not while a question is out, and again in the next start", async () => {
  let release: (v: unknown) => void = () => {};
  let program: Program = () => new Promise((r) => (release = r));
  const x = rig({ guard: (b) => program(b) });
  void x.asks.askMissing(at(), C1, ["guard"]);
  await x.asks.askMissing(at(), C1, ["guard"]);
  await tick();
  assert.equal(x.asked.length, 1, "one question out");
  release(null);
  await tick();
  assert.deepEqual(x.lines(), ["Guard: not checked, its answer made no sense."]);
  for (let i = 0; i < 5; i++) await x.asks.askMissing(at(), C1, ["guard"]);
  assert.equal(x.asked.length, 1, "never in a loop, whatever the readings find");
  x.starts.set("guard", 1);
  program = says("pass");
  await x.asks.askMissing(at(), C1, ["guard", "gone"]);
  assert.deepEqual([x.asked.length, x.lines()], [2, ["Guard: passed · why"]]);
  await x.asks.askMissing(at(), C2, ["guard"]);
  assert.equal(x.asked.length, 2, "not about a commit the branch isn't at");
  x.heads.set(TREE, C2);
  await x.asks.askMissing(at(), C2, ["guard"]);
  assert.equal(x.asked.length, 3, "nor is it forgotten: once the branch is there, it is asked");
  x.state.set("guard", "off");
  x.heads.set(TREE, C1);
  x.starts.set("guard", 2);
  await x.asks.askMissing(at(), C1, ["guard"]);
  assert.equal(x.asked.length, 3, "off isn't asked");
});

test("a program that was just started is asked once it answers, one wait for all its branches", async () => {
  const x = rig({ guard: says("pass") });
  x.mark(C1, "/wt/b");
  let up: (v?: unknown) => void = () => {};
  let waits = 0;
  x.seam.up = () => (waits++, new Promise((r) => (up = r)).then(() => {}));
  const all = [x.asks.askMissing(at(), C1, ["guard"]), x.asks.askMissing(at("/wt/b"), C1, ["guard"])];
  await tick();
  assert.equal(x.asked.length, 0);
  up();
  await Promise.all(all);
  assert.deepEqual([x.asked.length, waits], [2, 1]);
});

test("read again reads each head just before it asks: a branch that moved while others were asked is asked about where it is", async () => {
  const waits: ((v: unknown) => void)[] = [];
  const x = rig({ guard: () => new Promise((r) => waits.push(r)) });
  for (let i = 0; i < 4; i++) x.mark(C1, `/wt/m${i}`);
  // Five marks, four asked at once: the fifth waits for its turn.
  const sweep = x.asks.askAgain("guard");
  await tick();
  assert.deepEqual([x.asked.length, x.reads.length], [4, 4]);
  x.heads.set("/wt/m3", C2);
  for (const w of waits.splice(0)) w({ state: "pass", summary: "why" });
  await tick();
  assert.equal(x.asked.at(-1)!.body.commit, C2);
  waits.splice(0).forEach((w) => w({ state: "pass", summary: "why" }));
  await sweep;
});

test("an answer never takes the place of a newer commit's, whenever it comes", async () => {
  const waits: ((v: unknown) => void)[] = [];
  const x = rig({ guard: () => new Promise((r) => waits.push(r)) });
  // The sweep has read the old head; the branch moves on and its new commit fails before the sweep asks.
  let go: (v?: unknown) => void = () => {};
  x.seam.branch = () => new Promise((r) => (go = r));
  const old = { ...at() };
  const sweep = x.asks.askAgain("guard");
  await tick();
  x.seam.branch = undefined;
  go();
  await tick();
  assert.equal(x.asked.at(-1)!.body.commit, C1);
  x.mark(C2);
  const second = x.asks.ask(old, C2);
  await tick();
  waits[1]!({ state: "fail", summary: "new" });
  await second;
  waits[0]!({ state: "pass", summary: "old" });
  await sweep;
  assert.deepEqual(x.lines(C2), ["Guard: failed · new"]);
  // And the new commit's does take the old one's place.
  x.mark(C1);
  const back = x.asks.ask(old, C1);
  await tick();
  waits[2]!({ state: "pass", summary: "back" });
  await back;
  assert.deepEqual(x.lines(C1), ["Guard: passed · back"]);
});

test("a program is waited for until it answers anything, and no longer than its time", async () => {
  const { programUp } = await import("./ready-ask-live");
  let tries = 0;
  let comesUp = 3;
  const heads: Record<string, string>[] = [];
  const probe = mock.method(globalThis, "fetch", async (url: string, init?: RequestInit) => {
    assert.equal(url, "http://guard/api/health");
    heads.push(Object.fromEntries(new Headers(init?.headers)));
    if (++tries < comesUp) throw new Error("refused");
    return new Response("no", { status: 404 });
  });
  try {
    await programUp({ api: "http://guard" });
    assert.equal(tries, 3);
    assert.deepEqual(heads, Array(3).fill({ "x-sova-asker": "sova" }), "each says it is Sova that asks, and carries nothing else");
    comesUp = Infinity;
    await programUp({ api: "http://guard" }, 20);
    await programUp({});
  } finally {
    probe.mock.restore();
  }
});

test("every mark is read from one reading of the store, however many there are", async () => {
  const x = rig({ guard: says("pass") });
  for (let i = 0; i < 40; i++) x.mark(C1, `/wt/${i}`);
  const parse = mock.method(JSON, "parse");
  try {
    assert.equal(x.store.marks().length, 41);
    assert.equal(parse.mock.callCount(), 1);
  } finally {
    parse.mock.restore();
  }
});

test("what an extension writes is one plain line, bounded, and its route one of its own page's", () => {
  assert.equal(plainLine("  a\n\nb\tc\u202Ed\u200B\u0007 e\u2028f "), "a b cd e f");
  assert.equal([...plainLine("😀".repeat(400))].length, 300);
  const route = (r: unknown) => (readyAnswer({ state: "fail", summary: "s", route: r }) as { route?: string }).route;
  assert.equal(route("proof/7"), "proof/7");
  for (const bad of ["", 7, null, "a b", "<b>", "x?y", "a#b", "x".repeat(501)]) assert.equal(route(bad), undefined, String(bad));
  assert.deepEqual(readyAnswer({ state: "fail", summary: "s", route: "a b" }), { state: "fail", summary: "s" }, "a bad route loses Details, never the answer");
  assert.equal(failedAnswerText({ title: "Guard", branch: "feat/a", commit: C1, summary: "1 promise is broken." }), "Guard checked feat/a at 1111111, which you marked done, and it failed: 1 promise is broken. That doesn't hold the branch. If it is right, fix it, commit, and mark the new commit done; if it isn't, tell the user why.");
});

test("an extension that is removed leaves nothing; notes for a chat wait until one reached it", () => {
  const x = rig({ guard: says("pass") });
  x.store.say("s1", TREE, "guard", { commit: C1, at: 1, state: "fail", summary: "s" });
  x.store.setCovers("guard", "/p", true);
  x.store.forgetExtension("guard");
  assert.deepEqual([x.store.mark("s1", TREE)?.said ?? {}, x.store.covers("guard", "/p")], [{}, false]);
  const of = { ext: "guard", path: TREE, commit: C1 };
  const [one, two] = [{ id: "n1", ...of }, { id: "n2", ...of, commit: C2 }];
  x.store.addNote("s1", one);
  assert.deepEqual(x.store.notesFor("s1", Infinity), [one], "never handed over: it can't have got there");
  x.store.handNotes("s1", ["n1"], 10, []);
  x.store.addNote("s1", two);
  assert.deepEqual(x.store.notesFor("s1", 9).map((n) => n.id), ["n1", "n2"], "kept while it isn't there");
  assert.equal(x.store.tellFailed("s1", { ...of, commit: "3".repeat(40) }), true);
  assert.deepEqual(x.store.notesFor("s1", 10), [two]);
  assert.equal(x.store.tellFailed("s1", of), false, "it got there: told");
  assert.equal(x.store.failedKnown("s1", two), true, "waiting");
  x.store.handNotes("s1", [], 11, ["n2"]);
  assert.equal(x.store.failedKnown("s1", two), false, "dropped untold");
  assert.equal(x.store.tellFailed("s1", two), true);
  assert.equal(x.store.tellFailed("s1", of), false, "once per commit, whatever came between");
  assert.equal(x.store.claimFailed("s1", of), false, "told: no request for it");
  const at3 = { ...of, commit: "4".repeat(40) };
  x.store.addNote("s1", { id: "n3", ...at3 });
  x.store.noteInRun("s1", "n3");
  assert.equal(x.store.claimFailed("s1", at3), false, "on its way there");
  assert.deepEqual(x.store.notesFor("s1", Infinity, ["n9"]).map((n) => n.id), ["n3"]);
  assert.deepEqual(x.store.notesFor("s1", 0, ["n3"]), []);
  assert.equal(x.store.tellFailed("s1", at3), false, "its transcript holds it: told");
});

test("where no queue serves the repo: a working chat hears it in its run; any other's is kept for its next turn", async () => {
  const { setChatRouter } = await import("./chat-handle");
  const { readyAsks } = await import("./ready-ask-live");
  const kept = (session: string) => fileLandingStore().notesFor(session, 0).map(({ id: _id, ...n }) => n);
  const of = (c: string) => ({ ext: "guard", path: TREE, commit: c });
  const heard: string[] = [];
  const types: string[] = [];
  let takes = true;
  const handle = { mirror: { sessionId: "busy", running: true }, noteIntoRun: async (type: string, text: string) => takes && (types.push(type), heard.push(text), true) };
  setChatRouter({ all: () => [handle], get: () => handle } as never);
  try {
    await Promise.all([readyAsks().tell("busy", of(C1), "one"), readyAsks().tell("busy", of(C1), "one")]);
    await readyAsks().tell("busy", of(C1), "one");
    assert.deepEqual(heard, ["From Sova (not the user's words; nothing to answer):\none"], "once");
    const [queued] = fileLandingStore().notesFor("busy", 0);
    assert.deepEqual([queued!.run, types], [true, [`sova-ready-note:${queued!.id}`]], "kept until the transcript holds it");
    // What the chat's turn start reads of its branch: the ids of those that got there.
    const { cardNoteRender } = await import("./transcript-cards-note");
    const branch = [{ kind: "note", noteType: "sova-card-note", content: "", display: false, inMessage: false, id: "e1", at: "2026-12-01T10:00:00.000Z" }, { kind: "note", noteType: types[0], content: "", display: false, inMessage: false, id: "e2" }];
    const asked: unknown[] = [];
    await cardNoteRender(async (...a) => (asked.push(a), null))({ sessionId: "busy", branch: () => branch } as never);
    assert.deepEqual(asked, [["busy", "2026-12-01T10:00:00.000Z", [queued!.id]]]);
    assert.deepEqual(fileLandingStore().notesFor("busy", 0, [queued!.id]), [], "heard");
    takes = false;
    await readyAsks().tell("busy", of(C2), "two");
    await readyAsks().tell("busy", of(C2), "two");
    assert.deepEqual(kept("busy"), [of(C2)], "its run ended meanwhile");
    await readyAsks().tell("idle", of(C1), "three");
    assert.deepEqual(kept("idle"), [of(C1)]);
    assert.equal(heard.length, 1);
  } finally {
    setChatRouter(null);
  }
});
