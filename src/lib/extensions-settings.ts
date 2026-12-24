// Settings → Extensions' words and small rules, apart from the
// component so a test can read them.
import type { ExtensionAsks, ExtensionModeAsk, ExtensionRow, ExtensionRowState } from "../../shared/extension-loader";
import type { ScreenPlace } from "../../shared/protocol";
import { SCREEN_PLACES } from "../../shared/extension-offers";
import { ASK_MOMENTS, type AskMoment } from "../../shared/extension-asks";
import { commandLine, hookWhen, shadowedNote } from "./mode-menu";
import { relativeTime } from "./format";
export { shadowedNote };

export const EXT_INTRO = "On this computer, for every project and chat. Install only what you trust.";
export const EXT_CARDS_NOTE = "New chats can use an extension's cards. Open chats keep the cards they started with. Its page, chips and commands work everywhere right away.";
export const EXT_NONE = "No extensions yet. Add one by choosing its folder.";
export const EXT_LOAD_FAILED = "Couldn't read the extension list.";
export const EXT_PICK_TITLE = "Choose the extension's folder";
export const EXT_PICK_HINT = "Folders on the computer Sova runs on";
export const EXT_CHANGED_LEAD = "This extension changed, so it needs your approval again.";
export const EXT_PAGE_LINE = "Runs on Sova's own address and can do what you can, including adding other extensions.";
export const EXT_KEY_LINE = "Opens nearly all of Sova. Its calls are recorded under its name.";
/** What `records: ["senders"]` asks for (§app.extensions/senders). */
export const EXT_RECORDS_SENDERS = "Who started each chat and who typed each message, by computer. Never sent to the model.";
/** Under "Let {title} refuse edits" (§app.extensions/edit-refused). */
export const EXT_EDITS_HINT = "It can stop an agent's edit before it is made.";
export const EXT_NO_MANAGER = "If it stops while Sova isn't running, it comes back when Sova starts, not by itself at login.";
export const EXT_TRUST = "Install only what you trust.";
/** The review's line for an extension that says `reads: ["chats"]` (§app.extensions/reads-chats). */
export const EXT_READS_CHATS =
  "Reads every chat on this computer: conversations as written, titles, tags, memory, attachments and helpers' work. It never gets your unsent drafts.";
/** The review's line per place on Sova's screens an extension adds to (its `screens`), in Sova's order. A place
    Sova doesn't know never reaches the review (offersOf drops it), so every one listed has its words. */
export const PLACE_WORDS: Record<ScreenPlace, string> = {
  reply: "Adds lines under replies",
  row: "Adds chips to session rows",
  card: "Adds a status line to its home card",
  list: "Adds its people to the session list",
  "list-top": "Adds controls at the top of the session list",
  "new-session": "Adds a tab to New Session",
  labels: "Shows its labels on sessions",
  "session-tab": "Adds a tab to the session pane",
};
/** The review's line for commands that are rows of the message box's + menu (§app.extensions/plus-menu). */
export const PLUS_ROWS_WORDS = "Adds rows to the message box's + menu";
/** The places' lines, one each, in the order Sova draws them. */
export const placeLines = (screens: readonly string[] | undefined): string[] =>
  SCREEN_PLACES.filter((p) => screens?.includes(p)).map((p) => PLACE_WORDS[p]);
const counted = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;
/** The review's sentence for one mode an extension brings (§chat.mode-menu/extension-modes). */
export function modeLine(m: ExtensionModeAsk): string {
  const runs = [m.tools.length ? counted(m.tools.length, "tool") : "", m.commands.length ? counted(m.commands.length, "command") : "", m.hooks.length ? counted(m.hooks.length, "hook") : ""].filter(Boolean);
  const list = runs.length > 1 ? `${runs.slice(0, -1).join(", ")} and ${runs.at(-1)}` : runs[0];
  return `Brings the mode ${m.id}: it ${list ? `runs ${list}` : "gives the model instructions"}.${m.approved ? " You approved it before, so approving this covers it too: it is on again in every chat that had it on." : ""}`;
}
/** Each program a mode runs, named (a hook by when it runs), with its command line. */
export const modeRuns = (m: ExtensionModeAsk): { name: string; command: string }[] =>
  [...m.tools, ...m.commands, ...m.hooks.map((h) => ({ ...h, name: hookWhen(h.name) }))].map((x) => ({ name: x.name, command: commandLine(x.command) }));
/** The row's line naming the modes it brings. */
export const rowModesLine = (ids: readonly string[]): string => `Brings the ${ids.length === 1 ? "mode" : "modes"} ${ids.length > 1 ? `${ids.slice(0, -1).join(", ")} and ${ids.at(-1)}` : ids[0]}.`;
/** The review's line per moment at which Sova asks it something (its `asks`), in Sova's order. */
export const MOMENT_WORDS: Record<AskMoment, string> = {
  edit: "Can refuse an agent's edits before they are made. It sees who is editing, the file and the change.",
  ready: "Is asked about branches marked done. What it says shows on the branch and never holds it.",
};
/** The moments' lines, one each, in Sova's order. */
export const momentLines = (moments: readonly string[] | undefined): string[] => ASK_MOMENTS.filter((m) => moments?.includes(m)).map((m) => MOMENT_WORDS[m]);
/** Development mode, in the row and the review. */
export const EXT_DEV_CHIP = "Development";
export const EXT_DEV_LINE =
  "Edits to this folder go live without your review, new requests included: commands, places on Sova's screens, reading your chats, refusing agents' edits and seeing who edits which file. Modes you approved change too, with what they tell the agent; one you haven't approved still asks. Anything that can write the folder can change what runs as you.";
export const EXT_DEV_TICK = "Turn on development mode";
export const EXT_TRUST_HELD = "Off while development mode is on.";
/** When Sova last took an edit by itself. */
export const lastEditLine = (lastChange: string | undefined, now: number): string => (lastChange ? `Last edit ${relativeTime(lastChange, now)}.` : "No edits yet.");
export const EXT_APPROVE_CHANGED = "This extension changed since you looked. Check what it asks for, then approve it again.";

export const STATE_WORD: Record<ExtensionRowState, string> = {
  "not-usable": "Not Usable",
  "folder-not-found": "Folder Not Found",
  "needs-newer": "Needs a Newer Sova",
  waiting: "Waiting for You",
  changed: "Changed",
  off: "Off",
  stopped: "Stopped",
  starting: "Starting",
  running: "Running",
};

export type ExtTone = "success" | "warn" | "error" | "info" | undefined;
export const stateTone = (s: ExtensionRowState): ExtTone => (s === "running" ? "success" : s === "starting" ? "info" : s === "waiting" || s === "changed" || s === "needs-newer" ? "warn" : s === "off" ? undefined : "error");

export const found = (title: string): string => `Found an extension: ${title}`;
export const runsLine = (program: string[]): string => `${program.join(" ")}, on this computer, as you, with no sandbox.`;
export const rulesLine = (needs: string, has: string): string => `Needs extension rules ${needs}. This Sova has ${has}.`;
export const onToast = (title: string, cards: boolean): string => (cards ? `${title} is on. New chats can use its cards; open chats keep what they started with.` : `${title} is on.`);
// The two questions moved to shared (one source: the screen and the declarations' confirmBy builders, item 55); kept
// here for the callers that still import them from the words module.
export { removeQuestion, reviewTitle } from "../../shared/extension-questions";
export const throughWords = (computer: string): string => `These extensions are on ${computer}. To change them, open Sova on that computer.`;
export const asksCards = (a: ExtensionAsks): boolean => !!a.cards?.length;

/**
 * The count line above the installed cards (addition J-121): every one of the nine states is in exactly one bucket, so
 * running + need attention + off always adds up to the number installed. Starting counts as running; Stopped and the
 * states that need a look count as need attention.
 */
export function countLine(rows: readonly ExtensionRow[]): string {
  const n = rows.length;
  const running = rows.filter((r) => r.state === "running" || r.state === "starting").length;
  const off = rows.filter((r) => r.state === "off").length;
  const attention = n - running - off;
  return `${n} installed: ${running} running, ${attention} need${attention === 1 ? "s" : ""} attention, ${off} off.`;
}

/** What the row offers beside its switch, in its order. */
export type RowAction = "review" | "start" | "restart" | "log" | "choose-folder" | "updates" | "remove";
export function rowActions(state: ExtensionRowState, r: { hasProgram?: boolean; ownProgram?: boolean }): RowAction[] {
  const log: RowAction[] = r.hasProgram ? ["log"] : [];
  switch (state) {
    case "not-usable":
      return ["remove"];
    case "folder-not-found":
      return ["choose-folder", "remove"];
    case "needs-newer":
      return ["updates", "remove"];
    case "waiting":
      return ["review", "remove"];
    case "changed":
      return ["review", ...log, "remove"];
    case "off":
      return ["remove"];
    case "stopped":
      return [...(r.hasProgram ? (["start"] as RowAction[]) : []), ...log, "remove"];
    case "starting":
      return [...log, "remove"];
    case "running":
      return [...(r.hasProgram ? (["restart"] as RowAction[]) : []), ...log, "remove"];
  }
}

/** The page's own extension list's refresh (its own module, so the app sets it without loading these words). */
export { extensionListChanged, setExtensionListRefresh } from "./extension-list-refresh";
