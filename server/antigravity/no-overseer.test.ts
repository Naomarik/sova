// A project's overseer never runs on an Antigravity model (agy runs chats, workers and team members only), however
// the request arrives; the coding and gathering sessions it starts may. The Overseer's own settings refuse one too
// (server/memory/settings.test.ts, which loads the Overseer already); the pickers follow
// modelCapabilities().overseer (shared/antigravity.test.ts).
import { test } from "node:test";
import assert from "node:assert/strict";
import { defaultPoSettings, mergePoPatch } from "../project-overseer-store";
import { OrgError } from "../org-error";

const AGY = ["antigravity-cli/gemini-4-neon", " antigravity-cli/claude-sonnet-5-5 "];

test("a project's overseer refuses an Antigravity model; the sessions it starts may use one", () => {
  const current = defaultPoSettings();
  for (const model of AGY) assert.throws(() => mergePoPatch(current, { model }), (e: unknown) => e instanceof OrgError && /doesn't run on Antigravity models/.test(e.message), model);
  const next = mergePoPatch(current, { codingModel: AGY[0], gatheringModel: AGY[0] });
  assert.deepEqual([next.codingModel, next.gatheringModel], [AGY[0], AGY[0]]);
});
