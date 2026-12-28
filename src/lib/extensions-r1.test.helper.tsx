// Settings → Extensions' R1 module, test-side only (Kit item 60's rule, the pattern of src/lib/search-r1.test.helper.tsx):
// it re-exports the screen's words, view factory and editor factory and holds the R1 named states (EXTENSIONS_STATES)
// and the snapshots they draw (src/lib/extensions-states.test.helper.ts) — so no fixture string ships in the app chunk.
// Each state builds the screen's own DOM-free factory (createExtensionsLive) over stand-in deps, sets its standing and
// returns the views and editors drawn over it. src/lib/settings-kit-r1-extensions.test.ts points R1 at this module.
import type { Transport } from "../../shared/settings-kit";
import { createExtensionsLive, type ExtensionsLive } from "./extensions-screen";
import { EXTENSIONS_SNAPSHOTS, SAMPLE_REVIEW, installedInfo } from "./extensions-states.test.helper";
import { plainCells } from "./settings-kit/cells";
import type { R1State, R1States } from "./settings-kit/r1.test.helper";

export { EXTENSIONS_WORDS, makeExtensionsEditors, makeExtensionsViews } from "../components/ExtensionsSettings";
import { makeExtensionsEditors, makeExtensionsViews } from "../components/ExtensionsSettings";

/** A transport no snapshot touches: a named state puts the standing it draws without calling a route. */
const NO_TRANSPORT: Transport = async () => {
  throw new TypeError("Failed to fetch");
};

/** One fresh live screen over stand-ins: the factory the component also uses, with plain cells. */
function snapshotLive(): ExtensionsLive {
  return createExtensionsLive({
    transport: NO_TRANSPORT,
    cells: plainCells,
    fetchInstalled: async () => installedInfo([]),
    updates: async () => null,
    every: () => () => {},
    announce: () => {},
    openGeneralServer: () => {},
  });
}

/**
 * Settings → Extensions' named states (rule R1's render check): every part the kit's own states don't reach, each
 * set on a fresh screen's standing before the page is drawn — the installed list's states, the peers' list, the add
 * flow's folder step and review panel, the removal confirmation, the log and a row's failed action.
 */
type Snap = keyof typeof EXTENSIONS_SNAPSHOTS;

/**
 * The one screen the R1 module builds over plain cells: every named state resets it and sets its standing, and the
 * static views/editors read it, so R1's primeFrom (which draws with the screen's editors) sees the prime state's rows.
 */
const r1Live = snapshotLive();
const bindings = (live: ExtensionsLive) => ({ views: makeExtensionsViews(live.source), editors: makeExtensionsEditors(live.source) });

const state = (shows: readonly string[], setup: (live: ExtensionsLive) => void | Promise<void>): R1State => ({
  shows,
  async enter() {
    r1Live.reset();
    await setup(r1Live);
    return bindings(r1Live);
  },
});

/** A named state over one snapshot of the installed list. */
const snap = (shows: readonly string[], name: Snap, extra?: (live: ExtensionsLive) => void | Promise<void>): R1State =>
  state(shows, (live) => {
    live.noteAnswer(EXTENSIONS_SNAPSHOTS[name] as never);
    extra?.(live);
  });

/** A named state over an empty list with an add-flow state. */
const flow = (shows: readonly string[], add: Parameters<ExtensionsLive["setAdd"]>[0], extra?: (live: ExtensionsLive) => void | Promise<void>): R1State =>
  state(shows, (live) => {
    live.noteAnswer(installedInfo([]));
    live.setAdd(add);
    extra?.(live);
  });

/** The review panel's states all show its frame and the parts they name. */
const REVIEW_FRAME = ["extensions.approve#review-keys", "extensions.approve#description", "extensions.approve#folder", "extensions.approve#runs", "extensions.approve#page", "extensions.approve#key", "extensions.approve#cards", "extensions.approve#drawings", "extensions.approve#commands", "extensions.approve#overseer", "extensions.approve#places", "extensions.approve#modes", "extensions.approve#chats", "extensions.approve#records", "extensions.approve#asks", "extensions.approve#rules", "extensions.approve#left-out", "extensions.approve#no-service-manager"];
/** Offered in the review of an install or an approval, never of a chosen folder. */
const REVIEW_DEV = "extensions.approve#dev-mode";

export const EXTENSIONS_STATES: R1States = {
  "extensions.installed#empty": snap(["frame:extensions#empty", "extensions.add#start"], "empty"),
  "extensions.installed#other-computer": snap(["extensions.installed#other-computer", "extensions.installed#row", "extensions.installed#running"], "through"),
  "extensions.installed#when-it-applies": snap(["extensions.installed#when-it-applies", "extensions.installed#modes", "extensions.installed#row", "extensions.installed#running"], "when-it-applies"),
  "extensions.installed#not-usable": snap(["extensions.installed#not-usable", "extensions.installed#row", "extensions.installed#status", "extensions.remove"], "not-usable"),
  "extensions.installed#folder-not-found": snap(["extensions.installed#folder-not-found", "extensions.installed#row", "extensions.installed#status", "extensions.choose-folder", "extensions.remove"], "folder-not-found"),
  "extensions.installed#needs-newer": snap(["extensions.installed#needs-newer", "extensions.installed#row", "extensions.installed#status", "extensions.installed#restart-sova", "extensions.remove"], "needs-newer"),
  "extensions.installed#restart-sova": snap(["extensions.installed#needs-newer", "extensions.installed#restart-sova", "extensions.remove"], "needs-newer", async (live) => {
    // After the answer's updates probe settled (stand-ins: no newer code), say newer code here can restart.
    await new Promise((r) => setTimeout(r, 0));
    live.setRestartAvailable(true);
  }),
  "extensions.installed#waiting": snap(["extensions.installed#waiting", "extensions.installed#row", "extensions.installed#status", "extensions.approve#open", "extensions.remove"], "waiting"),
  "extensions.installed#changed": snap(["extensions.installed#changed", "extensions.installed#row", "extensions.installed#status", "extensions.approve#open", "extensions.installed#log", "extensions.remove"], "changed"),
  "extensions.installed#off": snap(["extensions.installed#off", "extensions.installed#row", "extensions.installed", "extensions.remove"], "off"),
  "extensions.installed#stopped": snap(["extensions.installed#stopped", "extensions.installed#row", "extensions.installed#status", "extensions.installed", "extensions.link-trust", "extensions.edits", "extensions.program", "extensions.installed#log", "extensions.remove"], "stopped"),
  "extensions.installed#starting": snap(["extensions.installed#starting", "extensions.installed#row", "extensions.installed", "extensions.link-trust", "extensions.edits", "extensions.installed#log", "extensions.remove"], "starting"),
  "extensions.installed#running": snap(["extensions.installed#running", "extensions.installed#row", "extensions.installed", "extensions.link-trust", "extensions.edits", "extensions.program#restart", "extensions.installed#log", "extensions.remove"], "running"),
  "extensions.dev-mode#on": snap(["extensions.dev-mode", "extensions.dev-mode#chip", "extensions.dev-mode#line", "extensions.dev-mode#last-edit", "extensions.installed#row", "extensions.link-trust"], "developing"),
  "extensions.dev-mode#unedited": snap(["extensions.dev-mode", "extensions.dev-mode#chip", "extensions.dev-mode#last-edit"], "developing-unedited"),
  "extensions.installed#other-computers": snap(["extensions.installed#other-computers", "frame:extensions#empty"], "other-computers"),
  "extensions.installed#log-empty": snap(["extensions.installed#log-empty", "extensions.installed#log", "extensions.installed#row", "extensions.installed#running"], "running", (live) => live.patchRow("notes", { log: [] })),
  "extensions.installed#action-failed": snap(["extensions.installed#action-failed", "extensions.installed#row", "extensions.installed#running", "extensions.remove"], "running", (live) => live.patchRow("notes", { error: "The extension stopped." })),
  "extensions.add#review-failed": snap(["extensions.add#review-failed", "extensions.installed#row", "extensions.installed#running"], "running", (live) => live.setRowError("This extension can't be read: no title.")),
  "extensions.remove#confirm": snap(["extensions.remove#confirm", "extensions.remove#delete-data", "extensions.remove#confirm-button", "extensions.remove#keep", "extensions.remove", "extensions.installed#row", "extensions.installed#running"], "running", (live) => {
    // The screen's own Remove press: its ask opens the inline confirm with the declaration's option, and waits there.
    const row = live.source.answer()!.rows[0]!;
    void live.source.pressRemove(row);
  }),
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
    ["extensions.add#confirm", ...REVIEW_FRAME, REVIEW_DEV, "extensions.add", "extensions.approve#cancel"],
    { step: "review", mode: "install", review: SAMPLE_REVIEW, folder: SAMPLE_REVIEW.folder },
  ),
  "extensions.approve#confirm": flow(
    ["extensions.approve#confirm", "extensions.approve#changed", ...REVIEW_FRAME, REVIEW_DEV, "extensions.approve", "extensions.approve#cancel"],
    { step: "review", mode: "approve", review: SAMPLE_REVIEW, changed: true },
  ),
  "extensions.choose-folder#confirm": flow(
    ["extensions.choose-folder#confirm", "extensions.approve#cancel", "extensions.approve"],
    { step: "review", mode: "folder", review: SAMPLE_REVIEW, folder: SAMPLE_REVIEW.folder, forId: "notes" },
  ),
  "extensions.approve#failed": flow(
    ["extensions.approve#failed", "extensions.add#confirm", "extensions.add", "extensions.approve#cancel"],
    { step: "review", mode: "install", review: SAMPLE_REVIEW, folder: SAMPLE_REVIEW.folder },
    (live) => live.setFlowError("This extension changed since you looked. Check what it asks for, then approve it again."),
  ),
  // Kept LAST: R1 renders the page again after the named states, over a fresh screen with no standing (the screen
  // before any list answer, the add flow closed), like the closed state that was the last named state.
  "extensions.installed#closed": state(["extensions.installed", "extensions.link-trust", "extensions.edits"], () => {}),
};

/** Views and editors over the one R1 screen: the kit's own read / reading / read-failed renders see its standing. */
export const EXTENSIONS_VIEWS = makeExtensionsViews(r1Live.source);
export const EXTENSIONS_EDITORS = makeExtensionsEditors(r1Live.source);
