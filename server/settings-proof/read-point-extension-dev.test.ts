// Settings → Extensions' Development mode (`extension-dev` store, <state root>/extension-dev.json), one read point
// (rule R3, the template of read-point-align.test.ts): the records in force come from server/extension-dev.ts
// devModeInForce, and devRecordFor, devRecordOf, devModeOn (the server's reads) and devExtensions (a chat's own process,
// for another state root too) answer through it. Over two records of the same size for the manifest's one extension, one
// for the folder the list names and one for another: save A, read; save B, read; rewrite the file by hand, in place,
// keeping its time, size and inode, read, so a cached answer fails. Then what is stored and why, and a scan over every
// form of import: only the owner opens the file, only the loader changes it, and only a place the declaration names or a
// show-only module calls the read point.
import { scratchAgentDir } from "../testing/scratch-agent-dir.ts";
import assert from "node:assert/strict";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";
import { isSetting, placesOf, settingsList, STORES, type Setting, type Store } from "../../shared/settings";
import { devExtensions, devModeInForce, devModeOn, devRecordFor, devRecordOf, extensionDevFile, type DevModeInForce } from "../extension-dev";
import "../extensions";
import { readsThrough, type Use } from "./read-point-picks.test.helper";
import { handEdit, importersOf, pairs, productSources, reachBeyond } from "./read-point.test.helper";

const SETTINGS = settingsList().filter((d): d is Setting => isSetting(d) && d.store === "extension-dev");
const ID = "extensions.dev-mode";
const EXT_ID = "read-point-ext";
const FOLDER = "/x/read-point-ext";
delete process.env.SOVA_EXTENSIONS_FILE;
writeFileSync(join(scratchAgentDir, "sova", "extensions.json"), JSON.stringify({ version: 1, extensions: [{ id: EXT_ID, title: "Read Point Ext", folder: FOLDER }] }));
const record = (folder: string) => ({ folder, title: "Read Point Ext", at: "2026-12-01T00:00:00.000Z", rev: 7 });
/** For the folder the list names, and for another spelled as long: equal-sized files. */
const VALUES = [{ [EXT_ID]: record(FOLDER) }, { [EXT_ID]: record("/y/read-point-ext") }];

const save = (dev: Record<string, unknown>, file = extensionDevFile()) => writeFileSync(file, `${JSON.stringify({ version: 1, dev }, null, 2)}\n`, { mode: 0o600 });
const reads = () => {
  const p = devModeInForce()[ID];
  return { inForce: { value: p.value, why: p.why, stored: p.stored }, on: devModeOn(EXT_ID), of: devRecordOf(EXT_ID)?.rev, for: devRecordFor(EXT_ID, FOLDER)?.rev, other: devModeOn("other-ext"), folders: devExtensions().map((d) => d.folder) };
};
const expected = (i: number) => {
  const value = VALUES[i]!;
  return { inForce: { value, why: "stored", stored: value }, on: i === 0, of: i === 0 ? 7 : undefined, for: i === 0 ? 7 : undefined, other: false, folders: [value[EXT_ID]!.folder] };
};

describe("Development mode's read point follows every write", () => {
  test("the store is the one the declarations name, its owner the read point's module, its one setting the mode", () => {
    assert.equal((STORES["extension-dev"] as Store).owner, "server/extension-dev.ts");
    assert.deepEqual(SETTINGS.map((d) => d.id), [ID]);
    assert.ok(SETTINGS[0]!.ownerParse, "only its owner reads the records");
  });

  for (const [a, b] of pairs([0, 1]))
    test(`save it for ${a === 0 ? "the listed folder" : "another folder"}, then for ${b === 0 ? "the listed folder" : "another folder"}, edit by hand back`, () => {
      save(VALUES[a]!);
      assert.deepEqual(reads(), expected(a), "after the first save");
      save(VALUES[b]!);
      const edited = handEdit(extensionDevFile(), (doc) => ({ ...doc, dev: VALUES[a] }), reads);
      assert.deepEqual(edited.before, expected(b), "after the second save");
      assert.deepEqual(edited.after, expected(a), "after the hand edit");
    });

  test("no file, unreadable text and another shape have none in it; an empty record is stored; another state root's file is read as asked", () => {
    const none = { value: {}, why: "default", stored: undefined };
    rmSync(extensionDevFile(), { force: true });
    assert.deepEqual(devModeInForce()[ID], none);
    for (const text of ["not json", ...[{ version: 2, dev: VALUES[0] }, { version: 1, dev: [] }, { version: 1, dev: null }, { version: 1 }, null, []].map((d) => JSON.stringify(d))]) {
      writeFileSync(extensionDevFile(), text);
      assert.deepEqual([devModeInForce()[ID], devModeOn(EXT_ID), devExtensions()], [none, false, []], text);
    }
    save({});
    assert.deepEqual(devModeInForce()[ID], { value: {}, why: "stored", stored: {} });
    const root = join(scratchAgentDir, "another-root");
    mkdirSync(root, { recursive: true });
    save(VALUES[1]!, extensionDevFile(root));
    assert.deepEqual(devExtensions(root).map((d) => d.folder), ["/y/read-point-ext"]);
    assert.deepEqual(devExtensions(), []);
  });
});

// ── The scan ────────────────────────────────────────────────────────────────

const OWNER = "server/extension-dev.ts";
const OWNER_MODULE = "server/extension-dev";
/** The read point and the readers built on it. */
const READ_POINT = ["devModeInForce", "devRecordFor", "devRecordOf", "devModeOn", "devExtensions"];
/** What any module may take from the owner beside the read point: the answers' types, where the mode is offered, the file's name, the lines its row and page read, and a page's wait. */
const ANY = ["DevModeInForce", "DevRecord", "DevRev", "devModeOffered", "devStoreRefusal", "extensionDevFile", "devLineOf", "devRevAt", "devPagesOf"];
/** Modules that may take more from the owner, the names, and why. */
const PER: Record<string, { names: string[]; why: string }> = {
  "server/extension-loader.ts": { names: ["recordDevMode", "forgetDevMode", "noteDevChange", "noteDevRefusal", "noteListedFolders", "setDevLine", "bumpDevRev"], why: "the switch, an accepted edit or why one wasn't, a reload, and what ends the mode" },
  "server/extensions.ts": { names: ["setListedFolder"], why: "tells the store which folder the list names" },
};
/** Product modules that name the file outside the owner, and why none of them reads a value from it. */
const NAMES_FILE: Record<string, string> = {
  "shared/settings/stores.ts": "the store's declaration",
};
type Id = keyof DevModeInForce;
/** Callers that only show the mode, the setting they show, and why. */
const SHOW_ONLY: Record<string, { shows: Id[] | "all"; why: string }> = {
  "server/extensions.ts": { shows: [ID], why: "an extension's list item says it is in the mode, and its revision" },
};

const sources = productSources();
const named = new Set(SETTINGS.flatMap((d) => placesOf(d).flatMap((p) => p.by ?? [])));
const callers = () => importersOf(sources, OWNER_MODULE, READ_POINT).filter((m) => m !== OWNER);
/** Every read of the read point is the one setting the store keeps. */
const READERS: Record<string, (use: Use) => readonly Id[]> = Object.fromEntries(READ_POINT.map((n) => [n, () => [ID as Id]]));

describe("Development mode has one read point", () => {
  test("only the owner reaches the owner's readers or opens the file", () => {
    assert.deepEqual(reachBeyond(sources, OWNER, { readPoint: READ_POINT, any: ANY, per: PER }), [], "read the mode through server/extension-dev.ts devModeInForce or a reader built on it");
    for (const m of Object.keys(PER)) assert.ok(sources.find((f) => f.path === m)?.found.some((i) => i.from === OWNER_MODULE), `${m} still imports the owner`);
    const file = /["'`](?:[^"'`\n]*\/)?extension-dev\.json["'`]/;
    const naming = sources.filter((f) => f.path !== OWNER && file.test(f.text)).map((f) => f.path);
    assert.deepEqual(naming.filter((m) => !NAMES_FILE[m]), [], "only the owner opens extension-dev.json");
    for (const m of Object.keys(NAMES_FILE)) assert.ok(naming.includes(m), `${m} still names the file`);
    assert.ok(file.test(sources.find((f) => f.path === OWNER)!.text), "the file scan finds the owner's own read");
  });

  test("every caller of the read point is a place the declaration names, or show-only", () => {
    const found = callers();
    assert.deepEqual(found.filter((m) => !named.has(m) && !SHOW_ONLY[m]), [], "a module that follows the mode is one of its places: add it to the follower's by");
    for (const m of ["server/extensions.ts", "server/extension-loader.ts", "server/extension-link-trust.ts", "server/extension-dev-tool.ts"]) assert.ok(found.includes(m), `${m} calls the read point`);
  });

  test("each setting a caller reads through the read point is one it is a place of, or one it only shows", () => {
    const stray = callers().flatMap((m) => {
      const shows = SHOW_ONLY[m]?.shows;
      const src = sources.find((f) => f.path === m)!;
      const taken = src.found.filter((i) => i.from === OWNER_MODULE).flatMap((i) => i.names);
      return readsThrough(src.text, READERS, taken)
        .filter((id) => shows !== "all" && !shows?.includes(id) && !placesOf(SETTINGS.find((d) => d.id === id)!).some((p) => p.by?.includes(m)))
        .map((id) => `${m}: ${id}`);
    });
    assert.deepEqual(stray, [], "a module that reads the mode is one of its places");
  });
});
