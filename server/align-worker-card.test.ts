// Settings → Experimental's "Hand a chat's plan to its workers" (§chat.alignment/worker-handoff): the switch lives in
// its own file at the agent dir's root, `<agent dir>/align-worker-card.json`, written by the settings save and read by
// Sova's mode engine at every worker start. GET/PUT /api/settings carry it as `experimental.alignWorkerCard`, so the
// page has one Experimental form; nothing of it is stored in Sova's settings file.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, beforeEach, test } from "node:test";

const agentDir = mkdtempSync(join(tmpdir(), "sova-align-worker-card-"));
after(() => rmSync(agentDir, { recursive: true, force: true }));
process.env.PI_CODING_AGENT_DIR = agentDir; // before the modules below compute their paths

const { readWebSettings, writeWebSettings } = await import("./web-settings");
const { alignWorkerCardOn, alignWorkerCardPath } = await import("../pi-config/extensions/mode/align-worker-card.ts");

const settingsFile = join(agentDir, "sova", "settings.json");
const cardFile = alignWorkerCardPath(agentDir);

beforeEach(() => {
  rmSync(cardFile, { force: true });
  rmSync(settingsFile, { force: true });
});

test("off until its own file says on: reading writes nothing, and the engine's own reader agrees with the page", () => {
  assert.equal(readWebSettings().experimental.alignWorkerCard, false, "no file: off");
  assert.equal(existsSync(cardFile), false, "a read never creates it");
  const saved = writeWebSettings({ experimental: { alignWorkerCard: true } });
  assert.ok(!("error" in saved), JSON.stringify(saved));
  assert.equal(alignWorkerCardOn(agentDir), true, "the engine reads the same file");
  assert.equal(readWebSettings().experimental.alignWorkerCard, true, "and the page reads it back");
  const stored = JSON.parse(readFileSync(settingsFile, "utf8")) as { experimental?: Record<string, unknown> };
  assert.equal(stored.experimental?.alignWorkerCard, undefined, "never in the settings file");
  writeWebSettings({ experimental: { alignWorkerCard: false } });
  assert.equal(alignWorkerCardOn(agentDir), false, "off, stored as plainly");
});

test("a request that leaves the key out never touches it; a non-boolean is refused; the other Experimental switch saves beside it", () => {
  writeWebSettings({ experimental: { alignWorkerCard: true } });
  writeWebSettings({ experimental: { antigravity: true } });
  assert.equal(alignWorkerCardOn(agentDir), true, "still on: the request never named it");
  assert.equal(readWebSettings().experimental.antigravity, true);
  const refused = writeWebSettings({ experimental: { alignWorkerCard: "yes" } });
  assert.ok("error" in refused);
  assert.match(refused.error, /experimental\.alignWorkerCard to be a boolean/);
  assert.equal(alignWorkerCardOn(agentDir), true, "a refused save changes nothing");
  writeWebSettings({ experimental: { alignWorkerCard: false, antigravity: false } });
  assert.equal(alignWorkerCardOn(agentDir), false);
  assert.equal(readWebSettings().experimental.antigravity, false, "both switches in one save");
});

test("a file a person wrote that is not this setting is never overwritten, and it stops the whole save", () => {
  mkdirSync(join(agentDir, "sova"), { recursive: true });
  writeFileSync(settingsFile, JSON.stringify({ version: 1, alignment: { review: false } }));
  const before = readFileSync(settingsFile, "utf8");
  writeFileSync(cardFile, '{ "on": "maybe" }');
  const out = writeWebSettings({ experimental: { alignWorkerCard: true, antigravity: true }, alignment: { review: true } });
  assert.ok("error" in out);
  assert.match(out.error, /can't be read/);
  assert.equal(readFileSync(cardFile, "utf8"), '{ "on": "maybe" }', "left exactly as it was");
  assert.equal(readFileSync(settingsFile, "utf8"), before, "and nothing else in the request was written");
  assert.equal(alignWorkerCardOn(agentDir), false, "a file that can't be read is off");
});
