// Settings → Overseer's Standing notes (`overseer-notes` store, <state root>/overseer-notes.md, a file of one value),
// one read point (rule R3, the template of read-point-decisions-key.test.ts): the notes in force come from
// server/overseer-store.ts overseerNotesInForce, which readNotes (the row's read and every turn) answers through, read
// afresh at every call. Generated over sample texts of one length: save A through the owner's writer (writeNotes,
// which caps at NOTES_MAX), read; save B, read; rewrite the file by hand in place, keeping its time, size and inode,
// read. A cached answer fails at the second save or the hand edit. Then what is stored and why: no file is none (the
// default, ""); an empty file and the read point's answer about it; a text past NOTES_MAX reads whole (the rule holds
// only a save); a file given as the argument. Then a scan over every form of import: only the owner opens
// overseer-notes.md, and only a place the declaration names or a show-only module (the row's routes and the callers
// that read a project's own notes file through the same reader) calls the read point.
import { scratchAgentDir } from "../testing/scratch-agent-dir.ts";
import assert from "node:assert/strict";
import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";
import { isSetting, placesOf, settingsList, STORES, type Setting, type Store } from "../../shared/settings";
import { NOTES_MAX, overseerNotesFile, overseerNotesInForce, readNotes, writeNotes, type OverseerNotesInForce } from "../overseer-store";
import { readsThrough } from "./read-point-picks.test.helper";
import { handEdit, importersOf, pairs, productSources, reachBeyond } from "./read-point.test.helper";

const SETTINGS = settingsList().filter((d): d is Setting => isSetting(d) && d.store === "overseer-notes");
const ID = "overseer.notes";
/** Sample notes, all one length, so a hand edit to either fits the file another wrote without padding. */
const TEXTS = ["sample-notes-aaaaaaaa", "sample-notes-bbbbbbbb"] as const;

describe("the standing notes' read point follows every write", () => {
  test("the store is the one the declarations name, its owner the read point's module, its one setting the notes", () => {
    assert.equal((STORES["overseer-notes"] as Store).owner, "server/overseer-store.ts");
    assert.deepEqual(SETTINGS.map((d) => d.id), [ID]);
  });

  for (const [a, b] of pairs(TEXTS.map((_, i) => i)))
    test(`save notes ${a === 0 ? "A" : "B"}, save notes ${b === 0 ? "A" : "B"}, edit by hand back`, () => {
      const reads = () => ({
        overseerNotesInForce: { value: overseerNotesInForce()[ID].value, why: overseerNotesInForce()[ID].why, stored: overseerNotesInForce()[ID].stored },
        "readNotes (the row's read and every turn)": readNotes(),
      });
      const all = (v: string) => ({
        overseerNotesInForce: { value: v, why: "stored", stored: v },
        "readNotes (the row's read and every turn)": v,
      });
      writeNotes(TEXTS[a]!, overseerNotesFile());
      assert.deepEqual(reads(), all(TEXTS[a]!), "after the first save");
      writeNotes(TEXTS[b]!, overseerNotesFile());
      const edited = handEdit(overseerNotesFile(), { text: () => TEXTS[a]! }, reads);
      assert.deepEqual(edited.before, all(TEXTS[b]!), "after the second save");
      assert.deepEqual(edited.after, all(TEXTS[a]!), "after the hand edit");
    });
});

describe("the standing notes' read point says what is stored and why", () => {
  test("no file is none; an empty file is stored empty; a long text reads whole (the rule holds only a save)", () => {
    rmSync(overseerNotesFile(), { force: true });
    assert.deepEqual(overseerNotesInForce()[ID], { value: "", why: "default", stored: undefined });
    assert.equal(readNotes(), "");
    writeFileSync(overseerNotesFile(), "");
    assert.deepEqual(overseerNotesInForce()[ID], { value: "", why: "stored", stored: "" });
    assert.equal(readNotes(), "");
    const long = "n".repeat(NOTES_MAX + 500);
    writeFileSync(overseerNotesFile(), long);
    assert.deepEqual(overseerNotesInForce()[ID], { value: long, why: "stored", stored: long });
    assert.equal(readNotes(), long);
  });

  test("the read point takes its file as an argument and reads it afresh", () => {
    const other = join(scratchAgentDir, "sova", "overseer-notes-read-point-other.md");
    writeFileSync(other, "first notes\n");
    assert.equal(overseerNotesInForce(other)[ID].value, "first notes\n");
    writeFileSync(other, "second notes\n");
    assert.equal(overseerNotesInForce(other)[ID].value, "second notes\n");
    rmSync(other, { force: true });
  });
});

// ── The scan ────────────────────────────────────────────────────────────────

const OWNER = "server/overseer-store.ts";
const OWNER_MODULE = "server/overseer-store";
/** The read point and the reader built on it. */
const READ_POINT = ["overseerNotesInForce", "readNotes"];
/**
 * What any module may take from the owner beside the read point: types, defaults, rules over a value given, the
 * settings store's own read point (read-point-overseer.test.ts), its writers, the state store and the audit log.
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
  "overseerInForce",
  "readOverseerSettings",
  "pairNotesSetting",
  "readOverseerDocument",
  "writeOverseerSettings",
  "patchOverseerSettings",
  "overseerSettingsFile",
];
/** Modules that may take the notes' writer from the owner, and why. */
const PER: Record<string, { names: string[]; why: string }> = {
  "server/app.ts": { names: ["writeNotes"], why: "the row's own PUT /api/overseer/notes" },
  "server/overseer-tools.ts": { names: ["writeNotes"], why: "the Overseer's own tool that adds to its standing notes" },
  "server/project-overseer-tools.ts": { names: ["writeNotes"], why: "a project Overseer's notes tool writes that project's own notes file through the same writer" },
};
/** Product modules that name overseer-notes.md outside the owner, and why none of them reads it. */
const NAMES_FILE: Record<string, string> = {
  "src/lib/api.ts": "the API client's comment names the file; the client never opens it",
  "shared/settings/stores.ts": "the store's declaration",
};
/** Callers that only show or save the notes, or read a project's own notes file through the same reader, and why. */
const SHOW_ONLY: Record<string, string> = {
  "server/app.ts": "the row's own GET and PUT /api/overseer/notes",
  "server/overseer-org-part.ts": "reads a project's own notes file through the same reader, never the Overseer's standing notes",
  "server/project-overseer-tools.ts": "reads and writes a project's own notes file through the same readers and writer, never the Overseer's standing notes",
  "server/project-overseer.ts": "reads a project's own notes file through the same reader, never the Overseer's standing notes",
};

const sources = productSources();
const named = new Set(SETTINGS.flatMap((d) => placesOf(d).flatMap((p) => p.by ?? [])));
const callers = () => importersOf(sources, OWNER_MODULE, READ_POINT).filter((m) => m !== OWNER);
/** Every read of the read point is the one setting the store keeps. */
const READERS: Record<string, () => readonly string[]> = Object.fromEntries(READ_POINT.map((n) => [n, () => [ID]]));

describe("the standing notes have one read point", () => {
  test("only the owner reaches the owner's reader or opens overseer-notes.md", () => {
    assert.deepEqual(reachBeyond(sources, OWNER, { readPoint: READ_POINT, any: ANY, per: PER }), [], "read the Overseer's standing notes through server/overseer-store.ts overseerNotesInForce or readNotes");
    for (const m of Object.keys(PER)) assert.ok(sources.find((f) => f.path === m)?.found.some((i) => i.from === OWNER_MODULE), `${m} still imports the owner`);
    const file = /["'`](?:[^"'`\n]*\/)?overseer-notes\.md["'`]/;
    const naming = sources.filter((f) => f.path !== OWNER && file.test(f.text)).map((f) => f.path);
    assert.deepEqual(naming.filter((m) => !NAMES_FILE[m]), [], "only the owner opens overseer-notes.md");
    for (const m of Object.keys(NAMES_FILE)) assert.ok(naming.includes(m), `${m} still names the file`);
    assert.ok(file.test(sources.find((f) => f.path === OWNER)!.text), "the file scan finds the owner's own read");
  });

  test("every caller of the read point is a place the declaration names, show-only, or reads a project's own notes file", () => {
    const found = callers();
    assert.deepEqual(found.filter((m) => !named.has(m) && !SHOW_ONLY[m]), [], "a module that follows the standing notes is one of its places: add it to the follower's by");
    for (const m of ["server/overseer.ts", "server/overseer-tools.ts", ...Object.keys(SHOW_ONLY)]) assert.ok(found.includes(m), `${m} calls the read point`);
  });

  test("each setting a caller reads through the read point is one it is a place of, or one it only shows", () => {
    const stray = callers()
      .filter((m) => !SHOW_ONLY[m])
      .flatMap((m) => {
        const src = sources.find((f) => f.path === m)!;
        const taken = src.found.filter((i) => i.from === OWNER_MODULE).flatMap((i) => i.names);
        return readsThrough(src.text, READERS, taken)
          .filter((id) => !placesOf(SETTINGS.find((d) => d.id === id)!).some((p) => p.by?.includes(m)))
          .map((id) => `${m}: ${id}`);
      });
    assert.deepEqual(stray, [], "a module that reads the standing notes is one of its places");
  });
});
