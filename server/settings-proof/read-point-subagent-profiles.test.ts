// Settings → Profiles' helper library (`subagent-profiles` store, <agent dir>/subagent-profiles.json), one read point
// (rule R3, the template of read-point-session-titles.test.ts): profiles.helpers' value in force comes from
// pi-config/extensions/subagents/subagent-profiles.ts subagentProfilesInForce, read afresh at every call, and the
// owner's readers (readSubagentProfiles, loadSubagentProfiles, profilesReader, resolveSubagents) answer through the same
// strict whole-file read. The owner is pi-config's (self-contained: built-ins and its own siblings only). Generated
// per list: save A through the owner's writer (writeSubagentProfiles), read; save B, read; rewrite the file by hand, in
// place, keeping its time, size and inode, read. A cached answer anywhere on the path fails at the second save or the
// hand edit. Then what is stored and why: a missing file is the empty library; a valid file, empty list included, is
// stored; a file that is there and can't be read or parsed is the older helper files as one profile (inherited, from
// "the older helper files"); each directory's file is its own. Then the scans: only the owner opens
// subagent-profiles.json, callers are declared places or show-only, and each setting a caller reads is one it is a place
// of.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, test } from "node:test";
import { isAction, isSetting, placesOf, settingsList, STORES, type Setting, type Store } from "../../shared/settings";
import { builtinHelpers } from "../../pi-config/extensions/subagents/builtin-profiles.ts";
import {
  legacyProfile,
  loadSubagentProfiles,
  profilesReader,
  readProfilesDefault,
  readSubagentProfiles,
  resolveSubagents,
  subagentProfilesInForce,
  writeSubagentProfiles,
  type SubagentProfile,
  type SubagentProfilesInForce,
} from "../../pi-config/extensions/subagents/subagent-profiles.ts";
import { readsThrough, type Use } from "./read-point-picks.test.helper";
import { handEdit, importersOf, pairs, productSources, reachBeyond } from "./read-point.test.helper";

type Id = keyof SubagentProfilesInForce;
const ID = "profiles.helpers";
const SETTINGS = settingsList().filter((d): d is Setting => isSetting(d) && d.store === "subagent-profiles");
const dirs: string[] = [];
const freshDir = (): string => {
  const dir = mkdtempSync(join(tmpdir(), "sova-subp-read-point-"));
  dirs.push(dir);
  return dir;
};
after(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});
const fileOf = (dir: string) => join(dir, "subagent-profiles.json");
const mkProfile = (id: string, name: string, builtin: "claude" | "openai" = "claude"): SubagentProfile => ({ ...builtinHelpers(builtin), id, name });
const PROFILE_A = mkProfile("alpha", "Alpha");
const PROFILE_B = mkProfile("beta", "Beta", "openai");
const SENTINEL = mkProfile("sentinel", "Sentinel");
const VALUES: SubagentProfile[][] = [[], [PROFILE_A], [PROFILE_A, PROFILE_B]];

/** Save through the owner's writer (writeSubagentProfiles). */
function save(dir: string, profiles: SubagentProfile[]): void {
  writeSubagentProfiles(dir, { version: 1, profiles });
}

/** Each way the library is read: the read point, the owner's readers and a chat's resolution. */
function reads(dir: string) {
  const p = subagentProfilesInForce(dir)[ID];
  const loaded = loadSubagentProfiles(dir);
  const reader = profilesReader(dir)().profiles;
  return {
    subagentProfilesInForce: { value: p.value, why: p.why, stored: p.stored, ...(p.from ? { from: p.from } : {}) },
    "loadSubagentProfiles (the library read)": loaded.state === "ok" ? loaded.value.profiles : loaded.state,
    "profilesReader (a chat's modes read)": reader.state === "ok" ? reader.value.profiles : reader.state,
  };
}
const all = (v: unknown) => ({
  subagentProfilesInForce: { value: v, why: "stored", stored: v },
  "loadSubagentProfiles (the library read)": v,
  "profilesReader (a chat's modes read)": v,
});

describe("the helper library's read point follows every write", () => {
  test("the store is the one the declarations name, its owner the read point's module, its one setting the library", () => {
    assert.equal((STORES["subagent-profiles"] as Store).owner, "pi-config/extensions/subagents/subagent-profiles.ts");
    assert.deepEqual(SETTINGS.map((d) => d.id), [ID]);
  });

  for (const [a, b] of pairs(VALUES))
    test(`save ${JSON.stringify(a.map((p) => p.id))}, save ${JSON.stringify(b.map((p) => p.id))}, edit by hand back`, () => {
      const dir = freshDir();
      save(dir, [SENTINEL]);
      save(dir, a);
      assert.deepEqual(reads(dir), all(a), "after the first save");
      save(dir, b);
      writeFileSync(fileOf(dir), `${readFileSync(fileOf(dir), "utf8")}${" ".repeat(2048)}`);
      const edited = handEdit(fileOf(dir), (doc) => ({ ...doc, profiles: a }), () => reads(dir));
      assert.deepEqual(edited.before, all(b), "after the second save");
      assert.deepEqual(edited.after, all(a), "after the hand edit");
    });
});

describe("the helper library's read point says what is stored and why", () => {
  test("missing is the empty library; valid is stored; a file that can't be read is inherited from the older helper files", () => {
    const dir = freshDir();
    assert.deepEqual(subagentProfilesInForce(dir)[ID], { value: [], why: "default", stored: undefined });
    assert.deepEqual(loadSubagentProfiles(dir), { state: "ok", file: fileOf(dir), value: { version: 1, profiles: [] }, absent: true });
    const inherited = { value: [legacyProfile(dir)], why: "inherited", stored: undefined, from: "the older helper files" };
    for (const text of [
      "not json",
      "{",
      "null",
      "[]",
      JSON.stringify({ version: 2, profiles: [] }),
      JSON.stringify({ version: 1, profiles: "x" }),
      JSON.stringify({ version: 1, profiles: [{ id: "Bad", name: "Bad" }] }),
      JSON.stringify({ version: 1, profiles: [PROFILE_A, { ...PROFILE_B, id: PROFILE_A.id }] }),
      JSON.stringify({ version: 1, profiles: [PROFILE_A, { ...PROFILE_B, name: PROFILE_A.name }] }),
      JSON.stringify({ version: 1, profiles: [], extra: 1 }),
    ]) {
      writeFileSync(fileOf(dir), text);
      assert.deepEqual(subagentProfilesInForce(dir), { [ID]: inherited }, text);
      assert.equal(readSubagentProfiles(dir).state, "malformed", text);
      assert.equal(loadSubagentProfiles(dir).state, "malformed", text);
      assert.equal(resolveSubagents(dir, undefined, loadSubagentProfiles(dir), readProfilesDefault(dir), null).source, "legacy", `a chat falls to the older helper files for ${text}`);
    }
    writeFileSync(fileOf(dir), JSON.stringify({ version: 1, profiles: [] }));
    assert.deepEqual(subagentProfilesInForce(dir)[ID], { value: [], why: "stored", stored: [] });
    assert.equal(readSubagentProfiles(dir).state, "ok");
    writeFileSync(fileOf(dir), JSON.stringify({ version: 1, profiles: [PROFILE_A] }));
    assert.deepEqual(subagentProfilesInForce(dir)[ID], { value: [PROFILE_A], why: "stored", stored: [PROFILE_A] });
  });

  test("each directory's library is its own and the read point reads it afresh", () => {
    const one = freshDir();
    const two = freshDir();
    save(one, [PROFILE_A]);
    assert.deepEqual(subagentProfilesInForce(one)[ID].value, [PROFILE_A]);
    assert.deepEqual(subagentProfilesInForce(two)[ID], { value: [], why: "default", stored: undefined });
    save(two, [PROFILE_B]);
    assert.deepEqual(subagentProfilesInForce(two)[ID].value, [PROFILE_B]);
    assert.deepEqual(subagentProfilesInForce(one)[ID].value, [PROFILE_A], "another directory's library is its own");
    writeFileSync(fileOf(one), JSON.stringify({ version: 1, profiles: [] }));
    assert.deepEqual(subagentProfilesInForce(one)[ID].value, [], "read afresh on every call");
  });
});

// ── The scan ────────────────────────────────────────────────────────────────

const OWNER = "pi-config/extensions/subagents/subagent-profiles.ts";
const OWNER_MODULE = "pi-config/extensions/subagents/subagent-profiles";
/** The read point and the owner's readers built on the same whole-file read. */
const READ_POINT = ["subagentProfilesInForce", "readSubagentProfiles", "loadSubagentProfiles", "profilesReader", "resolveSubagents"];
/** What any module may take from the owner beside the read point: types, parser, helpers, paths and the writers. */
const ANY = [
  "NO_HELPER_PROFILE_FLAG", "OFF_PROFILE_ID", "PICK_ENTRY_TYPE", "PickEntryData", "ProfilesState", "ResolvedSubagents", "SEEDED_MTIME_MS",
  "SubagentProfile", "SubagentProfilesFile", "TeamsSetting", "builtinFallback", "helperProfileOf", "idFor", "isProfileId", "nameError",
  "normalizePick", "parseSubagentProfiles", "pickEntryFor", "pickableHelpers", "profileProviders", "profileSlots", "profileWorkers",
  "profilesDefaultOf", "readProfilesDefault", "restorePick", "seedReviewer", "shortModel", "workerProvider", "writeProfilesDefault",
  "writeSubagentProfiles",
];
/** Modules that may take more from the owner: none. */
const PER: Record<string, { names: string[]; why: string }> = {};
/** Product modules that name subagent-profiles.json outside the owner, and why none of them opens the library behind the read point. */
const NAMES_FILE: Record<string, string> = {
  "server/first-start.ts": "checks whether a state file exists at the first start of Sova; reads no content",
  "server/joined-profiles.ts": "the listing's header comment names the library path; the listing reads through loadSubagentProfiles",
  "server/sova-settings.ts": "names the file for the Create chat card; the card reads through server/subagent-profiles.ts and checks with the owner's strict parse",
  "server/sync/docs.ts": "the mesh's document list names the synced file and its strict check; the sync reads through the owner's parse",
  "server/testing/hermetic-server.ts": "the hermetic test server writes a fixture library before any server starts; reads nothing",
  "src/components/ProfilesSettings.tsx": "the Settings page's Stored-in line names the file's path as text; never opens it",
  "pi-config/extensions/subagents/builtin-profiles.ts": "the extension's header comment notes built-ins are never stored there; it reads no library file",
  "shared/settings/profiles.ts": "the screen's declarations, in their header",
  "shared/settings/stores.ts": "the store's declaration",
};
/** Callers that only show or edit the library, and why. */
const SHOW_ONLY: Record<string, { shows: "all"; why: string }> = {
  "server/joined-profiles.ts": { shows: "all", why: "the profile listings Settings → Profiles and the pickers show: joins your profiles with the helper library" },
  "server/profile-editor.ts": { shows: "all", why: "Settings → Profiles' editor reads both halves and the default to write them" },
  "server/profile-editor-routes.ts": { shows: "all", why: "Settings → Profiles' save routes, and the mode menu's Save Current As Profile, Update and Make Default: read the library to answer and write it" },
  "server/projects/runtime-routes.ts": { shows: "all", why: "a verb run's carry-on chat whose build recorded no mode starts in the host's coding default (hostDefaultMode, codingDefaultProfile): the helper library reaches it only as the default profile, a place declared there" },
  "server/app.ts": { shows: "all", why: "composition root: Settings → Profiles' helper library GET (a chat's pick, read for the page) and its Restore Previous Library route show and restore the library" },
  "server/sova-settings.ts": { shows: "all", why: "a Create chat's settings card reads and writes the library as the screen does" },
};
/** Helper readers of the library beside the owner: modules that hand it out through the owner's readers. */
const HELPER_READERS: { module: string; names: string[] }[] = [
  { module: "server/joined-profiles", names: ["joinedProfiles", "findJoined", "buildJoined"] },
  { module: "server/subagent-profiles", names: ["subagentProfilesInfo", "restoreReplacedProfiles"] },
  { module: "server/coding-default-profile", names: ["codingDefaultProfile", "namedCodingProfile"] },
  { module: "server/project-coding-mode", names: ["hostDefaultMode", "checkedCodingModeChoice", "withNamedProfile", "profileWords"] },
];

const sources = productSources();
const declared = settingsList().filter((d) => (isSetting(d) || isAction(d)) && d.store === "subagent-profiles");
const named = new Set(declared.flatMap((d) => placesOf(d).flatMap((p) => p.by ?? [])));
const callers = () => [...new Set([...importersOf(sources, OWNER_MODULE, READ_POINT), ...HELPER_READERS.flatMap((r) => importersOf(sources, r.module, r.names))])].filter((m) => m !== OWNER).sort();
/** Every read of the read point is the one setting the library keeps; a helper reader answers the same setting. */
const READERS: Record<string, (use: Use) => readonly Id[]> = {
  ...Object.fromEntries(READ_POINT.map((n) => [n, () => [ID as Id]])),
  ...Object.fromEntries(HELPER_READERS.flatMap((r) => r.names.map((n) => [n, () => [ID as Id]]))),
};

describe("the helper library has one read point", () => {
  test("only the owner reaches the owner's readers or opens subagent-profiles.json", () => {
    assert.deepEqual(reachBeyond(sources, OWNER, { readPoint: READ_POINT, any: ANY, per: PER }), [], "read the helper library through pi-config/extensions/subagents/subagent-profiles.ts subagentProfilesInForce or its readers");
    const name = /["'`](?:[^"'`\n]*\/)?subagent-profiles\.json["'`]/;
    const naming = sources.filter((f) => f.path !== OWNER && name.test(f.text)).map((f) => f.path);
    assert.deepEqual(naming.filter((m) => !NAMES_FILE[m]), [], "only the owner opens subagent-profiles.json");
    for (const m of Object.keys(NAMES_FILE)) assert.ok(naming.includes(m), `${m} still names the file`);
    assert.ok(name.test(sources.find((f) => f.path === OWNER)!.text), "the file scan finds the owner's own read");
  });

  test("every caller of the read point is a place a declaration names, or show-only", () => {
    const found = callers();
    assert.deepEqual(found.filter((m) => !named.has(m) && !SHOW_ONLY[m]), [], "a module that follows the helper library is one of its places: add it to the follower's by");
    for (const m of [
      "pi-config/extensions/subagents/index.ts",
      "server/align-settings.ts",
      "server/coding-default-profile.ts",
      "server/default-profile.ts",
      "server/modes/engine.ts",
      "server/playbook-runs/env.ts",
      "server/session-profile-routes.ts",
      "server/session-profile.ts",
      "server/subagent-profiles.ts",
      "server/joined-profiles.ts",
      "server/profile-editor.ts",
    ])
      assert.ok(found.includes(m), `${m} calls the read point`);
    for (const r of HELPER_READERS) {
      assert.ok(sources.some((f) => f.path === `${r.module}.ts`), `${r.module} is still a helper reader`);
      assert.ok(importersOf(sources, r.module, r.names).some((m) => found.includes(m)), `${r.module}'s helper readers have callers the scan holds`);
    }
  });

  test("each setting a caller reads through the read point is one it is a place of, or one it only shows", () => {
    const stray = callers()
      .filter((m) => !SHOW_ONLY[m])
      .flatMap((m) => {
        const src = sources.find((f) => f.path === m)!;
        const taken = src.found.filter((i) => i.from === OWNER_MODULE || HELPER_READERS.some((r) => r.module === i.from)).flatMap((i) => i.names);
        return readsThrough(src.text, READERS, taken)
          .filter((id) => !named.has(m))
          .map((id) => `${m}: ${id}`);
      });
    assert.deepEqual(stray, [], "a module that reads the helper library is one of its places");
  });
});
