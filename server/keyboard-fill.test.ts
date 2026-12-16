// Freezing defaults into keyboard sets (server/keyboard-fill.ts), with a release and a later one written out here: a
// moved default moves no key, an action new to a set takes its key only where it is free, and a save that lacks what the
// saved set froze gets it back. The file and the routes around it: server/keybindings.test.ts.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { DefaultChord } from "../shared/key-defaults";
import { checkKeyboardSets, MAX_DEFAULTS, type KeyboardSet, type KeyboardSets } from "../shared/keyboard-sets";
import { fillDefaults, type KeyRelease } from "./keyboard-fill";

const releaseOf = (defaults: Record<string, DefaultChord>): KeyRelease => ({ ids: Object.keys(defaults), defaults });
const R1 = releaseOf({ "session.new": "Alt+N", "session.archive": null, "go.settings": "Alt+G s", "details.toggle": { mac: "Alt+D", other: "Alt+Shift+D" } });
const FROZEN: Record<string, DefaultChord> = { "session.new": "Alt+N", "session.archive": null, "go.settings": "Alt+G s", "details.toggle": { mac: "Alt+D", other: "Alt+Shift+D" } };

const set = (over: Partial<KeyboardSet>): KeyboardSet => ({ id: "default", name: "Default", defaults: {}, overrides: {}, ...over });
const doc = (...sets: KeyboardSet[]): KeyboardSets => ({ sets });
/** The one set's frozen defaults after a fill. */
const filled = (s: KeyboardSet, release: KeyRelease, saved?: KeyboardSet) => fillDefaults(doc(s), release, saved && doc(saved)).sets[0]!.defaults;

describe("a read", () => {
  test("a set with nothing frozen takes the release's defaults as they are, beside a chosen key on one of them too", () => {
    // Archive on New session's key: both rows show it today, and go on showing it.
    const s = set({ overrides: { "session.archive": "Alt+N", "details.toggle": null } });
    assert.deepEqual(fillDefaults(doc(s), R1), doc({ ...s, defaults: FROZEN }));
  });

  test("a later release's moved defaults change nothing in a set that froze the old ones, on a key in use or not", () => {
    const later = releaseOf({ "session.new": "Alt+J", "session.archive": "Alt+Y", "go.settings": { mac: "Alt+S", other: "Alt+G s" }, "details.toggle": "Alt+N" });
    const d = doc(set({ defaults: FROZEN }), set({ id: "laptop", name: "Laptop", defaults: FROZEN, overrides: { "go.settings": "Alt+Y" } }));
    assert.equal(fillDefaults(d, later), d);
  });

  // One new action at a time, in a set that holds Alt+N, Alt+D on a Mac and Alt+Shift+D elsewhere, and Alt+G s.
  const cases: [string, Partial<KeyboardSet>, DefaultChord, DefaultChord][] = [
    ["its key is free", {}, "Alt+U", "Alt+U"],
    ["it has no default", {}, null, null],
    ["its key is another action's frozen default (the old key of one that moved, too)", {}, "Alt+N", null],
    ["its key is one the person chose", { overrides: { "session.archive": "Alt+U" } }, "Alt+U", null],
    ["its key is free because the action it was frozen for has another now", { overrides: { "session.new": "Alt+Y" } }, "Alt+N", "Alt+N"],
    ["its key is free because the action it was frozen for has none now", { overrides: { "session.new": null } }, "Alt+N", "Alt+N"],
    ["its key is taken on a Mac only", {}, "Alt+D", { mac: null, other: "Alt+D" }],
    ["its key is taken elsewhere only", {}, "Alt+Shift+D", { mac: "Alt+Shift+D", other: null }],
    ["its keys differ by system, one of them taken", {}, { mac: "Alt+U", other: "Alt+N" }, { mac: "Alt+U", other: null }],
    ["its keys differ by system, both taken", {}, { mac: "Alt+D", other: "Alt+Shift+D" }, null],
    ["its key starts another's sequence", {}, "Alt+G", null],
    ["its sequence starts with another's key", {}, "Alt+N s", null],
    ["its sequence parts from another's at the second key", {}, "Alt+G x", "Alt+G x"],
    ["only an action Sova no longer has holds its key", { defaults: { ...FROZEN, "old.gone": "Alt+U" }, overrides: { "old.other": "Alt+U" } }, "Alt+U", "Alt+U"],
    ["the person chose its key already", { overrides: { "chat.later": "Alt+N" } }, "Alt+N", "Alt+N"],
  ];
  for (const [when, over, def, want] of cases)
    test(`an action new to a set, when ${when}: ${JSON.stringify(def)} → ${JSON.stringify(want)}`, () => {
      const s = set({ defaults: FROZEN, ...over });
      assert.deepEqual(fillDefaults(doc(s), releaseOf({ ...R1.defaults, "chat.later": def })), doc({ ...s, defaults: { ...s.defaults, "chat.later": want } }));
    });

  test("two actions new at once on one key: the first in the release's order has it", () => {
    const later = releaseOf({ ...R1.defaults, "chat.first": "Alt+U", "chat.second": { mac: "Alt+U", other: "Alt+I" } });
    assert.deepEqual(filled(set({ defaults: FROZEN }), later), { ...FROZEN, "chat.first": "Alt+U", "chat.second": { mac: null, other: "Alt+I" } });
  });

  test("a filled document has nothing more to fill, however its entries are written", () => {
    const once = fillDefaults(doc(set({})), R1);
    assert.equal(fillDefaults(once, R1), once);
    const pairs = doc(set({ defaults: { ...FROZEN, "session.new": { mac: "Alt+N", other: "Alt+N" } } }));
    assert.equal(fillDefaults(pairs, R1), pairs);
  });
});

describe("a save that lacks frozen defaults", () => {
  // The running release moved New session to Alt+J; the saved set froze Alt+N.
  const later = releaseOf({ ...R1.defaults, "session.new": "Alt+J" });

  test("takes them from the saved set, never from the release; entries it carries stay as sent", () => {
    assert.deepEqual(filled(set({}), later, set({ defaults: FROZEN })), FROZEN);
    assert.deepEqual(filled(set({ defaults: { "session.new": "Alt+J" } }), later, set({ defaults: FROZEN })), { ...FROZEN, "session.new": "Alt+J" });
  });

  test("a set the saved document doesn't have is filled as a read fills it", () => {
    const saved = doc(set({ defaults: FROZEN }));
    const d = fillDefaults(doc(set({ defaults: FROZEN }), set({ id: "new", name: "New" })), later, saved);
    assert.deepEqual(d.sets[1]!.defaults, { ...FROZEN, "session.new": "Alt+J" });
  });

  test("a half that would now clash with a key the save puts in force is no key there", () => {
    // The old window gave Archive Alt+D: Session details' on a Mac, free elsewhere.
    assert.deepEqual(filled(set({ overrides: { "session.archive": "Alt+D" } }), later, set({ defaults: FROZEN })), { ...FROZEN, "details.toggle": { mac: null, other: "Alt+Shift+D" } });
  });

  test("a half under a key the person chose stays, whatever else is on it: it puts no key in force", () => {
    // Swapped in the old window: Archive has Alt+N, New session has Alt+Y.
    const swapped = set({ overrides: { "session.archive": "Alt+N", "session.new": "Alt+Y" } });
    assert.deepEqual(filled(swapped, later, set({ defaults: FROZEN, overrides: { "session.archive": "Alt+Y" } })), FROZEN);
  });

  test("two actions that shared a key in the saved set still do; a third that joins them doesn't", () => {
    const shared = set({ defaults: FROZEN, overrides: { "session.archive": "Alt+N" } });
    assert.deepEqual(filled(set({ overrides: { "session.archive": "Alt+N" } }), later, shared), FROZEN);
    assert.deepEqual(filled(set({ overrides: { "session.archive": "Alt+N", "go.settings": "Alt+N" } }), later, shared), { ...FROZEN, "session.new": null });
    // The same two, on another shared key: not the clash that stood.
    assert.deepEqual(filled(set({ overrides: { "session.archive": "Alt+N s" } }), later, shared), { ...FROZEN, "session.new": null });
  });

  test("an action back on its default by this save gives way to the one whose default that key was all along", () => {
    // Both froze Alt+U: the second arrived while the first had Alt+Y. The old window's Reset of the first drops Alt+Y.
    const both = { ...FROZEN, "chat.first": "Alt+U", "chat.second": "Alt+U" };
    const release = releaseOf({ ...later.defaults, "chat.first": "Alt+U", "chat.second": "Alt+U" });
    assert.deepEqual(filled(set({}), release, set({ defaults: both, overrides: { "chat.first": "Alt+Y" } })), { ...both, "chat.first": null });
  });
});

describe("actions this Sova doesn't know, against the most a set may hold", () => {
  const unknown = (n: number) => Object.fromEntries(Array.from({ length: n }, (_, i) => [`newer.a${i}`, null]));

  test("they stay while everything fits", () => {
    const n = MAX_DEFAULTS - R1.ids.length;
    assert.deepEqual(filled(set({ defaults: unknown(n) }), R1), { ...unknown(n), ...FROZEN });
  });

  test("past it the oldest go, so what a fill makes always passes the document's own check", () => {
    for (const over of [1, R1.ids.length]) {
      const d = fillDefaults(doc(set({ defaults: unknown(MAX_DEFAULTS - R1.ids.length + over) })), R1);
      assert.equal(checkKeyboardSets(d).ok, true);
      const ids = Object.keys(d.sets[0]!.defaults);
      assert.equal(ids.length, MAX_DEFAULTS);
      assert.deepEqual(R1.ids.filter((id) => !ids.includes(id)), []);
      assert.deepEqual([ids.includes(`newer.a${over - 1}`), ids.includes(`newer.a${over}`)], [false, true]);
    }
  });
});
