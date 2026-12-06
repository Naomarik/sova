// The Antigravity backend's shared contract (shared/antigravity.ts): what an Antigravity chat is never offered, that
// no background job and no Overseer ever runs on its models, the old Google names, the version floor, and agy's own
// usage report read as agy prints it.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  modelLocked,
  backgroundJobRefusal,
  canSwitchModel,
  forBackgroundJobs,
  isRetiredGoogleProvider,
  modelCapabilities,
  parseAgyUsage,
  versionAtLeast,
} from "./antigravity";
import type { DelegateOptions } from "./protocol";

const AGY = ["antigravity-cli/gemini-4-neon", "antigravity-cli/claude-sonnet-5-5", "Antigravity-CLI/gemini-4-carbon"];
const OTHERS = ["anthropic/claude-opus-5-5", "claude-code-cli/claude-opus-5-5", "openai-codex/gpt-5.5", "google/gemini-2.5-pro", "gemini-4-neon", "", null];

test("an Antigravity model is offered nothing that needs a replay, a bare one-off answer, or a retry; every other model keeps all", () => {
  for (const ref of AGY) {
    assert.deepEqual(modelCapabilities(ref), { editFrom: false, fork: false, compact: false, memory: false, switchModel: false, backgroundJobs: false, overseer: false, autoRetry: false }, ref);
  }
  for (const ref of OTHERS) assert.ok(Object.values(modelCapabilities(ref)).every(Boolean), String(ref));
});

test("background jobs: an Antigravity model is never listed for one and never saved as one, in any slot", () => {
  const options: DelegateOptions = {
    backends: [
      { id: "pi", label: "pi", models: [...AGY, ...OTHERS.filter((m): m is string => !!m && m.includes("/"))].map((id) => ({ id, label: id })) as never },
      { id: "claude-code", label: "Claude Code", models: null },
    ],
  };
  const listed = forBackgroundJobs(options).backends.flatMap((b) => (b.models ?? []).map((m) => m.id));
  assert.deepEqual(listed.filter((id) => AGY.includes(id)), []);
  assert.equal(listed.length, 4, "every other model stays listed");
  assert.equal(forBackgroundJobs(options).backends[1]!.models, null, "a backend that couldn't list stays unlisted");
  for (const model of AGY) assert.match(backgroundJobRefusal({ backend: "pi", model }, "Fallback model") ?? "", /^Fallback model: Antigravity models don't take background jobs/);
  for (const model of OTHERS) assert.equal(backgroundJobRefusal({ backend: "pi", model: String(model) }, "Primary"), null);
  assert.equal(backgroundJobRefusal(null, "Primary"), null);
});

test("pi's old Google providers, which reuse a sign-in to call Google directly, are recognised in any case or spacing", () => {
  for (const p of ["google-antigravity", "google-gemini-cli", "GOOGLE-ANTIGRAVITY", " google-gemini-cli "]) assert.equal(isRetiredGoogleProvider(p), true, p);
  for (const p of ["antigravity-cli", "google", "google-vertex", "", null, undefined]) assert.equal(isRetiredGoogleProvider(p), false, String(p));
});

test("versions compare part by part; Sova's floor 1.5.1 admits 1.5.21 and refuses 1.4.9", () => {
  const cases: Array<[string, string, boolean]> = [
    ["1.5.21", "1.5.1", true], ["1.5.1", "1.5.1", true], ["1.5.0", "1.5.1", false], ["1.4.9", "1.5.1", false],
    ["v1.10.0", "1.9.9", true], ["2", "1.99.99", true], ["1.5", "1.5.1", false],
  ];
  for (const [a, b, want] of cases) assert.equal(versionAtLeast(a, b), want, `${a} >= ${b}`);
});

test("agy's /usage report is read as agy prints it: each group's windows, share left and reset time; an unused window has none", () => {
  // agy 1.5.21's envelope as printed on the real program (agy-experiments.md J), the share left changed.
  const raw = {
    conversation_id: "", status: "SUCCESS", num_turns: 0, response: "Gemini Models\tWeekly Limit Remaining\t25%\t2026-12-08T18:53:39Z",
    command: { name: "usage", data: { description: "Within each group, models share a weekly limit and a 5-hour limit.", groups: [
      { name: "Gemini Models", description: "Models within this group: Gemini 4 Neon, Gemini 4 Carbon, Gemini 4 Hydrogen",
        buckets: [
          { id: "gemini-weekly", name: "Weekly Limit Remaining", window: "weekly", remaining_fraction: 0.25, reset_time: "2026-12-08T18:53:39Z" },
          { id: "gemini-5h", name: "Five Hour Limit Remaining", window: "5h", remaining_fraction: 0.25, reset_time: "2026-12-01T23:53:39Z" }] },
      { name: "Claude and GPT models", description: "Models within this group: Claude Opus 5.5, Claude Sonnet 5.5",
        buckets: [
          { id: "3p-weekly", name: "Weekly Limit Remaining", window: "weekly", remaining_fraction: 1, reset_time: "1970-01-01T00:00:00Z" },
          { id: "3p-5h", name: "Five Hour Limit Remaining", window: "5h", remaining_fraction: 1, reset_time: "1970-01-01T00:00:00Z" }] },
    ] } },
  };
  const groups = parseAgyUsage(raw)!;
  assert.deepEqual(groups.map((g) => [g.name, g.models, g.buckets.map((b) => [b.id, b.window, b.remaining, !!b.resetsAt])]), [
    ["Gemini Models", "Gemini 4 Neon, Gemini 4 Carbon, Gemini 4 Hydrogen", [["gemini-weekly", "weekly", 0.25, true], ["gemini-5h", "5h", 0.25, true]]],
    ["Claude and GPT models", "Claude Opus 5.5, Claude Sonnet 5.5", [["3p-weekly", "weekly", 1, false], ["3p-5h", "5h", 1, false]]],
  ]);
  for (const junk of [null, "x", {}, { command: { data: { groups: "no" } } }, { command: { data: { groups: [{ name: 1 }] } } }]) assert.equal(parseAgyUsage(junk), null);
  const odd = parseAgyUsage({ command: { data: { groups: [{ name: "G", buckets: [{ remaining_fraction: 1.7 }, { remaining_fraction: "x" }, { remaining_fraction: -1, reset_time: "nope" }] }] } } })!;
  assert.deepEqual(odd[0]!.buckets.map((b) => [b.remaining, b.resetsAt]), [[1, undefined], [0, undefined]]);
});

test("a chat's model switch: free before the first message; after it, never onto or off an Antigravity model", () => {
  const agy = "antigravity-cli/gemini-4-neon";
  const agy2 = "antigravity-cli/gemini-4-carbon";
  const other = "anthropic/claude-opus-5-5";
  const other2 = "openai-codex/gpt-5.5";
  for (const from of [agy, other, null]) {
    for (const to of [agy, agy2, other, other2]) {
      assert.equal(canSwitchModel(from, to, false), true, `before the first message: ${from} → ${to}`);
      const touchesAgy = [from, to].some((m) => m?.startsWith("antigravity-cli/"));
      assert.equal(canSwitchModel(from, to, true), from === to || !touchesAgy, `started: ${from} → ${to}`);
    }
  }
});

test("a chat's model is locked once it has messages only on Antigravity: the model row then opens no list to choose from", () => {
  assert.equal(modelLocked("antigravity-cli/gemini-4-neon", true), true);
  assert.equal(modelLocked("antigravity-cli/gemini-4-neon", false), false, "before the first message any model may be picked");
  assert.equal(modelLocked("claude-code-cli/claude-opus-5-5", true), false);
  assert.equal(modelLocked(null, true), false);
});
