// One picture of a transcript row, as bytes: GET /api/transcript/image (server/app.ts). Rows carry their images
// inline as data URLs; the light view (transcript-rows.ts lightRow) sends only each one's content key, and the
// pane's Gallery asks for the ones on screen here. Read-only: the row comes from the file, only its own entry
// on a long chat, and a hosted chat's newest rows, not on disk yet, from its runtime's branch.

import type { HEntry } from "../shared/harness";
import type { TranscriptItem } from "../shared/protocol";
import { imageKeyOf, rowById, type WindowRead } from "./transcript-rows";
import { rowsOf as historyRows } from "./transcript";

/** The types served: raster pictures a browser draws and never runs. SVG and HTML are not among them. */
const RASTER: ReadonlySet<string> = new Set(["image/png", "image/jpeg", "image/gif", "image/webp", "image/avif", "image/bmp"]);

export interface TranscriptImage {
  /** Its content key, as the light row names it (TranscriptItem.imageKeys). */
  key: string;
  /** Its stored type when it is served, else null. */
  mime: string | null;
  /** Its bytes, decoded when asked: a conditional request that matches never does. */
  bytes: () => Uint8Array<ArrayBuffer>;
}

/** `?i=` as asked: a picture's place in its row, or null. */
export const imageIndex = (raw: string | undefined): number | null => (raw !== undefined && /^\d{1,4}$/.test(raw) ? Number(raw) : null);

/** Whether an If-None-Match header names `key`. */
export const etagMatches = (header: string | undefined, key: string): boolean =>
  (header ?? "").split(",").some((t) => t.trim() === "*" || t.trim().replace(/^W\//, "") === `"${key}"`);

const pictureOf = (row: TranscriptItem | null | undefined, i: number): TranscriptImage | null => {
  const url = row?.images?.[i];
  const comma = url?.indexOf(",") ?? -1;
  if (!url || comma < 0) return null;
  const mime = /^data:([^;,]*);base64$/i.exec(url.slice(0, comma))?.[1]!.toLowerCase();
  return { key: imageKeyOf(url), mime: mime !== undefined && RASTER.has(mime) ? mime : null, bytes: () => new Uint8Array(Buffer.from(url.slice(comma + 1), "base64")) };
};

/** Row `id`'s `i`-th picture on `path`'s active branch, or null. `branch` is the hosted runtime's, for a row the
    file doesn't hold yet; `read`, a test's, counts what the file read cost. */
export async function transcriptImage(path: string, id: string, i: number, opts: { branch?: () => Promise<readonly HEntry[] | undefined>; read?: WindowRead } = {}): Promise<TranscriptImage | null> {
  const row = await rowById(path, id, opts.read);
  if (row) return pictureOf(row, i);
  const live = await opts.branch?.();
  return live ? pictureOf(historyRows(live).find((r) => r.id === id), i) : null;
}
