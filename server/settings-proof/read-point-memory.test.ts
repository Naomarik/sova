// Settings → Memory's file, one read point (rule R3, the template of server/settings-proof/read-point-align.test.ts):
// each of its settings' value in force comes from server/memory/settings.ts memoryInForce, and loadMemorySettings is
// that same read in the file's shape; choiceOf, defaultMemoryChoice, overseerMemoryOf and the row's GET
// (memorySettingsInfo) answer through it. Generated from the declarations (every setting kept in the `memory` store,
// every ordered pair of its values): save A through the owner's writer, read; save B, read; rewrite the file by hand,
// in place, keeping its time, size and inode, read. Each step reads the read point, the file's shape, the row's GET,
// what each summary reads (server/memory/chat.ts summarySettings), and for a size or the type a chat's choice, a new
// chat's default and an overseer's memory: an answer cached anywhere on those paths, even one keyed on the file's
// stat, fails at the second save or the hand edit. Then what is stored, in force and why (an older file's size beside
// its default type), and a scan over every form of import: only the owner opens the file, and only a place a
// declaration names, the row's GET or a show-only module calls the read point. This replaces the store's rows in
// server/settings-readers.test.ts (READ_POINTS there).
import "../testing/scratch-agent-dir.ts";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { dirname, join, normalize, relative } from "node:path";
import { describe, test } from "node:test";
import { isSetting, placesOf, settingsList, STORES, type Setting, type Store } from "../../shared/settings";
import type { MemorySettings } from "../../shared/protocol";
import { importsOf } from "./imports.test.helper";
import {
  choiceOf,
  defaultMemoryChoice,
  loadMemorySettings,
  memoryFile,
  memoryInForce,
  memorySettingsInfo,
  overseerMemoryOf,
  saveMemorySettings,
  type MemoryInForce,
} from "../memory/settings";
import { summarySettings } from "../memory/chat";

type Id = keyof MemoryInForce;
const SETTINGS = settingsList().filter((d): d is Setting => isSetting(d) && d.store === "memory");
/** How a reader of the file's shape picks each setting's value in force. */
const PICK: Record<Id, (s: MemorySettings) => unknown> = {
  "memory.summarizer": (s) => s.summarizer.primary,
  "memory.fallback": (s) => s.summarizer.fallback,
  "memory.size-uniichat": (s) => s.sizes?.uniichat,
  "memory.size-zoomable": (s) => s.sizes?.zoomable,
  "memory.new-chats-type": (s) => s.default?.type ?? "uniichat",
};
const KEY = Object.fromEntries(SETTINGS.map((d) => [d.id, d.key])) as Record<Id, string>;

const A = { backend: "pi", model: "prov/m", effort: "off" };
const B = { backend: "claude-code", model: "claude-sonnet-4-5", effort: "low" };
/** The values a setting can hold: a choice's own, the samples of a model. */
const SAMPLES: Partial<Record<Id, unknown[]>> = { "memory.summarizer": [A, B], "memory.fallback": [null, A, B] };
const valuesOf = (d: Setting): unknown[] => SAMPLES[d.id as Id] ?? [...(d.choices ?? [])];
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

/** The owner's writer with one setting changed from what the row reads now. */
function save(id: Id, v: unknown): void {
  saveMemorySettings(setAt(loadMemorySettings() as unknown as Record<string, unknown>, KEY[id], v) as unknown as MemorySettings);
}

/** Each way the value is read. */
function reads(id: Id): Record<string, unknown> {
  const out: Record<string, unknown> = {
    memoryInForce: memoryInForce()[id].value,
    loadMemorySettings: PICK[id](loadMemorySettings()),
    "GET /api/settings/memory": PICK[id](memorySettingsInfo().settings),
    "a chat's summary": PICK[id](summarySettings()),
  };
  if (id === "memory.size-uniichat" || id === "memory.size-zoomable") {
    const type = id === "memory.size-uniichat" ? "uniichat" : "zoomable";
    out["a chat's choice"] = choiceOf({ type }).size;
    out["an overseer's memory"] = overseerMemoryOf({ on: true, type }).size;
  }
  if (id === "memory.new-chats-type") {
    out["a new chat's default"] = defaultMemoryChoice().type;
    out["a chat with no choice of its own"] = choiceOf(null).type;
  }
  return out;
}
const all = (id: Id, v: unknown) => Object.fromEntries(Object.keys(reads(id)).map((k) => [k, v]));

/** A whole second, so a time set on the file reads back exactly. */
const STILL = 1_700_000_000;
const stamp = (file: string) => {
  const s = statSync(file);
  return { mtimeMs: s.mtimeMs, size: s.size, ino: s.ino };
};
/**
 * By hand: the same file rewritten in place, so that nothing a stat shows changes: the same inode, the same byte
 * length (compact JSON padded with spaces; the owner's indentation and a long model the step doesn't read free the
 * room) and the same time, set back. A reader that caches on the file's time, size or inode misses it.
 */
function handEdit(key: string, v: unknown): void {
  const file = memoryFile();
  const before = stamp(file);
  const doc = JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>;
  let text = JSON.stringify(setAt(doc, key, v));
  if (text.length > before.size) text = JSON.stringify(setAt(setAt(doc, key === "summarizer.fallback" ? "summarizer.primary" : "summarizer.fallback", key === "summarizer.fallback" ? A : null), key, v));
  assert.ok(text.length <= before.size, `the hand edit fits the file's ${before.size} bytes: ${text}`);
  writeFileSync(file, text.padEnd(before.size, " "));
  utimesSync(file, STILL, STILL);
  assert.deepEqual(stamp(file), before, "the hand edit leaves the file's time, size and inode as they were");
}

describe("memory's read point follows every write", () => {
  test("the store is the one the declarations name, its owner the read point's module", () => {
    assert.equal((STORES.memory as Store).owner, "server/memory/settings.ts");
    assert.deepEqual(SETTINGS.map((d) => d.id).sort(), Object.keys(PICK).sort(), "a new memory setting needs its field in memoryInForce and PICK here");
    for (const d of SETTINGS) assert.ok(valuesOf(d).length >= 2, `${d.id}: two values to save`);
  });

  for (const d of SETTINGS)
    for (const [a, b] of pairs(valuesOf(d)))
      test(`${d.id}: save ${JSON.stringify(a)}, save ${JSON.stringify(b)}, edit by hand back to ${JSON.stringify(a)}`, () => {
        const id = d.id as Id;
        // A long model in a slot this step doesn't read, so the hand edit back to a longer value fits the file's length.
        const room = { backend: "claude-code", model: "claude-sonnet-4-5-room-for-the-hand-edit-to-fit", effort: "low" };
        save(id === "memory.fallback" ? "memory.summarizer" : "memory.fallback", room);
        save(id, a);
        assert.deepEqual(reads(id), all(id, a), "after the first save");
        save(id, b);
        utimesSync(memoryFile(), STILL, STILL);
        assert.deepEqual(reads(id), all(id, b), "after the second save");
        handEdit(KEY[id], a);
        assert.deepEqual(reads(id), all(id, a), "after the hand edit");
        assert.equal(memoryInForce()[id].why, "stored");
      });
});

describe("memory's read point says what is stored, what is in force and why", () => {
  test("a slot that holds nothing is its default alone; an older file's size beside its default type counts for that type", () => {
    writeFileSync(memoryFile(), JSON.stringify({ version: 1, summarizer: { primary: { backend: "pi", model: "m", effort: "nope" }, fallback: B }, default: { type: "zoomable", size: 64 } }));
    const r = memoryInForce();
    assert.deepEqual(r["memory.summarizer"], { value: SETTINGS.find((d) => d.id === "memory.summarizer")!.default, why: "default", stored: undefined }, "a tuple the delegate's parse refuses holds nothing");
    assert.deepEqual(r["memory.fallback"], { value: B, why: "stored", stored: B });
    assert.deepEqual(r["memory.size-zoomable"], { value: 64, why: "stored", stored: 64 }, "the older default's size, for its type");
    assert.deepEqual(r["memory.size-uniichat"], { value: 128, why: "default", stored: undefined });
    assert.deepEqual(r["memory.new-chats-type"], { value: "zoomable", why: "stored", stored: "zoomable" });
    writeFileSync(memoryFile(), JSON.stringify({ version: 1, sizes: { zoomable: 16 }, default: { type: "zoomable", size: 64 } }));
    assert.equal(memoryInForce()["memory.size-zoomable"].value, 16, "sizes wins over the older default's size");
    writeFileSync(memoryFile(), JSON.stringify({ version: 1, default: { type: "uniichat" } }));
    assert.deepEqual(loadMemorySettings().default, { type: "uniichat" }, "a stored default type stays in the file's shape");
    writeFileSync(memoryFile(), "not json");
    for (const d of SETTINGS) assert.deepEqual(memoryInForce()[d.id as Id], { value: d.default, why: "default", stored: undefined }, d.id);
    assert.ok(!("default" in loadMemorySettings()), "no stored type: no default in the file's shape");
  });
});

// ── The scan ────────────────────────────────────────────────────────────────

const ROOT = join(import.meta.dirname, "..", "..");
const OWNER = "server/memory/settings.ts";
const OWNER_MODULE = "server/memory/settings";
/** The read point's functions: each answers through memoryInForce. */
const READ_POINT = ["memoryInForce", "loadMemorySettings", "memorySettingsInfo", "choiceOf", "defaultMemoryChoice", "overseerMemoryOf"];
/**
 * What any module may take from the owner beside the read point: rules over a value it was given, defaults and types.
 * patchOverseerMemory reads an overseer's own switch and type through overseerMemoryOf, never a value of this file.
 */
const PURE = [
  "memorySizeFor",
  "parseMemoryPatch",
  "parseOverseerMemory",
  "patchOverseerMemory",
  "memoryDefaults",
  "builtinMemorySizes",
  "DEFAULT_SUMMARIZER",
  "MemoryInForce",
  "OverseerMemoryInForce",
  "OverseerMemorySetting",
];
/** Modules that may take more from the owner, the names, and why. */
const OWNER_ALLOWED: Record<string, { names: string[]; why: string }> = {
  "server/memory/routes.ts": { names: ["putMemorySettings"], why: "the row's own PUT" },
  "server/sova-settings.ts": { names: ["memoryFile", "parseMemorySettings", "putMemorySettings"], why: "a Create chat's settings card names the file, checks a body and saves it through the row's PUT" },
  "server/chat-manager.ts": { names: ["saveDefaultMemoryType"], why: "the type new chats start on, set elsewhere: a chat's menu saving its choice as the default" },
  "server/mode.ts": { names: ["saveDefaultMemoryType"], why: "the type new chats start on, set elsewhere: the mode menu's Save as Default" },
  "server/profile-editor-routes.ts": { names: ["saveDefaultMemoryType"], why: "the type new chats start on, set elsewhere: a profile's When a Chat Starts" },
};
/** Product modules that name the file outside the owner, and why none of them reads it. */
const NAMES_FILE: Record<string, string> = {
  "shared/settings/stores.ts": "the store's declaration",
  "shared/settings/memory.ts": "the screen's declarations, in their header",
  "shared/protocol.ts": "the wire types' comments",
};
/** Callers that only show or save the settings, and why. */
const SHOW_ONLY: Record<string, string> = {
  "server/sova-settings.ts": "a Create chat's settings card reads and writes the file as the screen does",
  "server/app.ts": "the mode menu's GET shows the memory choice new chats start on",
  "server/mode.ts": "the mode menu's answer shows the memory choice new chats start on",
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
const callers = () =>
  sources.filter((f) => f.path !== OWNER && f.found.some((i) => i.from === OWNER_MODULE && i.names.some((n) => n === "*" || READ_POINT.includes(n)))).map((f) => f.path).sort();

describe("memory has one read point", () => {
  test("only the owner reaches the owner's readers and its file; every other name taken is a rule over a value given", () => {
    const reach = sources
      .filter((f) => f.path !== OWNER)
      .flatMap((f) =>
        f.found
          .filter((i) => i.from === OWNER_MODULE)
          .flatMap((i) => i.names.filter((n) => !READ_POINT.includes(n) && !PURE.includes(n) && !OWNER_ALLOWED[f.path]?.names.includes(n)).map((n) => `${f.path}: ${n}`)),
      );
    assert.deepEqual(reach, [], "read Settings → Memory's file through server/memory/settings.ts memoryInForce or a function that answers through it");
    for (const m of Object.keys(OWNER_ALLOWED)) assert.ok(sources.find((f) => f.path === m)?.found.some((i) => i.from === OWNER_MODULE), `${m} still imports the owner`);
    const naming = sources.filter((f) => f.path !== OWNER && /mode-memory\.json/.test(f.text)).map((f) => f.path);
    assert.deepEqual(naming.filter((m) => !NAMES_FILE[m]), [], "only the owner opens mode-memory.json");
    for (const m of Object.keys(NAMES_FILE)) assert.ok(naming.includes(m), `${m} still names the file`);
  });

  test("every caller of the read point is a place a declaration names, the row's read, or show-only", () => {
    const named = new Set(SETTINGS.flatMap((d) => placesOf(d).flatMap((p) => p.by ?? [])));
    const found = callers();
    assert.deepEqual(found.filter((m) => !named.has(m) && !SHOW_ONLY[m]), [], "a module that follows a memory setting is one of its places: add it to the follower's by");
    // The scan finds what it should: each summary, a chat's choice, an overseer's memory, the row's GET, the show-only modules.
    for (const m of ["server/memory/chat.ts", "server/chat-manager.ts", "server/overseer.ts", "server/memory/routes.ts", "server/playbook-payload.ts", ...Object.keys(SHOW_ONLY)])
      assert.ok(found.includes(m), `${m} calls the read point`);
  });

  test("the scan reads a destructured dynamic import as taking the whole module", () => {
    assert.deepEqual(importsOf('const { loadMemorySettings } = await import("./memory/settings");'), [{ spec: "./memory/settings", names: ["*"] }]);
  });
});
