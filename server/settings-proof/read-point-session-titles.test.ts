// Settings → Summaries → Session titles (`session-titles` store, <state root>/session-titles-settings.json), one read
// point (rule R3, the template of read-point-align.test.ts): each of the file's five settings' value in force comes
// from server/session-titles-settings.ts sessionTitleInForce, which readSessionTitleSettings (the row's read and the
// title sweep) and sessionTitleSettingsInfo (the row's GET) answer through, read afresh at every call: the stat-keyed
// cache the reader held is gone, so a hand edit that keeps the file's time, size and inode is seen at the next read.
// Generated from the declarations: for every setting, for every pair of its values, save A through the owner's writer
// (writeSessionTitleSettings over the strict parse), read; save B, read; rewrite the file by hand, in place, keeping
// its time, size and inode, read. Each step reads the read point, readSessionTitleSettings and the GET: a cached answer
// anywhere on the path fails at the second save or the hand edit. Then what is stored and why: no file, unreadable
// text and another version hold nothing (every default); each bad field is its default; a fallback equal to the primary
// is none; the file as the argument. Then a scan over every form of import: only the owner opens the file, the
// composition root hands the settings to their two declared places, and only a place a declaration names, the row's
// routes or a show-only module calls the read point.
import { scratchAgentDir } from "../testing/scratch-agent-dir.ts";
import assert from "node:assert/strict";
import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";
import { isSetting, placesOf, settingsList, STORES, valueAt, type Setting, type Store } from "../../shared/settings";
import {
  parseSessionTitleSettings,
  readSessionTitleSettings,
  sessionTitleDefaults,
  sessionTitleInForce,
  sessionTitleSettingsFile,
  sessionTitleSettingsInfo,
  writeSessionTitleSettings,
  type SessionTitlesInForce,
} from "../session-titles-settings";
import { readsThrough, type Use } from "./read-point-picks.test.helper";
import { handEdit, importersOf, pairs, productSources, reachBeyond, setAt } from "./read-point.test.helper";

type Id = keyof SessionTitlesInForce;
const SETTINGS = settingsList().filter((d): d is Setting => isSetting(d) && d.store === "session-titles");
/** Each setting's key in the file. */
const KEY: Record<Id, string> = {
  "summaries.titles-on": "enabled",
  "summaries.titles-interval": "intervalMinutes",
  "summaries.titles-quiet": "quietMinutes",
  "summaries.titles-primary": "primary",
  "summaries.titles-fallback": "fallback",
};
const PI_A = { backend: "pi", model: "prov/one", effort: "off" };
const PI_B = { backend: "pi", model: "prov/two", effort: "high" };
const FALLBACK = { backend: "pi", model: "prov/fb", effort: "off" };
/** Two values of each setting that the strict parse takes (none and a model for the fallback). */
const VALUES: Record<Id, unknown[]> = {
  "summaries.titles-on": [false, true],
  "summaries.titles-interval": [1, 15],
  "summaries.titles-quiet": [0, 15],
  "summaries.titles-primary": [PI_A, PI_B],
  "summaries.titles-fallback": [null, FALLBACK],
};

/** Save through the owner's writer: the whole settings with one field changed, strict. */
function save(id: Id, v: unknown): void {
  const body = setAt(sessionTitleDefaults() as unknown as Record<string, unknown>, KEY[id], v);
  const parsed = parseSessionTitleSettings(body);
  assert.ok(!("error" in parsed), `saving ${id}: ${"error" in parsed ? parsed.error : ""}`);
  writeSessionTitleSettings(parsed);
}

/** Each way the setting is read: the read point, the row's read and the row's GET. */
async function reads(id: Id) {
  const p = sessionTitleInForce()[id];
  const stored = readSessionTitleSettings();
  const get = (await sessionTitleSettingsInfo(async () => null)).settings;
  return {
    sessionTitleInForce: { value: p.value, why: p.why, stored: p.stored },
    "readSessionTitleSettings (the row's read)": valueAt(stored, KEY[id]),
    "sessionTitleSettingsInfo (the row's GET)": valueAt(get, KEY[id]),
  };
}
const all = (v: unknown) => ({
  sessionTitleInForce: { value: v, why: "stored", stored: v },
  "readSessionTitleSettings (the row's read)": v,
  "sessionTitleSettingsInfo (the row's GET)": v,
});

describe("session titles' read point follows every write", () => {
  test("the store is the one the declarations name, its owner the read point's module, its settings those in KEY", () => {
    assert.equal((STORES["session-titles"] as Store).owner, "server/session-titles-settings.ts");
    assert.deepEqual(SETTINGS.map((d) => d.id).sort(), Object.keys(KEY).sort(), "a new session-titles setting needs its field in sessionTitleInForce and KEY here");
  });

  for (const d of SETTINGS)
    for (const [a, b] of pairs(VALUES[d.id as Id]))
      test(`${d.id}: save ${JSON.stringify(a)}, save ${JSON.stringify(b)}, edit by hand back to ${JSON.stringify(a)}`, async () => {
        const id = d.id as Id;
        save(id, a);
        assert.deepEqual(await reads(id), all(a), "after the first save");
        save(id, b);
        const edited = await handEdit(sessionTitleSettingsFile(), (doc) => setAt(doc, KEY[id], a), () => reads(id));
        assert.deepEqual(edited.before, all(b), "after the second save");
        assert.deepEqual(edited.after, all(a), "after the hand edit");
      });
});

describe("session titles' read point says what is stored and why", () => {
  test("no file, unreadable text and another version hold nothing; each bad field is its default; a fallback equal to the primary is none", () => {
    const d = sessionTitleDefaults();
    rmSync(sessionTitleSettingsFile(), { force: true });
    for (const s of SETTINGS) assert.deepEqual(sessionTitleInForce()[s.id as Id], { value: s.default, why: "default", stored: undefined }, s.id);
    assert.deepEqual(readSessionTitleSettings(), d);
    for (const doc of ["not json", "null", "[]", '"x"', JSON.stringify({ version: 2, enabled: false })]) {
      writeFileSync(sessionTitleSettingsFile(), doc);
      assert.deepEqual(readSessionTitleSettings(), d, doc);
      for (const s of SETTINGS) assert.equal(sessionTitleInForce()[s.id as Id].why, "default", `${s.id}: ${doc}`);
    }
    writeFileSync(sessionTitleSettingsFile(), JSON.stringify({ version: 1, enabled: "yes", intervalMinutes: 0, quietMinutes: 2.5, primary: { backend: "pi", model: "no-slash", effort: "off" }, fallback: "x" }));
    const p = sessionTitleInForce();
    assert.deepEqual(p["summaries.titles-on"], { value: true, why: "default", stored: undefined });
    assert.deepEqual(p["summaries.titles-interval"], { value: 5, why: "default", stored: undefined });
    assert.deepEqual(p["summaries.titles-quiet"], { value: 5, why: "default", stored: undefined });
    assert.deepEqual(p["summaries.titles-primary"], { value: d.primary, why: "default", stored: undefined });
    assert.deepEqual(p["summaries.titles-fallback"], { value: d.fallback, why: "default", stored: undefined });
    assert.deepEqual(readSessionTitleSettings(), d);
    writeFileSync(sessionTitleSettingsFile(), JSON.stringify({ version: 1, primary: FALLBACK, fallback: FALLBACK }));
    assert.deepEqual(sessionTitleInForce()["summaries.titles-fallback"], { value: null, why: "stored", stored: FALLBACK });
    assert.equal(readSessionTitleSettings().fallback, null);
  });

  test("the read point takes its file as an argument and reads it afresh", () => {
    const other = join(scratchAgentDir, "sova", "session-titles-read-point-other.json");
    writeFileSync(other, JSON.stringify({ version: 1, enabled: false, intervalMinutes: 30 }));
    const p = sessionTitleInForce(other);
    assert.deepEqual(p["summaries.titles-on"], { value: false, why: "stored", stored: false });
    assert.deepEqual(p["summaries.titles-interval"], { value: 30, why: "stored", stored: 30 });
    writeFileSync(other, JSON.stringify({ version: 1, enabled: true }));
    assert.deepEqual(sessionTitleInForce(other)["summaries.titles-on"], { value: true, why: "stored", stored: true });
    rmSync(other, { force: true });
  });
});

// ── The scan ────────────────────────────────────────────────────────────────

const OWNER = "server/session-titles-settings.ts";
const OWNER_MODULE = "server/session-titles-settings";
/** The read point and the readers built on it (the row's read and GET). */
const READ_POINT = ["sessionTitleInForce", "readSessionTitleSettings", "sessionTitleSettingsInfo"];
/** What any module may take from the owner beside the read point: defaults, the strict parse of a body, the tolerant read of a value, types. */
const ANY = ["sessionTitleDefaults", "parseSessionTitleSettings", "normalizeSessionTitleSettings", "SessionTitlesInForce"];
/** Modules that may take more from the owner, the names, and why. */
const PER: Record<string, { names: string[]; why: string }> = {
  "server/app.ts": { names: ["writeSessionTitleSettings"], why: "the row's own PUT /api/settings/session-titles" },
  "server/sova-settings.ts": { names: ["sessionTitleSettingsFile", "writeSessionTitleSettings"], why: "a Create chat's settings card names the file and saves through the row's writer" },
};
/** Product modules that name the file outside the owner, and why none of them reads a value from it. */
const NAMES_FILE: Record<string, string> = {
  "shared/settings/summaries.ts": "the screen's declarations, in their header",
  "shared/settings/stores.ts": "the store's declaration",
};
/** Callers that only show or save the settings, and why. */
const SHOW_ONLY: Record<string, { shows: "all"; why: string }> = {
  "server/sova-settings.ts": { shows: "all", why: "a Create chat's settings card reads and writes the file as the screen does" },
};
/** Callers that hand the read on, the declared places they hand it to, and why. */
const HAND_ON: Record<string, { to: string[]; why: string }> = {
  "server/app.ts": { to: ["server/session-autotitle.ts", "server/version-summaries.ts"], why: "the composition root hands the title settings to the title sweep and the versions' summaries" },
};

const sources = productSources();
const named = new Set(SETTINGS.flatMap((d) => placesOf(d).flatMap((p) => p.by ?? [])));
const callers = () => importersOf(sources, OWNER_MODULE, READ_POINT).filter((m) => m !== OWNER);
const ALL = () => Object.keys(KEY) as Id[];
/** What each function of the read point reads: the read point by id, the row's read whole, the GET by its settings. */
const READERS: Record<string, (use: Use) => readonly Id[]> = {
  sessionTitleInForce: (u) => ("whole" in u ? ALL() : ALL().filter((id) => id === u.field).length ? ALL().filter((id) => id === u.field) : ALL()),
  readSessionTitleSettings: () => ALL(),
  sessionTitleSettingsInfo: (u) => ("whole" in u || u.field === "settings" ? ALL() : []),
};

describe("session titles have one read point", () => {
  test("only the owner reaches the owner's readers or opens the file", () => {
    assert.deepEqual(reachBeyond(sources, OWNER, { readPoint: READ_POINT, any: ANY, per: PER }), [], "read session titles' settings through server/session-titles-settings.ts sessionTitleInForce or readSessionTitleSettings");
    for (const m of Object.keys(PER)) assert.ok(sources.find((f) => f.path === m)?.found.some((i) => i.from === OWNER_MODULE), `${m} still imports the owner`);
    const file = /["'`](?:[^"'`\n]*\/)?session-titles-settings\.json["'`]/;
    const naming = sources.filter((f) => f.path !== OWNER && file.test(f.text)).map((f) => f.path);
    assert.deepEqual(naming.filter((m) => !NAMES_FILE[m]), [], "only the owner opens session-titles-settings.json");
    for (const m of Object.keys(NAMES_FILE)) assert.ok(naming.includes(m), `${m} still names the file`);
    assert.ok(file.test(sources.find((f) => f.path === OWNER)!.text), "the file scan finds the owner's own read");
  });

  test("every caller of the read point is a place a declaration names, the row's routes, show-only, or hands it to declared places", () => {
    const found = callers();
    assert.deepEqual(found.filter((m) => !named.has(m) && !SHOW_ONLY[m] && !HAND_ON[m]), [], "a module that follows a session-titles setting is one of its places: add it to the follower's by");
    for (const [m, { to }] of Object.entries(HAND_ON)) {
      assert.ok(found.includes(m), `${m} still hands the read on`);
      for (const t of to) assert.ok(named.has(t), `${m} hands it to ${t}, which no session-titles setting names`);
    }
    for (const m of Object.keys(SHOW_ONLY)) assert.ok(found.includes(m), `${m} calls the read point`);
    assert.deepEqual(Object.keys(READERS).sort(), [...READ_POINT].sort(), "each function of the read point says what it reads");
  });

  test("each setting a caller reads through the read point is one it is a place of, or one it only shows", () => {
    const stray = callers()
      .filter((m) => !SHOW_ONLY[m] && !HAND_ON[m])
      .flatMap((m) => {
        const src = sources.find((f) => f.path === m)!;
        const taken = src.found.filter((i) => i.from === OWNER_MODULE).flatMap((i) => i.names);
        return readsThrough(src.text, READERS, taken)
          .filter((id) => !placesOf(SETTINGS.find((d) => d.id === id)!).some((p) => p.by?.includes(m)))
          .map((id) => `${m}: ${id}`);
      });
    assert.deepEqual(stray, [], "a module that reads a session-titles setting is one of its places");
  });
});
