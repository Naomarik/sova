// What a chat's Lookbook message boxes hold, unsent: one draft per box (the Creative Director's, or a design's by its
// label), kept in the chat's design folder as the main composer's is in server/drafts.ts, so a reload keeps the words
// and the attached images. The page saves words that came back undelivered here before it acknowledges them, which
// deletes the only other copy.
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { checkTmpImage } from "../attachments";
import { cleanAttachments, type DraftAttachment } from "../drafts";
import { designChatDeleted, designDirOf } from "./store";

export interface BoxDraft {
  text: string;
  attachments: DraftAttachment[];
}

/** Several messages can come back at once, each with a full set of images: more than one draft's worth is kept. */
const MAX_IMAGES = 40;
const fileOf = (sessionId: string): string => join(designDirOf(sessionId), "boxes.json");

function load(sessionId: string): Record<string, BoxDraft> {
  // No prototype: a box is named by the request.
  const out: Record<string, BoxDraft> = Object.create(null);
  try {
    const v = JSON.parse(readFileSync(fileOf(sessionId), "utf8")) as { boxes?: Record<string, Partial<BoxDraft> | null> };
    for (const [box, d] of Object.entries(v.boxes ?? {})) if (d && typeof d.text === "string") out[box] = { text: d.text, attachments: Array.isArray(d.attachments) ? d.attachments.filter((a) => typeof a?.path === "string") : [] };
  } catch {
    // Nothing yet, or a broken file: empty boxes.
  }
  return out;
}

/** One box's draft; an image whose file is gone is left out. */
export function boxDraft(sessionId: string, box: string): BoxDraft {
  const d = load(sessionId)[box];
  return { text: d?.text ?? "", attachments: (d?.attachments ?? []).filter((a) => checkTmpImage(a.path).ok) };
}

/** Store one box's whole draft; blank text with no image deletes it. */
export function saveBoxDraft(sessionId: string, box: string, text: string, rawAttachments: unknown): void {
  if (designChatDeleted(sessionId)) return;
  const boxes = load(sessionId);
  const attachments = cleanAttachments(rawAttachments, [], MAX_IMAGES);
  if (text.trim() || attachments.length) boxes[box] = { text, attachments };
  else if (box in boxes) delete boxes[box];
  else return;
  const f = fileOf(sessionId);
  mkdirSync(designDirOf(sessionId), { recursive: true, mode: 0o700 });
  // Readable only by this account: a draft can hold a typed secret.
  writeFileSync(`${f}.tmp`, JSON.stringify({ v: 1, boxes }), { mode: 0o600 });
  renameSync(`${f}.tmp`, f);
}
