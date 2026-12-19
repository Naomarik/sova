// Settings → Profiles' own profiles (`session-profiles` store, <state root>/session-profiles.json), one read point (rule
// R3, the template of read-point-session-titles.test.ts): profiles.yours' value in force comes from
// server/profiles-store.ts sessionProfilesInForce, read afresh at every call, and readProfiles (the listings' read)
// answers through it. Generated over sample profile lists: save A through the owner's writer (changeProfiles), read;
// save B, read; rewrite the file by hand, in place, keeping its time, size and inode, read. A cached answer anywhere on
// the path fails at the second save or the hand edit. Then what is stored and why: a missing file holds none; a valid
// file, an empty list included, is stored; a malformed file answers the default with readProfiles' refusal sentence in
// `from`; each file as the argument. Then the scans: only the owner opens session-profiles.json, callers are declared
// places or show-only, and each setting a caller reads is one it is a place of.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, test } from "node:test";
import { isSetting, placesOf, settingsList, STORES, type Setting, type Store } from "../../shared/settings";
import { parseProfile, type Profile } from "../../shared/profiles";
import { changeProfiles, readProfiles, sessionProfilesInForce, type SessionProfilesInForce } from "../profiles-store";
import { readsThrough, type Use } from "./read-point-picks.test.helper";
import { handEdit, importersOf, pairs, productSources, reachBeyond } from "./read-point.test.helper";

type Id = keyof SessionProfilesInForce;
const ID = "profiles.yours";
const SETTINGS = settingsList().filter((d): d is Setting => isSetting(d) && d.store === "session-profiles");
const dirs: string[] = [];
const freshDir = (): string => {
  const dir = mkdtempSync(join(tmpdir(), "sova-sp-read-point-"));
  dirs.push(dir);
  return dir;
};
after(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});
const fileOf = (dir: string) => join(dir, "session-profiles.json");
const mkProfile = (id: string, label: string, extra: Record<string, unknown> = {}): Profile => {
  const parsed = parseProfile({ id, label, icon: "wrench", ...extra });
  assert.ok(!("error" in parsed), "valid sample profile");
  return parsed;
};
const PROFILE_A = mkProfile("alpha", "Alpha");
const PROFILE_B = mkProfile("beta", "Beta", { mode: "delegate", model: "prov/one" });
const SENTINEL = mkProfile("sentinel", "Sentinel");
const VALUES: Profile[][] = [[], [PROFILE_A], [PROFILE_A, PROFILE_B]];

/** Save through the owner's writer (changeProfiles). */
function save(dir: string, profiles: Profile[]): void {
  changeProfiles(() => profiles.map((p) => ({ ...p })), fileOf(dir));
}

/** Each way the profiles are read: the read point and the listings' readProfiles. */
function reads(dir: string) {
  const p = sessionProfilesInForce(fileOf(dir))[ID];
  const read = readProfiles(fileOf(dir));
  return {
    sessionProfilesInForce: { value: p.value, why: p.why, stored: p.stored },
    "readProfiles (the listings' read)": read.ok ? read.file.profiles : read.error,
  };
}
const all = (v: unknown) => ({ sessionProfilesInForce: { value: v, why: "stored", stored: v }, "readProfiles (the listings' read)": v });

describe("your profiles' read point follows every write", () => {
  test("the store is the one the declarations name, its owner the read point's module, its one setting your profiles", () => {
    assert.equal((STORES["session-profiles"] as Store).owner, "server/profiles-store.ts");
    assert.deepEqual(SETTINGS.map((d) => d.id), [ID]);
  });

  for (const [a, b] of pairs(VALUES))
    test(`save ${JSON.stringify(a.map((p) => p.id))}, save ${JSON.stringify(b.map((p) => p.id))}, edit by hand back`, () => {
      const dir = freshDir();
      mkdirSync(dir, { recursive: true });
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

describe("your profiles' read point says what is stored and why", () => {
  test("a missing file holds none; a valid file, empty included, is stored; a malformed one answers the default with readProfiles' refusal", () => {
    const dir = freshDir();
    assert.deepEqual(sessionProfilesInForce(fileOf(dir))[ID], { value: [], why: "default", stored: undefined });
    assert.deepEqual(readProfiles(fileOf(dir)), { ok: true, file: { version: 1, profiles: [] } }, "no file lists none of yours");
    for (const text of [
      "not json",
      "{",
      "null",
      "[]",
      JSON.stringify({ version: 2, profiles: [] }),
      JSON.stringify({ version: 1, profiles: "x" }),
      JSON.stringify({ version: 1, profiles: [{ id: "Bad", label: "Bad" }] }),
      JSON.stringify({ version: 1, profiles: [{ id: "same", label: "One" }, { id: "same", label: "Two" }] }),
      JSON.stringify({ version: 1, profiles: [{ id: "same", label: "Same" }, { id: "same", label: "same" }] }),
    ]) {
      writeFileSync(fileOf(dir), text);
      const point = sessionProfilesInForce(fileOf(dir))[ID];
      assert.deepEqual({ value: point.value, why: point.why, stored: point.stored }, { value: [], why: "default", stored: undefined }, text);
      const read = readProfiles(fileOf(dir));
      assert.equal(read.ok, false, text);
      assert.equal(!read.ok && read.error, point.from, `the read point carries readProfiles' sentence for ${text}`);
      assert.match(point.from ?? "", /can't be read .*so your profiles aren't listed/);
    }
    writeFileSync(fileOf(dir), JSON.stringify({ version: 1, profiles: [] }));
    assert.deepEqual(sessionProfilesInForce(fileOf(dir))[ID], { value: [], why: "stored", stored: [] });
    writeFileSync(fileOf(dir), JSON.stringify({ version: 1, profiles: [PROFILE_A] }));
    assert.deepEqual(sessionProfilesInForce(fileOf(dir))[ID], { value: [PROFILE_A], why: "stored", stored: [PROFILE_A] });
    assert.deepEqual(readProfiles(fileOf(dir)), { ok: true, file: { version: 1, profiles: [PROFILE_A] } });
  });

  test("each file is its own and the read point reads it afresh", () => {
    const one = freshDir();
    const two = freshDir();
    save(one, [PROFILE_A]);
    assert.deepEqual(sessionProfilesInForce(fileOf(one))[ID].value, [PROFILE_A]);
    assert.deepEqual(sessionProfilesInForce(fileOf(two))[ID], { value: [], why: "default", stored: undefined });
    save(two, [PROFILE_B]);
    assert.deepEqual(sessionProfilesInForce(fileOf(two))[ID].value, [PROFILE_B]);
    assert.deepEqual(sessionProfilesInForce(fileOf(one))[ID].value, [PROFILE_A], "another file's profiles are its own");
    writeFileSync(fileOf(one), JSON.stringify({ version: 1, profiles: [] }));
    assert.deepEqual(sessionProfilesInForce(fileOf(one))[ID].value, [], "read afresh on every call");
  });
});

// ── The scan ────────────────────────────────────────────────────────────────

const OWNER = "server/profiles-store.ts";
const OWNER_MODULE = "server/profiles-store";
/** The read point and the owner's readers. */
const READ_POINT = ["sessionProfilesInForce", "readProfiles", "parseProfilesFile"];
/** What any module may take from the owner beside the read point: the path and types. */
const ANY = ["profilesFile", "addProfile", "profileIdFor", "ProfilesRead", "NewProfile"];
/** Modules that may take more from the owner, the names, and why. */
const PER: Record<string, { names: string[]; why: string }> = {
  "server/profile-editor.ts": { names: ["changeProfiles"], why: "Settings → Profiles' editor saves, renames, adds, duplicates and deletes through the owner's writer" },
};
/** Product modules that name session-profiles.json outside the owner, and why none of them opens the file. */
const NAMES_FILE: Record<string, string> = {
  "server/first-start.ts": "checks whether a state file exists at the first start of Sova; reads no content",
  "server/profile-sources.ts": "the profile listing's header comment names the path; it reads through readProfiles",
  "server/sync/docs.ts": "the mesh's document list names the synced file and its strict check; the sync reads through the owner's parse",
  "src/components/ProfilesSettings.tsx": "the Settings page's Stored-in line names the file's path as text; never opens it",
  "shared/profiles.ts": "the profiles type's header comment names the path",
  "shared/settings/profiles.ts": "the screen's declarations, in their header",
  "shared/settings/stores.ts": "the store's declaration",
};
/** Callers that only show the profiles, and why. */
const SHOW_ONLY: Record<string, { shows: "all"; why: string }> = {
  "server/profile-sources.ts": { shows: "all", why: "the profile listings Settings → Profiles and the pickers show: joins yours with the built-in, project and library ones" },
  "server/joined-profiles.ts": { shows: "all", why: "the profile listings Settings → Profiles and the pickers show: joins your profiles with the built-in, project and helper library ones" },
  "server/profile-editor.ts": { shows: "all", why: "Settings → Profiles' editor: reads your profiles to show and edit them" },
  "server/profile-editor-routes.ts": { shows: "all", why: "Settings → Profiles' save routes: read your profiles to answer and write them through the owner's writer" },
  "server/projects/runtime-routes.ts": { shows: "all", why: "a verb run's carry-on chat whose build recorded no mode starts in the host's coding default (hostDefaultMode over your default profile): your profiles reach it only as profiles.default, a place declared there" },
};
/** Helper readers of your profiles beside the owner: modules that hand them out through readProfiles. */
const HELPER_READERS: { module: string; names: string[] }[] = [
  { module: "server/profile-sources", names: ["profileSources", "findProfile", "profileRefusedWhy"] },
  { module: "server/joined-profiles", names: ["joinedProfiles", "findJoined", "buildJoined"] },
  { module: "server/coding-default-profile", names: ["codingDefaultProfile", "namedCodingProfile"] },
  { module: "server/project-coding-mode", names: ["hostDefaultMode", "checkedCodingModeChoice", "withNamedProfile", "defaultProfileName"] },
];

const sources = productSources();
const declared = settingsList().filter((d) => isSetting(d) && d.store === "session-profiles");
const named = new Set(declared.flatMap((d) => placesOf(d).flatMap((p) => p.by ?? [])));
const callers = () => [...new Set([...importersOf(sources, OWNER_MODULE, READ_POINT), ...HELPER_READERS.flatMap((r) => importersOf(sources, r.module, r.names))])].filter((m) => m !== OWNER).sort();
/** Every read of the read point is the one setting the file keeps; a helper reader answers the same setting. */
const READERS: Record<string, (use: Use) => readonly Id[]> = {
  ...Object.fromEntries(READ_POINT.map((n) => [n, () => [ID as Id]])),
  ...Object.fromEntries(HELPER_READERS.flatMap((r) => r.names.map((n) => [n, () => [ID as Id]]))),
};

describe("your profiles have one read point", () => {
  test("only the owner reaches the owner's readers or opens session-profiles.json", () => {
    assert.deepEqual(reachBeyond(sources, OWNER, { readPoint: READ_POINT, any: ANY, per: PER }), [], "read your profiles through server/profiles-store.ts sessionProfilesInForce or readProfiles");
    for (const m of Object.keys(PER)) assert.ok(sources.find((f) => f.path === m)?.found.some((i) => i.from === OWNER_MODULE), `${m} still imports the owner`);
    const name = /["'`](?:[^"'`\n]*\/)?session-profiles\.json["'`]/;
    const naming = sources.filter((f) => f.path !== OWNER && name.test(f.text)).map((f) => f.path);
    assert.deepEqual(naming.filter((m) => !NAMES_FILE[m]), [], "only the owner opens session-profiles.json");
    for (const m of Object.keys(NAMES_FILE)) assert.ok(naming.includes(m), `${m} still names the file`);
    assert.ok(name.test(sources.find((f) => f.path === OWNER)!.text), "the file scan finds the owner's own read");
  });

  test("every caller of the read point is a place a declaration names, or show-only", () => {
    const found = callers();
    assert.deepEqual(found.filter((m) => !named.has(m) && !SHOW_ONLY[m]), [], "a module that follows your profiles is one of its places: add it to the follower's by");
    for (const m of ["server/coding-default-profile.ts", "server/profile-sources.ts", "server/sync/docs.ts"]) assert.ok(found.includes(m), `${m} calls the read point`);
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
          .filter((id) => !placesOf(SETTINGS.find((d) => d.id === id)!).some((p) => p.by?.includes(m)))
          .map((id) => `${m}: ${id}`);
      });
    assert.deepEqual(stray, [], "a module that reads your profiles is one of its places");
  });
});
