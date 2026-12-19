// Settings → Overseer (`overseer` store, <state root>/overseer.json), one read point (rule R3, the template of
// read-point-align.test.ts): each of the file's eighteen settings' value in force comes from
// server/overseer-store.ts overseerInForce, which readOverseerSettings (the row's read and every consumer) and
// pairNotesSetting (a pairing's limit) answer through, read afresh at every call (the stamp-keyed memo the settings
// reader held is gone; the state file keeps its own). Generated from the declarations: for every setting, for every
// pair of its values, save A through the owner's writer (writeOverseerSettings), read; save B, read; rewrite the file
// by hand, in place, keeping its time, size and inode, read. Each step reads the read point, readOverseerSettings and
// pairNotesSetting: an answer cached anywhere on the path fails at the second save or the hand edit. Then what is
// stored and why: no file, unreadable text and another shape hold nothing (every default); each bad field falls back
// alone; a version 1 file moves off the old five quick actions as it is read; the file as the argument. Then a scan
// over every form of import: only the owner opens overseer.json, the Create chat card and the composer's write-back
// take the owner's helpers, and only a place a declaration names or a show-only module calls the read point.
import { scratchAgentDir } from "../testing/scratch-agent-dir.ts";
import assert from "node:assert/strict";
import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";
import { isSetting, placesOf, settingsList, STORES, valueAt, type Setting, type Store } from "../../shared/settings";
import { DEFAULT_CAPS, DEFAULT_PAIR_NOTES, DEFAULT_QUICK_ACTIONS, OLD_QUICK_ACTIONS } from "../overseer-store";
import {
  defaultSettings,
  overseerInForce,
  overseerSettingsFile,
  pairNotesSetting,
  parseSettings,
  readOverseerSettings,
  writeOverseerSettings,
  type OverseerInForce,
} from "../overseer-store";
import { latestClaude } from "../../pi-config/extensions/claude-code/catalog.ts";
import { usesOf } from "./read-point-picks.test.helper";
import { handEdit, importersOf, pairs, productSources, reachBeyond, setAt } from "./read-point.test.helper";

type Id = keyof OverseerInForce;
const SETTINGS = settingsList().filter((d): d is Setting => isSetting(d) && d.store === "overseer");
/** Each setting's key in overseer.json. */
const KEY: Record<Id, string> = {
  "overseer.proactivity": "proactivity",
  "overseer.model": "model",
  "overseer.thinking": "thinking",
  "overseer.running-at-once": "caps.concurrentSessions",
  "overseer.sessions-created": "caps.createPerTurn",
  "overseer.prompts-sent": "caps.promptsPerTurn",
  "overseer.sessions-archived": "caps.archivesPerTurn",
  "overseer.ideas-explored": "caps.explorePerTurn",
  "overseer.links-made": "caps.linksPerTurn",
  "overseer.organization-changes": "caps.orgWritesPerTurn",
  "overseer.gatherings-started": "caps.gatherPerTurn",
  "overseer.extension-commands": "caps.extRunsPerTurn",
  "overseer.pair-notes": "pairNotesEachWay",
  "overseer.quick-actions": "quickActions",
  "overseer.explorer": "explorer",
  "overseer.extra-instructions": "extraSystemPrompt",
  "overseer.auto-resume": "autoResume",
  "overseer.memory": "memory",
};
/** Each setting's field in the read answer (caps under `caps`). */
const FIELD: Record<Id, string> = {
  "overseer.proactivity": "proactivity",
  "overseer.model": "model",
  "overseer.thinking": "thinking",
  "overseer.running-at-once": "concurrentSessions",
  "overseer.sessions-created": "createPerTurn",
  "overseer.prompts-sent": "promptsPerTurn",
  "overseer.sessions-archived": "archivesPerTurn",
  "overseer.ideas-explored": "explorePerTurn",
  "overseer.links-made": "linksPerTurn",
  "overseer.organization-changes": "orgWritesPerTurn",
  "overseer.gatherings-started": "gatherPerTurn",
  "overseer.extension-commands": "extRunsPerTurn",
  "overseer.pair-notes": "pairNotesEachWay",
  "overseer.quick-actions": "quickActions",
  "overseer.explorer": "explorer",
  "overseer.extra-instructions": "extraSystemPrompt",
  "overseer.auto-resume": "autoResume",
  "overseer.memory": "memory",
};
const CAPS: Id[] = [
  "overseer.running-at-once",
  "overseer.sessions-created",
  "overseer.prompts-sent",
  "overseer.sessions-archived",
  "overseer.ideas-explored",
  "overseer.links-made",
  "overseer.organization-changes",
  "overseer.gatherings-started",
  "overseer.extension-commands",
];
const QA_A = [{ id: "qa-one", label: "One", description: "", prompt: "Do one." }];
const QA_B = [{ id: "qa-two", label: "Two", description: "", prompt: "Do two." }];
/** Two values of each setting that the read takes (memory: a switch and its object; caps: two whole numbers). */
const VALUES: Record<Id, unknown[]> = {
  "overseer.proactivity": ["brief", "off"],
  "overseer.model": ["prov/one", "prov/two"],
  "overseer.thinking": ["high", "low"],
  "overseer.running-at-once": [1, 2],
  "overseer.sessions-created": [1, 2],
  "overseer.prompts-sent": [1, 2],
  "overseer.sessions-archived": [1, 2],
  "overseer.ideas-explored": [1, 2],
  "overseer.links-made": [1, 2],
  "overseer.organization-changes": [1, 2],
  "overseer.gatherings-started": [1, 2],
  "overseer.extension-commands": [1, 2],
  "overseer.pair-notes": [null, 50],
  "overseer.quick-actions": [QA_A, QA_B],
  "overseer.explorer": [
    { backend: "pi", model: "prov/one", effort: "low" },
    { backend: "claude-code", model: latestClaude("opus").id, effort: "medium" },
  ],
  "overseer.extra-instructions": ["Be brief.", "Be kind."],
  "overseer.auto-resume": [false, true],
  "overseer.memory": [
    { on: false, type: "zoomable" },
    { on: true, type: "uniichat", size: 64 },
  ],
};

/** The settings file as the owner's writer writes it: the defaults with one field changed, and memory/autoResume stored. */
function save(id: Id, v: unknown): void {
  const base: Record<string, unknown> = { ...defaultSettings(), autoResume: true, memory: { on: true, type: "uniichat" } };
  const body = setAt(base, KEY[id], v);
  const parsed = parseSettings(body, true);
  assert.ok(!("error" in parsed), `saving ${id}: ${"error" in parsed ? parsed.error : ""}`);
  writeOverseerSettings(parsed, overseerSettingsFile());
}

/** Each way the setting is read: the read point, the row's read and a pairing's limit. */
function reads(id: Id) {
  const p = overseerInForce()[id];
  return {
    overseerInForce: { value: p.value, why: p.why, stored: p.stored },
    "readOverseerSettings (the row's read and every consumer)": valueAt(readOverseerSettings(), KEY[id]),
    "pairNotesSetting (a pairing's limit)": pairNotesSetting(),
  };
}
const all = (id: Id, v: unknown) => ({
  overseerInForce: { value: v, why: "stored", stored: v },
  "readOverseerSettings (the row's read and every consumer)": v,
  "pairNotesSetting (a pairing's limit)": id === "overseer.pair-notes" ? v : DEFAULT_PAIR_NOTES,
});

describe("the Overseer's read point follows every write", () => {
  test("the store is the one the declarations name, its owner the read point's module, its settings those in KEY", () => {
    assert.equal((STORES.overseer as Store).owner, "server/overseer-store.ts");
    assert.deepEqual(SETTINGS.map((d) => d.id).sort(), Object.keys(KEY).sort(), "a new overseer setting needs its field in overseerInForce and KEY here");
  });

  for (const d of SETTINGS)
    for (const [a, b] of pairs(VALUES[d.id as Id]))
      test(`${d.id}: save ${JSON.stringify(a)}, save ${JSON.stringify(b)}, edit by hand back to ${JSON.stringify(a)}`, () => {
        const id = d.id as Id;
        save(id, a);
        assert.deepEqual(reads(id), all(id, a), "after the first save");
        save(id, b);
        const edited = handEdit(overseerSettingsFile(), (doc) => setAt(doc, KEY[id], a), () => reads(id));
        assert.deepEqual(edited.before, all(id, b), "after the second save");
        assert.deepEqual(edited.after, all(id, a), "after the hand edit");
      });
});

describe("the Overseer's read point says what is stored and why", () => {
  test("no file, unreadable text and another shape hold nothing; each bad field falls back alone", () => {
    rmSync(overseerSettingsFile(), { force: true });
    for (const d of SETTINGS) assert.deepEqual(overseerInForce()[d.id as Id], { value: d.default, why: "default", stored: undefined }, d.id);
    assert.deepEqual(readOverseerSettings(), defaultSettings());
    assert.equal(pairNotesSetting(), DEFAULT_PAIR_NOTES);
    for (const doc of ["not json", "null", "[]", '"x"']) {
      writeFileSync(overseerSettingsFile(), doc);
      assert.deepEqual(readOverseerSettings(), defaultSettings(), doc);
      for (const d of SETTINGS) assert.equal(overseerInForce()[d.id as Id].why, "default", `${d.id}: ${doc}`);
    }
    writeFileSync(
      overseerSettingsFile(),
      JSON.stringify({ version: 2, model: 7, thinking: "nope", proactivity: "loud", extraSystemPrompt: 5, autoResume: "yes", memory: { on: "yes", type: "uniichat" }, caps: { promptsPerTurn: -1 }, pairNotesEachWay: "x", quickActions: "x", explorer: { backend: "pi", model: "no-slash", effort: "low" } }),
    );
    const p = overseerInForce();
    assert.deepEqual(p["overseer.model"], { value: null, why: "default", stored: undefined });
    assert.deepEqual(p["overseer.thinking"], { value: null, why: "default", stored: undefined });
    assert.deepEqual(p["overseer.proactivity"], { value: "badge", why: "default", stored: undefined });
    assert.deepEqual(p["overseer.extra-instructions"], { value: "", why: "default", stored: undefined });
    assert.deepEqual(p["overseer.auto-resume"], { value: true, why: "default", stored: undefined });
    assert.deepEqual(p["overseer.memory"], { value: null, why: "default", stored: undefined });
    assert.deepEqual(p["overseer.prompts-sent"], { value: DEFAULT_CAPS.promptsPerTurn, why: "default", stored: undefined });
    assert.deepEqual(p["overseer.pair-notes"], { value: DEFAULT_PAIR_NOTES, why: "default", stored: undefined });
    assert.deepEqual(p["overseer.quick-actions"], { value: DEFAULT_QUICK_ACTIONS, why: "default", stored: undefined });
    assert.equal(p["overseer.explorer"].value.backend, "claude-code");
    const s = readOverseerSettings();
    assert.equal(s.model, null);
    assert.equal(s.thinking, null);
    assert.equal(s.proactivity, "badge");
    assert.equal(s.extraSystemPrompt, "");
    assert.equal(s.caps.promptsPerTurn, DEFAULT_CAPS.promptsPerTurn);
    assert.equal(s.pairNotesEachWay, DEFAULT_PAIR_NOTES);
    assert.deepEqual(s.quickActions, DEFAULT_QUICK_ACTIONS);
    assert.ok(!("autoResume" in s) && !("memory" in s), "an invalid stored switch or memory is left out, as the tolerant read left it");
    // Too many quick actions is the default list too; an empty list is stored as none.
    writeFileSync(overseerSettingsFile(), JSON.stringify({ version: 2, quickActions: Array.from({ length: 13 }, (_, i) => ({ label: `L${i}`, prompt: "p" })) }));
    assert.deepEqual(overseerInForce()["overseer.quick-actions"].value, DEFAULT_QUICK_ACTIONS);
    writeFileSync(overseerSettingsFile(), JSON.stringify({ version: 2, quickActions: [] }));
    assert.deepEqual(overseerInForce()["overseer.quick-actions"], { value: [], why: "stored", stored: [] });
    assert.deepEqual(readOverseerSettings().quickActions, []);
  });

  test("a version 1 file moves off the old five quick actions as it is read", () => {
    writeFileSync(overseerSettingsFile(), JSON.stringify({ version: 1, model: "prov/one", quickActions: OLD_QUICK_ACTIONS }));
    const p = overseerInForce();
    assert.deepEqual(p["overseer.quick-actions"], { value: DEFAULT_QUICK_ACTIONS, why: "stored", stored: DEFAULT_QUICK_ACTIONS });
    assert.deepEqual(p["overseer.model"], { value: "prov/one", why: "stored", stored: "prov/one" });
    assert.deepEqual(readOverseerSettings().quickActions, DEFAULT_QUICK_ACTIONS);
  });

  test("the read point takes its file as an argument and reads it afresh", () => {
    const other = join(scratchAgentDir, "sova", "overseer-read-point-other.json");
    writeFileSync(other, JSON.stringify({ version: 2, model: "prov/other", proactivity: "brief" }));
    const p = overseerInForce(other);
    assert.deepEqual(p["overseer.model"], { value: "prov/other", why: "stored", stored: "prov/other" });
    assert.deepEqual(p["overseer.proactivity"], { value: "brief", why: "stored", stored: "brief" });
    writeFileSync(other, JSON.stringify({ version: 2, model: "prov/again" }));
    assert.deepEqual(overseerInForce(other)["overseer.model"].value, "prov/again");
    rmSync(other, { force: true });
  });
});

// ── The scan ────────────────────────────────────────────────────────────────

const OWNER = "server/overseer-store.ts";
const OWNER_MODULE = "server/overseer-store";
/** The read point and the readers built on it, and the Create chat card's document read. */
const READ_POINT = ["overseerInForce", "readOverseerSettings", "pairNotesSetting", "readOverseerDocument"];
/**
 * What any module may take from the owner beside the read point: types, defaults, the strict/tolerant parse of a
 * body, the one-time move, the state store, the audit log, paths and the notes store's readers (its own read point,
 * read-point-overseer-notes.test.ts).
 */
const ANY = [
  "OverseerInForce",
  "OverseerNotesInForce",
  "DEFAULT_CAPS",
  "DEFAULT_PAIR_NOTES",
  "DEFAULT_QUICK_ACTIONS",
  "defaultExplorer",
  "EXTRA_PROMPT_MAX",
  "HISTORY_MAX",
  "NOTES_MAX",
  "QUICK_ACTIONS_MAX",
  "CAP_MAX",
  "writeAtomic",
  "parseSettings",
  "defaultSettings",
  "moveOldQuickActions",
  "SETTINGS_VERSION",
  "OLD_QUICK_ACTIONS",
  "logAction",
  "logAutoResume",
  "readOverseerState",
  "isOverseerId",
  "rotateState",
  "writeOverseerState",
  "overseerDir",
  "overseerStateFile",
  "overseerActionsFile",
  "overseerTurnFile",
  "overseerNotesInForce",
  "readNotes",
  "writeNotes",
];
/** Modules that may take more from the owner, the names, and why. */
const PER: Record<string, { names: string[]; why: string }> = {
  "server/overseer.ts": { names: ["writeOverseerSettings", "patchOverseerSettings", "overseerSettingsFile"], why: "the row's own GET and PUT (the file's path and the save), and the composer's write-back of model and thinking" },
  "server/memory/routes.ts": { names: ["writeOverseerSettings"], why: "PUT /api/overseer/memory writes the memory switch through the store's writer" },
  "server/sova-settings.ts": { names: ["overseerSettingsFile"], why: "a Create chat's settings card names the file and reads its document through the owner" },
  "server/testing/overseer-memory.ts": { names: ["writeOverseerSettings"], why: "a test server's seam that turns the Overseer's memory off, writing the file as its switch does" },
};
/** Product modules that name overseer.json outside the owner, and why none of them reads the Overseer's settings. */
const NAMES_FILE: Record<string, string> = {
  "server/project-overseer-store.ts": "names a project's own overseer.json path (project-overseer-store); the Overseer's state file is not its own",
  "server/testing/hermetic-server.ts": "the hermetic test server writes a stand-in overseer.json before any server starts; it reads nothing",
  "shared/protocol.ts": "the wire type's comments",
  "shared/settings/overseer.ts": "the screen's declarations, in their header",
  "shared/settings/stores.ts": "the store's declarations",
};
/** Callers that only show or save the settings, the settings they show, and why. */
const SHOW_ONLY: Record<string, { shows: Id[] | "all"; why: string }> = {
  "server/testing/overseer-memory.ts": { shows: ["overseer.memory"], why: "a test server's seam that turns the Overseer's memory off, writing the file as its switch does" },
  "server/sova-settings.ts": { shows: "all", why: "a Create chat's settings card reads the whole settings document through the owner and saves through the row's writer" },
};

const sources = productSources();
const named = new Set(SETTINGS.flatMap((d) => placesOf(d).flatMap((p) => p.by ?? [])));
const callers = () => importersOf(sources, OWNER_MODULE, READ_POINT).filter((m) => m !== OWNER);
const ALL = () => Object.keys(KEY) as Id[];
const uncommented = (text: string) => text.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");

/**
 * The settings a module reads through the read point: a field use maps to its setting (`caps` to all nine caps); a
 * whole read (kept in a variable or handed on) is narrowed to the settings whose field the module reads (`.field`), or
 * all when it reads none.
 */
function settingsRead(text: string, taken: readonly string[]): Id[] {
  const out = new Set<Id>();
  const code = uncommented(text);
  for (const name of ["overseerInForce", "readOverseerSettings", "pairNotesSetting"] as const) {
    if (!taken.includes(name)) continue;
    if (name === "pairNotesSetting") {
      out.add("overseer.pair-notes");
      continue;
    }
    for (const use of usesOf(code, name)) {
      if ("whole" in use) {
        const picked = ALL().filter((id) => new RegExp(`\\.${FIELD[id]}\\b`).test(code));
        for (const id of picked.length ? picked : ALL()) out.add(id);
      } else if (use.field === "caps") {
        for (const id of CAPS) out.add(id);
      } else if (name === "overseerInForce") {
        if (ALL().includes(use.field as Id)) out.add(use.field as Id);
      } else {
        for (const id of ALL()) if (FIELD[id] === use.field) out.add(id);
      }
    }
  }
  return [...out];
}

describe("the Overseer has one read point", () => {
  test("only the owner reaches the owner's readers or opens overseer.json", () => {
    assert.deepEqual(reachBeyond(sources, OWNER, { readPoint: READ_POINT, any: ANY, per: PER }), [], "read the Overseer's settings through server/overseer-store.ts overseerInForce or readOverseerSettings");
    for (const m of Object.keys(PER)) assert.ok(sources.find((f) => f.path === m)?.found.some((i) => i.from === OWNER_MODULE), `${m} still imports the owner`);
    const file = /["'`](?:[^"'`\n]*\/)?overseer\.json["'`]/;
    const naming = sources.filter((f) => f.path !== OWNER && file.test(f.text)).map((f) => f.path);
    assert.deepEqual(naming.filter((m) => !NAMES_FILE[m]), [], "only the owner opens the Overseer's overseer.json");
    for (const m of Object.keys(NAMES_FILE)) assert.ok(naming.includes(m), `${m} still names the file`);
    assert.ok(file.test(sources.find((f) => f.path === OWNER)!.text), "the file scan finds the owner's own read");
  });

  test("every caller of the read point is a place a declaration names, the row's routes, or show-only", () => {
    const found = callers();
    assert.deepEqual(found.filter((m) => !named.has(m) && !SHOW_ONLY[m]), [], "a module that follows an Overseer setting is one of its places: add it to the follower's by");
    for (const m of ["server/overseer.ts", "server/chat-manager.ts", "server/chat-runtime/crash.ts", "server/memory/routes.ts", "server/overseer-pair-tools.ts", "server/sova-settings.ts"]) assert.ok(found.includes(m), `${m} calls the read point`);
  });

  test("each setting a caller reads through the read point is one it is a place of, or one it only shows", () => {
    const stray = callers().flatMap((m) => {
      const shows = SHOW_ONLY[m]?.shows;
      if (shows === "all") return [];
      const src = sources.find((f) => f.path === m)!;
      const taken = src.found.filter((i) => i.from === OWNER_MODULE).flatMap((i) => i.names);
      return settingsRead(src.text, taken)
        .filter((id) => !shows?.includes(id) && !placesOf(SETTINGS.find((d) => d.id === id)!).some((p) => p.by?.includes(m)))
        .map((id) => `${m}: ${id}`);
    });
    assert.deepEqual(stray, [], "a module that reads an Overseer setting is one of its places");
  });
});
