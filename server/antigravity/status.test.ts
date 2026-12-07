// Settings → Accounts → Antigravity's server side (§app/antigravity-provider): agy is asked only while the switch is
// on, one check at a time; usage comes from agy's own /usage, kept with its time, and a failed read keeps the last one.
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ANTIGRAVITY_USAGE_EVERY_MS, type AntigravityStatus } from "../../shared/antigravity";
import { antigravityInfo, antigravityInfoChecked, antigravitySwitched, checkAntigravity, refreshAntigravityUsage, setAntigravityStatusDepsForTest } from "./status";

const USAGE = JSON.stringify({
  status: "SUCCESS",
  command: {
    name: "usage",
    data: {
      groups: [
        {
          name: "Gemini Models",
          description: "Models within this group: Gemini 4 Neon, Gemini 4 Hydrogen.",
          buckets: [
            { id: "gemini-weekly", name: "Weekly Limit Remaining", window: "weekly", remaining_fraction: 0.75, reset_time: "2026-12-08T18:53:39Z" },
            { id: "gemini-5h", name: "Five Hour Limit Remaining", window: "5h", remaining_fraction: 1, reset_time: "1970-01-01T00:00:00Z" },
          ],
        },
      ],
    },
  },
});

let dir = "";
afterEach(() => {
  setAntigravityStatusDepsForTest(null);
  if (dir) rmSync(dir, { recursive: true, force: true });
  dir = "";
});

function stand(o: { on?: boolean; status?: AntigravityStatus; usage?: () => Promise<string>; now?: number } = {}) {
  dir = mkdtempSync(join(tmpdir(), "agy-status-"));
  const calls = { probe: 0, reapply: 0, usage: 0 };
  let on = o.on ?? true;
  setAntigravityStatusDepsForTest({
    file: join(dir, "status.json"),
    enabled: () => on,
    now: () => o.now ?? 1_000_000,
    probe: async () => {
      calls.probe++;
      return { status: o.status ?? { state: "signed-in", version: "1.5.21", plan: "Google AI Pro" } };
    },
    reapplyModels: () => void calls.reapply++,
    runUsage: async () => {
      calls.usage++;
      return o.usage ? o.usage() : USAGE;
    },
  });
  return { calls, setOn: (v: boolean) => (on = v) };
}

test("off: nothing is asked, the status reads off and no usage is shown", async () => {
  const s = stand({ on: false });
  assert.deepEqual(await antigravityInfoChecked(), { enabled: false, status: { state: "off" }, usage: null, checking: false });
  await checkAntigravity();
  assert.equal(await refreshAntigravityUsage(), null);
  assert.deepEqual(s.calls, { probe: 0, reapply: 0, usage: 0 });
});

test("on: the first read asks agy once, lists its models, and reads usage with its time", async () => {
  const s = stand();
  const info = await antigravityInfoChecked();
  assert.equal(info.enabled, true);
  assert.deepEqual(info.status, { state: "signed-in", version: "1.5.21", plan: "Google AI Pro", checkedAt: 1_000_000 });
  assert.equal(info.usage?.fetchedAt, 1_000_000);
  assert.equal(info.usage?.nextFetchAt, 1_000_000 + ANTIGRAVITY_USAGE_EVERY_MS);
  assert.deepEqual(info.usage?.groups[0]?.buckets.map((b) => [b.window, b.remaining, b.resetsAt ?? null]), [
    ["weekly", 0.75, "2026-12-08T18:53:39.000Z"],
    ["5h", 1, null],
  ]);
  assert.deepEqual(s.calls, { probe: 1, reapply: 1, usage: 1 });
  // Read again: the kept answer, no second ask.
  await antigravityInfoChecked();
  assert.equal(s.calls.probe, 1);
  // Kept across a restart.
  assert.equal(JSON.parse(readFileSync(join(dir, "status.json"), "utf8")).status.state, "signed-in");
});

test("Check Again joins a check already running rather than starting agy twice", async () => {
  const s = stand();
  await Promise.all([checkAntigravity(), checkAntigravity(), checkAntigravity()]);
  assert.equal(s.calls.probe, 1);
});

test("not signed in: no usage is asked for", async () => {
  const s = stand({ status: { state: "not-signed-in", version: "1.5.21" } });
  const info = await checkAntigravity();
  assert.equal(info.status?.state, "not-signed-in");
  assert.equal(info.usage, null);
  assert.equal(s.calls.usage, 0);
});

test("a probe that throws reads as an error with its reason", async () => {
  dir = mkdtempSync(join(tmpdir(), "agy-status-"));
  setAntigravityStatusDepsForTest({ file: join(dir, "status.json"), enabled: () => true, now: () => 5, reapplyModels: () => {}, probe: async () => Promise.reject(new Error("agy exited")), runUsage: async () => USAGE });
  const info = await checkAntigravity();
  assert.deepEqual(info.status, { state: "error", reason: "agy exited", checkedAt: 5 });
});

test("a failed usage read keeps the last reading and says why", async () => {
  let fail = false;
  stand({ usage: async () => (fail ? Promise.reject(new Error("agy's usage command ended with code 1")) : USAGE) });
  await checkAntigravity();
  fail = true;
  const u = await refreshAntigravityUsage();
  assert.equal(u?.fetchedAt, 1_000_000, "the last good reading's time stays");
  assert.equal(u?.groups.length, 1);
  assert.equal(u?.error, "agy's usage command ended with code 1");
  assert.equal(antigravityInfo().usage?.error, "agy's usage command ended with code 1");
});

test("an answer with no limits in it is a failed read, never an empty reading", async () => {
  stand({ usage: async () => JSON.stringify({ status: "SUCCESS", response: "?" }) });
  await checkAntigravity();
  assert.equal(antigravityInfo().usage?.error, "agy's usage answer had no limits in it");
  assert.deepEqual(antigravityInfo().usage?.groups, []);
});

test("the switch turning off drops the models at once; turning on asks agy", async () => {
  const s = stand();
  await antigravitySwitched(false);
  assert.deepEqual(s.calls, { probe: 0, reapply: 1, usage: 0 });
  await antigravitySwitched(true);
  await checkAntigravity(); // joins the check the switch started
  assert.equal(s.calls.probe, 1);
});

test("Check Again's answer says the check is over: checking is false in the reply, and in every read after it", async () => {
  stand();
  const info = await checkAntigravity();
  assert.equal(info.checking, false, "the reply the button keeps");
  assert.equal(info.status?.state, "signed-in");
  assert.equal(antigravityInfo().checking, false);
  // A read made while the check runs says it runs; the check's own answer, once it's done, doesn't.
  const running = checkAntigravity();
  assert.equal(antigravityInfo().checking, true);
  assert.equal((await running).checking, false);
  assert.equal((await antigravityInfoChecked()).checking, false);
});
