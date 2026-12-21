// Settings → Keyboard's sets (`keyboard-sets` store, <state root>/keyboard-sets.json), one read point (rule R3, the
// template of read-point-session-titles.test.ts): the value in force comes from server/keybindings.ts
// keyboardSetsInForce, which readKeyboardSets (the row's GET) answers through, read afresh at every call, the owner's
// completion folding Sova's defaults into each set included. Generated from the declarations: for every ordered pair
// of the two documents, save A through the owner's writer (writeKeyboardSets, strict), read; save B, read; rewrite the
// file by hand, in place, keeping its time, size and inode, read. Each step reads the read point and readKeyboardSets:
// an answer cached anywhere on the path fails at the second save or the hand edit. Then what is stored and why: no
// file, unreadable text, a damaged file and a newer Sova's file; the file as the argument. Then the scans over every
// form of import: only the owner opens keyboard-sets.json, and only its routes (in the owner) call the read point.
// Time (R6): under 0.2 s fresh (the file's own read, no app or process).
import { dropScratchAgentDir, scratchAgentDir } from "../testing/scratch-agent-dir";
import assert from "node:assert/strict";
import { existsSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, describe, test } from "node:test";
import type { DefaultChord } from "../../shared/key-defaults";
import { defaultKeyboardSets, type KeyboardSets } from "../../shared/keyboard-sets";
import { isSetting, placesOf, settingsList, STORES, type Setting, type Store } from "../../shared/settings";
import type { KeyRelease } from "../keyboard-fill";
import { keyboardSetsInForce, keyboardSetsPath, readKeyboardSets, writeKeyboardSets } from "../keybindings";
import { readsThrough, type Use } from "./read-point-picks.test.helper";
import { handEdit, importersOf, pairs, productSources, reachBeyond } from "./read-point.test.helper";

after(dropScratchAgentDir);

const SETTINGS = settingsList().filter((d): d is Setting => isSetting(d) && d.store === "keyboard-sets");
const ID = "keyboard.sets";

/** A small stand-in Sova: three actions, so the frozen defaults and the files stay short. */
const RELEASE: KeyRelease = {
  ids: ["session.new", "session.archive", "details.toggle"],
  defaults: { "session.new": "Alt+N", "session.archive": null, "details.toggle": { mac: "Alt+D", other: "Alt+Shift+D" } },
};
const FROZEN = (): Record<string, DefaultChord> => ({ "session.new": "Alt+N", "session.archive": null, "details.toggle": { mac: "Alt+D", other: "Alt+Shift+D" } });

/** Two documents the owner writes: two sets each, with different chosen keys (close in size, so a hand edit fits). */
const A: KeyboardSets = {
  sets: [
    { id: "default", name: "Default", defaults: FROZEN(), overrides: {} },
    { id: "laptop", name: "Laptop", defaults: FROZEN(), overrides: { "session.new": "Alt+Y" } },
  ],
};
const B: KeyboardSets = {
  sets: [
    { id: "default", name: "Default", defaults: FROZEN(), overrides: {} },
    { id: "laptop", name: "Laptop", defaults: FROZEN(), overrides: { "session.new": "Alt+U", "session.archive": null } },
  ],
};
const SAMPLE: Record<string, { label: string; value: KeyboardSets }> = { A: { label: "two sets, one chosen key", value: A }, B: { label: "two sets, two chosen keys", value: B } };

/** Save through the owner's writer, at the revision the row's GET last read. */
function save(v: KeyboardSets): void {
  const revision = readKeyboardSets(keyboardSetsPath(), RELEASE).revision;
  const r = writeKeyboardSets({ revision, document: v }, keyboardSetsPath(), RELEASE);
  assert.ok(r.ok, `saving: ${r.ok ? "" : JSON.stringify(r.refusal)}`);
}

/** Each way the setting is read: the read point and the row's GET. */
function reads() {
  const p = keyboardSetsInForce(keyboardSetsPath(), RELEASE)[ID];
  const get = readKeyboardSets(keyboardSetsPath(), RELEASE);
  return {
    keyboardSetsInForce: { value: p.value, why: p.why, stored: p.stored },
    "readKeyboardSets (the row's GET)": { state: get.state, sets: get.document.sets },
  };
}
const all = (v: KeyboardSets) => ({
  keyboardSetsInForce: { value: v.sets, why: "stored", stored: v.sets },
  "readKeyboardSets (the row's GET)": { state: "ok", sets: v.sets },
});

describe("keyboard sets' read point follows every write", () => {
  test("the store is the one the declarations name, its owner the read point's module, its one setting keyboard.sets", () => {
    assert.equal((STORES["keyboard-sets"] as Store).owner, "server/keybindings.ts");
    assert.deepEqual(SETTINGS.map((d) => d.id), [ID]);
  });

  for (const [a, b] of pairs([A, B]))
    test(`${ID}: save ${SAMPLE[JSON.stringify(a) === JSON.stringify(A) ? "A" : "B"]!.label}, save ${SAMPLE[JSON.stringify(b) === JSON.stringify(A) ? "A" : "B"]!.label}, edit by hand back`, () => {
      save(a);
      assert.deepEqual(reads(), all(a), "after the first save");
      save(b);
      assert.deepEqual(reads(), all(b), "after the second save");
      const edited = handEdit(keyboardSetsPath(), (doc) => ({ ...doc, sets: a.sets }), reads);
      assert.deepEqual(edited.before, all(b), "after the second save");
      assert.deepEqual(edited.after, all(a), "after the hand edit");
    });
});

describe("keyboard sets' read point says what is stored and why", () => {
  test("no file reads as the defaults until the row's GET completes it; the GET's answer folds Sova's defaults in", () => {
    const file = keyboardSetsPath();
    rmSync(file, { force: true });
    assert.deepEqual(keyboardSetsInForce(file, RELEASE)[ID], { value: defaultKeyboardSets().sets, why: "default", stored: undefined });
    const got = readKeyboardSets(file, RELEASE);
    assert.equal(got.state, "ok");
    assert.deepEqual(got.document.sets, [{ id: "default", name: "Default", defaults: FROZEN(), overrides: {} }], "the owner's completion froze this release's defaults");
    assert.ok(existsSync(file), "the owner's read wrote the completed file");
    assert.deepEqual(keyboardSetsInForce(file, RELEASE)[ID], { value: got.document.sets, why: "stored", stored: got.document.sets });
  });

  test("unreadable text is the defaults; a newer Sova's file holds nothing; a damaged one is kept aside and holds nothing", () => {
    const file = keyboardSetsPath();
    writeFileSync(file, "not json");
    assert.equal(readKeyboardSets(file, RELEASE).state, "damaged");
    assert.deepEqual(keyboardSetsInForce(file, RELEASE)[ID], { value: defaultKeyboardSets().sets, why: "default", stored: undefined });
    writeFileSync(file, JSON.stringify({ version: 3, revision: 1, sets: B.sets }));
    assert.equal(readKeyboardSets(file, RELEASE).state, "newer");
    assert.deepEqual(keyboardSetsInForce(file, RELEASE)[ID], { value: defaultKeyboardSets().sets, why: "default", stored: undefined });
  });

  test("the read point takes its file as an argument and reads it afresh", () => {
    const other = join(scratchAgentDir, "sova", "keyboard-sets-read-point-other.json");
    rmSync(other, { force: true });
    readKeyboardSets(other, RELEASE);
    writeFileSync(other, JSON.stringify({ version: 2, revision: 4, sets: B.sets }));
    assert.deepEqual(keyboardSetsInForce(other, RELEASE)[ID], { value: B.sets, why: "stored", stored: B.sets });
    writeFileSync(other, JSON.stringify({ version: 2, revision: 5, sets: A.sets }));
    assert.deepEqual(keyboardSetsInForce(other, RELEASE)[ID], { value: A.sets, why: "stored", stored: A.sets });
    rmSync(other, { force: true });
  });
});

// ── The scan ────────────────────────────────────────────────────────────────

const OWNER = "server/keybindings.ts";
const OWNER_MODULE = "server/keybindings";
/** The read point and the row's GET built on it. */
const READ_POINT = ["keyboardSetsInForce", "readKeyboardSets"];
/** What any module may take from the owner beside the read point: the in-force type. */
const ANY = ["KeyboardSetsInForce"];
/** Modules that may take more from the owner, the names, and why. */
const PER: Record<string, { names: string[]; why: string }> = {
  "server/app.ts": { names: ["registerKeybindingRoutes"], why: "the composition root registers the row's GET and PUT routes" },
};
/** Product modules that name the file outside the owner, and why none of them reads a value from it. */
const NAMES_FILE: Record<string, string> = {
  "shared/settings/stores.ts": "the store's declaration",
};
/** Callers that only show or save the setting, and why. */
const SHOW_ONLY: Record<string, { shows: "all"; why: string }> = {};

const sources = productSources();
const named = new Set(SETTINGS.flatMap((d) => placesOf(d).flatMap((p) => p.by ?? [])));
const callers = () => importersOf(sources, OWNER_MODULE, READ_POINT).filter((m) => m !== OWNER);
/** What each function of the read point reads: the read point whole, the row's GET whole. */
const READERS: Record<string, (use: Use) => readonly string[]> = {
  keyboardSetsInForce: () => [ID],
  readKeyboardSets: () => [ID],
};

describe("keyboard sets have one read point", () => {
  test("only the owner reaches the owner's readers or opens keyboard-sets.json", () => {
    assert.deepEqual(reachBeyond(sources, OWNER, { readPoint: READ_POINT, any: ANY, per: PER }), [], "read keyboard sets through server/keybindings.ts keyboardSetsInForce or readKeyboardSets");
    for (const m of Object.keys(PER)) assert.ok(sources.find((f) => f.path === m)?.found.some((i) => i.from === OWNER_MODULE), `${m} still imports the owner`);
    const file = /["'`](?:[^"'`\n]*\/)?keyboard-sets\.json["'`]/;
    const naming = sources.filter((f) => f.path !== OWNER && file.test(f.text)).map((f) => f.path);
    assert.deepEqual(naming.filter((m) => !NAMES_FILE[m]), [], "only the owner opens keyboard-sets.json");
    for (const m of Object.keys(NAMES_FILE)) assert.ok(naming.includes(m), `${m} still names the file`);
    assert.ok(file.test(sources.find((f) => f.path === OWNER)!.text), "the file scan finds the owner's own read");
  });

  test("every caller of the read point is a place a declaration names or only shows it", () => {
    const found = callers();
    assert.deepEqual(found.filter((m) => !named.has(m) && !SHOW_ONLY[m]), [], "a module that follows a keyboard-sets setting is one of its places: add it to the follower's by");
    for (const m of Object.keys(SHOW_ONLY)) assert.ok(found.includes(m), `${m} calls the read point`);
    assert.deepEqual(Object.keys(READERS).sort(), [...READ_POINT].sort(), "each function of the read point says what it reads");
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
    assert.deepEqual(stray, [], "a module that reads keyboard.sets is one of its places");
  });
});
