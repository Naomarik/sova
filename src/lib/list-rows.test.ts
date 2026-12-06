import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { SessionFeedMessage, SessionSummary } from "../../shared/protocol";
import { ListRows } from "./list-rows";
import { byActivity, parseListVersion, rowsDigest } from "./summary-diff";

const row = (id: string, at: number, over: Partial<SessionSummary> = {}): SessionSummary => ({
  id, path: `/s/${id}.jsonl`, cwd: "/w", title: id, createdAt: "", lastActiveAt: new Date(at).toISOString(), model: null, live: null, busy: false, origin: "web", archived: false, ...over,
});
const E = "ep1";
const hello = (version: number, epoch = E): SessionFeedMessage => ({ type: "rows_hello", epoch, version });
const delta = (from: number, upsert: SessionSummary[], remove: string[] = [], epoch = E): SessionFeedMessage => ({ type: "rows", epoch, from, to: from + 1, upsert, remove });
const marks: SessionFeedMessage = { type: "marks", full: true, sessions: [] };
/** The running-requests count the server sends the moment a socket connects, before the feed's hello. */
const inflight: SessionFeedMessage = { type: "llm_inflight", inflight: { count: 0, approximate: 0, partial: false, gaps: [] } };

function make() {
  const published: SessionSummary[][] = [];
  let refetches = 0;
  let restarts = 0;
  const lr = new ListRows({ refetch: () => refetches++, publish: (r) => published.push(r), restartedDuringRead: () => restarts++ });
  return { lr, published, refetches: () => refetches, restarts: () => restarts };
}

/** A tab that read the list at version 0 and opened its socket at version 0. */
function synced(rows: SessionSummary[]) {
  const t = make();
  t.lr.fetchStarted();
  t.lr.socketOpened();
  assert.equal(t.lr.message(hello(0)), true);
  t.lr.snapshot(rows, { epoch: E, version: 0 });
  assert.equal(t.refetches(), 0);
  return t;
}

describe("ListRows", () => {
  test("in order: each delta at the held version is applied, sorted by lastActiveAt, unchanged rows kept by identity", () => {
    const a = row("a", 1);
    const b = row("b", 2);
    const t = synced([b, a]);
    t.lr.message(delta(0, [row("a", 3)]));
    assert.deepEqual(t.published.at(-1)!.map((s) => s.id), ["a", "b"]);
    assert.equal(t.published.at(-1)![1], b);
    t.lr.message(delta(1, [], [b.path]));
    assert.deepEqual(t.published.at(-1)!.map((s) => s.id), ["a"]);
    assert.equal(t.refetches(), 0);
    assert.deepEqual(t.lr.version, { epoch: E, version: 2 });
  });

  test("a gap (from ≠ held version) re-reads and applies nothing", () => {
    const t = synced([row("a", 1)]);
    t.lr.message(delta(1, [row("b", 2)])); // 0→1 was lost
    assert.equal(t.published.length, 0);
    assert.equal(t.refetches(), 1);
    assert.equal(t.lr.following, false);
  });

  test("out of order: a later frame first re-reads; the re-read's answer then follows on", () => {
    const t = synced([row("a", 1)]);
    t.lr.message(delta(1, [row("c", 3)]));
    assert.equal(t.refetches(), 1);
    t.lr.fetchStarted();
    t.lr.message(delta(2, [row("d", 4)])); // waits for the read
    const out = t.lr.snapshot([row("c", 3), row("a", 1)], { epoch: E, version: 2 });
    assert.deepEqual(out.map((s) => s.id), ["d", "c", "a"]);
    assert.deepEqual(t.lr.version, { epoch: E, version: 3 });
    assert.equal(t.refetches(), 1);
  });

  test("deltas wait while a read is in flight, then those after its version are replayed onto it (older ones dropped)", () => {
    const t = synced([row("a", 1)]);
    t.lr.fetchStarted();
    t.lr.message(delta(0, [row("b", 2)]));
    t.lr.message(delta(1, [row("c", 3)]));
    assert.equal(t.published.length, 0);
    // The read was answered at version 1 (it already has b).
    const out = t.lr.snapshot([row("b", 2), row("a", 1)], { epoch: E, version: 1 });
    assert.deepEqual(out.map((s) => s.id), ["c", "b", "a"]);
    assert.equal(t.published.length, 0, "a read's answer is returned, not published");
    assert.equal(t.refetches(), 0);
  });

  test("no rows_hello (an older server or peer): legacy, list_changed is left to the caller, rows frames are ignored", () => {
    const t = make();
    t.lr.socketOpened();
    assert.equal(t.lr.message(marks), false);
    assert.equal(t.lr.message({ type: "list_changed" }), false);
    assert.equal(t.lr.following, false);
    t.lr.fetchStarted();
    const rows = [row("a", 1)];
    assert.equal(t.lr.snapshot(rows, null), rows);
    assert.equal(t.refetches(), 0);
  });

  test("a snapshot without the version header on a rows socket re-reads a few times, then falls back to legacy", () => {
    const t = make();
    t.lr.socketOpened();
    t.lr.message(hello(0));
    for (let i = 0; i < 5; i++) {
      t.lr.fetchStarted();
      t.lr.snapshot([row("a", 1)], null);
    }
    // One for the hello (nothing held), three retries, then no more.
    assert.equal(t.refetches(), 4);
    assert.equal(t.lr.message({ type: "list_changed" }), false, "legacy: the caller re-reads on list_changed");
  });

  test("the digest catches a dropped frame: same version, different rows → re-read; a match does nothing", () => {
    const server = [row("a", 1), row("b", 2, { outlineNow: "x" })];
    const t = synced([row("a", 1), row("b", 2)]);
    t.lr.message({ type: "rows_check", epoch: E, version: 0, digest: rowsDigest([row("a", 1), row("b", 2)]) });
    assert.equal(t.refetches(), 0);
    t.lr.message({ type: "rows_check", epoch: E, version: 0, digest: rowsDigest(server) });
    assert.equal(t.refetches(), 1);
  });

  test("the digest at a version ahead of the held one (the frame and its successors lost) re-reads", () => {
    const t = synced([row("a", 1)]);
    t.lr.message({ type: "rows_check", epoch: E, version: 4, digest: "0" });
    assert.equal(t.refetches(), 1);
  });

  test("epoch change: a frame or a hello of another epoch re-reads; a snapshot of another epoch is not continued", () => {
    const t = synced([row("a", 1)]);
    t.lr.message(delta(0, [row("b", 2)], [], "ep2"));
    assert.equal(t.refetches(), 1);
    assert.equal(t.published.length, 0);
    // A reconnect to a restarted server: new hello, new epoch.
    t.lr.socketOpened();
    t.lr.message(hello(0, "ep2"));
    assert.equal(t.refetches(), 2);
    t.lr.fetchStarted();
    t.lr.snapshot([row("a", 1)], { epoch: "ep1", version: 7 });
    assert.equal(t.lr.following, false);
    assert.equal(t.refetches(), 3);
    t.lr.fetchStarted();
    t.lr.snapshot([row("a", 1)], { epoch: "ep2", version: 0 });
    assert.equal(t.lr.following, true);
  });

  test("a reconnect whose hello names the held version needs no read; any other version does", () => {
    const t = synced([row("a", 1)]);
    t.lr.socketClosed();
    t.lr.socketOpened();
    t.lr.message(hello(0));
    assert.equal(t.refetches(), 0);
    t.lr.socketClosed();
    t.lr.socketOpened();
    t.lr.message(hello(3));
    assert.equal(t.refetches(), 1);
  });

  test("list_changed on a rows socket (too big for a frame) re-reads, and later frames wait for it", () => {
    const t = synced([row("a", 1)]);
    assert.equal(t.lr.message({ type: "list_changed" }), true);
    assert.equal(t.refetches(), 1);
    t.lr.fetchStarted();
    t.lr.message(delta(1, [row("z", 9)]));
    const out = t.lr.snapshot([row("y", 8), row("a", 1)], { epoch: E, version: 1 });
    assert.deepEqual(out.map((s) => s.id), ["z", "y", "a"]);
  });

  test("two reads crossing: an older answer after a newer one keeps the newer rows", () => {
    const t = synced([row("a", 1)]);
    t.lr.fetchStarted();
    t.lr.fetchStarted();
    t.lr.snapshot([row("b", 2), row("a", 1)], { epoch: E, version: 5 });
    const out = t.lr.snapshot([row("a", 1)], { epoch: E, version: 3 });
    assert.deepEqual(out.map((s) => s.id), ["b", "a"]);
  });

  test("a failed read replays what waited onto the held rows", () => {
    const t = synced([row("a", 1)]);
    t.lr.fetchStarted();
    t.lr.message(delta(0, [row("b", 2)]));
    const moved = t.lr.fetchFailed();
    assert.deepEqual(moved?.map((s) => s.id), ["b", "a"]);
  });
});

test("byActivity and the version header", () => {
  const rows = [row("b", 1), row("a", 1), row("c", 2)];
  assert.deepEqual([...rows].sort(byActivity).map((s) => s.id), ["c", "a", "b"]);
  assert.deepEqual(parseListVersion("abc_-1:12"), { epoch: "abc_-1", version: 12 });
  assert.equal(parseListVersion(null), null);
  assert.equal(parseListVersion("x"), null);
});

test("a lost rows_hello: the first rows frame is taken as the hello and the list re-read, then followed", () => {
  const t = make();
  t.lr.socketOpened();
  assert.equal(t.lr.message(marks), false); // legacy so far
  assert.equal(t.lr.message(delta(3, [row("b", 2)])), true);
  assert.equal(t.refetches(), 1);
  t.lr.fetchStarted();
  t.lr.message(delta(4, [row("c", 3)]));
  const out = t.lr.snapshot([row("b", 2), row("a", 1)], { epoch: E, version: 4 });
  assert.deepEqual(out.map((s) => s.id), ["c", "b", "a"]);
  assert.equal(t.lr.following, true);
});

test("a lost rows_hello seen first as a rows_check re-reads too; reads without a version stay legacy whatever comes", () => {
  const t = make();
  t.lr.socketOpened();
  t.lr.message(marks);
  t.lr.message({ type: "rows_check", epoch: E, version: 2, digest: "0" });
  assert.equal(t.refetches(), 1);
  const u = make();
  u.lr.socketOpened();
  u.lr.message(hello(0));
  for (let i = 0; i < 5; i++) {
    u.lr.fetchStarted();
    u.lr.snapshot([row("a", 1)], null);
  }
  const asked = u.refetches();
  u.lr.message(delta(0, [row("b", 2)]));
  assert.equal(u.refetches(), asked, "no read loop once reads proved unversioned");
});

describe("ListRows holding the open scope (scope=open)", () => {
  /** A tab whose first read was the open scope at version 0. */
  function openSynced(rows: SessionSummary[]) {
    const held: number[] = [];
    const published: SessionSummary[][] = [];
    let refetches = 0;
    const lr = new ListRows({ refetch: () => refetches++, publish: (r) => published.push(r), heldBack: (n) => held.push(n) });
    lr.fetchStarted();
    lr.socketOpened();
    lr.message(hello(0));
    lr.snapshot(rows, { epoch: E, version: 0 }, "open");
    return { lr, held, published, refetches: () => refetches };
  }

  test("an upsert out of the scope (archived now, or a helper's own session) leaves the rows held; one in it joins; a remove of a path not held is nothing", () => {
    const a = row("a", 1);
    const t = openSynced([a]);
    assert.equal(t.lr.held, "open");
    t.lr.message(delta(0, [row("a", 3, { archived: true })]));
    assert.deepEqual(t.published.at(-1)!.map((s) => s.id), []);
    t.lr.message(delta(1, [row("w", 4, { workerSession: true, origin: "external" })]));
    assert.deepEqual(t.published.at(-1)!.map((s) => s.id), []);
    t.lr.message(delta(2, [row("live", 5, { archived: true, live: { pid: 1 } as never })]));
    assert.deepEqual(t.published.at(-1)!.map((s) => s.id), ["live"], "a live archived row stays on top, so it is held");
    t.lr.message(delta(3, [], ["/s/gone.jsonl"]));
    assert.deepEqual(t.published.at(-1)!.map((s) => s.id), ["live"]);
    assert.equal(t.refetches(), 0);
  });

  test("a frame's archived count is what the scope leaves out at its version", () => {
    const t = openSynced([row("a", 1)]);
    t.lr.message({ ...delta(0, [row("a", 3, { archived: true })]), archived: 7 } as SessionFeedMessage);
    assert.deepEqual(t.held, [7]);
  });

  test("rows_check compares the open digest; a server without one isn't checked; the full digest is not the open scope's", () => {
    const rows = [row("a", 1), row("b", 2)];
    const t = openSynced(rows);
    t.lr.message({ type: "rows_check", epoch: E, version: 0, digest: "whole-list-digest", open: rowsDigest(rows), archived: 3 });
    assert.equal(t.refetches(), 0);
    assert.deepEqual(t.held, [3]);
    t.lr.message({ type: "rows_check", epoch: E, version: 0, digest: "whole-list-digest" });
    assert.equal(t.refetches(), 0, "no open digest: nothing to compare");
    t.lr.message({ type: "rows_check", epoch: E, version: 0, digest: rowsDigest(rows), open: rowsDigest([rows[0]!]) });
    assert.equal(t.refetches(), 1, "the open digest differs: re-read");
  });

  test("a full read replaces the open scope; an older full read crossing a newer open one still asks for the rows it owes", () => {
    const t = openSynced([row("a", 1)]);
    t.lr.message(delta(0, [row("b", 2)]));
    t.lr.fetchStarted();
    t.lr.snapshot([row("a", 1), row("z", 0, { archived: true })], { epoch: E, version: 0 }, "all");
    assert.equal(t.lr.held, "open", "the older read stands down");
    assert.equal(t.refetches(), 1);
    t.lr.fetchStarted();
    t.lr.snapshot([row("a", 1), row("b", 2), row("z", 0, { archived: true })], { epoch: E, version: 1 }, "all");
    assert.equal(t.lr.held, "all");
    t.lr.message(delta(1, [row("a", 3, { archived: true })]));
    assert.deepEqual(t.published.at(-1)!.map((s) => s.id).sort(), ["a", "b", "z"], "holding every row, an archived upsert stays");
  });
});

describe("ListRows after a server start: the saved list first, then the check", () => {
  test("a saved answer is held and followed: the check's rows frame updates only the changed rows, and its rows_check ends provisional", () => {
    const a = row("a", 1);
    const b = row("b", 2);
    const t = make();
    t.lr.fetchStarted();
    t.lr.socketOpened();
    t.lr.message(hello(5)); // the feed's base is the saved list, under the start's epoch
    const shown = t.lr.snapshot([b, a], { epoch: E, version: 5 }, "all", true);
    assert.deepEqual(shown.map((s) => s.id), ["b", "a"]);
    assert.equal(t.lr.provisional, true);
    assert.equal(t.refetches(), 0, "a saved answer at the feed's version needs no read");
    // The check: "a" changed while Sova was down.
    t.lr.message(delta(5, [row("a", 3)]));
    assert.deepEqual(t.published.at(-1)!.map((s) => s.id), ["a", "b"]);
    assert.equal(t.published.at(-1)![1], b, "an unchanged row keeps its identity");
    assert.equal(t.lr.provisional, true);
    const rows = t.published.at(-1)!;
    t.lr.message({ type: "rows_check", epoch: E, version: 6, digest: rowsDigest(rows) });
    assert.equal(t.lr.provisional, false);
    assert.equal(t.refetches(), 0);
  });

  test("a check too big for a frame (list_changed) re-reads, and the read's answer (not saved) ends provisional", () => {
    const t = make();
    t.lr.fetchStarted();
    t.lr.socketOpened();
    t.lr.message(hello(5));
    t.lr.snapshot([row("a", 1)], { epoch: E, version: 5 }, "all", true);
    t.lr.message({ type: "list_changed" });
    assert.equal(t.refetches(), 1);
    assert.equal(t.lr.provisional, true);
    t.lr.fetchStarted();
    t.lr.snapshot([row("a", 1), row("z", 9)], { epoch: E, version: 6 });
    assert.equal(t.lr.provisional, false);
  });

  test("no rows socket: a saved answer stays provisional until a later read lands (the caller's safety net)", () => {
    const t = make();
    t.lr.fetchStarted();
    t.lr.snapshot([row("a", 1)], { epoch: E, version: 5 }, "all", true);
    assert.equal(t.lr.provisional, true);
    t.lr.message({ type: "list_changed" }); // legacy: left to the caller
    assert.equal(t.lr.provisional, true);
    t.lr.fetchStarted();
    t.lr.snapshot([row("a", 1)], { epoch: E, version: 6 });
    assert.equal(t.lr.provisional, false);
  });
});

test("a window holding a list sees a server start as a hello of another epoch: restarted, until the next read lands", () => {
  const t = synced([row("a", 1)]);
  assert.equal(t.lr.restarted, false);
  t.lr.socketClosed();
  t.lr.socketOpened();
  t.lr.message(hello(0)); // same epoch: a reconnect, not a start
  assert.equal(t.lr.restarted, false);
  t.lr.socketClosed();
  t.lr.socketOpened();
  t.lr.message(hello(7, "ep2"));
  assert.equal(t.lr.restarted, true);
  assert.equal(t.refetches(), 1);
  t.lr.fetchStarted();
  t.lr.snapshot([row("a", 1), row("b", 2)], { epoch: "ep2", version: 7 }, "all", true);
  assert.equal(t.lr.restarted, false);
  assert.equal(t.lr.provisional, true, "a saved answer after a start is provisional though rows were held");
});

test("a frame that isn't the list's before rows_hello (the running-requests count, sent on connect) leaves the socket's kind open", () => {
  const t = make();
  t.lr.fetchStarted();
  t.lr.snapshot([row("a", 1)], { epoch: E, version: 0 });
  t.lr.socketOpened();
  assert.equal(t.lr.message(inflight), false);
  assert.equal(t.lr.message(hello(0)), true);
  assert.equal(t.lr.following, true);
  // The next delta follows on: no read.
  t.lr.message(delta(0, [row("b", 2)]));
  assert.deepEqual(t.published.at(-1)!.map((s) => s.id), ["b", "a"]);
  assert.equal(t.refetches(), 0);
});

test("a server start seen after the running-requests count still marks the next read as a first read", () => {
  const t = synced([row("a", 1)]);
  t.lr.socketClosed();
  t.lr.socketOpened();
  t.lr.message(inflight);
  t.lr.message(hello(4, "ep2"));
  assert.equal(t.lr.restarted, true);
  assert.equal(t.refetches(), 1);
});

test("a reconnect's read sent before the hello names a server start: the host is told, so it sends that read as a first read", () => {
  const t = synced([row("a", 1)]);
  t.lr.socketClosed();
  t.lr.socketOpened();
  t.lr.fetchStarted(); // the reconnect's read (again=1), out before the hello
  t.lr.message(hello(0)); // same epoch: no start
  assert.equal(t.restarts(), 0);
  t.lr.socketClosed();
  t.lr.socketOpened();
  t.lr.message(hello(3, "ep2"));
  assert.equal(t.restarts(), 1);
  assert.equal(t.lr.restarted, true);
  assert.equal(t.refetches(), 0, "a read is out: the host replaces it, nothing more is asked");
});

test("a first read answered before any socket joined is at an epoch the first hello replaces: no server start, the re-read says again", () => {
  const t = make();
  t.lr.fetchStarted();
  t.lr.snapshot([row("a", 1)], { epoch: "before-listeners", version: 0 }, "open", false);
  t.lr.socketOpened();
  t.lr.message(inflight);
  t.lr.message(hello(0));
  assert.equal(t.lr.restarted, false);
  assert.equal(t.restarts(), 0);
  assert.equal(t.refetches(), 1);
});
