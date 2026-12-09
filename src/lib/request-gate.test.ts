// Run: pnpm test -- src/lib/request-gate.test.ts. The gate and the polls that read through it: four background reads at once, the
// rest in ask order, a click never queued, one abandoned while it waits never started, and a poll keeping its place.
import assert from "node:assert/strict";
import { test } from "node:test";
import { backgroundReads, pollReads, requestGate, runWithin } from "./request-gate";

const started = (log: string[], name: string) => {
  let release!: () => void;
  const done = new Promise<void>((go) => (release = go));
  return {
    run: () => (log.push(name), done),
    release,
  };
};

test("four background reads start at once and the rest wait in ask order", async () => {
  const gate = requestGate(4);
  const log: string[] = [];
  const reads = ["a", "b", "c", "d", "e", "f"].map((n) => started(log, n));
  const answers = reads.map((r) => gate.run(r.run));
  assert.deepEqual(log, ["a", "b", "c", "d"], "four are on their way");
  assert.deepEqual([gate.running, gate.waiting], [4, 2]);
  // A read a click starts is not asked of the gate: it runs at once, the four background reads notwithstanding.
  let foreground = false;
  const clicked = Promise.resolve().then(() => (foreground = true));
  await clicked;
  assert.equal(foreground, true);
  // One ends: exactly the first waiting read starts, never the second as well.
  reads[0]!.release();
  await answers[0];
  assert.deepEqual(log, ["a", "b", "c", "d", "e"]);
  assert.deepEqual([gate.running, gate.waiting], [4, 1]);
  // The next one frees the last; the queue is empty and the gate counts nothing.
  reads[1]!.release();
  await answers[1];
  assert.deepEqual(log, ["a", "b", "c", "d", "e", "f"]);
  assert.deepEqual([gate.running, gate.waiting], [4, 0]);
  for (const r of reads.slice(2)) r.release();
  await Promise.all(answers);
  assert.equal(gate.running, 0);
});

test("a read abandoned while it waits never starts, and its promise rejects with the signal's reason", async () => {
  const gate = requestGate(2);
  const log: string[] = [];
  const a = started(log, "a");
  const b = started(log, "b");
  const held = [gate.run(a.run), gate.run(b.run)];
  let asked = 0;
  const controller = new AbortController();
  const queued = gate.run(() => (asked++, Promise.resolve("never")), controller.signal);
  assert.equal(gate.waiting, 1);
  const reason = new Error("the card was left");
  controller.abort(reason);
  await assert.rejects(queued, (e) => e === reason);
  assert.equal(asked, 0, "the queued read was never started");
  assert.equal(gate.waiting, 0);
  a.release();
  b.release();
  await Promise.all(held);
  assert.equal(gate.running, 0);
});

test("an ask already abandoned never starts, and a queued one whose turn comes after an abort does not", async () => {
  const gate = requestGate(1);
  const log: string[] = [];
  const a = started(log, "a");
  const held = gate.run(a.run);
  const controller = new AbortController();
  controller.abort();
  let asked = 0;
  await assert.rejects(gate.run(() => (asked++, Promise.resolve(1)), controller.signal), (e: Error) => e.name === "AbortError");
  assert.equal(asked, 0);
  // A queued read whose signal aborts between its turn being taken and its start is dropped too.
  const late = new AbortController();
  const queued = gate.run(() => (asked++, Promise.resolve(2)), late.signal);
  late.abort();
  await assert.rejects(queued, (e: Error) => e.name === "AbortError");
  a.release();
  await held;
  assert.equal(asked, 0);
  assert.equal(gate.running, 0);
});

test("a read that throws or rejects frees its slot for the next one", async () => {
  const gate = requestGate(1);
  let threw = false;
  await assert.rejects(
    gate.run(() => {
      threw = true;
      throw new Error("bad start");
    }),
    /bad start/,
  );
  assert.equal(threw, true);
  await assert.rejects(gate.run(() => Promise.reject(new Error("failed"))), /failed/);
  assert.equal(gate.running, 0);
  assert.deepEqual(await gate.run(() => Promise.resolve("next")), "next");
});

test("a start that answers without a promise gives its slot back, and the next read starts", async () => {
  const gate = requestGate(1);
  // A caller's early return: `run` gets nothing back. It must not keep the slot for the page's lifetime.
  assert.equal(await gate.run(() => undefined), undefined);
  assert.equal(gate.running, 0, "the slot came back");
  // A plain value is a finished read too, not a lost slot.
  assert.equal(await gate.run(() => "next"), "next");
  assert.equal(gate.running, 0);
});

/** Hold every one of the page's background slots by hand, as four slow refreshes would. */
async function holdSlots() {
  const held: (() => void)[] = [];
  const slots = Array.from({ length: 4 }, () => backgroundReads.run(() => new Promise<void>((go) => held.push(go))));
  await Promise.resolve();
  return {
    held,
    get free() {
      return backgroundReads.waiting;
    },
    /** Free the oldest slot. */
    freeOne() {
      held.shift()!();
    },
    async done() {
      for (const go of held) go();
      await Promise.allSettled(slots);
    },
  };
}

/** Let the gate's pumps and the promises they settle run. */
const settled = () => new Promise<void>((r) => setTimeout(r, 0));

test("a poll asks the gate once while its read waits: the newest ask rides that place, the one it replaced resolves null", async () => {
  const slots = await holdSlots();
  try {
    const reads = pollReads();
    const log: string[] = [];
    const first = reads.run(() => (log.push("first"), Promise.resolve(1)));
    const second = reads.run(() => (log.push("second"), Promise.resolve(2)));
    assert.equal(backgroundReads.waiting, 1, "one entry in line, never two");
    assert.equal(await first, null, "the ask it replaced has nothing to say");
    assert.deepEqual(log, [], "nothing started yet");
    slots.freeOne();
    assert.equal(await second, 2);
    assert.deepEqual(log, ["second"], "the place in line ran the newest ask");
  } finally {
    await slots.done();
  }
});

test("a poll keeps its place in line: it is sent before the reads that asked after it", async () => {
  const slots = await holdSlots();
  try {
    const log: string[] = [];
    const reads = pollReads();
    const slow = (name: string) => backgroundReads.run(() => (log.push(name), Promise.resolve(name)));
    const poll = reads.run(() => (log.push("poll-1"), Promise.resolve("old")));
    const a = slow("a");
    const b = slow("b");
    // A tick while the poll's read still waits: same place in line, the newer read.
    const tick = reads.run(() => (log.push("poll-2"), Promise.resolve("new")));
    assert.deepEqual([backgroundReads.running, backgroundReads.waiting], [4, 3], "the tick did not queue a fourth entry");
    assert.equal(await poll, null);
    slots.freeOne();
    assert.equal(await tick, "new");
    assert.deepEqual(log.slice(0, 2), ["poll-2", "a"], "the poll's place in line came first, running the newest read");
    assert.equal(await a, "a");
    assert.equal(await b, "b");
    assert.deepEqual(log, ["poll-2", "a", "b"]);
  } finally {
    await slots.done();
  }
});

test("an ask while the poll's read is running neither stops it nor is dropped: both answer", async () => {
  const reads = pollReads();
  const first = reads.run(async () => "first");
  const second = reads.run(async () => "second");
  assert.deepEqual([await first, await second], ["first", "second"]);
});

test("stop withdraws the read still waiting, and a later ask starts nothing", async () => {
  const slots = await holdSlots();
  let asked = 0;
  try {
    const reads = pollReads();
    const waiting = reads.run(() => (asked++, Promise.resolve(1)));
    reads.stop();
    assert.equal(await waiting, null);
    await settled();
    assert.equal(asked, 0, "the withdrawn read never started");
    assert.equal(backgroundReads.waiting, 0, "and it left the queue");
    assert.equal(await reads.run(() => (asked++, Promise.resolve(2))), null);
    assert.equal(asked, 0, "nothing starts after stop");
  } finally {
    await slots.done();
  }
});

test("a poll's failed read rejects — never null, so a real failure still reaches the poll's backoff", async () => {
  const reads = pollReads();
  await assert.rejects(reads.run(() => Promise.reject(new Error("the server said no"))), /the server said no/);
});

test("two front asks keep their ask order, both ahead of the ordinary reads", async () => {
  const gate = requestGate(1);
  const log: string[] = [];
  let release!: () => void;
  const held = gate.run(() => new Promise<void>((go) => (release = go)));
  try {
    const a = gate.run(() => (log.push("a"), Promise.resolve("a")));
    const first = gate.run(() => (log.push("first"), Promise.resolve("first")), undefined, { front: true });
    const second = gate.run(() => (log.push("second"), Promise.resolve("second")), undefined, { front: true });
    assert.equal(gate.waiting, 3);
    release();
    assert.equal(await first, "first");
    assert.equal(await second, "second");
    assert.equal(await a, "a");
    assert.deepEqual(log, ["first", "second", "a"], "priority asks in ask order, the ordinary one after them");
  } finally {
    release();
    await held;
  }
});

test("a front ask abandoned while it waits leaves the queue and never starts", async () => {
  const gate = requestGate(1);
  let asked = 0;
  let release!: () => void;
  const held = gate.run(() => new Promise<void>((go) => (release = go)));
  const controller = new AbortController();
  const queued = gate.run(() => (asked++, Promise.resolve("never")), controller.signal, { front: true });
  assert.equal(gate.waiting, 1);
  controller.abort();
  await assert.rejects(queued, (e: Error) => e.name === "AbortError");
  assert.equal(asked, 0);
  assert.equal(gate.waiting, 0);
  release();
  await held;
  assert.equal(gate.running, 0);
});

test("a read asked with front takes the next free slot ahead of every read queued before it", async () => {
  const gate = requestGate(2);
  const log: string[] = [];
  const held: (() => void)[] = [];
  const slots = Array.from({ length: 2 }, () => gate.run(() => new Promise<void>((go) => held.push(go))));
  try {
    const a = gate.run(() => (log.push("a"), Promise.resolve("a")));
    const b = gate.run(() => (log.push("b"), Promise.resolve("b")));
    // The page's own list: it is what the screen is, so it takes the next slot, not the next two turns.
    const list = gate.run(() => (log.push("list"), Promise.resolve("list")), undefined, { front: true });
    assert.deepEqual(log, [], "a full gate: all three wait");
    assert.equal(gate.waiting, 3);
    held.shift()!();
    assert.equal(await list, "list");
    assert.equal(log[0], "list", "the front read went first, ahead of the two queued before it");
    assert.equal(await a, "a");
    assert.equal(await b, "b");
    assert.deepEqual(log, ["list", "a", "b"], "the rest keep their ask order");
  } finally {
    for (const go of held) go();
    await Promise.allSettled(slots);
  }
});

/** A gate whose one slot is held by hand, and the release for it. */
function heldGate(limit = 1) {
  const gate = requestGate(limit);
  const releases: (() => void)[] = [];
  const slots = Array.from({ length: limit }, () => gate.run(() => new Promise<void>((go) => releases.push(go))));
  return {
    gate,
    release() {
      releases.shift()!();
    },
    async done() {
      for (const go of releases) go();
      await Promise.allSettled(slots);
    },
  };
}

test("runWithin: a read that waited too long is sent anyway, one read, and it left the queue", async () => {
  const held = heldGate();
  let asked = 0;
  try {
    const answer = await runWithin(() => (asked++, Promise.resolve("sent anyway")), undefined, 5, held.gate);
    assert.equal(answer, "sent anyway");
    assert.equal(asked, 1, "one read: the queued entry was withdrawn first");
    assert.equal(held.gate.waiting, 0, "and it left the queue");
    assert.equal(held.gate.running, 1, "the held read is still the only one in a slot");
  } finally {
    await held.done();
  }
});

test("runWithin: a read whose turn came in time goes through the gate alone, nothing sent at the deadline", async () => {
  const gate = requestGate(1);
  const log: string[] = [];
  const held = gate.run(() => (log.push("held"), Promise.resolve("held")));
  const answer = runWithin(() => (log.push("after the held one"), Promise.resolve("gated")), undefined, 50, gate);
  assert.deepEqual(log, ["held"], "still in line");
  assert.equal(await held, "held");
  assert.equal(await answer, "gated");
  assert.deepEqual(log, ["held", "after the held one"], "one read, through the gate");
});

test("runWithin: the caller's abort while it waits is an AbortError, and nothing starts even after the deadline", async () => {
  const held = heldGate();
  let asked = 0;
  try {
    const controller = new AbortController();
    const late = runWithin(() => (asked++, Promise.resolve("never")), controller.signal, 5, held.gate);
    controller.abort();
    await assert.rejects(late, (e: Error) => e.name === "AbortError");
    await new Promise((r) => setTimeout(r, 20)); // past the deadline
    assert.equal(asked, 0, "the read never started");
    assert.equal(held.gate.waiting, 0);
  } finally {
    await held.done();
  }
});

test("runWithin: a start that rejects after going anyway rejects, leaving nothing running or waiting", async () => {
  const held = heldGate();
  try {
    const late = runWithin(() => Promise.reject(new Error("the server said no")), undefined, 5, held.gate);
    await assert.rejects(late, /the server said no/);
    assert.deepEqual([held.gate.running, held.gate.waiting], [1, 0], "only the held read is in a slot, nothing waits");
  } finally {
    await held.done();
  }
});
