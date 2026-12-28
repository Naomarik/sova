// Image attachments: validating picked/pasted/dropped files and uploading
// each one the moment it's attached, into the session's attachments folder, so it's part of the
// draft and survives a reload. Like pi's TUI, the prompt then names each file's path and the
// model reads it with the read tool; no base64 goes over the socket. A large picture is made smaller
// on the device first (photo-resize.ts); the size limit applies to what would be uploaded.

import type { UploadResult } from "../../shared/protocol";
import { uploadImage } from "./api";
import { isObj, str } from "./message";
import { routeUrl } from "./mesh";
import { shrinkForAttach } from "./photo-resize";

/** The formats model providers accept. */
export const ACCEPTED_TYPES = ["image/png", "image/jpeg", "image/gif", "image/webp"];
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
export const MAX_IMAGES = 8;

/** An attachment already stored on the server: the draft's own record, plus what the strip needs. */
export interface PendingImage extends UploadResult {
  id: number;
  /** Served by the server from the stored file; nothing to revoke. */
  previewUrl: string;
}

/** A file that passed the type and count checks: it's made smaller if need be, checked for size, then uploaded. */
export interface AcceptedFile {
  id: number;
  name: string;
  file: File;
}

export interface RejectedFile {
  id: number;
  name: string;
  /** "Unsupported type" / "Over 5 MB" (only what couldn't be made smaller: a GIF, or a picture the browser
      can't open) / "Over 8 images" / "Upload failed" (fits the ~18-character meta line). */
  reason: string;
}

let nextId = 0;

const displayName = (file: File, pasted: boolean) => (pasted || !file.name ? "Pasted image" : file.name);

/** Splits files into ones to prepare and upload and rejections, by type and count, given how many are
    already pending (uploaded, or still being made smaller or uploading). Size is checked later, on
    what `prepareAccepted` would upload. */
export function acceptFiles(files: File[], pendingCount: number, pasted = false): { accepted: AcceptedFile[]; rejected: RejectedFile[] } {
  const accepted: AcceptedFile[] = [];
  const rejected: RejectedFile[] = [];
  for (const file of files) {
    const name = displayName(file, pasted);
    if (!ACCEPTED_TYPES.includes(file.type)) rejected.push({ id: ++nextId, name, reason: "Unsupported type" });
    else if (pendingCount + accepted.length >= MAX_IMAGES) rejected.push({ id: ++nextId, name, reason: "Over 8 images" });
    else accepted.push({ id: ++nextId, name, file });
  }
  return { accepted, rejected };
}

/** One accepted file made ready to upload: smaller when the rule says so, then held to the size limit (`max`, a
    message box's own; 5 MB in a chat).
    Never rejects. */
export async function prepareAccepted(a: AcceptedFile, max = MAX_IMAGE_BYTES): Promise<{ blob: Blob; resized: boolean } | { reason: string }> {
  const out = await shrinkForAttach(a.file, max);
  return out.blob.size > max ? { reason: `Over ${max / (1024 * 1024)} MB` } : out;
}

/** Stored paths whose picture was made smaller before upload, for the chip's note. Kept for the page's
    life: the draft record holds no such field, so after a reload the chip shows only the size. */
const resizedPaths = new Set<string>();
export const wasResized = (path: string) => resizedPaths.has(path);

/** Uploads one prepared file into `sessionPath`'s attachments folder. The row keeps the name the
    user knows ("Pasted image", or the picked file's own), not the stored one. */
export const uploadPrepared = (a: AcceptedFile, prepared: { blob: Blob; resized: boolean }, sessionPath: string): Promise<UploadResult> =>
  uploadImage(prepared.blob, sessionPath).then((u) => {
    if (prepared.resized) resizedPaths.add(u.path);
    return { ...u, name: a.name };
  });

/** What the live region says once a batch is ready: how many attached, how many of them were made
    smaller, then each refusal. One sentence group: the live region only speaks its latest text. Pure. */
export function attachAnnouncement(attached: number, resized: number, refused: { name: string; reason: string }[]): string {
  const said: string[] = [];
  if (attached) {
    const head = `${attached} ${attached === 1 ? "image" : "images"} attached`;
    said.push(!resized ? `${head}.` : attached === 1 ? `${head}, resized.` : `${head}, ${resized} of them resized.`);
  }
  for (const r of refused) said.push(`${r.name} wasn't attached. ${r.reason}.`);
  return said.join(" ");
}

const previewUrl = (path: string) => routeUrl(`/api/attachment?path=${encodeURIComponent(path)}`);

/** A stored attachment as a strip row. */
export const pendingFrom = (a: UploadResult): PendingImage => ({ ...a, id: ++nextId, previewUrl: previewUrl(a.path) });

/** Whether a drag carries at least one image we'd accept (some platforms hide types until drop). */
export function dragHasAcceptedImage(dt: DataTransfer): boolean {
  const items = [...dt.items];
  if (items.length === 0 || items.every((i) => !i.type)) return true;
  return items.some((i) => i.kind === "file" && ACCEPTED_TYPES.includes(i.type));
}

/** The prompt as sent: the typed text, then each uploaded path on its own line (pi's TUI shape). */
export const withImagePaths = (text: string, uploads: { path: string }[]) => [text, ...uploads.map((u) => u.path)].filter(Boolean).join("\n");

/** Image blocks in a pi content array (`{type:"image", data, mimeType}`) as data URLs. */
export function imagesFromContent(content: unknown): string[] {
  if (!Array.isArray(content)) return [];
  const out: string[] = [];
  for (const c of content) {
    if (isObj(c) && c.type === "image" && typeof c.data === "string") {
      out.push(`data:${str(c.mimeType) ?? "image/png"};base64,${c.data}`);
    }
  }
  return out;
}
