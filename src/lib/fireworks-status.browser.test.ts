// The Settings screens' reader of the Fireworks check: the model list is read again before new findings show, an
// answer about the old key never lands over the new one's, and Check Now's own failure is said (§app/fireworks-provider).
import assert from "node:assert/strict";
import { test } from "node:test";
import { createRoot } from "solid-js";
import type { FireworksCheckStatus } from "../../shared/protocol";
import { createFireworksStatus } from "./fireworks-status";

const status = (over: Partial<FireworksCheckStatus> = {}): FireworksCheckStatus => ({ provider: "fireworks", enabled: true, checking: false, hasKey: true, models: [], ...over });
const done = (slug: string) => status({ checkedAt: 1, last: { at: 1, ok: true }, models: [{ ref: `fireworks/accounts/fireworks/models/${slug}`, name: slug, state: "usable" }] });
function later<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: Error) => void;
  const promise = new Promise<T>((a, b) => ((resolve = a), (reject = b)));
  return { promise, resolve, reject };
}
const settle = async () => {
  for (let i = 0; i < 20; i++) await Promise.resolve();
};
/** Runs `fn` with a reader whose every read waits for the test. */
async function withReader(fn: (r: ReturnType<typeof createFireworksStatus>, reads: ReturnType<typeof later<FireworksCheckStatus>>[], checks: ReturnType<typeof later<FireworksCheckStatus>>[], reloads: string[]) => Promise<void>) {
  const reads: ReturnType<typeof later<FireworksCheckStatus>>[] = [];
  const checks: ReturnType<typeof later<FireworksCheckStatus>>[] = [];
  const reloads: string[] = [];
  let reader!: ReturnType<typeof createFireworksStatus>;
  const next = (list: typeof reads) => () => {
    const l = later<FireworksCheckStatus>();
    list.push(l);
    return l.promise;
  };
  const dispose = createRoot((d) => {
    reader = createFireworksStatus({ read: next(reads), check: next(checks), reloadModels: async () => void reloads.push(reader.status()?.models[0]?.name ?? "none") });
    return d;
  });
  try {
    await fn(reader, reads, checks, reloads);
  } finally {
    dispose();
  }
}

test("an answer about the old key that arrives after the key changed is dropped", () =>
  withReader(async (r, reads) => {
    r.keyChanged();
    assert.equal(reads.length, 2);
    reads[1]!.resolve(status({ checking: true }));
    await settle();
    reads[0]!.resolve(done("old"));
    await settle();
    assert.deepEqual(r.status()?.models, [], "the old key's model never shows");
    assert.equal(r.checking(), true);
  }));

test("a Check Now answered after the key changed is dropped too", () =>
  withReader(async (r, reads, checks) => {
    reads[0]!.resolve(done("old"));
    await settle();
    void r.checkNow();
    r.keyChanged();
    reads[1]!.resolve(status());
    checks[0]!.resolve(done("old"));
    await settle();
    assert.deepEqual(r.status()?.models, []);
  }));

test("new findings: the model list is read again before they show, and not for a read that changed nothing", () =>
  withReader(async (r, reads, checks, reloads) => {
    reads[0]!.resolve(done("a"));
    await settle();
    assert.deepEqual(reloads, ["none"], "the first read too: the page may hold a list from before the key was saved");
    void r.refresh();
    reads[1]!.resolve(done("a"));
    await settle();
    assert.deepEqual(reloads, ["none"]);
    void r.checkNow();
    assert.equal(r.checking(), true);
    checks[0]!.resolve(done("b"));
    await settle();
    assert.deepEqual(reloads, ["none", "a"], "reloaded while the old findings still stood");
    assert.equal(r.status()?.models[0]?.name, "b");
    assert.equal(r.checking(), false);
  }));

test("a Check Now that couldn't run says why and keeps what was found", () =>
  withReader(async (r, reads, checks) => {
    reads[0]!.resolve(done("a"));
    await settle();
    void r.checkNow();
    checks[0]!.reject(new Error("checks are off"));
    await settle();
    assert.equal(r.askError(), "checks are off");
    assert.equal(r.status()?.models.length, 1);
  }));

test("a key no check has spoken of reads as checking at first", () =>
  withReader(async (r, reads) => {
    reads[0]!.resolve(status());
    await settle();
    assert.equal(r.checking(), true);
  }));
