// One model id, two providers: agy serves `claude-opus-5-5` as `antigravity-cli/claude-opus-5-5`, and Claude Code
// serves `claude-code-cli/claude-opus-5-5`. Nothing may look a model up by its bare id, or one would answer for the
// other (its window, its capabilities, whether it's listed, whether a chat may switch to it). Every model lookup
// goes by its `provider/id` ref; a source scan keeps it that way.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { canSwitchModel, modelCapabilities } from "../../shared/antigravity";
import { contextWindow, isOffered, modelProvider, toModelInfo } from "../models";

const ID = "claude-opus-5-5";
const AGY = `antigravity-cli/${ID}`;
const CLAUDE = `claude-code-cli/${ID}`;

test("the same id under two providers stays two models: refs, windows, capabilities, listing and switching", () => {
  const none = () => false;
  const a = toModelInfo({ provider: "antigravity-cli", id: ID }, none, 1_048_576);
  const c = toModelInfo({ provider: "claude-code-cli", id: ID }, none, 200_000);
  assert.notEqual(a.ref, c.ref);
  assert.deepEqual([a.ref, c.ref], [AGY, CLAUDE]);

  // The window is asked of the runtime by provider and id together, never by id alone.
  const asked: string[] = [];
  const runtime = {
    getModel: (provider: string, id: string) => {
      asked.push(`${provider}/${id}`);
      return { contextWindow: provider === "antigravity-cli" ? 1_048_576 : 200_000 };
    },
  } as unknown as Parameters<typeof contextWindow>[1];
  assert.equal(contextWindow(AGY, runtime), 1_048_576);
  assert.equal(contextWindow(CLAUDE, runtime), 200_000);
  assert.ok(asked.includes(AGY) && asked.every((r) => r.includes("/")), asked.join(", "));

  // What a chat may do follows the provider, not the id.
  assert.equal(modelCapabilities(AGY).editFrom, false);
  assert.equal(modelCapabilities(CLAUDE).editFrom, true);
  assert.equal(canSwitchModel(CLAUDE, AGY, true), false);
  assert.equal(canSwitchModel(AGY, CLAUDE, true), false);
  assert.equal(canSwitchModel(CLAUDE, AGY, false), true);

  // Listing: Antigravity's follows its switch alone; turning it off never hides Claude Code's model of that id.
  assert.equal(isOffered({ provider: "antigravity-cli", id: ID }, () => false), false);
  assert.equal(isOffered({ provider: "antigravity-cli", id: ID }, () => true), true);
  assert.equal(isOffered({ provider: "claude-code-cli", id: ID }, () => false), isOffered({ provider: "claude-code-cli", id: ID }, () => true));

  // A ref keeps its own provider; only a bare id is looked up, and never answers "antigravity-cli" by guessing.
  assert.equal(modelProvider(AGY), "antigravity-cli");
  assert.equal(modelProvider(CLAUDE), "claude-code-cli");
});

// ---- the scan: no model list is searched by `.id` alone ----------------------------------------------------------

const REPO = resolve(import.meta.dirname, "../..");
/** A model list (the server's, pi's registry, the browser's cache) searched by a callback that compares only `.id`. */
const BARE_LOOKUP = /(?:listModels|listRegistryModels|getAvailable|modelList|loadModels)\([^)]*\)[^;\n]*?\.(?:find|findIndex|some|filter)\(\s*\(?\s*(\w+)\s*\)?\s*=>\s*\1\.id\s*===/;

function sources(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name.startsWith(".")) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) sources(p, out);
    else if (/\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name)) out.push(p);
  }
  return out;
}

test("the scan catches a bare-id lookup over a model list, and passes one by ref", () => {
  assert.match("const m = (await listModels()).find((m) => m.id === id);", BARE_LOOKUP);
  assert.match("modelList()?.some((x) => x.id === want)", BARE_LOOKUP);
  assert.doesNotMatch("(await models.getAvailable()).find((m) => `${m.provider}/${m.id}` === ref)", BARE_LOOKUP);
  assert.doesNotMatch("modelList()?.find((m) => m.ref === ref)", BARE_LOOKUP);
});

test("no Sova code looks a model up in a model list by its bare id", () => {
  const hits: string[] = [];
  for (const root of ["server", "src", "shared", "pi-config/extensions"])
    for (const file of sources(join(REPO, root)))
      readFileSync(file, "utf8")
        .split("\n")
        .forEach((line, i) => {
          if (BARE_LOOKUP.test(line)) hits.push(`${file.slice(REPO.length + 1)}:${i + 1}`);
        });
  assert.deepEqual(hits, [], "look a model up by its provider/id ref (ModelInfo.ref), never by id alone");
});
