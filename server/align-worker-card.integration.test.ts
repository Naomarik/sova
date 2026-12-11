// Run: pnpm test:int -- server/align-worker-card.integration.test.ts
// The settings route, against the real app (§app.settings-dialog/save-bar, §chat.alignment/worker-handoff): one PUT
// carries Settings → Experimental's switches, and when the plan hand-off's own file refuses its key the answer is a
// 400 with `partial`, so the page can say the rest of the save was written instead of "your saved choice is
// unchanged" — and Antigravity's switch in the same request keeps its save.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

const agentDir = mkdtempSync(join(tmpdir(), "sova-align-worker-card-route-"));
after(() => rmSync(agentDir, { recursive: true, force: true }));
process.env.PI_CODING_AGENT_DIR = agentDir; // before the modules below compute their paths, the app included

const { alignWorkerCardOn, alignWorkerCardPath } = await import("../pi-config/extensions/mode/align-worker-card.ts");
const { readWebSettings } = await import("./web-settings");
const { testApp } = await import("./mesh/app-test-fixtures");

const app = await testApp();
const settingsFile = join(agentDir, "sova", "settings.json");
const briefingFile = join(agentDir, "team-briefing.json");
const cardFile = alignWorkerCardPath(agentDir);
const put = (body: unknown) => app.request("/api/settings", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

test("one PUT saves both Experimental switches, and the file's own value is what the engine reads", async () => {
  const res = await put({ experimental: { antigravity: true, alignWorkerCard: true } });
  assert.equal(res.status, 200);
  // Every part of the answer (master's team briefing included), with the briefing file absent: off, all at once.
  assert.deepEqual(await res.json(), { experimental: { antigravity: true, alignWorkerCard: true }, alignment: { review: false }, storage: { chatHomes: true, autoCompress: true }, teamBriefing: { on: false, mode: "all", file: briefingFile } });
  assert.equal(alignWorkerCardOn(agentDir), true, "the engine's own file says on");
  const stored = JSON.parse(readFileSync(settingsFile, "utf8")) as { experimental?: Record<string, unknown> };
  assert.equal(stored.experimental?.alignWorkerCard, undefined, "and the settings file never holds it");
});

test("a file that refuses its key answers 400 `partial`, and the other switch in the same save is written", async () => {
  writeFileSync(cardFile, "{not json");
  const res = await put({ experimental: { antigravity: false, alignWorkerCard: false } });
  assert.equal(res.status, 400);
  const body = (await res.json()) as { error: string; partial?: boolean };
  assert.match(body.error, /can't be read/);
  assert.equal(body.partial, true, "the route passes the partial flag through");
  assert.equal(readWebSettings().experimental.antigravity, false, "the other switch saved anyway");
  assert.equal(readWebSettings().experimental.alignWorkerCard, false, "a file that cannot be read is off, as it is for the engine");
  assert.equal(readFileSync(cardFile, "utf8"), "{not json");
});
