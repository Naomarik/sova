// Settings → Models' model policy (`model-policy` store, <agent dir>/model-policy.json), one read point (rule R3, the
// template of read-point-session-titles.test.ts): each of its four lists' value in force comes from
// server/model-policy.ts modelPolicyInForce, read afresh at every call, and readModelPolicy (the server's reader, used by
// every declared place) answers through it. Generated per setting: save through the owner's writer (writeModelPolicy),
// read; save another, read; rewrite the file by hand, in place, keeping its time, size and inode, read. A cached answer
// anywhere on the path fails at the second save or the hand edit. Then what is stored and why: a missing, corrupt or
// non-JSON file falls back to the older helper settings file (inherited, from subagents/settings.json) whose bare lists
// become the subagent lists; another version, a non-object or a refused list reads as nothing off; old-shape files and
// canonicalized lists read as the owner parses them; custom files as the argument; and the old reader's algorithm
// against this one over generated primary/legacy files (zero differences). Then the scans over every form of import:
// only the owner opens model-policy.json (pi-config's two self-contained extension readers and the Create card's path
// are named with why), and every caller of the read point is a place a declaration names or a show-only module, each
// setting it reads through it being one it is a place of.
import { scratchAgentDir } from "../testing/scratch-agent-dir.ts";
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";
import { isAction, isSetting, placesOf, settingsList, STORES, type Setting, type Store } from "../../shared/settings";
import type { ModelPolicy } from "../../shared/protocol";
import { EMPTY_POLICY, modelAllowed, modelDenial, modelPolicyInForce, readModelPolicy, writeModelPolicy, type ModelPolicyInForce } from "../model-policy";
import { readsThrough, type Use } from "./read-point-picks.test.helper";
import { handEdit, importersOf, pairs, productSources, reachBeyond, setAt } from "./read-point.test.helper";

type Id = keyof ModelPolicyInForce;
const SETTINGS = settingsList().filter((d): d is Setting => isSetting(d) && d.store === "model-policy");
const IDS = ["models.providers-off", "models.models-off", "models.subagent-providers-off", "models.subagent-models-off"] as const;
const FIELD: Record<Id, keyof ModelPolicy> = {
  "models.providers-off": "disabledProviders",
  "models.models-off": "disabledModels",
  "models.subagent-providers-off": "subagentDisabledProviders",
  "models.subagent-models-off": "subagentDisabledModels",
};
const FILE = () => join(scratchAgentDir, "model-policy.json");
const LEGACY = () => join(scratchAgentDir, "subagents", "settings.json");
mkdirSync(join(scratchAgentDir, "subagents"), { recursive: true });
const LEGACY_POLICY = { version: 1, disabledProviders: ["legacy-provider"], disabledModels: ["legacy-provider/model"] };

const VALUES: Record<Id, string[][]> = {
  "models.providers-off": [["anthropic"], ["openai", "zai"]],
  "models.models-off": [["openai/gpt"], ["anthropic/claude", "openai/gpt"]],
  "models.subagent-providers-off": [["zai"], ["anthropic", "zai"]],
  "models.subagent-models-off": [["ollama/qwen3"], ["ollama/qwen3", "openai/gpt"]],
};

function save(field: keyof ModelPolicy, v: string[]): void {
  const wrote = writeModelPolicy({ ...EMPTY_POLICY, [field]: v });
  assert.ok(!("error" in wrote), `save ${field}: ${"error" in wrote ? wrote.error : ""}`);
}

/** Each way a setting is read: the read point and the owner's whole-policy reader. */
function reads(id: Id) {
  const p = modelPolicyInForce()[id];
  return {
    modelPolicyInForce: { value: p.value, why: p.why, stored: p.stored },
    readModelPolicy: readModelPolicy()[FIELD[id]],
  };
}
const all = (v: string[]) => ({ modelPolicyInForce: { value: v, why: "stored", stored: v }, readModelPolicy: v });

describe("the model policy's read point follows every write", () => {
  test("the store is the one the declarations name, its owner the read point's module, its settings those in FIELD", () => {
    assert.equal((STORES["model-policy"] as Store).owner, "server/model-policy.ts");
    assert.deepEqual(SETTINGS.map((d) => d.id).sort(), [...IDS].sort(), "a new model-policy setting needs its field in modelPolicyInForce and FIELD here");
  });

  for (const id of IDS)
    for (const [a, b] of pairs(VALUES[id]))
      test(`${id}: save ${JSON.stringify(a)}, save ${JSON.stringify(b)}, edit by hand back to ${JSON.stringify(a)}`, () => {
        rmSync(LEGACY(), { force: true });
        save(FIELD[id], a);
        assert.deepEqual(reads(id), all(a), "after the first save");
        save(FIELD[id], b);
        // Room for the hand edit: the owner writes indented JSON with tabs, the edit is compact.
        writeFileSync(FILE(), `${readFileSync(FILE(), "utf8")}${" ".repeat(128)}`);
        const edited = handEdit(FILE(), (doc) => setAt(withoutKey(doc, FIELD[id]), FIELD[id], a), () => reads(id));
        assert.deepEqual(edited.before, all(b), "after the second save");
        assert.deepEqual(edited.after, all(a), "after the hand edit");
      });

  test("the read point drives the pure checks: a model listed off is denied, and allowed after it is cleared", () => {
    rmSync(LEGACY(), { force: true });
    save("disabledProviders", ["anthropic"]);
    assert.equal(modelAllowed(readModelPolicy(), "anthropic/claude"), false);
    assert.match(modelDenial(readModelPolicy(), "anthropic/claude") ?? "", /Provider anthropic is turned off/);
    save("disabledProviders", []);
    assert.equal(modelAllowed(readModelPolicy(), "anthropic/claude"), true);
    writeModelPolicy({ ...EMPTY_POLICY, disabledProviders: ["zai"] });
    assert.equal(modelAllowed(readModelPolicy(), "anthropic/claude"), true, "the next read sees the new policy");
  });
});

/** A document without `key`, for a hand edit replacing one list. */
function withoutKey(doc: Record<string, unknown>, key: string): Record<string, unknown> {
  const { [key]: _drop, ...rest } = doc;
  return rest;
}

describe("the model policy's read point says what is stored and why", () => {
  test("missing or corrupt: the older helper file is inherited while the primary is missing or not JSON; otherwise the defaults", () => {
    const defaults = Object.fromEntries(IDS.map((id) => [id, { value: [], why: "default", stored: undefined }]));
    rmSync(FILE(), { force: true });
    rmSync(LEGACY(), { force: true });
    assert.deepEqual(modelPolicyInForce(), defaults);
    assert.deepEqual(readModelPolicy(), EMPTY_POLICY);
    writeFileSync(LEGACY(), JSON.stringify(LEGACY_POLICY));
    const inherited = {
      "models.providers-off": { value: [], why: "inherited", stored: undefined, from: "subagents/settings.json" },
      "models.models-off": { value: [], why: "inherited", stored: undefined, from: "subagents/settings.json" },
      "models.subagent-providers-off": { value: ["legacy-provider"], why: "inherited", stored: undefined, from: "subagents/settings.json" },
      "models.subagent-models-off": { value: ["legacy-provider/model"], why: "inherited", stored: undefined, from: "subagents/settings.json" },
    };
    assert.deepEqual(modelPolicyInForce(), inherited, "no primary: the legacy file is inherited");
    writeFileSync(FILE(), "{corrupt");
    assert.deepEqual(modelPolicyInForce(), inherited, "not JSON: the legacy file is inherited too");
    assert.deepEqual(readModelPolicy(), { disabledProviders: [], disabledModels: [], subagentDisabledProviders: ["legacy-provider"], subagentDisabledModels: ["legacy-provider/model"] });
    writeFileSync(LEGACY(), "not json");
    assert.deepEqual(modelPolicyInForce(), defaults, "legacy unusable too: the defaults");
  });

  test("another version, a non-object document or a refused list reads as nothing off and never falls back", () => {
    writeFileSync(LEGACY(), JSON.stringify(LEGACY_POLICY));
    for (const text of [JSON.stringify({ version: 2, disabledProviders: ["x"] }), "null", "[]", '"x"', "3"]) {
      writeFileSync(FILE(), text);
      for (const id of IDS) assert.deepEqual(modelPolicyInForce()[id], { value: [], why: "default", stored: undefined }, `${id}: ${text}`);
      assert.deepEqual(readModelPolicy(), EMPTY_POLICY, text);
    }
    writeFileSync(FILE(), JSON.stringify({ version: 1, disabledProviders: "nope", subagentDisabledModels: [] }));
    for (const id of IDS) assert.deepEqual(modelPolicyInForce()[id], { value: [], why: "default", stored: undefined }, `a refused list is not stored: ${id}`);
    assert.deepEqual(readModelPolicy(), EMPTY_POLICY);
    writeFileSync(FILE(), JSON.stringify({ version: 1, disabledProviders: "nope", subagentDisabledProviders: ["x"] }));
    for (const id of IDS) assert.deepEqual(modelPolicyInForce()[id], { value: [], why: "default", stored: undefined }, `the owner discarded the whole file: ${id}`);
    assert.deepEqual(readModelPolicy(), EMPTY_POLICY);
  });

  test("an old-shape file's bare lists become the subagent lists; a unified file's lists are canonicalized", () => {
    rmSync(LEGACY(), { force: true });
    writeFileSync(FILE(), JSON.stringify({ version: 1, disabledProviders: ["ZAI", "zai", " anthropic "], disabledModels: ["OpenAI/GPT"] }));
    const old = modelPolicyInForce();
    assert.deepEqual(old["models.providers-off"], { value: [], why: "default", stored: undefined }, "an old-shape bare list is not a stored global list");
    assert.deepEqual(old["models.models-off"], { value: [], why: "default", stored: undefined });
    assert.deepEqual(old["models.subagent-providers-off"], { value: ["anthropic", "zai"], why: "stored", stored: ["anthropic", "zai"] });
    assert.deepEqual(old["models.subagent-models-off"], { value: ["openai/gpt"], why: "stored", stored: ["openai/gpt"] });
    assert.deepEqual(readModelPolicy(), { disabledProviders: [], disabledModels: [], subagentDisabledProviders: ["anthropic", "zai"], subagentDisabledModels: ["openai/gpt"] });
    writeFileSync(
      FILE(),
      JSON.stringify({
        version: 1,
        disabledProviders: ["ZAI", " zai ", "Anthropic"],
        disabledModels: ["OpenAI/GPT", "openai/gpt"],
        subagentDisabledProviders: ["OpenAI"],
        subagentDisabledModels: ["ZAI/M"],
      }),
    );
    const unified = modelPolicyInForce();
    assert.deepEqual(unified["models.providers-off"], { value: ["anthropic", "zai"], why: "stored", stored: ["anthropic", "zai"] });
    assert.deepEqual(unified["models.models-off"], { value: ["openai/gpt"], why: "stored", stored: ["openai/gpt"] });
    assert.deepEqual(unified["models.subagent-providers-off"], { value: ["openai"], why: "stored", stored: ["openai"] });
    assert.deepEqual(unified["models.subagent-models-off"], { value: ["zai/m"], why: "stored", stored: ["zai/m"] });
    assert.deepEqual(readModelPolicy(), { disabledProviders: ["anthropic", "zai"], disabledModels: ["openai/gpt"], subagentDisabledProviders: ["openai"], subagentDisabledModels: ["zai/m"] });
    // Lists absent in a unified file are the defaults; present empty lists are stored empties.
    writeFileSync(FILE(), JSON.stringify({ version: 1, subagentDisabledModels: [] }));
    assert.deepEqual(modelPolicyInForce()["models.providers-off"], { value: [], why: "default", stored: undefined });
    assert.deepEqual(modelPolicyInForce()["models.subagent-models-off"], { value: [], why: "stored", stored: [] });
  });

  test("the read point takes its files as arguments and reads them afresh", () => {
    const other = join(scratchAgentDir, "model-policy-other.json");
    const otherLegacy = join(scratchAgentDir, "subagents", "other-settings.json");
    rmSync(other, { force: true });
    writeFileSync(otherLegacy, JSON.stringify({ version: 1, subagentDisabledProviders: ["zeta"] }));
    assert.deepEqual(modelPolicyInForce(other, otherLegacy)["models.subagent-providers-off"].value, ["zeta"], "missing primary: the given legacy file");
    writeFileSync(other, JSON.stringify({ version: 1, disabledModels: ["a/b"], subagentDisabledModels: [] }));
    assert.deepEqual(modelPolicyInForce(other, otherLegacy)["models.models-off"].value, ["a/b"]);
    assert.equal(modelPolicyInForce(other, otherLegacy)["models.subagent-providers-off"].why, "default", "a present primary ignores the legacy file");
    rmSync(FILE(), { force: true });
    rmSync(LEGACY(), { force: true });
    assert.equal(modelPolicyInForce()["models.models-off"].why, "default", "another file's policy is its own");
  });

  test("matches the old reader over generated primary and legacy files (behaviour unchanged)", () => {
    const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
    const clean = (value: unknown, kind: "provider" | "model") => {
      if (value === undefined) return [];
      if (!Array.isArray(value)) return null;
      const out: string[] = [];
      for (const entry of value) {
        if (typeof entry !== "string") return null;
        const v = entry.trim().toLowerCase();
        if (!v) continue;
        if (kind === "provider" ? v.includes("/") : !v.includes("/")) return null;
        if (!out.includes(v)) out.push(v);
      }
      if (out.length > 200) return null;
      return out.sort();
    };
    const oldParse = (data: Record<string, unknown>): ModelPolicy => {
      if (data.version !== 1) return EMPTY_POLICY;
      const unified = "subagentDisabledProviders" in data || "subagentDisabledModels" in data;
      const providers = clean(data.disabledProviders, "provider");
      const models = clean(data.disabledModels, "model");
      const subProviders = clean(data.subagentDisabledProviders, "provider");
      const subModels = clean(data.subagentDisabledModels, "model");
      if (!providers || !models || !subProviders || !subModels) return EMPTY_POLICY;
      return unified ? { disabledProviders: providers, disabledModels: models, subagentDisabledProviders: subProviders, subagentDisabledModels: subModels } : { ...EMPTY_POLICY, subagentDisabledProviders: providers, subagentDisabledModels: models };
    };
    const oldReadFile = (file: string): ModelPolicy | null => {
      try {
        const data: unknown = JSON.parse(readFileSync(file, "utf8"));
        return isObj(data) ? oldParse(data) : EMPTY_POLICY;
      } catch {
        return null;
      }
    };
    const oldRead = () => oldReadFile(FILE()) ?? oldReadFile(LEGACY()) ?? EMPTY_POLICY;
    const primaries: (string | undefined)[] = [
      undefined,
      "{corrupt",
      "{}",
      "null",
      "[]",
      "3",
      JSON.stringify({ version: 2, disabledProviders: ["x"] }),
      JSON.stringify({ version: 1, disabledProviders: ["ZAI", "ai"], disabledModels: ["a/b"] }),
      JSON.stringify({ version: 1, disabledProviders: "nope", subagentDisabledModels: [] }),
      JSON.stringify({ version: 1, subagentDisabledModels: ["a/b"] }),
      JSON.stringify({ version: 1, disabledProviders: ["x"], disabledModels: ["a/b"], subagentDisabledProviders: ["y"], subagentDisabledModels: ["c/d"] }),
      JSON.stringify({ version: 1, disabledProviders: [1], subagentDisabledModels: [] }),
      JSON.stringify({ version: 1, disabledProviders: ["bad/slash"], subagentDisabledModels: [] }),
    ];
    const legacies: (string | undefined)[] = [
      undefined,
      "not json",
      JSON.stringify({ version: 1, disabledProviders: ["L"], disabledModels: ["l/m"] }),
      JSON.stringify({ version: 1, disabledProviders: ["l"], disabledModels: ["l/m"], subagentDisabledProviders: ["s"], subagentDisabledModels: ["s/m"] }),
      JSON.stringify({ version: 1, disabledProviders: "bad" }),
    ];
    let combos = 0;
    for (const primary of primaries)
      for (const legacy of legacies) {
        if (primary === undefined) rmSync(FILE(), { force: true });
        else writeFileSync(FILE(), primary);
        if (legacy === undefined) rmSync(LEGACY(), { force: true });
        else writeFileSync(LEGACY(), legacy);
        const want = oldRead();
        assert.deepEqual(readModelPolicy(), want, `readModelPolicy over ${primary} / ${legacy}`);
        const point = modelPolicyInForce();
        for (const id of IDS) assert.deepEqual(point[id].value, want[FIELD[id]], `${id} over ${primary} / ${legacy}`);
        combos++;
      }
    assert.ok(combos >= 50, `compared ${combos} files`);
  });
});

describe("one reader in the owner: readModelPolicy goes through the read point (desk S1)", () => {
  test("readModelPolicy answers through modelPolicyInForce, seeing a file changed behind it afresh", () => {
    rmSync(LEGACY(), { force: true });
    const a = { version: 1, disabledProviders: ["anthropic"], disabledModels: ["anthropic/claude"], subagentDisabledProviders: ["zai"], subagentDisabledModels: ["zai/glm-5.3"] };
    writeFileSync(FILE(), JSON.stringify(a));
    for (const id of IDS) assert.deepEqual(readModelPolicy()[FIELD[id]], modelPolicyInForce()[id].value, `${FIELD[id]} answers the read point's value in force`);
    assert.deepEqual(readModelPolicy(), { disabledProviders: a.disabledProviders, disabledModels: a.disabledModels, subagentDisabledProviders: a.subagentDisabledProviders, subagentDisabledModels: a.subagentDisabledModels });
    writeFileSync(FILE(), JSON.stringify({ ...a, disabledProviders: ["openai"] }));
    assert.deepEqual(readModelPolicy().disabledProviders, ["openai"], "a later write is seen at the next readModelPolicy()");
    // Divergent: the stored file names a subagent provider list the read point refuses as stored, so nothing is off.
    writeFileSync(FILE(), JSON.stringify({ version: 1, disabledProviders: "nope", subagentDisabledProviders: ["zai"] }));
    assert.deepEqual(JSON.parse(readFileSync(FILE(), "utf8")), { version: 1, disabledProviders: "nope", subagentDisabledProviders: ["zai"] }, "the stored document names zai");
    assert.deepEqual(readModelPolicy(), EMPTY_POLICY, "readModelPolicy answers the read point's default, not the refused stored list");
    // Divergent: the primary file is missing and the old helpers file is inherited (value in force, nothing stored).
    rmSync(FILE(), { force: true });
    writeFileSync(LEGACY(), JSON.stringify(LEGACY_POLICY));
    assert.equal(modelPolicyInForce()["models.subagent-providers-off"].stored, undefined);
    assert.equal(modelPolicyInForce()["models.subagent-providers-off"].why, "inherited");
    assert.deepEqual(readModelPolicy().subagentDisabledProviders, ["legacy-provider"], "readModelPolicy answers the inherited value in force");
  });
});

// ── The scan ────────────────────────────────────────────────────────────────

const OWNER = "server/model-policy.ts";
const OWNER_MODULE = "server/model-policy";
/** The read point and the owner's whole-policy reader (through which every server consumer answers). */
const READ_POINT = ["modelPolicyInForce", "readModelPolicy"];
/** What any module may take from the owner beside the read point: types and pure checks over a policy value. */
const ANY = ["ModelPolicyInForce", "EMPTY_POLICY", "parseModelPolicy", "modelAllowed", "modelDenial"];
/** Modules that may take more from the owner, the names, and why. */
const PER: Record<string, { names: string[]; why: string }> = {
  "server/app.ts": { names: ["writeModelPolicy"], why: "the row's own PUT /api/settings/models" },
  "server/sova-settings.ts": { names: ["writeModelPolicy"], why: "a Create chat's settings card saves through the row's writer" },
  "server/merge-queue/models.ts": { names: ["*"], why: "dynamically imports modelDenial and readModelPolicy when it checks a model, so the import scanner sees the whole module" },
};
/** Product modules that name model-policy.json outside the owner, and why none of them opens Sova's policy behind the read point. */
const NAMES_FILE: Record<string, string> = {
  "pi-config/extensions/model-policy/policy.ts": "pi-config stays self-contained: the TUI enforcement extension reads the contract file with its own mtime-cached reader; receiver-model-policy proves it",
  "pi-config/extensions/subagents/policy.ts": "pi-config stays self-contained: worker spawning reads the contract file with its own mtime-cached reader; receiver-subagents-index proves it",
  "server/sova-settings.ts": "names the file for the Create chat card; the card reads through the owner's reader and saves through its writer",
  "shared/protocol.ts": "the wire type's doc line names the path",
  "shared/settings/models.ts": "the screen's declarations, in their header",
  "shared/settings/stores.ts": "the store's declaration",
  "server/sync/docs.ts": "the mesh's document list names the synced file and its key path; it never opens the policy (server/sync reads through the owner)",
  "src/lib/model-policy.ts": "the Models screen's pure policy helpers and copy name the path; the browser never opens the policy",
  "pi-config/extensions/model-policy/index.ts": "the extension's header comment names the contract path; its reader is policy.ts",
};
/** Callers that only show or save the policy, and why. */
const SHOW_ONLY: Record<string, { shows: "all"; why: string }> = {
  "server/sova-settings.ts": { shows: "all", why: "a Create chat's settings card reads the policy and saves through the row's writer" },
  "server/app.ts": { shows: "all", why: "the row's own GET/PUT /api/settings/models (all four lists) and the composition root's policy source for Delegate" },
};
/** A caller whose read the scanner over-counts, and the settings it really reads (each still checked as a place). */
const READS_ONLY: Record<string, { reads: Id[]; why: string }> = {
  "server/provider-keys.ts": { reads: ["models.providers-off"], why: "reads only disabledProviders (a provider's row), as providers-off's accounts follower declares" },
  "server/merge-queue/models.ts": { reads: ["models.providers-off", "models.models-off"], why: "its dynamic import reads as the whole module; it calls modelDenial and readModelPolicy, the global lists only" },
};

const sources = productSources();
const declared = settingsList().filter((d) => (isSetting(d) || isAction(d)) && d.store === "model-policy");
const named = new Set(declared.flatMap((d) => placesOf(d).flatMap((p) => p.by ?? [])));
const callers = () => importersOf(sources, OWNER_MODULE, READ_POINT).filter((m) => m !== OWNER);
/** Every read of the read point: the point by id (whole, all four); readModelPolicy's whole policy is the global lists it serves. */
const READERS: Record<string, (use: Use) => readonly Id[]> = {
  modelPolicyInForce: (u) => ("whole" in u ? [...IDS] : IDS.filter((id) => id === u.field).length ? IDS.filter((id) => id === u.field) : [...IDS]),
  readModelPolicy: () => ["models.providers-off", "models.models-off"],
};

describe("the model policy has one read point", () => {
  test("only the owner reaches the owner's readers or opens model-policy.json", () => {
    assert.deepEqual(reachBeyond(sources, OWNER, { readPoint: READ_POINT, any: ANY, per: PER }), [], "read the model policy through server/model-policy.ts modelPolicyInForce or readModelPolicy");
    for (const m of Object.keys(PER)) assert.ok(sources.find((f) => f.path === m)?.found.some((i) => i.from === OWNER_MODULE), `${m} still imports the owner`);
    const name = /["'`](?:[^"'`\n]*\/)?model-policy\.json["'`]/;
    const naming = sources.filter((f) => f.path !== OWNER && name.test(f.text)).map((f) => f.path);
    assert.deepEqual(naming.filter((m) => !NAMES_FILE[m]), [], "only the owner opens model-policy.json");
    for (const m of Object.keys(NAMES_FILE)) assert.ok(naming.includes(m), `${m} still names the file`);
    assert.ok(name.test(sources.find((f) => f.path === OWNER)!.text), "the file scan finds the owner's own read");
  });

  test("every caller of the read point is a place a declaration names, or a show-only module", () => {
    const found = callers();
    assert.deepEqual(found.filter((m) => !named.has(m) && !SHOW_ONLY[m]), [], "a module that follows the model policy is one of its places: add it to the follower's by");
    for (const m of [
      "server/app.ts",
      "server/chat-manager.ts",
      "server/decide-runtime.ts",
      "server/default-start.ts",
      "server/design/batch.ts",
      "server/design/coordinator.ts",
      "server/design/describe.ts",
      "server/design/setup.ts",
      "server/memory/chat.ts",
      "server/merge-queue/models.ts",
      "server/overseer.ts",
      "server/playbook-runs/env.ts",
      "server/project-assistant-ready.ts",
      "server/provider-keys.ts",
      "server/session-profile-routes.ts",
      "server/sessions-configure.ts",
      "server/sova-settings.ts",
    ])
      assert.ok(found.includes(m), `${m} calls the read point`);
  });

  test("each setting a caller reads through the read point is one it is a place of, or one it only shows", () => {
    const stray = callers().flatMap((m) => {
      const shows = SHOW_ONLY[m]?.shows;
      const src = sources.find((f) => f.path === m)!;
      const taken = src.found.filter((i) => i.from === OWNER_MODULE).flatMap((i) => i.names);
      const read = readsThrough(src.text, READERS, taken);
      const only = READS_ONLY[m];
      if (only) assert.ok(only.reads.every((id) => read.includes(id)), `${m}: its listed reads are among the scan's (${read.join(", ")})`);
      const ids = only ? only.reads : read;
      return ids
        .filter((id) => shows !== "all" && !placesOf(SETTINGS.find((d) => d.id === id)!).some((p) => p.by?.includes(m)))
        .map((id) => `${m}: ${id}`);
    });
    assert.deepEqual(stray, [], "a module that reads the model policy is one of its places");
  });
});
