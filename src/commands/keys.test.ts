import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { bindKey, defaultChordOf, disarmSequence, effectiveChord, firingRows, keyAria, keyClock, KEYS, keyFires, keyHint, keyRow, nextPrefix, optionTypes, setKeysInForce, withKey, type KeyId, type KeyLike } from "./keys";
import { ariaShortcut, chordsClash, findConflicts, optionTypesInField, parseChord, unavailableReason } from "../lib/key-bindings";
import { keyPlatform } from "../lib/type-anywhere";
import { SETTINGS_TABS } from "../lib/settings-nav";

/** A set's keys in force: this release's defaults with these changed. */
const setOverrides = (o: Record<string, string | null>) => setKeysInForce({ ...Object.fromEntries(KEYS.map((r) => [r.id, r.defaultChord])), ...o });

const field = { tagName: "TEXTAREA" };
const input = { tagName: "INPUT", type: "text" };
const checkbox = { tagName: "INPUT", type: "checkbox" };
const editable = { tagName: "DIV", isContentEditable: true };
const button = { tagName: "BUTTON" };

const ev = (over: Partial<KeyLike>): KeyLike => ({ key: "", code: "", altKey: false, ctrlKey: false, metaKey: false, shiftKey: false, target: button, ...over });
const fires = (id: KeyId, e: KeyLike) => keyFires(keyRow(id), e);
/** Runs `fn` as on a Mac or not (Option types characters on a Mac; Windows reports AltGr as Ctrl+Alt). */
const onPlatform = <T>(mac: boolean, fn: () => T): T => {
  const was = keyPlatform.mac;
  keyPlatform.mac = mac;
  try {
    return fn();
  } finally {
    keyPlatform.mac = was;
  }
};

/** Each single-step key's default chord, as the browser reports it on a US layout. */
const CHORD: Partial<Record<KeyId, KeyLike[]>> = {
  "palette.open": [ev({ key: "k", code: "KeyK", ctrlKey: true }), ev({ key: "k", code: "KeyK", metaKey: true }), ev({ key: "K", code: "KeyK", ctrlKey: true })],
  "overseer.open": [ev({ key: "o", code: "KeyO", altKey: true }), ev({ key: "ø", code: "KeyO", altKey: true })], // macOS Option+O types ø
  "settings.open": [ev({ key: ",", code: "Comma", altKey: true }), ev({ key: "≤", code: "Comma", altKey: true })],
  "session.new": [ev({ key: "n", code: "KeyN", altKey: true }), ev({ key: "Dead", code: "KeyN", altKey: true })], // Option+N is a dead key on a Mac
  "session.next": [ev({ key: "ArrowDown", code: "ArrowDown", altKey: true })],
  "session.prev": [ev({ key: "ArrowUp", code: "ArrowUp", altKey: true })],
  "sidebar.toggle": [ev({ key: "b", code: "KeyB", ctrlKey: true }), ev({ key: "b", code: "KeyB", metaKey: true }), ev({ key: "B", code: "KeyB", metaKey: true })],
  "sidebar.search": [ev({ key: "/", code: "Slash" }), ev({ key: "/", code: "Digit7", shiftKey: true })], // shift+7 on a German layout
  "shortcuts.open": [ev({ key: "?", code: "Slash", shiftKey: true }), ev({ key: "?", code: "Minus", shiftKey: true })], // shift+ß on a German layout
  "model.picker": [ev({ key: "p", code: "KeyP", ctrlKey: true }), ev({ key: "p", code: "KeyP", metaKey: true }), ev({ key: "P", code: "KeyP", ctrlKey: true })],
  "chat.changes": [ev({ key: "m", code: "KeyM", altKey: true }), ev({ key: "µ", code: "KeyM", altKey: true })],
  "chat.worktrees": [ev({ key: "w", code: "KeyW", altKey: true }), ev({ key: "∑", code: "KeyW", altKey: true })],
  "details.toggle": [ev({ key: "d", code: "KeyD", altKey: true }), ev({ key: "∂", code: "KeyD", altKey: true })],
  "details.tab1": [ev({ key: "1", code: "Digit1", altKey: true }), ev({ key: "¡", code: "Digit1", altKey: true })],
  "details.tab2": [ev({ key: "2", code: "Digit2", altKey: true })],
  "details.tab3": [ev({ key: "3", code: "Digit3", altKey: true })],
  "details.tab4": [ev({ key: "4", code: "Digit4", altKey: true })],
  "details.tab5": [ev({ key: "5", code: "Digit5", altKey: true })],
  "details.tab6": [ev({ key: "6", code: "Digit6", altKey: true })],
  "details.tab7": [ev({ key: "7", code: "Digit7", altKey: true })],
  "details.tab8": [ev({ key: "8", code: "Digit8", altKey: true })],
  "compose.type": [ev({ key: "a", code: "KeyA" }), ev({ key: "A", code: "KeyA", shiftKey: true }), ev({ key: "7", code: "Digit7" }), ev({ key: "@", code: "Digit2", shiftKey: true })],
};
/** Off a Mac, the rows whose default goes by the system: Alt+Shift with the key, as Windows and Linux report it on a US layout. */
const OFF_MAC: Partial<Record<KeyId, KeyLike[]>> = {
  "details.toggle": [ev({ key: "D", code: "KeyD", altKey: true, shiftKey: true })],
  ...Object.fromEntries([..."!@#$%^&*"].map((key, i) => [`details.tab${i + 1}`, [ev({ key, code: `Digit${i + 1}`, altKey: true, shiftKey: true })]])),
};
/** A row's default chord as this system's browser reports it. */
const chordsOn = (id: KeyId, mac: boolean): KeyLike[] | undefined => (!mac && OFF_MAC[id]) || CHORD[id];

/** The sequences, each step as the browser reports it. */
const SEQUENCE: Partial<Record<KeyId, KeyLike[]>> = {
  "go.settings": [ev({ key: "g", code: "KeyG", altKey: true }), ev({ key: "s", code: "KeyS" })],
  "go.projects": [ev({ key: "g", code: "KeyG", altKey: true }), ev({ key: "p", code: "KeyP" })],
  "go.overseer": [ev({ key: "g", code: "KeyG", altKey: true }), ev({ key: "o", code: "KeyO" })],
  "go.usage": [ev({ key: "g", code: "KeyG", altKey: true }), ev({ key: "u", code: "KeyU" })],
  "go.agents": [ev({ key: "g", code: "KeyG", altKey: true }), ev({ key: "a", code: "KeyA" })],
};

/** The rows with no default key, written out here rather than read from the table: the person gives them one. */
const UNBOUND: readonly KeyId[] = [
  "session.next-quick",
  "session.prev-quick",
  "nav.back",
  "nav.forward",
  "go.overview",
  "go.orgs",
  "go.shares",
  "go.mesh",
  "session.archive",
  "session.rename",
  "chat.focus",
  "chat.hide-tools",
  "chat.hide-thinking",
  "chat.copy-reply",
  "chat.project",
  "chat.attach",
  "chat.playbooks",
  ...SETTINGS_TABS.map((t) => `settings-tab.${t}` as const),
];
/** The unbound rows that keep out of text fields whatever key they're given (their likely keys edit or copy text). */
const NEVER_IN_FIELD = new Set<KeyId>(["nav.back", "nav.forward", "chat.copy-reply"]);

/** Whether each default key fires in a text field: written out here rather than read from the table. */
const IN_FIELD: Partial<Record<KeyId, boolean>> = {
  "palette.open": true, // takes the browser's Ctrl+K, in a field too
  "overseer.open": true,
  "settings.open": true,
  "session.new": true,
  "session.next": true, // also from the message box
  "session.prev": true,
  "go.settings": true, // Alt+G starts the sequence in a field too
  "go.projects": true, // Alt+G starts the sequence in a field too
  "go.overseer": true, // Alt+G starts the sequence in a field too
  "go.usage": true, // Alt+G starts the sequence in a field too
  "go.agents": true, // Alt+G starts the sequence in a field too
  "sidebar.toggle": true,
  "sidebar.search": false,
  "shortcuts.open": false,
  "model.picker": true,
  "chat.changes": true,
  "chat.worktrees": true,
  "details.toggle": true,
  "details.tab1": true,
  "details.tab2": true,
  "details.tab3": true,
  "details.tab4": true,
  "details.tab5": true,
  "details.tab6": true,
  "details.tab7": true,
  "details.tab8": true,
  "compose.type": false,
};

test("every row has its chord written out here, and no other; the unbound rows have none", () => {
  for (const r of KEYS) {
    if (UNBOUND.includes(r.id)) {
      assert.equal(r.defaultChord, null, `${r.id}: no key until the person gives it one`);
      assert.equal(r.rebindable, true, r.id);
      assert.equal(!!CHORD[r.id] || !!SEQUENCE[r.id], false, r.id);
      continue;
    }
    assert.ok(!!CHORD[r.id] !== !!SEQUENCE[r.id], `${r.id}: one chord list`);
    assert.equal(typeof IN_FIELD[r.id], "boolean", `${r.id}: its text-field rule is written out`);
  }
  assert.equal(UNBOUND.length, new Set(UNBOUND).size);
  for (const id of UNBOUND) assert.ok(KEYS.some((r) => r.id === id), `${id} is a row`);
  assert.deepEqual(KEYS.filter((r) => r.textEntry === "never").map((r) => r.id).sort(), [...NEVER_IN_FIELD].sort());
});

test("unbound rows: no hint, hover text without a key, and no keydown fires them", () => {
  for (const id of UNBOUND) {
    assert.equal(effectiveChord(id), null, id);
    assert.equal(keyHint(id, false), "", id);
    assert.equal(withKey("Do it", id, false), "Do it", id);
  }
  // The conflict sweep below runs every keydown; none of them reaches an unbound row.
});

/** A distinct chord for each unbound row, on both systems at once: Alt+Shift with a letter or digit, then Ctrl/⌘+Alt+Shift,
    leaving out every chord that clashes with a row's default on a Mac or elsewhere (read from the table, so a new default
    can't make two rows fire). */
const KEYS36 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
const BOUND: { chord: string; key: string; mod: boolean }[] = (() => {
  const defaults = KEYS.flatMap((r) => [defaultChordOf(r, true), defaultChordOf(r, false)]).filter((c): c is string => !!c);
  const pool = [false, true].flatMap((mod) => [...KEYS36].map((key) => ({ chord: `${mod ? "Mod+" : ""}Alt+Shift+${key}`, key, mod })));
  return pool.filter((b) => !defaults.some((d) => chordsClash(b.chord, d)));
})();
const chordEvent = (i: number, over: Partial<KeyLike> = {}) => {
  const { key: k, mod } = BOUND[i]!;
  return ev({ key: k, code: /\d/.test(k) ? `Digit${k}` : `Key${k}`, altKey: true, shiftKey: true, ctrlKey: mod, ...over });
};

test("unbound rows, once bound: each fires on its key alone, one row per keydown, with its own text-field rule, on a Mac and elsewhere", () => {
  assert.ok(BOUND.length >= UNBOUND.length, `${BOUND.length} free chords for ${UNBOUND.length} unbound rows`);
  try {
    setOverrides(Object.fromEntries(UNBOUND.map((id, i) => [id, BOUND[i]!.chord])));
    for (const mac of [false, true])
      onPlatform(mac, () => {
        UNBOUND.forEach((id, i) => {
          const e = chordEvent(i);
          assert.deepEqual([...firingRows("window", e), ...firingRows("document", e)].map((r) => r.id), [id], `mac=${mac} ${id} on ${BOUND[i]!.chord}`);
          // A Mod or Alt chord fires in a text field, unless the row keeps out of fields; on a Mac, Option+Shift+letter
          // types there, while ⌘/Ctrl+Option+Shift fires.
          for (const target of [field, input, editable]) assert.equal(fires(id, chordEvent(i, { target })), !NEVER_IN_FIELD.has(id) && !(mac && !BOUND[i]!.mod), `mac=${mac} ${id} in a field`);
          assert.equal(fires(id, chordEvent(i, { target: checkbox })), true, `mac=${mac} ${id}: a checkbox takes no text`);
        });
        // The defaults keep theirs: each single-step default still fires its own row alone, as this system reports it.
        for (const r of KEYS) {
          if (UNBOUND.includes(r.id) || r.id === "compose.type" || !CHORD[r.id]) continue;
          for (const e of chordsOn(r.id, mac)!) assert.deepEqual([...firingRows("window", e), ...firingRows("document", e)].map((x) => x.id), [r.id], `mac=${mac} ${r.id} on ${JSON.stringify(e)}`);
        }
      });
  } finally {
    setOverrides({});
  }
});

test("unbound rows, bound to a plain letter: it fires only outside a text field, and that letter no longer starts a message", () => {
  try {
    for (const id of UNBOUND) {
      setOverrides({ [id]: "x" });
      const x = ev({ key: "x", code: "KeyX" });
      assert.deepEqual([...firingRows("window", x), ...firingRows("document", x)].map((r) => r.id), [id], id);
      for (const target of [field, input, editable]) assert.deepEqual([...firingRows("window", { ...x, target }), ...firingRows("document", { ...x, target })], [], `${id}: x types in a field`);
    }
  } finally {
    setOverrides({});
  }
});

for (const row of KEYS) {
  const chords = CHORD[row.id];
  if (!chords) continue;
  const inField = IN_FIELD[row.id as keyof typeof IN_FIELD];
  test(`${row.id}: fires on its chord, on a Mac or not`, () => {
    for (const mac of [false, true]) onPlatform(mac, () => chordsOn(row.id, mac)!.forEach((e) => assert.equal(fires(row.id, e), true, `mac=${mac} ${JSON.stringify(e)}`)));
  });

  test(`${row.id}: text entry ${inField ? "still fires it" : "ignores it"}${inField && chords[0]!.altKey && chords[0]!.key.length === 1 ? ", except Option typing on a Mac" : ""}`, () => {
    for (const mac of [false, true])
      onPlatform(mac, (): void => {
        const list: KeyLike[] = chordsOn(row.id, mac)!;
        for (const target of [field, input, editable])
          for (const e of list) {
            const typing: boolean = mac && e.altKey && !e.ctrlKey && !e.metaKey && !e.key.startsWith("Arrow"); // a printable key or Dead
            assert.equal(fires(row.id, { ...e, target }), inField && !typing, `mac=${mac} ${JSON.stringify(e)}`);
          }
        // A control that takes no text is no text entry.
        for (const e of list) assert.equal(fires(row.id, { ...e, target: checkbox }), true);
      });
  });

  test(`${row.id}: IME composing ${row.id === "compose.type" ? "stops it" : "changes nothing"} (a composing keydown is "Process")`, () => {
    for (const mac of [false, true])
      onPlatform(mac, () => {
        const list = chordsOn(row.id, mac)!;
        for (const e of list) assert.equal(fires(row.id, { ...e, isComposing: true }), row.id !== "compose.type");
        // An Alt chord reads the key's place, so it still fires on a composing keydown; the others read the key.
        assert.equal(fires(row.id, { ...list[0]!, key: "Process", isComposing: true }), list[0]!.altKey);
      });
  });

  // On a Mac this is also what keeps Alt+Shift+D and Alt+Shift+1..8 off Session details (its keys there are Alt+D, Alt+1..8).
  test(`${row.id}: an extra modifier stops it, on a Mac or not`, () => {
    for (const mac of [false, true])
      onPlatform(mac, () => {
        for (const e of chordsOn(row.id, mac)!)
          for (const mod of ["altKey", "ctrlKey", "metaKey", "shiftKey"] as const) {
            if (e[mod]) continue;
            if ((row.id === "sidebar.search" || row.id === "shortcuts.open") && mod === "shiftKey") continue; // the layout decides Shift on "/" and "?"
            if (row.id === "compose.type" && (mod === "shiftKey" || mod === "altKey")) continue; // Shift types capitals; Option types on a Mac (lib/type-anywhere.test.ts)
            if ((e.ctrlKey || e.metaKey) && (mod === "ctrlKey" || mod === "metaKey")) continue; // Mod is Ctrl or ⌘, and both together
            assert.equal(fires(row.id, { ...e, [mod]: true }), false, `mac=${mac} ${mod} ${JSON.stringify(e)}`);
          }
      });
  });
}

test("Option types on a Mac: in a text field an Alt chord on a printable key fires no row; a named key, ⌘/Ctrl with it, off a Mac or outside a field fires", () => {
  // [event, the row its chord is]: printable keys (a letter, its Option character, a dead key, a digit, punctuation) and named ones.
  const printable: [KeyLike, KeyId][] = [
    [ev({ key: "∂", code: "KeyD", altKey: true }), "details.toggle"],
    [ev({ key: "d", code: "KeyD", altKey: true }), "details.toggle"],
    [ev({ key: "Dead", code: "KeyN", altKey: true }), "session.new"], // Option+N: the ˜ of ñ
    [ev({ key: "¡", code: "Digit1", altKey: true }), "details.tab1"],
    [ev({ key: "≤", code: "Comma", altKey: true }), "settings.open"],
    [ev({ key: "ø", code: "KeyO", altKey: true }), "overseer.open"],
  ];
  const named: [KeyLike, KeyId][] = [
    [ev({ key: "ArrowDown", code: "ArrowDown", altKey: true }), "session.next"],
    [ev({ key: "ArrowUp", code: "ArrowUp", altKey: true }), "session.prev"],
  ];
  const rowsOf = (e: KeyLike) => [...firingRows("window", e), ...firingRows("document", e)].map((r) => r.id);
  for (const mac of [false, true])
    onPlatform(mac, () => {
      for (const [mine, id] of printable)
        for (const target of [field, input, editable, button, checkbox, null]) {
          const e = !mac && OFF_MAC[id] ? { ...mine, shiftKey: true } : mine; // off a Mac, Session details' keys hold Shift too
          const typing = mac && (target === field || target === input || target === editable);
          assert.deepEqual(rowsOf({ ...e, target }), typing ? [] : [id], `mac=${mac} ${e.key} on ${JSON.stringify(target)}`);
          assert.equal(optionTypes({ ...e, target }), typing);
        }
      for (const [e, id] of named) for (const target of [field, input, editable, button]) assert.deepEqual(rowsOf({ ...e, target }), [id], `mac=${mac} ${e.key}`);
    });
  onPlatform(true, () => {
    // Alt+Enter, Alt+Backspace and the like are named keys: never Option typing.
    for (const key of ["Enter", "Backspace", "ArrowLeft", "Tab", "Escape", "F2"]) assert.equal(optionTypes(ev({ key, code: key, altKey: true, target: field })), false, key);
    // ⌘ or Ctrl with Option types nothing: the chord stays a chord.
    for (const mod of [{ metaKey: true }, { ctrlKey: true }]) assert.equal(optionTypes(ev({ key: "∂", code: "KeyD", altKey: true, ...mod, target: field })), false);
    // No Option, no rule: Ctrl/⌘+K still opens the palette from the field.
    assert.equal(optionTypes(ev({ key: "k", code: "KeyK", metaKey: true, target: field })), false);
    // A chord the person binds goes by the same rule.
    try {
      setOverrides({ "chat.hide-tools": "Alt+Shift+H", "chat.hide-thinking": "Alt+PageDown", "chat.focus": "Mod+Alt+J" });
      assert.deepEqual(rowsOf(ev({ key: "Ó", code: "KeyH", altKey: true, shiftKey: true, target: field })), []);
      assert.deepEqual(rowsOf(ev({ key: "Ó", code: "KeyH", altKey: true, shiftKey: true, target: button })), ["chat.hide-tools"]);
      assert.deepEqual(rowsOf(ev({ key: "PageDown", code: "PageDown", altKey: true, target: field })), ["chat.hide-thinking"]);
      assert.deepEqual(rowsOf(ev({ key: "∆", code: "KeyJ", altKey: true, metaKey: true, target: field })), ["chat.focus"]);
    } finally {
      setOverrides({});
    }
  });
  // The chord-side twin Settings → Keyboard's note reads: Alt on a key that types, with no Mod, one step.
  for (const [chord, want] of [["Alt+D", true], ["Alt+1", true], ["Alt+,", true], ["Alt+Shift+H", true], ["Alt+ArrowDown", false], ["Alt+Enter", false], ["Mod+Alt+J", false], ["Mod+K", false], ["j", false], ["g s", false], ["Alt+G s", true], [null, false]] as const)
    assert.equal(optionTypesInField(chord), want, String(chord));
});

/** An element inside a widget of this role (an option of a list box, an item of a menu…). */
const inRole = (role: string) => ({ tagName: "DIV", getAttribute: () => null, parentElement: { tagName: "DIV", getAttribute: (n: string) => (n === "role" ? role : null), parentElement: null } });
/** The widgets whose navigation keys stay theirs, and places that are no such widget. */
const NAV_WIDGETS = [
  { tagName: "SELECT" },
  { tagName: "INPUT", type: "range" },
  { tagName: "INPUT", type: "radio" },
  { tagName: "INPUT", type: "number" },
  ...["listbox", "combobox", "menu", "menubar", "tree", "treegrid", "grid", "radiogroup", "slider", "spinbutton"].map(inRole),
];
const NOT_WIDGETS = [button, checkbox, field, input, editable, inRole("tablist"), inRole("toolbar"), null];
/** Navigation keydowns, each with the chord it is. */
const NAV_DOWNS: [string, Partial<KeyLike>][] = [
  ["Alt+ArrowDown", { key: "ArrowDown", code: "ArrowDown", altKey: true }],
  ["Alt+ArrowUp", { key: "ArrowUp", code: "ArrowUp", altKey: true }],
  ["Alt+Shift+ArrowLeft", { key: "ArrowLeft", code: "ArrowLeft", altKey: true, shiftKey: true }],
  ["Mod+Home", { key: "Home", code: "Home", ctrlKey: true }],
  ["Alt+End", { key: "End", code: "End", altKey: true }],
  ["Mod+PageDown", { key: "PageDown", code: "PageDown", metaKey: true }],
  ["Alt+Enter", { key: "Enter", code: "Enter", altKey: true }],
  ["Mod+Alt+Space", { key: " ", code: "Space", altKey: true, ctrlKey: true }],
];

test("widgets keep their navigation keys: no row fires on an arrow, Home, End, Page Up/Down, Enter or Space in a select, list, menu, grid or the like, on a Mac or not", () => {
  const rebindable = KEYS.filter((r) => r.rebindable);
  for (const mac of [false, true])
    onPlatform(mac, () => {
      for (const [chord, down] of NAV_DOWNS)
        for (const r of rebindable)
          try {
            setOverrides({ [r.id]: chord });
            for (const target of NAV_WIDGETS) assert.equal(fires(r.id, ev({ ...down, target })), false, `mac=${mac} ${r.id} on ${chord} in ${JSON.stringify(target)}`);
            // Elsewhere the row fires by its own rules: everywhere outside a text field, and in one unless it keeps out.
            for (const target of NOT_WIDGETS) {
              const inField = target === field || target === input || target === editable;
              assert.equal(fires(r.id, ev({ ...down, target })), !inField || r.textEntry !== "never", `mac=${mac} ${r.id} on ${chord} at ${JSON.stringify(target)}`);
            }
          } finally {
            setOverrides({});
          }
      // The defaults: Alt+↓ in a dropdown is the dropdown's; a letter (Alt+N) still fires there.
      assert.equal(fires("session.next", ev({ key: "ArrowDown", code: "ArrowDown", altKey: true, target: { tagName: "SELECT" } })), false);
      assert.equal(fires("session.next", ev({ key: "ArrowDown", code: "ArrowDown", altKey: true, target: field })), true, "the message box still switches session");
      // (On a Mac a number input takes Option's characters: it is a text field, Option typing's rule.)
      for (const target of NAV_WIDGETS) assert.equal(fires("session.new", ev({ key: mac ? "Dead" : "n", code: "KeyN", altKey: true, target })), !(mac && "type" in target && target.type === "number"), JSON.stringify(target));
    });
});

test("keys stay where they were: Alt+O and a typed character on the window (after every widget), the rest on the document", () => {
  assert.deepEqual(
    KEYS.filter((r) => r.target === "window").map((r) => r.id),
    ["overseer.open", "compose.type"],
  );
});

test("conflict: no keydown fires two rows, in any target, after any armed step, on a Mac or not", () => {
  const keys = [..."abcdefghijklmnopqrstuvwxyz0123456789/?.,;'[]-=`\\@é", "Process", "Escape", "Enter", "ø", "Dead", " ", "Tab", "ArrowLeft", "ArrowDown", "ArrowUp"];
  const targets = [button, field, checkbox, editable, null];
  const codeOf = (key: string) =>
    /^[a-z]$/i.test(key) ? `Key${key.toUpperCase()}` : /^[0-9]$/.test(key) ? `Digit${key}` : key === "ø" ? "KeyO" : key === "/" ? "Slash" : key === "," ? "Comma" : key.startsWith("Arrow") ? key : "Other";
  for (const mac of [false, true])
    onPlatform(mac, () => {
      for (const prefix of [[], parseChord("Alt+G")!]) {
        let seen = 0;
        const typed = new Set<string>();
        for (const key of keys)
          for (let m = 0; m < 16; m++)
            for (const target of targets)
              for (const upper of [false, true]) {
                const k = upper && key.length === 1 ? key.toUpperCase() : key;
                const e = ev({ key: k, code: codeOf(key), altKey: !!(m & 1), ctrlKey: !!(m & 2), metaKey: !!(m & 4), shiftKey: !!(m & 8), target });
                const all = [...firingRows("window", e, prefix), ...firingRows("document", e, prefix)];
                assert.ok(all.length <= 1, `mac=${mac} prefix=${prefix.length} ${JSON.stringify(e)} fires ${all.map((r) => r.id).join(" and ")}`);
                seen += all.length;
                if (all[0]?.id === "compose.type" && !e.altKey && !e.ctrlKey && !e.metaKey) typed.add(e.shiftKey ? `Shift+${k}` : k); // plain or Shift: an AltGr "/" is a character
              }
        assert.ok(seen > 0); // the sweep reached the chords at all
        assert.ok(typed.has("b") && typed.has("Shift+A") && typed.has("@") && typed.has("Dead") && typed.has("Shift+J"), `mac=${mac}: the sweep reached typed characters`);
        for (const own of ["/", "?", "Shift+/", "Shift+?", " ", "Tab", "ArrowLeft", "Enter", "Escape", "Process"]) assert.equal(typed.has(own), false, `mac=${mac}: ${own} is not a typed character`);
        for (const own of ["j", "k", "g"]) assert.equal(typed.has(own), true, `mac=${mac}: ${own} is a typed character`);
      }
    });
});

test("compose.type: every letter starts a message by default, j, k and g included, and a capital J does", () => {
  for (const letter of "abcdefghijklmnopqrstuvwxyz") assert.equal(fires("compose.type", ev({ key: letter, code: `Key${letter.toUpperCase()}` })), true, letter);
  assert.equal(fires("compose.type", ev({ key: "J", code: "KeyJ", shiftKey: true })), true);
  // After Alt+G, the letter that completes a sequence doesn't type either; one that completes none does.
  const g = parseChord("Alt+G")!;
  assert.equal(keyFires(keyRow("compose.type"), ev({ key: "s", code: "KeyS" }), g), false);
  assert.deepEqual(firingRows("window", ev({ key: "x", code: "KeyX" }), g).map((r) => r.id), ["compose.type"]);
});

test("Ctrl/⌘+K opens the palette, in a text field too; Ctrl/⌘+Shift+K doesn't", () => {
  for (const mac of [false, true])
    onPlatform(mac, () => {
      for (const mod of [{ ctrlKey: true }, { metaKey: true }])
        for (const target of [button, field, input, editable, null]) {
          const e = ev({ key: "k", code: "KeyK", ...mod, target });
          assert.deepEqual([...firingRows("window", e), ...firingRows("document", e)].map((r) => r.id), ["palette.open"], `mac=${mac} ${JSON.stringify(e)}`);
          assert.deepEqual([...firingRows("window", { ...e, shiftKey: true }), ...firingRows("document", { ...e, shiftKey: true })].map((r) => r.id), []);
        }
    });
});

test("compose.type: /, ?, Alt+O and every Alt chord keep their own rows, on a Mac or not", () => {
  for (const mac of [false, true])
    onPlatform(mac, () => {
      for (const id of Object.keys(CHORD) as KeyId[]) {
        if (id === "compose.type") continue;
        for (const e of chordsOn(id, mac)!) {
          assert.equal(fires(id, e), true, `mac=${mac} ${id}`);
          assert.equal(fires("compose.type", e), false, `mac=${mac} ${JSON.stringify(e)} stays ${id}'s`);
        }
      }
    });
});

test("compose.type: Windows AltGr (Ctrl+Alt) types its character; GroupView's Ctrl+Alt+arrows stay the workspace's", () => {
  onPlatform(false, () => {
    assert.equal(fires("compose.type", ev({ key: "@", code: "KeyQ", ctrlKey: true, altKey: true, target: button })), true);
    for (const key of ["ArrowLeft", "ArrowRight"]) assert.equal(fires("compose.type", ev({ key, code: key, ctrlKey: true, altKey: true, target: button })), false);
    // AltGr on Alt chords' keys is a character, not the chord.
    assert.deepEqual(firingRows("document", ev({ key: "đ", code: "KeyD", ctrlKey: true, altKey: true })).map((r) => r.id), []);
  });
});

test("sequences: Alt+G arms, the next plain key completes its row within the window; in a text field it arms off a Mac only", () => {
  for (const [id, [first, second]] of Object.entries(SEQUENCE) as [KeyId, KeyLike[]][]) {
    assert.deepEqual(firingRows("document", first!).map((r) => r.id), [], `${id}: Alt+G alone fires nothing`);
    const armed = nextPrefix(first!, []);
    assert.equal(armed.length, 1, id);
    assert.deepEqual(firingRows("document", second!, armed).map((r) => r.id), [id]);
    assert.deepEqual(nextPrefix(second!, armed), [], `${id}: completing disarms`);
    // Off a Mac, Alt+G starts it in a field and the next plain letter goes to navigation; on a Mac Option+G types.
    for (const mac of [false, true])
      onPlatform(mac, () => {
        assert.equal(nextPrefix({ ...first!, target: field }, []).length, mac ? 0 : 1, `mac=${mac} ${id}`);
        assert.equal(keyFires(keyRow(id), { ...second!, target: field }, armed), true, `mac=${mac}: the second step is a plain letter`);
      });
  }
  const g = parseChord("Alt+G")!;
  // A key that completes nothing disarms and counts as itself: j after Alt+G types.
  assert.deepEqual(firingRows("window", ev({ key: "j", code: "KeyJ" }), g).map((r) => r.id), ["compose.type"]);
  assert.deepEqual(nextPrefix(ev({ key: "x", code: "KeyX" }), g), []);
  // A lone modifier keeps it armed; g again re-arms.
  assert.deepEqual(nextPrefix(ev({ key: "Shift", code: "ShiftLeft", shiftKey: true }), g), g);
  assert.equal(nextPrefix(ev({ key: "g", code: "KeyG", altKey: true }), g).length, 1);
});

// ---- overrides ----

test("overrides: an effective chord replaces the default, null unbinds, and hints follow", () => {
  try {
    assert.equal(keyHint("details.toggle", true), "Alt+D");
    assert.equal(keyHint("palette.open", true), "⌘K");
    assert.equal(keyHint("palette.open", false), "Ctrl+K");
    assert.equal(keyHint("go.settings", false), "Alt+G then s");
    assert.equal(withKey("Session details", "details.toggle", true), "Session details (Alt+D)");
    assert.equal(withKey("Archive", "session.archive", false), "Archive", "unbound: no key");
    setOverrides({ "details.toggle": "alt+i", "session.next": null, "compose.type": "x", nope: "Alt+Q", "go.agents": "not a chord+" });
    assert.equal(effectiveChord("details.toggle"), "Alt+I");
    assert.equal(effectiveChord("session.next"), null);
    assert.equal(effectiveChord("go.agents"), null, "a saved key that isn't a chord is no key, as Settings → Keyboard shows it: never the release's default");
    assert.equal(withKey("Session details", "details.toggle", false), "Session details (Alt+I)");
    assert.equal(effectiveChord("compose.type"), defaultChordOf(keyRow("compose.type")), "the typed character isn't rebindable: its override is dropped");
    // The new chord fires the row; neither system's default does any more; an unbound row fires on nothing, and its key types again.
    for (const mac of [false, true])
      onPlatform(mac, () => {
        assert.deepEqual(firingRows("document", ev({ key: "i", code: "KeyI", altKey: true })).map((r) => r.id), ["details.toggle"]);
        assert.deepEqual(firingRows("document", ev({ key: "d", code: "KeyD", altKey: true })).map((r) => r.id), []);
        assert.deepEqual(firingRows("document", ev({ key: "D", code: "KeyD", altKey: true, shiftKey: true })).map((r) => r.id), []);
      });
    assert.deepEqual(firingRows("window", ev({ key: "j", code: "KeyJ" })).map((r) => r.id), ["compose.type"]);
    // Text-entry scope follows the chord: a plain key bound to Session details doesn't fire in a field.
    setOverrides({ "details.toggle": "i" });
    assert.equal(keyFires(keyRow("details.toggle"), ev({ key: "i", code: "KeyI", target: field })), false);
    assert.equal(keyFires(keyRow("details.toggle"), ev({ key: "i", code: "KeyI", target: button })), true);
  } finally {
    setOverrides({});
  }
  assert.equal(effectiveChord("details.toggle", true), "Alt+D");
  assert.equal(effectiveChord("details.toggle", false), "Alt+Shift+D");
});

// ---- defaults by system ----

/** The rows whose default goes by the system, written out here: [row, a Mac's, everywhere else's]. */
const BY_SYSTEM: [KeyId, string, string][] = [
  ["details.toggle", "Alt+D", "Alt+Shift+D"],
  ...[1, 2, 3, 4, 5, 6, 7, 8].map((n): [KeyId, string, string] => [`details.tab${n}` as KeyId, `Alt+${n}`, `Alt+Shift+${n}`]),
];

test("defaults by system: Session details and its tabs are Alt+D and Alt+1..8 on a Mac, Alt+Shift+D and Alt+Shift+1..8 elsewhere; every other row is one chord everywhere", () => {
  for (const r of KEYS) {
    const own = BY_SYSTEM.find(([id]) => id === r.id);
    if (!own) {
      assert.ok(r.defaultChord === null || typeof r.defaultChord === "string", `${r.id}: one default everywhere`);
      assert.equal(defaultChordOf(r, true), defaultChordOf(r, false), r.id);
      continue;
    }
    const [, mac, other] = own;
    assert.equal(defaultChordOf(r, true), mac);
    assert.equal(defaultChordOf(r, false), other);
    // What the palette, the shortcut sheet and hover text read (keyHint, withKey), and the platform default's own read.
    assert.equal(effectiveChord(r.id, true), mac);
    assert.equal(effectiveChord(r.id, false), other);
    for (const m of [false, true]) onPlatform(m, () => assert.equal(effectiveChord(r.id), m ? mac : other, `${r.id} mac=${m}`));
  }
  // Hover text reads this system's default (the loop's effectiveChord is what withKey reads).
  assert.equal(withKey("Timeline", "details.tab2", false), "Timeline (Alt+Shift+2)");
});

// Each system's own chord firing its row is the per-row loop's ("fires on its chord, on a Mac or not"); this is the other
// system's chord firing nothing.
test("defaults by system: off a Mac Alt+D and Alt+1..8 run no row (they stay the browser's); on a Mac Alt+Shift+D and Alt+Shift+1..8 run no key row", () => {
  const rowsOf = (e: KeyLike) => [...firingRows("window", e), ...firingRows("document", e)].map((r) => r.id);
  const plain = (n: string) => (n === "D" ? ev({ key: "d", code: "KeyD", altKey: true }) : ev({ key: n, code: `Digit${n}`, altKey: true }));
  const shifted = (n: string) => (n === "D" ? ev({ key: "D", code: "KeyD", altKey: true, shiftKey: true }) : ev({ key: "!@#$%^&*"[Number(n) - 1]!, code: `Digit${n}`, altKey: true, shiftKey: true }));
  for (const [, macChord] of BY_SYSTEM) {
    const n = macChord.slice(4);
    for (const target of [button, field, null]) {
      onPlatform(false, () => assert.deepEqual(rowsOf({ ...plain(n), target }), [], `off a Mac: Alt+${n} is the browser's`));
      // Option+Shift types a character on a Mac (Î, ⁄), which only the typed-character row may start; no other row fires.
      onPlatform(true, () => assert.deepEqual(rowsOf({ ...shifted(n), target }).filter((r) => r !== "compose.type"), [], `Mac: Alt+Shift+${n} fires no key row`));
    }
  }
});

// A set's key replacing a default on both systems is the overrides test's (Alt+I for Session details).
test("defaults by system: no key unbinds a row on both systems; a set's key that is the other system's default holds on both", () => {
  try {
    setOverrides({ "details.tab1": null });
    for (const mac of [false, true])
      onPlatform(mac, () => {
        for (const e of [...CHORD["details.tab1"]!, ...OFF_MAC["details.tab1"]!]) assert.deepEqual(firingRows("document", e).map((r) => r.id), [], `mac=${mac} ${JSON.stringify(e)}`);
        assert.equal(effectiveChord("details.tab1"), null);
        assert.equal(withKey("Session", "details.tab1", mac), "Session");
      });
    // An override that is the other system's default is still the set's key on both: a Mac gets Alt+Shift+D too.
    setOverrides({ "details.toggle": "Alt+Shift+D" });
    for (const mac of [false, true]) onPlatform(mac, () => assert.equal(effectiveChord("details.toggle"), "Alt+Shift+D"));
  } finally {
    setOverrides({});
  }
});

test("the defaults clash nowhere, on a Mac or not, and none is a key a page can't get", () => {
  for (const mac of [false, true]) {
    assert.deepEqual(findConflicts(KEYS.map((r) => [r.id, defaultChordOf(r, mac)] as const)), [], `mac=${mac}`);
    for (const r of KEYS) if (defaultChordOf(r, mac)) assert.equal(unavailableReason(defaultChordOf(r, mac)), null, r.id);
  }
  // Only the typed character isn't rebindable; every row is in one of the five groups.
  assert.deepEqual(KEYS.filter((r) => !r.rebindable).map((r) => r.id), ["compose.type"]);
  assert.deepEqual([...new Set(KEYS.map((r) => r.group))].sort(), ["Chat", "Navigation", "Pages", "Session details", "Settings"]);
});

// ---- dispatch, on stand-in window and document ----

const g = globalThis as unknown as { window?: EventTarget; document?: EventTarget };
const was = { window: g.window, document: g.document };
const unbinds: (() => void)[] = [];
afterEach(() => {
  while (unbinds.length) unbinds.pop()!();
  g.window = was.window;
  g.document = was.document;
});

class Counting extends EventTarget {
  n = 0;
  override addEventListener(...a: Parameters<EventTarget["addEventListener"]>) {
    this.n++;
    super.addEventListener(...a);
  }
  override removeEventListener(...a: Parameters<EventTarget["removeEventListener"]>) {
    this.n--;
    super.removeEventListener(...a);
  }
}
const stage = () => {
  const w = new Counting();
  const d = new Counting();
  g.window = w;
  g.document = d;
  return { w, d };
};
const keydown = (over: Partial<KeyLike>) => {
  const e = new Event("keydown", { cancelable: true }) as Event & KeyLike;
  const { target: _t, ...props } = ev(over); // dispatch sets the target
  for (const [k, v] of Object.entries(props)) Object.defineProperty(e, k, { value: v });
  return e;
};

test("dispatch: an owner that acts prevents the default; one that declines leaves it", () => {
  const { d } = stage();
  let ran = 0;
  let ok = false;
  unbinds.push(bindKey("model.picker", () => (ran++, ok)));
  const declined = keydown(CHORD["model.picker"]![0]!);
  d.dispatchEvent(declined);
  assert.equal(ran, 1);
  assert.equal(declined.defaultPrevented, false);
  ok = true;
  const acted = keydown(CHORD["model.picker"]![0]!);
  d.dispatchEvent(acted);
  assert.equal(acted.defaultPrevented, true);
});

test("dispatch: a typed character reaches its owner on the window, which declines, so the browser types it", () => {
  const { w } = stage();
  let ran = 0;
  unbinds.push(bindKey("compose.type", () => (ran++, false)));
  const typed = keydown({ key: "n", code: "KeyN" });
  w.dispatchEvent(typed);
  assert.equal(ran, 1);
  assert.equal(typed.defaultPrevented, false);
});

test("dispatch: a key on the wrong target, or not its chord, runs nothing", () => {
  const { w, d } = stage();
  let ran = 0;
  unbinds.push(bindKey("overseer.open", () => (ran++, true)));
  d.dispatchEvent(keydown(CHORD["overseer.open"]![0]!)); // the stand-in document doesn't bubble to the window
  w.dispatchEvent(keydown({ key: "o", code: "KeyO" }));
  assert.equal(ran, 0);
  w.dispatchEvent(keydown(CHORD["overseer.open"]![0]!));
  assert.equal(ran, 1);
});

test("dispatch: every owner of a key runs (two composers), and the listeners come and go with the binds", () => {
  const { w, d } = stage();
  const order: string[] = [];
  const a = bindKey("model.picker", () => (order.push("a"), true));
  unbinds.push(a);
  const b = bindKey("model.picker", () => (order.push("b"), false));
  unbinds.push(b);
  const s = bindKey("sidebar.search", () => true);
  unbinds.push(s);
  assert.equal(d.n, 1); // one document listener for all its keys
  assert.equal(w.n, 0);
  d.dispatchEvent(keydown(CHORD["model.picker"]![0]!));
  assert.deepEqual(order, ["a", "b"]);
  a();
  a(); // idempotent
  d.dispatchEvent(keydown(CHORD["model.picker"]![0]!));
  assert.deepEqual(order, ["a", "b", "b"]);
  b();
  assert.equal(d.n, 1);
  const same = () => (order.push("same"), true);
  const one = bindKey("model.picker", same);
  unbinds.push(one);
  bindKey("model.picker", same)();
  d.dispatchEvent(keydown(CHORD["model.picker"]![0]!));
  assert.deepEqual(order.slice(-1), ["same"]); // one function bound twice unbinds singly
  one();
  s();
  assert.equal(d.n, 0);
});

test("dispatch: Alt+G then s within 1.5 s runs Go to Settings once; after the window, s is just s", () => {
  const { d, w } = stage();
  const clock = keyClock.now;
  let t = 1000;
  keyClock.now = () => t;
  disarmSequence();
  try {
    const ran: string[] = [];
    unbinds.push(bindKey("go.settings", () => (ran.push("settings"), true)));
    unbinds.push(bindKey("compose.type", () => (ran.push("typed"), false)));
    const fire = (over: Partial<KeyLike>) => {
      const e = keydown(over);
      d.dispatchEvent(e);
      w.dispatchEvent(e); // as the browser bubbles document → window
      return e;
    };
    fire({ key: "g", code: "KeyG", altKey: true });
    t += 1400;
    const s = fire({ key: "s", code: "KeyS" });
    assert.deepEqual(ran, ["settings"], "one row, and the window's typed-character row sees the armed g too");
    assert.equal(s.defaultPrevented, true);
    fire({ key: "g", code: "KeyG", altKey: true });
    t += 1600;
    fire({ key: "s", code: "KeyS" });
    assert.deepEqual(ran, ["settings", "typed"], "late: s types");
    fire({ key: "g", code: "KeyG", altKey: true });
    fire({ key: "Shift", code: "ShiftLeft", shiftKey: true });
    fire({ key: "x", code: "KeyX" });
    fire({ key: "s", code: "KeyS" });
    assert.deepEqual(ran, ["settings", "typed", "typed", "typed"], "x disarms Alt+G; s then types");
  } finally {
    keyClock.now = clock;
    disarmSequence();
  }
});

test("dispatch: a modal-ignored row doesn't fire while an overlay is open; a modal-firing row does", () => {
  onPlatform(true, () => modalIgnored());
});
function modalIgnored() {
  const { d } = stage();
  let open = true;
  const overlay = { tagName: "DIV", getAttribute: (n: string) => (n === "role" ? "dialog" : null), hasAttribute: () => false };
  (d as unknown as { querySelectorAll(s: string): unknown[] }).querySelectorAll = () => (open ? [overlay] : []);
  const ran: string[] = [];
  unbinds.push(bindKey("details.toggle", () => (ran.push("details"), true)));
  unbinds.push(bindKey("palette.open", () => (ran.push("palette"), true)));
  d.dispatchEvent(keydown(CHORD["details.toggle"]![0]!));
  d.dispatchEvent(keydown(CHORD["palette.open"]![0]!));
  assert.deepEqual(ran, ["palette"]);
  open = false;
  d.dispatchEvent(keydown(CHORD["details.toggle"]![0]!));
  assert.deepEqual(ran, ["palette", "details"]);
}

test("dispatch: a clash that slips past the settings still runs one row", () => {
  const { d } = stage();
  const was = keyPlatform.mac;
  keyPlatform.mac = true; // Alt+D is Session details' key on a Mac
  try {
    setOverrides({ "chat.worktrees": "Alt+D" });
    const ran: string[] = [];
    unbinds.push(bindKey("details.toggle", () => (ran.push("details"), true)));
    unbinds.push(bindKey("chat.worktrees", () => (ran.push("worktrees"), true)));
    d.dispatchEvent(keydown(CHORD["details.toggle"]![0]!));
    assert.deepEqual(ran, ["worktrees"], "the first row in table order");
  } finally {
    setOverrides({});
    keyPlatform.mac = was;
  }
});

test("dispatch: an unbound row runs nothing until bound; bound, its owner runs once and the letter types nothing", () => {
  const { d, w } = stage();
  try {
    const ran: string[] = [];
    unbinds.push(bindKey("chat.copy-reply", () => (ran.push("copy"), true)));
    unbinds.push(bindKey("compose.type", () => (ran.push("typed"), false)));
    const fire = (over: Partial<KeyLike>) => {
      const e = keydown(over);
      d.dispatchEvent(e);
      w.dispatchEvent(e); // as the browser bubbles document → window
      return e;
    };
    fire({ key: "y", code: "KeyY" });
    assert.deepEqual(ran, ["typed"], "unbound: y starts a message");
    setOverrides({ "chat.copy-reply": "y" });
    const e = fire({ key: "y", code: "KeyY" });
    assert.deepEqual(ran, ["typed", "copy"]);
    assert.equal(e.defaultPrevented, true);
  } finally {
    setOverrides({});
  }
});

test("a screen reader's key: every row's chord in aria-keyshortcuts' form on each system, none for a sequence or no key, and it follows a rebind", () => {
  for (const mac of [false, true])
    onPlatform(mac, () => {
      for (const r of KEYS) {
        const chord = r.id === "compose.type" ? null : effectiveChord(r.id, mac);
        const one = !!chord && parseChord(chord)!.length === 1;
        assert.equal(keyAria(r.id, mac), one ? ariaShortcut(chord, mac)! : undefined, `mac=${mac} ${r.id}`);
      }
      assert.equal(keyAria("palette.open", mac), mac ? "Meta+K" : "Control+K");
      assert.equal(keyAria("session.next", mac), "Alt+ArrowDown");
      assert.equal(keyAria("go.settings", mac), undefined, "Alt+G then s has no aria form");
      try {
        setOverrides({ "session.new": "Mod+Alt+N" });
        assert.equal(keyAria("session.new", mac), mac ? "Meta+Alt+N" : "Control+Alt+N", "the New Session button's key follows a rebind");
        setOverrides({ "session.new": null });
        assert.equal(keyAria("session.new", mac), undefined);
      } finally {
        setOverrides({});
      }
    });
});
