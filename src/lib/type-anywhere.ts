// Typing anywhere starts a message: a character typed while focus is outside a text field moves
// focus into the chat's message box during that same keydown, and the browser types the character
// there (no preventDefault), so an accent key's composition, the @ menu and Undo work as typing in
// the box does. Its key row is commands/keys ("compose.type"); App owns it and picks the box.
// It is always on: there is no switch. The row's own scope (keys.ts) already leaves out a key typed
// in a caret field and an input method's composing keydown; this file adds the rest. Everything here
// is pure, so the unit tier covers it.

/** The parts of a keydown the character rule reads. */
export interface CharKeyLike {
  key: string;
  altKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  keyCode?: number;
  getModifierState?(key: string): boolean;
}

/**
 * The browser's system, read once; tests set it. `mac`: Apple's systems, where Option types characters and Ctrl never
 * does, and the defaults of the keys that go by the system are the Mac's (commands/keys). `linux`: a desktop Linux
 * (not Android or ChromeOS), whose browsers use Alt+1–9 for their tabs (lib/key-bindings browserUses).
 */
export const keyPlatform = {
  mac: typeof navigator !== "undefined" && /Mac|iPhone|iPad|iPod/.test(navigator.platform ?? ""),
  linux: typeof navigator !== "undefined" && /Linux/.test(navigator.platform ?? "") && !/Android|CrOS/.test(navigator.userAgent ?? ""),
};

/** One visible character, as a text field would take it. Space scrolls and presses, so it isn't one. */
const isOneCharacter = (key: string) => key !== " " && [...key].length === 1 && !/\p{Cc}/u.test(key);

/**
 * Whether a keydown types a character (or starts one, an accent key's "Dead"): a letter, digit or
 * symbol, with Shift, an Option character on a Mac, or an AltGr character (Windows reports AltGr as
 * Ctrl+Alt; Linux as the AltGraph modifier alone). Ctrl+Alt with an ASCII letter or digit and no
 * AltGraph is a chord, not AltGr. Named keys (Enter, Tab, the arrows…) are words,
 * not one character. Ctrl and ⌘ chords are shortcuts, and plain Alt off a Mac is a menu key. An
 * input method's keys are its own: keyCode 229 and the words "Process" and a soft keyboard's
 * "Unidentified" (a composing keydown is the row's `composing` rule, keys.ts). An accent key is the exception to 229: Chrome and Safari on a Mac
 * report its first keydown that way, and its key still says "Dead".
 */
export function typesCharacter(e: CharKeyLike, mac: boolean = keyPlatform.mac): boolean {
  if (e.keyCode === 229 && e.key !== "Dead") return false;
  if (e.key !== "Dead" && !isOneCharacter(e.key)) return false;
  if (e.metaKey) return false;
  const altGraph = e.getModifierState?.("AltGraph") === true;
  // Ctrl+Alt is Windows' AltGr, but a plain letter or digit with it is a chord (no layout's AltGr
  // types a bare ASCII letter or digit), unless the browser reports AltGraph itself.
  if (e.ctrlKey) return !mac && (altGraph || (e.altKey && !/^[A-Za-z0-9]$/.test(e.key)));
  if (e.altKey) return mac || altGraph;
  return true;
}

/** The parts of an element the place rules read. */
export interface ElementLike {
  tagName?: string | null;
  type?: string | null;
  isContentEditable?: boolean;
  parentElement?: ElementLike | null;
  getAttribute?(name: string): string | null;
  hasAttribute?(name: string): boolean;
  matches?(selector: string): boolean;
}

/** Roles whose widgets take letters (type-ahead, a value) or hold the user (a dialog, a menu). A tablist doesn't: letters do nothing there. */
const KEEPS_KEYS = new Set(["dialog", "alertdialog", "menu", "menubar", "listbox", "tree", "treegrid", "grid", "combobox", "radiogroup", "slider", "spinbutton"]);

/**
 * Whether a key typed on `target` belongs where it was typed: a select, or anything inside a dialog,
 * a popover, a menu or a list that jumps as you type (a caret field is the row's `textEntry` rule,
 * keys.ts). A button or a link doesn't take letters, so a key typed on one is free.
 */
export function keyBelongsToTarget(target: ElementLike | null | undefined): boolean {
  for (let el = target; el; el = el.parentElement) {
    const tag = (el.tagName ?? "").toUpperCase();
    if (tag === "SELECT" || tag === "DIALOG" || el.hasAttribute?.("popover")) return true;
    const role = el.getAttribute?.("role");
    if (role && KEEPS_KEYS.has(role)) return true;
  }
  return false;
}

/** Roles whose widgets move with the arrows, Home, End, Page Up/Down, Enter or Space (Alt+↓ opens a combo box's list). */
const NAVIGATES = new Set(["listbox", "combobox", "menu", "menubar", "tree", "treegrid", "grid", "radiogroup", "slider", "spinbutton"]);
/** Native controls that do the same: their implicit roles are slider, radio and spin button. */
const NAVIGATING_INPUTS = new Set(["range", "radio", "number"]);
/** The keys those widgets move with, as `e.key` names them. */
const NAVIGATION_KEYS = new Set(["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End", "PageUp", "PageDown", "Enter", " "]);

/**
 * Whether a navigation key (an arrow, Home, End, Page Up/Down, Enter or Space, with any modifier) pressed on `target`
 * belongs to the widget it was pressed in: a select, a range, radio or number input, or anything inside a list box,
 * combo box, menu, menu bar, tree, grid, radio group, slider or spin button. Then no key row fires on it, whatever its
 * chord (commands/keys): Alt+↓ still opens a dropdown on every system. A letter, Alt+N included, isn't one.
 */
export function navigationBelongsToTarget(e: { key: string; target?: unknown }): boolean {
  if (!NAVIGATION_KEYS.has(e.key)) return false;
  for (let el = e.target as ElementLike | null | undefined; el; el = el.parentElement) {
    const tag = (el.tagName ?? "").toUpperCase();
    if (tag === "SELECT") return true;
    if (tag === "INPUT" && NAVIGATING_INPUTS.has((el.type ?? "").toLowerCase())) return true;
    const role = el.getAttribute?.("role");
    if (role && NAVIGATES.has(role)) return true;
  }
  return false;
}

const matches = (el: ElementLike, selector: string) => {
  try {
    return el.matches?.(selector) === true;
  } catch {
    return false; // a browser without the pseudo-class has none of those open
  }
};

/**
 * Whether `el` is an open overlay: an open popover that isn't a tooltip, a modal `<dialog>`, or any
 * other element with a dialog role (a sheet, a scrim dialog, a landing popover), which Sova mounts
 * only while it is open, modal or not. Every open one counts the same: a letter never goes behind it.
 */
export function isOpenOverlay(el: ElementLike): boolean {
  if (el.hasAttribute?.("popover")) return el.getAttribute?.("role") !== "tooltip" && matches(el, ":popover-open");
  if ((el.tagName ?? "").toUpperCase() === "DIALOG") return matches(el, ":modal");
  if (el.getAttribute?.("aria-modal") === "true") return true;
  const role = el.getAttribute?.("role");
  return role === "dialog" || role === "alertdialog";
}

/** The candidates `isOpenOverlay` judges. */
export const OVERLAY_CANDIDATES = 'dialog, [aria-modal="true"], [popover], [role="dialog"], [role="alertdialog"]';

/** A box that may take the typing: true once focus is in it. */
export interface TypingBox {
  take(): boolean;
}

/**
 * From this width Session details is a column beside the chat; below it the panel is a drawer or a
 * full screen over the chat, covering its message box (base.css, .app-subagents).
 */
export const DETAILS_BESIDE_QUERY = "(min-width: 1280px)";

/**
 * The key's owner (App): with a key no widget already used (a diff's n and p prevent theirs), on a
 * free target, no overlay open, the box not covered by Session details, and a box on screen that
 * takes typing, focus moves into the box.
 * True when it did. Its bound owner returns false either way, so the browser's default stays and
 * types the key in the box (keys.ts KeyRun).
 */
export function startTyping(e: { target?: unknown; defaultPrevented?: boolean }, ctx: { overlays(): Iterable<ElementLike>; covered(): boolean; box(): TypingBox | null }): boolean {
  if (e.defaultPrevented) return false;
  if (keyBelongsToTarget(e.target as ElementLike | null)) return false;
  for (const el of ctx.overlays()) if (isOpenOverlay(el)) return false;
  if (ctx.covered()) return false; // nothing moves: no hidden box takes the letter, Focus stays as it was
  const box = ctx.box();
  return !!box && box.take();
}

/**
 * A chat's textarea taking the typing: a read-only one (a TUI-live session, an earlier
 * conversation, a baton not held) takes nothing, nor one whose saved draft hasn't arrived yet (the
 * letter would replace it); one Focus hides has Focus ended first, so it is visible and no longer
 * inert when it is focused. True when focus landed in it.
 */
export function takeTyping(t: { readOnly: boolean; draftLoaded: boolean; el: { focus(): void }; active(): unknown; hiddenByFocus: boolean; endFocus(): void }): boolean {
  if (t.readOnly || !t.draftLoaded) return false;
  if (t.hiddenByFocus) t.endFocus();
  t.el.focus();
  return t.active() === t.el;
}
