/**
 * Receiver contract for pi-config/extensions/topic-outline/summarizers/policy-gate.ts: a summary's
 * model call is refused when Settings → Models turned its model or provider off (models.providers-off,
 * models.models-off). The gated summarizer is one held object across two saves: the policy is read at
 * each call, so the next summary follows the second value.
 */
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { after } from "node:test";
import { policyGated } from "../../pi-config/extensions/topic-outline/summarizers/policy-gate.ts";
import { SummarizerError, type SummarizeInput, type SummarizerResult } from "../../pi-config/extensions/topic-outline/types.ts";

const dir = mkdtempSync(join(tmpdir(), "sova-recv-outline-gate-"));
const file = join(dir, "model-policy.json");
after(() => rmSync(dir, { recursive: true, force: true }));

let saves = 0;
const writePolicy = (policy: Record<string, unknown>) => {
  writeFileSync(file, JSON.stringify({ version: 1, disabledProviders: [], disabledModels: [], subagentDisabledProviders: [], subagentDisabledModels: [], ...policy }));
  // readPolicy caches by mtime: a distinct mtime per save.
  const at = new Date(Date.now() + 5_000 * ++saves);
  utimesSync(file, at, at);
};

const INPUT: SummarizeInput = { existingOutline: "", newLines: ["[m1] USER: hi"], validRefs: new Set(["m1"]), signal: new AbortController().signal };
const RESULT: SummarizerResult = { now: "n", overall: "o", topicUpdates: [] };
function fake(name: string) {
  let calls = 0;
  return {
    calls: () => calls,
    summarizer: {
      name,
      async summarize(): Promise<SummarizerResult> {
        calls++;
        return RESULT;
      },
    },
  };
}

test("models.providers-off and models.models-off: a pi summary is refused when its model or provider is off, and runs again once on", async () => {
  const inner = fake("pi/zai/glm-5.3");
  const gated = policyGated(inner.summarizer, { backend: "pi", model: "zai/glm-5.3" }, file);

  writePolicy({});
  assert.deepEqual(await gated.summarize(INPUT), RESULT);
  assert.equal(inner.calls(), 1);

  // The same gated object, the model turned off: the call is refused before the backend runs.
  writePolicy({ disabledModels: ["zai/glm-5.3"] });
  await assert.rejects(gated.summarize(INPUT), (error: unknown) => {
    assert.ok(error instanceof SummarizerError, "a SummarizerError lets the chain fall to its next backend");
    assert.match((error as Error).message, /zai\/glm-5\.3 is turned off in Settings → Models/);
    return true;
  });
  assert.equal(inner.calls(), 1, "the backend was never called");

  // The provider rule alone refuses it too.
  writePolicy({ disabledProviders: ["zai"] });
  await assert.rejects(gated.summarize(INPUT), /zai\/glm-5\.3 is turned off in Settings → Models/);
  assert.equal(inner.calls(), 1);

  // Other providers and models turned off do not stop this one: the second value is what the held gate reads.
  writePolicy({ disabledProviders: ["anthropic"], disabledModels: ["openai/gpt-5"] });
  assert.deepEqual(await gated.summarize(INPUT), RESULT);
  assert.equal(inner.calls(), 2);

  // The subagent lists are a different setting (worker models), never a summary's rule.
  writePolicy({ subagentDisabledProviders: ["zai"], subagentDisabledModels: ["zai/glm-5.3"] });
  assert.deepEqual(await gated.summarize(INPUT), RESULT);
  assert.equal(inner.calls(), 3);

  writePolicy({});
  assert.deepEqual(await gated.summarize(INPUT), RESULT);
  assert.equal(inner.calls(), 4);
});

test("models.providers-off and models.models-off: a Claude Code summary is refused by its bare model id or its backend name", async () => {
  const inner = fake("claude-code/sonnet");
  const gated = policyGated(inner.summarizer, { backend: "claude-code", model: "sonnet" }, file);

  writePolicy({ disabledProviders: ["claude-code"] });
  await assert.rejects(gated.summarize(INPUT), /claude-code\/sonnet is turned off in Settings → Models/);
  assert.equal(inner.calls(), 0);

  writePolicy({ disabledModels: ["sonnet"] });
  await assert.rejects(gated.summarize(INPUT), /sonnet is turned off in Settings → Models/);
  assert.equal(inner.calls(), 0);

  writePolicy({ disabledModels: ["claude-code/sonnet"] });
  await assert.rejects(gated.summarize(INPUT), /sonnet is turned off in Settings → Models/);
  assert.equal(inner.calls(), 0);

  writePolicy({});
  assert.deepEqual(await gated.summarize(INPUT), RESULT);
  assert.equal(inner.calls(), 1);
});
