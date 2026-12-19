/**
 * Receiver contract for pi-config/extensions/topic-outline/config.ts: the chain a new session's summary
 * line runs comes from topic-outline.json's `summarizers` (summaries.line-models). The file Sova's own
 * save writes is loaded as the primary and fallback, a second save replaces the first (no cached
 * chain), a trusted project's own file overrides it, and unusable entries are skipped.
 */
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { after } from "node:test";
import { latestClaude } from "../../pi-config/extensions/claude-code/catalog.ts";
import { defaultConfig, loadConfig } from "../../pi-config/extensions/topic-outline/config.ts";
import { writeSummarizerSettings } from "../../server/topic-outline-settings.ts";

const dirs: string[] = [];
const scratch = (): string => {
  const dir = mkdtempSync(join(tmpdir(), "sova-recv-outline-config-"));
  dirs.push(dir);
  return dir;
};
const previousAgentDir = process.env.PI_CODING_AGENT_DIR;
after(() => {
  if (previousAgentDir === undefined) delete process.env.PI_CODING_AGENT_DIR;
  else process.env.PI_CODING_AGENT_DIR = previousAgentDir;
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

/** [backend, model] of each summarizer the loaded config would run. */
const chainOf = (config: { summarizers: { backend: string; model: string }[] }) => config.summarizers.map((s) => [s.backend, s.model]);

test("summaries.line-models: the saved primary and fallback are the chain loaded for a session, and a second save replaces it", () => {
  const globalDir = scratch();
  const file = join(globalDir, "topic-outline.json");
  const sonnet = latestClaude("sonnet").id;
  const haiku = latestClaude("haiku").id;

  // Save A, through the screen's own writer.
  const savedA = writeSummarizerSettings({ primary: { backend: "pi", model: "proof/one" }, fallback: { backend: "claude-code", model: haiku } }, file);
  assert.ok(!("error" in savedA), JSON.stringify(savedA));
  assert.deepEqual(chainOf(loadConfig(scratch(), false, globalDir)), [
    ["pi", "proof/one"],
    ["claude-code", haiku],
  ]);

  // Save B: the same loaded file read again is the new chain (no cached answer).
  const savedB = writeSummarizerSettings({ primary: { backend: "claude-code", model: sonnet }, fallback: { backend: "pi", model: "proof/two" } }, file);
  assert.ok(!("error" in savedB), JSON.stringify(savedB));
  assert.deepEqual(chainOf(loadConfig(scratch(), false, globalDir)), [
    ["claude-code", sonnet],
    ["pi", "proof/two"],
  ]);

  // No fallback: the chain holds only the primary.
  const savedOne = writeSummarizerSettings({ primary: { backend: "pi", model: "proof/three" }, fallback: null }, file);
  assert.ok(!("error" in savedOne), JSON.stringify(savedOne));
  assert.deepEqual(chainOf(loadConfig(scratch(), false, globalDir)), [["pi", "proof/three"]]);

  // The extension calls loadConfig without a config dir: the agent dir in force is read.
  process.env.PI_CODING_AGENT_DIR = globalDir;
  assert.deepEqual(chainOf(loadConfig(scratch(), false)), [["pi", "proof/three"]]);

  // No file: the declared defaults.
  rmSync(file, { force: true });
  assert.deepEqual(chainOf(loadConfig(scratch(), false, globalDir)), chainOf(defaultConfig()));
  assert.deepEqual(chainOf(defaultConfig()), [
    ["pi", "ollama-cloud/deepseek-v4.1-flash"],
    ["claude-code", sonnet],
  ]);
});

test("summaries.line-models: a trusted project's own chain wins over the saved one, an untrusted one is ignored, and unusable entries are skipped", () => {
  const globalDir = scratch();
  const projectDir = scratch();
  const file = join(globalDir, "topic-outline.json");
  writeSummarizerSettings({ primary: { backend: "pi", model: "proof/global" }, fallback: null }, file);

  mkdirSync(join(projectDir, ".pi"), { recursive: true });
  writeFileSync(join(projectDir, ".pi", "topic-outline.json"), JSON.stringify({ summarizers: [{ backend: "pi", model: "project/override" }] }));

  assert.deepEqual(chainOf(loadConfig(projectDir, true, globalDir)), [["pi", "project/override"]], "the trusted project's own file is in force");
  assert.deepEqual(chainOf(loadConfig(projectDir, false, globalDir)), [["pi", "proof/global"]], "untrusted: the saved computer-wide chain");

  // A file whose entries cannot run falls back to the defaults; a usable one among them is kept.
  writeFileSync(file, JSON.stringify({ summarizers: [{ backend: "bogus", model: "x" }, { backend: "pi", model: "" }] }));
  assert.deepEqual(chainOf(loadConfig(scratch(), false, globalDir)), chainOf(defaultConfig()));
  writeFileSync(file, JSON.stringify({ summarizers: [{ backend: "bogus", model: "x" }, { backend: "pi", model: "proof/kept" }] }));
  assert.deepEqual(chainOf(loadConfig(scratch(), false, globalDir)), [["pi", "proof/kept"]]);
});
