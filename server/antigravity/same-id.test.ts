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
/**
 * A search of a list whose name says it holds models (…models, listed, available, registry), across lines: the
 * callback's parameter and the text up to the call's end. It is a lookup by bare id when that text compares
 * `<param>.id` (lower-cased or not) and says nothing of a provider or a ref, and doesn't keep Antigravity out.
 */
const SEARCH = /\b(\w*(?:[Mm]odels?|[Ll]isted|[Aa]vailable|[Rr]egistry)\w*)(?:\([^()]*\))?\)?\??\s*\.(?:find|findIndex|some|filter)\(\s*\(?\s*(\w+)\s*\)?\s*=>/g;
function bareLookups(text: string): { line: number; code: string }[] {
  const out: { line: number; code: string }[] = [];
  for (const m of text.matchAll(SEARCH)) {
    const x = m[2]!;
    const body = text.slice(m.index! + m[0].length, m.index! + m[0].length + 300).split(/\)\s*[;,\n?]/)[0]!;
    if (new RegExp(`\\b${x}\\.id(?:\\.toLowerCase\\(\\))?\\s*===`).test(body) && !/provider|isAntigravity|\.ref\b/.test(body))
      out.push({ line: text.slice(0, m.index).split("\n").length, code: `${m[0]}${body}`.replace(/\s+/g, " ").slice(0, 80) });
  }
  return out;
}

/** Reviewed: each searches a list that holds one provider's models, or options whose pi ids are already full refs. */
const REVIEWED: Record<string, string> = {
  "server/claude-table.ts": "Claude Code's own table: Claude models only",
  "server/delegate.ts": "one worker backend's options: a pi model's id is its provider/id ref",
  "src/lib/delegate-form.ts": "one worker backend's options, as server/delegate.ts",
  "src/lib/decision-form.ts": "one worker backend's options, as server/delegate.ts",
  "src/lib/overseer-draft.ts": "one worker backend's options, as server/delegate.ts",
  "pi-config/extensions/mode/routing.ts": "one worker backend's options, as server/delegate.ts",
  "pi-config/extensions/claude-code/provider/index.ts": "Claude Code's provider registering its own models",
  "server/settings-proof/handoff-claude-code.test.helper.ts": "Claude Code's provider's own registered models (its index.ts above), picked as a worker's launch names one",
  "pi-config/extensions/model-levels/core.ts": "one provider's overlay, searched within that provider",
  "server/fireworks/list-file.ts": "the saved Fireworks list: Fireworks' models only",
  "src/components/VoiceCalibration.tsx": "voice models, not chat models",
  "src/components/VoiceModels.tsx": "voice models, not chat models",
  "src/lib/voice/format.ts": "voice models, not chat models",
  "server/settings-proof/bindings/voice.test.helper.ts": "voice models, not chat models",
  "src/lib/memory-ui.ts": "memory types, not models",
  "server/link-reach/carry.ts": "link destinations, not models",
  "server/projects/registry.ts": "project registry entries, not models",
};

function sources(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name.startsWith(".")) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) sources(p, out);
    else if (/\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name)) out.push(p);
  }
  return out;
}

test("the scan catches a bare-id lookup over a model list, on one line or several, and passes one by ref", () => {
  assert.equal(bareLookups("const m = (await listModels()).find((m) => m.id === id);").length, 1);
  assert.equal(bareLookups("modelList()?.some((x) => x.id === want)").length, 1);
  // The shape design/setup.ts had: the list a parameter, the comparison lower-cased, the call over several lines.
  assert.equal(bareLookups("const known =\n    listed.find((m) => m.ref.toLowerCase() === want) ??\n    designModelOrder(listed.filter((m) =>\n      m.id.toLowerCase() === want))[0];").length, 1);
  assert.equal(bareLookups("(await models.getAvailable()).find((m) => `${m.provider}/${m.id}` === ref)").length, 0);
  assert.equal(bareLookups("modelList()?.find((m) => m.ref === ref)").length, 0);
  assert.equal(bareLookups("available.filter((m) => !isAntigravityRef(m.ref) && m.id.toLowerCase() === n)").length, 0);
});

test("no Sova code looks a model up in a model list by its bare id, outside the reviewed one-provider lists", () => {
  const hits: string[] = [];
  const seen = new Set<string>();
  for (const root of ["server", "src", "shared", "pi-config/extensions"])
    for (const file of sources(join(REPO, root))) {
      const rel = file.slice(REPO.length + 1);
      const found = bareLookups(readFileSync(file, "utf8"));
      if (found.length && REVIEWED[rel]) seen.add(rel);
      else for (const f of found) hits.push(`${rel}:${f.line}: ${f.code}`);
    }
  assert.deepEqual(hits, [], "look a model up by its provider/id ref (ModelInfo.ref), never by id alone; Antigravity only by its explicit ref");
  assert.deepEqual(Object.keys(REVIEWED).filter((f) => !seen.has(f)), [], "a reviewed file no longer searches that way: drop its entry");
});
