import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { ListReads, ListStallError, type ListReadIo, type ListReadTimers } from "./list-reads";

/** A fake clock: timers fire only when `advance` passes them. */
function clock(): ListReadTimers & { advance(ms: number): void } {
  let now = 0;
  let next = 1;
  const pending = new Map<number, { at: number; fn: () => void }>();
  return {
    now: () => now,
    setTimeout: (fn, ms) => {
      const id = next++;
      pending.set(id, { at: now + ms, fn });
      return id;
    },
    clearTimeout: (h) => void pending.delete(h as number),
    advance(ms) {
      const end = now + ms;
      for (;;) {
        const due = [...pending.entries()].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
        if (!due) break;
        pending.delete(due[0]);
        now = due[1].at;
        due[1].fn();
      }
      now = end;
    },
  };
}

/** Each read sent, settled by hand. */
interface Sent {
  io: ListReadIo;
  resolve(v: string): void;
  reject(e: unknown): void;
}

function make(over: { stallMs?: number; maxStalls?: number; slowMs?: number } = {}) {
  const t = clock();
  const sent: Sent[] = [];
  const landed: string[] = [];
  const failed: unknown[] = [];
  const slow: boolean[] = [];
  const reads = new ListReads<string>({
    read: (io) =>
      new Promise<string>((resolve, reject) => {
        sent.push({ io, resolve, reject });
      }),
    land: (v) => landed.push(v),
    fail: (e) => failed.push(e),
    onSlow: (s) => slow.push(s),
    timers: t,
    stallMs: over.stallMs ?? 1000,
    maxStalls: over.maxStalls ?? 2,
    slowMs: over.slowMs ?? 500,
  });
  return { t, sent, landed, failed, slow, reads };
}

const settle = () => new Promise<void>((r) => setImmediate(r));

describe("ListReads", () => {
  test("single flight: requests during a read send exactly one more, after it lands", async () => {
    const { sent, landed, reads } = make();
    reads.request();
    reads.request();
    reads.request();
    reads.request();
    assert.equal(sent.length, 1);
    sent[0]!.resolve("a");
    await settle();
    assert.deepEqual(landed, ["a"]);
    assert.equal(sent.length, 2);
    sent[1]!.resolve("b");
    await settle();
    assert.deepEqual(landed, ["a", "b"]);
    assert.equal(sent.length, 2);
    assert.equal(reads.busy, false);
  });

  test("a finished answer lands even when asked again meanwhile; none is ever aborted by a request", async () => {
    const { sent, landed, reads } = make();
    reads.request();
    reads.request();
    assert.equal(sent[0]!.io.signal.aborted, false);
    sent[0]!.resolve("first");
    await settle();
    assert.deepEqual(landed, ["first"]);
    assert.equal(reads.aborted, 0);
  });

  test("a failed read reports, and a request made during it still runs after", async () => {
    const { sent, failed, reads } = make();
    reads.request();
    reads.request();
    sent[0]!.reject(new Error("down"));
    await settle();
    assert.equal(failed.length, 1);
    assert.equal(sent.length, 2);
  });

  test("replace aborts the running read, drops its late answer, and sends anew", async () => {
    const { sent, landed, reads } = make();
    reads.request();
    reads.replace();
    assert.equal(sent[0]!.io.signal.aborted, true);
    assert.equal(sent.length, 2);
    sent[0]!.resolve("old");
    sent[1]!.resolve("new");
    await settle();
    assert.deepEqual(landed, ["new"]);
  });

  test("within: a read sent inside the window covers the request, running or landed; outside it, one more goes", async () => {
    const { t, sent, reads } = make();
    reads.request();
    t.advance(100);
    reads.request({ within: 200 }); // running, sent 100ms ago: covered
    sent[0]!.resolve("a");
    await settle();
    assert.equal(sent.length, 1);
    reads.request({ within: 200 }); // landed, sent 100ms ago: covered
    assert.equal(sent.length, 1);
    t.advance(150);
    reads.request({ within: 200 }); // sent 250ms ago: not covered
    assert.equal(sent.length, 2);
    t.advance(300);
    reads.request({ within: 200 }); // running but sent 300ms ago: one after it
    sent[1]!.resolve("b");
    await settle();
    assert.equal(sent.length, 3);
  });

  test("a stall is no byte for stallMs: progress keeps a slow read alive", async () => {
    const { t, sent, landed, reads } = make({ stallMs: 1000 });
    reads.request();
    for (let i = 0; i < 10; i++) {
      t.advance(900);
      sent[0]!.io.progress();
    }
    assert.equal(sent.length, 1);
    assert.equal(sent[0]!.io.signal.aborted, false);
    sent[0]!.resolve("big");
    await settle();
    assert.deepEqual(landed, ["big"]);
  });

  test("a hung read is aborted and sent again, up to maxStalls times, then fails; a late answer of an aborted one is dropped", async () => {
    const { t, sent, landed, failed, reads } = make({ stallMs: 1000, maxStalls: 2 });
    reads.request();
    t.advance(1000);
    assert.equal(sent.length, 2);
    assert.equal(sent[0]!.io.signal.aborted, true);
    t.advance(1000);
    assert.equal(sent.length, 3);
    t.advance(1000);
    assert.equal(sent.length, 3);
    assert.equal(failed.length, 1);
    assert.ok(failed[0] instanceof ListStallError);
    assert.equal(reads.busy, false);
    sent[0]!.resolve("late");
    await settle();
    assert.deepEqual(landed, []);
  });

  test("a retried read that answers lands, and the stall count starts over", async () => {
    const { t, sent, landed, failed, reads } = make({ stallMs: 1000, maxStalls: 1 });
    reads.request();
    t.advance(1000);
    sent[1]!.resolve("second try");
    await settle();
    assert.deepEqual(landed, ["second try"]);
    reads.request();
    t.advance(1000); // one stall: retried, not failed
    assert.equal(failed.length, 0);
    assert.equal(sent.length, 4);
  });

  test("slow: on after slowMs across retries, off when the read lands, never on for a quick read", async () => {
    const { t, sent, slow, reads } = make({ stallMs: 400, slowMs: 500, maxStalls: 5 });
    reads.request();
    sent[0]!.resolve("quick");
    await settle();
    t.advance(1000);
    assert.deepEqual(slow, []);
    reads.request();
    t.advance(400); // hung once: retried, the slow clock keeps running
    assert.deepEqual(slow, []);
    t.advance(100);
    assert.deepEqual(slow, [true]);
    assert.equal(reads.slow, true);
    sent[2]!.resolve("late");
    await settle();
    assert.deepEqual(slow, [true, false]);
  });

  test("dispose aborts the running read and sends nothing after", async () => {
    const { sent, landed, reads } = make();
    reads.request();
    reads.request();
    reads.dispose();
    assert.equal(sent[0]!.io.signal.aborted, true);
    sent[0]!.resolve("x");
    await settle();
    reads.request();
    assert.deepEqual(landed, []);
    assert.equal(sent.length, 1);
  });
});

test("the still-loading note's live fact: bytes so far, or that nothing has answered yet", async () => {
  const { stillLoadingDetail } = await import("./list-reads");
  assert.equal(stillLoadingDetail(0), "Waiting for the server to answer.");
  assert.equal(stillLoadingDetail(300), "1 KB received so far.");
  assert.equal(stillLoadingDetail(312 * 1024), "312 KB received so far.");
  assert.equal(stillLoadingDetail(Math.round(2.5 * 1024 * 1024)), "2.5 MB received so far.");
});
