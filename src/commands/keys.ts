// Sova's app-wide keyboard shortcuts, in one table.
//
// Each row is one action with its default chord and the rules for where it fires. Alt+O (App),
// Ctrl/⌘+P (ComposerMenu), Ctrl/⌘+B and "/" (Sidebar) came first, "?" (the shortcut sheet, App)
// after them, then a typed character (compose.type, App: it starts the message in the chat's message
// box, lib/type-anywhere). The keyboard-driven set came last: Ctrl/⌘+K opens the command palette
// (it takes the browser's Ctrl+K), Alt+↑/↓ move between sessions (j/k are rows with no default key),
// Alt+G then a letter goes to a page, and Alt chords open a new session, Session details and its tabs, the Changes viewer, the
// worktrees and Settings. Some rows have no default key (defaultChord null, "No key" in
// Settings → Keyboard, no hint in the palette until the person binds one): back and forward, the
// message box, rename, hide or show tool calls and thinking, copy the last reply, this chat's project
// page, attach images, playbooks, and the pages (Overview, Organizations, Shares, Mesh, each Settings
// tab). Keys scoped to a widget (GroupView, ChangesViewer, InsightStrip,
// VoiceInput, a chart's Escape, a dialog's Esc, arrows in a list, the message box's Esc and ! / !!)
// stay with their widget, are not here and can't be rebound.
//
// Defaults by system: Session details and its tabs default to Alt+D and Alt+1..8 on a Mac and to Alt+Shift+D and
// Alt+Shift+1..8 everywhere else (Windows and Linux browsers use Alt+D for the address bar, Linux's Alt+1..8 switch
// tabs). Their `defaultChord` is { mac, other }, resolved by keyPlatform.mac at each read (defaultChordOf), so the
// palette, the shortcut sheet, hover text, Settings → Keyboard and its clash checks all see this system's. Shift is part
// of an Alt chord (it matches on e.code with Shift exact), so neither system's chord fires the other's row.
//
// Rebinding (Settings → Keyboard): every row but compose.type is rebindable. A row keeps its
// `defaultChord`; the active keyboard set's overrides (setOverrides, called by the keyboard settings
// with the active set's) give the effective chord, null meaning unbound. Chords are text
// (lib/key-bindings has the grammar and its API). effectiveChord, keyHint and withKey read a
// Solid signal, so a hint drawn from them follows a rebind. Each row's chord is parsed once per
// change of the overrides (or of the system), not on every keydown.
//
// Scope words:
// - text entry: derived from the effective chord (lib/key-bindings stepFiresInTextEntry): a chord holding
//   Mod or Alt fires in a caret-bearing field (lib/text-entry) too, a sequence that starts with one
//   included (Alt+G then a letter: the letter goes to navigation); a plain key, or a sequence that
//   starts with one, never does (it types there). compose.type never fires in one, and neither does a row whose
//   `textEntry` is "never" (back, forward, copy the last reply), whatever its chord: their likely
//   chords (Alt+←, Ctrl/⌘+C) edit or copy text in a field.
//   On a Mac, Option types characters, so in a caret-bearing field an Alt chord whose key types one
//   (a letter, digit or punctuation: e.key is one printable character or an accent's "Dead",
//   lib/type-anywhere typesCharacter) fires no row and types its character (Option+N's ˜ for ñ).
//   Alt with a named key (the arrows, Enter, Backspace) still fires there; ⌘ or Ctrl with Option types
//   nothing, so those chords fire too. This holds for a chord the person binds as well (optionTypes). So on a Mac
//   Option+↑/↓ in the message box switch session (the default Alt+↑/↓) instead of moving the caret by a paragraph;
//   Settings → Keyboard says so on the row (lib/keyboard-sets rowNote).
// - Widgets' navigation keys: an arrow, Home, End, Page Up/Down, Enter or Space, with any modifier, pressed on a select,
//   a range, radio or number input, or inside a list box, combo box, menu, tree, grid, radio group, slider or spin button
//   fires no row, on every system and whatever the row's `modal` (lib/type-anywhere navigationBelongsToTarget): Alt+↓
//   opens a dropdown there rather than the next session. A letter (Alt+N) still fires there.
// - `composing`: whether an IME composition (`isComposing`) stops it. Only a typed character checks
//   it; the others say "fires": a composition keydown carries key "Process", which matches no chord
//   on e.key (an Alt chord matches on e.code, so it still fires).
// - `modal`: "fires" means no check for an open overlay; a modal that stops the event first wins.
//   "ignored" means the row doesn't fire while a dialog, sheet, menu or popover is open (checked here
//   at dispatch, lib/type-anywhere isOpenOverlay), and a plain-key row doesn't fire on a target that
//   takes letters (a select, a listbox: keyBelongsToTarget). compose.type's owner checks it itself
//   (lib/type-anywhere startTyping).
// - Sequences ("Alt+G s"): the first step arms the sequence for SEQUENCE_MS; the next keydown either
//   completes a row's sequence (that row fires) or disarms it and counts as itself. A key that
//   starts or completes a sequence never types (compose.type leaves it).
// - Extension frames: a keydown inside an iframe never reaches this page's listeners, so no key
//   fires from inside one. That holds for every row and needs no rule.
// - `target`: the listener's place (window or document). The first five keep theirs, so propagation
//   order with the other listeners is unchanged.
// - One keydown fires at most one row: the table's chords never clash by default (keys.test), the
//   keyboard settings refuse a clash (and show one a set made on another system brings), and
//   dispatch runs only the first firing row if one slips in.
//
// This file stays DOM-free at import: listeners attach on the first `bindKey`.

import { createSignal } from "solid-js";
import { ariaShortcut, chordForSystem, formatChord, isLoneModifier, normalizeChord, parseChord, SEQUENCE_MS, stepFiresInTextEntry, stepMatches, type DefaultChord, type KeyOverrides, type Step } from "../lib/key-bindings";
import { TABS } from "../lib/pane-tabs";
import { SETTINGS_TAB_LABEL, SETTINGS_TABS, type SettingsTab } from "../lib/settings-nav";
import { isTextEntry } from "../lib/text-entry";
import { isOpenOverlay, keyBelongsToTarget, keyPlatform, navigationBelongsToTarget, OVERLAY_CANDIDATES, typesCharacter, type ElementLike } from "../lib/type-anywhere";

/** Session details' tabs in strip order: Alt+1..8 open them (Alt+Shift+1..8 off a Mac). */
export const DETAILS_TABS = TABS.map((t) => t.label);

export type DetailsTabKeyId = `details.tab${1 | 2 | 3 | 4 | 5 | 6 | 7 | 8}`;
/** One row per Settings tab, in the rail's order (lib/settings-nav). */
export type SettingsTabKeyId = `settings-tab.${SettingsTab}`;

export type KeyId =
  | "palette.open"
  | "shortcuts.open"
  | "overseer.open"
  | "settings.open"
  | "session.new"
  | "session.next"
  | "session.prev"
  | "session.next-quick"
  | "session.prev-quick"
  | "go.settings"
  | "go.projects"
  | "go.overseer"
  | "go.usage"
  | "go.agents"
  | "go.overview"
  | "go.orgs"
  | "go.shares"
  | "go.mesh"
  | "nav.back"
  | "nav.forward"
  | "sidebar.toggle"
  | "sidebar.search"
  | "model.picker"
  | "chat.changes"
  | "chat.worktrees"
  | "session.archive"
  | "session.rename"
  | "chat.focus"
  | "chat.hide-tools"
  | "chat.hide-thinking"
  | "chat.copy-reply"
  | "chat.project"
  | "chat.attach"
  | "chat.playbooks"
  | "details.toggle"
  | DetailsTabKeyId
  | SettingsTabKeyId
  | "compose.type";

export type KeyGroup = "Navigation" | "Pages" | "Chat" | "Session details" | "Settings";

export interface KeyLike {
  key: string;
  code: string;
  altKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  isComposing?: boolean;
  keyCode?: number;
  getModifierState?(key: string): boolean;
  target?: unknown;
}

export interface KeyRow {
  id: KeyId;
  group: KeyGroup;
  /** The action's name, short: Settings → Keyboard's row, a palette row's command. */
  label: string;
  /** What it does, and the condition its owner checks (not part of the chord): the shortcut sheet's line. */
  does: string;
  /** The chord with no override (lib/key-bindings grammar); null: no key until the person gives it one; { mac, other }:
      one on a Mac, another elsewhere (read it through defaultChordOf). */
  defaultChord: DefaultChord;
  /** Whether Settings → Keyboard may change it. */
  rebindable: boolean;
  target: "window" | "document";
  composing: "fires" | "ignored";
  modal: "fires" | "ignored";
  /** "chord": a text field gets it when its chord holds Mod or Alt; "never": never in a text field, whatever its chord. */
  textEntry: "chord" | "never";
}

type Defaults = "rebindable" | "composing" | "modal" | "target" | "textEntry";
type RowSpec = Omit<KeyRow, Defaults> & Partial<Pick<KeyRow, Defaults>>;
const row = (r: RowSpec): KeyRow => ({ rebindable: true, composing: "fires", modal: "ignored", target: "document", textEntry: "chord", ...r });
/** A row with no default key: the person gives it one in Settings → Keyboard. */
const unbound = (r: Omit<RowSpec, "defaultChord">): KeyRow => row({ ...r, defaultChord: null });

const settingsTab = (id: SettingsTab): KeyRow =>
  unbound({ id: `settings-tab.${id}`, group: "Settings", label: `Settings → ${SETTINGS_TAB_LABEL[id]}`, does: `Opens Settings on its ${SETTINGS_TAB_LABEL[id]} tab.` });

const detailsTab = (n: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8): KeyRow =>
  row({
    id: `details.tab${n}`,
    group: "Session details",
    label: `${DETAILS_TABS[n - 1]} tab`,
    does: `Opens Session details on its ${DETAILS_TABS[n - 1]} tab, while a chat is open.`,
    defaultChord: { mac: `Alt+${n}`, other: `Alt+Shift+${n}` }, // Linux browsers switch tabs on Alt+1..8
  });

export const KEYS: readonly KeyRow[] = [
  row({
    id: "palette.open",
    group: "Navigation",
    label: "Command palette",
    does: "Opens the command palette: sessions, projects, views and actions, from anywhere.",
    defaultChord: "Mod+K",
    modal: "fires", // its owner decides (an open palette closes)
  }),
  row({
    id: "overseer.open",
    group: "Navigation",
    label: "Overseer",
    does: "Opens the Overseer, from anywhere.",
    defaultChord: "Alt+O",
    target: "window",
    modal: "fires",
  }),
  row({ id: "settings.open", group: "Navigation", label: "Settings", does: "Opens Settings, from anywhere.", defaultChord: "Alt+," }),
  row({ id: "session.new", group: "Navigation", label: "New session", does: "Starts a new session, from anywhere.", defaultChord: "Alt+N" }),
  row({ id: "session.next", group: "Navigation", label: "Next session", does: "Opens the next session in the sessions list, also from the message box.", defaultChord: "Alt+ArrowDown" }),
  row({ id: "session.prev", group: "Navigation", label: "Previous session", does: "Opens the previous session in the sessions list, also from the message box.", defaultChord: "Alt+ArrowUp" }),
  row({ id: "session.next-quick", group: "Navigation", label: "Next session (outside a text box)", does: "Opens the next session in the sessions list, outside a text box.", defaultChord: null }),
  row({ id: "session.prev-quick", group: "Navigation", label: "Previous session (outside a text box)", does: "Opens the previous session in the sessions list, outside a text box.", defaultChord: null }),
  row({ id: "go.settings", group: "Pages", label: "Go to Settings", does: "Goes to Settings.", defaultChord: "Alt+G s" }),
  row({ id: "go.projects", group: "Pages", label: "Go to Projects", does: "Goes to Projects.", defaultChord: "Alt+G p" }),
  row({ id: "go.overseer", group: "Pages", label: "Go to the Overseer", does: "Goes to the Overseer.", defaultChord: "Alt+G o" }),
  row({ id: "go.usage", group: "Pages", label: "Go to Usage", does: "Goes to Usage.", defaultChord: "Alt+G u" }),
  row({ id: "go.agents", group: "Pages", label: "Go to Agents", does: "Goes to Agents.", defaultChord: "Alt+G a" }),
  unbound({ id: "nav.back", group: "Navigation", label: "Back", does: "Goes back to the page before, outside a text box.", textEntry: "never" }),
  unbound({ id: "nav.forward", group: "Navigation", label: "Forward", does: "Goes forward again after Back, outside a text box.", textEntry: "never" }),
  unbound({ id: "go.overview", group: "Pages", label: "Go to Overview", does: "Goes to the Overview." }),
  unbound({ id: "go.orgs", group: "Pages", label: "Go to Organizations", does: "Goes to Organizations." }),
  unbound({ id: "go.shares", group: "Pages", label: "Go to Shares", does: "Goes to Shares." }),
  unbound({ id: "go.mesh", group: "Pages", label: "Go to Mesh", does: "Goes to Mesh." }),
  row({
    id: "sidebar.toggle",
    group: "Navigation",
    label: "Sessions pane",
    does: "Collapses or expands the sessions pane, on desktop with the sidebar unfolded.",
    defaultChord: "Mod+B",
    modal: "fires",
  }),
  row({ id: "sidebar.search", group: "Navigation", label: "Search sessions", does: "Focuses session search, opening a collapsed pane.", defaultChord: "/", modal: "fires" }),
  row({ id: "shortcuts.open", group: "Navigation", label: "Keyboard shortcuts", does: "Opens this list of keyboard shortcuts.", defaultChord: "?", modal: "fires" }),
  row({
    id: "model.picker",
    group: "Chat",
    label: "Switch model",
    does: "Opens or closes the model picker while a chat is open, instead of print.",
    defaultChord: "Mod+P",
    modal: "fires",
  }),
  row({ id: "chat.changes", group: "Chat", label: "Changes", does: "Opens this chat's Changes viewer, when it has changes.", defaultChord: "Alt+M" }),
  row({ id: "chat.worktrees", group: "Chat", label: "Worktrees", does: "Opens this chat's worktrees.", defaultChord: "Alt+W" }),
  unbound({ id: "session.archive", group: "Chat", label: "Archive this session", does: "Archives the open session, with Undo." }),
  unbound({ id: "session.rename", group: "Chat", label: "Rename this session", does: "Renames the open session." }),
  unbound({ id: "chat.focus", group: "Chat", label: "Jump to the message box", does: "Puts the caret in this chat's message box." }),
  unbound({ id: "chat.hide-tools", group: "Chat", label: "Hide or show tool calls", does: "Hides this chat's tool calls, or shows them again." }),
  unbound({ id: "chat.hide-thinking", group: "Chat", label: "Hide or show thinking", does: "Hides this chat's thinking, or shows it again." }),
  unbound({ id: "chat.copy-reply", group: "Chat", label: "Copy the last reply", does: "Copies this chat's last reply, outside a text box.", textEntry: "never" }),
  unbound({ id: "chat.project", group: "Chat", label: "This chat's project", does: "Opens the page of the project this chat belongs to." }),
  unbound({ id: "chat.attach", group: "Chat", label: "Attach images", does: "Opens this chat's file picker for images." }),
  unbound({ id: "chat.playbooks", group: "Chat", label: "Playbooks", does: "Opens Playbooks for this chat." }),
  row({ id: "details.toggle", group: "Session details", label: "Session details", does: "Opens or closes Session details, while a chat is open.", defaultChord: { mac: "Alt+D", other: "Alt+Shift+D" } }), // Alt+D: the address bar off a Mac
  detailsTab(1),
  detailsTab(2),
  detailsTab(3),
  detailsTab(4),
  detailsTab(5),
  detailsTab(6),
  detailsTab(7),
  detailsTab(8),
  ...SETTINGS_TABS.map(settingsTab),
  row({
    id: "compose.type",
    group: "Chat",
    label: "Type a message",
    does: "Starts typing in the chat's message box, from outside a text field.",
    defaultChord: null,
    rebindable: false,
    // On the window, so it runs after every widget's own handler (Solid delegates to the document).
    // Its owner always returns false, so the browser types the character in the box it focused.
    target: "window",
    composing: "ignored",
    modal: "ignored",
  }),
];

const BY_ID = new Map(KEYS.map((r) => [r.id, r]));

export const keyRow = (id: KeyId): KeyRow => BY_ID.get(id)!;
export const isKeyId = (id: string): id is KeyId => BY_ID.has(id as KeyId);

// ---- effective chords ----

const [overrides, setOverridesSignal] = createSignal<KeyOverrides>({}, { equals: false });

/**
 * The active keyboard set's overrides (Settings → Keyboard calls it on load and on every change).
 * Chords are normalized; an entry for no row, for compose.type, or that isn't a chord is left out.
 */
export function setOverrides(o: KeyOverrides | null | undefined): void {
  const clean: KeyOverrides = {};
  for (const [id, chord] of Object.entries(o ?? {})) {
    if (!isKeyId(id) || !keyRow(id).rebindable) continue;
    if (chord === null) clean[id] = null;
    else {
      const c = normalizeChord(chord);
      if (c) clean[id] = c;
    }
  }
  setOverridesSignal(clean);
}

/** A row's default on this system (`mac`: on a Mac): its one chord, the Mac's or the other systems', or null. */
export const defaultChordOf = (r: KeyRow, mac: boolean = keyPlatform.mac): string | null => chordForSystem(r.defaultChord, mac);

/** A row's chord after the overrides: a chord string, or null when unbound (reactive). An override holds on every
    system; with none, the row's default on this one. */
export function effectiveChord(id: KeyId, mac: boolean = keyPlatform.mac): string | null {
  const r = keyRow(id);
  const o = overrides();
  if (r.rebindable && Object.prototype.hasOwnProperty.call(o, id)) return o[id] ?? null;
  return defaultChordOf(r, mac);
}

/** A row's key as the person reads it: "Alt+D", "Ctrl+K" or "⌘K", "Alt+G then s"; "" when unbound (reactive). */
export const keyHint = (id: KeyId, mac: boolean = keyPlatform.mac): string => (id === "compose.type" ? "A character" : formatChord(effectiveChord(id, mac), mac));

/** A row's key for aria-keyshortcuts ("Control+K", "Meta+K", "Alt+ArrowDown"), or undefined when it has none a screen
    reader can be told: unbound, a sequence (lib/key-bindings ariaShortcut), or compose.type (reactive). */
export const keyAria = (id: KeyId, mac: boolean = keyPlatform.mac): string | undefined =>
  id === "compose.type" ? undefined : (ariaShortcut(effectiveChord(id, mac), mac) ?? undefined);

/** Hover text with the key: "Session details (Alt+D)", or just the text when the row is unbound (reactive). */
export function withKey(text: string, id: KeyId, mac: boolean = keyPlatform.mac): string {
  const hint = keyHint(id, mac);
  return hint ? `${text} (${hint})` : text;
}

// ---- matching ----

/** Each row's parsed chord, for the overrides and the system it was parsed under. */
let parsed: { o: KeyOverrides; mac: boolean; steps: Map<KeyId, Step[] | null> } | null = null;

/** A row's effective chord as steps, parsed once per change of the overrides or the system (reactive, as effectiveChord). */
function stepsOf(id: KeyId): Step[] | null {
  const o = overrides();
  const mac = keyPlatform.mac;
  if (!parsed || parsed.o !== o || parsed.mac !== mac) parsed = { o, mac, steps: new Map() };
  let steps = parsed.steps.get(id);
  if (steps === undefined) {
    steps = parseChord(effectiveChord(id, mac));
    parsed.steps.set(id, steps);
  }
  return steps;
}
const startsWith = (steps: Step[], prefix: readonly Step[]) =>
  prefix.length < steps.length && prefix.every((p, i) => p.key === steps[i]!.key && p.mod === steps[i]!.mod && p.alt === steps[i]!.alt && p.shift === steps[i]!.shift);

/** Whether this keydown, after the armed steps `prefix`, completes the row's chord (scope aside). */
function completes(r: KeyRow, e: KeyLike, prefix: readonly Step[]): boolean {
  if (r.id === "compose.type") return typesCharacter(e) && !KEYS.some((o) => o.id !== "compose.type" && (completes(o, e, prefix) || arms(o, e, prefix)));
  const steps = stepsOf(r.id);
  return !!steps && startsWith(steps, prefix) && steps.length === prefix.length + 1 && stepMatches(steps[prefix.length]!, e);
}

/** Whether this keydown, after `prefix`, is a further (not the last) step of the row's sequence. */
function arms(r: KeyRow, e: KeyLike, prefix: readonly Step[]): boolean {
  if (r.id === "compose.type") return false;
  const steps = stepsOf(r.id);
  return !!steps && startsWith(steps, prefix) && steps.length > prefix.length + 1 && stepMatches(steps[prefix.length]!, e);
}

/** Whether the row fires in a text field: its chord holds Mod or Alt and the row doesn't keep out of fields (reactive). */
export const firesInField = (id: KeyId): boolean => {
  if (id === "compose.type" || keyRow(id).textEntry === "never") return false;
  const first = stepsOf(id)?.[0];
  return !!first && stepFiresInTextEntry(first);
};

/**
 * Whether this keydown is Option typing a character in a text field on a Mac: Option (Alt) with no ⌘ or Ctrl, on a key
 * that types (a letter, digit or punctuation, or an accent's dead key), in a caret-bearing field. Then no row fires and
 * the field gets the character. Off a Mac, outside a field, or on a named key (Alt+↓, Alt+Enter) it is false.
 */
export const optionTypes = (e: KeyLike, mac: boolean = keyPlatform.mac): boolean =>
  mac && e.altKey && !e.ctrlKey && !e.metaKey && typesCharacter(e, true) && isTextEntry(e.target as Parameters<typeof isTextEntry>[0]);

/** Whether the row's scope lets a keydown fire it (text entry, composing, Option typing on a Mac, a widget's own
    navigation keys). */
function scopeLets(r: KeyRow, e: KeyLike): boolean {
  const inField = firesInField(r.id);
  if (!inField && isTextEntry(e.target as Parameters<typeof isTextEntry>[0])) return false;
  if (optionTypes(e)) return false;
  if (navigationBelongsToTarget(e)) return false;
  if (r.composing === "ignored" && e.isComposing) return false;
  return true;
}

/** Whether this keydown is the row's (whole) chord and its scope lets it fire. Pure but for the overrides. */
export const keyFires = (r: KeyRow, e: KeyLike, prefix: readonly Step[] = []): boolean => completes(r, e, prefix) && scopeLets(r, e);

/**
 * The rows a keydown on `target` fires, in table order, after the armed steps `prefix`. When the key
 * completes no armed sequence it counts as itself, with nothing armed. Pure but for the overrides.
 */
export function firingRows(target: KeyRow["target"], e: KeyLike, prefix: readonly Step[] = []): KeyRow[] {
  if (prefix.length && KEYS.some((r) => r.id !== "compose.type" && keyFires(r, e, prefix))) return KEYS.filter((r) => r.target === target && keyFires(r, e, prefix));
  return KEYS.filter((r) => r.target === target && keyFires(r, e));
}

/** The steps armed after this keydown: the prefix grown by it, or none. A lone modifier keeps the prefix. */
export function nextPrefix(e: KeyLike, prefix: readonly Step[]): Step[] {
  if (isLoneModifier(e)) return [...prefix];
  const grow = (p: readonly Step[]) => {
    const r = KEYS.find((r) => arms(r, e, p) && scopeLets(r, e));
    return r ? [...p, stepsOf(r.id)![p.length]!] : null;
  };
  if (prefix.length && KEYS.some((r) => r.id !== "compose.type" && keyFires(r, e, prefix))) return [];
  return (prefix.length ? grow(prefix) : null) ?? grow([]) ?? [];
}

// ---- dispatch ----

/**
 * A key's owner: returns true when it acted (the browser default is then prevented), false when its
 * own condition (a chat open, the sidebar unfolded) says no, leaving the key to the browser.
 */
export type KeyRun = (e: KeyboardEvent) => boolean;

/** The clock sequences wait on; tests set it. */
export const keyClock = { now: () => Date.now() };

// Every owner of a key runs, in bind order: a page can hold several composers, each its own owner,
// as each once held its own listener.
const bound = new Map<KeyId, KeyRun[]>();
let attached = { window: false, document: false };
let armed: { steps: Step[]; at: number } = { steps: [], at: 0 };
/** Per keydown, the steps armed before it (read by both listeners) and whether a row already ran. */
const seen = new WeakMap<object, { prefix: Step[]; ran: boolean }>();

/** Disarms a waiting sequence (tests; a page change needs none: the window runs out). */
export function disarmSequence(): void {
  armed = { steps: [], at: 0 };
}

function overlayOpen(): boolean {
  const d = globalThis.document as (Document & { querySelectorAll?: unknown }) | undefined;
  if (!d || typeof d.querySelectorAll !== "function") return false;
  for (const el of d.querySelectorAll(OVERLAY_CANDIDATES)) if (isOpenOverlay(el as unknown as ElementLike)) return true;
  return false;
}

/** Whether an open overlay, or a target that takes letters, stops a modal-"ignored" row. compose.type checks its own. */
function modalStops(r: KeyRow, e: KeyLike): boolean {
  if (r.modal !== "ignored" || r.id === "compose.type") return false;
  if (!firesInField(r.id) && keyBelongsToTarget(e.target as ElementLike | null)) return true;
  return overlayOpen();
}

function stateOf(e: KeyboardEvent) {
  let s = seen.get(e);
  if (!s) {
    const now = keyClock.now();
    const prefix = armed.steps.length && now - armed.at <= SEQUENCE_MS ? armed.steps : [];
    s = { prefix, ran: false };
    seen.set(e, s);
    const next = nextPrefix(e, prefix);
    armed = { steps: next, at: next.length === prefix.length && next.length ? armed.at : now };
  }
  return s;
}

function dispatch(target: KeyRow["target"], e: KeyboardEvent) {
  const s = stateOf(e);
  if (s.ran) return;
  const r = firingRows(target, e, s.prefix).find((r) => !modalStops(r, e));
  if (!r) return;
  s.ran = true;
  for (const run of [...(bound.get(r.id) ?? [])]) if (run(e)) e.preventDefault();
}
const onWindow = (e: KeyboardEvent) => dispatch("window", e);
const onDocument = (e: KeyboardEvent) => dispatch("document", e);

function sync() {
  // No page (Solid's server render, a test): an owner binds nothing, as on a page no key is pressed.
  if (typeof window === "undefined" || typeof document === "undefined") return;
  const want = { window: false, document: false };
  for (const id of bound.keys()) want[keyRow(id).target] = true;
  if (want.window !== attached.window) {
    if (want.window) window.addEventListener("keydown", onWindow);
    else window.removeEventListener("keydown", onWindow);
  }
  if (want.document !== attached.document) {
    if (want.document) document.addEventListener("keydown", onDocument);
    else document.removeEventListener("keydown", onDocument);
  }
  attached = want;
}

/** Binds an owner to a row; returns the unbind (idempotent). */
export function bindKey(id: KeyId, run: KeyRun): () => void {
  const entry: KeyRun = (e) => run(e); // a fresh identity, so binding one function twice unbinds singly
  bound.set(id, [...(bound.get(id) ?? []), entry]);
  sync();
  return () => {
    const rest = (bound.get(id) ?? []).filter((r) => r !== entry);
    if (rest.length) bound.set(id, rest);
    else bound.delete(id);
    sync();
  };
}
