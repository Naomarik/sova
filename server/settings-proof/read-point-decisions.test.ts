// Settings → Decisions' file, one read point (rule R3, the template of server/settings-proof/read-point-align.test.ts):
// each of its settings' value in force comes from server/decide-settings.ts decisionsInForce, and readDecisionSettings
// is that same read in the file's shape, which the row's GET and every check call. Generated from the declarations
// (every setting kept in the `decisions` store, every ordered pair of its values): save A through the owner's writer,
// read; save B, read; rewrite the file by hand, in place, keeping its time, size and inode, read. Each step reads the
// read point (decisionsInForce), the read in the file's shape (readDecisionSettings), the row's GET (decisionsInfo)
// and the decisions runtime every check is handed (createDecisionRuntime().settings, decide-runtime.ts
// decisionSettings): an answer cached anywhere on that path, even one keyed on the file's stat, fails at the second
// save or the hand edit. Then what is stored, in force and why, and a scan over every form of import: only the owner
// opens the file, and only a place a declaration names, the row's GET, a show-only card or a module that hands the
// read to declared places calls the read point; each key a caller picks off the read is a place of the setting kept
// there. This replaces the store's rows in server/settings-readers.test.ts (READ_POINTS there).
import "../testing/scratch-agent-dir.ts";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { dirname, join, normalize, relative } from "node:path";
import { describe, test } from "node:test";
import { isSetting, placesOf, settingsList, STORES, valueAt, type Setting, type Store } from "../../shared/settings";
import { RECONCILE_DEFAULT } from "../../shared/decisions";
import type { DecisionSettings } from "../../shared/protocol";
import { importsOf } from "./imports.test.helper";
import { decisionsFile, decisionsInForce, parseDecisionSettings, readDecisionSettings, writeDecisionSettings, type DecisionsInForce } from "../decide-settings";
import { createDecisionRuntime } from "../decide-runtime";
import { decisionsInfo } from "../decide-routes";

type Id = keyof DecisionsInForce;
const SETTINGS = settingsList().filter((d): d is Setting => isSetting(d) && d.store === "decisions");
/** Each setting's key in the file, and how a reader of the file's shape picks its value in force. */
const PICK: Record<Id, (s: DecisionSettings) => unknown> = {
  "decisions.jev": (s) => s.jev.enabled,
  "decisions.fallback": (s) => s.fallback,
  "decisions.attention": (s) => s.features.attention,
  "decisions.reconcile": (s) => s.features.reconcile ?? RECONCILE_DEFAULT,
  "decisions.message-labels": (s) => s.features.messageLabels === true,
  "decisions.never-send-tui": (s) => s.neverSendTui,
  "decisions.exclusions": (s) => s.exclusions,
};
const KEY = Object.fromEntries(SETTINGS.map((d) => [d.id, d.key])) as Record<Id, string>;

/** The values a setting can hold: a switch's two, the samples of a model or a list. */
const SAMPLES: Partial<Record<Id, unknown[]>> = {
  "decisions.fallback": [null, { backend: "pi", model: "prov/m", effort: "off" }, { backend: "claude-code", model: "claude-sonnet-4-5", effort: "low" }],
  "decisions.exclusions": [[], ["/a"], ["~/b", "/c"]],
};
const valuesOf = (d: Setting): unknown[] => (d.kind === "switch" ? [false, true] : (SAMPLES[d.id as Id] ?? []));
const pairs = (vs: unknown[]) => vs.flatMap((a) => vs.filter((b) => JSON.stringify(a) !== JSON.stringify(b)).map((b) => [a, b] as const));

/** A dotted path set in a copy of a document. */
function setAt(doc: Record<string, unknown>, key: string, v: unknown): Record<string, unknown> {
  const out = structuredClone(doc);
  const parts = key.split(".");
  let at = out;
  for (const p of parts.slice(0, -1)) at = (at[p] ??= {}) as Record<string, unknown>;
  at[parts.at(-1)!] = v;
  return out;
}

/** The owner's writer, after its strict parse, with one setting changed from what the row reads now. */
function save(id: Id, v: unknown): void {
  const parsed = parseDecisionSettings(setAt(readDecisionSettings() as unknown as Record<string, unknown>, KEY[id], v));
  assert.ok(!("error" in parsed), JSON.stringify(parsed));
  writeDecisionSettings(parsed);
}

const runtime = createDecisionRuntime({ key: () => null, callsFile: null, log: () => {} });
/** Each way the value is read: the read point, the file's shape, the row's GET and the runtime the checks are handed. */
function reads(id: Id): Record<string, unknown> {
  return {
    decisionsInForce: decisionsInForce()[id].value,
    readDecisionSettings: PICK[id](readDecisionSettings()),
    "GET /api/settings/decisions": PICK[id](decisionsInfo(runtime).settings),
    "the checks' runtime": PICK[id](runtime.settings()),
  };
}
const all = (v: unknown) => ({ decisionsInForce: v, readDecisionSettings: v, "GET /api/settings/decisions": v, "the checks' runtime": v });

/** A whole second, so a time set on the file reads back exactly. */
const STILL = 1_700_000_000;
const stamp = (file: string) => {
  const s = statSync(file);
  return { mtimeMs: s.mtimeMs, size: s.size, ino: s.ino };
};
/**
 * By hand: the same file rewritten in place, so that nothing a stat shows changes: the same inode, the same byte
 * length (compact JSON padded with spaces; the owner's indentation and a long field the step doesn't read free the
 * room) and the same time, set back. A
 * reader that caches on the file's time, size or inode misses it.
 */
function handEdit(key: string, v: unknown): void {
  const file = decisionsFile();
  const before = stamp(file);
  const doc = JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>;
  let text = JSON.stringify(setAt(doc, key, v));
  // Too long: the room field (the one this step doesn't read) gives its room back, at its shortest.
  if (text.length > before.size) text = JSON.stringify(setAt(setAt(doc, key === "exclusions" ? "fallback" : "exclusions", key === "exclusions" ? null : []), key, v));
  assert.ok(text.length <= before.size, `the hand edit fits the file's ${before.size} bytes: ${text}`);
  writeFileSync(file, text.padEnd(before.size, " "));
  utimesSync(file, STILL, STILL);
  assert.deepEqual(stamp(file), before, "the hand edit leaves the file's time, size and inode as they were");
}

describe("decisions' read point follows every write", () => {
  test("the store is the one the declarations name, its owner the read point's module", () => {
    assert.equal((STORES.decisions as Store).owner, "server/decide-settings.ts");
    assert.deepEqual(SETTINGS.map((d) => d.id).sort(), Object.keys(PICK).sort(), "a new decisions setting needs its field in decisionsInForce and PICK here");
    for (const d of SETTINGS) assert.ok(valuesOf(d).length >= 2, `${d.id}: two values to save`);
  });

  for (const d of SETTINGS)
    for (const [a, b] of pairs(valuesOf(d)))
      test(`${d.id}: save ${JSON.stringify(a)}, save ${JSON.stringify(b)}, edit by hand back to ${JSON.stringify(a)}`, () => {
        const id = d.id as Id;
        // Another field long, so the hand edit back to a longer value still fits the file's length.
        if (id === "decisions.exclusions") save("decisions.fallback", { backend: "claude-code", model: "claude-sonnet-4-5-room-for-the-hand-edit", effort: "low" });
        else save("decisions.exclusions", ["~/room/for/the/hand/edit/to/fit/in", "~/and/some/more/room/for/it"]);
        save(id, a);
        assert.deepEqual(reads(id), all(a), "after the first save");
        save(id, b);
        utimesSync(decisionsFile(), STILL, STILL);
        assert.deepEqual(reads(id), all(b), "after the second save");
        handEdit(KEY[id], a);
        assert.deepEqual(reads(id), all(a), "after the hand edit");
        assert.equal(decisionsInForce()[id].why, "stored");
      });
});

describe("decisions' read point says what is stored, what is in force and why", () => {
  test("a field that holds nothing is its default, the rest stored; another version is all defaults", () => {
    writeFileSync(decisionsFile(), JSON.stringify({ version: 1, jev: { enabled: false }, fallback: { backend: "pi", model: "m", effort: "nope" }, features: { attention: "yes", tags: true }, exclusions: ["/a"], neverSendTui: true }));
    const r = decisionsInForce();
    assert.deepEqual(r["decisions.jev"], { value: false, why: "stored", stored: false });
    assert.deepEqual(r["decisions.fallback"], { value: null, why: "default", stored: undefined }, "a choice the delegate's parse refuses holds nothing");
    assert.deepEqual(r["decisions.attention"], { value: false, why: "default", stored: undefined });
    assert.deepEqual(r["decisions.reconcile"], { value: RECONCILE_DEFAULT, why: "default", stored: undefined });
    assert.deepEqual(r["decisions.exclusions"], { value: ["/a"], why: "stored", stored: ["/a"] });
    assert.deepEqual(r["decisions.never-send-tui"], { value: true, why: "stored", stored: true });
    const shape = readDecisionSettings();
    assert.equal(shape.features.tags, true, "the retired tags switch is kept as stored, so the row's save writes it back");
    assert.ok(!("reconcile" in shape.features) && !("messageLabels" in shape.features), "a switch not stored stays absent from the file's shape");
    writeFileSync(decisionsFile(), JSON.stringify({ version: 2, jev: { enabled: false }, neverSendTui: true }));
    for (const d of SETTINGS) assert.equal(decisionsInForce()[d.id as Id].why, "default", d.id);
    writeFileSync(decisionsFile(), "not json");
    for (const d of SETTINGS) assert.deepEqual(decisionsInForce()[d.id as Id], { value: d.default, why: "default", stored: undefined }, d.id);
  });
});

// ── The scan ────────────────────────────────────────────────────────────────

const ROOT = join(import.meta.dirname, "..", "..");
const OWNER = "server/decide-settings.ts";
const OWNER_MODULE = "server/decide-settings";
const RUNTIME_MODULE = "server/decide-runtime";
/** The read point's functions, and the runtime's hand-on of the same read. */
const READ_POINT = ["decisionsInForce", "readDecisionSettings"];
const RUNTIME_READ = ["decisionSettings"];
/** What any module may take from the owner beside the read point: rules over a settings value it was given, and types. */
const PURE = ["maySend", "isExcluded", "terminalSession", "DecisionFeature", "DecisionsInForce", "MAX_EXCLUSIONS", "decisionDefaults", "decisionSuggestions", "onDecisionSettingsWritten"];
/** Modules that may take more from the owner, the names, and why. */
const OWNER_ALLOWED: Record<string, { names: string[]; why: string }> = {
  "server/decide-routes.ts": { names: ["decisionsFile", "parseDecisionSettings", "writeDecisionSettings"], why: "the row's own PUT, and the file's path for its footnote" },
  "server/sova-settings.ts": { names: ["decisionsFile", "parseDecisionSettings"], why: "a Create chat's settings card names the file and checks a body before the row's PUT saves it" },
};
/** Product modules that name the file outside the owner, and why none of them reads a value from it. */
const NAMES_FILE: Record<string, string> = {
  "server/decide-availability.ts": "hashes the file's bytes to hear a change to who can answer, never parses a value",
  "server/sessions-index.ts": "stats the file to hear another process's write and build the rows again, never reads it",
  "shared/settings/stores.ts": "the store's declaration",
  "shared/settings/decisions.ts": "the screen's declarations, in their header",
};
/** Callers that only show or save the settings, and why. */
const SHOW_ONLY: Record<string, string> = {
  "server/decide-routes.ts": "the row's own GET and PUT (a changed fallback is compared with the stored one)",
  "server/sova-settings.ts": "a Create chat's settings card reads and writes the file as the screen does",
};
/** Callers that hand the read on, the declared places they hand it to, and why. */
const HAND_ON: Record<string, { to: string[]; why: string }> = {
  "server/app.ts": { to: ["server/align-triage.ts", "server/worker-checks.ts"], why: "the composition root hands decisionSettings to an alignment card's triage and a worker's checks" },
  "server/attention-signals-wiring.ts": { to: ["server/attention-signals.ts", "server/merge-followup.ts"], why: "hands decisionSettings to the attention signals and merge follow-ups" },
  "server/message-labeller-wiring.ts": { to: ["server/message-labeller.ts"], why: "hands decisionSettings to the message labeller" },
};

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (name === "node_modules" || name.startsWith(".")) return [];
    return statSync(p).isDirectory() ? files(p) : /\.tsx?$/.test(name) && !/\.test\.|test\.helper|\.fixture\./.test(name) ? [p] : [];
  });
}
/** Each product module's text and imports: the repo path each names (no extension) and the names it takes. */
const sources = ["server", "src", "shared", "pi-config/extensions"]
  .flatMap((d) => files(join(ROOT, d)))
  .map((p) => {
    const path = relative(ROOT, p);
    const text = readFileSync(p, "utf8");
    const from = (spec: string) => (spec.startsWith(".") ? normalize(join(dirname(path), spec)) : spec).replace(/\.tsx?$/, "");
    return { path, text, found: importsOf(text).map((i) => ({ from: from(i.spec), names: i.names })) };
  });
const importersOf = (module: string, names: string[]) =>
  sources.filter((f) => f.found.some((i) => i.from === module && i.names.some((n) => n === "*" || names.includes(n)))).map((f) => f.path).sort();
/** Every module that calls the read point, directly or through the runtime's hand-on. */
const callers = () => [...new Set([...importersOf(OWNER_MODULE, READ_POINT), ...importersOf(RUNTIME_MODULE, RUNTIME_READ)])].filter((m) => m !== OWNER).sort();
const named = new Set(SETTINGS.flatMap((d) => placesOf(d).flatMap((p) => p.by ?? [])));

/**
 * The keys a module picks off a read of the file's shape: `.features.attention`, `.neverSendTui` and the like after
 * a call or a value, `{ features, exclusions } = readDecisionSettings()` (and through the runtime), and a read
 * point's answer by id (`["decisions.jev"]`). A destructured `features` picks every key under it.
 */
function picks(text: string): Id[] {
  const out = new Set<Id>();
  for (const d of SETTINGS) {
    const id = d.id as Id;
    const key = KEY[id];
    if (new RegExp(`\\.${key.replace(/\./g, "\\.")}\\b`).test(text)) out.add(id);
    if (text.includes(`["${id}"]`)) out.add(id);
  }
  for (const m of text.matchAll(/\{([^{}]*)\}\s*=\s*(?:await\s+)?(?:\w+\.)?(?:readDecisionSettings|decisionSettings|decisionsInForce)\(/g))
    for (const name of m[1]!.split(",").map((s) => s.trim().split(/\s*:\s*/)[0]!))
      for (const d of SETTINGS) if (KEY[d.id as Id] === name || KEY[d.id as Id].startsWith(`${name}.`)) out.add(d.id as Id);
  return [...out].sort();
}

describe("decisions has one read point", () => {
  test("only the owner reaches the owner's readers and its file; every other name taken is a rule over a value given", () => {
    const reach = sources
      .filter((f) => f.path !== OWNER)
      .flatMap((f) =>
        f.found
          .filter((i) => i.from === OWNER_MODULE)
          .flatMap((i) => i.names.filter((n) => !READ_POINT.includes(n) && !PURE.includes(n) && !OWNER_ALLOWED[f.path]?.names.includes(n)).map((n) => `${f.path}: ${n}`)),
      );
    assert.deepEqual(reach, [], "read Settings → Decisions' file through server/decide-settings.ts decisionsInForce or readDecisionSettings");
    for (const m of Object.keys(OWNER_ALLOWED)) assert.ok(sources.find((f) => f.path === m)?.found.some((i) => i.from === OWNER_MODULE), `${m} still imports the owner`);
    const naming = sources.filter((f) => f.path !== OWNER && /["'`/]decisions\.json["'`]/.test(f.text)).map((f) => f.path);
    assert.deepEqual(naming.filter((m) => !NAMES_FILE[m]), [], "only the owner opens decisions.json");
    for (const m of Object.keys(NAMES_FILE)) assert.ok(naming.includes(m), `${m} still names the file`);
  });

  test("every caller of the read point is a place a declaration names, the row's read, show-only, or hands it to declared places", () => {
    const found = callers();
    assert.deepEqual(found.filter((m) => !named.has(m) && !SHOW_ONLY[m] && !HAND_ON[m]), [], "a module that follows a decisions setting is one of its places: add it to the follower's by");
    for (const [m, { to }] of Object.entries(HAND_ON)) {
      assert.ok(found.includes(m), `${m} still hands the read on`);
      for (const t of to) assert.ok(named.has(t), `${m} hands it to ${t}, which no decisions setting names`);
    }
    // The scan finds what it should: a direct call, a namespace of a dynamic import, and the show-only modules.
    for (const m of ["server/decide-runtime.ts", "server/reconcile.ts", "server/message-labels.ts", ...Object.keys(SHOW_ONLY)]) assert.ok(found.includes(m), `${m} calls the read point`);
  });

  test("each key a caller picks off the read is a place of the setting kept there", () => {
    const stray = callers()
      .filter((m) => !SHOW_ONLY[m])
      .flatMap((m) => picks(sources.find((f) => f.path === m)!.text).filter((id) => !placesOf(SETTINGS.find((d) => d.id === id)!).some((p) => p.by?.includes(m))).map((id) => `${m}: ${id}`));
    assert.deepEqual(stray, [], "a module that reads a decisions setting is one of that setting's places");
  });

  test("the pick scan sees each form", () => {
    assert.deepEqual(picks("if (readDecisionSettings().features.messageLabels) x();"), ["decisions.message-labels"]);
    assert.deepEqual(picks("const { features, neverSendTui } = readDecisionSettings();"), ["decisions.attention", "decisions.message-labels", "decisions.never-send-tui", "decisions.reconcile"]);
    assert.deepEqual(picks("const { exclusions: ex } = rt.decisionSettings();"), ["decisions.exclusions"]);
    assert.deepEqual(picks('const j = decisionsInForce()["decisions.jev"].value;'), ["decisions.jev"]);
    assert.deepEqual(picks("const s = readDecisionSettings(); return s.jev.enabled;"), ["decisions.jev"]);
    assert.equal(valueAt({ jev: { enabled: true } }, KEY["decisions.jev"]), true, "the keys are the file's paths");
  });
});
