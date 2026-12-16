import assert from "node:assert/strict";
import { test } from "node:test";
import { ariaShortcut, browserUses, chordForSystem, chordFromEvent, chordsClash, cleanOverrides, findConflicts, firesInTextEntry, formatChord, movesCaret, normalizeChord, parseChord, stepMatches, SUBMIT_CHORD, submitsDialog, unavailableReason, type StepEvent } from "./key-bindings";

const ev = (over: Partial<StepEvent>): StepEvent => ({ key: "", code: "", altKey: false, ctrlKey: false, metaKey: false, shiftKey: false, ...over });
const matches = (chord: string, e: Partial<StepEvent>) => {
  const steps = parseChord(chord);
  assert.ok(steps && steps.length === 1, chord);
  return stepMatches(steps[0]!, ev(e));
};

test("normalize: modifiers in order Mod, Alt, Shift; aliases; letters uppercase once modified, lowercase alone", () => {
  const cases: [string, string | null][] = [
    ["Mod+K", "Mod+K"],
    ["ctrl+k", "Mod+K"],
    ["cmd+k", "Mod+K"],
    ["Shift+Alt+n", "Alt+Shift+N"],
    ["alt+down", "Alt+ArrowDown"],
    ["Alt+,", "Alt+,"],
    ["alt+comma", "Alt+,"],
    ["J", "j"],
    ["Shift+j", "Shift+J"],
    ["g  S", "g s"],
    ["Shift+?", "?"], // the layout decides Shift on a punctuation key
    ["Shift+/", "/"],
    ["Alt+Shift+/", "Alt+Shift+/"], // with Alt the key's place matters, so Shift stays
    ["Alt++", "Alt++"],
    ["esc", "Escape"],
    ["space", "Space"],
    ["", null],
    ["Mod+", null],
    ["Hyper+K", null],
    ["Alt+Alt+K", null],
    ["Alt+ö", null], // a non-ASCII key has no place to match on
    ["Mod+Mod", null],
  ];
  for (const [inp, out] of cases) assert.equal(normalizeChord(inp), out, inp);
  // Normalizing is idempotent over every chord it accepts.
  for (const [, out] of cases) if (out) assert.equal(normalizeChord(out), out);
});

test("format: Ctrl off a Mac, ⌘ glued on one; arrows as arrows; sequences with 'then'", () => {
  assert.equal(formatChord("Mod+K"), "Ctrl+K");
  assert.equal(formatChord("Mod+K", true), "⌘K");
  assert.equal(formatChord("Mod+Shift+K", true), "⌘Shift+K");
  assert.equal(formatChord("Alt+D", true), "Alt+D");
  assert.equal(formatChord("Alt+ArrowDown"), "Alt+↓");
  assert.equal(formatChord("g s"), "g then s");
  assert.equal(formatChord("Shift+J"), "Shift+J");
  assert.equal(formatChord("Escape"), "Esc");
  assert.equal(formatChord(null), "");
  assert.equal(formatChord("nonsense+"), "");
});

test("match: an Alt step goes by e.code, so a Mac's Option characters and dead keys still match", () => {
  assert.equal(matches("Alt+N", { key: "Dead", code: "KeyN", altKey: true }), true); // Option+N on a Mac
  assert.equal(matches("Alt+O", { key: "ø", code: "KeyO", altKey: true }), true);
  assert.equal(matches("Alt+1", { key: "¡", code: "Digit1", altKey: true }), true);
  assert.equal(matches("Alt+,", { key: "≤", code: "Comma", altKey: true }), true);
  assert.equal(matches("Alt+ArrowDown", { key: "ArrowDown", code: "ArrowDown", altKey: true }), true);
  assert.equal(matches("Alt+N", { key: "n", code: "KeyN" }), false, "Alt is needed");
  assert.equal(matches("Alt+N", { key: "N", code: "KeyN", altKey: true, shiftKey: true }), false, "Shift must match");
  assert.equal(matches("Alt+N", { key: "n", code: "KeyN", altKey: true, ctrlKey: true }), false, "Windows AltGr (Ctrl+Alt) is no Alt chord");
  assert.equal(matches("Alt+N", { key: "b", code: "KeyB", altKey: true }), false, "the place, not the letter");
});

test("match: Mod is Ctrl or ⌘, either; a non-ASCII layout falls back to the key's place", () => {
  for (const mod of [{ ctrlKey: true }, { metaKey: true }, { ctrlKey: true, metaKey: true }]) assert.equal(matches("Mod+K", { key: "k", code: "KeyK", ...mod }), true);
  assert.equal(matches("Mod+K", { key: "K", code: "KeyK", ctrlKey: true }), true, "Caps Lock");
  assert.equal(matches("Mod+K", { key: "л", code: "KeyK", ctrlKey: true }), true, "Cyrillic");
  assert.equal(matches("Mod+K", { key: "x", code: "KeyK", ctrlKey: true }), false, "an ASCII layout goes by its letter (Dvorak)");
  assert.equal(matches("Mod+K", { key: "k", code: "KeyK" }), false);
  assert.equal(matches("Mod+K", { key: "k", code: "KeyK", ctrlKey: true, shiftKey: true }), false);
  assert.equal(matches("Mod+K", { key: "k", code: "KeyK", ctrlKey: true, altKey: true }), false);
});

test("match: a plain punctuation key lets the layout decide Shift; a plain letter doesn't", () => {
  assert.equal(matches("?", { key: "?", code: "Slash", shiftKey: true }), true);
  assert.equal(matches("?", { key: "?", code: "Minus", shiftKey: true }), true); // shift+ß, German
  assert.equal(matches("/", { key: "/", code: "Digit7", shiftKey: true }), true); // shift+7, German
  assert.equal(matches("j", { key: "j", code: "KeyJ" }), true);
  assert.equal(matches("j", { key: "J", code: "KeyJ", shiftKey: true }), false, "a capital types");
  assert.equal(matches("j", { key: "j", code: "KeyJ", ctrlKey: true }), false);
  assert.equal(matches("j", { key: "о", code: "KeyJ" }), false, "a plain key goes by what the layout types");
  assert.equal(matches("Space", { key: " ", code: "Space" }), true);
});

test("record: chordFromEvent gives the canonical chord, Ctrl or ⌘ as Mod, an Alt key by its place; a lone modifier is none", () => {
  assert.equal(chordFromEvent(ev({ key: "k", code: "KeyK", metaKey: true })), "Mod+K");
  assert.equal(chordFromEvent(ev({ key: "k", code: "KeyK", ctrlKey: true })), "Mod+K");
  assert.equal(chordFromEvent(ev({ key: "Dead", code: "KeyN", altKey: true })), "Alt+N");
  assert.equal(chordFromEvent(ev({ key: "≤", code: "Comma", altKey: true })), "Alt+,");
  assert.equal(chordFromEvent(ev({ key: "ArrowDown", code: "ArrowDown", altKey: true })), "Alt+ArrowDown");
  assert.equal(chordFromEvent(ev({ key: "?", code: "Slash", shiftKey: true })), "?");
  assert.equal(chordFromEvent(ev({ key: "J", code: "KeyJ", shiftKey: true })), "Shift+J");
  assert.equal(chordFromEvent(ev({ key: "j", code: "KeyJ" })), "j");
  assert.equal(chordFromEvent(ev({ key: "л", code: "KeyK", ctrlKey: true })), "Mod+K");
  for (const key of ["Shift", "Control", "Alt", "Meta", "AltGraph", "CapsLock", "Process", "Dead", "Unidentified"]) assert.equal(chordFromEvent(ev({ key, code: "" })), null, key);
  assert.equal(chordFromEvent({ ...ev({ key: "a", code: "KeyA" }), isComposing: true }), null);
  // Every recorded chord matches the keydown it came from.
  const downs = [ev({ key: "k", code: "KeyK", metaKey: true }), ev({ key: "Dead", code: "KeyN", altKey: true }), ev({ key: "?", code: "Slash", shiftKey: true }), ev({ key: "J", code: "KeyJ", shiftKey: true }), ev({ key: "ArrowUp", code: "ArrowUp", altKey: true })];
  for (const d of downs) assert.equal(stepMatches(parseChord(chordFromEvent(d))![0]!, d), true, JSON.stringify(d));
});

test("text entry: a Mod or Alt chord fires in a text box; a plain key or a sequence types there", () => {
  for (const c of ["Mod+K", "Alt+D", "Alt+ArrowDown", "Mod+Shift+P"]) assert.equal(firesInTextEntry(c), true, c);
  for (const c of ["j", "/", "?", "Shift+J", "g s", "Space", null]) assert.equal(firesInTextEntry(c), false, String(c));
});

test("unavailable: the browser's tab and window keys, Tab, Esc and a modified later step are refused with a reason", () => {
  for (const c of ["Mod+W", "Mod+T", "Mod+N", "Mod+Tab", "Mod+Shift+T", "Mod+Shift+N", "Tab", "Shift+Tab", "Escape", "g Alt+S", "nonsense+"]) {
    const why = unavailableReason(c);
    assert.ok(why && why.length > 10, c);
  }
  assert.match(unavailableReason("Mod+W")!, /closes the tab/);
  assert.match(unavailableReason("Mod+Shift+T")!, /reopens a closed tab/);
  for (const c of ["Mod+K", "Alt+W", "Alt+T", "Alt+N", "Mod+Shift+K", "g s", "j", "Alt+,"]) assert.equal(unavailableReason(c), null, c);
});

test("defaults by system: one chord or none holds everywhere; { mac, other } gives the Mac's on a Mac and the other everywhere else", () => {
  for (const mac of [false, true]) {
    assert.equal(chordForSystem("Alt+N", mac), "Alt+N");
    assert.equal(chordForSystem(null, mac), null);
    assert.equal(chordForSystem({ mac: "Alt+D", other: "Alt+Shift+D" }, mac), mac ? "Alt+D" : "Alt+Shift+D");
  }
  // Shift is part of an Alt step: neither system's chord is the other's keydown.
  assert.equal(matches("Alt+Shift+D", { key: "D", code: "KeyD", altKey: true, shiftKey: true }), true);
  assert.equal(matches("Alt+Shift+D", { key: "d", code: "KeyD", altKey: true }), false);
  assert.equal(matches("Alt+D", { key: "Î", code: "KeyD", altKey: true, shiftKey: true }), false);
  assert.equal(matches("Alt+Shift+1", { key: "!", code: "Digit1", altKey: true, shiftKey: true }), true);
  assert.equal(chordFromEvent(ev({ key: "!", code: "Digit1", altKey: true, shiftKey: true })), "Alt+Shift+1");
  assert.equal(formatChord("Alt+Shift+1", false), "Alt+Shift+1");
});

test("the browser's own keys: Alt+D off a Mac, Alt+1..9 on Linux, nothing on a Mac or for any other chord", () => {
  const mac = { mac: true, linux: false };
  const windows = { mac: false, linux: false };
  const linux = { mac: false, linux: true };
  for (const system of [windows, linux]) assert.deepEqual(browserUses("Alt+D", system), { does: "moves to the address bar", systems: "Windows and Linux" });
  for (const n of "12345678") {
    assert.deepEqual(browserUses(`Alt+${n}`, linux), { does: `switches to tab ${n}`, systems: "Linux" });
    assert.equal(browserUses(`Alt+${n}`, windows), null);
  }
  assert.deepEqual(browserUses("Alt+9", linux), { does: "switches to the last tab", systems: "Linux" });
  for (const c of ["Alt+D", "Alt+1", "Alt+9"]) assert.equal(browserUses(c, { ...mac, linux: true }), null, `a Mac: ${c}`);
  for (const c of ["Alt+Shift+D", "Alt+Shift+1", "Mod+Alt+D", "Mod+D", "Alt+0", "Alt+E", "d", "g d", "Alt+D Alt+D", null]) assert.equal(browserUses(c, linux), null, String(c));
});

test("conflicts: the same chord, or one starting the other, clash; unbound and different keys don't", () => {
  assert.equal(chordsClash("Alt+S", "alt+s"), true);
  assert.equal(chordsClash("g", "g s"), true, "g alone would leave g s unreachable");
  assert.equal(chordsClash("g s", "g p"), false);
  assert.equal(chordsClash("?", "Shift+?"), true, "one chord in two spellings");
  assert.equal(chordsClash("Alt+S", null), false);
  assert.deepEqual(
    findConflicts([
      ["a", "Alt+S"],
      ["b", "g s"],
      ["c", "Alt+s"],
      ["d", null],
      ["e", "g"],
      ["f", null],
    ]),
    [
      { a: "a", b: "c", chord: "Alt+S" },
      { a: "b", b: "e", chord: "g s" },
    ],
  );
});

test("cleanOverrides: chords normalized, null kept, anything else dropped", () => {
  assert.deepEqual(cleanOverrides({ a: "ctrl+k", b: null, c: 3, d: "Mod+", e: "g  s" }), { a: "Mod+K", b: null, e: "g s" });
  assert.deepEqual(cleanOverrides(null), {});
  assert.deepEqual(cleanOverrides("x"), {});
});

test("a form dialog's Ctrl/⌘+Enter: Ctrl or ⌘ with Enter, nothing else held, not mid-composition", () => {
  for (let m = 0; m < 16; m++) {
    const mods = { altKey: !!(m & 1), ctrlKey: !!(m & 2), metaKey: !!(m & 4), shiftKey: !!(m & 8) };
    const want = (mods.ctrlKey || mods.metaKey) && !mods.altKey && !mods.shiftKey;
    assert.equal(submitsDialog(ev({ key: "Enter", code: "Enter", ...mods })), want, JSON.stringify(mods));
    assert.equal(submitsDialog(ev({ key: "a", code: "KeyA", ...mods })), false);
  }
  assert.equal(submitsDialog({ ...ev({ key: "Enter", code: "Enter", ctrlKey: true }), isComposing: true }), false);
  assert.equal(formatChord(SUBMIT_CHORD, false), "Ctrl+Enter");
  assert.equal(formatChord(SUBMIT_CHORD, true), "⌘Enter");
});

/** Every one-step chord on these keys with every mix of Ctrl/⌘, Alt and Shift. */
const allChords = (keys: readonly string[]): string[] =>
  keys.flatMap((k) => Array.from({ length: 8 }, (_, m) => [m & 1 && "Mod", m & 2 && "Alt", m & 4 && "Shift", k].filter(Boolean).join("+")));
const LETTERS = [..."ABCDEFGHIJKLMNOPQRSTUVWXYZ"];

test("unavailable: a text box's editing keys are refused with what they do there, and only they", () => {
  // Ctrl/⌘ alone with A, C, V, X, Z, Y, or with Shift on Z; Backspace or Delete with Ctrl/⌘ or Alt (Shift or not).
  const editing = new Set(["Mod+A", "Mod+C", "Mod+V", "Mod+X", "Mod+Z", "Mod+Y", "Mod+Shift+Z"]);
  for (const c of allChords([...LETTERS, "Backspace", "Delete"])) {
    const chord = normalizeChord(c)!;
    const step = parseChord(chord)![0]!;
    const want = editing.has(chord) || ((step.key === "Backspace" || step.key === "Delete") && (step.mod || step.alt));
    const why = unavailableReason(chord);
    assert.equal(!!why && why.endsWith("; Sova keeps it for that."), want, `${chord}: ${why}`);
  }
  assert.equal(unavailableReason("Mod+C"), "Ctrl/⌘+C copies text; Sova keeps it for that.");
  assert.equal(unavailableReason("Mod+A"), "Ctrl/⌘+A selects all text; Sova keeps it for that.");
  assert.equal(unavailableReason("Mod+Shift+Z"), "Ctrl/⌘+Shift+Z redoes typing; Sova keeps it for that.");
  assert.equal(unavailableReason("Alt+Backspace"), "Alt+Backspace deletes text; Sova keeps it for that.");
  assert.equal(unavailableReason("Mod+Delete"), "Ctrl/⌘+Delete deletes text; Sova keeps it for that.");
  // A sequence that starts with one is refused too; the same letter later in a sequence is a plain key.
  assert.ok(unavailableReason("Mod+C x")?.endsWith("Sova keeps it for that."));
  assert.equal(unavailableReason("Alt+G c"), null);
});

test("the browser's own keys: Alt+← and Alt+→ are Back and Forward off a Mac, and nothing on one", () => {
  for (const system of [{ mac: false, linux: false }, { mac: false, linux: true }]) {
    assert.deepEqual(browserUses("Alt+ArrowLeft", system), { does: "goes back a page", systems: "Windows and Linux" });
    assert.deepEqual(browserUses("Alt+ArrowRight", system), { does: "goes forward a page", systems: "Windows and Linux" });
    for (const c of ["Alt+ArrowUp", "Alt+ArrowDown", "Alt+Shift+ArrowLeft", "Mod+ArrowLeft", "Mod+Alt+ArrowLeft", "ArrowLeft"]) assert.equal(browserUses(c, system), null, c);
  }
  for (const c of ["Alt+ArrowLeft", "Alt+ArrowRight"]) assert.equal(browserUses(c, { mac: true, linux: false }), null, c);
});

test("moves the caret: Option or ⌘ with an arrow on a Mac; Ctrl with an arrow, Home or End elsewhere; nothing else", () => {
  const arrows = ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"];
  for (const mac of [false, true])
    for (const c of allChords([...arrows, "Home", "End", "PageUp", "Enter", "K", "1"])) {
      const st = parseChord(c)![0]!;
      const want = mac ? (st.alt || st.mod) && arrows.includes(st.key) : st.mod && !st.alt && (arrows.includes(st.key) || st.key === "Home" || st.key === "End");
      assert.equal(movesCaret(c, mac), want, `mac=${mac} ${c}`);
    }
  for (const mac of [false, true]) for (const c of ["Mod+ArrowLeft x", "Alt+G ArrowDown", null, "nonsense+"]) assert.equal(movesCaret(c, mac), false, String(c));
});

test("aria-keyshortcuts' form: Control (Meta on a Mac), Alt, Shift, then the key as a keydown names it; none for a sequence or the + key", () => {
  const cases: [string, string | null, string | null][] = [
    ["Mod+K", "Control+K", "Meta+K"],
    ["Mod+Shift+P", "Control+Shift+P", "Meta+Shift+P"],
    ["Alt+N", "Alt+N", "Alt+N"],
    ["Alt+Shift+1", "Alt+Shift+1", "Alt+Shift+1"],
    ["Alt+ArrowDown", "Alt+ArrowDown", "Alt+ArrowDown"],
    ["Alt+,", "Alt+,", "Alt+,"],
    ["Mod+Alt+Space", "Control+Alt+Space", "Meta+Alt+Space"],
    ["?", "?", "?"],
    ["j", "J", "J"],
    ["Alt+G s", null, null],
    ["g s", null, null],
    ["Alt++", null, null],
  ];
  for (const [chord, other, mac] of cases) {
    assert.equal(ariaShortcut(chord, false), other, chord);
    assert.equal(ariaShortcut(chord, true), mac, chord);
  }
  assert.equal(ariaShortcut(null, false), null);
  // Never the display form: no arrows, no ⌘, no "then", no Ctrl.
  for (const [chord] of cases) for (const mac of [false, true]) assert.doesNotMatch(ariaShortcut(chord, mac) ?? "", /[↑↓←→⌘]|then|Ctrl/, chord);
});

test("match: Ctrl/⌘ with a digit goes by the key's place where the layout types no digit there (a French keyboard)", () => {
  const azerty = "&é\"'(-è_çà"; // the French digit row unshifted: 1..9, 0
  [..."1234567890"].forEach((d, i) => {
    const down = { key: azerty[i]!, code: `Digit${d}`, ctrlKey: true };
    assert.equal(matches(`Mod+${d}`, down), true, `Ctrl+${azerty[i]} is Mod+${d}`);
    assert.equal(chordFromEvent(ev(down)), `Mod+${d}`, "recorded by its place too");
  });
  assert.equal(matches("Mod+1", { key: "1", code: "Digit1", metaKey: true }), true, "a US layout by its digit");
  assert.equal(matches("Mod+Shift+1", { key: "!", code: "Digit1", ctrlKey: true, shiftKey: true }), true, "Shift+1 types !");
  assert.equal(chordFromEvent(ev({ key: "!", code: "Digit1", ctrlKey: true, shiftKey: true })), "Mod+Shift+1");
  assert.equal(matches("Mod+1", { key: "&", code: "Digit1", ctrlKey: true, shiftKey: true }), false, "Shift still has to match");
  assert.equal(matches("Mod+1", { key: "1", code: "Digit2", ctrlKey: true }), true, "a layout that types the digit elsewhere goes by it");
  assert.equal(matches("Mod+2", { key: "1", code: "Digit2", ctrlKey: true }), false);
  // A letter still goes by what an ASCII layout types: the French "," key (US M's place) is Mod+, not Mod+M.
  assert.equal(matches("Mod+M", { key: ",", code: "KeyM", ctrlKey: true }), false);
  assert.equal(matches("Mod+,", { key: ",", code: "KeyM", ctrlKey: true }), true);
});
