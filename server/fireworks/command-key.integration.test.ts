// Run: pnpm test:int server/fireworks/command-key.integration.test.ts. A Fireworks key that is a command (`!…`, written
// into auth.json by hand) offers nothing and is never checked (§app.fireworks-provider/key-binding). Apart from
// keys.test.ts because pi runs such a command itself to see which providers it has.
import { dropScratchAgentDir, scratchAgentDir } from "../testing/scratch-agent-dir";
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";
import { Hono } from "hono";
import type { FireworksCheckStatus } from "../../shared/protocol";
import { createFireworksStub } from "../fireworks-stub.test.helper";

process.env.SOVA_MODELS_FETCH = "on";
delete process.env.PI_OFFLINE;
delete process.env.FIREWORKS_API_KEY;
const stub = createFireworksStub();
const realFetch = globalThis.fetch;
globalThis.fetch = stub.fetch;
after(() => {
  globalThis.fetch = realFetch;
  dropScratchAgentDir();
});

test("a command key offers nothing, isn't checked, and the page can say why", async () => {
  const key = stub.account("command", {});
  writeFileSync(join(scratchAgentDir, "auth.json"), JSON.stringify({ fireworks: { type: "api_key", key: `!echo ${key}` } }));
  const { linkFireworksReading, ProviderKeysService } = await import("../provider-keys");
  const { registerFireworksRoutes } = await import("./routes");
  const { listModels } = await import("../models");
  const { fireworksKeyChanged } = await import("../harness/pi/fireworks");
  const path = "/api/settings/models/check/fireworks";
  const app = new Hono();
  registerFireworksRoutes(app, linkFireworksReading(new ProviderKeysService()));
  await fireworksKeyChanged();
  const post = await app.request(path, { method: "POST" });
  assert.deepEqual([post.status, await post.json()], [409, { error: "A command key isn't checked." }]);
  const status = (await (await app.request(path)).json()) as FireworksCheckStatus;
  assert.deepEqual([status.hasKey, status.commandKey, status.checking, status.checkedAt, status.models], [true, true, false, undefined, []]);
  assert.ok(!(await listModels()).some((m) => m.provider === "fireworks"));
  assert.deepEqual([...stub.requests, ...stub.strays.filter((s) => s.carriesKey)], []);
});
