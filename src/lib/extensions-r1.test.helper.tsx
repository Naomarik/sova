// Settings → Extensions' R1 module, test-side only (Kit item 60's rule, the pattern of src/lib/search-r1.test.helper.tsx):
// it re-exports the screen and its words, views and editors and holds the R1 named states (EXTENSIONS_STATES) and the
// snapshots they draw (src/lib/extensions-states.test.helper.ts) — so no fixture string ships in the app chunk.
// src/lib/settings-kit-r1-extensions.test.ts points R1 at this module.
import { noteExtensionsAnswer, patchRowUi, resetExtensionsScreen, setExtensionsAdd, setExtensionsFlowError, setExtensionsRestartAvailable, setExtensionsRowError, type AddState } from "./extensions-screen";
import { EXTENSIONS_SNAPSHOTS, SAMPLE_REVIEW, installedInfo } from "./extensions-states.test.helper";

export { ExtensionsSettingsSection, EXTENSIONS_EDITORS, EXTENSIONS_VIEWS, EXTENSIONS_WORDS } from "../components/ExtensionsSettings";

/**
 * Settings → Extensions' named states (rule R1's render check): every part the kit's own states don't reach, each
 * set on the screen's standing before the page is drawn — the installed list's states, the peers' list, the add
 * flow's folder step and review panel, the removal confirmation, the log and a row's failed action.
 */
interface R1State {
  shows: readonly string[];
  /** Its own loading marks (Kit item 63): the reused FolderPicker's folder list is busy while the folders load. */
  loading?: readonly string[];
  enter(): Record<string, never>;
}

type Snap = keyof typeof EXTENSIONS_SNAPSHOTS;

const state = (shows: readonly string[], setup: () => void): R1State => ({
  shows,
  enter() {
    resetExtensionsScreen();
    setup();
    return {};
  },
});

/** A named state over one snapshot of the installed list. */
const snap = (shows: readonly string[], name: Snap, extra?: () => void): R1State =>
  state(shows, () => {
    noteExtensionsAnswer(EXTENSIONS_SNAPSHOTS[name] as never);
    extra?.();
  });

/** A named state over an empty list with an add-flow state. */
const flow = (shows: readonly string[], add: AddState, extra?: () => void): R1State =>
  state(shows, () => {
    noteExtensionsAnswer(installedInfo([]));
    setExtensionsAdd(add);
    extra?.();
  });

/** The review panel's states all show its frame and the parts they name. */
const REVIEW_FRAME = ["extensions.approve#review-keys", "extensions.approve#description", "extensions.approve#folder", "extensions.approve#runs", "extensions.approve#page", "extensions.approve#key", "extensions.approve#cards", "extensions.approve#drawings", "extensions.approve#commands", "extensions.approve#overseer", "extensions.approve#places", "extensions.approve#chats", "extensions.approve#records", "extensions.approve#rules", "extensions.approve#left-out", "extensions.approve#no-service-manager"];

export const EXTENSIONS_STATES: Readonly<Record<string, R1State>> = {
  "extensions.installed#empty": snap(["frame:extensions#empty", "extensions.add#start"], "empty"),
  "extensions.installed#other-computer": snap(["extensions.installed#other-computer", "extensions.installed#row", "extensions.installed#running"], "through"),
  "extensions.installed#when-it-applies": snap(["extensions.installed#when-it-applies", "extensions.installed#row", "extensions.installed#running"], "when-it-applies"),
  "extensions.installed#not-usable": snap(["extensions.installed#not-usable", "extensions.installed#row", "extensions.installed#status", "extensions.remove"], "not-usable"),
  "extensions.installed#folder-not-found": snap(["extensions.installed#folder-not-found", "extensions.installed#row", "extensions.installed#status", "extensions.choose-folder", "extensions.remove"], "folder-not-found"),
  "extensions.installed#needs-newer": snap(["extensions.installed#needs-newer", "extensions.installed#row", "extensions.installed#status", "extensions.installed#restart-sova", "extensions.remove"], "needs-newer"),
  "extensions.installed#restart-sova": snap(["extensions.installed#needs-newer", "extensions.installed#restart-sova", "extensions.remove"], "needs-newer", () => setExtensionsRestartAvailable(true)),
  "extensions.installed#waiting": snap(["extensions.installed#waiting", "extensions.installed#row", "extensions.installed#status", "extensions.approve#open", "extensions.remove"], "waiting"),
  "extensions.installed#changed": snap(["extensions.installed#changed", "extensions.installed#row", "extensions.installed#status", "extensions.approve#open", "extensions.installed#log", "extensions.remove"], "changed"),
  "extensions.installed#off": snap(["extensions.installed#off", "extensions.installed#row", "extensions.installed", "extensions.remove"], "off"),
  "extensions.installed#stopped": snap(["extensions.installed#stopped", "extensions.installed#row", "extensions.installed#status", "extensions.installed", "extensions.link-trust", "extensions.program", "extensions.installed#log", "extensions.remove"], "stopped"),
  "extensions.installed#starting": snap(["extensions.installed#starting", "extensions.installed#row", "extensions.installed", "extensions.link-trust", "extensions.installed#log", "extensions.remove"], "starting"),
  "extensions.installed#running": snap(["extensions.installed#running", "extensions.installed#row", "extensions.installed", "extensions.link-trust", "extensions.program#restart", "extensions.installed#log", "extensions.remove"], "running"),
  "extensions.installed#other-computers": snap(["extensions.installed#other-computers", "frame:extensions#empty"], "other-computers"),
  "extensions.installed#log-empty": snap(["extensions.installed#log-empty", "extensions.installed#log", "extensions.installed#row", "extensions.installed#running"], "running", () => patchRowUi("notes", { log: [] })),
  "extensions.installed#action-failed": snap(["extensions.installed#action-failed", "extensions.installed#row", "extensions.installed#running", "extensions.remove"], "running", () => patchRowUi("notes", { error: "The extension stopped." })),
  "extensions.add#review-failed": snap(["extensions.add#review-failed", "extensions.installed#row", "extensions.installed#running"], "running", () => setExtensionsRowError("This extension can't be read: no title.")),
  "extensions.remove#confirm": snap(["extensions.remove#confirm", "extensions.remove#confirm-button", "extensions.remove#keep", "extensions.remove", "extensions.installed#row", "extensions.installed#running"], "running", () => patchRowUi("notes", { confirm: true })),
  "extensions.add#folders": {
    ...flow(["extensions.add#folder", "extensions.add#folder-keys", "extensions.add#folder-loading", "extensions.add#folder-nav", "extensions.add#folder-nav-keys", "extensions.add#cancel", "extensions.add#review"], { step: "folder", browsing: true, picked: "" }),
    loading: ["extensions.add#folder-loading"],
  },
  "extensions.add#picked": flow(
    ["extensions.add#folder-keys", "extensions.add#folder-nav", "extensions.add#another-folder", "extensions.add#found", "extensions.add#cancel", "extensions.add#review"],
    { step: "folder", browsing: false, picked: "/home/me/code/notes", inspect: { state: "ok", review: SAMPLE_REVIEW } },
  ),
  "extensions.add#not-usable": flow(
    ["extensions.add#folder-keys", "extensions.add#folder-nav", "extensions.add#another-folder", "extensions.add#not-usable", "extensions.add#cancel", "extensions.add#review"],
    { step: "folder", browsing: false, picked: "/home/me/chats", inspect: { state: "error", reason: "No extension.json in /home/me/chats." } },
  ),
  "extensions.add#review": flow(
    ["extensions.add#confirm", ...REVIEW_FRAME, "extensions.add", "extensions.approve#cancel"],
    { step: "review", mode: "install", review: SAMPLE_REVIEW, folder: SAMPLE_REVIEW.folder },
  ),
  "extensions.approve#confirm": flow(
    ["extensions.approve#confirm", "extensions.approve#changed", ...REVIEW_FRAME, "extensions.approve", "extensions.approve#cancel"],
    { step: "review", mode: "approve", review: SAMPLE_REVIEW, changed: true },
  ),
  "extensions.choose-folder#confirm": flow(
    ["extensions.choose-folder#confirm", "extensions.approve#cancel", "extensions.approve"],
    { step: "review", mode: "folder", review: SAMPLE_REVIEW, folder: SAMPLE_REVIEW.folder, forId: "notes" },
  ),
  "extensions.approve#failed": flow(
    ["extensions.approve#failed", "extensions.add#confirm", "extensions.add", "extensions.approve#cancel"],
    { step: "review", mode: "install", review: SAMPLE_REVIEW, folder: SAMPLE_REVIEW.folder },
    () => setExtensionsFlowError("This extension changed since you looked. Check what it asks for, then approve it again."),
  ),
  // Kept LAST: R1 draws each named state over the screen's standing and renders the page again after them; this
  // state leaves the standing cleared (the screen before any list answer, the add flow closed), as a fresh mount.
  "extensions.installed#closed": state(["extensions.installed", "extensions.link-trust"], () => {}),
};
