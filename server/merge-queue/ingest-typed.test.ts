// The queue's door for a typed "land it" (ingest.ts) with the server's own conversation check (typed-check.ts): a
// landing.json record is queued only when its chat, working on the branch, shows the user typed it; it waits for the
// tool's result for a while after its own time; each step is taken once, ever. Real repo and worktrees, real saved
// conversations read by the server's reader; only the session list is stood in for (a map of chats).
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";
import { ENTRY_FINAL } from "../../shared/merge-queue";
import { canonical } from "../../pi-config/extensions/worktrees/state.ts";
import { readBranch } from "../harness/pi/reader";
import { realGit } from "./guard";
import { type IngestDeps, ingestOnce, notTypedWords, PENDING_MS, startIngest } from "./ingest";
import { makeKit } from "./testing/queue-kit";
import { type CheckedChat, typedCheck, worktreeOfBranch } from "./typed-check";
import { Convo } from "./typed-word.test.helper";

const T0 = Date.parse("2026-12-01T10:00:00Z");

async function setup() {
  const k = makeKit();
  const q = await k.q();
  await q.pause("hold");
  const file = join(k.repo.state, "landing.json");
  const dir = join(k.repo.scratch, "chats");
  mkdirSync(dir, { recursive: true });
  const chats = new Map<string, CheckedChat>();
  const told: { session: string; text: string }[] = [];
  const clock = { now: T0 };
  const deps = (): IngestDeps => ({
    file,
    seenFile: join(k.repo.state, "merge-queue", "ingest.json"),
    usedFile: join(k.repo.state, "merge-queue", "typed-steps.json"),
    roots: () => [k.repo.root],
    served: async () => true,
    repoOf: async () => k.repo.root,
    queue: () => k.q(),
    verify: typedCheck({ chatOf: async (id) => chats.get(id), history: (p) => readBranch(p), worktreeOf: (root, b) => worktreeOfBranch(realGit, root, b) }),
    refused: (session, text) => void told.push({ session, text }),
    now: () => clock.now,
  });
  assert.deepEqual(await ingestOnce(deps()), [], "the first read is a baseline");
  /** A chat: its conversation saved under `id`, listed with `row`'s fields. */
  const chat = (id: string, c: Convo, row: Partial<CheckedChat> = {}) => chats.set(id, { path: c.write(join(dir, `${id}.jsonl`)), cwd: c.cwd, ...row });
  /** Append a record to landing.json as any writer could (the tool's `recordGoAhead` keeps one per branch and commit). */
  const record = (g: Record<string, unknown>) => {
    let d: { v: 1; goAheads: unknown[] } = { v: 1, goAheads: [] };
    try {
      d = JSON.parse(readFileSync(file, "utf8"));
    } catch {}
    d.goAheads.push({ by: "owner-chat", at: new Date(clock.now).toISOString(), ...g });
    writeFileSync(file, JSON.stringify(d));
  };
  const open = (branch: string) => q.entries().filter((e) => e.branch === branch && !ENTRY_FINAL.includes(e.state));
  return { k, q, file, chats, chat, record, told, clock, open, deps, pass: () => ingestOnce(deps()) };
}

describe("typed go-aheads the chat's conversation bears out", () => {
  test("a real step is queued at that commit with the message's flags; the record's own flags are ignored", async () => {
    const t = await setup();
    try {
      const b = t.k.repo.branch("feat/b", { "b.txt": "b\n" });
      const c1 = new Convo(b.path);
      c1.user("land it");
      c1.land("feat/b", b.head);
      t.chat("s1", c1);
      t.record({ branch: "feat/b", commit: b.head, session: "s1", withoutReview: true, withoutSpecs: true, via: "github-pr" });
      const d = t.k.repo.branch("feat/d", { "d.txt": "d\n" });
      // The chat works in the main checkout and tracks the worktree it created.
      const c2 = new Convo(t.k.repo.root);
      c2.tracks(canonical(d.path), "feat/d");
      c2.user("land it, skip review");
      c2.land("feat/d", d.head);
      t.chat("s2", c2);
      t.record({ branch: "feat/d", commit: d.head, session: "s2" });
      const did = await t.pass();
      assert.equal(did.filter((l) => l.startsWith("queued")).length, 2, did.join("\n"));
      const eb = t.open("feat/b")[0]!;
      assert.equal(eb.commit, b.head);
      assert.equal(eb.approval.by, "typed");
      assert.equal(eb.approval.withoutReview, undefined, "the record said skip review; the message didn't");
      assert.equal(eb.approval.withoutSpecs, undefined);
      assert.equal(eb.approval.via, undefined);
      assert.equal(t.open("feat/d")[0]!.approval.withoutReview, true, "the message's own flag");
      assert.deepEqual(t.told, []);
    } finally {
      await t.k.done();
    }
  });

  test("refused and told: no chat found, a worker, a queue chat, a chat not on the branch, a message it didn't type", async () => {
    const t = await setup();
    try {
      const b = t.k.repo.branch("feat/b", { "b.txt": "b\n" });
      const typed = (cwd: string) => {
        const c = new Convo(cwd);
        c.user("land it");
        c.land("feat/b", b.head);
        return c;
      };
      t.chat("worker", typed(b.path), { workerSession: true });
      t.chat("thread", typed(b.path), { queueChat: { role: "thread" } });
      // In the main checkout, tracking another worktree.
      const away = typed(t.k.repo.root);
      away.tracks(join(t.k.repo.scratch, ".worktrees", "proj-feat-other"), "feat/other");
      t.chat("away", away);
      const sent = new Convo(b.path);
      sent.marker("sova-overseer-sent", sent.user("land it"));
      sent.land("feat/b", b.head);
      t.chat("sent", sent);
      const cases: [string, string][] = [["gone", "no session"], ["worker", "worker"], ["thread", "queue chat"], ["away", "not this branch's chat"], ["sent", "sent by the Overseer"]];
      for (const [session] of cases) t.record({ branch: "feat/b", commit: b.head, session });
      // And one naming no chat at all: refused, nobody to tell.
      t.record({ branch: "feat/b", commit: b.head });
      const did = await t.pass();
      assert.deepEqual(t.open("feat/b"), []);
      for (const [session, why] of cases) assert.ok(did.includes(`typed go-ahead for feat/b at ${b.head.slice(0, 7)} from session ${session} refused: ${why}`), `${session}: ${did.join("\n")}`);
      assert.ok(did.some((l) => l.endsWith("from session (none) refused: no session")));
      assert.deepEqual(t.told, cases.map(([session]) => ({ session, text: notTypedWords("feat/b", b.head) })));
      assert.equal(notTypedWords("feat/b", b.head), `feat/b at ${b.head.slice(0, 7)} couldn't be queued to land: Sova found no "land it" typed by the user in this chat for that commit. They can type it here again, or press Land.`);
      assert.deepEqual(await t.pass(), [], "each refused once");
    } finally {
      await t.k.done();
    }
  });

  test("a record waits for its step until PENDING_MS after its own time, across a restart; then it is refused once", async () => {
    const t = await setup();
    try {
      const b = t.k.repo.branch("feat/b", { "b.txt": "b\n" });
      const c = new Convo(b.path);
      c.user("land it");
      t.chat("s1", c);
      t.record({ branch: "feat/b", commit: b.head, session: "s1" });
      const late = t.k.repo.branch("feat/late", { "l.txt": "l\n" });
      const never = new Convo(late.path);
      never.user("land it");
      t.chat("s2", never);
      t.record({ branch: "feat/late", commit: late.head, session: "s2" });
      // 2 s on: no result yet, nothing done.
      t.clock.now = T0 + 2_000;
      assert.deepEqual(await t.pass(), []);
      // 3 s on, the tool's result reaches the file; 4 s on, it is queued.
      c.land("feat/b", b.head);
      t.chat("s1", c);
      t.clock.now = T0 + 4_000;
      assert.match((await t.pass()).join("\n"), /^queued feat\/b/);
      // Each pass is a fresh read (as after a restart): just before the end of its wait, still waiting.
      t.clock.now = T0 + PENDING_MS - 1;
      assert.deepEqual(await t.pass(), []);
      assert.deepEqual(t.told, []);
      t.clock.now = T0 + PENDING_MS + 1;
      assert.deepEqual(await t.pass(), [`typed go-ahead for feat/late at ${late.head.slice(0, 7)} from session s2 refused: timed out (no worktree land result for that commit in its conversation)`]);
      assert.deepEqual(t.told, [{ session: "s2", text: notTypedWords("feat/late", late.head) }]);
      // Its result arriving later changes nothing: refused once, for good.
      never.land("feat/late", late.head);
      t.chat("s2", never);
      assert.deepEqual(await t.pass(), []);
      assert.deepEqual(t.open("feat/late"), []);
    } finally {
      await t.k.done();
    }
  });

  test("a step is taken once: after Remove from Queue, 1,001 junk records and one naming the same step queue nothing", async () => {
    const t = await setup();
    try {
      const b = t.k.repo.branch("feat/b", { "b.txt": "b\n" });
      const c = new Convo(b.path);
      c.user("land it");
      c.land("feat/b", b.head);
      t.chat("s1", c);
      t.record({ branch: "feat/b", commit: b.head, session: "s1" });
      await t.pass();
      const [e] = t.open("feat/b");
      assert.ok(e, "the real step queued");
      await t.q.cancel(e.id);
      assert.deepEqual(t.open("feat/b"), []);
      // Enough records to push the first one's mark out of the capped seen list, then the same step claimed again.
      t.clock.now += 1_000;
      for (let i = 0; i < 1001; i++) t.record({ branch: `feat/junk-${i}`, commit: i.toString(16).padStart(40, "0") });
      t.record({ branch: "feat/b", commit: b.head, session: "s1" });
      const did = [...(await t.pass()), ...(await t.pass())];
      assert.deepEqual(t.open("feat/b"), [], "never queued again");
      assert.ok(did.includes(`typed go-ahead for feat/b at ${b.head.slice(0, 7)} from session s1 refused: used already`), did.filter((l) => l.includes("feat/b")).join("\n"));
      // The user typing it again is a new step: it lands.
      c.user("land it");
      c.land("feat/b", b.head);
      t.chat("s1", c);
      t.clock.now += 1_000;
      t.record({ branch: "feat/b", commit: b.head, session: "s1" });
      assert.match((await t.pass()).join("\n"), /queued feat\/b/);
      assert.equal(t.open("feat/b").length, 1);
    } finally {
      await t.k.done();
    }
  });
});

describe("the door's timing", () => {
  test("landing.json is read when written, with no poll; the poll runs only while a go-ahead waits for its chat's result", async () => {
    const t = await setup();
    const until = async (ok: () => boolean, what: string) => {
      for (let i = 0; i < 300 && !ok(); i++) await new Promise((r) => setTimeout(r, 10));
      assert.ok(ok(), what);
    };
    const door = startIngest({ ...t.deps(), log: () => {} }, 50);
    try {
      await new Promise((r) => setTimeout(r, 100));
      assert.equal(door.polling(), false, "nothing waits: no poll");
      const b = t.k.repo.branch("feat/w", { "w.txt": "w\n" });
      const c = new Convo(b.path);
      c.user("land it");
      t.chat("sw", c);
      t.record({ branch: "feat/w", commit: b.head, session: "sw" });
      await until(() => door.polling(), "the write is read at once and its go-ahead waits for the tool's result: polled");
      assert.equal(t.open("feat/w").length, 0);
      c.land("feat/w", b.head);
      t.chat("sw", c);
      await until(() => t.open("feat/w").length === 1, "the poll queues it once the result is there");
      await until(() => !door.polling(), "nothing waits again: the poll stops");
    } finally {
      door.stop();
      await t.k.done();
    }
  });
});
