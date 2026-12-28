// Run: pnpm test server/ready-ask.marks.test.ts
// What extensions say of finished branches, beside the real marks and readings (§app.extensions/ready-ask,
// §chat.worktrees/ready-to-land): no answer moves a branch's word or its Land, the mark never waits, each commit has its
// own answer, and the chat hears a failure once. Git and the tree status are seams; the extension is a function.
import { scratchAgentDir } from "./testing/scratch-agent-dir";
import assert from "node:assert/strict";
import { mkdirSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, test } from "node:test";
import type { SessionSummary, WorktreeReadiness, WorktreeStatus } from "../shared/protocol";
import { cautionLineWords } from "../shared/ready-asks";
import type { StreamEventBody } from "../shared/events";
import { onBranchMarked } from "./branch-marks";
import { EventHub } from "./events";
import { setReadyNoteSource, withMergeCardNote } from "./merge-queue/card-note";
import * as r from "./merge-readiness";
import { markedTrees, type ReadyAsker, ReadyAsks } from "./ready-ask";
import { fileLandingStore } from "./ready-to-land";
import type { GitResult } from "./worktrees";

const SID = "01a0eeee-e385-72b1-a202-737eb23ceb77";
const root = realpathSync(scratchAgentDir);
const main = join(root, "proj");
const TREE = join(root, "trees", "a");
mkdirSync(join(main, ".git", "worktrees", "a"), { recursive: true });
mkdirSync(TREE, { recursive: true });
writeFileSync(join(main, ".git", "worktrees", "a", "commondir"), "../..\n");
writeFileSync(join(TREE, ".git"), `gitdir: ${join(main, ".git", "worktrees", "a")}\n`);
const H = (c: string) => c.repeat(40);
const BASE = H("b");
let n = 0;
/** The rig made last. */
let newest = {};

function sessionFile(): string {
  const path = join(root, `2026-12-01T10-00-00-000Z_${SID}-${++n}.jsonl`);
  const lines = [
    { type: "session", version: 3, id: SID, timestamp: "2026-12-01T10:00:00.000Z", cwd: main },
    { type: "custom", customType: "worktrees", id: "w1", parentId: null, timestamp: "2026-12-01T10:00:00.000Z", data: { version: 1, trees: [{ path: TREE, branch: "feat/a", base: "made", baseBranch: "master", status: "active", session: SID, how: "created", at: 1 }] } },
    { type: "message", id: "m1", parentId: "w1", timestamp: "2026-12-01T10:30:00.000Z", message: { role: "assistant", content: [{ type: "text", text: "Finished." }], stopReason: "stop" } },
  ];
  writeFileSync(path, `${lines.map((l) => JSON.stringify(l)).join("\n")}\n`);
  return path;
}

/** One chat with one branch, and extensions that answer by `say`. */
function rig(over: { served?: boolean } = {}) {
  const path = sessionFile();
  const row = (x: Partial<SessionSummary> = {}): SessionSummary => ({ id: SID, path, cwd: main, title: "t", createdAt: "", lastActiveAt: "2026-12-01T10:30:00.000Z", model: null, live: null, busy: false, origin: "web", archived: false, ...x });
  const st = {
    head: H("1"),
    dirty: 0,
    merged: "no" as WorktreeStatus["merged"],
    realWork: 0 as number | null,
    served: over.served ?? true,
    approved: false,
    say: (_b: Record<string, unknown>, _ext: string): unknown => ({ state: "pass", summary: "fine" }),
    askers: [{ id: "guard", title: "Guard", api: "http://guard", state: "on" }] as ReadyAsker[],
    asked: [] as Record<string, unknown>[],
    sent: [] as { text: string; kind?: string; branch?: string }[],
    /** What went into the chat's running turn, while `takes`. */
    quiet: [] as string[],
    takes: false,
    inRun: [] as string[],
    /** The answer to a git read of the marked branch, before it is given. */
    git: undefined as (() => Promise<void>) | undefined,
    /** Holds a reading of the tree. */
    reading: undefined as (() => Promise<void>) | undefined,
  };
  const me = (newest = {});
  const file = join(root, `ready-marks-${n}.json`);
  const store = fileLandingStore(() => file);
  const git = async (args: readonly string[]): Promise<GitResult> => {
    const k = args.join(" ");
    const said = (stdout: string): GitResult => ({ code: 0, stdout, stderr: "" });
    if (k === "rev-parse HEAD") return said(`${st.head}\n`);
    if (k.startsWith("symbolic-ref")) return said("feat/a\n");
    if (k === "status --porcelain") return said("");
    if (k === `merge-base ${st.head} master`) return said(`${BASE}\n`);
    return { code: 1, stdout: "", stderr: "" };
  };
  let now = 9_000_000 + n * 1_000_000;
  const engine = () => new ReadyAsks({
    askers: () => st.askers,
    store,
    marks: (p) => markedTrees(store, p),
    branch: async (t) => (await st.git?.(), r.markedBranch(t)),
    intoRun: async (_s, id, text) => st.takes && (st.quiet.push(text), st.inRun.push(id), true),
    // Every rig is the same chat: a question an earlier one left waiting never reaches the rows of this one.
    changed: (s) => void (newest === me && r.rereadMarked(s)),
    now: () => now,
    fetch: (async (url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body)) as Record<string, unknown>;
      st.asked.push(body);
      const of = q;
      of.waiting++;
      const v = await (async () => st.say(body, new URL(url).hostname))().finally(() => of.waiting--);
      return v instanceof Response ? v : Response.json(v);
    }) as typeof fetch,
  });
  let asks = engine();
  /** Questions handed over and not done with; those of them only the extension keeps waiting. */
  let q = { handed: 0, waiting: 0 };
  const configure = () => r.configureReadiness({
    insights: { treeStatus: async () => (await st.reading?.(), { path: TREE, source: "session", exists: true, branch: "feat/a", base: "master", merged: st.merged, ahead: 2, behind: 0, dirty: st.dirty > 0, ...(st.dirty ? { dirtyCount: st.dirty, dirtyFiles: ["x"] } : {}), head: st.head } as WorktreeStatus) },
    git,
    asksUser: () => undefined,
    now: () => now,
    processStart: 0,
    landing: store,
    drafts: () => undefined,
    nudge: async (_p, text, info) => (st.sent.push({ text, ...(info?.kind ? { kind: info.kind } : {}), ...(info?.branch ? { branch: info.branch } : {}) }), "rq_0123456789ab"),
    served: async () => st.served,
    queueTests: async () => true,
    approvedAt: () => st.approved,
    realWorkSince: async (_d, from, to) => (from === to ? 0 : st.realWork),
    treeStamp: () => null,
    commitAt: async () => null,
    passedAfter: async () => false,
    readyAskers: () => st.askers,
    askReady: (t, commit, missing) => {
      const of = q;
      of.handed++;
      void (missing ? asks.askMissing(t, commit, missing) : asks.ask(t, commit)).finally(() => of.handed--);
    },
    quietNote: (s, text, of) => void asks.tell(s, of, text),
  });
  configure();
  const settle = async () => {
    for (let quiet = 0; quiet < 5; ) {
      await r.readinessIdle();
      for (let j = 0; j < 3; j++) await new Promise((d) => setTimeout(d, 1));
      quiet = q.handed > q.waiting ? 0 : quiet + 1;
    }
  };
  const read = async (x: Partial<SessionSummary> = {}): Promise<WorktreeReadiness> => {
    now += r.READINESS_TTL_MS + 1;
    r.readinessOverlay(row(x));
    await settle();
    const v = r.readinessReading(path);
    assert.ok(v.known);
    return v.value!.trees[0]!;
  };
  return {
    st, store, path, read, settle,
    now: () => now,
    /** The session list's look at the row, with nothing of it changed. */
    row,
    /** A second chat on the same worktree. */
    other: () => {
      const file = sessionFile();
      const it = () => row({ path: file });
      return { path: file, row: it, list: (over: Partial<SessionSummary> = {}) => void r.readinessOverlay({ ...it(), ...over }) };
    },
    list: (x: Partial<SessionSummary> = {}) => void r.readinessOverlay(row(x)),
    get asks() { return asks; },
    mark: (action: "done" | "undone" = "done") => r.markBranch(row(), { action, path: TREE, branch: "feat/a", commit: st.head }),
    restart: () => (r.resetReadiness(), configure(), (q = { handed: 0, waiting: 0 }), void (asks = engine())),
    lines: (t: WorktreeReadiness) => (t.cautions ?? []).map((c) => { const w = cautionLineWords(c); return w.lead + w.rest; }),
  };
}
afterEach(() => {
  r.resetReadiness();
  setReadyNoteSource(null);
});

const until = async (yes: () => boolean) => {
  for (let i = 0; i < 2000 && !yes(); i++) await new Promise((d) => setTimeout(d, 1));
  assert.ok(yes(), "it came");
};

/** Everything of a reading a Land, a count or a list rests on: all but the lines themselves. */
const landed = ({ cautions: _c, mark, ...t }: WorktreeReadiness) => ({ ...t, mark: { ...mark, at: 0 } });

test("no answer, and no missing one, moves a branch: the same Ready to land, commit and reading as with no extension", async () => {
  const none = rig();
  none.st.askers = [];
  assert.equal((await none.mark()).status, 200);
  const plain = await none.read();
  assert.equal(plain.landing?.state, "ready");
  assert.equal(plain.cautions, undefined);
  r.resetReadiness();
  const bad: [string, (x: ReturnType<typeof rig>) => void, string[]][] = [
    ["fail", (x) => (x.st.say = () => ({ state: "fail", summary: "broken" })), ["Guard: failed · broken"]],
    ["unsure", (x) => (x.st.say = () => ({ state: "unsure", summary: "hm" })), ["Guard: unsure · hm"]],
    ["couldn't run", (x) => (x.st.say = () => ({ state: "couldnt-run", summary: "no model" })), ["Guard: couldn't run · no model"]],
    ["running", (x) => (x.st.say = () => ({ state: "running", summary: "1 of 2" })), ["Guard: still running · 1 of 2"]],
    ["nonsense", (x) => (x.st.say = () => ({ hold: true, blockers: ["x"], landing: null })), ["Guard: not checked, its answer made no sense."]],
    ["down", (x) => (x.st.say = () => { throw new Error("refused"); }), ["Guard: not checked, it isn't answering."]],
    ["never answers", (x) => (x.st.say = () => new Promise(() => {})), []],
    ["off", (x) => { x.store.setCovers("guard", main, true); x.st.askers = [{ ...x.st.askers[0]!, state: "off" }]; }, ["Guard: not checked, it's off."]],
    ["{}", (x) => (x.st.say = () => ({})), []],
  ];
  for (const [name, set, lines] of bad) {
    const x = rig();
    set(x);
    const m = await x.mark();
    assert.equal(m.body.ok && m.body.state, "ready", name);
    const t = await x.read();
    assert.deepEqual(landed(t), landed(plain), name);
    assert.deepEqual(x.lines(t), lines, name);
    r.resetReadiness();
  }
  // Unserved, the same: Done, and nothing else of the reading moves.
  const off = rig({ served: false });
  off.st.say = () => ({ state: "fail", summary: "broken" });
  await off.mark();
  assert.equal((await off.read()).done, true);
});

test("the mark is kept and answered before anyone is asked, and a failing question can't undo it", async () => {
  const x = rig();
  let kept: string | undefined;
  x.st.say = () => ((kept = x.store.mark(SID, TREE)?.commit), new Promise(() => {}));
  const m = await x.mark();
  assert.equal(m.status, 200, "answered while the extension never does");
  assert.equal(x.st.asked.length, 0, "and before it was asked");
  await x.settle();
  assert.equal(kept, x.st.head);
  assert.deepEqual(x.st.asked, [{ moment: "ready", project: main, branch: "feat/a", commit: x.st.head, base: BASE, chat: SID }]);
  // Whatever breaks on the way: the list, or what is kept of the answers.
  x.store.covers = () => { throw new Error("unreadable"); };
  x.st.askers = [{ ...x.st.askers[0]!, state: "off" }];
  assert.equal((await x.mark()).status, 200);
  r.configureReadiness({ readyAskers: () => { throw new Error("list unreadable"); }, askReady: () => { throw new Error("no"); } });
  assert.equal((await x.mark()).status, 200);
  assert.equal((await x.read()).landing?.state, "ready");
});

test("a catch-up merge: asked again by itself for the new commit, once, and nothing said yet shows only until then", async () => {
  const x = rig();
  await x.mark();
  assert.deepEqual(x.lines(await x.read()), ["Guard: passed · fine"]);
  let answer: (v: unknown) => void = () => {};
  x.st.say = () => new Promise((d) => (answer = d));
  x.st.head = H("2");
  assert.deepEqual(x.lines(await x.read()), ["Guard: nothing said yet for 2222222."]);
  assert.equal((await x.read()).landing?.commit, H("2"));
  assert.deepEqual(x.st.asked.map((a) => a.commit), [H("1"), H("2")], "once, however often it is read");
  answer({ state: "unsure", summary: "look again" });
  await x.settle();
  assert.deepEqual(x.lines(await x.read()), ["Guard: unsure · look again"]);
  x.restart();
  await x.read();
  assert.equal(x.st.asked.length, 2, "a restart asks about it no more");
});

test("a commit of real work and a mark taken back each take the lines; marking again asks again", async () => {
  const x = rig();
  x.st.say = () => ({ state: "running", summary: "s" });
  await x.mark();
  assert.equal((await x.read()).cautions?.length, 1);
  x.st.head = H("3");
  x.st.realWork = 1;
  const moved = await x.read();
  assert.deepEqual([moved.mark, moved.cautions], [undefined, undefined]);
  await x.mark();
  assert.equal((await x.read()).cautions?.length, 1);
  await x.mark("undone");
  assert.equal((await x.read()).cautions, undefined);
  assert.deepEqual(x.st.asked.map((a) => a.commit), [H("1"), H("3")]);
});

test("read again: after a restart too, before any chat was read; not for a landed branch, another project, or a mark that no longer holds", async () => {
  const x = rig();
  await x.mark();
  await x.read();
  x.restart();
  x.st.say = () => ({ state: "fail", summary: "now it fails" });
  await x.asks.askAgain("guard", main);
  assert.deepEqual(x.st.asked.at(-1), { moment: "ready", project: main, branch: "feat/a", commit: x.st.head, base: BASE, chat: SID });
  assert.deepEqual(x.lines(await x.read()), ["Guard: failed · now it fails"]);
  const before = x.st.asked.length;
  await x.asks.askAgain("guard", join(root, "elsewhere"));
  x.st.merged = "ancestor";
  await x.asks.askAgain("guard");
  x.st.merged = "no";
  x.st.head = H("4");
  x.st.realWork = 2;
  await x.asks.askAgain("guard");
  assert.equal(x.st.asked.length, before);
});

test("served: a failed answer is one request to the chat, when idle, once per commit and extension; no other answer sends one", async () => {
  const x = rig();
  x.st.askers = [...x.st.askers, { id: "judge", title: "Judge", api: "http://judge", state: "on" }];
  x.st.say = (_b, ext) => (ext === "judge" ? { state: "unsure", summary: "hm" } : { state: "fail", summary: "2 broken" });
  await x.read({ busy: true });
  await x.mark();
  await x.read({ busy: true });
  assert.deepEqual(x.st.sent, [], "a turn runs: not yet");
  await x.read();
  await x.read();
  x.restart();
  await x.asks.askAgain("guard");
  await x.read();
  assert.deepEqual(x.st.sent, [{ kind: "blocked", branch: "feat/a", text: "[merge-queue] Guard checked feat/a at 1111111, which you marked done, and it failed: 2 broken. That doesn't hold the branch. If it is right, fix it, commit, and mark the new commit done; if it isn't, tell the user why." }]);
  assert.equal(x.store.ask("rq_0123456789ab")?.commit, H("1"), "and the chat can answer it");
  assert.deepEqual(x.st.quiet, []);
  // The other extension's own failure at the same commit is its own request; an approved commit gets none.
  x.st.say = () => ({ state: "fail", summary: "bad" });
  await x.asks.askAgain("judge");
  await x.read();
  assert.equal(x.st.sent.length, 2);
  x.st.head = H("5");
  x.st.approved = true;
  await x.read();
  await x.read();
  assert.equal(x.st.asked.at(-1)!.commit, H("5"));
  assert.equal(x.st.sent.length, 2);
});

test("a failure that is mended or turned off before the chat is idle tells it nothing", async () => {
  const x = rig();
  x.st.say = () => ({ state: "fail", summary: "flaky" });
  await x.read({ busy: true });
  await x.mark();
  await x.read({ busy: true });
  x.st.askers = [{ ...x.st.askers[0]!, state: "off" }];
  await x.read();
  assert.deepEqual(x.st.sent, []);
});

test("not served: the same words reach the chat as a hidden note, working or not, once per commit, and no request", async () => {
  const x = rig({ served: false });
  x.st.say = () => ({ state: "fail", summary: "2 broken" });
  await x.read({ busy: true });
  await x.mark();
  await x.read({ busy: true });
  await x.read();
  assert.deepEqual(await x.asks.notes(SID, 0), ["Guard checked feat/a at 1111111, which you marked done, and it failed: 2 broken. That doesn't hold the branch. If it is right, fix it, commit, and mark the new commit done; if it isn't, tell the user why."]);
  assert.deepEqual(x.st.sent, []);
  // That one reached it: nothing more of this commit, by a note or in its run.
  assert.deepEqual(await x.asks.notes(SID, x.now()), []);
  x.st.takes = true;
  await x.read({ busy: true });
  await x.read();
  assert.equal(x.st.quiet.length, 0);
  x.st.head = H("6");
  await x.read({ busy: true });
  await x.read({ busy: true });
  assert.deepEqual(x.st.quiet.map((t) => t.slice(0, 31)), ["Guard checked feat/a at 6666666"], "a new commit is told on its own, once");
  assert.deepEqual(await x.asks.notes(SID, 0, x.st.inRun), []);
});

test("a hidden note is told only while it is so: not after a later pass, an undone mark, a new commit, a landing, or once the extension is off or removed", async () => {
  const ends: [string, (x: ReturnType<typeof rig>) => unknown][] = [
    ["nothing", () => {}],
    ["a later pass", async (x) => { x.st.say = () => ({ state: "pass", summary: "fine" }); await x.asks.askAgain("guard"); }],
    ["undone", (x) => x.mark("undone")],
    ["a commit of real work", (x) => { x.st.head = H("8"); x.st.realWork = 1; }],
    ["a catch-up merge", (x) => { x.st.head = H("8"); }],
    ["landed", (x) => { x.st.merged = "ancestor"; }],
    ["off", (x) => { x.st.askers = [{ ...x.st.askers[0]!, state: "off" }]; }],
    ["removed", (x) => x.store.forgetExtension("guard")],
  ];
  for (const [name, end] of ends) {
    const x = rig({ served: false });
    x.st.say = () => ({ state: "fail", summary: "broken" });
    await x.read({ busy: true });
    await x.mark();
    await x.read({ busy: true });
    assert.equal(x.store.notesFor(SID, 0).length, 1, name);
    await end(x);
    assert.equal((await x.asks.notes(SID, 0)).length, name === "nothing" ? 1 : 0, name);
    assert.equal(x.store.notesFor(SID, 0).length, name === "nothing" ? 1 : 0, `${name}: done with`);
    await x.settle();
    r.resetReadiness();
  }
});

test("an answer that comes while the row is being read shows by itself, whatever listings arrive meanwhile, and nothing keeps reading", async () => {
  for (const listed of [false, true]) {
    const x = rig();
    x.st.say = () => ({ state: "running", summary: "1 of 2" });
    await x.mark();
    await x.read();
    x.st.say = () => ({ state: "fail", summary: "broken" });
    let reads = 0;
    let open = () => {};
    const held = new Promise<void>((d) => (open = d));
    r.rereadReadiness(x.path);
    x.st.reading = () => (reads++, held);
    await until(() => reads === 1);
    // The reading under way has read the marks by the time the answer is kept; the store's own write asks for another.
    x.store.say(SID, TREE, "guard", { commit: x.st.head, at: 1, state: "fail", summary: "broken" });
    r.rereadMarked(SID);
    if (listed) for (let i = 0; i < 5; i++) x.list();
    open();
    await x.settle();
    const v = r.readinessReading(x.path);
    assert.ok(v.known);
    assert.deepEqual(x.lines(v.value!.trees[0]!), ["Guard: failed · broken"], listed ? "listings came" : "none did");
    const settled = reads;
    for (let i = 0; i < 5; i++) { x.list(); await x.settle(); }
    assert.equal(reads, settled, "and then it rests");
    r.resetReadiness();
  }
});

test("a listing drops what an earlier one queued, but nothing asked for since the reading began", async () => {
  const x = rig();
  await x.read();
  let reads = 0;
  let open = () => {};
  const held = new Promise<void>((d) => (open = d));
  r.rereadReadiness(x.path);
  x.st.reading = () => (reads++, held);
  await until(() => reads === 1);
  // The row changed and changed back while it was read: the older row's reading is this row's.
  x.list({ busy: true });
  x.list();
  open();
  await x.settle();
  assert.equal(reads, 1);
});

test("an extension with no answer for the marked commit is asked by the next reading: turned on after the mark, or Sova stopped before it answered", async () => {
  const x = rig();
  x.st.askers = [{ ...x.st.askers[0]!, state: "off", start: 1 }];
  await x.mark();
  await x.read();
  assert.equal(x.st.asked.length, 0);
  x.st.askers = [{ ...x.st.askers[0]!, state: "on", start: 2 }];
  assert.equal((await x.read(), x.st.asked.length), 1);
  assert.deepEqual(x.lines(await x.read()), ["Guard: passed · fine"]);
  r.resetReadiness();
  const y = rig();
  y.st.say = () => new Promise(() => {});
  await y.mark();
  await y.read();
  y.restart();
  y.st.say = () => ({ state: "unsure", summary: "hm" });
  await y.read();
  assert.deepEqual(y.lines(await y.read()), ["Guard: unsure · hm"], "a first mark's too");
  assert.equal(y.st.asked.length, 2);
});

test("a failure whose note went untold is told when it comes back: the check ran again at that turn, git couldn't be read, the extension was down", async () => {
  const gaps: [string, (x: ReturnType<typeof rig>) => unknown, (x: ReturnType<typeof rig>) => unknown][] = [
    ["running again", async (x) => { x.st.say = () => ({ state: "running", summary: "again" }); await x.asks.askAgain("guard"); }, () => {}],
    ["one down answer", async (x) => { x.st.say = () => { throw new Error("refused"); }; await x.asks.askAgain("guard"); }, () => {}],
    ["one unreadable git read", (x) => { x.st.git = async () => { throw new Error("git"); }; }, (x) => { x.st.git = undefined; }],
    ["down for that turn", (x) => { x.st.askers = [{ ...x.st.askers[0]!, state: "down" }]; }, (x) => { x.st.askers = [{ ...x.st.askers[0]!, state: "on" }]; }],
  ];
  for (const [name, gap, back] of gaps) {
    const x = rig({ served: false });
    const fails = () => ({ state: "fail", summary: "broken" });
    x.st.say = fails;
    await x.mark();
    await x.read();
    await gap(x);
    await x.settle();
    assert.deepEqual(await x.asks.notes(SID, 0), [], name);
    await back(x);
    x.st.say = fails;
    await x.asks.askAgain("guard");
    await x.read();
    assert.equal((await x.asks.notes(SID, 0)).length, 1, `${name}: told now`);
    await x.asks.notes(SID, x.now());
    await x.asks.askAgain("guard");
    await x.read();
    assert.deepEqual(await x.asks.notes(SID, 0), [], `${name}: and once`);
    r.resetReadiness();
  }
});

test("a request that couldn't be sent wasn't told: the next reading sends it", async () => {
  const x = rig();
  x.st.say = () => ({ state: "fail", summary: "broken" });
  let broken = true;
  r.configureReadiness({ nudge: async (_p, text) => { if (broken) throw new Error("no"); x.st.sent.push({ text }); return "rq_0123456789ab"; } });
  await x.mark();
  await x.read();
  assert.deepEqual(x.st.sent, []);
  broken = false;
  await x.read();
  await x.read();
  assert.equal(x.st.sent.length, 1);
});

test("queued into a turn that is stopped before its next step: told at the next turn, once the transcript shows it never got there", async () => {
  const x = rig({ served: false });
  x.st.say = () => ({ state: "fail", summary: "broken" });
  x.st.takes = true;
  await x.read({ busy: true });
  await x.mark();
  await x.read({ busy: true });
  assert.equal(x.st.quiet.length, 1);
  await x.read();
  assert.equal(x.st.quiet.length, 1, "not queued twice");
  // Whatever card note was written meanwhile, this one isn't in it.
  assert.equal((await x.asks.notes(SID, x.now() + 1, [])).length, 1);
  assert.deepEqual(await x.asks.notes(SID, x.now()), []);
  await x.read();
  assert.equal(x.st.quiet.length, 1, "told");
});

test("the queue is switched on while a note waits: the request tells it, alone; one handed over already is told by the note alone", async () => {
  for (const handed of ["no", "by a turn's note", "into a run", "while git is read"]) {
    const x = rig({ served: false });
    x.st.say = () => ({ state: "fail", summary: "broken" });
    x.st.takes = handed === "into a run";
    await x.read({ busy: true });
    await x.mark();
    await x.read({ busy: true });
    if (handed === "by a turn's note") assert.equal((await x.asks.notes(SID, 0)).length, 1);
    const on = async () => { x.st.served = true; await x.read(); await x.read(); };
    let notes: string[];
    if (handed === "while git is read") {
      x.st.git = async () => { x.st.git = undefined; await on(); };
      notes = await x.asks.notes(SID, 0);
    } else {
      await on();
      notes = await x.asks.notes(SID, 0);
    }
    const byNote = handed === "by a turn's note" || handed === "into a run";
    assert.deepEqual([x.st.sent.length, notes.length], byNote ? [0, 1] : [1, 0], handed);
    r.resetReadiness();
  }
});

test("a note that waits is kept until the request is sent: refused, sent or cut off by a restart, the failure is told once", async () => {
  const failed = /^Guard checked feat\/a at 1111111/;
  for (const end of ["refused", "sent", "restart"] as const) {
    const x = rig({ served: false });
    x.st.say = () => ({ state: "fail", summary: "broken" });
    await x.read({ busy: true });
    await x.mark();
    await x.read({ busy: true });
    // The queue comes on, and the request is on its way while the chat's next turn starts.
    let sending = 0;
    let finish = (_ok: boolean) => {};
    r.configureReadiness({ nudge: () => (sending++, new Promise((yes, no) => { finish = (ok) => (ok ? yes("rq_0123456789ab") : no(new Error("That chat takes no merge queue message."))); })) });
    x.st.served = true;
    await x.read();
    assert.equal(sending, 1, end);
    assert.deepEqual(await x.asks.notes(SID, 0), [], `${end}: not the note's to tell while it is sent`);
    if (end === "restart") x.restart();
    else finish(end === "sent");
    await x.settle();
    const told = await x.asks.notes(SID, 0);
    if (end === "sent") assert.deepEqual(told, [], "the request told it");
    else {
      assert.equal(told.length, 1, `${end}: the note is still there`);
      assert.match(told[0]!, failed);
    }
    await x.read();
    await x.read();
    assert.deepEqual([x.st.sent.length, sending], [0, 1], `${end}: no request besides`);
    assert.deepEqual(await x.asks.notes(SID, x.now()), [], `${end}: once`);
    assert.equal(x.store.failedKnown(SID, { ext: "guard", path: TREE, commit: H("1") }), true, end);
    r.resetReadiness();
  }
});

test("Sova stops while a request is being sent: the next start sends it", async () => {
  const x = rig();
  x.st.say = () => ({ state: "fail", summary: "broken" });
  let tries = 0;
  const hang = () => r.configureReadiness({ nudge: async () => (tries++, new Promise(() => {})) });
  hang();
  await x.mark();
  await x.read();
  await x.read();
  assert.equal(tries, 1, "one at a time");
  x.restart();
  await x.read();
  await x.read();
  assert.equal(x.st.sent.length, 1);
  x.restart();
  await x.read();
  assert.equal(x.st.sent.length, 1, "and once");
});

/** Each reading's looks at the tree wait for `go`, which lets the oldest one through. */
function held(x: ReturnType<typeof rig>) {
  const gates: (() => void)[] = [];
  x.st.reading = () => new Promise((d) => void gates.push(d));
  return { gates, go: () => gates.shift()!(), free: () => ((x.st.reading = undefined), gates.splice(0).forEach((g) => g())) };
}
const ends = (p: Promise<unknown>) => {
  const w = { ended: false };
  void p.then(() => (w.ended = true));
  return w;
};
const pause = () => new Promise((d) => setTimeout(d, 15));

test("a wait for a chat's reading ends with the one that counts: not with one a newer request put aside", async () => {
  const x = rig();
  await x.read();
  const h = held(x);
  r.rereadReadiness(x.path);
  await until(() => h.gates.length === 1);
  // The tree changes while it is read: the clean-up asks for a reading of its own.
  const w = ends(r.worktreesRemoved([TREE]));
  h.go();
  await until(() => h.gates.length === 1);
  await pause();
  assert.equal(w.ended, false, "the first reading was put aside");
  x.st.dirty = 3;
  h.free();
  await until(() => w.ended);
  const v = r.readinessReading(x.path);
  assert.equal(v.known && v.value?.trees[0]?.dirtyCount, 3, "and what it waited for is what is there now");
});

test("rereadBranches waits for the readings under way", async () => {
  const x = rig();
  await x.read();
  const h = held(x);
  r.rereadReadiness(x.path);
  await until(() => h.gates.length === 1);
  const w = ends(r.rereadBranches());
  await pause();
  assert.deepEqual([w.ended, h.gates.length], [false, 1], "and looks at nothing itself before");
  h.free();
  await until(() => w.ended);
});

test("a chat that leaves the list ends the waits for it, while another's reading goes on", async () => {
  const x = rig();
  await x.read();
  const other = x.other();
  const h = held(x);
  r.rereadReadiness(x.path);
  await until(() => h.gates.length === 1);
  const w = ends(r.settleReadiness([other.row()], 60_000));
  await pause();
  assert.equal(w.ended, false);
  r.pruneReadiness([x.row()]);
  await until(() => w.ended);
  assert.equal(h.gates.length, 1, "the other reading is still held");
  h.free();
  await x.settle();
});

test("a re-read asked for in the moment the readings run out is made", async () => {
  const x = rig();
  await x.read();
  for (const how of [() => r.rereadReadiness(x.path), () => r.rereadMarked(SID)])
    for (let depth = 0; depth < 12; depth++) {
      await x.mark();
      await x.settle();
      let reads = 0;
      let asked = false;
      x.st.reading = async () => void reads++;
      // Told of a change as the last reading ends, then `depth` turns of the microtask queue later.
      const off = r.onReadinessMoved(() => {
        off();
        let step = Promise.resolve();
        for (let i = 0; i < depth; i++) step = step.then(() => {});
        void step.then(() => ((reads = 0), (asked = true), how()));
      });
      x.st.dirty++;
      r.rereadReadiness(x.path);
      await until(() => asked && reads > 0);
      await x.settle();
    }
});

test("a note tells the newest failure at that commit, one that came while git was read too", async () => {
  const x = rig({ served: false });
  let summary = "1 broken";
  x.st.say = () => ({ state: "fail", summary });
  await x.mark();
  await x.read();
  summary = "2 broken";
  await x.asks.askAgain("guard");
  await x.read();
  assert.match((await x.asks.notes(SID, 0)).join("|"), /^Guard checked feat\/a at 1111111, [^|]* it failed: 2 broken\./);
  x.st.git = async () => {
    x.st.git = undefined;
    x.store.say(SID, TREE, "guard", { commit: x.st.head, at: 1, state: "fail", summary: "3 broken" });
  };
  assert.match((await x.asks.notes(SID, 0)).join("|"), /it failed: 3 broken\./);
});

test("a note goes once it is in the chat, not by when it was made: one added while others are checked waits for the next turn", async () => {
  const x = rig({ served: false });
  x.st.askers = [...x.st.askers, { id: "judge", title: "Judge", api: "http://judge", state: "on" }];
  x.st.say = (_b, ext) => (ext === "judge" ? { state: "pass", summary: "fine" } : { state: "fail", summary: "broken" });
  await x.mark();
  await x.read();
  x.st.git = async () => {
    x.st.git = undefined;
    x.store.say(SID, TREE, "judge", { commit: x.st.head, at: 1, state: "fail", summary: "unsafe" });
    await x.asks.tell(SID, { ext: "judge", path: TREE, commit: x.st.head }, "later");
  };
  assert.match((await x.asks.notes(SID, 0)).join("|"), /^Guard [^|]*$/);
  // The turn's note is written a moment after: only what it holds is done with.
  assert.match((await x.asks.notes(SID, x.now() + 5)).join("|"), /^Judge [^|]*$/);
  // One handed over that never got there (the turn failed) is handed over again.
  assert.match((await x.asks.notes(SID, x.now() - 5)).join("|"), /^Judge [^|]*$/);
  assert.deepEqual(await x.asks.notes(SID, x.now()), []);
});

test("the hidden note rides the chat's next turn, marked as not the user's words", async () => {
  const x = rig({ served: false });
  setReadyNoteSource(async (s, since) => (await x.asks.notes(s, since ? Date.parse(since) : 0)).join("\n") || null);
  x.st.say = () => ({ state: "fail", summary: "broken" });
  await x.mark();
  await x.read();
  assert.match((await withMergeCardNote(null, SID, null)) ?? "", /^From Sova \(not the user's words; nothing to answer\):\nGuard checked feat\/a at 1111111, .*: broken\. /);
  assert.equal(await withMergeCardNote(null, "someone-else", null), null);
  assert.equal(await withMergeCardNote(null, SID, new Date(x.now() + 1).toISOString()), null, "one that reached it isn't told again");
});

test("however often an extension answers, what Sova itself says of a branch comes after one reading at most, and nobody waits for the extension's", async () => {
  const x = rig();
  x.st.say = () => ({ state: "pass", summary: "fine" });
  await x.mark();
  await x.read();
  const other = x.other();
  // It answers without pause: at every look at any tree, and between them.
  let on = true;
  let reads = 0;
  x.st.reading = async () => {
    reads++;
    await null;
    if (on) r.rereadMarked(SID);
    await new Promise((d) => setTimeout(d, 2));
    if (on) r.rereadMarked(SID);
  };
  r.rereadMarked(SID);
  await until(() => reads > 3);
  const dirty = (path: string) => { const v = r.readinessReading(path); return v.known ? v.value?.trees[0]?.dirtyCount : undefined; };
  // A new uncommitted file: seen by the reading under way or the one after it.
  x.st.dirty = 1;
  let from = reads;
  await until(() => dirty(x.path) === 1);
  assert.ok(reads - from <= 6, `${reads - from} looks at the tree`);
  // Another chat's own reading goes before the extension's, of however many chats.
  const others = [other, ...Array.from({ length: 7 }, () => x.other())];
  for (const o of others) o.list();
  await until(() => others.every((o) => dirty(o.path) === 1));
  for (const [i, o] of others.entries()) {
    x.st.dirty = i + 2;
    from = reads;
    o.list({ lastActiveAt: `2026-12-01T10:3${i}:01.000Z` });
    await until(() => dirty(o.path) === i + 2);
    assert.ok(reads - from <= 6, `chat ${i}: ${reads - from} looks at the trees`);
  }
  // A clean-up, the roundup and the queue's switch wait for their own readings only.
  for (const [name, wait] of [["worktreesRemoved", () => r.worktreesRemoved([TREE])], ["settleReadiness", () => r.settleReadiness([x.row(), other.row()], 60_000)], ["rereadBranches", () => r.rereadBranches()]] as const) {
    let ended = false;
    void wait().then(() => (ended = true));
    await until(() => ended).catch(() => assert.fail(`${name} waits for as long as the extension answers`));
  }
  on = false;
  await x.settle();
  const rest = reads;
  await x.settle();
  assert.equal(reads, rest, "and it rests once the answers stop");
});

test("branch.marked: once per mark that is kept, to every listener, a hosted-only one too; none for a refused or taken-back mark", async () => {
  const hub = new EventHub({ onChatEvent: () => () => {}, onAttention: () => () => {}, holdFeed: () => null, onBranchMarked, isHosted: () => true, idOf: (p) => p, chatOf: () => "top" });
  const got: Record<string, StreamEventBody[]> = { all: [], hosted: [] };
  const take = (to: StreamEventBody[]) => (e: { json: string }) => void to.push(JSON.parse(e.json) as StreamEventBody);
  hub.subscribe({ deliver: take(got.all!) }, null);
  hub.subscribe({ deliver: take(got.hosted!), hostedOnly: true }, null);
  try {
    const x = rig();
    x.st.askers = [];
    await x.mark();
    await x.mark("undone");
    assert.equal((await r.markBranch(undefined, { action: "done", path: TREE, branch: "feat/a", commit: x.st.head })).status, 403);
    for (const list of [got.all!, got.hosted!]) {
      const events = list.filter((e) => (e as { type?: string }).type === "event").map(({ ...e }) => ({ ...e, seq: 0, at: 0 }));
      assert.deepEqual(events, [{ type: "event", seq: 0, at: 0, name: "branch.marked", source: "hosted", id: SID, path: x.path, project: main, branch: "feat/a", commit: x.st.head, chat: "top" }]);
    }
  } finally {
    hub.close();
  }
});
