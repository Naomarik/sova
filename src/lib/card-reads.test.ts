// Run: pnpm test -- src/lib/card-reads.test.ts. The setup card's three first reads as generations: moving
// to another session aborts the old one's requests, and leaving the card aborts all of them.
import assert from "node:assert/strict";
import { test } from "node:test";
import { cardReads, type CardAnswer, type CardSetupAnswer } from "./card-reads";
import type { GitSummary, SessionSetup } from "../../shared/protocol";

const deferred = <T,>() => {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => (resolve = res));
  return { promise, resolve };
};

const setup = (): CardSetupAnswer => ({ answer: { ok: {} as SessionSetup }, n: 1 });
const git = (): CardAnswer<GitSummary> => ({ ok: {} as GitSummary });

/** Two generations of the three reads, each held; the signals each call was asked with. */
function heldCard() {
  const generations = [0, 1].map(() => ({ setup: deferred<CardSetupAnswer>(), git: deferred<CardAnswer<GitSummary>>(), tools: deferred<void>() }));
  const signals: AbortSignal[] = [];
  let call = 0;
  const next = () => generations[Math.floor(call++ / 3)]!;
  const reads = cardReads({
    setup: (signal) => (signals.push(signal), next().setup.promise),
    git: (signal) => (signals.push(signal), next().git.promise),
    tools: (signal) => (signals.push(signal), next().tools.promise),
  });
  return { reads, generations, signals };
}

test("one generation's signal reaches all three reads, and keeps a later reread on it", async () => {
  const signals: AbortSignal[] = [];
  const reads = cardReads({
    setup: (signal) => (signals.push(signal), Promise.resolve(setup())),
    git: (signal) => (signals.push(signal), Promise.resolve(git())),
    tools: (signal) => (signals.push(signal), Promise.resolve()),
  });
  assert.ok(await reads.read());
  assert.equal(signals.length, 3);
  assert.ok(signals.every((s) => s === signals[0]), "the three share their generation's signal");
  assert.equal(signals[0]!.aborted, false);
  assert.equal(reads.signal(), signals[0], "a save's reread joins the same generation");
});

test("leaving the card aborts the requests, and an answer that lands after it never draws", async () => {
  const held = heldCard();
  const landing = held.reads.read();
  assert.equal(held.signals.length, 3);
  held.reads.stop();
  assert.ok(held.signals.every((s) => s.aborted), "the card's leave stops every request it started");
  assert.equal(held.reads.signal(), null, "and leaves no generation for a later read to join");
  const first = held.generations[0]!;
  first.setup.resolve(setup());
  first.git.resolve(git());
  first.tools.resolve();
  assert.equal(await landing, null, "the answer that landed after the leave is dropped");
});

test("moving to another session aborts the older generation's requests", async () => {
  const held = heldCard();
  const older = held.reads.read();
  const newer = held.reads.read();
  assert.deepEqual(held.signals.slice(0, 3).map((s) => s.aborted), [true, true, true], "the first generation's three are stopped");
  assert.deepEqual(held.signals.slice(3).map((s) => s.aborted), [false, false, false], "the new generation's are live");
  const [oldGen, newGen] = held.generations;
  oldGen!.setup.resolve(setup());
  oldGen!.git.resolve(git());
  oldGen!.tools.resolve();
  assert.equal(await older, null);
  newGen!.setup.resolve(setup());
  newGen!.git.resolve(git());
  newGen!.tools.resolve();
  assert.ok(await newer);
  assert.equal(held.reads.signal()?.aborted, false, "the newest generation is the one a later read uses");
});
