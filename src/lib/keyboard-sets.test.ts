// Settings → Keyboard's edits to the keyboard sets document (src/lib/keyboard-edits.ts), in-process: every edit keeps
// the document one the server accepts, a recorded key is judged before anything changes, and the set edits keep their
// rules (a copy of the set in force, names unique, the last set stays). Which set is in force is the browser's pick
// (keyboard-client-source.test.ts and the kit tests); here every reading names it: "laptop" unless said.
// Time (R6): 3.7-5.2 s fresh at load 40-79 (about 0.5 s quiet; the rest is machine contention): pure module edits and
// recording judgments, no app, browser or SSR compile.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { KEY_DEFAULTS } from "../../shared/key-defaults";
import { checkKeyboardSets, defaultKeyboardSets, MAX_SETS, type KeyboardSets } from "../../shared/keyboard-sets";
import { keyRow } from "../commands/keys";
import {
  addSet,
  caretWarning,
  changedIn,
  chosenRows,
  clashPairs,
  clashSentence,
  deleteSet,
  GROUPS,
  judgeRecording,
  judgeReset,
  keepKey,
  pendingKey,
  RELEASE_ALT,
  renameSet,
  resetAllKeys,
  resetKey,
  rowNote,
  setKey,
  shownGroups,
  standingClashes,
  waitsForSecondKey,
} from "./keyboard-edits";
import {
  activeSet,
  chordIn,
  REBINDABLE,
} from "./keyboard-sets";
import { defaultChordOf, type KeyId } from "../commands/keys";
import { formatChord, movesCaret, optionTypesInField, unavailableReason } from "./key-bindings";

const two = (): KeyboardSets => ({
  sets: [
    { id: "default", name: "Default", defaults: { ...KEY_DEFAULTS }, overrides: {} },
    { id: "laptop", name: "Laptop", defaults: { ...KEY_DEFAULTS }, overrides: { "session.new": "Alt+Y", "session.archive": "Alt+X" } },
  ],
});
/** The set in force when this browser picked `id` ("laptop"; the first set when the document has none by that id). */
const inForce = (d: KeyboardSets, id = "laptop") => activeSet(d, id);
const accepted = (d: KeyboardSets) => assert.ok(checkKeyboardSets(d).ok, JSON.stringify(checkKeyboardSets(d)));
const key = (d: KeyboardSets, id: Parameters<typeof keyRow>[0], mac = true) => chordIn(inForce(d), keyRow(id), mac);
/** The systems a recorded key is judged on (the browser's own, in the app). */
const MAC = { mac: true, linux: false };
const WINDOWS = { mac: false, linux: false };
const LINUX = { mac: false, linux: true };

describe("reading a set", () => {
  test("a row's key is its override, null when unbound, else its default", () => {
    const d = setKey(two(), "laptop", "sidebar.toggle", null);
    assert.equal(key(d, "session.new"), "Alt+Y");
    assert.equal(key(d, "sidebar.toggle"), null);
    assert.equal(key(d, "details.toggle"), "Alt+D");
    assert.equal(key(d, "details.toggle", false), "Alt+Shift+D");
    assert.equal(chosenRows(inForce(d)).length, 3);
  });

  test("the defaults that go by the system: each system reads its own, and a set's key holds on both", () => {
    const s = inForce(two());
    for (const [mac, toggle, tab2] of [[true, "Alt+D", "Alt+2"], [false, "Alt+Shift+D", "Alt+Shift+2"]] as const) {
      assert.equal(chordIn(s, keyRow("details.toggle"), mac), toggle);
      assert.equal(chordIn(s, keyRow("details.tab2"), mac), tab2);
      assert.equal(changedIn(s, keyRow("details.toggle"), mac), false, "the default is no change");
      const shown = shownGroups(s, "", mac).flatMap((g) => g.rows).find((x) => x.row.id === "details.toggle")!;
      assert.deepEqual([shown.chord, shown.changed], [toggle, false]);
    }
    // A key set on a Mac to the other systems' default: changed on the Mac, the default elsewhere, the same key on both.
    const onMac = setKey(two(), "laptop", "details.toggle", "Alt+Shift+D", { mac: true });
    assert.equal(inForce(onMac).overrides["details.toggle"], "Alt+Shift+D");
    assert.deepEqual([key(onMac, "details.toggle", true), changedIn(inForce(onMac), keyRow("details.toggle"), true)], ["Alt+Shift+D", true]);
    assert.deepEqual([key(onMac, "details.toggle", false), changedIn(inForce(onMac), keyRow("details.toggle"), false)], ["Alt+Shift+D", false]);
    accepted(onMac);
    // Set back to this system's default, the override goes (the row is back to its default on every system); Reset too.
    const other = setKey(two(), "laptop", "details.toggle", "Alt+I");
    assert.ok(!("details.toggle" in inForce(setKey(other, "laptop", "details.toggle", "Alt+Shift+D", { mac: false })).overrides));
    assert.ok(!("details.toggle" in inForce(setKey(other, "laptop", "details.toggle", "Alt+D", { mac: true })).overrides));
    assert.equal(key(resetKey(other, "laptop", "details.toggle"), "details.toggle", false), "Alt+Shift+D");
    // A clash is judged against this system's defaults: Alt+Shift+D is Session details' only off a Mac.
    const off = judgeRecording(s, "session.new", "Alt+Shift+D", WINDOWS);
    assert.ok(off.kind === "clash" && off.others.map((o) => o.id).join() === "details.toggle" && off.swaps);
    assert.equal(clashSentence(off, s, false), "Alt+Shift+D is Session details.");
    // Free on a Mac, but it would clash where Alt+Shift+D is Session details' default: said before it's saved.
    assert.deepEqual(judgeRecording(s, "session.new", "Alt+Shift+D", MAC), {
      kind: "ok",
      chord: "Alt+Shift+D",
      warn: "On Windows and Linux, New session and Session details would both be Alt+Shift+D, so one of them would do nothing there.",
    });
    assert.equal(judgeRecording(s, "session.new", "Alt+D", MAC).kind, "clash");
    assert.deepEqual(judgeRecording(s, "details.toggle", "Alt+Shift+D", WINDOWS), { kind: "same" });
  });

  test("the list shows every rebindable row once, in its group; search narrows by name, does, group or key", () => {
    const all = shownGroups(inForce(two()), "", false);
    assert.deepEqual(all.map((g) => g.group), [...GROUPS]);
    assert.equal(all.flatMap((g) => g.rows).length, REBINDABLE.length);
    assert.ok(!REBINDABLE.some((r) => r.id === "compose.type"));
    const ids = (q: string) => shownGroups(inForce(two()), q, false).flatMap((g) => g.rows.map((r) => r.row.id));
    assert.deepEqual(ids("alt+y"), ["session.new"]); // by the set's key, not the default
    assert.deepEqual(ids("timeline"), ["details.tab2"]);
    assert.ok(ids("session details").includes("details.toggle"));
    assert.deepEqual(ids("nothing-matches-this"), []);
  });
});

describe("recording a key", () => {
  const set = inForce(two());
  test("a key the browser keeps is refused with its reason, and nothing else is judged", () => {
    for (const chord of ["Mod+W", "Mod+T", "Mod+N", "Mod+Shift+T", "Tab"]) {
      const r = judgeRecording(set, "session.new", chord);
      assert.equal(r.kind, "refused", chord);
      assert.ok(r.kind === "refused" && r.why.length > 0);
    }
  });
  test("a plain key a widget owns (Enter, Space, an arrow) is refused alone, and fine with a modifier or after a sequence's first key", () => {
    for (const chord of ["Enter", "Space", "ArrowDown", "ArrowLeft", "Shift+ArrowUp"]) {
      const r = judgeRecording(set, "session.new", chord);
      assert.ok(r.kind === "refused" && /Sova keeps (it|them) for that\.$/.test(r.why), chord);
    }
    for (const chord of ["Alt+Enter", "Mod+Space", "Alt+ArrowLeft", "h Enter"]) assert.equal(judgeRecording(set, "session.new", chord).kind, "ok", chord);
  });
  test("the row's own key changes nothing; a free key is ok", () => {
    assert.deepEqual(judgeRecording(set, "session.new", "Alt+Y"), { kind: "same" });
    assert.deepEqual(judgeRecording(set, "session.new", "Alt+J"), { kind: "ok", chord: "Alt+J" });
  });
  test("a taken key names the row that has it, and offers a swap when the row has a key to give", () => {
    const r = judgeRecording(set, "session.new", "Alt+,");
    assert.ok(r.kind === "clash");
    assert.deepEqual(r.others.map((o) => o.id), ["settings.open"]);
    assert.equal(r.swaps, true);
    assert.equal(clashSentence(r, set, false), "Alt+, is Settings.");
    const unbound = judgeRecording(inForce(setKey(two(), "laptop", "session.new", null)), "session.new", "Alt+,");
    assert.ok(unbound.kind === "clash" && unbound.swaps === false);
  });
  test("the rows with no default key: listed with no key, judged by the same rules, and once bound they hold their key", () => {
    const d = defaultKeyboardSets();
    const s = inForce(d);
    const unbound = REBINDABLE.filter((r) => r.defaultChord === null);
    assert.ok(unbound.length > 10 && unbound.some((r) => r.id === "chat.copy-reply") && unbound.some((r) => r.id === "settings-tab.keyboard"));
    const shown = shownGroups(s, "", false).flatMap((g) => g.rows);
    for (const row of unbound) {
      assert.equal(shown.find((x) => x.row.id === row.id)?.chord, null, `${row.id}: listed, with no key`);
      for (const chord of ["Mod+W", "Tab", "Enter", "ArrowDown"]) assert.equal(judgeRecording(s, row.id, chord).kind, "refused", `${row.id} ${chord}`);
      // Taken: it names the row that has it, and offers no swap (this row has no key to give).
      const taken = judgeRecording(s, row.id, "Alt+D", MAC);
      assert.ok(taken.kind === "clash" && taken.swaps === false && taken.others.map((o) => o.id).join() === "details.toggle", row.id);
      assert.equal(judgeRecording(s, row.id, "Alt+G").kind, "clash", `${row.id}: Alt+G starts the page sequences`);
      assert.deepEqual(judgeRecording(s, row.id, "Alt+Shift+Q"), { kind: "ok", chord: "Alt+Shift+Q" }, row.id);
    }
    // Bound, it holds its key: another row asking for it hears whose it is, with a swap.
    const bound = setKey(d, s.id, "chat.copy-reply", "Alt+Shift+Q");
    accepted(bound);
    const r = judgeRecording(inForce(bound), "session.new", "Alt+Shift+Q");
    assert.ok(r.kind === "clash" && r.swaps && r.others.map((o) => o.id).join() === "chat.copy-reply");
    assert.equal(clashSentence(r, inForce(bound), false), "Alt+Shift+Q is Copy the last reply.");
  });
  test("a key the browser uses is warned about before it's saved, never refused: Alt+D off a Mac, Alt+1..9 on Linux, none on a Mac", () => {
    // Session details and its tabs unbound, so no key here clashes on the other system: only the browser's warning.
    const details: KeyId[] = ["details.toggle", ...([1, 2, 3, 4, 5, 6, 7, 8] as const).map((n) => `details.tab${n}` as const)];
    const quiet = details.reduce((d, id) => setKey(d, "laptop", id, null), two());
    const warnOf = (chord: string, system: typeof MAC, s = inForce(quiet), id: KeyId = "session.new") => {
      const r = judgeRecording(s, id, chord, system);
      assert.ok(r.kind === "ok" || r.kind === "clash", `${chord}: still a key the person may use`);
      return r.warn ?? null;
    };
    for (const system of [WINDOWS, LINUX])
      assert.equal(
        warnOf("Alt+D", system),
        "Alt+D moves to the address bar in browsers on Windows and Linux: Sova takes it whenever New session can act, and the browser gets it the rest of the time.",
      );
    assert.deepEqual(judgeRecording(set, "session.new", "Alt+D", WINDOWS).kind, "ok", "free off a Mac: Session details is Alt+Shift+D there");
    // ...where Alt+D is still Session details' on a Mac: that comes after the browser's warning.
    assert.match((judgeRecording(set, "session.new", "Alt+D", WINDOWS) as { warn: string }).warn, / On a Mac, New session and Session details would both be Alt\+D, so one of them would do nothing there\.$/);
    // A Mac: no warning, free (Session details unbound) or taken.
    const free = inForce(setKey(two(), "laptop", "details.toggle", null));
    assert.deepEqual(judgeRecording(free, "session.new", "Alt+D", MAC), { kind: "ok", chord: "Alt+D" });
    assert.equal(warnOf("Alt+D", MAC), null);
    // Linux's tab keys: Alt+1..8 a tab, Alt+9 the last; not Windows', not a Mac's, not Alt+0.
    for (const n of [1, 2, 3, 4, 5, 6, 7, 8]) {
      assert.match(warnOf(`Alt+${n}`, LINUX)!, new RegExp(`^Alt\\+${n} switches to tab ${n} in browsers on Linux: `));
      assert.equal(warnOf(`Alt+${n}`, WINDOWS), null);
    }
    assert.match(warnOf("Alt+9", LINUX)!, /^Alt\+9 switches to the last tab in browsers on Linux: /);
    for (const chord of ["Alt+0", "Alt+Shift+D", "Alt+Shift+1", "Mod+Alt+D", "Mod+D", "d", "g d", "Alt+M"]) assert.equal(warnOf(chord, LINUX), null, chord);
    // Taken as well: the clash keeps its way out, and the warning comes with it.
    const taken = setKey(two(), "laptop", "session.new", "Alt+D", { mac: false });
    const both = judgeRecording(inForce(taken), "settings.open", "Alt+D", WINDOWS);
    assert.ok(both.kind === "clash" && both.swaps && both.others.map((o) => o.id).join() === "session.new");
    assert.match(both.warn!, /^Alt\+D moves to the address bar .* whenever Settings can act/);
    // Its own key already: nothing to say. Refusals stay refusals.
    assert.deepEqual(judgeRecording(inForce(taken), "session.new", "Alt+D", WINDOWS), { kind: "same" });
    assert.equal(judgeRecording(set, "session.new", "Mod+W", LINUX).kind, "refused");
  });

  test("after any first key a page can have, recording waits for a second (Alt+G then x, g then s); a refused one is judged at once", () => {
    for (const step of ["Alt+G", "g", "Mod+K", "Alt+Shift+D", "?", "Alt+ArrowDown"]) assert.equal(waitsForSecondKey(step), true, step);
    for (const step of ["Mod+W", "Mod+Shift+T", "Tab", "Escape"]) assert.equal(waitsForSecondKey(step), false, step);
    // What the wait makes: an Alt-first sequence that is free.
    assert.deepEqual(judgeRecording(set, "go.settings", "Alt+G x"), { kind: "ok", chord: "Alt+G x" });
  });

  test("a held first key: the wait running out, focus leaving, Tab, Enter or its own button keep it; Esc drops it; a lone modifier waits; any other key is the second", () => {
    for (const first of ["Alt+N", "g", "Alt+G", "Mod+K"]) {
      for (const input of [{ kind: "timeout" }, { kind: "focus-out" }, { kind: "key", step: "Tab" }, { kind: "key", step: "Shift+Tab" }, { kind: "key", step: "Enter" }] as const)
        assert.deepEqual(pendingKey(first, input), { act: "keep", chord: first }, `${first} ${JSON.stringify(input)}`);
      assert.deepEqual(pendingKey(first, { kind: "key", step: "Escape" }), { act: "cancel" });
      assert.deepEqual(pendingKey(first, { kind: "key", step: null }), { act: "wait" });
      for (const step of ["x", "S", "Shift+Enter", "Alt+X", "Mod+Enter", "Shift+Escape", "ArrowDown"])
        assert.deepEqual(pendingKey(first, { kind: "key", step }), { act: "sequence", chord: `${first} ${step}` }, `${first} ${step}`);
    }
  });

  test("a sequence's second key pressed with Alt held is refused with what to do; other refusals keep their own words", () => {
    for (const chord of ["Alt+G Alt+X", "Alt+G Alt+Shift+X", "g Alt+S"]) {
      const r = judgeRecording(set, "go.settings", chord);
      assert.deepEqual(r, { kind: "refused", why: RELEASE_ALT }, chord);
    }
    assert.equal(RELEASE_ALT, "Release Alt before the second key.");
    const ctrl = judgeRecording(set, "go.settings", "Alt+G Mod+X");
    assert.ok(ctrl.kind === "refused" && ctrl.why !== RELEASE_ALT && /first key of a sequence/.test(ctrl.why));
    assert.equal(judgeRecording(set, "go.settings", "Alt+G Shift+X").kind, "ok");
  });

  test("a key that starts a sequence clashes with every sequence it starts", () => {
    const r = judgeRecording(set, "session.new", "Alt+G");
    assert.ok(r.kind === "clash");
    assert.deepEqual(r.others.map((o) => o.id).sort(), ["go.agents", "go.overseer", "go.projects", "go.settings", "go.usage"]);
    assert.equal(r.swaps, false);
    assert.match(clashSentence(r, set, false), /^Alt\+G clashes with .*, and Go to Agents: one key starts the other\.$/);
  });
});

describe("the edits keep a document the server accepts", () => {
  test("swap: the row takes the key and the other row takes its old one; without swap the other loses it", () => {
    const swapped = setKey(two(), "laptop", "session.new", "Alt+,", { swap: true });
    assert.equal(key(swapped, "session.new"), "Alt+,");
    assert.equal(key(swapped, "settings.open"), "Alt+Y");
    const taken = setKey(two(), "laptop", "session.new", "Alt+,");
    assert.equal(key(taken, "settings.open"), null);
    for (const d of [swapped, taken]) accepted(d);
  });

  test("a key set back to its default leaves no override; reset and reset all drop overrides of that set only", () => {
    const back = setKey(two(), "laptop", "session.new", "Alt+N");
    assert.ok(!("session.new" in inForce(back).overrides));
    assert.deepEqual(inForce(resetKey(two(), "laptop", "session.archive")).overrides, { "session.new": "Alt+Y" });
    const other = { ...two(), sets: two().sets.map((s) => (s.id === "default" ? { ...s, overrides: { "go.usage": "g x" } } : s)) };
    const all = resetAllKeys(other, "laptop");
    assert.deepEqual(inForce(all).overrides, {});
    assert.deepEqual(all.sets[0]!.overrides, { "go.usage": "g x" });
  });

  test("Reset onto a key another row holds is judged as recording it: it offers the same ways out, and no two rows end up on one key", () => {
    for (const mac of [true, false]) {
      const system = mac ? MAC : WINDOWS;
      for (const row of REBINDABLE) {
        const def = defaultChordOf(row, mac);
        if (!def) {
          assert.equal(judgeReset(inForce(defaultKeyboardSets()), row.id, system), null, `${row.id}: no key to clash with`);
          continue;
        }
        // Another row (one with no key of its own) took this row's default, with Use It Here: this row lost it.
        const taken = setKey(defaultKeyboardSets(), "default", "chat.copy-reply", def, { mac });
        assert.equal(key(taken, row.id, mac), null, `mac=${mac} ${row.id}: lost its key`);
        const r = judgeReset(inForce(taken), row.id, system);
        assert.ok(r?.kind === "clash" && r.others.map((o) => o.id).join() === "chat.copy-reply" && !r.swaps, `mac=${mac} ${row.id}: ${JSON.stringify(r)}`);
        const back = resetKey(taken, "default", row.id, { mac });
        assert.equal(key(back, row.id, mac), def, `mac=${mac} ${row.id}: back to its default`);
        assert.deepEqual(clashPairs(inForce(back), mac), [], `mac=${mac} ${row.id}: no two rows on one key`);
        accepted(back);
      }
    }
    // The check can fail: a Reset that only drops the row's override (as it once did) leaves two rows on Alt+N.
    const t = inForce(setKey(defaultKeyboardSets(), "default", "chat.copy-reply", "Alt+N", { mac: true }));
    const { ["session.new"]: _dropped, ...rest } = t.overrides;
    assert.equal(clashPairs({ ...t, overrides: rest }, true).length, 1);
    // A row whose default is free just goes back: nothing to judge but the key itself.
    assert.deepEqual(judgeReset(inForce(two()), "session.new", MAC), { kind: "ok", chord: "Alt+N" });
  });

  test("a set made on one system: a key that clashes only on the other is warned before it's saved, and a clash already there shows on that system with a way out", () => {
    // On a Mac Worktrees takes Alt+Shift+D: free there, Session details' default on Windows and Linux.
    const r = judgeRecording(inForce(two()), "chat.worktrees", "Alt+Shift+D", MAC);
    assert.deepEqual(r, {
      kind: "ok",
      chord: "Alt+Shift+D",
      warn: "On Windows and Linux, Worktrees and Session details would both be Alt+Shift+D, so one of them would do nothing there.",
    });
    // The other way round, off a Mac with Alt+D: the browser's warning, then the Mac's clash.
    assert.match((judgeRecording(inForce(two()), "chat.worktrees", "Alt+D", WINDOWS) as { warn: string }).warn, /^Alt\+D moves .* On a Mac, Worktrees and Session details would both be Alt\+D, so one of them would do nothing there\.$/);
    // Saved anyway (Use It Anyway): fine on the Mac, a clash on Windows and Linux, shown under both rows there.
    const saved = setKey(two(), "laptop", "chat.worktrees", "Alt+Shift+D", { mac: true });
    assert.equal(standingClashes(inForce(saved), true).size, 0);
    const off = standingClashes(inForce(saved), false);
    assert.deepEqual([...off].map(([id, rows]) => [id, rows.map((x) => x.id)]), [
      ["chat.worktrees", ["details.toggle"]],
      ["details.toggle", ["chat.worktrees"]],
    ]);
    // Take It From Worktrees on Session details: Worktrees loses its key, and Session details keeps each system's own.
    const kept = keepKey(saved, "laptop", "details.toggle", false);
    assert.deepEqual([key(kept, "details.toggle", false), key(kept, "details.toggle", true), key(kept, "chat.worktrees", true)], ["Alt+Shift+D", "Alt+D", null]);
    // Kept on Worktrees instead: Session details loses its key (told under the row), Worktrees keeps Alt+Shift+D.
    const other = keepKey(saved, "laptop", "chat.worktrees", false);
    assert.deepEqual([key(other, "chat.worktrees", false), key(other, "details.toggle", false)], ["Alt+Shift+D", null]);
    for (const d of [kept, other]) for (const mac of [true, false]) assert.deepEqual(clashPairs(inForce(d), mac), [], `mac=${mac}`);
  });

  test("a new set copies the set in force's keys; ids stay unique; nothing is picked by the document", () => {
    const r = addSet(two(), "  Laptop copy ", inForce(two()));
    assert.ok("doc" in r && r.id === "laptop-copy");
    const s = inForce(r.doc, r.id);
    assert.deepEqual([s.id, s.name, s.overrides], ["laptop-copy", "Laptop copy", two().sets[1]!.overrides]);
    assert.deepEqual(Object.keys(r.doc), ["sets"]);
    const again = addSet({ ...r.doc, sets: r.doc.sets.map((x) => (x.id === "laptop-copy" ? { ...x, name: "Other" } : x)) }, "Laptop copy");
    assert.ok("doc" in again && again.id === "laptop-copy-2");
    // From the first set when none is named: Default's keys.
    assert.deepEqual(inForce(again.doc, again.id!).overrides, {});
    for (const d of [r.doc, again.doc]) accepted(d);
  });

  test("names: refused when empty, too long or taken (case aside); a rename may keep its own name", () => {
    for (const bad of ["", "   ", "x".repeat(41), "laptop", "DEFAULT"]) assert.ok("error" in addSet(two(), bad), bad);
    assert.ok("doc" in renameSet(two(), "laptop", "LAPTOP"));
    assert.ok("error" in renameSet(two(), "laptop", "Default"));
    let d = defaultKeyboardSets();
    for (let i = 1; i < MAX_SETS; i++) d = (addSet(d, `S${i}`) as { doc: KeyboardSets }).doc;
    assert.match((addSet(d, "One more") as { error: string }).error, /up to 20 sets/);
  });

  test("delete: never the last set; a browser whose pick is gone uses the first set left", () => {
    assert.ok("error" in deleteSet(defaultKeyboardSets(), "default"));
    const r = deleteSet(two(), "laptop");
    assert.ok("doc" in r && r.doc.sets.length === 1);
    assert.deepEqual(Object.keys(r.doc), ["sets"]);
    assert.equal(inForce(r.doc, "laptop").id, "default");
    const first = deleteSet(two(), "default");
    assert.ok("doc" in first && inForce(first.doc, "default").id === "laptop");
  });
});

describe("editing and caret keys (the recorder's refusals and warnings, the row's note)", () => {
  const plain = { id: "default", name: "Default", defaults: { ...KEY_DEFAULTS }, overrides: {} };
  const ON_MAC = { mac: true, linux: false };
  const OFF_MAC = [
    { mac: false, linux: false },
    { mac: false, linux: true },
  ];

  test("a text box's editing keys are refused for every row, with what they do there", () => {
    const editing = ["Mod+A", "Mod+C", "Mod+V", "Mod+X", "Mod+Z", "Mod+Y", "Mod+Shift+Z", "Alt+Backspace", "Mod+Backspace", "Alt+Delete", "Mod+Shift+Delete"];
    for (const system of [ON_MAC, ...OFF_MAC])
      for (const row of REBINDABLE)
        for (const chord of editing) assert.deepEqual(judgeRecording(plain, row.id, chord, system), { kind: "refused", why: unavailableReason(chord)! }, `${row.id} ${chord}`);
    assert.deepEqual(judgeRecording(plain, "chat.copy-reply", "Mod+C"), { kind: "refused", why: "Ctrl/⌘+C copies text; Sova keeps it for that." });
  });

  test("a key that moves the caret is warned about on a row that fires in text boxes, naming the systems where it does", () => {
    const chords = ["Alt+ArrowUp", "Alt+Shift+ArrowDown", "Mod+ArrowLeft", "Mod+Home", "Mod+End", "Alt+Home", "Mod+Alt+ArrowUp", "Alt+PageDown", "Alt+Shift+Q"];
    for (const system of [ON_MAC, ...OFF_MAC])
      for (const row of REBINDABLE)
        for (const chord of chords) {
          const where = [movesCaret(chord, true) && "a Mac", movesCaret(chord, false) && "Windows and Linux"].filter(Boolean).join(", ");
          const on = where.includes(",") ? "" : ` on ${where}`; // both: Ctrl on one, ⌘ on the other, so no system is named
          const want = row.textEntry !== "never" && where ? `${formatChord(chord, system.mac)} moves the caret in text boxes${on}; Sova takes it there for ${row.label}.` : null;
          assert.equal(caretWarning(chord, row, system), want, `${row.id} ${chord}`);
          const r = judgeRecording(plain, row.id, chord, system);
          if (want && r.kind !== "same" && r.kind !== "refused") assert.ok(r.warn?.includes(want), `${row.id} ${chord}: ${JSON.stringify(r)}`);
        }
    assert.equal(caretWarning("Alt+ArrowUp", keyRow("chat.focus"), ON_MAC), "Alt+↑ moves the caret in text boxes on a Mac; Sova takes it there for Jump to the message box.");
    assert.equal(caretWarning("Mod+ArrowLeft", keyRow("chat.focus"), OFF_MAC[0]!), "Ctrl+← moves the caret in text boxes; Sova takes it there for Jump to the message box.");
    assert.equal(caretWarning("Mod+ArrowLeft", keyRow("chat.focus"), ON_MAC), "⌘← moves the caret in text boxes; Sova takes it there for Jump to the message box.");
  });

  test("Alt+← and Alt+→ are warned about off a Mac as the browser's Back and Forward, never refused", () => {
    for (const system of OFF_MAC) {
      const back = judgeRecording(plain, "nav.back", "Alt+ArrowLeft", system);
      assert.deepEqual(back, { kind: "ok", chord: "Alt+ArrowLeft", warn: "Alt+← goes back a page in browsers on Windows and Linux: Sova takes it whenever Back can act, and the browser gets it the rest of the time." });
      const fwd = judgeRecording(plain, "nav.forward", "Alt+ArrowRight", system);
      assert.equal(fwd.kind === "ok" && fwd.warn, "Alt+→ goes forward a page in browsers on Windows and Linux: Sova takes it whenever Forward can act, and the browser gets it the rest of the time.");
    }
    // On a Mac the browser doesn't; Back keeps out of text boxes, so the caret is no matter either.
    assert.deepEqual(judgeRecording(plain, "nav.back", "Alt+ArrowLeft", ON_MAC), { kind: "ok", chord: "Alt+ArrowLeft" });
  });

  test("the row's note: Option typing and the caret on a Mac (Next and Previous session's defaults), nothing of the kind elsewhere", () => {
    const notes = (mac: boolean) => REBINDABLE.map((r) => [r.id, rowNote(r, defaultChordOf(r, mac), mac)] as const).filter(([, n]) => n !== null);
    const caret = "In a text box it no longer moves the caret.";
    assert.deepEqual(notes(true).filter(([, n]) => n === caret).map(([id]) => id), ["session.next", "session.prev"]);
    assert.ok(notes(true).every(([id, n]) => n === caret || (n === "Not while typing in a text box." && optionTypesInField(defaultChordOf(keyRow(id), true)))));
    assert.deepEqual(notes(false), []);
    // A key the person gives: Ctrl+← off a Mac moves the caret there; a row that keeps out of text boxes has no note.
    assert.equal(rowNote(keyRow("chat.focus"), "Mod+ArrowLeft", false), caret);
    assert.equal(rowNote(keyRow("chat.focus"), "Alt+ArrowLeft", false), null);
    assert.equal(rowNote(keyRow("chat.copy-reply"), "Alt+ArrowUp", true), null);
    assert.equal(rowNote(keyRow("chat.focus"), "Alt+J", true), "Not while typing in a text box.");
    assert.equal(rowNote(keyRow("chat.focus"), null, true), null);
  });
});

test("the page saves its keys through the form only: the dead save path is not exported", async () => {
  const mod = await import("./keyboard-sets");
  for (const name of ["saveKeyboardSets", "saveWithUndo", "undoReset", "KeyboardSaveError"]) assert.equal(name in mod, false, `${name} is gone (the form is the one save path)`);
  const edits = await import("./keyboard-edits");
  assert.equal("resetAllSaved" in edits, false, "resetAllSaved is gone (Reset All Keys saves through the form)");
});
