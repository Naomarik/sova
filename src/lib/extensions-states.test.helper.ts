import type { ExtensionReview, ExtensionRow, ExtensionRowState, ExtensionsInstalled } from "../../shared/extension-loader";

/**
 * Settings → Extensions' named states for rule R1's render check, as plain snapshots (pure: no DOM, no Solid): one
 * installed-list answer per state a parity item shows in — the empty list, each of the nine row states, a peer's list
 * (through another computer), other computers' extensions, the add flow's folder step and review panel, the inline
 * removal confirmation, the log and a row's failed action.
 */
const HOME = "/home/me";
const FOLDER = "/home/me/extensions/notes";

/** A row of the installed list with today's defaults, overridden by `over`. */
export function rowOf(state: ExtensionRowState, over: Partial<ExtensionRow> = {}): ExtensionRow {
  const key = over.key ?? "notes";
  const base: ExtensionRow = { key, id: key, title: "Notes", folder: FOLDER, state };
  return { ...base, ...over };
}

/** The whole installed-list answer with only what each state changes. */
export function installedInfo(rows: ExtensionRow[], over: Partial<ExtensionsInstalled> = {}): ExtensionsInstalled {
  return { rows, others: [], has: "1.22", home: HOME, ...over };
}

/** A row that can be switched: on, approved while the current code is what was approved. */
const onRow = (state: ExtensionRowState, over: Partial<ExtensionRow> = {}): ExtensionRow => rowOf(state, { on: true, linkTrust: false, edits: true, ...over });

/** The review panel's sample: every part it can show, so each capability's mark and words are drawn. */
export const SAMPLE_REVIEW: ExtensionReview = {
  id: "notes",
  title: "Notes",
  description: "Adds a line under each reply.",
  folder: FOLDER,
  version: "0.2.0",
  asks: {
    program: ["node", "dist/server.js"],
    page: true,
    key: true,
    cards: ["ask"],
    drawings: ["flow"],
    commands: ["ping"],
    overseer: ["ping"],
    screens: ["reply", "new-session"],
    readsChats: true,
    records: ["senders"],
    modes: [
      { id: "look", description: "Look first", tools: [{ name: "say", command: ["node", "./say.mjs"] }], commands: [], hooks: [{ name: "turn.ended", command: ["sh", "./note.sh"] }] },
      { id: "words", description: "Plain words", tools: [], commands: [], hooks: [], shadowed: true },
    ],
    moments: ["edit", "ready"],
  },
  needs: "1.20",
  has: "1.22",
  leftOut: ["Network: api.example.com — not asked for"],
  noServiceManager: true,
};

/** The snapshots, by name: each state's own list answer. */
export const EXTENSIONS_SNAPSHOTS = {
  empty: installedInfo([]),
  through: installedInfo([rowOf("running", { on: true, linkTrust: false })], { through: "laptop" }),
  "when-it-applies": installedInfo([onRow("running", { hasCards: true, modes: ["look", "words"] })]),
  "not-usable": installedInfo([rowOf("not-usable", { key: "broken", id: "broken", title: "Broken", folder: undefined, line: "This can't be used: no title." })]),
  "folder-not-found": installedInfo([rowOf("folder-not-found", { key: "gone", id: "gone", title: "Gone", line: "This folder is gone: /home/me/extensions/gone. Its program is stopped." })]),
  "needs-newer": installedInfo([rowOf("needs-newer", { key: "old", id: "old", title: "Old", line: "This needs a newer Sova. Nothing is running." })]),
  waiting: installedInfo([rowOf("waiting", { key: "wait", id: "wait", title: "Waiting One", line: "Added or edited outside this screen. Nothing runs until you approve it." })]),
  changed: installedInfo([rowOf("changed", { key: "chg", id: "chg", title: "Changed One", hasProgram: true, line: "Changed since you approved it. What changed: \"lib/run.sh\" and 2 more files. Its program is still running the old code, its page is off and its mode is paused. A file it writes itself belongs in the data folder Sova gives it (SOVA_EXTENSION_DATA_DIR)." })]),
  off: installedInfo([rowOf("off", { on: false })]),
  stopped: installedInfo([onRow("stopped", { hasProgram: true, line: "Its program exited." })]),
  starting: installedInfo([onRow("starting", { hasProgram: true })]),
  running: installedInfo([onRow("running", { hasProgram: true, linkTrust: true })]),
  developing: installedInfo([onRow("running", { hasProgram: true, linkTrust: false, dev: { on: true, lastChange: "2026-02-01T01:55:00.000Z", line: "Its program's code changed. It runs at the next reload." } })]),
  "developing-unedited": installedInfo([onRow("running", { hasProgram: true, linkTrust: false, dev: { on: true } })]),
  "other-computers": installedInfo([], { others: [{ id: "relnotes", title: "Release notes writer", from: "laptop" }] }),
} as const;
