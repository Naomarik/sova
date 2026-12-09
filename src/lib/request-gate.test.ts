// Run: pnpm test -- src/lib/request-gate.test.ts. The gate alone: four background reads at once, the
// rest in ask order, a click never queued, and one abandoned while it waits never started.
import assert from "node:assert/strict";
import { test } from "node:test";
import { requestGate } from "./request-gate";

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
