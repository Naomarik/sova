// The edits of a chat that an extension refused, or that went unchecked (§app.extensions/edit-refused), as the server
// recorded them: a row says "Refused by" only from here, never from what the tool answered. Read when a view of the chat
// opens and each time the session feed says they changed; views of one chat share one read. A page with no such view
// (a shared page) asks nothing and its rows read as any other.
import { createMemo, createSignal, onCleanup, type Accessor } from "solid-js";
import type { EditMark, EditMarksFeed, HelperRefusal, SessionEdits } from "../../shared/edit-asks";
import type { TranscriptItem } from "../../shared/protocol";
import { allowRefusedEdit, getSessionEdits } from "./api";
import { REFUSAL_ROW } from "./helper-refusal-row";
import { entryIdOf } from "./jump";
import { placeOutsideCards } from "./transcript-placement";

interface Kept {
  views: number;
  read: Accessor<SessionEdits | null>;
  load(): void;
}
const kept = new Map<string, Kept>();
const [none] = createSignal<SessionEdits | null>(null);

/** A mark that is as it was stays the same object, so its row and what stands on it do too. */
const asWas = (was: EditMark[] | undefined, m: EditMark): EditMark => {
  const old = was?.find((x) => x.id === m.id);
  return old && JSON.stringify(old) === JSON.stringify(m) ? old : m;
};

function open(path: string): Kept {
  const [read, set] = createSignal<SessionEdits | null>(null);
  let gen = 0;
  const load = () => {
    const mine = ++gen;
    // An older server has no such route, and a failed read leaves what was there.
    getSessionEdits(path).then((a) => mine === gen && set((was) => ({ ...a, edits: a.edits.map((m) => asWas(was?.edits, m)) })), () => {});
  };
  const k = { views: 0, read, load };
  kept.set(path, k);
  load();
  return k;
}

/** Hold a chat's marks while the calling view is drawn. `refresh`: a chat elsewhere, whose feed isn't this page's. */
export function holdEditMarks(path: string): { refresh(): void } {
  const k = kept.get(path) ?? open(path);
  k.views++;
  onCleanup(() => {
    if (--k.views === 0) kept.delete(path);
  });
  return { refresh: k.load };
}

/** The session feed's frame. A session's file ends with its id. */
export function noteEditMarks(m: EditMarksFeed): void {
  for (const [path, k] of kept) if (m.sessions === "all" || m.sessions.some((id) => path.endsWith(`${id}.jsonl`))) k.load();
}
/** The feed was away: what it said meanwhile was missed. */
export function editMarksResync(): void {
  for (const k of kept.values()) k.load();
}

const readOf = (path: string | undefined): SessionEdits | null => ((path !== undefined && kept.get(path)?.read) || none)();

/** The marks of one call. A model may use a call id again in a later reply: a saved row (`rowId`) has those of its own
    reply, one still streaming the newest. */
export function editMarksOf(path: string | undefined, callId: string | undefined, rowId?: string): EditMark[] {
  const mine = callId === undefined ? [] : (readOf(path)?.edits.filter((m) => m.callId === callId) ?? []);
  const entry = rowId === undefined ? mine.at(-1)?.entry : entryIdOf(rowId);
  return mine.filter((m) => m.entry === undefined || entry === undefined || m.entry === entry);
}
/** Whether an extension refused this call: it is a row of its own, never folded into the work, so Allow Once is in sight. */
export const editWasRefused = (path: string | undefined, callId: string | undefined, rowId?: string): boolean => editMarksOf(path, callId, rowId).some((m) => m.state !== "unchecked");
/** Whether a refusal of this extension's can be allowed here now: it can still refuse edits. */
export const canAllowEdit = (path: string | undefined, ext: string): boolean => {
  const read = readOf(path);
  return read?.canAllow === true && read.on.includes(ext);
};

/** Allow Once. Rejects with the server's sentence. */
export async function allowEdit(path: string, id: string): Promise<void> {
  try {
    await allowRefusedEdit(path, id);
  } finally {
    kept.get(path)?.load();
  }
}

/** The helper's refusal a row stands for, or undefined. */
export const helperRefusalOf = (path: string | undefined, rowId: string): HelperRefusal | undefined => (rowId.startsWith(REFUSAL_ROW) ? readOf(path)?.helpers.find((h) => h.id === rowId.slice(REFUSAL_ROW.length)) : undefined);

/** A chat's rows with a line for each edit its helpers were refused, where the chat stood when it happened. */
export function createHelperRefusalRows(items: Accessor<TranscriptItem[] | null | undefined>, path: () => string): Accessor<TranscriptItem[] | null | undefined> {
  // One object per line for its life: the thread keys its rows by object.
  const rows = new Map<string, TranscriptItem>();
  const rowOf = (h: HelperRefusal): TranscriptItem => {
    let row = rows.get(h.id);
    if (!row) rows.set(h.id, (row = { id: `${REFUSAL_ROW}${h.id}`, kind: "info", at: h.at, text: `${h.title} refused ${h.session.name}'s edit of ${h.file}` }));
    return row;
  };
  return createMemo(() => {
    const list = items();
    const helpers = readOf(path())?.helpers ?? [];
    return list && helpers.length ? placeOutsideCards(list, helpers, rowOf) : list;
  });
}
