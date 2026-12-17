// Run: pnpm test server/fireworks/names.test.ts. What the server says to a person names Fireworks and its models in
// words, and every other provider's text is as it was (§app.fireworks-provider/names). Each case runs the product's own
// function or route with a Fireworks model and with another provider's, and holds both sentences whole.
import { dropScratchAgentDir, scratchAgentDir } from "../testing/scratch-agent-dir";
import assert from "node:assert/strict";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";
import type { ModelInfo, ModelPolicy } from "../../shared/protocol";
import { scratchRoot } from "../test-scratch";

delete process.env.FIREWORKS_API_KEY;
process.env.PI_OFFLINE = "1";
const US = "fireworks/accounts/fireworks/routers/glm-5p3-us";
const US_ID = US.slice("fireworks/".length);
const FLASH = "fireworks/accounts/fireworks/models/glm-5p3-flash";
const own = (id: string) => ({ id, name: id, api: "openai-completions", reasoning: false, input: ["text"], contextWindow: 1000, maxTokens: 100, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } });
// Both providers have a model written by hand and no key: pi knows the models and can't call them.
writeFileSync(join(scratchAgentDir, "models.json"), JSON.stringify({ providers: { fireworks: { models: [own(US_ID)] }, zai: { models: [own("glm-5.3")] } } }));
after(() => dropScratchAgentDir());

const { testApp } = await import("../mesh/app-test-fixtures");
const app = await testApp();
const get = async (path: string) => (await app.request(path)).json() as Promise<any>;

test("a title model without a key, and a profile's: the reason names the provider and the model", async () => {
  const { sessionTitleDefaults, writeSessionTitleSettings } = await import("../session-titles-settings");
  const choice = (model: string) => ({ backend: "pi" as const, model, effort: "off" });
  writeSessionTitleSettings({ ...sessionTitleDefaults(), primary: choice(US), fallback: choice("zai/glm-5.3") });
  assert.deepEqual((await get("/api/settings/session-titles")).unusable, { primary: "no key for Fireworks", fallback: "no key for zai" });

  mkdirSync(join(scratchAgentDir, "sova"), { recursive: true });
  writeFileSync(join(scratchAgentDir, "sova", "session-profiles.json"), JSON.stringify({ version: 1, profiles: [{ id: "fw", label: "Fw", model: US }, { id: "z", label: "Z", model: "zai/glm-5.3" }] }));
  const { profilesListing } = await import("../session-profile-routes");
  const unusable = (await profilesListing(null)).unusable!;
  assert.deepEqual([unusable["user:fw"], unusable["user:z"]], ["No credentials here for GLM 5.3 (US).", "No credentials here for zai/glm-5.3."]);
});

test("an overseer's settings: an unknown model, a level it doesn't take, and what the Settings tab and a card say", async () => {
  const { readOverseerSettings } = await import("../overseer-store");
  const { saveOverseerSettings } = await import("../overseer");
  const refused = async (model: string) => ((await saveOverseerSettings({ ...readOverseerSettings(), model })) as { error: string }).error;
  assert.deepEqual([await refused(FLASH), await refused("zai/glm-9")], ["Unknown model, or no credentials configured: GLM 5.3 Flash", "Unknown model, or no credentials configured: zai/glm-9"]);

  const { defaultPoSettings, fitThinking, projectOverseerPaths, writePoSettings } = await import("../project-overseer-store");
  const level = (ref: string) => () => fitThinking({ ...defaultPoSettings(), model: ref, thinking: "medium" }, { thinking: "medium" }, [{ ref, thinkingLevels: ["low", "high"] }], null);
  assert.throws(level(US), { message: "GLM 5.3 (US) offers thinking low, high." });
  assert.throws(level("zai/glm-5.3"), { message: "zai/glm-5.3 offers thinking low, high." });

  const { choiceText, settingsInfo, valueText } = await import("../project-settings");
  assert.deepEqual([choiceText({ model: US }), choiceText({ model: "zai/glm-5.3" }), choiceText(null)], ["GLM 5.3 (US)", "zai/glm-5.3", "Same as new chats"]);
  assert.deepEqual([valueText("codingModel", US), valueText("model", "zai/glm-5.3"), valueText("model", null)], ["GLM 5.3 (US)", "zai/glm-5.3", "the default"]);
  const { registerProjectIn } = await import("../projects/spaces");
  const root = scratchRoot("sova-fireworks-names-");
  after(() => rmSync(root, { recursive: true, force: true }));
  const { project } = await registerProjectIn("standalone", root, { name: "P", origin: "folder" });
  writePoSettings(projectOverseerPaths(project.id), { ...defaultPoSettings(), model: US, codingModel: FLASH, gatheringModel: "zai/glm-5.3" });
  const row = (await settingsInfo(project.id)).rows.find((r) => r.setting === "overseer.models")!;
  assert.deepEqual([row.state, row.detail], ["GLM 5.3 (US)", "coding: GLM 5.3 Flash · gathering: zai/glm-5.3"]);
});

test("a design's model: its refusals, the name its card and a shared Lookbook keep, and the question before a signed-in page is read", async () => {
  const { designModelRefusal, effortProblem, resolveDesignModel, setupModels } = await import("../design/setup");
  const { signedInAsk } = await import("../design/coordinator");
  const open: ModelPolicy = { disabledProviders: [], disabledModels: [], subagentDisabledProviders: [], subagentDisabledModels: [] };
  const barred = { ...open, subagentDisabledModels: [US, "zai/glm-5.3"] };
  assert.deepEqual([US, "zai/glm-5.3"].map((ref) => designModelRefusal(barred, ref)), ["GLM 5.3 (US) is barred for workers in Settings, so no design can run on it.", "zai/glm-5.3 is barred for workers in Settings, so no design can run on it."]);
  assert.deepEqual([US, "zai/glm-5.3"].map((ref) => designModelRefusal(open, ref, new Set([ref]))), ["GLM 5.3 (US) can't write a design: Sova knows it can only fail.", "zai/glm-5.3 can't write a design: Sova knows it can only fail."]);
  assert.deepEqual([US, "zai/glm-5.3"].map((ref) => effortProblem({ ref, name: "n", efforts: ["low", "high"] }, "max")), ["GLM 5.3 (US) doesn't take the effort max; it takes low, high.", "zai/glm-5.3 doesn't take the effort max; it takes low, high."]);
  assert.deepEqual([US, "zai/glm-5.3"].map((ref) => effortProblem({ ref, name: "n", efforts: [] }, "max")), ["GLM 5.3 (US) has no effort to pick.", "zai/glm-5.3 has no effort to pick."]);
  const info = (ref: string): ModelInfo => ({ ref, provider: ref.slice(0, ref.indexOf("/")), id: ref.slice(ref.indexOf("/") + 1), favorite: false, thinkingLevels: ["low"] });
  const listed = [info(US), info("zai/glm-5.3")];
  const resolved = listed.map((m) => resolveDesignModel(listed, open, new Set(), { models: [] }, m.ref));
  assert.deepEqual(resolved.map((r) => (typeof r === "string" ? r : [r.ref, r.name])), [[US, "GLM 5.3 (US)"], ["zai/glm-5.3", "glm-5.3"]]);
  assert.equal(resolveDesignModel(listed, open, new Set(), { models: [] }, US, "max"), "GLM 5.3 (US) doesn't take the effort max; it takes low.");
  assert.deepEqual(new Map(setupModels(listed, open, new Set(), {}).map((m) => [m.ref, m.name])), new Map([[US, "GLM 5.3 (US)"], ["zai/glm-5.3", "glm-5.3"]]));
  const ask = (model?: string) => signedInAsk("https://a.test", model);
  assert.match(ask(US), /in this chat, and GLM 5\.3 \(US\) would read them to describe them\. Capture them\?$/);
  assert.match(ask("zai/glm-5.3"), /in this chat, and zai\/glm-5\.3 would read them to describe them\. Capture them\?$/);
  assert.match(ask(), /in this chat\. Capture them\?$/);
});

test("a chat's model row, a team's fallback, a review's event and a title's failure", async () => {
  const { normalizeEntry } = await import("../transcript");
  const change = (provider: string, modelId: string) => normalizeEntry({ type: "model_change", id: "c", parentId: null, timestamp: "2026-12-17T00:00:00.000Z", provider, modelId } as never)[0]!.text;
  assert.deepEqual([change("fireworks", US_ID), change("zai", "glm-5.3")], ["Model: GLM 5.3 (US)", "Model: zai/glm-5.3"]);

  const { teamEventText } = await import("../reports");
  const fell = (on: string, primary: string) => teamEventText({ teamId: "team_01", kind: "handover", workerId: "ag_02", role: "writer", at: 1, detail: `successor writer-2 (ag_05) on pi/${on}; fallback: primary pi/${primary} hit its limit (429: x)` });
  assert.equal(fell(US, `${FLASH}/low`), "Writer moved to its fallback GLM 5.3 (US): GLM 5.3 Flash hit its limit.");
  assert.equal(fell("zai/glm-5.3", "ollama-cloud/kimi-k3/low"), "Writer moved to its fallback glm-5.3: kimi-k3 hit its limit.");

  const { workerModelNotSet } = await import("../chat-manager");
  const notSet = (model: string, name: string, provider: string) => assert.equal(workerModelNotSet(model, new Error("why")), `Model ${name} could not be set on the worker (why); the task was not started. The ${provider} provider must be registered in the worker (the claude-code extension with --claude-code-provider).`);
  notSet("zai/glm-5.3", "zai/glm-5.3", "zai");
  notSet(US, "GLM 5.3 (US)", "Fireworks");

  const { reviewRanText } = await import("../merge-queue/review-kit");
  const stamp = (model?: string) => ({ hash: "abcdef0123", ...(model ? { model } : {}) });
  assert.deepEqual([reviewRanText("sova", stamp(US), { passes: 2 }), reviewRanText("sova", stamp("zai/glm-5.3"), { limited: "cut short" }), reviewRanText("sova", { hash: "" }, {})], [
    "The review ran with kit sova (abcdef0) on GLM 5.3 (US), 2 reviewers",
    "The review ran with kit sova (abcdef0) on zai/glm-5.3; cut short",
    "The review ran with kit sova (no hash)",
  ]);

  const { titleFromChain } = await import("../session-autotitle");
  const choice = (model: string) => ({ backend: "pi" as const, model, effort: "off" });
  const none = await titleFromChain({ primary: choice(US), fallback: choice("zai/glm-5.3") }, "p", { problem: async () => "no key" } as never);
  assert.ok("failure" in none && none.detail.includes("pi · GLM 5.3 (US): no key") && none.detail.includes("pi · zai/glm-5.3: no key"), JSON.stringify(none));
});

test("a price that isn't there, a decision's missing key and a refused request limit", async () => {
  const { priceUsage, EMPTY_TABLE } = await import("../../shared/model-prices/prices");
  const aliases = { providers: { fireworks: { to: "fireworks-ai", priceBy: "asked" as const }, zai: { to: "zai" } }, models: { "zai/aliased": { to: "zai/gone" } } };
  const why = (provider: string, model: string) => {
    const p = priceUsage(EMPTY_TABLE, aliases, { provider, model }, { input: 1, output: 0, cacheRead: 0, cacheWrite5m: 0, cacheWrite1h: 0 }, 0);
    return p.status === "unpriced" ? p.why : p.status;
  };
  assert.deepEqual([why("fireworks", US_ID), why("zai", "glm-5.3"), why("zai", "aliased")], ["models.dev lists no price for GLM 5.3 (US)", "models.dev lists no price for zai/glm-5.3", "models.dev lists no price for zai/gone"]);

  const { createLlmProvider } = await import("../decide-llm");
  const decide = (model: string) =>
    createLlmProvider({ backend: "pi", model, effort: "off" }, { runtime: async () => ({ getModel: () => ({}), hasConfiguredAuth: () => false }) as never } as never)
      .decide({ purpose: "probe", state: "s", questions: { q: { type: "boolean", instructions: "x" } } })
      .then(() => "answered", (e: Error) => e.message);
  assert.deepEqual([await decide(US), await decide("zai/glm-5.3")], ["no auth configured for Fireworks", "no auth configured for zai"]);

  const { saveProviderLimits } = await import("../provider-limits");
  const limit = (provider: string) => JSON.stringify(saveProviderLimits({ limits: { [provider]: 0 } }, scratchAgentDir));
  assert.match(limit("fireworks"), /Fireworks's At once/);
  assert.match(limit("zai"), /zai's At once/);
});
