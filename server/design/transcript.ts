// A design session that writes its page in its reply: the page belongs to the card, so a reader of
// the session's transcript sees a short line in its place.
import { DESIGN_PAGE_END, DESIGN_PAGE_START } from "../../pi-config/extensions/mode/design-guide.ts";
import type { TranscriptItem } from "../../shared/protocol";
import { coordinatorMessageRow, designMessageRow, type LookbookRow, type LookbookSend } from "../../shared/lookbook-words";
import { readHistory } from "./history";
import { designChatDeleted, designSessions, readDesigns } from "./store";
import { imageAttachment, MAX_ATTACHMENTS_PER_ROW } from "../attachments";
import { withoutPages } from "./stream-decode";
import { COORDINATOR_LANE, sentOfRow } from "./waiting";

/** The note a page between markers leaves behind. */
export const PAGE_NOTE = "\n(The page is on its card.)\n";

export function withoutDesignPages(rows: TranscriptItem[]): TranscriptItem[] {
  return rows.map((r) => {
    const text = (r as { text?: unknown }).text;
    if (typeof text !== "string" || !text.includes(DESIGN_PAGE_START)) return r;
    return { ...r, text: withoutPages(text, DESIGN_PAGE_START, DESIGN_PAGE_END, PAGE_NOTE) } as TranscriptItem;
  });
}

// ---- a Lookbook helper's chat, as it reads ------------------------------------------------------

/** A session file the Lookbook keeps: its Creative Director's, or one design's. */
export type LookbookSession = { sessionId: string; kind: "coordinator" } | { sessionId: string; kind: "design"; label: string };

/** Which Lookbook helper a session file belongs to, by the chats' stores: only the files they name. */
export function lookbookSessionOf(path: string): LookbookSession | null {
  for (const sessionId of designSessions()) {
    if (designChatDeleted(sessionId)) continue;
    const s = readDesigns(sessionId);
    if (s.coordinator?.sessionFile === path) return { sessionId, kind: "coordinator" };
    const d = s.designs.find((x) => x.sessionFile === path);
    if (d) return { sessionId, kind: "design", label: d.label };
  }
  return null;
}

type Normalize = (text: string, part: "snapshot" | "append") => TranscriptItem[];

/**
 * A Lookbook helper's rows: each message it was given carries how it reads (`lookbook`, shared/lookbook-words.ts):
 * the person's words with where they wrote them, Sova's additions folded, a designer's first message as the brief.
 * One per tail: it counts the messages it has seen, and which of the history's sends they matched.
 */
export function lookbookNormalize(base: Normalize, s: LookbookSession, sends: (s: LookbookSession) => (LookbookSend & { id: string })[] = historySends): Normalize {
  let seen = 0;
  let used = new Set<string>();
  /** The listed messages' keys its rows have answered to: one row each. */
  let keyed = new Set<string>();
  /** The row as it reads, with the key it was sent under and the pictures attached to it, there or gone. */
  const asSent = (r: TranscriptItem & { text: string }, row: LookbookRow): TranscriptItem => {
    const sent = sentOfRow(s.sessionId, s.kind === "design" ? s.label : COORDINATOR_LANE, r.text, keyed);
    if (!sent) return { ...r, lookbook: row };
    keyed.add(sent.key);
    const have = r.attachments ?? [];
    const attachments = [...have, ...(sent.images ?? []).filter((p) => !have.some((x) => x.path === p)).flatMap((p) => imageAttachment(p) ?? [])].slice(0, MAX_ATTACHMENTS_PER_ROW);
    return { ...r, ...(attachments.length ? { attachments } : {}), lookbook: { ...row, key: sent.key } };
  };
  return (text, part) => {
    const rows = base(text, part);
    if (part === "snapshot") {
      seen = 0;
      used = new Set();
      keyed = new Set();
    }
    let left: (LookbookSend & { id: string })[] | null = null;
    return rows.map((r) => {
      const text = r.text;
      if (r.kind !== "user" || typeof text !== "string") return r;
      const first = seen++ === 0;
      if (s.kind === "coordinator") return asSent({ ...r, text }, coordinatorMessageRow(text));
      left ??= sends(s).filter((x) => !used.has(x.id));
      const before = new Set(left.map((x) => x.id));
      const row = designMessageRow(text, { first, sends: left });
      for (const id of before) if (!left.some((x) => x.id === id)) used.add(id);
      return row ? asSent({ ...r, text }, row) : r;
    });
  };
}

/** The messages the history says this design was given, oldest first. */
function historySends(s: LookbookSession): (LookbookSend & { id: string })[] {
  if (s.kind !== "design") return [];
  return readHistory(s.sessionId).items.flatMap((i) => (i.kind === "message" && i.label === s.label ? [{ id: i.id, by: i.by, ...(i.via ? { via: i.via } : {}), ...(i.text !== undefined ? { text: i.text } : {}) }] : []));
}
