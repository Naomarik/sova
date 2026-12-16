// Sova's defaults changing under a saved keyboard set (src/lib/keyboard-edits.ts, keyboard-sets.ts), in-process: no key moves until the
// person resets it. A later release is a table and an action list passed in; src/commands/keys.ts is never touched.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { KEY_DEFAULTS, type DefaultChord } from "../../shared/key-defaults";
import { checkKeyboardSets, type KeyboardSet, type KeyboardSets } from "../../shared/keyboard-sets";
import { keyRow, type KeyId, type KeyRow } from "../commands/keys";
import {
  addSet,
  canResetAll,
  changedIn,
  clashPairs,
  deleteQuestion,
  dismissIn,
  judgeRecording,
  judgeReset,
  movedLine,
  movedNote,
  movedRows,
  resetAllKeys,
  resetAllQuestion,
  resetKey,
  setKey,
  shownGroups,
  tellsMoved,
} from "./keyboard-edits";
import {
  activeSet,
  chordIn,
  RELEASE,
  type Release,
  tableOf,
} from "./keyboard-sets";

const MAC = { mac: true, linux: false };
const WINDOWS = { mac: false, linux: false };
const BOTH = [MAC, WINDOWS];

/** A release with these defaults changed, and these actions added. */
const later = (changes: Record<string, DefaultChord>, added: Record<string, DefaultChord> = {}): Release => ({
  defaults: { ...KEY_DEFAULTS, ...changes, ...added },
  rows: [...RELEASE.rows, ...Object.keys(added).map((id): KeyRow => ({ ...keyRow("chat.focus"), id: id as KeyId, label: `New ${id}` }))],
});
/** A document whose one set was completed by today's release. */
const saved = (overrides: KeyboardSet["overrides"] = {}, defaults: KeyboardSet["defaults"] = { ...KEY_DEFAULTS }): KeyboardSets => ({ sets: [{ id: "default", name: "Default", defaults, overrides }] });
const only = (d: KeyboardSets) => activeSet(d, "default");
const ids = (rows: readonly KeyRow[]) => rows.map((r) => r.id);
const accepted = (d: KeyboardSets) => assert.ok(checkKeyboardSets(d).ok, JSON.stringify(checkKeyboardSets(d)));
const halves = (d: DefaultChord | undefined) => (d && typeof d === "object" ? d : { mac: d, other: d });
const now = (set: KeyboardSet, id: KeyId, mac: boolean, release: Release) => chordIn(set, release.rows.find((r) => r.id === id)!, mac, release);

describe("a later release moves nobody's keys", () => {
  // A default moved to a free key, one moved onto a key in use, one gone, and one that moves on one system only.
  const releases: Record<string, Release> = {
    "to a free key": later({ "session.new": "Alt+J" }),
    "onto a key in use": later({ "session.new": "Alt+O", "overseer.open": "Alt+J" }),
    "to no key": later({ "chat.changes": null }),
    "from no key": later({ "chat.focus": "Alt+J" }),
    "on one system": later({ "details.toggle": { mac: "Alt+D", other: "Alt+J" } }),
  };
  for (const [what, release] of Object.entries(releases))
    test(`a default moved ${what}: every key of a saved set is the one it had, on both systems`, () => {
      for (const d of [saved(), saved({ "settings.open": "Alt+Y", "chat.worktrees": null })])
        for (const { mac } of BOTH) for (const row of RELEASE.rows) assert.equal(chordIn(only(d), row, mac, release), chordIn(only(d), row, mac), `${row.id} mac=${mac}`);
      // The check can fail: a set with nothing frozen follows the release.
      assert.notDeepEqual(tableOf(only(saved({}, {})), release), tableOf(only(saved())));
    });

  test("a new action: the key the set gave it when it arrived, or none when that was taken; one the set lacks has no key", () => {
    const release = later({}, { "chat.new-thing": "Alt+J", "chat.other-thing": "Alt+N", "chat.unseen": "Alt+Z" });
    const s = only(saved({}, { ...KEY_DEFAULTS, "chat.new-thing": "Alt+J", "chat.other-thing": null }));
    for (const { mac } of BOTH) {
      const key = (id: string) => chordIn(s, release.rows.find((r) => r.id === id)!, mac, release);
      assert.deepEqual([key("chat.new-thing"), key("chat.other-thing"), key("chat.unseen"), key("session.new")], ["Alt+J", null, null, "Alt+N"]);
      assert.deepEqual(ids(movedRows(s, mac, release)), ["chat.other-thing"], "taken: counted, so the page can offer it; unseen: not");
      assert.deepEqual(clashPairs(s, mac, release), []);
    }
  });

  test("a saved key that isn't one reads as no key everywhere, never as this release's default", () => {
    const s = only(saved({ "session.new": "Alt+Nonsense" }, { ...KEY_DEFAULTS, "settings.open": "Alt+Nonsense" }));
    for (const id of ["session.new", "settings.open"] as const) assert.deepEqual([chordIn(s, keyRow(id), true), tableOf(s)[id]], [null, null], id);
  });
});

describe("what the page says has changed", () => {
  test("a default moved on one system counts there only", () => {
    const release = later({ "details.toggle": { mac: "Alt+D", other: "Alt+J" } });
    const s = only(saved());
    assert.deepEqual(halves(s.defaults["details.toggle"]), { mac: "Alt+D", other: "Alt+Shift+D" });
    assert.deepEqual([movedRows(s, true, release).length, movedRows(s, false, release).length], [0, 1]);
    assert.equal(movedNote(keyRow("details.toggle"), false, release), "Sova's default is now Alt+J.");
    assert.equal(canResetAll(s, release), true, "Reset All Keys is there on a Mac too");
    assert.equal(canResetAll(s), false);
  });

  test("a row whose key the person chose is theirs, not a changed default", () => {
    const release = later({ "session.new": "Alt+J" });
    const s = only(saved({ "session.new": "Alt+Y" }));
    assert.deepEqual(movedRows(s, true, release), []);
    assert.equal(changedIn(s, keyRow("session.new"), true, release), true, "it still has its Reset");
  });

  test("the words: one key, no key", () => {
    assert.equal(movedLine(1, "Default"), "Sova's defaults have changed for 1 key since Default was saved.");
    assert.equal(movedLine(2, "Laptop"), "Sova's defaults have changed for 2 keys since Laptop was saved.");
    assert.equal(movedNote(keyRow("chat.changes"), true, later({ "chat.changes": null })), "Sova's default is now no key.");
  });

  test("Reset All Keys' question counts what it changes: keys chosen, defaults changed here, and the other system's", () => {
    const rest = "Your other sets stay. To keep a copy of these keys, use New Set first.";
    const release = later({ "session.new": "Alt+J", "chat.changes": "Alt+Z" });
    const ask = (overrides: KeyboardSet["overrides"], r: Release, mac = true) => resetAllQuestion(only(saved(overrides)), mac, r);
    assert.equal(ask({ "go.usage": "g x" }, release), `Every key in Default goes to Sova's defaults: the 1 you chose and the 2 whose default has changed. ${rest}`);
    assert.equal(ask({ "session.new": "Alt+Y" }, release), `Every key in Default goes to Sova's defaults: the 1 you chose and the 1 whose default has changed. ${rest}`, "a chosen key counts once");
    assert.equal(ask({}, release), `Every key in Default goes to Sova's defaults: the 2 whose default has changed. ${rest}`);
    assert.equal(ask({ "go.usage": null, "go.agents": "g a" }, RELEASE), `Every key in Default goes to Sova's defaults: the 2 you chose. ${rest}`);
    const away = later({ "session.new": "Alt+J", "details.toggle": { mac: "Alt+D", other: "Alt+Z" } });
    assert.equal(ask({}, away), `Every key in Default goes to Sova's defaults: the 1 whose default has changed. On Windows and Linux, 1 more key goes to Sova's newer default. ${rest}`);
    assert.equal(ask({}, away, false), `Every key in Default goes to Sova's defaults: the 2 whose default has changed. ${rest}`);
    const onlyAway = later({ "details.toggle": { mac: "Alt+D", other: "Alt+Z" }, "details.tab1": { mac: "Alt+1", other: "Alt+X" } });
    assert.equal(ask({}, onlyAway), `On Windows and Linux, 2 keys in Default go to Sova's newer defaults. No key changes on this system. ${rest}`);
  });

  test("Delete Set's question counts the keys the person chose, on actions Sova still has", () => {
    assert.equal(deleteQuestion(only(saved({ "session.new": "Alt+Y", "go.gone": "g g" }))), "Default and the 1 key you chose in it go away. Your other sets stay.");
    assert.equal(deleteQuestion(only(saved({}, { ...KEY_DEFAULTS, "session.new": "Alt+J" }))), "Default goes away. Your other sets stay.");
  });

  test("Show Them lists those rows and no others, also under a search", () => {
    const s = only(saved());
    const list = (query: string) => shownGroups(s, query, true, { only: new Set<KeyId>(["session.new", "chat.changes"]) }).flatMap((g) => g.rows.map((r) => r.row.id));
    assert.deepEqual(list(""), ["session.new", "chat.changes"]);
    assert.deepEqual(list("changes"), ["chat.changes"]);
  });
});

describe("Dismiss", () => {
  const release = later({ "session.new": "Alt+J", "chat.changes": "Alt+Z" });
  test("the line stays away until a default changes again, whatever is reset meanwhile; each set has its own", () => {
    for (const { mac } of BOTH) {
      const d = saved();
      assert.equal(tellsMoved(only(d), {}, mac, release), true);
      const seen = dismissIn({}, only(d), mac, release);
      assert.equal(tellsMoved(only(d), seen, mac, release), false);
      assert.equal(tellsMoved(only(resetKey(d, "default", "session.new", { mac, release })), seen, mac, release), false, "one row reset");
      assert.equal(tellsMoved({ ...only(d), id: "laptop" }, seen, mac, release), true, "another set");
      const again = later({ "session.new": "Alt+J", "chat.changes": "Alt+Y" });
      assert.equal(tellsMoved(only(d), seen, mac, again), true, "a dismissed default changed again");
      const more = later({ "session.new": "Alt+J", "chat.changes": "Alt+Z", "go.usage": "Alt+Y" });
      assert.equal(tellsMoved(only(d), seen, mac, more), true, "another default changed");
    }
  });
  test("a chosen key put back on its old default doesn't bring the line back", () => {
    const d = saved({ "session.new": "Alt+Y" });
    const seen = dismissIn({}, only(d), true, release);
    const back = only(setKey(d, "default", "session.new", "Alt+N", { mac: true, release }));
    assert.deepEqual(ids(movedRows(back, true, release)), ["session.new", "chat.changes"]);
    assert.equal(tellsMoved(back, seen, true, release), false);
  });
});

describe("Reset brings this release's defaults in", () => {
  test("a row takes the default on both systems, whichever one it is pressed on", () => {
    const release = later({ "details.toggle": { mac: "Alt+D", other: "Alt+J" }, "session.new": "Alt+Z" });
    for (const { mac } of BOTH)
      for (const id of ["details.toggle", "session.new"] as const) {
        const d = resetKey(saved({ "details.toggle": "Alt+Y" }), "default", id, { mac, release });
        assert.deepEqual(only(d).defaults[id], release.defaults[id]);
        assert.ok(!(id in only(d).overrides));
        accepted(d);
      }
  });

  test("with a clash, Swap Keys and Use It Here save the same default on both systems as a Reset without one", () => {
    // On a Mac the row's old and new default are the same key, held by another row; only the other system's half moved.
    const release = later({ "details.toggle": { mac: "Alt+D", other: "Alt+J" } });
    for (const taken of [false, true])
      for (const swap of [false, true]) {
        const d = saved({ "details.toggle": "Alt+Y", ...(taken ? { "session.new": "Alt+D" } : {}) });
        const r = judgeReset(only(d), "details.toggle", MAC, release);
        assert.equal(r?.kind, taken ? "clash" : "ok");
        const s = only(resetKey(d, "default", "details.toggle", { swap, mac: true, release }));
        assert.deepEqual(s.defaults["details.toggle"], { mac: "Alt+D", other: "Alt+J" }, `taken=${taken} swap=${swap}`);
        assert.ok(!("details.toggle" in s.overrides));
        if (taken) assert.equal(s.overrides["session.new"], swap ? "Alt+Y" : null);
        assert.deepEqual(clashPairs(s, true, release), []);
      }
  });

  test("a default that moved onto a key in use is asked about first", () => {
    const release = later({ "session.new": "Alt+O" });
    for (const system of BOTH) {
      const r = judgeReset(only(saved()), "session.new", system, release);
      assert.ok(r?.kind === "clash" && r.swaps && ids(r.others).join() === "overseer.open");
    }
  });

  test("the other system's clash is judged on what Reset saves, also when the default here is no key", () => {
    const release = later({ "chat.changes": { mac: null, other: "Alt+N" } });
    const r = judgeReset(only(saved()), "chat.changes", MAC, release);
    assert.ok(r?.kind === "ok" && r.chord === null);
    assert.equal(r.warn, "On Windows and Linux, New session and Changes would both be Alt+N, so one of them would do nothing there.");
    assert.equal(judgeReset(only(saved()), "chat.changes", MAC, later({ "chat.changes": null })), null);
  });

  test("Reset All Keys: every key this release's, on both systems; an action it doesn't have keeps its saved default", () => {
    const release = later({ "session.new": "Alt+J", "details.toggle": { mac: "Alt+X", other: "Alt+Z" } }, { "chat.new-thing": "Alt+Y" });
    const d = resetAllKeys(saved({ "go.usage": "g x" }, { ...KEY_DEFAULTS, "go.gone": "g g" }), "default", release);
    const s = only(d);
    for (const { mac } of BOTH) {
      for (const row of release.rows) assert.equal(changedIn(s, row, mac, release), false, row.id);
      assert.deepEqual(movedRows(s, mac, release), []);
    }
    assert.deepEqual([s.overrides, s.defaults["go.gone"], canResetAll(s, release)], [{}, "g g", false]);
    accepted(d);
  });
});

describe("recording a key on a set with older defaults", () => {
  const release = later({ "session.new": "Alt+J", "details.toggle": { mac: "Alt+D", other: "Alt+Z" } });
  const record = (d: KeyboardSets, id: KeyId, chord: string | null, mac: boolean, swap = false) => only(setKey(d, "default", id, chord, { mac, swap, release }));

  test("its old default again: no longer a chosen key, and still the old default", () => {
    const s = record(saved({ "session.new": "Alt+Y" }), "session.new", "Alt+N", true);
    assert.deepEqual([s.overrides, s.defaults["session.new"]], [{}, "Alt+N"]);
  });
  test("this release's default: a Reset, on both systems", () => {
    const s = record(saved(), "session.new", "Alt+J", true);
    assert.deepEqual([s.overrides, s.defaults["session.new"]], [{}, "Alt+J"]);
  });
  test("a key that is both here leaves the other system's key where it was", () => {
    const s = record(saved({ "details.toggle": "Alt+Y" }), "details.toggle", "Alt+D", true);
    assert.deepEqual([s.overrides, now(s, "details.toggle", false, release)], [{}, "Alt+Shift+D"]);
  });
  test("a row that gets its key from a swap is never reset by it", () => {
    // New session swaps Alt+Z for Session details' key; Alt+Z is Session details' new default off a Mac.
    const s = record(saved({ "session.new": "Alt+Z" }), "session.new", "Alt+Shift+D", false, true);
    assert.deepEqual(s.overrides, { "session.new": "Alt+Shift+D", "details.toggle": "Alt+Z" });
    assert.deepEqual(s.defaults["details.toggle"], KEY_DEFAULTS["details.toggle"]);
  });
  test("No Key on a row whose frozen default is no key on this system only is kept as a choice, so it holds on both", () => {
    const s = record(saved({ "session.new": "Alt+Y" }, { ...KEY_DEFAULTS, "session.new": { mac: null, other: "Alt+N" } }), "session.new", null, true);
    assert.deepEqual(s.overrides, { "session.new": null });
    assert.equal(now(s, "session.new", false, release), null);
  });
  test("a key is judged against the keys in force, not this release's defaults", () => {
    assert.equal(judgeRecording(only(saved()), "chat.focus", "Alt+J", MAC, release).kind, "ok", "Alt+J is New session's new default, which isn't in force");
    assert.equal(judgeRecording(only(saved()), "chat.focus", "Alt+N", MAC, release).kind, "clash");
  });
});

test("New Set copies the set whole: the chosen keys and the older defaults", () => {
  const from = only(saved({ "session.new": "Alt+Y" }, { ...KEY_DEFAULTS, "go.usage": "g u", "go.gone": "g g" }));
  const r = addSet({ sets: [from] }, "Laptop", from);
  assert.ok("doc" in r);
  const copy = activeSet(r.doc, r.id!);
  assert.deepEqual([copy.defaults, copy.overrides], [from.defaults, from.overrides]);
  assert.notEqual(copy.defaults, from.defaults);
  accepted(r.doc);
});
