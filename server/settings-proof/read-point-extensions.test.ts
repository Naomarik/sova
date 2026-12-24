// Settings → Extensions' manifest (`extensions` store, <state root>/extensions.json), one read point (rule R3, the
// template of read-point-align.test.ts): the installed list's value in force comes from server/extensions.ts
// extensionsInForce, which every reader in that module (listedExtensions, readExtensions, findExtension, ...) and the
// row's read answer through, read afresh at every call. Generated over the two values of an extension's switch: save
// on (written as the screen's writer, extension-loader.ts changeList, writes the manifest), read; save off, read;
// rewrite the file by hand, in place, keeping its time, size and inode, read. Each step reads the read point, the row's
// read (listedExtensions), the active readers (readExtensions, readExtensionsWithOffers, findExtension,
// installedIdsForKeys, publishedExtensions) and listedIds, listedExtension and the two command readers: an answer
// cached anywhere on the path fails at the second save or the hand edit. Then what is stored and why: no file, unreadable text and every other shape
// hold none (the default, []); an empty manifest is stored; a file given as the argument. Then a scan over every form of
// import: only the owner opens extensions.json, only the list's writer and the two watchers take its path, and only a
// place a declaration of the store names, the row's routes or a show-only module calls the read point.
import { scratchAgentDir } from "../testing/scratch-agent-dir.ts";
import assert from "node:assert/strict";
import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";
import { isAction, isSetting, placesOf, settingsList, STORES, type Setting, type Store } from "../../shared/settings";
import {
  extensionsFile,
  extensionsInForce,
  findExtension,
  installedExtensionCommands,
  installedIdsForKeys,
  listedExtension,
  listedExtensions,
  listedIds,
  overseerExtCommands,
  publishedExtensions,
  readExtensions,
  readExtensionsWithOffers,
} from "../extensions";
import { readsThrough, type Use } from "./read-point-picks.test.helper";
import { handEdit, importersOf, pairs, productSources, reachBeyond } from "./read-point.test.helper";

const SETTINGS = settingsList().filter((d): d is Setting => isSetting(d) && d.store === "extensions");
const ID = "extensions.installed";
const PROBE_ID = "read-point-probe";
const DIST = "/x/read-point-probe/dist";
const PROBE = { id: PROBE_ID, title: "Read Point Probe", dist: DIST };
const ON = [PROBE];
const OFF = [{ ...PROBE, off: true }];
const VALUES = [ON, OFF];

/** The manifest as the screen's writer (extension-loader.ts changeList) writes it: version 1, indented, a newline. */
function saveManifest(entries: unknown[]): void {
  writeFileSync(extensionsFile(), `${JSON.stringify({ version: 1, extensions: entries }, null, 2)}\n`);
}

/** Each way the installed list is read, reduced to ids, states and the raw entries. */
function reads() {
  const p = extensionsInForce()[ID];
  const listed = listedExtensions();
  return {
    extensionsInForce: { value: p.value, why: p.why, stored: p.stored },
    "the row's read (listedExtensions)": listed === null ? null : listed.map((l) => ({ id: l.valid?.entry.id ?? null, state: l.state, active: l.active, raw: l.raw })),
    "readExtensions (active)": readExtensions().map((e) => e.id),
    "readExtensionsWithOffers (active)": readExtensionsWithOffers().map((e) => e.entry.id),
    "listedIds": listedIds(),
    "listedExtension": listedExtension(PROBE_ID)?.state ?? null,
    "findExtension (active)": findExtension(PROBE_ID)?.id ?? null,
    "installedIdsForKeys (active)": installedIdsForKeys(),
    "publishedExtensions (active)": publishedExtensions().map((e) => e.id),
    "installedExtensionCommands": installedExtensionCommands().map((c) => c.id),
    "overseerExtCommands": overseerExtCommands().map((c) => c.command.id),
  };
}
/** What each read answers while the manifest holds `entries`, the one extension on or off. */
function expectReads(entries: unknown[], state: "on" | "off") {
  const active = state === "on";
  const raw = entries[0] as Record<string, unknown>;
  return {
    extensionsInForce: { value: entries, why: "stored", stored: entries },
    "the row's read (listedExtensions)": [{ id: PROBE_ID, state, active, raw }],
    "readExtensions (active)": active ? [PROBE_ID] : [],
    "readExtensionsWithOffers (active)": active ? [PROBE_ID] : [],
    "listedIds": [PROBE_ID],
    "listedExtension": state,
    "findExtension (active)": active ? PROBE_ID : null,
    "installedIdsForKeys (active)": active ? [PROBE_ID] : [],
    "publishedExtensions (active)": active ? [PROBE_ID] : [],
    "installedExtensionCommands": [],
    "overseerExtCommands": [],
  };
}

describe("Settings → Extensions' read point follows every write", () => {
  test("the store is the one the declarations name, its owner the read point's module, its one setting the list", () => {
    assert.equal((STORES.extensions as Store).owner, "server/extensions.ts");
    assert.deepEqual(SETTINGS.map((d) => d.id), [ID]);
    assert.ok(SETTINGS[0]!.ownerParse, "only its owner reads the installed list");
  });

  for (const [a, b] of pairs([0, 1]))
    test(`save the extension ${a === 0 ? "on" : "off"}, save it ${b === 0 ? "on" : "off"}, edit by hand back to ${a === 0 ? "on" : "off"}`, () => {
      saveManifest(VALUES[a]!);
      assert.deepEqual(reads(), expectReads(VALUES[a]!, a === 0 ? "on" : "off"), "after the first save");
      saveManifest(VALUES[b]!);
      const edited = handEdit(extensionsFile(), (doc) => ({ ...doc, extensions: VALUES[a] }), reads);
      assert.deepEqual(edited.before, expectReads(VALUES[b]!, b === 0 ? "on" : "off"), "after the second save");
      assert.deepEqual(edited.after, expectReads(VALUES[a]!, a === 0 ? "on" : "off"), "after the hand edit");
    });
});

describe("Settings → Extensions' read point says what is stored and why", () => {
  test("no file holds none; an unreadable file or another shape holds none and is not readable whole; an empty manifest is stored", () => {
    rmSync(extensionsFile(), { force: true });
    assert.deepEqual(extensionsInForce()[ID], { value: [], why: "default", stored: undefined });
    assert.deepEqual(listedExtensions(), []);
    assert.deepEqual(installedIdsForKeys(), []);
    writeFileSync(extensionsFile(), "not json");
    assert.deepEqual(extensionsInForce()[ID], { value: [], why: "default", stored: undefined });
    assert.equal(listedExtensions(), null, "a file that can't be read whole lists nothing");
    assert.equal(installedIdsForKeys(), null, "a file that can't be read whole revokes no key");
    assert.deepEqual(readExtensions(), []);
    for (const doc of [{ version: 2, extensions: ON }, { version: 1, extensions: "x" }, { version: 1 }, null, [], "x"]) {
      writeFileSync(extensionsFile(), JSON.stringify(doc));
      assert.deepEqual(extensionsInForce()[ID], { value: [], why: "default", stored: undefined }, JSON.stringify(doc));
      assert.equal(listedExtensions(), null, JSON.stringify(doc));
    }
    writeFileSync(extensionsFile(), JSON.stringify({ version: 1, extensions: [] }));
    assert.deepEqual(extensionsInForce()[ID], { value: [], why: "stored", stored: [] });
    assert.deepEqual(listedExtensions(), []);
    assert.deepEqual(installedIdsForKeys(), []);
    assert.deepEqual(readExtensions(), []);
  });

  test("the read point takes its file as an argument and reads it afresh", () => {
    const other = join(scratchAgentDir, "sova", "extensions-read-point-other.json");
    writeFileSync(other, JSON.stringify({ version: 1, extensions: OFF }));
    const p = extensionsInForce(other)[ID];
    assert.deepEqual({ value: p.value, why: p.why, stored: p.stored }, { value: OFF, why: "stored", stored: OFF });
    writeFileSync(other, JSON.stringify({ version: 1, extensions: ON }));
    assert.deepEqual(extensionsInForce(other)[ID].value, ON);
    rmSync(other, { force: true });
  });
});

// ── The scan ────────────────────────────────────────────────────────────────

const OWNER = "server/extensions.ts";
const OWNER_MODULE = "server/extensions";
/** The read point and every reader built on it (each answers through extensionsInForce). */
const READ_POINT = [
  "extensionsInForce",
  "listedExtensions",
  "listedExtension",
  "listedIds",
  "readExtensions",
  "readExtensionsWithOffers",
  "installedExtensionCommands",
  "overseerExtCommands",
  "installedIdsForKeys",
  "publishedExtensions",
  "findExtension",
  "listExtensions",
  "extensionHealth",
];
/**
 * What any module may take from the owner beside the read point: types, rules over an entry it was given, the store's
 * key paths, serving, proxying, sockets, the mesh's peers, the health cache, and the record kinds the active list last
 * asked for (recordsAsked, a hot-path memo updated by every read of the active list and re-read by the keys' watcher
 * when the manifest changes; never a value of the setting).
 */
const ANY = [
  "ExtensionEntry",
  "ListedExtension",
  "ListedState",
  "OverseerExtCommand",
  "PeerExtensionEntry",
  "validateExtension",
  "validExtensionId",
  "EXTENSION_ID_RE",
  "TITLE_MAX",
  "plainTitle",
  "contractWords",
  "extensionKeyDir",
  "extensionKeyHashFile",
  "isKeyFile",
  "serveExtensionFile",
  "proxyExtension",
  "proxySocket",
  "refuse",
  "extensionSocketRoute",
  "extensionSocketUrl",
  "upgradeExtensionSocket",
  "setSovaPort",
  "sovaOrigin",
  "OVERSEER_PROXY_HEADERS",
  "CARD_PROXY_HEADERS",
  "stripSovaCredentials",
  "setPeerExtensions",
  "setPeersOfExtensions",
  "tellPeersOfExtensions",
  "peerExtensionEntries",
  "clearHealthCache",
  "clearHealthOf",
  "replacingProgram",
  "recordsAsked",
];
/** Modules that may take the manifest's path from the owner beside the read point, and why. */
const PER: Record<string, { names: string[]; why: string }> = {
  "server/extension-loader.ts": { names: ["extensionsFile"], why: "the list's own writer: changeList reads, merges and writes the manifest whole (Turn On, Turn Off, Install, Remove, Approve, Choose Folder)" },
  "server/extension-keys.ts": { names: ["extensionsFile"], why: "watches the manifest's folder to re-sync keys when it changes; it reads ids through installedIdsForKeys, never the path's text" },
  "server/sync/index.ts": { names: ["extensionsFile"], why: "starts the mesh's extension sync on the manifest's path to watch it; the sync reads entries through publishedExtensions and listedIds" },
};
/** Product modules that name extensions.json outside the owner, and why none of them reads a value from it. */
const NAMES_FILE: Record<string, string> = {
  "server/sync/extensions.ts": "names the file in its header only: a peer's last lists live in mesh-extensions.json; it never opens the manifest",
  "server/testing/hermetic-server.ts": "the hermetic test server points SOVA_EXTENSIONS_FILE at its own state root; it never reads the manifest",
  "shared/protocol.ts": "the wire type's comments",
  "shared/settings/stores.ts": "the store's declaration",
};
/** Callers that only show the list and save it, and why. */
const SHOW_ONLY: Record<string, { shows: "all"; why: string }> = {
  "server/extension-routes.ts": { shows: "all", why: "Settings → Extensions' own routes: the rows it shows (each extension's state and link trust) and its buttons" },
};

const sources = productSources();
/** A place of the store's declarations: the setting's followers and the store's actions' effects. */
const declared = settingsList().filter((d) => (isSetting(d) || isAction(d)) && d.store === "extensions");
const places = new Set(declared.flatMap((d) => placesOf(d).flatMap((p) => p.by ?? [])));
const callers = () => importersOf(sources, OWNER_MODULE, READ_POINT).filter((m) => m !== OWNER);
/** Every read of the read point is the one setting the store keeps. */
const READERS: Record<string, (use: Use) => readonly string[]> = Object.fromEntries(READ_POINT.map((n) => [n, () => [ID]]));

describe("Settings → Extensions' manifest has one read point", () => {
  test("only the owner reaches the owner's readers or opens the manifest", () => {
    assert.deepEqual(reachBeyond(sources, OWNER, { readPoint: READ_POINT, any: ANY, per: PER }), [], "read the installed list through server/extensions.ts extensionsInForce or a reader built on it");
    for (const m of Object.keys(PER)) assert.ok(sources.find((f) => f.path === m)?.found.some((i) => i.from === OWNER_MODULE), `${m} still imports the owner`);
    const file = /["'`](?:[^"'`\n]*\/)?extensions\.json["'`]/;
    const naming = sources.filter((f) => f.path !== OWNER && file.test(f.text)).map((f) => f.path);
    assert.deepEqual(naming.filter((m) => !NAMES_FILE[m]), [], "only the owner opens extensions.json");
    for (const m of Object.keys(NAMES_FILE)) assert.ok(naming.includes(m), `${m} still names the file`);
    assert.ok(file.test(sources.find((f) => f.path === OWNER)!.text), "the file scan finds the owner's own read");
  });

  test("every caller of the read point is a place a declaration names, the row's routes, or show-only", () => {
    const found = callers();
    assert.deepEqual(found.filter((m) => !places.has(m) && !SHOW_ONLY[m]), [], "a module that follows the installed list is one of its places: add it to a follower's by or an action's effects");
    for (const m of ["server/app.ts", "server/extension-loader.ts", "server/transcript-cards.ts", "server/overseer.ts", "server/extension-routes.ts"]) assert.ok(found.includes(m), `${m} calls the read point`);
  });

  test("each setting a caller reads through the read point is one it is a place of, or one it only shows", () => {
    const stray = callers().flatMap((m) => {
      const shows = SHOW_ONLY[m]?.shows;
      const src = sources.find((f) => f.path === m)!;
      const taken = src.found.filter((i) => i.from === OWNER_MODULE).flatMap((i) => i.names);
      return readsThrough(src.text, READERS, taken)
        .filter((id) => shows !== "all" && !places.has(m))
        .map((id) => `${m}: ${id}`);
    });
    assert.deepEqual(stray, [], "a module that reads the installed list is one of its places");
  });
});
