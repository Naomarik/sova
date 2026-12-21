/**
 * Settings → Keyboard: the keyboard sets, one document kept by this server so every device shows the same sets (each set
 * a key for every action: the ones the person chose over the defaults it froze), and which set is in force, each
 * browser's own pick. Every change saves at once; the page that made it puts the keys in force at once, and every other
 * open page does when it comes back (it reads the sets again then: nothing pushes them to an open page).
 */
import { parseKeyboardPick, type KeyboardSet, type KeyboardSetPick } from "../keyboard-sets";
import { action, screen, setting } from "./decl-runtime";
import type { Followers } from "./declare";

/** Where the keys act: the page's key table, the set in force put in it whole. */
const keysInForce = (what: string): Followers => [
  { context: "page", when: "at-once", note: `${what}: the keys in force on this page at once, and on every other open page when it comes back`, by: ["src/lib/keyboard-sets.ts"] },
];

export const KEYBOARD = screen("keyboard", {
  "keyboard.set": setting<KeyboardSetPick | null>({
    id: "keyboard.set",
    kind: "choice",
    label: "Keyboard set",
    words: ["keys", "shortcuts", "set in force"],
    // None: the first set. The options are the shared sets' own (item 142): keyed by their id, labelled by their name,
    // a choice writing the set pick { id, name }.
    optionsFrom: { setting: "keyboard.sets", key: "id", label: "name" },
    default: null,
    parse: (raw) => (typeof raw === "string" ? (parseKeyboardPick(raw) ?? undefined) : undefined),
    store: "browser-keyboard-set",
    key: "",
    save: "immediate",
    followers: keysInForce("the set in force in this browser"),
  }),
  "keyboard.sets": setting<KeyboardSet[]>({
    id: "keyboard.sets",
    kind: "composite",
    label: "Keys",
    words: ["keyboard shortcuts", "key", "No Key", "Reset", "Swap Keys", "Use It Here", "Take It From"],
    // One set, "Default", with no key chosen: Sova's defaults.
    default: [{ id: "default", name: "Default", defaults: {}, overrides: {} }],
    // The server reads the file whole (a version 1 file too) and freezes Sova's defaults into each set (server/keybindings.ts).
    ownerParse: true,
    store: "keyboard-sets",
    key: "sets",
    save: "immediate",
    // A key another action has, or one the browser or the system keeps, asks first, in the words its judging builds.
    confirm: "the key's warning, or who has it, its warning and what Swap Keys or Use It Here does",
    confirmBy: { module: "src/lib/keyboard-edits.ts", name: "recordingQuestion" },
    // The row's own buttons (item 142): No Key while recording; Reset / Back to {default} and Take It From {action}
    // (Both, All {count}) on a row that needs them.
    parts: [
      { key: "no-key", label: "No Key", size: "sm", find: false },
      { key: "reset", label: "Reset", variants: ["Back to {default}"], icon: "undo", iconSmall: true, size: "sm" },
      { key: "take", label: "Take It From {action}", variants: ["Take It From Both", "Take It From All {count}"], size: "sm" },
    ],
    followers: keysInForce("each action's key in every set"),
  }),
  "keyboard.new-set": action({
    id: "keyboard.new-set",
    label: "New Set",
    words: ["Create Set", "keyboard set", "copy"],
    store: "keyboard-sets",
    effects: [{ context: "page", when: "at-once", note: "a copy of the set in force, picked in this browser", by: ["src/components/KeyboardSettings.tsx", "src/lib/keyboard-sets.ts"] }],
  }),
  "keyboard.rename-set": action({
    id: "keyboard.rename-set",
    label: "Rename Set",
    words: ["keyboard set", "name"],
    store: "keyboard-sets",
    effects: [{ context: "page", when: "at-once", note: "the set's name, in every page's picker", by: ["src/components/KeyboardSettings.tsx", "src/lib/keyboard-sets.ts"] }],
  }),
  "keyboard.delete-set": action({
    id: "keyboard.delete-set",
    label: "Delete Set",
    words: ["keyboard set", "remove"],
    store: "keyboard-sets",
    confirm: "{the set and the keys you chose in it} away. Your other sets stay.",
    effects: [{ context: "page", when: "at-once", note: "the set goes; a browser that had it picked falls back to another and says so", by: ["src/components/KeyboardSettings.tsx", "src/lib/keyboard-sets.ts"] }],
  }),
  "keyboard.reset-all": action({
    id: "keyboard.reset-all",
    label: "Reset All Keys",
    words: ["Undo", "defaults"],
    store: "keyboard-sets",
    confirm: "{what goes to Sova's defaults} Your other sets stay. To keep a copy of these keys, use New Set first.",
    // Undo after a reset on the same set (KEY-041): shown only in that passing state, so it has no find row.
    parts: [{ key: "undo", label: "Undo", icon: "undo", iconSmall: true, size: "sm", find: false }],
    effects: [{ context: "page", when: "at-once", note: "every key of the set in force back to Sova's defaults, Undo giving them back", by: ["src/components/KeyboardSettings.tsx", "src/lib/keyboard-sets.ts"] }],
  }),
  "keyboard.dismiss-moved": action({
    id: "keyboard.dismiss-moved",
    label: "Dismiss",
    words: ["changed defaults", "Sova's defaults have changed"],
    store: "browser-keyboard-dismissed",
    effects: [{ context: "page", when: "at-once", note: "the changed-defaults line stays away in this browser until a default changes again", by: ["src/components/KeyboardSettings.tsx", "src/lib/keyboard-edits.ts"] }],
  }),
});
