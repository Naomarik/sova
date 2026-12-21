/**
 * Receiver contract for pi-config/extensions/provider-limits/gate.ts, the gate every process claims a
 * provider's request slot through: models.request-limits (store provider-limits, provider-limits.json).
 * The gate is handed the file the setting saves and must act on it: at most the saved number of requests
 * of that provider in flight, read again at each request (a gate held across two saves follows the second).
 * The provider-limits store's owner is gate.ts itself; the settings proof names index.ts and stream.ts as
 * followers, and this file pins the gate's own effect.
 */
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { after } from "node:test";
import { AbortedWhileWaiting, acquireSlot, effectiveLimit, type Slot, type WaitInfo } from "../../pi-config/extensions/provider-limits/gate.ts";

const dirs: string[] = [];
const scratch = (): string => {
  const dir = mkdtempSync(join(tmpdir(), "sova-recv-pl-gate-"));
  dirs.push(dir);
  return dir;
};
after(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

/** provider-limits.json in the shape PUT /api/settings/provider-limits saves (server/provider-limits.ts). */
const save = (dir: string, limits: Record<string, number>): void => {
  writeFileSync(join(dir, "provider-limits.json"), `${JSON.stringify({ version: 1, limits }, null, 2)}\n`);
};

/** A request started in the background: its slot, its wait reports, and a way to call it off. */
function request(provider: string, dir: string) {
  const ac = new AbortController();
  const infos: (WaitInfo | null)[] = [];
  let wake: (() => void) | undefined;
  const slot = acquireSlot(provider, {
    agentDir: dir,
    kind: "interactive",
    signal: ac.signal,
    pollMs: 5,
    onWait: (info) => {
      infos.push(info);
      wake?.();
      wake = undefined;
    },
  });
  return {
    ac,
    infos,
    settled: slot.then(
      (s) => ({ ok: true as const, slot: s }),
      (error: unknown) => ({ ok: false as const, error }),
    ),
    /** The next wait report (or one already seen) matching `pred`. */
    async infoWhere(pred: (info: WaitInfo) => boolean): Promise<WaitInfo> {
      for (;;) {
        const hit = infos.find((info): info is WaitInfo => info !== null && pred(info));
        if (hit) return hit;
        await new Promise<void>((resolve, reject) => {
          const timer = setTimeout(() => reject(new Error(`no wait reported matching the limit; saw ${JSON.stringify(infos)}`)), 1_000);
          wake = () => {
            clearTimeout(timer);
            resolve();
          };
        });
      }
    },
  };
}

/** Reject in 1 s if a request that must be admitted or called off never settles. */
const within = <T>(promise: Promise<T>, what: string): Promise<T> =>
  new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`timed out waiting for ${what}`)), 1_000);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });

const holds = async (provider: string, dir: string, n: number): Promise<Slot[]> => {
  const slots: Slot[] = [];
  for (let i = 0; i < n; i++) {
    const slot = await acquireSlot(provider, { agentDir: dir, kind: "interactive" });
    assert.ok(slot, `${provider} slot ${i + 1} of ${n}`);
    slots.push(slot);
  }
  return slots;
};

test("models.request-limits: the saved number bounds requests in flight, and a held gate follows the second save", async () => {
  const dir = scratch();
  save(dir, { "proof-model": 1 });
  const first = await acquireSlot("proof-model", { agentDir: dir, kind: "interactive" });
  assert.ok(first);
  assert.equal(effectiveLimit(dir, "proof-model")!.limit, 1);

  // One slot in flight under limit 1: the next request waits.
  const second = request("proof-model", dir);
  const waitingAtOne = await second.infoWhere((info) => info.limit === 1);
  assert.equal(waitingAtOne.provider, "proof-model");
  assert.equal(waitingAtOne.inUse, 1);

  // Same gate, same held slot, the saved file now says 2: the waiting request is let in.
  save(dir, { "proof-model": 2 });
  const letIn = await within(second.settled, "the waiting request to be let in by the saved 2");
  assert.equal(letIn.ok, true);
  assert.ok(letIn.ok && letIn.slot, "the second request ran while the first slot was still held");
  const secondSlot = letIn.ok ? letIn.slot : null;

  // Saved back to 1 with two in flight: a third waits, sees the file's 1, and is called off without running.
  save(dir, { "proof-model": 1 });
  const third = request("proof-model", dir);
  const waitingAtOneAgain = await third.infoWhere((info) => info.limit === 1);
  assert.equal(waitingAtOneAgain.inUse, 2);
  third.ac.abort();
  const calledOff = await within(third.settled, "the third request to be called off");
  assert.equal(calledOff.ok, false);
  assert.ok(!calledOff.ok && calledOff.error instanceof AbortedWhileWaiting);
  assert.equal(third.infos.at(-1), null, "the wait status clears once the request is called off");

  first.release();
  secondSlot?.release();
});

test("models.request-limits: 1 and 999 are the edges of the rule; absent or malformed means the default, and a saved file replaces it", async () => {
  // The maximum: 998 slots in flight and a saved 999 admits the 999th, then the next waits at 999.
  const maxDir = scratch();
  save(maxDir, { "proof-model": 999 });
  const slotsDir = join(maxDir, "provider-limits", "proof-model", "slots");
  mkdirSync(slotsDir, { recursive: true });
  const at = Date.now();
  for (let i = 0; i < 998; i++)
    writeFileSync(join(slotsDir, `seed-${i}.json`), JSON.stringify({ v: 1, pid: process.pid, kind: "interactive", at }));
  const ninth = await acquireSlot("proof-model", { agentDir: maxDir, kind: "interactive" });
  assert.ok(ninth, "the 999th concurrent request runs under the maximum");
  const overMax = request("proof-model", maxDir);
  const topWait = await overMax.infoWhere((info) => info.limit === 999);
  assert.equal(topWait.inUse, 999);
  overMax.ac.abort();
  const topRefused = await within(overMax.settled, "the request over the maximum to be called off");
  assert.ok(!topRefused.ok && topRefused.error instanceof AbortedWhileWaiting);
  ninth.release();

  // No file: the declared defaults (zai 5), and a saved file replaces them.
  const defaultDir = scratch();
  const five = await holds("zai", defaultDir, 5);
  const sixth = request("zai", defaultDir);
  const defaultWait = await sixth.infoWhere((info) => info.limit === 5);
  assert.equal(defaultWait.inUse, 5);
  sixth.ac.abort();
  const sixthRefused = await within(sixth.settled, "the sixth request to be called off");
  assert.ok(!sixthRefused.ok && sixthRefused.error instanceof AbortedWhileWaiting);
  for (const slot of five) slot.release();

  save(defaultDir, {});
  assert.equal(await acquireSlot("zai", { agentDir: defaultDir, kind: "interactive" }), null, "a saved empty file means no limit at all, over the default");

  // A file the owner's parse refuses stands for the defaults too (zai 5).
  writeFileSync(join(defaultDir, "provider-limits.json"), '{"version":1,"limits":{"zai":0}}');
  const fiveAgain = await holds("zai", defaultDir, 5);
  for (const slot of fiveAgain) slot.release();
});
