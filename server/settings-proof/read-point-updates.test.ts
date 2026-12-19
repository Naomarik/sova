// Settings → General's Updates form (`updates` store, <state root>/updates.json), one read point (rule R3, the template
// of read-point-session-titles.test.ts): general.update-source, general.auto-check and general.auto-upgrade in force
// come from server/updates/state.ts updatesSettingsInForce(path), read afresh at every call through the shared in-force
// rule, and readUpdatesFile (the manager's whole-file read) answers its settings through the same read. Generated per
// setting: save A through the owner's writer (writeUpdatesFile), read; save B, read; rewrite the file by hand, in place,
// keeping its time, size and inode, read. A cached answer anywhere on the path fails at the second save or the hand edit.
// Then what is stored and why: a missing, unreadable or non-object file holds every default (Stable, checks on, upgrades
// off); a valid source is stored trimmed; a boolean autoCheck/autoUpgrade is stored, anything else is its default. Then
// the scans: only the owner opens updates.json, callers are declared places or show-only, and each setting a caller reads
// is one it is a place of.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, test } from "node:test";
import { isSetting, placesOf, settingsList, STORES, type Setting, type Store } from "../../shared/settings";
import type { UpdateSource } from "../../shared/protocol";
import { readUpdatesFile, updatesFilePath, updatesSettingsInForce, writeUpdatesFile, type UpdatesFile, type UpdatesInForce } from "../updates/state";
import { readsThrough, type Use } from "./read-point-picks.test.helper";
import { handEdit, importersOf, pairs, productSources, reachBeyond } from "./read-point.test.helper";
import { reachableBody } from "./function-body.test.helper";

type Id = keyof UpdatesInForce;
const ID_SOURCE = "general.update-source";
const ID_CHECK = "general.auto-check";
const ID_UPGRADE = "general.auto-upgrade";
const IDS = [ID_SOURCE, ID_CHECK, ID_UPGRADE] as const;
const SETTINGS = settingsList().filter((d): d is Setting => isSetting(d) && d.store === "updates");
const dirs: string[] = [];
const freshDir = (): string => {
  const dir = mkdtempSync(join(tmpdir(), "sova-updates-read-point-"));
  dirs.push(dir);
  return dir;
};
after(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});
const fileIn = (dir: string) => join(dir, "updates.json");
type Field = "source" | "autoCheck" | "autoUpgrade";
type Settings = { source: UpdateSource; autoCheck: boolean; autoUpgrade: boolean };
const DEFAULTS: Settings = { source: { kind: "stable" }, autoCheck: true, autoUpgrade: false };
const FIELD_ID: Record<Field, Id> = { source: ID_SOURCE, autoCheck: ID_CHECK, autoUpgrade: ID_UPGRADE };
const baseFile = (s: Settings): UpdatesFile => ({ ...s, lastCheck: null, lastUpgrade: null, releases: null, holdAfter: null });

/** What every reader should answer for `s`, with `stored` naming the fields stored in the file (the rest default). */
function answersOf(s: Settings, stored: Partial<Record<Field, boolean>>) {
  const ans = (field: Field) =>
    stored[field] ? { value: s[field], why: "stored", stored: s[field] } : { value: DEFAULTS[field], why: "default", stored: undefined };
  return {
    "general.update-source": ans("source"),
    "general.auto-check": ans("autoCheck"),
    "general.auto-upgrade": ans("autoUpgrade"),
    "readUpdatesFile (the manager's read)": { source: s.source, autoCheck: s.autoCheck, autoUpgrade: s.autoUpgrade },
  };
}
const withField = (field: Field, v: unknown): Settings => ({ ...DEFAULTS, [field]: v });

/** Each way the settings are read: the read point and readUpdatesFile. */
function reads(path: string) {
  const p = updatesSettingsInForce(path);
  const f = readUpdatesFile(path);
  return {
    "general.update-source": { value: p[ID_SOURCE].value, why: p[ID_SOURCE].why, stored: p[ID_SOURCE].stored },
    "general.auto-check": { value: p[ID_CHECK].value, why: p[ID_CHECK].why, stored: p[ID_CHECK].stored },
    "general.auto-upgrade": { value: p[ID_UPGRADE].value, why: p[ID_UPGRADE].why, stored: p[ID_UPGRADE].stored },
    "readUpdatesFile (the manager's read)": { source: f.source, autoCheck: f.autoCheck, autoUpgrade: f.autoUpgrade },
  };
}

describe("the updates form's read point follows every write", () => {
  test("the store is the one the declarations name, its owner the read point's module, its settings those three", () => {
    assert.equal((STORES.updates as Store).owner, "server/updates/state.ts");
    assert.deepEqual(SETTINGS.map((d) => d.id).sort(), [...IDS].sort());
  });

  const VALUES: Record<Field, unknown[]> = {
    source: [{ kind: "stable" }, { kind: "branch", branch: "feature/x" }],
    autoCheck: [false, true],
    autoUpgrade: [false, true],
  };
  for (const field of ["source", "autoCheck", "autoUpgrade"] as Field[])
    for (const [a, b] of pairs(VALUES[field]))
      test(`${field}: save ${JSON.stringify(a)}, save ${JSON.stringify(b)}, edit by hand back`, () => {
        const file = fileIn(freshDir());
        writeUpdatesFile(file, baseFile(withField(field, a)));
        assert.deepEqual(reads(file), answersOf(withField(field, a), { source: true, autoCheck: true, autoUpgrade: true }), "after the first save");
        writeUpdatesFile(file, baseFile(withField(field, b)));
        writeFileSync(file, `${readFileSync(file, "utf8")}${" ".repeat(256)}`);
        const edited = handEdit(file, (doc) => ({ ...doc, [field]: a }), () => reads(file));
        assert.deepEqual(edited.before, answersOf(withField(field, b), { source: true, autoCheck: true, autoUpgrade: true }), "after the second save");
        assert.deepEqual(edited.after, answersOf(withField(field, a), { source: true, autoCheck: true, autoUpgrade: true }), "after the hand edit");
      });
});

describe("the updates form's read point says what is stored and why", () => {
  test("missing, unreadable and non-object files hold every default; invalid fields take their defaults; stored values are stored", () => {
    const file = fileIn(freshDir());
    rmSync(file, { force: true });
    assert.deepEqual(reads(file), answersOf(DEFAULTS, {}), "no file: the defaults");
    for (const text of ["not json", "{", "null", "[]", "3", "[]"]) {
      writeFileSync(file, text);
      assert.deepEqual(reads(file), answersOf(DEFAULTS, {}), text);
    }
    for (const bad of ["x", 3, null, [], {}, { kind: "nope" }, { kind: "branch", branch: "bad name!" }, { kind: "branch", branch: "" }, { kind: "release", tag: "1.2.3" }]) {
      writeFileSync(file, JSON.stringify({ source: bad }));
      assert.deepEqual(reads(file), answersOf(DEFAULTS, {}), JSON.stringify(bad));
    }
    writeFileSync(file, JSON.stringify({ source: { kind: "branch", branch: "  feature/trimmed  " } }));
    assert.deepEqual(reads(file), answersOf({ ...DEFAULTS, source: { kind: "branch", branch: "feature/trimmed" } }, { source: true }), "a branch source is trimmed as parseSource reads it");
    writeFileSync(file, JSON.stringify({ source: { kind: "release", tag: " v0.18.2 " } }));
    assert.deepEqual(reads(file), answersOf({ ...DEFAULTS, source: { kind: "release", tag: "v0.18.2" } }, { source: true }), "a release tag is trimmed");
    writeFileSync(file, JSON.stringify({ autoCheck: "true", autoUpgrade: 1 }));
    assert.deepEqual(reads(file), answersOf(DEFAULTS, {}), "a field of the wrong type is its default, field by field");
    writeFileSync(file, JSON.stringify({ source: { kind: "master" }, autoCheck: false, autoUpgrade: true }));
    assert.deepEqual(reads(file), answersOf({ source: { kind: "master" }, autoCheck: false, autoUpgrade: true }, { source: true, autoCheck: true, autoUpgrade: true }));
    rmSync(file, { force: true });
    mkdirSync(file);
    assert.deepEqual(reads(file), answersOf(DEFAULTS, {}), "unreadable (a folder where the file should be)");
    rmSync(file, { recursive: true, force: true });
  });

  test("the internal records are not settings; each file is its own; the read point reads afresh and never writes", () => {
    const file = fileIn(freshDir());
    const internal = { ...baseFile(withField("source", { kind: "branch", branch: "b" })), lastCheck: { at: "2026-12-04T00:00:00.000Z", ok: true } };
    writeUpdatesFile(file, internal as UpdatesFile);
    const f = readUpdatesFile(file);
    assert.deepEqual(f.lastCheck, internal.lastCheck, "the internal records stay readUpdatesFile's");
    assert.deepEqual(reads(file)["general.update-source"], { value: { kind: "branch", branch: "b" }, why: "stored", stored: { kind: "branch", branch: "b" } });
    const before = readFileSync(file, "utf8");
    updatesSettingsInForce(file);
    readUpdatesFile(file);
    assert.equal(readFileSync(file, "utf8"), before, "reading never writes the file");
    const otherDir = freshDir();
    const other = fileIn(otherDir);
    writeUpdatesFile(other, baseFile({ source: { kind: "release", tag: "v0.20.0" }, autoCheck: false, autoUpgrade: true }));
    assert.deepEqual(reads(other)["general.update-source"], { value: { kind: "release", tag: "v0.20.0" }, why: "stored", stored: { kind: "release", tag: "v0.20.0" } });
    writeFileSync(file, JSON.stringify({ source: { kind: "stable" }, autoCheck: false, autoUpgrade: true }));
    assert.deepEqual(reads(file)["general.update-source"], { value: { kind: "stable" }, why: "stored", stored: { kind: "stable" } }, "read afresh on every call");
    assert.deepEqual(reads(file)["general.auto-check"], { value: false, why: "stored", stored: false }, "another file's value doesn't change this one");
    assert.deepEqual(reads(other)["general.auto-check"], { value: false, why: "stored", stored: false });
  });
});

// ── The scan ────────────────────────────────────────────────────────────────

const OWNER = "server/updates/state.ts";
const OWNER_MODULE = "server/updates/state";
/** The read point and the owner's whole-file reader. */
const READ_POINT = ["updatesSettingsInForce", "readUpdatesFile"];
/** The old row's second reader module (the live manager), held as callers too. */
const LIVE = { module: "server/updates/routes", names: ["updates"] };
/** What any module may take from the owner beside the read point: types, pure helpers, constants, the path and writer. */
const ANY = [
  "CHECK_EVERY_MS", "DEFAULT_SETTINGS", "RELEASE_TAG", "RETRY_AFTER_MS", "UpdatesFile", "UpdatesInForce", "checksOffIn",
  "nextCheckDue", "parseSource", "sameSource", "sourceLabel", "updatesFilePath", "validBranchName", "writeUpdatesFile",
];
/** Modules that may take more from the owner: none. */
const PER: Record<string, { names: string[]; why: string }> = {};
/** Product modules that name updates.json outside the owner, and why none of them opens the file behind the read point. */
const NAMES_FILE: Record<string, string> = {
  "server/updates/manager.ts": "its UpdatesDeps comment names the file it is handed; the manager reads through readUpdatesFile",
  "shared/protocol.ts": "the Updates form's type comment names the file; never opens it",
  "shared/settings/stores.ts": "the store's declaration",
};

const sources = productSources();
const declared = settingsList().filter((d) => isSetting(d) && d.store === "updates");
const named = new Set(declared.flatMap((d) => placesOf(d).flatMap((p) => p.by ?? [])));
const callers = () => [...new Set([...importersOf(sources, OWNER_MODULE, READ_POINT), ...importersOf(sources, LIVE.module, LIVE.names)])].filter((m) => m !== OWNER).sort();
/** Every read of the read point answers all three settings (one file holds them). */
const READERS: Record<string, (use: Use) => readonly Id[]> = Object.fromEntries([...READ_POINT, ...LIVE.names].map((n) => [n, () => IDS]));

describe("the updates form has one read point", () => {
  test("only the owner reaches the owner's readers or opens updates.json", () => {
    assert.deepEqual(reachBeyond(sources, OWNER, { readPoint: READ_POINT, any: ANY, per: PER }), [], "read the Updates form through server/updates/state.ts updatesSettingsInForce or readUpdatesFile");
    for (const m of Object.keys(PER)) assert.ok(sources.find((f) => f.path === m)?.found.some((i) => i.from === OWNER_MODULE), `${m} still imports the owner`);
    const name = /["'`](?:[^"'`\n]*\/)?updates\.json["'`]/;
    const naming = sources.filter((f) => f.path !== OWNER && name.test(f.text)).map((f) => f.path);
    assert.deepEqual(naming.filter((m) => !NAMES_FILE[m]), [], "only the owner opens updates.json");
    for (const m of Object.keys(NAMES_FILE)) assert.ok(naming.includes(m), `${m} still names the file`);
    assert.ok(name.test(sources.find((f) => f.path === OWNER)!.text), "the file scan finds the owner's own read");
    const live = sources.find((f) => f.path === `${LIVE.module}.ts`);
    assert.ok(live && /export function updates\(/.test(live.text), "the live manager module still exports updates()");
  });

  test("every caller of the read point is a place a declaration names", () => {
    const found = callers();
    assert.deepEqual(found.filter((m) => !named.has(m)), [], "a module that follows the Updates form is one of its places: add it to the follower's by");
    assert.ok(found.includes("server/updates/manager.ts"), "the manager calls readUpdatesFile");
    for (const m of importersOf(sources, LIVE.module, LIVE.names)) assert.ok(found.includes(m), `${m} calls the live updates() manager`);
  });

  test("each setting a caller reads through the read point is one it is a place of", () => {
    const stray = callers().flatMap((m) => {
      const src = sources.find((f) => f.path === m)!;
      const taken = src.found.filter((i) => i.from === OWNER_MODULE || i.from === LIVE.module).flatMap((i) => i.names);
      return readsThrough(src.text, READERS, taken)
        .filter((id) => !placesOf(SETTINGS.find((d) => d.id === id)!).some((p) => p.by?.includes(m)))
        .map((id) => `${m}: ${id}`);
    });
    assert.deepEqual(stray, [], "a module that reads the Updates form is one of its places");
  });

  test("readUpdatesFile answers its settings through updatesSettingsInForce from one read", () => {
    const src = readFileSync(join(import.meta.dirname, "..", "..", "server", "updates", "state.ts"), "utf8");
    const body = reachableBody(src, "readUpdatesFile", ["updatesSettingsInForce"]);
    assert.match(body, /updatesSettingsInForce\(path, raw\)/, "readUpdatesFile hands its parsed document to the read point");
    assert.equal((body.match(/\brawUpdates\(/g) ?? []).length, 1, "one read of updates.json");
  });
});
