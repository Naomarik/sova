// Run: pnpm test -- server/model-instructions.test.ts
// Instructions per model, saved: what the page's PUT keeps, merges and refuses, and what a chat's run reads back.
import "./testing/scratch-agent-dir.ts";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { beforeEach, describe, test } from "node:test";
import { INSTRUCTION_FIELDS, INSTRUCTIONS_MAX, applyInstructionsPatch, type ModelInstructions, type ModelInstructionsPatch } from "../shared/model-instructions";
import { mainTextFor, modelInstructionsPath, readModelInstructions, subagentTextFor } from "./model-instructions";
import { testApp } from "./mesh/app-test-fixtures";
import { resetStateFileForTest } from "./state-file";
import { pageHeaders } from "./testing/page";

const app = await testApp();
const FILE = modelInstructionsPath();
const URL = "/api/settings/model-instructions";
const A = "openai/gpt-5.2";
const B = "fireworks/accounts/fireworks/models/glm-5p3";

async function send(raw: string): Promise<{ status: number; body: ModelInstructions & { error?: string } }> {
  const res = await app.request(URL, { method: "PUT", headers: { "Content-Type": "application/json", ...pageHeaders() }, body: raw });
  return { status: res.status, body: await res.json() };
}
const put = (models: unknown) => send(JSON.stringify({ models }));
const get = async () => (await (await app.request(URL)).json()) as ModelInstructions;
const write = (doc: unknown) => {
  mkdirSync(dirname(FILE), { recursive: true });
  writeFileSync(FILE, typeof doc === "string" ? doc : JSON.stringify(doc));
};
const aside = () => readdirSync(dirname(FILE)).filter((f) => f.startsWith("model-instructions.json.damaged-"));

beforeEach(() => {
  mkdirSync(dirname(FILE), { recursive: true });
  for (const f of readdirSync(dirname(FILE))) if (f.startsWith("model-instructions")) rmSync(join(dirname(FILE), f));
  resetStateFileForTest();
});

describe("a save changes only what it names", () => {
  test("with nothing saved there is no file, no text and an empty answer", async () => {
    assert.deepEqual(await get(), { models: {} });
    assert.equal(existsSync(FILE), false);
    assert.equal(mainTextFor(A), "");
    assert.equal(subagentTextFor(A), "");
  });

  test("two saves to different models, and to different fields of one model, all survive", async () => {
    await put({ [A]: { main: "Draw diagrams." } });
    await put({ [B]: { main: "Be brief." } });
    const last = await put({ [A]: { subagents: "Report in one line." } });
    const want = { models: { [A]: { main: "Draw diagrams.", subagents: "Report in one line." }, [B]: { main: "Be brief." } } };
    assert.deepEqual([last.status, last.body], [200, want]);
    assert.deepEqual(await get(), want);
    assert.deepEqual(JSON.parse(readFileSync(FILE, "utf8")), { version: 1, ...want });
    assert.deepEqual([mainTextFor(A), subagentTextFor(A), mainTextFor(B), subagentTextFor(B)], ["Draw diagrams.", "Report in one line.", "Be brief.", ""]);
  });

  test("a text another device's sync wrote after the form was read is kept", async () => {
    await put({ [A]: { main: "mine" } });
    write({ version: 1, models: { [A]: { main: "mine", subagents: "theirs" }, [B]: { main: "theirs too" } } });
    assert.deepEqual((await put({ [A]: { main: "mine, edited" } })).body, { models: { [A]: { main: "mine, edited", subagents: "theirs" }, [B]: { main: "theirs too" } } });
  });

  // Any await between the save's read and its write would lose all but one of these.
  test("saves sent at once, to different models and to both fields of one, all survive", async () => {
    const refs = [A, B, ...Array.from({ length: 8 }, (_, i) => `mock/m${i}`)];
    const sent = await Promise.all(refs.flatMap((ref) => INSTRUCTION_FIELDS.map((f) => put({ [ref]: { [f]: `${ref} ${f}` } }))));
    assert.ok(sent.every((r) => r.status === 200));
    assert.deepEqual((await get()).models, Object.fromEntries(refs.map((ref) => [ref, { main: `${ref} main`, subagents: `${ref} subagents` }])));
  });

  test("every model the switches take can have a text, one with a space in its id included", async () => {
    const { parseModelPolicy } = await import("./model-policy");
    for (const ref of ["local/my model", "local/qwen3:32b", B, "__proto__/x", "plain", "__proto__"]) {
      const switched = !("error" in parseModelPolicy({ disabledModels: [ref] }));
      const { status } = await send(`{"models": {${JSON.stringify(ref)}: {"main": "for it"}}}`);
      assert.equal(status === 200, switched, ref);
      assert.equal(mainTextFor(ref), switched ? "for it" : "", ref);
    }
  });

  test("a model or provider switched off keeps its texts through its own saves and others'", async () => {
    await put({ [A]: { main: "off, kept" }, [B]: { main: "b" } });
    const { writeModelPolicy } = await import("./model-policy");
    writeModelPolicy({ disabledProviders: ["openai"], disabledModels: [A], subagentDisabledProviders: ["openai"], subagentDisabledModels: [A] });
    await put({ [B]: { main: "b2" } });
    assert.deepEqual((await put({ [A]: { subagents: "still editable" } })).body, { models: { [A]: { main: "off, kept", subagents: "still editable" }, [B]: { main: "b2" } } });
    writeModelPolicy({});
  });

  test('"" and white space alone remove the text, and a model with none left is gone; other text is kept as typed', async () => {
    const typed = "  Keep my\n\tspaces.  \n";
    await put({ [A]: { main: typed, subagents: "x" }, [B]: { main: "y" } });
    assert.equal(mainTextFor(A), typed);
    assert.deepEqual((await put({ [A]: { subagents: "" } })).body.models[A], { main: typed });
    assert.deepEqual((await put({ [A]: { main: " \n\t " } })).body, { models: { [B]: { main: "y" } } });
  });

  // The rule over every pair of saves: a field ends at the last value a save named for it, and nothing else moves.
  test("whatever two saves name, each field holds the last value named for it", () => {
    const values = [undefined, "", "one", "two"];
    const patches: ModelInstructionsPatch[] = values.flatMap((main) =>
      values.map((subagents) => ({ models: { [A]: { ...(main === undefined ? {} : { main }), ...(subagents === undefined ? {} : { subagents }) } } })),
    );
    const broken: unknown[] = [];
    for (const p of patches)
      for (const q of patches) {
        const start: ModelInstructions = { models: { [B]: { main: "other" } } };
        const got = applyInstructionsPatch(applyInstructionsPatch(start, p), q);
        assert.deepEqual(got.models[B], { main: "other" });
        const want = Object.fromEntries(INSTRUCTION_FIELDS.map((f) => [f, q.models[A]![f] ?? p.models[A]![f]]).filter(([, v]) => v));
        assert.deepEqual(got.models[A], Object.keys(want).length ? want : undefined, JSON.stringify([p, q]));
        // A save that replaced the entry whole would break the rule somewhere here.
        if (JSON.stringify(q.models[A]) !== JSON.stringify(want)) broken.push([p, q]);
      }
    assert.ok(broken.length > 0);
  });
});

describe("a value the save can't take is refused whole", () => {
  test("8,000 characters are kept and 8,001 refused, naming the model and the field", async () => {
    assert.equal(INSTRUCTIONS_MAX, 8000);
    const most = "x".repeat(8000);
    assert.equal((await put({ [A]: { main: most, subagents: most } })).status, 200);
    assert.equal(mainTextFor(A), most);
    for (const [field, words] of [["main", "Main chat"], ["subagents", "Subagents"]] as const)
      assert.deepEqual(await put({ [A]: { [field]: `${most}x` } }), { status: 400, body: { error: `${A}'s ${words} instructions can be at most 8,000 characters.` } });
  });

  // Each beside a good change to another model: nothing of a refused save is written.
  const good = `${JSON.stringify(B)}: {"main": "changed"}`;
  const cases: [string, string, RegExp][] = [
    ["not JSON", "{", /JSON body/],
    ["an array", "[]", /Expected/],
    ["no models", "{}", /Expected/],
    ["models an array", '{"models": []}', /Expected/],
    ["another key beside models", `{"models": {${good}}, "extra": 1}`, /"extra"/],
    ["an entry that is a text", `{"models": {${good}, "${A}": "text"}}`, new RegExp(`^${A}'s instructions`)],
    ["an entry that is null", `{"models": {${good}, "${A}": null}}`, new RegExp(`^${A}'s instructions`)],
    ["an unknown field", `{"models": {${good}, "${A}": {"mian": "x"}}}`, new RegExp(`^${A} has no "mian"`)],
    ["a prototype field", `{"models": {${good}, "${A}": {"__proto__": {"main": "x"}}}}`, new RegExp(`^${A} has no "__proto__"`)],
    ["a number for a text", `{"models": {${good}, "${A}": {"main": 3}}}`, new RegExp(`^${A}'s Main chat instructions must be text`)],
    ["null for a text", `{"models": {${good}, "${A}": {"subagents": null}}}`, new RegExp(`^${A}'s Subagents instructions must be text`)],
    ...["", "gpt-5.2", "__proto__", "constructor", "toString"].map(
      (ref): [string, string, RegExp] => [`the model ${JSON.stringify(ref)}`, `{"models": {${good}, ${JSON.stringify(ref)}: {"main": "x"}}}`, /isn't a model/],
    ),
  ];
  for (const [name, raw, words] of cases)
    test(name, async () => {
      await put({ [A]: { main: "kept" } });
      const before = readFileSync(FILE, "utf8");
      const { status, body } = await send(raw);
      assert.equal(status, 400);
      assert.match(body.error ?? "", words);
      assert.equal(readFileSync(FILE, "utf8"), before, "nothing written");
      assert.equal(({} as { main?: string }).main, undefined);
    });
});

describe("a saved file no save would have written", () => {
  test("a name every object has is no model with a text", () => {
    for (const ref of ["__proto__", "constructor", "toString"]) assert.equal(mainTextFor(ref), "", ref);
  });

  for (const text of ["", "{", "null", "[]", "3", '{"models": {}}', '{"version": 1}', '{"version": 1, "models": []}'])
    test(`a damaged file (${text || "empty"}) reads as none, is left in place by a chat's read, and is kept aside by Settings`, async () => {
      write(text);
      assert.deepEqual(readModelInstructions(), { models: {} });
      assert.equal(mainTextFor(A), "");
      assert.deepEqual(aside(), [], "a chat's read moves nothing");
      assert.deepEqual(await get(), { models: {} });
      assert.equal((await put({ [A]: { main: "new" } })).status, 200);
      assert.equal(mainTextFor(A), "new");
      assert.deepEqual(aside().map((f) => readFileSync(join(dirname(FILE), f), "utf8")), [text]);
    });

  test("a file that can't be read never throws in a run; Settings says so and refuses the save", async () => {
    mkdirSync(FILE);
    try {
      assert.equal(mainTextFor(A), "");
      const res = await app.request(URL);
      assert.equal(res.status, 409);
      assert.match(((await res.json()) as { error: string }).error, /can't be read right now/);
      assert.equal((await put({ [A]: { main: "x" } })).status, 409);
    } finally {
      rmSync(FILE, { recursive: true });
    }
  });

  test("a newer Sova's file reads as none and is never written over", async () => {
    write({ version: 2, models: { [A]: { main: "newer" } } });
    assert.equal(mainTextFor(A), "");
    assert.equal((await app.request(URL)).status, 409);
    const { status, body } = await put({ [A]: { main: "x" } });
    assert.equal(status, 409);
    assert.match(body.error ?? "", /newer version of Sova/);
    assert.equal(JSON.parse(readFileSync(FILE, "utf8")).version, 2);
  });

  test("a bad entry is left out alone: the other texts stay in force, and the next save keeps a copy of the file", async () => {
    write({ version: 1, models: { [A]: { main: "x".repeat(8001), subagents: "kept" }, bad: { main: "x" }, [B]: { main: "kept too" } } });
    assert.deepEqual(readModelInstructions(), { models: { [A]: { subagents: "kept" }, [B]: { main: "kept too" } } });
    assert.equal((await put({ [B]: { main: "" } })).status, 200);
    assert.deepEqual(readModelInstructions(), { models: { [A]: { subagents: "kept" } } });
    assert.equal(aside().length, 1);
  });

  test("an edit by hand is in force at the next read, the file's size and time unchanged", async () => {
    await put({ [A]: { main: "one" } });
    assert.equal(mainTextFor(A), "one");
    const { handEdit } = await import("./settings-proof/read-point.test.helper");
    const seen = handEdit(FILE, (doc) => ({ ...doc, models: { [A]: { main: "two" } } }), () => mainTextFor(A));
    assert.deepEqual([seen.before, seen.after], ["one", "two"]);
  });
});

test("a refusal names a Fireworks model as a person reads it; what is saved and answered keeps the full id", async () => {
  const US = "fireworks/accounts/fireworks/routers/glm-5p3-us";
  for (const [entry, error] of [
    [{ main: "x".repeat(8_001) }, "GLM 5.3 (US)'s Main chat instructions can be at most 8,000 characters."],
    [{ subagents: 3 }, "GLM 5.3 (US)'s Subagents instructions must be text."],
    [{ style: "x" }, 'GLM 5.3 (US) has no "style" instructions; there are only main and subagents.'],
    ["text", "GLM 5.3 (US)'s instructions must be { main, subagents }, each a text."],
  ] as [unknown, string][]) assert.deepEqual(await put({ [US]: entry } as never), { status: 400, body: { error } });
  assert.deepEqual(await put({ [US]: { main: "Be brief." } }), { status: 200, body: { models: { [US]: { main: "Be brief." } } } });
  assert.deepEqual(readModelInstructions(), { models: { [US]: { main: "Be brief." } } });
  assert.equal(mainTextFor(US), "Be brief.");
});
