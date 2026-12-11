// Settings → Accounts → Antigravity's words (§app/antigravity-provider): each state agy can answer has its chip and
// its one line saying what to do; the usage meters read as the Usage page's do.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { AntigravityInfo, AntigravityUsageBucket } from "../../shared/antigravity";
import { antigravityChip, antigravityFacts, antigravityLine, bucketLabel, bucketReset, CHECK_REREAD_MS, checkButton, checkedText, usageError, usageMeta, usedPct } from "./antigravity-account";

const NOW = Date.parse("2026-12-06T12:00:00Z");

test("each answer agy gives has its chip and, where something needs doing, its line", () => {
  const cases: [Parameters<typeof antigravityChip>[0], string, string | undefined, RegExp | null][] = [
    [{ state: "signed-in", version: "1.5.21" }, "Signed in", "success", null],
    [{ state: "not-signed-in" }, "Not signed in", undefined, /^Run `agy` in your terminal and sign in, then Check Again\.$/],
    [{ state: "not-installed" }, "Not installed", undefined, /didn't find the agy program.*Check Again\.$/],
    [{ state: "too-old", version: "1.4.9" }, "Update Antigravity", "warn", /^agy 1\.4\.9 is older than 1\.5\.1, the oldest Sova runs\. Run `agy update`/],
    [{ state: "error", reason: "agy exited." }, "Couldn't check", "error", /^agy exited\. Check Again asks agy once more\.$/],
    [null, "Not checked yet", undefined, /Check Again asks agy whether you're signed in/],
  ];
  for (const [status, text, tone, line] of cases) {
    assert.deepEqual(antigravityChip(status), { text, tone }, text);
    const l = antigravityLine(status);
    if (line) assert.match(l ?? "", line, text);
    else assert.equal(l, null, text);
  }
});

test("signed in, the facts say agy's version, the plan and how many models the picker has", () => {
  assert.deepEqual(antigravityFacts({ state: "signed-in", version: "1.5.21", plan: "Google AI Pro" }, 6), ["agy 1.5.21", "Google AI Pro", "6 models in the picker"]);
  assert.deepEqual(antigravityFacts({ state: "signed-in" }, 1), ["1 model in the picker"]);
  assert.deepEqual(antigravityFacts({ state: "not-signed-in", version: "1.5.21" }, 6), []);
  assert.equal(checkedText({ state: "signed-in", checkedAt: NOW - 5 * 60_000 }, NOW), "Checked 5m ago");
  assert.equal(checkedText({ state: "signed-in" }, NOW), null);
});

test("a usage window reads as used share with the Usage page's reset line", () => {
  const weekly: AntigravityUsageBucket = { id: "w", name: "Weekly Limit Remaining", window: "weekly", remaining: 0.25, resetsAt: "2026-12-08T12:00:00.000Z" };
  const five: AntigravityUsageBucket = { id: "f", name: "Five Hour Limit Remaining", window: "5h", remaining: 0.999, resetsAt: "2026-12-06T14:17:00.000Z" };
  const odd: AntigravityUsageBucket = { id: "x", name: "Daily", window: "1d", remaining: 1 };
  assert.deepEqual([bucketLabel(weekly), bucketLabel(five), bucketLabel(odd)], ["Weekly", "5-hour", "Daily"]);
  assert.deepEqual([usedPct(weekly), usedPct(five), usedPct(odd)], [75, 0, 0]);
  assert.match(bucketReset(five, NOW)!, /^Resets in 2h 17m/);
  assert.match(bucketReset(weekly, NOW)!, /^Resets Dec 8/);
  assert.equal(bucketReset(odd, NOW), null, "no reset sent, none guessed");
  assert.match(bucketReset({ ...five, resetsAt: "2026-12-06T11:00:00.000Z" }, NOW)!, /^Reset at .*New reading at the next check\.$/);
});

test("the usage foot says when it was read and when agy is asked next; a failed read says why", () => {
  const info: AntigravityInfo = { enabled: true, status: { state: "signed-in" }, checking: false, usage: { fetchedAt: NOW - 5 * 60_000, nextFetchAt: NOW + 15 * 60_000, groups: [] } };
  assert.equal(usageMeta(info, NOW), "Updated 5m ago · next check in 15m");
  assert.equal(usageMeta({ ...info, usage: { groups: [] } }, NOW), null);
  assert.equal(usageError(info), null);
  assert.equal(usageError({ ...info, usage: { ...info.usage!, error: "agy isn't installed" } }), "Couldn't read usage: agy isn't installed.");
});

test("Check Again never sticks on Checking…: a reply that says a check runs is read again until it says it's done", () => {
  const info = (checking: boolean): AntigravityInfo => ({ enabled: true, status: { state: "signed-in" }, usage: null, checking });
  assert.deepEqual(checkButton(info(false), false), { label: "Check Again", checking: false, rereadInMs: null });
  assert.deepEqual(checkButton(info(false), true), { label: "Checking…", checking: true, rereadInMs: null }, "this tab's own check: its reply ends it");
  assert.deepEqual(checkButton(info(true), false), { label: "Checking…", checking: true, rereadInMs: CHECK_REREAD_MS }, "a check the server runs (the switch's, another tab's): read again soon");
  assert.equal(checkButton(info(true), true).rereadInMs, null);
  assert.equal(checkButton(undefined, false).label, "Check Again");
});
