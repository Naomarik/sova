import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { ListReads, ListStallError, listErrorOf, type ListReadIo, type ListReadTimers } from "./list-reads";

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

function make(over: { stallMs?: number; maxStalls?: number; slowMs?: number; retryMs?: number; retryMaxMs?: number; sentLater?: boolean } = {}) {
  const t = clock();
  const sent: Sent[] = [];
  const landed: string[] = [];
  const failed: unknown[] = [];
  const slow: boolean[] = [];
  const retries: number[] = [];
  const reads = new ListReads<string>({
    read: (io) =>
      new Promise<string>((resolve, reject) => {
        // `sentLater`: the read waits for a background slot, so its clock starts when the test calls io.sent().
        if (!over.sentLater) io.sent();
        sent.push({ io, resolve, reject });
      }),
    land: (v) => landed.push(v),
    fail: (e) => failed.push(e),
    onSlow: (s) => slow.push(s),
    retrying: (_e, ms) => retries.push(ms),
    timers: t,
    stallMs: over.stallMs ?? 1000,
    maxStalls: over.maxStalls ?? 2,
    slowMs: over.slowMs ?? 500,
    retryMs: over.retryMs ?? 2000,
    retryMaxMs: over.retryMaxMs ?? 6000,
  });
  return { t, sent, landed, failed, slow, retries, reads, settle };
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

  test("within: a read still waiting for its send covers the ask, so no second read goes behind it", async () => {
    const { sent, reads } = make({ sentLater: true });
    reads.request();
    // api.ts waits for a background slot before sending; an ask meanwhile must not queue one more behind it.
    reads.request({ within: 200 });
    sent[0]!.io.sent();
    reads.request({ within: 200 }); // sent just now: covered by the `within` window as before
    assert.equal(sent.length, 1);
    sent[0]!.resolve("a");
    await settle();
    assert.equal(sent.length, 1, "the covering read answered, and nothing went behind it");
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

  test("a read waiting for a background slot is not hung: the stall and slow clocks start when it is sent", async () => {
    const t = clock();
    const sentIos: Sent[] = [];
    const slow: boolean[] = [];
    const failed: unknown[] = [];
    const landed: string[] = [];
    let release!: () => void;
    const slot = new Promise<void>((go) => (release = go));
    let asked = 0;
    const reads = new ListReads<string>({
      read: (io) =>
        new Promise<string>((resolve, reject) => {
          asked++;
          void slot.then(() => {
            io.sent();
            sentIos.push({ io, resolve, reject });
          });
        }),
      land: (v) => landed.push(v),
      fail: (e) => failed.push(e),
      onSlow: (s) => slow.push(s),
      timers: t,
      stallMs: 1000,
      maxStalls: 2,
      slowMs: 500,
    });
    reads.request();
    assert.equal(asked, 1);
    t.advance(5000); // five stalls' worth of queueing
    assert.equal(sentIos.length, 0, "queued, nothing sent");
    assert.deepEqual(failed, [], "a queued read is not hung, so nothing has failed");
    assert.equal(reads.slow, false, "and the page is not told the server is still loading");
    assert.equal(reads.busy, true, "it is still a read on its way");
    release();
    await settle();
    assert.equal(sentIos.length, 1, "a slot freed: it was sent once");
    t.advance(500);
    assert.deepEqual(slow, [true], "the still-loading clock runs from the send");
    t.advance(500);
    await settle();
    assert.equal(sentIos.length, 2, "and the stall clock too: no answer for stallMs sends it again");
    assert.equal(sentIos[0]!.io.signal.aborted, true);
    sentIos[1]!.resolve("late but fine");
    await settle();
    assert.deepEqual(landed, ["late but fine"]);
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

  test("a retried read that answers lands", async () => {
    const { t, sent, landed, failed, reads } = make({ stallMs: 1000, maxStalls: 1 });
    reads.request();
    t.advance(1000);
    sent[1]!.resolve("second try");
    await settle();
    assert.deepEqual(landed, ["second try"]);
    assert.equal(failed.length, 0);
  });

  test("slow: on after slowMs across retries, off when the read lands, never on for a quick read", async () => {
    const { t, sent, slow, reads } = make({ stallMs: 400, slowMs: 500, maxStalls: 5 });
    reads.request();
    t.advance(400); // hung once: retried, the slow clock keeps running
    assert.deepEqual(slow, []);
    t.advance(100);
    assert.deepEqual(slow, [true]);
    assert.equal(reads.slow, true);
    sent[1]!.resolve("late");
    await settle();
    assert.deepEqual(slow, [true, false]);
    reads.request();
    sent[2]!.resolve("quick");
    await settle();
    t.advance(1000);
    assert.deepEqual(slow, [true, false]);
  });

  /** A list landed: what the later tests start from. */
  async function holding(over: Parameters<typeof make>[0] = {}) {
    const m = make(over);
    m.reads.request();
    m.sent[0]!.resolve("held");
    await m.settle();
    return m;
  }

  test("with a list landed, a failed read never fails out loud: it is tried again quietly, 2 s, 4 s, then capped at 6 s", async () => {
    const { t, sent, failed, retries, reads } = await holding({ retryMs: 2000, retryMaxMs: 6000 });
    reads.request();
    sent[1]!.reject(new Error("503 busy"));
    await settle();
    assert.equal(failed.length, 0);
    assert.deepEqual(retries, [2000]);
    assert.equal(reads.retryWaiting, true);
    t.advance(1999);
    assert.equal(sent.length, 2);
    t.advance(1);
    assert.equal(sent.length, 3);
    sent[2]!.reject(new Error("503 busy"));
    await settle();
    t.advance(4000);
    sent[3]!.reject(new Error("503 busy"));
    await settle();
    t.advance(6000);
    sent[4]!.reject(new Error("503 busy"));
    await settle();
    assert.deepEqual(retries, [2000, 4000, 6000, 6000]);
    assert.equal(failed.length, 0);
  });

  test("with a list landed, a read that hangs past its resends never fails: it waits its turn, and the wait doubles", async () => {
    const { t, sent, failed, retries, reads } = await holding({ stallMs: 1000, maxStalls: 2, retryMs: 2000 });
    reads.request();
    t.advance(3000); // hung 3 times: sent again twice at once, then the quiet wait
    assert.equal(sent.length, 4);
    assert.equal(sent[3]!.io.signal.aborted, true);
    assert.equal(failed.length, 0);
    assert.deepEqual(retries, [2000]);
    t.advance(1999);
    assert.equal(sent.length, 4);
    t.advance(1);
    assert.equal(sent.length, 5);
    t.advance(3000); // hangs 3 times again: 4 s now
    assert.deepEqual(retries, [2000, 4000]);
    assert.equal(failed.length, 0);
  });

  test("requests while a quiet retry waits are covered by it; one asked during the failing read isn't sent right after", async () => {
    const { t, sent, reads } = await holding({ retryMs: 2000 });
    reads.request();
    reads.request(); // during the read that will fail
    sent[1]!.reject(new Error("down"));
    await settle();
    assert.equal(sent.length, 2);
    reads.request();
    reads.request({ within: 10 });
    assert.equal(sent.length, 2);
    t.advance(2000);
    assert.equal(sent.length, 3);
  });

  test("a landing starts the wait over", async () => {
    const { t, sent, retries, reads } = await holding({ retryMs: 2000 });
    reads.request();
    sent[1]!.reject(new Error("down"));
    await settle();
    t.advance(2000);
    sent[2]!.resolve("back");
    await settle();
    reads.request();
    sent[3]!.reject(new Error("down again"));
    await settle();
    assert.deepEqual(retries, [2000, 2000]);
  });

  test("the reader coming back (wake) sends the waiting retry now and starts the wait over", async () => {
    const { t, sent, retries, reads } = await holding({ retryMs: 2000 });
    reads.request();
    sent[1]!.reject(new Error("down"));
    await settle();
    t.advance(2000);
    sent[2]!.reject(new Error("down"));
    await settle(); // waiting 4 s now
    t.advance(100);
    reads.request({ within: 5000, wake: true }); // the last send was 100 ms ago, but a retry waits: it goes now
    assert.equal(sent.length, 4);
    assert.equal(reads.retryWaiting, false);
    sent[3]!.reject(new Error("down"));
    await settle();
    assert.deepEqual(retries, [2000, 4000, 2000]);
    t.advance(2000);
    assert.equal(sent.length, 5);
  });

  test("with no list yet, failures still fail (the banner), and wake changes nothing", async () => {
    const { sent, failed, retries, reads } = make();
    reads.request({ wake: true });
    sent[0]!.reject(new Error("down"));
    await settle();
    assert.equal(failed.length, 1);
    assert.deepEqual(retries, []);
    assert.equal(reads.retryWaiting, false);
  });

  test("dispose drops a waiting quiet retry", async () => {
    const { t, sent, reads } = await holding({ retryMs: 2000 });
    reads.request();
    sent[1]!.reject(new Error("down"));
    await settle();
    reads.dispose();
    t.advance(10_000);
    assert.equal(sent.length, 2);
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

/** An error as the api throws it: a message and the answer's status (0: no connection). */
const statusError = (message: string, status: number) => Object.assign(new Error(message), { status });

test("the banner's error: a hung read is a timeout, anything else keeps its message", () => {
  assert.deepEqual(listErrorOf(new ListStallError(3)), { message: "no answer after 3 tries", timedOut: true });
  assert.deepEqual(listErrorOf(new Error("Unexpected end of JSON input")), { message: "Unexpected end of JSON input", timedOut: false });
});

test("the banner's error: a failed connection or a gateway's answer is no answer, never 'nothing was changed'", () => {
  assert.deepEqual(listErrorOf(new TypeError("Failed to fetch")), { message: "Failed to fetch", timedOut: true });
  assert.equal(listErrorOf(statusError("The Sova server isn't reachable.", 0)).timedOut, true);
  for (const status of [502, 503, 504]) assert.equal(listErrorOf(statusError(`${status} Gateway`, status)).timedOut, true, String(status));
  assert.deepEqual(listErrorOf(statusError("503 Service Unavailable", 503)), { message: "503 Service Unavailable", timedOut: true });
});

test("the banner's error: a 401 or a 500 keeps its own wording", () => {
  assert.deepEqual(listErrorOf(statusError("Unauthorized", 401)), { message: "Unauthorized", timedOut: false });
  assert.deepEqual(listErrorOf(statusError("Couldn't list the sessions.", 500)), { message: "Couldn't list the sessions.", timedOut: false });
});
