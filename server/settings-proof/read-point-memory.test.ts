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
// declaration names, the row's GET or a show-only module calls the read point, and each setting a caller reads
// through it (the part of each reader's answer it takes, read-point-picks.test.helper.ts) is one it is a place of, or
// one it only shows. This replaces the store's rows in
// server/settings-readers.test.ts (READ_POINTS there).
// Time (R6): 1.5 s fresh alone at host load ~12 (1.8 s at load ~14 and 5.5 s at load 80); the fixed cost is the shared scratch
// agent dir plus the declarations/owner import graph, the generated save/save/handEdit pairs the rest.
import "../testing/scratch-agent-dir.ts";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, normalize, relative } from "node:path";
import { describe, test } from "node:test";
import { isSetting, placesOf, settingsList, STORES, type Setting, type Store } from "../../shared/settings";
import type { MemorySettings } from "../../shared/protocol";
import { importsOf } from "./imports.test.helper";
import { handEdit, pairs, setAt, type HandEdited } from "./read-point.test.helper";
import { readsThrough, usesOf, type Use } from "./read-point-picks.test.helper";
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

/**
 * By hand (the shared handEdit: it reads, rewrites in place keeping the inode, byte length and time, and reads
 * again; the owner's indentation and a long model the step doesn't read free the room). Too long: the room slot
 * gives its room back.
 */
function handEditKey<R>(key: string, v: unknown, read: () => R): HandEdited<R> {
  const file = memoryFile();
  const size = statSync(file).size;
  return handEdit(
    file,
    (doc) => {
      const next = setAt(doc, key, v);
      return JSON.stringify(next).length <= size ? next : setAt(setAt(doc, key === "summarizer.fallback" ? "summarizer.primary" : "summarizer.fallback", key === "summarizer.fallback" ? A : null), key, v);
    },
    read,
  );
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
        const edited = handEditKey(KEY[id], a, () => reads(id));
        assert.deepEqual(edited.before, all(id, b), "after the second save");
        assert.deepEqual(edited.after, all(id, a), "after the hand edit");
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
/** The settings a chat's choice holds: its type (when the chat has none, the one new chats start on) and that type's size. */
const CHOICE: Id[] = ["memory.new-chats-type", "memory.size-uniichat", "memory.size-zoomable"];
const SIZES: Id[] = ["memory.size-uniichat", "memory.size-zoomable"];
/** Callers that only show or save the settings, the settings they show, and why. */
const SHOW_ONLY: Record<string, { shows: Id[] | "all"; why: string }> = {
  "server/sova-settings.ts": { shows: "all", why: "a Create chat's settings card reads and writes the file as the screen does" },
  "server/app.ts": { shows: CHOICE, why: "the mode menu's GET shows the memory choice new chats start on" },
  "server/mode.ts": { shows: CHOICE, why: "the mode menu's answer shows the memory choice new chats start on" },
};
/** The row's own module: its GET answers every setting, and the outlines it draws show a chat's or an overseer's choice. */
const ROW = "server/memory/routes.ts";

/**
 * Each reader of the owner and the settings one use of its answer reads (read-point-picks.test.helper.ts usesOf): the
 * read point by id, the file's shape by key, the row's GET whole, a choice by its type and size, an overseer's memory
 * by its size (its switch and type are the overseer's own). The whole answer is every setting it holds.
 */
const ALL = () => SETTINGS.map((d) => d.id as Id);
const byKey = (field: string): Id[] => ALL().filter((id) => KEY[id] === field || KEY[id].startsWith(`${field}.`));
const READERS: Record<string, (use: Use) => readonly Id[]> = {
  memoryInForce: (u) => ("whole" in u ? ALL() : ALL().filter((id) => id === u.field)),
  loadMemorySettings: (u) => ("whole" in u ? ALL() : byKey(u.field)),
  memorySettingsInfo: (u) => ("whole" in u || u.field === "settings" ? ALL() : []),
  choiceOf: (u) => ("whole" in u ? CHOICE : u.field === "type" ? ["memory.new-chats-type"] : u.field === "size" ? SIZES : []),
  defaultMemoryChoice: (u) => ("whole" in u ? CHOICE : u.field === "type" ? ["memory.new-chats-type"] : u.field === "size" ? SIZES : []),
  overseerMemoryOf: (u) => ("whole" in u || u.field === "size" ? SIZES : []),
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

  test("each setting a caller reads through the read point is one it is a place of, or one it only shows", () => {
    const stray = callers()
      .filter((m) => m !== ROW)
      .flatMap((m) => {
        const shows = SHOW_ONLY[m]?.shows;
        const src = sources.find((f) => f.path === m)!;
        return readsThrough(src.text, READERS, src.found.filter((i) => i.from === OWNER_MODULE).flatMap((i) => i.names))
          .filter((id) => shows !== "all" && !shows?.includes(id) && !placesOf(SETTINGS.find((d) => d.id === id)!).some((p) => p.by?.includes(m)))
          .map((id) => `${m}: ${id}`);
      });
    assert.deepEqual(stray, [], "a module that reads a memory setting is one of that setting's places (or shows it, SHOW_ONLY)");
    assert.ok(callers().includes(ROW), `${ROW} is the row's module`);
  });

  test("the reads scan sees each form", () => {
    assert.deepEqual(Object.keys(READERS).sort(), [...READ_POINT].sort(), "each function of the read point says what it reads");
    // A snippet takes the readers it names.
    const r = (text: string) => readsThrough(text, READERS, READ_POINT.filter((n) => text.includes(n)));
    assert.deepEqual(r("const type = newest(b)?.type ?? defaultMemoryChoice().type;"), ["memory.new-chats-type"]);
    assert.deepEqual(r("return overseerMemoryOf(settings.memory).on;"), []);
    assert.deepEqual(r("const size = overseerMemoryOf(parse(raw)).size;"), SIZES);
    assert.deepEqual(r("return modeInfo(readMode(), defaultMemoryChoice());"), CHOICE);
    assert.deepEqual(r("const p = loadMemorySettings().summarizer.primary;"), ["memory.fallback", "memory.summarizer"]);
    assert.deepEqual(r("const { sizes } = loadMemorySettings();"), SIZES);
    assert.deepEqual(r('const t = memoryInForce()["memory.new-chats-type"].value;'), ["memory.new-chats-type"]);
    assert.deepEqual(r("export const summarySettings = () => loadMemorySettings();"), ALL().sort());
    assert.deepEqual(r("function choiceOf(record) { return 1; }"), CHOICE, "a definition is no call: a reader taken and never called is read whole");
    assert.deepEqual(readsThrough("const t = pick().type;", READERS, ["overseerMemoryOf"]), SIZES, "renamed on import (pick): read whole");
    assert.deepEqual(readsThrough("const t = defaultMemoryChoice().type;", READERS, []), [], "a reader the module doesn't take is not the owner's");
    assert.deepEqual(usesOf("x.choiceOf(a)", "choiceOf"), [], "another object's method is not the owner's");
  });

  test("the scan reads a destructured dynamic import as taking the whole module", () => {
    assert.deepEqual(importsOf('const { loadMemorySettings } = await import("./memory/settings");'), [{ spec: "./memory/settings", names: ["*"] }]);
  });
});
