// Settings → Models' instructions (the `model-instructions` store, <state root>/model-instructions.json), one read point
// (rule R3): server/model-instructions.ts modelInstructionsInForce, which the texts a run and a worker's start read
// (mainTextFor, subagentTextFor) and a Create chat's card answer through. The row's GET and the save judge the file as
// a state file, in the owner, and use that same read: held here to the same answers. For every ordered pair of
// values: save A, read; save B, read; rewrite the file by hand keeping its time, size and inode, read. Then what is
// stored and why, document by document, and a scan over every form of import: only the owner opens the file, and only a
// place the declaration names, or a show-only module, reads the texts.
import "../testing/scratch-agent-dir.ts";
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, test } from "node:test";
import { INSTRUCTION_FIELDS, type ModelInstructions } from "../../shared/model-instructions";
import { isSetting, placesOf, settingsList, STORES, type Setting, type Store } from "../../shared/settings";
import { mainTextFor, modelInstructionsInForce, modelInstructionsInfo, modelInstructionsPath, readModelInstructions, saveModelInstructions, subagentTextFor } from "../model-instructions";
import { SOVA_ADAPTERS } from "../sova-settings";
import { reachableBody } from "./function-body.test.helper";
import { handEdit, importersOf, pairs, productSources, reachBeyond } from "./read-point.test.helper";

const ID = "models.instructions";
const OWNER = "server/model-instructions.ts";
const MODULE = OWNER.replace(/\.ts$/, "");
const SETTINGS = settingsList().filter((d): d is Setting => isSetting(d) && d.store === "model-instructions");
const FILE = modelInstructionsPath();
const REF = "a/one";
type Texts = ModelInstructions["models"];
const VALUES: Texts[] = [{}, { [REF]: { main: "m1", subagents: "s1" } }, { [REF]: { main: "m2" }, "b/two": { subagents: "s2" } }, { [REF]: { subagents: "s3" } }];

/** Save the whole value, as the page does: each text it lacks sent as "". */
function save(texts: Texts): void {
  const refs = new Set([...Object.keys(readModelInstructions().models), ...Object.keys(texts)]);
  const models = Object.fromEntries([...refs].map((ref) => [ref, Object.fromEntries(INSTRUCTION_FIELDS.map((f) => [f, texts[ref]?.[f] ?? ""]))]));
  assert.equal(saveModelInstructions({ models }).status, 200);
}
const reads = () => ({
  modelInstructionsInForce: modelInstructionsInForce()[ID].value,
  "the row's GET": (modelInstructionsInfo().body as ModelInstructions).models,
  "a Create chat's card": (SOVA_ADAPTERS[ID].read() as ModelInstructions).models,
  "a run's text": mainTextFor(REF),
  "a worker's text": subagentTextFor(REF),
});
const all = (v: Texts) => ({ modelInstructionsInForce: v, "the row's GET": v, "a Create chat's card": v, "a run's text": v[REF]?.main ?? "", "a worker's text": v[REF]?.subagents ?? "" });

describe("the instructions' read point follows every write", () => {
  test("the store is the one the declaration names, its owner the read point's module", () => {
    assert.equal((STORES["model-instructions"] as Store).owner, OWNER);
    assert.deepEqual(SETTINGS.map((d) => d.id), [ID]);
  });
  for (const [a, b] of pairs(VALUES))
    test(`save ${JSON.stringify(a)}, save ${JSON.stringify(b)}, edit by hand back to the first`, () => {
      save(a);
      assert.deepEqual(reads(), all(a), "after the first save");
      save(b);
      writeFileSync(FILE, JSON.stringify({ version: 1, models: b }).padEnd(300));
      const edited = handEdit(FILE, (doc) => ({ ...doc, models: a }), reads);
      assert.deepEqual(edited.before, all(b), "after the second save");
      assert.deepEqual(edited.after, all(a), "after the hand edit");
    });
});

test("the read point says what is stored and why: no usable document is the default, no text", () => {
  mkdirSync(dirname(FILE), { recursive: true });
  const at = (text: string | null) => {
    if (text === null) rmSync(FILE, { force: true });
    else writeFileSync(FILE, text);
    return modelInstructionsInForce()[ID];
  };
  for (const text of [null, "", "not json", "null", "[]", '{"version":2,"models":{"a/one":{"main":"x"}}}', '{"version":1,"models":3}', '{"version":1}'])
    assert.deepEqual(at(text), { value: {}, why: "default", stored: undefined }, String(text));
  assert.deepEqual(at('{"version":1,"models":{}}'), { value: {}, why: "stored", stored: {} });
  const v = { [REF]: { main: "kept" } };
  assert.deepEqual(at(JSON.stringify({ version: 1, models: { ...v, bad: { main: "x" } } })), { value: v, why: "stored", stored: v }, "a bad entry is left out alone");
});

test("a save merges into the read it judged: it opens the file once, so a second read failing for a moment can't pass for no texts", () => {
  const body = reachableBody(readFileSync(join(import.meta.dirname, "..", "..", OWNER), "utf8"), "saveModelInstructions", []);
  assert.equal((body.match(/\breadStore\b/g) ?? []).length, 1, body);
  assert.ok(!/readFileSync|modelInstructionsInForce|readModelInstructions/.test(body), body);
});

// ── The scan ────────────────────────────────────────────────────────────────

const sources = productSources();
const READ_POINT = ["modelInstructionsInForce", "readModelInstructions", "mainTextFor", "subagentTextFor", "modelInstructionsInfo"];
const ANY = ["modelInstructionsPath", "ModelInstructionsInForce", "InstructionsOutcome"];
const PER: Record<string, { names: string[]; why: string }> = {
  "server/app.ts": { names: ["saveModelInstructions"], why: "the row's own PUT" },
  "server/sova-settings.ts": { names: ["saveModelInstructions"], why: "a Create chat's card, applied by the person" },
};
const SHOW_ONLY: Record<string, string> = { "server/app.ts": "the row's own GET", "server/sova-settings.ts": "a Create chat's card shows the texts it changes" };
const NAMES_FILE: Record<string, string> = {
  "server/sync/docs.ts": "the mesh's document list names the synced file; its reader's own check judges it",
};
/** Whose text each place reads: a chat's run its Main chat text, a worker's start its Subagents text. */
const TEXT_OF: Record<string, string> = { "server/harness/pi/model-instructions.ts": "mainTextFor", "server/chat-manager.ts": "subagentTextFor" };

describe("the instructions have one read point", () => {
  test("only the owner opens the file or reaches past the read point", () => {
    assert.deepEqual(reachBeyond(sources, OWNER, { readPoint: READ_POINT, any: ANY, per: PER }), []);
    const name = /["'`](?:[^"'`\n]*\/)?model-instructions\.json["'`]/;
    const naming = sources.filter((f) => f.path !== OWNER && !f.path.startsWith("shared/settings/") && name.test(f.text)).map((f) => f.path);
    assert.deepEqual(naming, Object.keys(NAMES_FILE));
    assert.ok(name.test(sources.find((f) => f.path === OWNER)!.text), "the scan finds the owner's own");
  });
  test("every caller is a place the declaration names or only shows them, and each place reads its own text alone", () => {
    const named = [...new Set(SETTINGS.flatMap((d) => placesOf(d).flatMap((p) => p.by)))];
    assert.deepEqual(importersOf(sources, MODULE, READ_POINT).filter((m) => m !== OWNER), [...named, ...Object.keys(SHOW_ONLY)].sort());
    for (const m of named) assert.deepEqual(sources.find((f) => f.path === m)!.found.filter((i) => i.from === MODULE).flatMap((i) => i.names), [TEXT_OF[m]], m);
  });
});
