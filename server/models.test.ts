// Run: npx tsx --test server/models.test.ts
import { dropScratchAgentDir } from "./testing/scratch-agent-dir";
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { writeFireworksFile } from "./fireworks/list-file";
import { contextWindow, isOffered, supportedThinkingLevels, toModelInfo } from "./models";

after(() => dropScratchAgentDir());

test("non-reasoning models support only off", () => {
  assert.deepEqual(supportedThinkingLevels({ reasoning: false }), ["off"]);
  assert.deepEqual(supportedThinkingLevels({}), ["off"]);
});

test("no map means the ladder minus xhigh/max, which need an explicit entry", () => {
  assert.deepEqual(supportedThinkingLevels({ reasoning: true }), [
    "off",
    "minimal",
    "low",
    "medium",
    "high",
  ]);
});

test("null entries drop their level; absent keys stay supported", () => {
  // claude-opus-5 shape: off explicitly unavailable, xhigh/max explicit, the middle implied.
  assert.deepEqual(
    supportedThinkingLevels({ reasoning: true, thinkingLevelMap: { off: null, xhigh: "xhigh", max: "max" } }),
    ["minimal", "low", "medium", "high", "xhigh", "max"],
  );
});

test("xhigh and max need an explicit non-null map entry", () => {
  // glm-5.3 shape: only low/high/max are mapped non-null.
  assert.deepEqual(
    supportedThinkingLevels({
      reasoning: true,
      thinkingLevelMap: { off: null, minimal: null, low: "low", medium: null, high: "high", xhigh: null, max: "max" },
    }),
    ["low", "high", "max"],
  );
  // A map without xhigh/max keeps them out even though every other level is implied.
  assert.deepEqual(supportedThinkingLevels({ reasoning: true, thinkingLevelMap: { off: null } }), [
    "minimal",
    "low",
    "medium",
    "high",
  ]);
});

test("input passes through verbatim; a model without one has no input key", () => {
  const favorites = (provider: string, id: string) => provider === "anthropic" && id === "claude-opus-5";
  const vision = toModelInfo({ provider: "anthropic", id: "claude-opus-5", input: ["text", "image"] }, favorites);
  assert.deepEqual(vision.input, ["text", "image"]);
  assert.equal(vision.favorite, true);

  const textOnly = toModelInfo({ provider: "openai", id: "gpt-5", input: ["text"] }, favorites);
  assert.deepEqual(textOnly.input, ["text"]);

  // A custom models.json provider that omits it: absent stays absent, not [] and not ["text"].
  const unknown = toModelInfo({ provider: "ollama-cloud", id: "kimi-k3" }, favorites);
  assert.equal("input" in unknown, false);
  assert.equal(unknown.favorite, false);
  assert.equal(JSON.stringify(unknown).includes("input"), false);
});

test("toModelInfo carries the context window, and leaves it out when nothing knows it", () => {
  const favorites = () => false;
  assert.equal(toModelInfo({ provider: "anthropic", id: "claude-opus-5" }, favorites, 200_000).contextWindow, 200_000);
  // Absent, not 0 or null: a cost preview must be able to say "unknown" (same rule as ContextInfo.window).
  for (const unknown of [null, undefined, 0]) {
    const info = toModelInfo({ provider: "ollama-cloud", id: "kimi-k3" }, favorites, unknown);
    assert.ok(!("contextWindow" in info), `window ${String(unknown)} is left out`);
  }
});

test("an old Claude Code id is its catalog model's window (a session from before the catalog)", () => {
  const runtime = { getModel: (p: string, id: string) => (p === "claude-code-cli" && (id === "claude-opus-5-6" || id === "claude-opus-5-5") ? { contextWindow: 1_000_000 } : undefined) } as never;
  assert.equal(contextWindow("claude-code-cli/opus[1m]", runtime), 1_000_000);
  assert.equal(contextWindow("claude-code-cli/claude-opus-5-5", runtime), 1_000_000);
});

test("a provider that reuses Google's sign-in is never listed; Antigravity's own models only while its switch is on", () => {
  // Hard line: only the unmodified agy program talks to Google, so pi's old google-antigravity / google-gemini-cli
  // (or a models.json provider or extension under those names) never reach a picker, whatever the switch says.
  for (const on of [false, true]) {
    for (const provider of ["google-antigravity", "google-gemini-cli", "Google-Antigravity", " google-gemini-cli "]) {
      assert.equal(isOffered({ provider, id: "gemini-4-neon" }, () => on), false, `${provider}, switch ${on}`);
    }
    assert.equal(isOffered({ provider: "antigravity-cli", id: "gemini-4-neon" }, () => on), on, `antigravity-cli, switch ${on}`);
    assert.equal(isOffered({ provider: "google", id: "gemini-2.5-pro" }, () => on), true, "an API-key provider is the user's own");
  }
});

test("a Fireworks model carries its readable name, its ref unchanged; one under an id of another shape the name its user gave", () => {
  const info = (id: string, name?: string) => toModelInfo({ provider: "fireworks", id, name }, () => false);
  const us = info("accounts/fireworks/routers/glm-5p3-flash-us", "a listing's name");
  assert.deepEqual([us.name, us.ref], ["GLM 5.3 Flash (US)", "fireworks/accounts/fireworks/routers/glm-5p3-flash-us"]);
  assert.equal(info("my-deployment", "Team GLM").name, "Team GLM");
  assert.ok(!("name" in info("my-deployment", "my-deployment")));
});

test("a Fireworks model no longer offered keeps the window the last check knew, once a check knows it", () => {
  const runtime = { getModel: () => undefined } as never;
  const ref = "fireworks/accounts/fireworks/models/glm-5p3";
  assert.equal(contextWindow(ref, runtime), null);
  writeFireworksFile({ version: 1, fp: "another-key", host: "standard", checkedAt: 1, last: { at: 1, ok: true }, models: [{ id: ref.slice("fireworks/".length), name: "GLM 5.3", kind: "standard", state: "refused", meta: { api: "openai-completions", contextWindow: 123_456, maxTokens: 1, input: ["text"], reasoning: false, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } } }] });
  assert.equal(contextWindow(ref, runtime), 123_456);
});

test("an Antigravity model carries agy's own display name; no other provider's model gains a name here", () => {
  const favorites = () => false;
  assert.equal(toModelInfo({ provider: "antigravity-cli", id: "gemini-4-neon", name: "Gemini 4 Neon" }, favorites).name, "Gemini 4 Neon");
  assert.equal(toModelInfo({ provider: "antigravity-cli", id: "claude-opus-5-5", name: "Claude Opus 5.5" }, favorites).ref, "antigravity-cli/claude-opus-5-5", "the ref is unchanged");
  assert.ok(!("name" in toModelInfo({ provider: "antigravity-cli", id: "gemini-4-neon", name: "gemini-4-neon" }, favorites)), "a name that is only the id is left out");
  assert.ok(!("name" in toModelInfo({ provider: "claude-code-cli", id: "claude-opus-5-5", name: "Opus 5.5" }, favorites)));
});
