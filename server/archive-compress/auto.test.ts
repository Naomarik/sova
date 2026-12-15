// What an archived chat gets, and the background pass that makes sure it got it
// (§app.session-list/archive-compression "At the Archive click", "On its own"): the rules are pure, the pass runs
// on handed-in work.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { AUTO_AGE_DAYS, compressible, indexable, passWork, startArchivePass, type IndexState } from "./auto";

const now = Date.parse("2026-11-24T00:00:00Z");
const ago = (days: number) => new Date(now - days * 86_400_000).toISOString();
const row = (id: string, days: number, extra: Record<string, unknown> = {}) =>
  ({ id, path: `/s/${id}.jsonl`, lastActiveAt: ago(days), archived: true, origin: "web", live: null, busy: false, ...extra }) as any;

/** Every kind of row the pass may meet, each named for what sets it apart. */
const kinds = {
  archived: row("archived", 1),
  old: row("old", 400),
  openHere: row("openHere", 1, { archived: false }),
  terminal: row("terminal", 1, { archived: false, origin: "external" }),
  terminalLive: row("terminalLive", 1, { archived: false, origin: "external", live: { pid: 1, status: "x" } }),
  helper: row("helper", 1, { workerSession: true }),
  overseer: row("overseer", 1, { overseer: true }),
  projectOverseer: row("projectOverseer", 1, { projectOverseer: true }),
  org: row("org", 1, { org: { id: "o" } }),
  baton: row("baton", 1, { baton: { id: "b" } }),
  queue: row("queue", 1, { queueChat: { role: "thread" } }),
  busy: row("busy", 1, { busy: true }),
  compressed: row("compressed", 1, { compressed: true }),
  movedYoung: row("movedYoung", AUTO_AGE_DAYS - 1, { moved: { to: "x", peer: "p", tid: "t", at: ago(1) } }),
  movedOld: row("movedOld", AUTO_AGE_DAYS + 1, { moved: { to: "x", peer: "p", tid: "t", at: ago(1) } }),
};

describe("which archived chats are indexed and compressed", () => {
  test("indexed: every chat an archiver archived, compressed or not; never a terminal-only Archive chat nor a hidden kind", () => {
    const got = Object.entries(kinds).filter(([, r]) => indexable(r)).map(([k]) => k);
    assert.deepEqual(got, ["archived", "old", "busy", "compressed", "movedYoung", "movedOld"]);
  });

  test("compressed: what was archived, whatever its age, not mid-turn nor compressed; a Moved row only past the old age; no switch", () => {
    const got = Object.entries(kinds).filter(([, r]) => compressible(r, now)).map(([k]) => k);
    assert.deepEqual(got, ["archived", "old", "movedOld"]);
  });
});

describe("the pass's work", () => {
  const fresh = new Set(["old"]);
  const state = (id: string): IndexState => (fresh.has(id) ? "fresh" : "absent");
  test("newest first: a compressed chat with no index is read once, what should be compressed is compressed (indexed on the way), the rest indexed", () => {
    const rows = [kinds.old, kinds.compressed, kinds.terminal, kinds.helper, kinds.movedYoung, row("newest", 0), kinds.busy];
    assert.deepEqual(passWork(rows, state, now).map((w) => `${w.id}:${w.work}`), ["newest:compress", "compressed:index-compressed", "movedYoung:index", "old:compress"]);
  });
  test("nothing left: a fresh index on a compressed chat or on one that stays as it is gives no work", () => {
    const all = new Set(["compressed", "terminal", "movedYoung"]);
    assert.deepEqual(passWork([kinds.compressed, kinds.terminal, kinds.movedYoung], (id) => (all.has(id) ? "fresh" : "absent"), now), []);
  });
  test("a chat whose state can't be read is work like a stale one; the other chats still get theirs", () => {
    const rows = [kinds.movedYoung, kinds.compressed, row("other", 2, { moved: { to: "x", peer: "p", tid: "t", at: ago(1) } })];
    const state = (id: string): IndexState => {
      if (id === "movedYoung") throw Object.assign(new Error("EACCES: permission denied"), { code: "EACCES" });
      return "absent";
    };
    assert.deepEqual(passWork(rows, state, now).map((w) => `${w.id}:${w.work}`), ["compressed:index-compressed", "other:index", "movedYoung:index"]);
  });

  test("a stale index is work like a missing one", () => {
    assert.deepEqual(passWork([kinds.movedYoung], () => "stale", now).map((w) => w.work), ["index"]);
  });
});

describe("startArchivePass", () => {
  const quiet = { passMs: 3_600_000, firstMs: 3_600_000, pauseMs: 0 };
  test("one pass does all its work a step at a time; what compress didn't take is tried at the next pass, an index failure waits", async () => {
    const clock = now;
    const compressedNow = new Set<string>();
    const indexed: string[] = [];
    const lines: string[] = [];
    let compressCalls = 0;
    const rows = Array.from({ length: 7 }, (_, i) => row(`c${i}`, i));
    const p = startArchivePass({
      ...quiet,
      now: () => clock,
      rows: () => rows.map((r) => ({ ...r, compressed: compressedNow.has(r.id) || undefined })),
      state: (id) => (indexed.includes(id) ? "fresh" : "absent"),
      compress: async (paths) => {
        compressCalls++;
        // c1 is busy the first time.
        const ids = paths.map((x) => x.slice(3, -6)).filter((id) => id !== "c1" || compressCalls > 3);
        for (const id of ids) {
          compressedNow.add(id);
          indexed.push(id);
        }
        return { compressedIds: ids };
      },
      index: async () => {},
      indexCompressed: async () => {},
      log: (l) => lines.push(l),
    });
    try {
      assert.equal(await p.pass(), 6);
      assert.equal(compressCalls, 3, "7 chats, 3 a step");
      assert.deepEqual(p.progress(), { total: 7, left: 0, running: false });
      assert.equal(await p.pass(), 1, "the busy one, at the next pass");
      assert.equal(await p.pass(), 0, "nothing left");
    } finally {
      p.stop();
    }
  });

  test("a chat whose index fails is named once and waits, doubling, before it is tried again", async () => {
    let clock = now;
    let tries = 0;
    const lines: string[] = [];
    const p = startArchivePass({
      ...quiet,
      now: () => clock,
      rows: () => [kinds.compressed],
      state: () => "absent",
      compress: async () => ({ compressedIds: [] }),
      index: async () => {},
      indexCompressed: async () => {
        tries++;
        throw new Error("doesn't read back as it was compressed");
      },
      log: (l) => lines.push(l),
    });
    try {
      await p.pass();
      await p.pass();
      assert.equal(tries, 1, "not again before its wait");
      clock += quiet.passMs;
      await p.pass();
      assert.equal(tries, 2, "after one pass period");
      clock += quiet.passMs;
      await p.pass();
      assert.equal(tries, 2, "then twice as long");
      clock += quiet.passMs;
      await p.pass();
      assert.equal(tries, 3);
      assert.equal(lines.filter((l) => l.includes("couldn't be indexed")).length, 1, "named in the log once");
    } finally {
      p.stop();
    }
  });
});
