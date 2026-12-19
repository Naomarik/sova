// The topic-outline config: the Summary line's read point, its pure parses, and its two writers. Runs on a plain copy
// with the extension's own suite (test.mjs), no Sova server needed.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { latestClaude } from "../claude-code/catalog.ts";
import {
  defaultConfig,
  defaultLineModels,
  lineModelsInForce,
  lineModelsOfChain,
  lineModelsOfDoc,
  parseLineModels,
  readOutlineSummarizers,
  readSummaryLineLimits,
  saveSummarizerChain,
  saveSummaryLineLimits,
  summarizerChain,
  type SummarizerSettings,
} from "./config.ts";

const ID = "summaries.line-models";
const HAIKU = latestClaude("haiku").id;
const SONNET = latestClaude("sonnet").id;
const VALUE_A: SummarizerSettings = { primary: { backend: "pi", model: "prov/one", timeoutMs: 5000 }, fallback: { backend: "claude-code", model: HAIKU, maxBudgetUsd: 1 } };
const VALUE_B: SummarizerSettings = { primary: { backend: "claude-code", model: SONNET, timeoutMs: 45000, maxBudgetUsd: 0.05 }, fallback: { backend: "pi", model: "prov/two", timeoutMs: 7000 } };
const entriesOf = (v: SummarizerSettings) => [v.primary, ...(v.fallback ? [v.fallback] : [])];

function freshDir(): string {
  return mkdtempSync(join(process.env.TMPDIR ?? tmpdir(), "topic-outline-config-"));
}
const fileOf = (dir: string) => join(dir, "topic-outline.json");
const docOf = (dir: string) => JSON.parse(readFileSync(fileOf(dir), "utf8")) as Record<string, unknown>;
const tempsIn = (dir: string) => readdirSync(dir).filter((n) => n.endsWith(".tmp"));

test("the defaults carry each summarizer's timeoutMs and maxBudgetUsd", () => {
  assert.deepEqual(defaultLineModels(), {
    primary: { backend: "pi", model: "ollama-cloud/deepseek-v4.1-flash", timeoutMs: 60_000 },
    fallback: { backend: "claude-code", model: SONNET, timeoutMs: 45_000, maxBudgetUsd: 0.05 },
  });
  assert.deepEqual(lineModelsOfChain(defaultConfig().summarizers), defaultLineModels());
});

test("lineModelsInForce answers the defaults for a missing or unreadable file, and each kept entry's limits when stored", () => {
  const dir = freshDir();
  try {
    assert.deepEqual(lineModelsInForce(dir)[ID], { value: defaultLineModels(), why: "default", stored: undefined });
    writeFileSync(fileOf(dir), "{");
    assert.deepEqual(lineModelsInForce(dir)[ID], { value: defaultLineModels(), why: "default", stored: undefined }, "unreadable JSON holds the defaults");
    assert.equal(readOutlineSummarizers(dir).state, "unreadable");
    writeFileSync(fileOf(dir), JSON.stringify({ summarizers: [{ backend: "bogus", model: "x" }, ...entriesOf(VALUE_A), null] }));
    assert.deepEqual(lineModelsInForce(dir)[ID], { value: VALUE_A, why: "stored", stored: VALUE_A }, "entries it can't run are skipped; limits are kept");
    assert.deepEqual(parseLineModels(entriesOf(VALUE_A)), VALUE_A);
    assert.equal(parseLineModels("not an array"), undefined);
    assert.deepEqual(lineModelsOfDoc(docOf(dir)), VALUE_A);
    assert.deepEqual(readOutlineSummarizers(dir).chain, entriesOf(VALUE_A));
    writeFileSync(fileOf(dir), JSON.stringify({ summarizers: [...entriesOf(VALUE_B), { backend: "pi", model: "prov/three", timeoutMs: 9000 }] }));
    assert.deepEqual(summarizerChain(dir), [...entriesOf(VALUE_B), { backend: "pi", model: "prov/three", timeoutMs: 9000 }], "the chain keeps entries past two");
    assert.deepEqual(lineModelsInForce(dir)[ID].value, VALUE_B, "the Summary line is the first two");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("saveSummarizerChain writes the chain and its limits atomically, keeping the file's other keys and a kept entry's fields", () => {
  const dir = freshDir();
  try {
    writeFileSync(fileOf(dir), JSON.stringify({ version: 1, shareLastHeading: false, summarizers: [{ backend: "pi", model: "prov/one", timeoutMs: 1234, maxBudgetUsd: 0.5, note: "keep" }] }));
    assert.equal(saveSummarizerChain(VALUE_A, dir), null);
    const doc = docOf(dir);
    assert.equal(doc.version, 1);
    assert.equal(doc.shareLastHeading, false, "other keys stay");
    assert.deepEqual(doc.summarizers, [
      { backend: "pi", model: "prov/one", timeoutMs: 5000, maxBudgetUsd: 0.5, note: "keep" },
      { backend: "claude-code", model: HAIKU, maxBudgetUsd: 1 },
    ]);
    assert.equal(statSync(fileOf(dir)).mode & 0o777, 0o644, "the file keeps 0644, as a Settings save always left it");
    assert.deepEqual(tempsIn(dir), [], "no temp file is left behind");
    assert.deepEqual(lineModelsInForce(dir)[ID].value, {
      primary: { backend: "pi", model: "prov/one", timeoutMs: 5000, maxBudgetUsd: 0.5 },
      fallback: { backend: "claude-code", model: HAIKU, maxBudgetUsd: 1 },
    });
    writeFileSync(fileOf(dir), "{ broken");
    const refused = saveSummarizerChain(VALUE_B, dir);
    assert.ok(refused && refused.includes("isn't valid JSON"), `refused: ${refused}`);
    assert.equal(readFileSync(fileOf(dir), "utf8"), "{ broken", "an unreadable file is never overwritten");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the limits listing reads every entry in the file as written, as the Create card always listed it", () => {
  const dir = freshDir();
  try {
    assert.deepEqual(readSummaryLineLimits(dir), { present: false, entries: [] }, "no file");
    writeFileSync(fileOf(dir), "{ broken");
    assert.deepEqual(readSummaryLineLimits(dir), { present: false, entries: [] }, "unreadable");
    writeFileSync(fileOf(dir), JSON.stringify({ summarizers: "x" }));
    assert.deepEqual(readSummaryLineLimits(dir), { present: false, entries: [] }, "no summarizers array");
    writeFileSync(
      fileOf(dir),
      JSON.stringify({
        summarizers: [
          { backend: "pi", model: "a/one", timeoutMs: 1, maxBudgetUsd: 2, other: true },
          { backend: "bogus", model: "x", timeoutMs: 0, maxBudgetUsd: "wrong" },
          "text",
          null,
          { backend: "pi", model: "a/two", timeoutMs: 5000 },
        ],
      }),
    );
    assert.deepEqual(readSummaryLineLimits(dir), {
      present: true,
      entries: [{ timeoutMs: 1, maxBudgetUsd: 2 }, { timeoutMs: 0, maxBudgetUsd: "wrong" }, {}, {}, { timeoutMs: 5000 }],
    });
    writeFileSync(fileOf(dir), JSON.stringify({ summarizers: [] }));
    assert.deepEqual(readSummaryLineLimits(dir), { present: true, entries: [] }, "an empty chain is present, no entries");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("saveSummaryLineLimits saves every entry's limits in order, including entries the extension can't run, keeps other keys and never overwrites an unreadable file", () => {
  const dir = freshDir();
  try {
    assert.equal(saveSummaryLineLimits([{ timeoutMs: 1000 }], dir), null, "no file: no chain to limit");
    assert.equal(readdirSync(dir).length, 0, "nothing is written for missing file");
    writeFileSync(
      fileOf(dir),
      JSON.stringify({
        version: 7,
        summarizers: [
          { backend: "pi", model: "a/one", timeoutMs: 1, maxBudgetUsd: 2, note: "one" },
          { backend: "bogus", model: "x", timeoutMs: 3, extra: "u" },
          { backend: "pi", model: "a/three", timeoutMs: 4 },
          { backend: "claude-code", model: HAIKU, timeoutMs: 5 },
          "not an object",
        ],
      }),
    );
    assert.equal(saveSummaryLineLimits([{ timeoutMs: 9000, maxBudgetUsd: 2 }, { timeoutMs: 3000 }, { maxBudgetUsd: 1.5 }, { timeoutMs: 7000, maxBudgetUsd: 0.5 }], dir), null);
    const doc = docOf(dir);
    assert.equal(doc.version, 7, "other keys stay");
    assert.deepEqual(doc.summarizers, [
      { backend: "pi", model: "a/one", note: "one", timeoutMs: 9000, maxBudgetUsd: 2 },
      { backend: "bogus", model: "x", extra: "u", timeoutMs: 3000 },
      { backend: "pi", model: "a/three", maxBudgetUsd: 1.5 },
      { backend: "claude-code", model: HAIKU, timeoutMs: 7000, maxBudgetUsd: 0.5 },
      "not an object",
    ]);
    assert.equal(statSync(fileOf(dir)).mode & 0o777, 0o644, "the file keeps 0644");
    assert.deepEqual(tempsIn(dir), [], "no temp file is left behind");
    assert.deepEqual(lineModelsInForce(dir)[ID].value, {
      primary: { backend: "pi", model: "a/one", timeoutMs: 9000, maxBudgetUsd: 2 },
      fallback: { backend: "pi", model: "a/three", maxBudgetUsd: 1.5 },
    });
    writeFileSync(fileOf(dir), "{ broken");
    const refused = saveSummaryLineLimits([{ timeoutMs: 1000 }], dir);
    assert.ok(refused && refused.includes("isn't valid JSON"), `refused: ${refused}`);
    assert.equal(readFileSync(fileOf(dir), "utf8"), "{ broken", "an unreadable file is never overwritten");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
