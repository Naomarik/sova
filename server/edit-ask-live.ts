// This server's one EditAsks (server/edit-ask.ts) on its real sources: the installed list, the running chats, the
// projects. Its chats hear whether anything is to be asked (editsAskedChanged), so with nothing to ask no edit waits.
import { EDIT_ALLOWED_NOTE, type HelperRefusal } from "../shared/edit-asks";
import type { AskMoment } from "../shared/extension-asks";
import { isArchived } from "./archived-sessions";
import { chatHandleById } from "./chat-handle";
import { EditAsks, type EditGuard, type EditStanding } from "./edit-ask";
import { editsAsked, modesOn, setEditsAsked } from "./edit-ask-port";
import { mayRefuseEdits } from "./extension-edits";
import { type ListedExtension, listedExtension, listedExtensions } from "./extensions";
import { defaultRemoteOf } from "./files";
import { listProjects } from "./projects/spaces";

/** What the chat host knows of a chat's helpers (server/chat-host.ts names itself here). */
export interface EditAskChats {
  parentOf(id: string): string | undefined;
  helpersOf(id: string): HelperRefusal["session"][];
  /** What the chat that started a helper calls it, while that chat runs. */
  nameOf(id: string): string | undefined;
  /** The process a chat runs in, null for none; undefined until this server has taken its chats back. */
  processOf(id: string): string | null | undefined;
  /** Every running chat hears whether to ask. */
  push(): void;
}
let chats: EditAskChats = { parentOf: () => undefined, helpersOf: () => [], nameOf: () => undefined, processOf: () => null, push: () => {} };
export const setEditAskChats = (c: EditAskChats): void => {
  chats = c;
};

const stateOf = (l: ListedExtension): EditGuard["state"] => (l.active ? "on" : l.state === "off" ? "off" : "down");
/** Whether one on the list can refuse edits now, or why not. */
function standingOf(l: ListedExtension): EditStanding {
  const state = stateOf(l);
  if (state !== "on") return state;
  if (!l.valid?.moments?.includes("edit")) return "unasked";
  return mayRefuseEdits(l.valid.entry.id) ? "on" : "unlet";
}

/** The extensions asked about edits now, in list order: they say `edit`, and you let them. */
export function editGuards(): EditGuard[] {
  return (listedExtensions() ?? []).flatMap((l): EditGuard[] => {
    if (!l.valid?.moments?.includes("edit")) return [];
    const { id, title, api } = l.valid.entry;
    if (!mayRefuseEdits(id)) return [];
    return [{ id, title, ...(api ? { api } : {}), state: stateOf(l) }];
  });
}

/** Whether an active extension says it is asked at this moment (shared/extension-asks.ts). */
export const declaresAsk = (id: string, moment: AskMoment): boolean => (listedExtensions() ?? []).some((l) => l.active && l.valid?.entry.id === id && !!l.valid.moments?.includes(moment));

const topOf = (id: string): string => {
  let top = id;
  for (let i = 0, up = chats.parentOf(top); up && i < 50; i++, up = chats.parentOf(up)) top = up;
  return top;
};

let live: EditAsks | null = null;
export function editAsks(): EditAsks {
  return (live ??= new EditAsks({
    guards: editGuards,
    session: (id) => {
      const parent = chats.parentOf(id);
      // A helper has no modes of its own: the chat at the top says which are on.
      const mode = chatHandleById(topOf(id))?.mirror.mode;
      const name = parent ? chats.nameOf(id) : undefined;
      return { ...(parent ? { parent } : {}), ...(name ? { name } : {}), modesOn: mode ? modesOn(mode) : [] };
    },
    roots: () => {
      try {
        return listProjects({ icons: false }).map((p) => p.root);
      } catch {
        return [];
      }
    },
    remote: (cwd) => defaultRemoteOf(cwd) !== null,
    helpers: (id) => chats.helpersOf(id).map((h) => ({ ...h, name: chats.nameOf(h.id) ?? h.name })),
    lastRow: async (id) => {
      const path = chatHandleById(id)?.path;
      return path ? (await import("./transcript-cards")).lastRowEntry(path) : null;
    },
    archived: isArchived,
    standing: (ext) => {
      const l = listedExtension(ext);
      return l ? standingOf(l) : "gone";
    },
    process: (id) => chats.processOf(id),
    tell: async (id, text) => {
      const h = chatHandleById(id);
      return !!h && h.mirror.running === true && (await h.noteIntoRun(EDIT_ALLOWED_NOTE, text));
    },
    fetch: (...a) => fetch(...a),
    now: Date.now,
  }));
}

/** The extensions that could refuse edits when last looked, as one string; undefined until then. */
let couldRefuse: string | undefined;

/** What is installed, on or switched changed: every page hears when who can refuse edits did, every chat only when its answer did. */
export function editsAskedChanged(): void {
  const list = listedExtensions();
  if (list) {
    const now = list.flatMap((l) => (l.valid && standingOf(l) === "on" ? [l.valid.entry.id] : [])).sort().join("\n");
    if (couldRefuse !== undefined && couldRefuse !== now) editAsks().standingsChanged();
    couldRefuse = now;
  }
  let on = false;
  try {
    on = editAsks().asking();
  } catch (err) {
    console.warn(`[edit-ask] ${err instanceof Error ? err.message : String(err)}`);
  }
  if (on === editsAsked()) return;
  setEditsAsked(on);
  chats.push();
}
