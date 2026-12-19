// Settings → Profiles' default (`default-profile` store, <state root>/default-profile.json), one read point (rule R3, the
// template of read-point-session-titles.test.ts): profiles.default's value in force comes from
// server/default-profile.ts defaultProfileInForce, read afresh at every call, and readDefaultProfileFile (the default
// resolution's read: resolveDefaultProfile and defaultAmong) answers through the same file read. Generated over sample
// defaults: save A through the owner's writer (writeDefaultProfileFile), read; save B, read; rewrite the file by hand,
// in place, keeping its time, size and inode, read. A cached answer anywhere on the path fails at the second save or the
// hand edit. Then what is stored and why: a missing, unreadable or malformed file holds no choice (null); an older
// build's "off" is not a choice; a valid file naming a profile is stored; each file as the argument. Then the scans:
// only the owner opens default-profile.json, callers are declared places or show-only, and each setting a caller reads
// is one it is a place of.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, test } from "node:test";
import { isSetting, placesOf, settingsList, STORES, type Setting, type Store } from "../../shared/settings";
import { defaultProfileInForce, readDefaultProfileFile, writeDefaultProfileFile, type DefaultProfileInForce } from "../default-profile";
import { readsThrough, type Use } from "./read-point-picks.test.helper";
import { handEdit, importersOf, pairs, productSources, reachBeyond } from "./read-point.test.helper";

type Id = keyof DefaultProfileInForce;
const ID = "profiles.default";
const SETTINGS = settingsList().filter((d): d is Setting => isSetting(d) && d.store === "default-profile");
const dirs: string[] = [];
const freshDir = (): string => {
  const dir = mkdtempSync(join(tmpdir(), "sova-dp-read-point-"));
  dirs.push(dir);
  return dir;
};
after(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});
const fileOf = (dir: string) => join(dir, "default-profile.json");
const VALUES = ["mine", "work"];

/** Save through the owner's writer (writeDefaultProfileFile). */
function save(dir: string, profile: string): void {
  writeDefaultProfileFile(profile, fileOf(dir));
}

/** Each way the default is read: the read point and the owner's default-file reader. */
function reads(dir: string) {
  const p = defaultProfileInForce(fileOf(dir))[ID];
  const read = readDefaultProfileFile(fileOf(dir));
  return {
    defaultProfileInForce: { value: p.value, why: p.why, stored: p.stored },
    "readDefaultProfileFile (the resolution's read)": read.state === "ok" ? read.profile : read.state,
  };
}
const all = (v: unknown) => ({ defaultProfileInForce: { value: v, why: "stored", stored: v }, "readDefaultProfileFile (the resolution's read)": v });

describe("the default profile's read point follows every write", () => {
  test("the store is the one the declarations name, its owner the read point's module, its one setting the default", () => {
    assert.equal((STORES["default-profile"] as Store).owner, "server/default-profile.ts");
    assert.deepEqual(SETTINGS.map((d) => d.id), [ID]);
  });

  for (const [a, b] of pairs(VALUES))
    test(`save ${a}, save ${b}, edit by hand back to ${a}`, () => {
      const dir = freshDir();
      save(dir, a);
      assert.deepEqual(reads(dir), all(a), "after the first save");
      save(dir, b);
      writeFileSync(fileOf(dir), `${readFileSync(fileOf(dir), "utf8")}${" ".repeat(128)}`);
      const edited = handEdit(fileOf(dir), (doc) => ({ ...doc, profile: a }), () => reads(dir));
      assert.deepEqual(edited.before, all(b), "after the second save");
      assert.deepEqual(edited.after, all(a), "after the hand edit");
    });
});

describe("the default profile's read point says what is stored and why", () => {
  test("a missing, unreadable or malformed file holds no choice; an older build's off is no choice; a valid file is stored", () => {
    const dir = freshDir();
    const defaults = { defaultProfileInForce: { value: null, why: "default", stored: undefined }, "readDefaultProfileFile (the resolution's read)": "absent" };
    assert.deepEqual(reads(dir), defaults);
    for (const text of [
      "not json",
      "{",
      "null",
      "[]",
      JSON.stringify({ version: 2, profile: "mine" }),
      JSON.stringify({ version: 1, profile: "" }),
      JSON.stringify({ version: 1, profile: 3 }),
    ]) {
      writeFileSync(fileOf(dir), text);
      const p = defaultProfileInForce(fileOf(dir))[ID];
      assert.deepEqual({ value: p.value, why: p.why, stored: p.stored }, { value: null, why: "default", stored: undefined }, text);
      const read = readDefaultProfileFile(fileOf(dir));
      assert.equal(read.state, "malformed", text);
      assert.ok(read.state === "malformed" && read.error, text);
    }
    writeFileSync(fileOf(dir), JSON.stringify({ version: 1, profile: "off" }));
    assert.deepEqual(defaultProfileInForce(fileOf(dir))[ID], { value: null, why: "default", stored: undefined }, "an older build's off is not a choice");
    assert.deepEqual(readDefaultProfileFile(fileOf(dir)), { state: "ok", profile: "off" });
    writeFileSync(fileOf(dir), JSON.stringify({ version: 1, profile: "mine" }));
    assert.deepEqual(defaultProfileInForce(fileOf(dir))[ID], { value: "mine", why: "stored", stored: "mine" });
    assert.deepEqual(readDefaultProfileFile(fileOf(dir)), { state: "ok", profile: "mine" });
  });

  test("each file is its own and the read point reads it afresh", () => {
    const one = freshDir();
    const two = freshDir();
    save(one, "mine");
    assert.equal(defaultProfileInForce(fileOf(one))[ID].value, "mine");
    assert.deepEqual(defaultProfileInForce(fileOf(two))[ID], { value: null, why: "default", stored: undefined });
    save(two, "work");
    assert.equal(defaultProfileInForce(fileOf(two))[ID].value, "work");
    assert.equal(defaultProfileInForce(fileOf(one))[ID].value, "mine", "another file's default is its own");
    writeFileSync(fileOf(one), JSON.stringify({ version: 1, profile: "off" }));
    assert.equal(defaultProfileInForce(fileOf(one))[ID].value, null, "read afresh on every call");
  });
});

// ── The scan ────────────────────────────────────────────────────────────────

const OWNER = "server/default-profile.ts";
const OWNER_MODULE = "server/default-profile";
/** The read point and the owner's default readers. */
const READ_POINT = ["defaultProfileInForce", "readDefaultProfileFile", "resolveDefaultProfile"];
/** What any module may take from the owner beside the read point: types, helpers and the writer. */
const ANY = [
  "DEFAULT_PROFILE_FILE_NAME", "DefaultFileState", "DefaultRefusal", "NO_DEFAULT_ROW", "defaultAmong", "defaultProfileFile", "giveUpModel",
  "giveUpModes", "isNoDefault", "newChatStarts", "resetDefaultTo", "startsBase", "writeDefaultProfileFile", "writeOlderDefaults",
  "chooseDefaultProfile",
];
/** Modules that may take more from the owner: none. */
const PER: Record<string, { names: string[]; why: string }> = {};
/** Product modules that name default-profile.json outside the owner, and why none of them opens the file behind the read point. */
const NAMES_FILE: Record<string, string> = {
  "server/first-start.ts": "checks whether a state file exists at the first start of Sova; reads no content",
  "shared/settings/profiles.ts": "the screen's declarations, in their header",
  "shared/settings/stores.ts": "the store's declaration",
};
/** Callers that only show or edit the default, and why. */
const SHOW_ONLY: Record<string, { shows: "all"; why: string }> = {
  "server/profile-editor.ts": { shows: "all", why: "Settings → Profiles' editor reads both halves and the default to write them" },
  "server/profile-editor-routes.ts": { shows: "all", why: "Settings → Profiles' save routes and the mode menu's Make Default write the default file" },
};
/** Helper readers of the default profile beside the owner: modules that hand it out through the owner's readers. */
const HELPER_READERS: { module: string; names: string[] }[] = [
  { module: "server/coding-default-profile", names: ["codingDefaultProfile"] },
  { module: "server/project-coding-mode", names: ["hostDefaultMode", "checkedCodingModeChoice", "defaultProfileName"] },
];

const sources = productSources();
const declared = settingsList().filter((d) => isSetting(d) && d.store === "default-profile");
const named = new Set(declared.flatMap((d) => placesOf(d).flatMap((p) => p.by ?? [])));
const callers = () => [...new Set([...importersOf(sources, OWNER_MODULE, READ_POINT), ...HELPER_READERS.flatMap((r) => importersOf(sources, r.module, r.names))])].filter((m) => m !== OWNER).sort();
/** Every read of the read point is the one setting the file keeps; a helper reader answers the same setting. */
const READERS: Record<string, (use: Use) => readonly Id[]> = {
  ...Object.fromEntries(READ_POINT.map((n) => [n, () => [ID as Id]])),
  ...Object.fromEntries(HELPER_READERS.flatMap((r) => r.names.map((n) => [n, () => [ID as Id]]))),
};

describe("the default profile has one read point", () => {
  test("only the owner reaches the owner's readers or opens default-profile.json", () => {
    assert.deepEqual(reachBeyond(sources, OWNER, { readPoint: READ_POINT, any: ANY, per: PER }), [], "read the default profile through server/default-profile.ts defaultProfileInForce or readDefaultProfileFile");
    const name = /["'`](?:[^"'`\n]*\/)?default-profile\.json["'`]/;
    const naming = sources.filter((f) => f.path !== OWNER && name.test(f.text)).map((f) => f.path);
    assert.deepEqual(naming.filter((m) => !NAMES_FILE[m]), [], "only the owner opens default-profile.json");
    for (const m of Object.keys(NAMES_FILE)) assert.ok(naming.includes(m), `${m} still names the file`);
    assert.ok(name.test(sources.find((f) => f.path === OWNER)!.text), "the file scan finds the owner's own read");
  });

  test("every caller of the read point is a place a declaration names, or show-only", () => {
    const found = callers();
    assert.deepEqual(found.filter((m) => !named.has(m) && !SHOW_ONLY[m]), [], "a module that follows the default profile is one of its places: add it to the follower's by");
    for (const m of ["server/coding-default-profile.ts", "server/default-start.ts", "server/profile-switch.ts", "server/session-profile-routes.ts", "server/profile-editor.ts", "server/profile-editor-routes.ts"])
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
          .filter((id) => !placesOf(SETTINGS.find((d) => d.id === id)!).some((p) => p.by?.includes(m)))
          .map((id) => `${m}: ${id}`);
      });
    assert.deepEqual(stray, [], "a module that reads the default profile is one of its places");
  });
});
