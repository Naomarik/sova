// Run: pnpm test -- server/fireworks-key-race.test.ts
// The key in use changes while the server checks the old one's Fireworks models (§app.fireworks-provider/key-binding,
// /refresh), at every step of that check in turn: each time it reads the key, each request, each time it takes the
// result. Whenever it lands, what is saved in the end is the new key's own, found with nothing further asked. In the
// last instant the old key's result may still be written, under its own fingerprint: no reader uses that for another
// key, which fireworks-keys.integration.test.ts shows. Seen to fail: with a running check left to finish (no abort, no
// second look at the key, no look at `seen` after the save), and with keyChanged's follow-up check alone removed.
import { dropScratchAgentDir, scratchAgentDir } from "./testing/scratch-agent-dir";
import assert from "node:assert/strict";
import { rmSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";
import { createFireworksStub } from "./fireworks-stub.test.helper";
import { keyFingerprint } from "./key-fingerprint";

after(dropScratchAgentDir);
const { createFireworksChecker } = await import("./harness/pi/fireworks");
const { readFireworksFile } = await import("./fireworks/list-file");

/** One check of A with the key becoming B at step `at` (before it, or just after it); how many steps it had. */
async function race(at: number, when: "before" | "after", told: "at once" | "a moment later"): Promise<number> {
  rmSync(join(scratchAgentDir, "sova", "fireworks-models.json"), { force: true });
  const stub = createFireworksStub(createFireworksStub().models.slice(0, 4));
  const keys = { a: stub.account("a", { us: true }), b: stub.account("b") };
  let inUse = keys.a;
  let steps = 0;
  let changed = false;
  const what = `step ${at}, ${when}, told ${told}`;
  const change = () => {
    changed = true;
    inUse = keys.b;
    if (told === "at once") void checker.keyChanged();
    else setTimeout(() => void checker.keyChanged(), 1);
  };
  const step = async <T>(run: () => T | Promise<T>): Promise<T> => {
    const mine = ++steps;
    if (mine === at && when === "before") change();
    const out = await run();
    if (mine === at && when === "after") change();
    return out;
  };
  const fw = { key: () => step(() => inUse), sync: () => step(() => true), hold: async () => {}, follow: () => {}, pi: () => [], stop: () => {} };
  const checker = createFireworksChecker({ installed: async () => fw as never, enabled: true, request: (url, init) => step(() => stub.fetch(url, init)) });
  await checker.keyChanged();
  const end = Date.now() + 5_000;
  while (checker.checking() || (changed && readFireworksFile()?.fp !== keyFingerprint(keys.b))) {
    assert.ok(Date.now() < end, `${what}: B was never checked`);
    await new Promise((r) => setTimeout(r, 1));
  }
  if (!changed) return steps;
  const list = readFireworksFile()!;
  assert.deepEqual([list.fp, list.host, list.last.ok], [keyFingerprint(keys.b), "standard", true], what);
  assert.deepEqual(stub.strays, [], what);
  return steps;
}

test("a key that changes at any step of a check: what is saved in the end is the new one's own", async () => {
  const steps = await race(Infinity, "before", "at once");
  assert.ok(steps > 10, `the undisturbed check has ${steps} steps`);
  for (let at = 1; at <= steps; at++) for (const when of ["before", "after"] as const) for (const told of ["at once", "a moment later"] as const) await race(at, when, told);
});
