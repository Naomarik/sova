// Settings → Summaries' Summary line (`topic-outline` store, <agent dir>/topic-outline.json), one read point (rule
// R3, the template of read-point-align.test.ts): the summary line in force comes from
// pi-config/extensions/topic-outline/config.ts lineModelsInForce, read afresh at every call, and Sova's row
// (readSummarizerSettings through server/topic-outline-settings.ts), a session's chain (loadConfig, the extension's
// receiver) and the merge queue's branch-summary chain (summarizerChainEntries) answer through the owner's one parse
// (sanitizeSummarizers). Generated over two summary lines: save A through the owner's writer (saveSummarizerChain),
// read; save B, read; rewrite the file by hand, in place, keeping its time, size and inode, read. Each step reads the
// read point, the row's read, loadConfig's chain and the merge queue's chain: an answer cached anywhere on the path
// fails at the second save or the hand edit. Then each limits member (timeoutMs, maxBudgetUsd) of each summarizer
// over the same save / save / handEdit, read back through the read point, the row, loadConfig and the merge queue's
// entries. Then what is stored and why: no file, unreadable text and another shape hold the defaults (limits
// included); entries the extension can't run are skipped; a chain past two counts what it leaves beyond; a second
// directory's file as the argument. Then a scan over every form of import: only the owner opens topic-outline.json,
// the Create chat's limits card reads through the read point and saves through the owner writer (never writing the
// file itself), and only a place a declaration names or the row's adapter calls the read point. Registered in READ_POINTS and out of PENDING_STORES; the store's owner
// (shared/settings/stores.ts) is the read point's module.
import { scratchAgentDir } from "../testing/scratch-agent-dir.ts";
import assert from "node:assert/strict";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";
import { isSetting, placesOf, settingsList, STORES, type Setting, type Store } from "../../shared/settings";
import { latestClaude } from "../../pi-config/extensions/claude-code/catalog.ts";
import {
  defaultLineModels,
  lineModelsInForce,
  loadConfig,
  saveSummarizerChain,
  saveSummaryLineLimits,
  type SummarizerSettings,
} from "../../pi-config/extensions/topic-outline/config.ts";
import { readSummarizerSettings, summarizerChainEntries } from "../topic-outline-settings";
import { readsThrough, type Use } from "./read-point-picks.test.helper";
import { handEdit, importersOf, pairs, productSources, reachBeyond } from "./read-point.test.helper";

const SETTINGS = settingsList().filter((d): d is Setting => isSetting(d) && d.store === "topic-outline");
const ID = "summaries.line-models";
const dir = join(scratchAgentDir, "topic-outline-read-point");
mkdirSync(dir, { recursive: true });
const file = join(dir, "topic-outline.json");
const HAIKU = latestClaude("haiku").id;
const SONNET = latestClaude("sonnet").id;
const VALUE_A: SummarizerSettings = { primary: { backend: "pi", model: "prov/one", timeoutMs: 5000 }, fallback: { backend: "claude-code", model: HAIKU, maxBudgetUsd: 1 } };
const VALUE_B: SummarizerSettings = { primary: { backend: "claude-code", model: SONNET, timeoutMs: 45000, maxBudgetUsd: 0.05 }, fallback: { backend: "pi", model: "prov/two", timeoutMs: 7000 } };
const VALUES = [VALUE_A, VALUE_B];
const entriesOf = (v: SummarizerSettings) => [v.primary, ...(v.fallback ? [v.fallback] : [])];
/** The choices only (backend and model), as the model picker's GET names them: the limits are the value's own members. */
const choicesOf = (v: SummarizerSettings): SummarizerSettings => ({
  primary: { backend: v.primary.backend, model: v.primary.model },
  fallback: v.fallback ? { backend: v.fallback.backend, model: v.fallback.model } : null,
});
const chainChoices = (v: SummarizerSettings) => entriesOf(v).map((m) => ({ backend: m.backend, model: m.model }));
/** The chain as the merge queue's entries name it: choice plus each entry's own limits. */
const chainEntries = (v: SummarizerSettings) => entriesOf(v).map((m) => ({ backend: m.backend, model: m.model, ...(m.timeoutMs !== undefined ? { timeoutMs: m.timeoutMs } : {}), ...(m.maxBudgetUsd !== undefined ? { maxBudgetUsd: m.maxBudgetUsd } : {}) }));

/** Each way the summary line is read: the read point, Sova's row, the extension's chain for a session, the merge queue's. */
function reads() {
  const point = lineModelsInForce(dir)[ID];
  return {
    lineModelsInForce: { value: point.value, why: point.why, stored: point.stored },
    "readSummarizerSettings (the row's read)": readSummarizerSettings(file).settings,
    "loadConfig (a session's chain)": loadConfig("/no-such-project", false, dir).summarizers.slice(0, 2).map((s) => ({ backend: s.backend, model: s.model })),
    "summarizerChainEntries (the merge queue)": summarizerChainEntries(file).map((e) => ({ ...e.choice, ...(e.timeoutMs !== undefined ? { timeoutMs: e.timeoutMs } : {}), ...(e.maxBudgetUsd !== undefined ? { maxBudgetUsd: e.maxBudgetUsd } : {}) })),
  };
}
const all = (v: SummarizerSettings) => ({
  lineModelsInForce: { value: v, why: "stored", stored: v },
  "readSummarizerSettings (the row's read)": choicesOf(v),
  "loadConfig (a session's chain)": chainChoices(v),
  "summarizerChainEntries (the merge queue)": chainEntries(v),
});

describe("the Summary line's read point follows every write", () => {
  test("the store is the one the declarations name, its owner the read point's module, its one setting the summary line", () => {
    assert.equal((STORES["topic-outline"] as Store).owner, "pi-config/extensions/topic-outline/config.ts");
    assert.deepEqual(SETTINGS.map((d) => d.id), [ID]);
    assert.ok(SETTINGS[0]!.ownerParse, "only its owner reads the summary line");
  });

  for (const [a, b] of pairs([0, 1]))
    test(`save summary line ${a === 0 ? "A" : "B"}, save summary line ${b === 0 ? "A" : "B"}, edit by hand back`, () => {
      assert.equal(saveSummarizerChain(VALUES[a]!, dir), null);
      assert.deepEqual(reads(), all(VALUES[a]!), "after the first save");
      assert.equal(saveSummarizerChain(VALUES[b]!, dir), null);
      const edited = handEdit(file, (doc) => ({ ...doc, summarizers: entriesOf(VALUES[a]!) }), reads);
      assert.deepEqual(edited.before, all(VALUES[b]!), "after the second save");
      assert.deepEqual(edited.after, all(VALUES[a]!), "after the hand edit");
      assert.equal(lineModelsInForce(dir)[ID].why, "stored");
    });
});

describe("the Summary line's limits members follow every write", () => {
  const MEMBERS = [
    { name: "timeoutMs", values: [4_000, 8_000] },
    { name: "maxBudgetUsd", values: [0.25, 0.5] },
  ] as const;
  for (const slot of ["primary", "fallback"] as const)
    for (const { name, values } of MEMBERS)
      for (const [a, b] of pairs([0, 1]))
        test(`the ${slot}'s ${name}: save ${values[a]}, save ${values[b]}, edit by hand back to ${values[a]}`, () => {
          const withMember = (v: number): SummarizerSettings => ({ ...VALUE_A, [slot]: { ...VALUE_A[slot]!, [name]: v } }) as SummarizerSettings;
          rmSync(file, { force: true });
          assert.equal(saveSummarizerChain(withMember(values[a]!), dir), null);
          assert.deepEqual(reads(), all(withMember(values[a]!)), "after the first save");
          assert.equal(saveSummarizerChain(withMember(values[b]!), dir), null);
          const slotIndex = slot === "primary" ? 0 : 1;
          const edited = handEdit(
            file,
            (doc) => ({
              ...doc,
              summarizers: (doc.summarizers as Record<string, unknown>[]).map((e, i) => (i === slotIndex ? { ...e, [name]: values[a] } : e)),
            }),
            reads,
          );
          assert.deepEqual(edited.before, all(withMember(values[b]!)), "after the second save");
          assert.deepEqual(edited.after, all(withMember(values[a]!)), "after the hand edit");
        });
});

describe("the Summary line's read point says what is stored and why", () => {
  test("the defaults carry both members per summarizer: primary 60,000 ms, fallback 45,000 ms with $0.05", () => {
    assert.deepEqual(defaultLineModels(), {
      primary: { backend: "pi", model: "ollama-cloud/deepseek-v4.1-flash", timeoutMs: 60_000 },
      fallback: { backend: "claude-code", model: SONNET, timeoutMs: 45_000, maxBudgetUsd: 0.05 },
    });
  });

  test("no file, unreadable text and another shape hold the defaults; entries it can't run are skipped; entries past two are counted", () => {
    const defaults = defaultLineModels();
    rmSync(file, { force: true });
    assert.deepEqual(lineModelsInForce(dir)[ID], { value: defaults, why: "default", stored: undefined });
    assert.deepEqual(readSummarizerSettings(file).settings, choicesOf(defaults));
    assert.deepEqual(readSummarizerSettings(file).defaults, choicesOf(defaults));
    assert.equal(readSummarizerSettings(file).usingDefaults, true);
    assert.equal(readSummarizerSettings(file).unreadable, undefined);
    assert.equal(readSummarizerSettings(file).beyond, 0);
    for (const text of ["{", "[]", "null", '"s"']) {
      writeFileSync(file, text);
      assert.deepEqual(lineModelsInForce(dir)[ID], { value: defaults, why: "default", stored: undefined }, text);
      assert.ok(readSummarizerSettings(file).unreadable, text);
      assert.deepEqual(readSummarizerSettings(file).settings, choicesOf(defaults), text);
    }
    writeFileSync(file, JSON.stringify({ summarizers: [{ backend: "bogus", model: "x" }, { backend: "pi", model: "" }, null, 3] }));
    assert.deepEqual(lineModelsInForce(dir)[ID], { value: defaults, why: "default", stored: undefined });
    assert.equal(readSummarizerSettings(file).unreadable, undefined, "a JSON object whose entries can't run is not unreadable");
    assert.equal(readSummarizerSettings(file).usingDefaults, true);
    writeFileSync(file, JSON.stringify({ summarizers: [{ backend: "nope", model: "x" }, { backend: "pi", model: "a/one" }, { backend: "claude-code", model: SONNET }, { backend: "pi", model: "a/three" }, { backend: "pi", model: "a/four" }] }));
    const stored: SummarizerSettings = { primary: { backend: "pi", model: "a/one" }, fallback: { backend: "claude-code", model: SONNET } };
    assert.deepEqual(lineModelsInForce(dir)[ID], { value: stored, why: "stored", stored });
    assert.equal(readSummarizerSettings(file).beyond, 2);
    assert.deepEqual(readSummarizerSettings(file).settings, stored);
  });

  test("the limits members are saved through the owner's writer and read back", () => {
    assert.equal(saveSummarizerChain(VALUE_A, dir), null);
    assert.equal(saveSummaryLineLimits([{ timeoutMs: 9000, maxBudgetUsd: 2 }, { timeoutMs: 3000 }], dir), null);
    assert.deepEqual(lineModelsInForce(dir)[ID].value, {
      primary: { backend: "pi", model: "prov/one", timeoutMs: 9000, maxBudgetUsd: 2 },
      fallback: { backend: "claude-code", model: HAIKU, timeoutMs: 3000 },
    });
    assert.ok(!("timeoutMs" in readSummarizerSettings(file).settings.primary), "the model picker's GET keeps to backend and model");
  });

  test("the read point takes its directory as an argument and reads it afresh", () => {
    assert.equal(saveSummarizerChain(VALUE_B, dir), null);
    const other = join(scratchAgentDir, "topic-outline-read-point-other");
    mkdirSync(other, { recursive: true });
    assert.equal(saveSummarizerChain(VALUE_A, other), null);
    const p = lineModelsInForce(other)[ID];
    assert.deepEqual({ value: p.value, why: p.why, stored: p.stored }, { value: VALUE_A, why: "stored", stored: VALUE_A });
    assert.deepEqual(lineModelsInForce(dir)[ID].value, VALUE_B, "another directory's file is its own");
    assert.equal(saveSummarizerChain(VALUE_B, other), null);
    assert.deepEqual(lineModelsInForce(other)[ID].value, VALUE_B);
  });
});

// ── The scan ────────────────────────────────────────────────────────────────

const OWNER = "pi-config/extensions/topic-outline/config.ts";
const OWNER_MODULE = "pi-config/extensions/topic-outline/config";
/** The read point and the owner's readers and writer the screen uses. */
const READ_POINT = ["lineModelsInForce", "readSummaryLineLimits", "readOutlineSummarizers", "summarizerChain", "saveSummarizerChain", "loadConfig"];
/** What any module may take from the owner beside the read point: types, defaults, the path, the pure parses of a value or a document. */
const ANY = [
  "FileSettingInForce",
  "SummarizerChoice",
  "SummarizerSettings",
  "LineModelsInForce",
  "OutlineSummarizers",
  "OutlineConfig",
  "defaultConfig",
  "agentDir",
  "topicOutlinePath",
  "defaultLineModels",
  "lineModelsOfChain",
  "parseLineModels",
  "lineModelsOfDoc",
  "SummaryLineLimit",
];
/** Modules that may take more from the owner, the names, and why. */
const PER: Record<string, { names: string[]; why: string }> = {
  "server/sova-settings.ts": { names: ["saveSummaryLineLimits"], why: "the Create chat's summaries.limits card saves the limits members through the owner writer" },
};
/** Product modules that name topic-outline.json outside the owner, and why none of them acts on a value. */
const NAMES_FILE: Record<string, string> = {
  "server/topic-outline-settings.ts": "names the file in its header comment only: the Sova adapter reads and writes it through the owner's topicOutlinePath",
  "server/testing/agent-dir.ts": "the hermetic test agent dir writes a fixture topic-outline.json before any server starts; it reads nothing",
  "shared/settings/stores.ts": "the store's declaration",
  "shared/settings/summaries.ts": "the screen's declarations, in their header",
};
/** Callers that only show or save the summary line, and why. */
const SHOW_ONLY: Record<string, { shows: "all"; why: string }> = {
  "server/topic-outline-settings.ts": { shows: "all", why: "Settings → Summaries' own reader and writer: the row's GET and PUT and the merge queue's chain entries, through the owner" },
  "server/sova-settings.ts": { shows: "all", why: "a Create chat's settings card reads the chain through the read point and writes its limits through the owner writer" },
};

const sources = productSources();
const named = new Set(SETTINGS.flatMap((d) => placesOf(d).flatMap((p) => p.by ?? [])));
const callers = () => importersOf(sources, OWNER_MODULE, READ_POINT).filter((m) => m !== OWNER);
/** What each function of the read point reads: the read point by id, the screen's readers whole, the writer nothing, loadConfig the chain. */
const READERS: Record<string, (use: Use) => readonly (typeof ID)[]> = {
  lineModelsInForce: () => [ID],
  readSummaryLineLimits: () => [ID],
  readOutlineSummarizers: () => [ID],
  summarizerChain: () => [ID],
  saveSummarizerChain: () => [],
  loadConfig: () => [ID],
};

describe("the Summary line has one read point", () => {
  test("only the owner reaches the owner's readers or opens topic-outline.json", () => {
    assert.deepEqual(reachBeyond(sources, OWNER, { readPoint: READ_POINT, any: ANY, per: PER }), [], "read the summary line through pi-config/extensions/topic-outline/config.ts lineModelsInForce or the owner's readers");
    for (const m of Object.keys(PER)) assert.ok(sources.find((f) => f.path === m)?.found.some((i) => i.from === OWNER_MODULE), `${m} still imports the owner`);
    const name = /["'`](?:[^"'`\n]*\/)?topic-outline\.json["'`]/;
    const naming = sources.filter((f) => f.path !== OWNER && name.test(f.text)).map((f) => f.path);
    assert.deepEqual(naming.filter((m) => !NAMES_FILE[m]), [], "only the owner opens topic-outline.json");
    for (const m of Object.keys(NAMES_FILE)) assert.ok(naming.includes(m), `${m} still names the file`);
    assert.ok(name.test(sources.find((f) => f.path === OWNER)!.text), "the file scan finds the owner's own read");
  });

  test("every caller of the read point is a place a declaration names, or the row's adapter", () => {
    const found = callers();
    assert.deepEqual(found.filter((m) => !named.has(m) && !SHOW_ONLY[m]), [], "a module that follows the summary line is one of its places: add it to the follower's by");
    for (const m of ["pi-config/extensions/topic-outline/index.ts", "server/topic-outline-settings.ts"]) assert.ok(found.includes(m), `${m} calls the read point`);
    assert.ok(named.has("server/merge-queue/branch-summaries.ts"), "the merge queue's branch summaries are the declaration's place (through the adapter)");
  });

  test("the Create card reads through the read point and saves through the owner writer, never writing the file itself", () => {
    const card = sources.find((f) => f.path === "server/sova-settings.ts")!;
    assert.match(card.text, /readSummaryLineLimits\(/, "the summaries.limits card lists every entry through the owner's reader (item 76 listing)");
    assert.match(card.text, /saveSummaryLineLimits\(/, "the summaries.limits card saves through the owner writer");
    assert.ok(!/(mergeKeys|writeJsonStore|writeFileAtomic|writeFileSync|writeStoreAtomic)\([^\n]*topicOutlineFile\(\)/.test(card.text), "the card never writes topic-outline's file itself");
    assert.ok(!/(mergeKeys|writeJsonStore|writeFileAtomic|writeFileSync|writeStoreAtomic)\([^\n]*topicOutlinePath\(/.test(card.text), "nor through the owner's path");
  });

  test("each setting a caller reads through the read point is one it is a place of, or one it only shows", () => {
    const stray = callers()
      .filter((m) => !SHOW_ONLY[m])
      .flatMap((m) => {
        const src = sources.find((f) => f.path === m)!;
        const taken = src.found.filter((i) => i.from === OWNER_MODULE).flatMap((i) => i.names);
        return readsThrough(src.text, READERS, taken)
          .filter((id) => !placesOf(SETTINGS.find((d) => d.id === id)!).some((p) => p.by?.includes(m)))
          .map((id) => `${m}: ${id}`);
      });
    assert.deepEqual(stray, [], "a module that reads the summary line is one of its places");
  });
});
