// What the page and the server say to each other about Settings → Extensions. Types and one pure rule: no imports, so either side loads it.

/** One row's one state, the first that applies, in this order. */
export type ExtensionRowState = "not-usable" | "folder-not-found" | "needs-newer" | "waiting" | "changed" | "off" | "stopped" | "starting" | "running";

/** What an extension adds, as the review states it. A part it doesn't have is left out. */
export interface ExtensionAsks {
  /** The program and its arguments, as written. */
  program?: string[];
  /** It has a page of its own. */
  page?: boolean;
  /** It has a key: a program it runs, or one you run. */
  key?: boolean;
  cards?: string[];
  commands?: string[];
  /** v1.29: some of them are rows of the message box's + menu. */
  plusMenu?: boolean;
  /** The commands it offers the Overseer. */
  overseer?: string[];
  /** The screens it adds to. */
  screens?: string[];
  drawings?: string[];
  /** It reads every chat on this computer (`reads: ["chats"]`, §app.extensions/reads-chats). */
  readsChats?: boolean;
  /** v1.22: what it asks Sova to record for it (shared/extension-offers.ts RECORD_KINDS). */
  records?: string[];
  /** v1.30: the minor modes it brings (§chat.mode-menu/extension-modes), each with what it runs. */
  modes?: ExtensionModeAsk[];
  /** v1.32: the moments at which Sova asks it something (`asks`, shared/extension-asks.ts ASK_MOMENTS). */
  moments?: string[];
}

/** One mode an extension brings, as the review states it: `name` is a tool's or command's name, or a hook's event. */
export interface ExtensionModeAsk {
  id: string;
  description: string;
  tools: { name: string; command: string[] }[];
  commands: { name: string; command: string[] }[];
  hooks: { name: string; command: string[] }[];
  /** Yours, or an earlier extension's, of the same name is offered instead. */
  shadowed?: true;
  /** On a review of an installed extension: you approved this mode, so approving the extension again covers it too. */
  approved?: true;
}

/** An entry or description that says `reads: ["chats"]`, exactly. */
export const readsChats = (raw: { reads?: unknown }): boolean => Array.isArray(raw.reads) && raw.reads.length === 1 && raw.reads[0] === "chats";

export interface ExtensionReview {
  id: string;
  title: string;
  description?: string;
  folder?: string;
  /** The version the review shows: Approve and Install carry it back. */
  version: string;
  asks: ExtensionAsks;
  /** The rules it needs ("1.20"), and this Sova's. */
  needs?: string;
  has: string;
  /** What was left out, and why. */
  leftOut: string[];
  /** It comes back when Sova starts, not by itself at login. */
  noServiceManager?: boolean;
}

/** `POST /api/extensions/inspect`: a folder, or an entry, that can be reviewed; or the one reason it can't. */
export type ExtensionInspect = { ok: true; review: ExtensionReview } | { ok: false; reason: string };

export interface ExtensionRow {
  /** The id on the list; a dropped entry with none has `~<its place on the list>`. */
  key: string;
  id: string;
  title: string;
  folder?: string;
  state: ExtensionRowState;
  /** The state's line, when it has one (a reason, a Stopped's cause). */
  line?: string;
  /** What Sova can't do for it: it runs this program itself. */
  ownProgram?: boolean;
  /** The switch: on the list and not off, a Changed one too. Absent when the row has no switch. */
  on?: boolean;
  hasProgram?: boolean;
  hasCards?: boolean;
  /** The ids of the modes it brings (§chat.mode-menu/extension-modes). */
  modes?: string[];
  /** "Let {title} link computers without asking" (§mesh.lan/proposals): present on a row that is on, as approved. */
  linkTrust?: boolean;
  /** "Let {title} refuse edits" (§app.extensions/edit-refused): present on a row that is on, a Changed one too, and asks to be asked. */
  edits?: boolean;
  /** Development mode: present on every row where its switch is offered. */
  dev?: ExtensionRowDev;
}

/** A row's Development mode, as its switch and its lines show it. */
export interface ExtensionRowDev {
  on: boolean;
  /** When Sova last accepted an edit by itself (ISO); absent before the first. */
  lastChange?: string;
  /** Why its description isn't used, or that its program waits for a reload. */
  line?: string;
}

/** What a reload did, and where a development-mode extension stands (server/extension-loader.ts reloadExtension, extensionDevStatus). */
export interface ExtensionReloadResult {
  /** The row's state and line, as Settings → Extensions shows them. */
  state: ExtensionRowState;
  line?: string;
  /** Why its program doesn't answer, while it doesn't. */
  healthError?: string;
  /** Its description: used, or why not (the last good one stays live), and what was left out of it. */
  description?: { ok: boolean; reason?: string; leftOut?: string[] };
  /** Whether this call restarted its program. Always false from a status read. */
  restarted: boolean;
  /** Its program's edits wait for a reload: what runs, or last ran, isn't what the folder holds. */
  waiting?: boolean;
  /** Why this reload left the program as it is: the user's own Stop holds it, or it started too often in the last minute and its code and command are still what was started. */
  held?: "stop" | "limit";
  /** The program's last log lines, raw: whoever hands them to a model redacts and marks them. Only those since its last
      start, unless `logOf` says otherwise. */
  log: { t: string; text: string }[];
  /** `unknown`: where its last start is can't be told, so they may be of earlier runs too. `before`: it is starting and has
      written nothing yet, so they are the run's before. */
  logOf?: "unknown" | "before";
  /** How many open pages of the extension were waiting for a reload. */
  pages: number;
  rev: number;
}

export interface ExtensionsInstalled {
  rows: ExtensionRow[];
  /** Peers' extensions, listed only. */
  others: { id: string; title: string; from: string }[];
  /** This page came through another computer: its name. Every action is refused. */
  through?: string;
  /** This Sova's rules. */
  has: string;
  /** Its home folder, so a row can say `~` before anything else on the page has asked. */
  home: string;
}

/** `"1.20"` → [1, 20], or null when it isn't `<major>.<minor>`. */
export function parseContract(v: unknown): [number, number] | null {
  if (typeof v !== "string") return null;
  const m = /^(\d{1,4})\.(\d{1,4})$/.exec(v);
  return m ? [Number(m[1]), Number(m[2])] : null;
}

/** Whether `needs` asks for newer rules than `has`, part by part as numbers. */
export function contractTooNew(needs: [number, number], has: [number, number]): boolean {
  return needs[0] > has[0] || (needs[0] === has[0] && needs[1] > has[1]);
}
