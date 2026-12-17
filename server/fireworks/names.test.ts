// Run: pnpm test server/fireworks/names.test.ts. What the server says to a person names Fireworks and its models in
// words (§app.fireworks-provider/names). Each place runs the product's own function or route with a Fireworks model and
// holds its sentence once; another provider's keeps its id where one line shows both.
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
  assert.equal(await refused(FLASH), "Unknown model, or no credentials configured: GLM 5.3 Flash");

  const { defaultPoSettings, fitThinking, projectOverseerPaths, writePoSettings } = await import("../project-overseer-store");
  const level = (ref: string) => () => fitThinking({ ...defaultPoSettings(), model: ref, thinking: "medium" }, { thinking: "medium" }, [{ ref, thinkingLevels: ["low", "high"] }], null);
  assert.throws(level(US), { message: "GLM 5.3 (US) offers thinking low, high." });

  const { choiceText, settingsInfo, valueText } = await import("../project-settings");
  assert.deepEqual([choiceText({ model: US }), valueText("codingModel", US)], ["GLM 5.3 (US)", "GLM 5.3 (US)"]);
  const { registerProjectIn } = await import("../projects/spaces");
  const root = scratchRoot("sova-fireworks-names-");
  after(() => rmSync(root, { recursive: true, force: true }));
  const { project } = await registerProjectIn("standalone", root, { name: "P", origin: "folder" });
  writePoSettings(projectOverseerPaths(project.id), { ...defaultPoSettings(), model: US, codingModel: FLASH, gatheringModel: "zai/glm-5.3" });
  const row = (await settingsInfo(project.id)).rows.find((r) => r.setting === "overseer.models")!;
  assert.deepEqual([row.state, row.detail], ["GLM 5.3 (US)", "coding: GLM 5.3 Flash · gathering: zai/glm-5.3"]);
});

test("a design's model: its refusals, the name its card and a shared Lookbook keep, and the question before a signed-in page is read", async () => {
  const { designModelRefusal, resolveDesignModel } = await import("../design/setup");
  const { signedInAsk } = await import("../design/coordinator");
  const open: ModelPolicy = { disabledProviders: [], disabledModels: [], subagentDisabledProviders: [], subagentDisabledModels: [] };
  assert.equal(designModelRefusal({ ...open, subagentDisabledModels: [US] }, US), "GLM 5.3 (US) is barred for workers in Settings, so no design can run on it.");
  const info: ModelInfo = { ref: US, provider: "fireworks", id: US_ID, favorite: false, thinkingLevels: ["low"] };
  const resolved = resolveDesignModel([info], open, new Set(), { models: [] }, US);
  assert.deepEqual(typeof resolved === "string" ? resolved : [resolved.ref, resolved.name], [US, "GLM 5.3 (US)"]);
  assert.match(signedInAsk("https://a.test", US), /in this chat, and GLM 5\.3 \(US\) would read them to describe them\. Capture them\?$/);
});

test("a chat's model row, a team's fallback, a review's event and a title's failure", async () => {
  const { normalizeEntry } = await import("../transcript");
  const change = (provider: string, modelId: string) => normalizeEntry({ type: "model_change", id: "c", parentId: null, timestamp: "2026-12-17T00:00:00.000Z", provider, modelId } as never)[0]!.text;
  assert.deepEqual([change("fireworks", US_ID), change("zai", "glm-5.3")], ["Model: GLM 5.3 (US)", "Model: zai/glm-5.3"]);

  const { teamEventText } = await import("../reports");
  const fell = teamEventText({ teamId: "team_01", kind: "handover", workerId: "ag_02", role: "writer", at: 1, detail: `successor writer-2 (ag_05) on pi/${US}; fallback: primary pi/${FLASH}/low hit its limit (429: x)` });
  assert.equal(fell, "Writer moved to its fallback GLM 5.3 (US): GLM 5.3 Flash hit its limit.");

  const { workerModelNotSet } = await import("../chat-manager");
  assert.equal(workerModelNotSet(US, new Error("why")), "Model GLM 5.3 (US) could not be set on the worker (why); the task was not started. The Fireworks provider must be registered in the worker (the claude-code extension with --claude-code-provider).");

  const { reviewRanText } = await import("../merge-queue/review-kit");
  assert.equal(reviewRanText("sova", { hash: "abcdef0123", model: US }, { passes: 2 }), "The review ran with kit sova (abcdef0) on GLM 5.3 (US), 2 reviewers");

  const { titleFromChain } = await import("../session-autotitle");
  const none = await titleFromChain({ primary: { backend: "pi", model: US, effort: "off" }, fallback: null }, "p", { problem: async () => "no key" } as never);
  assert.ok("failure" in none && none.detail.includes("pi · GLM 5.3 (US): no key"), JSON.stringify(none));
});

test("a price that isn't there, a decision's missing key and a refused request limit", async () => {
  const { priceUsage, EMPTY_TABLE } = await import("../../shared/model-prices/prices");
  const aliases = { providers: { fireworks: { to: "fireworks-ai", priceBy: "asked" as const } }, models: {} };
  const p = priceUsage(EMPTY_TABLE, aliases, { provider: "fireworks", model: US_ID }, { input: 1, output: 0, cacheRead: 0, cacheWrite5m: 0, cacheWrite1h: 0 }, 0);
  assert.equal(p.status === "unpriced" ? p.why : p.status, "models.dev lists no price for GLM 5.3 (US)");

  const { createLlmProvider } = await import("../decide-llm");
  const decided = await createLlmProvider({ backend: "pi", model: US, effort: "off" }, { runtime: async () => ({ getModel: () => ({}), hasConfiguredAuth: () => false }) as never } as never)
    .decide({ purpose: "probe", state: "s", questions: { q: { type: "boolean", instructions: "x" } } })
    .then(() => "answered", (e: Error) => e.message);
  assert.equal(decided, "no auth configured for Fireworks");

  const { saveProviderLimits } = await import("../provider-limits");
  assert.match(JSON.stringify(saveProviderLimits({ limits: { fireworks: 0 } }, scratchAgentDir)), /Fireworks's At once/);
});
