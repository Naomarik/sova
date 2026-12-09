// Run: pnpm test -- src/lib/latest-only.test.ts. One request in flight, one more after it, abort drops both.
import assert from "node:assert/strict";
import { test } from "node:test";
import { latestOnly } from "./latest-only";

const flush = () => new Promise<void>((r) => setImmediate(r));
const deferred = <T,>() => {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

/** A loader whose requests the test holds and answers by hand: no clock, no timers. */
function held() {
  const loads: { signal: AbortSignal; answer: ReturnType<typeof deferred<number>> }[] = [];
  const applied: number[] = [];
  const failures: unknown[] = [];
  const loader = latestOnly<number>({
    load: (signal) => {
      const answer = deferred<number>();
      loads.push({ signal, answer });
      return answer.promise;
    },
    apply: (value) => applied.push(value),
    fail: (error) => failures.push(error),
  });
  return { loader, loads, applied, failures };
}

test("asks during a request become exactly one more after it, never a pile", async () => {
  const h = held();
  h.loader.trigger();
  h.loader.trigger();
  h.loader.trigger();
  assert.equal(h.loads.length, 1, "one request while the first is on its way");

  h.loads[0]!.answer.resolve(1);
  await flush();
  assert.equal(h.loads.length, 2, "the three asks became one more");
  assert.deepEqual(h.applied, [1]);

  h.loads[1]!.answer.resolve(2);
  await flush();
  assert.deepEqual(h.applied, [1, 2]);
  assert.equal(h.loads.length, 2, "no ask left");
});

test("an ask after the last answer starts at once", async () => {
  const h = held();
  h.loader.trigger();
  h.loads[0]!.answer.resolve(1);
  await flush();
  h.loader.trigger();
  assert.equal(h.loads.length, 2);
  assert.notEqual(h.loads[1]!.signal, h.loads[0]!.signal, "a fresh signal per request");
});

test("abort aborts the held request, drops the ask behind it, and its answer never applies", async () => {
  const h = held();
  h.loader.trigger();
  h.loader.trigger();
  h.loader.abort();
  assert.equal(h.loads[0]!.signal.aborted, true);

  h.loads[0]!.answer.resolve(99);
  await flush();
  assert.deepEqual(h.applied, []);
  assert.equal(h.loads.length, 1, "the queued ask did not start");

  h.loader.trigger();
  assert.equal(h.loads.length, 2, "and the loader works again after an abort");
  h.loads[1]!.answer.resolve(5);
  await flush();
  assert.deepEqual(h.applied, [5]);
});

test("a failure is reported, not applied, and the ask behind it still runs", async () => {
  const h = held();
  h.loader.trigger();
  h.loader.trigger();
  h.loads[0]!.answer.reject(new Error("unreachable"));
  await flush();
  assert.deepEqual(h.failures.map((e) => (e as Error).message), ["unreachable"]);
  assert.deepEqual(h.applied, []);
  assert.equal(h.loads.length, 2);

  h.loads[1]!.answer.resolve(3);
  await flush();
  assert.deepEqual(h.applied, [3]);
});

test("an aborted request that ignores its signal never applies over a newer answer", async () => {
  const h = held();
  h.loader.trigger();
  h.loader.abort();
  h.loader.trigger();
  h.loads[1]!.answer.resolve(7);
  await flush();
  // The first request settles late, after a newer one started.
  h.loads[0]!.answer.resolve(1);
  await flush();
  assert.deepEqual(h.applied, [7]);
  assert.equal(h.loads.length, 2);
});
