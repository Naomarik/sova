// Chords as text: the stored form of a key, how a keydown matches it, how it reads on screen, and
// which keys a page can't have. The one table of keys is commands/keys; this file is its grammar.
// DOM- and Solid-free and pure, so the unit tier covers it.
//
// The API:
//
// A chord string is the stored form. One step is modifiers in the order Mod, Alt, Shift, then the
// key, joined by "+"; a sequence is its steps joined by one space ("Alt+G s": Alt+G, then a plain s within
// SEQUENCE_MS). "Mod" is Ctrl or ⌘, either one (as Ctrl/⌘+P always worked), shown as "Ctrl" off a
// Mac and "⌘" on one. Keys: a letter (uppercase once a modifier is held, "Alt+N"; lowercase alone,
// "j"), a digit, one punctuation character (",", "/", "?"), or a named key (ArrowDown, Enter, Space,
// Escape, Tab, Backspace, Delete, Home, End, PageUp, PageDown, F1–F12).
// Examples: "Mod+K", "Alt+ArrowDown", "Alt+1", "Alt+,", "j", "Alt+G s", "/", "?".
//
// Matching: a step with Alt matches on `e.code` (KeyN, Digit1, Comma, ArrowDown…), so a Mac's
// Option characters (Option+N is a dead key) and Windows layouts don't break it. Every other step
// matches on `e.key`, as the layout types it; a Mod step falls back to `e.code` when the layout types no ASCII
// character there (Cyrillic), and a Mod step on a digit when it types no digit there (a French digit row's "&").
// Shift must match exactly, except on a plain punctuation key, where the layout decides whether Shift is needed ("?"
// is Shift+/ on a US layout, Shift+ß on a German one).
//
// Where a chord fires: a chord whose first step has Mod or Alt fires in a text box too (it types nothing
// there), a sequence that starts with one included; a plain key, or a sequence that starts with one,
// never does (it types there). commands/keys applies that rule.
//
//   parseChord(s)            → Step[] | null (null: not a chord)
//   normalizeChord(s)        → the canonical string, or null
//   formatChord(s, mac?)     → "Alt+D", "Ctrl+K" / "⌘K", "Alt+G then s", "Alt+↓"
//   chordFromEvent(e)        → the canonical one-step chord a keydown is, for recording; null for a
//                              lone modifier or an input method's key
//   stepMatches(step, e)     → whether a keydown is that step
//   firesInTextEntry(s)      → the rule above (stepFiresInTextEntry(step) on a chord's parsed first step)
//   optionTypesInField(s)    → whether, on a Mac, the chord is Option on a key that types a character (a letter,
//                              digit or punctuation): in a text box it types there and fires nothing (commands/keys)
//   unavailableReason(s)     → why a page can't have this chord (the browser keeps it, or a text box's own editing key:
//                              Ctrl/⌘+A, C, V, X, Z, Y, Shift+Z; Backspace or Delete with Ctrl/⌘ or Alt), or null
//   browserUses(s, system)   → what this system's browsers do with the chord themselves (Alt+D and Alt+←/→ off a Mac,
//                              Alt+1–9 on Linux), or null: Settings → Keyboard warns before saving one, never refuses it
//   movesCaret(s, mac)       → whether the one-step chord moves the caret in a text box on that system (Option or ⌘ with
//                              an arrow on a Mac; Ctrl with an arrow, Home or End elsewhere): a warning, never a refusal
//   ariaShortcut(s, mac)     → the chord in aria-keyshortcuts' form ("Control+K", "Meta+K", "Alt+ArrowDown"), or null
//                              for a sequence (no aria form) or the "+" key
//   chordForSystem(d, mac)   → a row's default for this system: most defaults are one chord, a few are { mac, other }
//   findConflicts(entries)   → pairs of ids whose chords clash (the same, or one starts the other)
//   submitsDialog(e)         → whether a keydown is Ctrl/⌘+Enter, a form dialog's "do it" from any field
//                              (New Session); a dialog's own key, not in the table, not rebindable
//   KeyOverrides: one set's overrides (null = unbound; an id absent = its default). The stored
//   document's shape (KeyboardSets) is shared/keyboard-sets, re-exported here.

/** One step of a chord. `key` is a letter in uppercase, a digit, one punctuation character, or a named key. */
export interface Step {
  mod: boolean;
  alt: boolean;
  shift: boolean;
  key: string;
}

/**
 * A row's default key: one chord everywhere, null for none, or one chord on a Mac and another on every other system
 * (Windows, Linux, the rest), where the Mac's would collide with the browser's own key (Alt+D, Linux's Alt+1–8).
 */
export type DefaultChord = string | null | { mac: string; other: string };

/** The default in force on this system (`mac`: the browser runs on a Mac). */
export const chordForSystem = (d: DefaultChord, mac: boolean): string | null => (d === null || typeof d === "string" ? d : mac ? d.mac : d.other);

/** The system the browser runs on, as far as keys go: a Mac, Linux, or neither (Windows and the rest). */
export interface KeySystem {
  mac: boolean;
  linux: boolean;
}

/** An action id's chord in the active set: a chord, or null for unbound. An id absent keeps its default. */
export type KeyOverrides = Record<string, string | null>;

/** Named sets of overrides, Sova-wide (not tied to chat profiles); one is active. The stored shape is shared/keyboard-sets. */
export type { KeyboardSet, KeyboardSets } from "../../shared/keyboard-sets";

/** How long a sequence's next step may wait after the one before. */
export const SEQUENCE_MS = 1500;

/** The parts of a keydown a step reads. */
export interface StepEvent {
  key: string;
  code: string;
  altKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
}

const NAMED = ["ArrowDown", "ArrowUp", "ArrowLeft", "ArrowRight", "Enter", "Space", "Escape", "Tab", "Backspace", "Delete", "Home", "End", "PageUp", "PageDown", ...Array.from({ length: 12 }, (_, i) => `F${i + 1}`)];
const NAMED_BY_LOWER = new Map(NAMED.map((n) => [n.toLowerCase(), n]));
const ALIASES: Record<string, string> = { esc: "Escape", down: "ArrowDown", up: "ArrowUp", left: "ArrowLeft", right: "ArrowRight", return: "Enter", del: "Delete", " ": "Space", comma: ",", plus: "+" };

/** Punctuation keys by the `e.code` of their key on a US layout. */
const PUNCT_CODE: Record<string, string> = {
  ",": "Comma",
  ".": "Period",
  "/": "Slash",
  ";": "Semicolon",
  "'": "Quote",
  "[": "BracketLeft",
  "]": "BracketRight",
  "-": "Minus",
  "=": "Equal",
  "`": "Backquote",
  "\\": "Backslash",
};
const PUNCT_BY_CODE = new Map(Object.entries(PUNCT_CODE).map(([k, c]) => [c, k]));

const isLetter = (k: string) => /^[A-Z]$/.test(k);
const isDigit = (k: string) => /^[0-9]$/.test(k);
const isNamed = (k: string) => NAMED.includes(k);
/** One printable non-letter, non-digit character. */
const isPunct = (k: string) => !isLetter(k) && !isDigit(k) && !isNamed(k) && [...k].length === 1 && /^[\x21-\x7e]$/.test(k);

/** The `e.code` of a step's key on a US layout (Alt steps match on it), or null. */
export function codeOf(key: string): string | null {
  if (isLetter(key)) return `Key${key}`;
  if (isDigit(key)) return `Digit${key}`;
  if (isNamed(key)) return key;
  return PUNCT_CODE[key] ?? null;
}

/** A key token as written, in its canonical form, or null. */
function keyToken(raw: string): string | null {
  if (raw === "") return null;
  const alias = ALIASES[raw.toLowerCase()] ?? ALIASES[raw];
  if (alias) return alias;
  const named = NAMED_BY_LOWER.get(raw.toLowerCase());
  if (named) return named;
  if (/^[a-z]$/i.test(raw)) return raw.toUpperCase();
  if (isDigit(raw) || isPunct(raw)) return raw;
  return null;
}

const MODS: Record<string, "mod" | "alt" | "shift"> = { mod: "mod", ctrl: "mod", control: "mod", cmd: "mod", meta: "mod", "⌘": "mod", command: "mod", alt: "alt", option: "alt", opt: "alt", "⌥": "alt", shift: "shift", "⇧": "shift" };

function parseStep(text: string): Step | null {
  if (!text) return null;
  // The key itself may be "+": "Alt++" or "+".
  let parts: string[];
  if (text === "+") parts = ["+"];
  else if (text.endsWith("++")) parts = [...text.slice(0, -2).split("+"), "+"];
  else parts = text.split("+");
  const keyRaw = parts.pop()!;
  const step: Step = { mod: false, alt: false, shift: false, key: "" };
  for (const p of parts) {
    const m = MODS[p.toLowerCase()];
    if (!m || step[m]) return null;
    step[m] = true;
  }
  const key = keyToken(keyRaw);
  if (!key) return null;
  step.key = key;
  // Shift on a plain punctuation key is the layout's business: "?" is the chord, not "Shift+?".
  if (!step.mod && !step.alt && isPunct(key)) step.shift = false;
  return step;
}

/** A chord string's steps, or null when it isn't one. Any step may hold modifiers here; a later step holding Mod or Alt is
    refused where a key is chosen (unavailableReason), since no keydown would reach it. */
export function parseChord(s: string | null | undefined): Step[] | null {
  if (typeof s !== "string") return null;
  const texts = s.trim().split(/\s+/);
  if (!texts[0]) return null;
  const steps: Step[] = [];
  for (const t of texts) {
    const step = parseStep(t);
    if (!step) return null;
    steps.push(step);
  }
  return steps;
}

const stepText = (s: Step) => {
  const plain = !s.mod && !s.alt && !s.shift;
  const key = plain && isLetter(s.key) ? s.key.toLowerCase() : s.key;
  return [s.mod && "Mod", s.alt && "Alt", s.shift && "Shift", key].filter(Boolean).join("+");
};

/** The canonical form of steps. */
export const chordText = (steps: readonly Step[]): string => steps.map(stepText).join(" ");

/** A chord string in its canonical form ("ctrl+k" → "Mod+K"), or null when it isn't one. */
export function normalizeChord(s: string | null | undefined): string | null {
  const steps = parseChord(s);
  return steps ? chordText(steps) : null;
}

const SHOWN: Record<string, string> = { ArrowDown: "↓", ArrowUp: "↑", ArrowLeft: "←", ArrowRight: "→", Escape: "Esc" };

function formatStep(s: Step, mac: boolean): string {
  const plain = !s.mod && !s.alt && !s.shift;
  const key = SHOWN[s.key] ?? (plain && isLetter(s.key) ? s.key.toLowerCase() : s.key);
  const rest = [s.alt && "Alt", s.shift && "Shift", key].filter(Boolean).join("+");
  if (!s.mod) return rest;
  return mac ? `⌘${rest}` : `Ctrl+${rest}`;
}

/** A chord as the person reads it: "Alt+D", "Ctrl+K" or "⌘K", "Alt+↓", "Alt+G then s". An unparseable or null chord reads "". */
export function formatChord(s: string | null | undefined, mac = false): string {
  const steps = parseChord(s);
  return steps ? steps.map((st) => formatStep(st, mac)).join(" then ") : "";
}

/** Whether a keydown is this step. */
export function stepMatches(step: Step, e: StepEvent): boolean {
  if (step.alt !== e.altKey) return false;
  if (step.mod !== (e.ctrlKey || e.metaKey)) return false;
  if (step.alt) return e.shiftKey === step.shift && e.code === codeOf(step.key);
  if (!step.mod && isPunct(step.key)) return e.key === step.key; // the layout decides Shift
  if (e.shiftKey !== step.shift) return false;
  if (isNamed(step.key)) return step.key === "Space" ? e.key === " " : e.key === step.key;
  if (e.key.length === 1 && e.key.toUpperCase() === step.key) return true;
  return step.mod && byPlace(step.key, e) && e.code === codeOf(step.key);
}

/**
 * Whether a Mod step goes by the key's place (`e.code`), as browsers do for their own shortcuts: on a digit when the
 * layout types no digit there (a French digit row's "&" or "é", Shift+1's "!"); on a letter or punctuation when it types
 * no ASCII character there (Cyrillic). A layout that types an ASCII character there (Dvorak's letters, a French
 * keyboard's "," where a US one has M) goes by what it types, so one keydown is never two chords.
 */
function byPlace(stepKey: string, e: { key: string }): boolean {
  if ([...e.key].length !== 1) return false;
  return isDigit(stepKey) ? !/^[0-9]$/.test(e.key) : !/^[\x21-\x7e]$/.test(e.key);
}

const LONE = new Set(["Shift", "Control", "Alt", "Meta", "AltGraph", "CapsLock", "Fn", "FnLock", "Hyper", "Super", "OS", "NumLock", "ScrollLock", "Process", "Unidentified", "Dead", "Compose"]);

/** Whether a keydown is a modifier on its own (it never ends or starts a step). */
export const isLoneModifier = (e: { key: string }) => LONE.has(e.key) && e.key !== "Dead" && e.key !== "Process" && e.key !== "Unidentified";

/**
 * The one-step chord a keydown is, for recording a new key: null for a lone modifier, an input
 * method's key, or a key no chord can name. Ctrl or ⌘ records as Mod; with Alt the key comes from
 * its place (`e.code`), so a Mac's Option+N records as Alt+N, not its dead key.
 */
export function chordFromEvent(e: StepEvent & { isComposing?: boolean }): string | null {
  if (e.isComposing) return null;
  const mod = e.ctrlKey || e.metaKey;
  let key: string | null = null;
  // With Alt, or with Ctrl/⌘ where the layout types no ASCII character, or no digit on a digit key (a French digit
  // row), the key comes from its place: the step then matches the keydown it came from (stepMatches byPlace).
  if (e.altKey || (mod && [...e.key].length === 1 && (!/^[\x21-\x7e ]$/.test(e.key) || (/^Digit[0-9]$/.test(e.code) && !/^[0-9]$/.test(e.key))))) {
    if (/^Key[A-Z]$/.test(e.code)) key = e.code.slice(3);
    else if (/^Digit[0-9]$/.test(e.code)) key = e.code.slice(5);
    else if (isNamed(e.code)) key = e.code;
    else key = PUNCT_BY_CODE.get(e.code) ?? null;
  } else {
    if (LONE.has(e.key)) return null;
    key = keyToken(e.key);
  }
  if (!key) return null;
  return chordText([{ mod, alt: e.altKey, shift: e.shiftKey && !(!mod && !e.altKey && isPunct(key)), key }]);
}

/** Whether a chord whose first step is this fires in a text box: a first step holding Mod or Alt does (a sequence
    too); a chord that starts with a plain key types there instead. */
export const stepFiresInTextEntry = (first: Step): boolean => first.mod || first.alt;

/** Whether a chord fires in a text box (stepFiresInTextEntry on its first step). */
export function firesInTextEntry(s: string | null | undefined): boolean {
  const steps = parseChord(s);
  return !!steps && stepFiresInTextEntry(steps[0]!);
}

/** Whether a chord starts with Alt (no Mod) on a key that types: a Mac's Option types its character in a text box instead. */
export function optionTypesInField(s: string | null | undefined): boolean {
  const steps = parseChord(s);
  return !!steps && steps[0]!.alt && !steps[0]!.mod && !isNamed(steps[0]!.key);
}

/** A text box's own editing keys with Ctrl/⌘ (no Alt): what each does there. */
const EDITING: Record<string, string> = { A: "selects all text", C: "copies text", V: "pastes", X: "cuts text", Z: "undoes typing", Y: "redoes typing" };
const EDITING_SHIFTED: Record<string, string> = { Z: "redoes typing" };

/**
 * Why a page can't have this chord, or null when it can. The browser keeps its tab and window keys
 * before a page sees them (Ctrl/⌘+W, T, N, Tab, Shift+T, Shift+N, Shift+W, ⌘Q); Tab moves focus and
 * Esc closes what is open, everywhere in Sova; a text box's editing keys stay its own (Ctrl/⌘+A, C, V, X, Z, Y,
 * Shift+Z; Backspace or Delete with Ctrl/⌘ or Alt), since a row on one would take select all, copy, paste, undo or
 * deleting a word from every text box, and outside one Ctrl/⌘+C copies the conversation's text; a sequence's later
 * steps are plain keys.
 */
export function unavailableReason(s: string | null | undefined): string | null {
  const steps = parseChord(s);
  if (!steps) return "That isn't a key Sova can use.";
  if (steps.slice(1).some((st) => st.mod || st.alt)) return "Only the first key of a sequence can hold Ctrl, ⌘ or Alt.";
  for (const st of steps) {
    const name = formatStep(st, false);
    if (st.mod && !st.alt) {
      const browser: Record<string, string> = {
        W: "closes the tab",
        T: "opens a new tab",
        N: "opens a new window",
        Q: "quits the browser",
        Tab: "switches tabs",
      };
      const shifted: Record<string, string> = { T: "reopens a closed tab", N: "opens a private window", W: "closes the window", Tab: "switches tabs" };
      const what = st.shift ? shifted[st.key] : browser[st.key];
      if (what) return `${name.replace("Ctrl", "Ctrl/⌘")} ${what}: the browser keeps it, so a page never gets it.`;
      const edits = st.shift ? EDITING_SHIFTED[st.key] : EDITING[st.key];
      if (edits) return `${name.replace("Ctrl", "Ctrl/⌘")} ${edits}; Sova keeps it for that.`;
    }
    if ((st.key === "Backspace" || st.key === "Delete") && (st.mod || st.alt)) return `${name.replace("Ctrl", "Ctrl/⌘")} deletes text; Sova keeps it for that.`;
    if (st.key === "Tab" && !st.mod && !st.alt) return "Tab moves between controls; Sova keeps it for that.";
    if (st.key === "Escape" && !st.mod && !st.alt) return "Esc closes dialogs and menus; Sova keeps it for that.";
  }
  return null;
}

/**
 * What this system's browsers do with the chord themselves, or null: off a Mac, Alt+D moves to the address bar (Chrome,
 * Edge and Firefox on Windows and Linux) and Alt+← and Alt+→ go back and forward a page; on Linux, Alt+1–8 switch to that tab and Alt+9 to the last one. A page still
 * gets the keydown, so Sova takes it whenever its row can act and the browser gets it otherwise: a warning, not a
 * refusal. A Mac's Option chords type characters and its browsers use ⌘ for these, so a Mac has none.
 */
export function browserUses(s: string | null | undefined, system: KeySystem): { does: string; systems: string } | null {
  const steps = parseChord(s);
  if (!steps || steps.length !== 1 || system.mac) return null;
  const st = steps[0]!;
  if (!st.alt || st.mod || st.shift) return null;
  if (st.key === "D") return { does: "moves to the address bar", systems: "Windows and Linux" };
  if (st.key === "ArrowLeft") return { does: "goes back a page", systems: "Windows and Linux" };
  if (st.key === "ArrowRight") return { does: "goes forward a page", systems: "Windows and Linux" };
  if (system.linux && /^[1-8]$/.test(st.key)) return { does: `switches to tab ${st.key}`, systems: "Linux" };
  if (system.linux && st.key === "9") return { does: "switches to the last tab", systems: "Linux" };
  return null;
}

const ARROWS = ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"];

/**
 * Whether a one-step chord moves the caret in a text box (or selects with it, Shift held) on this system: on a Mac,
 * Option or ⌘ with an arrow (by word, paragraph, line or the whole text); elsewhere Ctrl with an arrow, Home or End (by
 * word, paragraph or the whole text). A row that fires in text boxes takes that from them (Settings → Keyboard warns, and
 * says so on the row).
 */
export function movesCaret(s: string | null | undefined, mac: boolean): boolean {
  const steps = parseChord(s);
  if (!steps || steps.length !== 1) return false;
  const st = steps[0]!;
  if (mac) return (st.alt || st.mod) && ARROWS.includes(st.key);
  return st.mod && !st.alt && (ARROWS.includes(st.key) || st.key === "Home" || st.key === "End");
}

/**
 * A chord in aria-keyshortcuts' form, for a screen reader: modifiers as Control (Meta on a Mac, where Sova's hints read
 * ⌘), Alt and Shift, then the key as a keydown names it ("ArrowDown", "Space", "K", "1", ","). Null for a sequence (the
 * attribute can't say "then": a space there separates alternatives), for the "+" key (it would read as a separator),
 * and for no chord.
 */
export function ariaShortcut(s: string | null | undefined, mac: boolean): string | null {
  const steps = parseChord(s);
  if (!steps || steps.length !== 1) return null;
  const st = steps[0]!;
  if (st.key === "+") return null;
  return [st.mod && (mac ? "Meta" : "Control"), st.alt && "Alt", st.shift && "Shift", st.key].filter(Boolean).join("+");
}

const sameStep = (a: Step, b: Step) => a.key === b.key && a.mod === b.mod && a.alt === b.alt && a.shift === b.shift;

/** Whether two chords clash: the same steps, or one is the start of the other (so the longer never fires). */
export function chordsClash(a: string | null | undefined, b: string | null | undefined): boolean {
  const x = parseChord(a);
  const y = parseChord(b);
  if (!x || !y) return false;
  const n = Math.min(x.length, y.length);
  for (let i = 0; i < n; i++) if (!sameStep(x[i]!, y[i]!)) return false;
  return true;
}

/** Every pair of ids whose chords clash, in entry order. Unbound (null) entries clash with nothing. */
export function findConflicts(entries: readonly (readonly [string, string | null])[]): { a: string; b: string; chord: string }[] {
  const out: { a: string; b: string; chord: string }[] = [];
  for (let i = 0; i < entries.length; i++)
    for (let j = i + 1; j < entries.length; j++) {
      const [a, ca] = entries[i]!;
      const [b, cb] = entries[j]!;
      if (ca && cb && chordsClash(ca, cb)) out.push({ a, b, chord: normalizeChord(ca)! });
    }
  return out;
}

/** A form dialog's "do it" key, as its hint reads it (formatChord). */
export const SUBMIT_CHORD = "Mod+Enter";

/** Whether a keydown is Ctrl/⌘+Enter (no Alt, no Shift, not mid-composition): a form dialog acts on it from any of its
    fields, a list row's or a picker's included. */
export const submitsDialog = (e: StepEvent & { isComposing?: boolean }): boolean => !e.isComposing && stepMatches(parseChord(SUBMIT_CHORD)![0]!, e);

/** Overrides with every chord in canonical form; an entry that isn't a chord or null is dropped. */
export function cleanOverrides(raw: unknown): KeyOverrides {
  const out: KeyOverrides = {};
  if (!raw || typeof raw !== "object") return out;
  for (const [id, v] of Object.entries(raw as Record<string, unknown>)) {
    if (v === null) out[id] = null;
    else if (typeof v === "string") {
      const c = normalizeChord(v);
      if (c) out[id] = c;
    }
  }
  return out;
}
