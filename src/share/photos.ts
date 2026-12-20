import type { BatonPhotoUpload } from "../../shared/baton";
import { decodeUpright, drawScaled, encodeCanvas, fitEdge } from "../lib/photo-resize";

/**
 * A person's photos on the share page (§app.baton/images): processed on the device before they
 * leave it, then uploaded one at a time at attach. The steps are the message box's own
 * (src/lib/photo-resize.ts); this page re-encodes every photo.
 */

/** `KB` under 1 MB, rounded; else one decimal (as the operator's composer). Pure. */
export function sizeLabel(bytes: number): string {
  return bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export class PhotoFormatError extends Error {}

/** The longest edge of the preview the page shows before the photo is sent. */
const PREVIEW_EDGE = 480;

/**
 * Decode with its orientation applied, scale to the longest-edge ceiling, re-encode: a JPEG at
 * quality 0.85, or a PNG that needed no scaling as a PNG. Drawing onto a canvas drops every
 * metadata segment (EXIF, GPS). A file the browser can't decode is a PhotoFormatError. `preview`
 * is a small JPEG data URL: the page's CSP allows `data:` images, never `blob:`.
 */
export async function processPhoto(file: Blob): Promise<{ blob: Blob; preview: string }> {
  const bitmap = await decodeUpright(file);
  if (!bitmap) throw new PhotoFormatError("This photo's format can't be sent.");
  try {
    const fit = fitEdge(bitmap.width, bitmap.height);
    const png = file.type === "image/png" && !fit.scaled;
    const canvas = drawScaled(bitmap, fit.width, fit.height, !png);
    const blob = canvas && (await encodeCanvas(canvas, png ? "image/png" : "image/jpeg"));
    if (!canvas || !blob) throw new PhotoFormatError("This photo's format can't be sent.");
    const small = fitEdge(fit.width, fit.height, PREVIEW_EDGE);
    const thumb = drawScaled(canvas, small.width, small.height, true)!;
    return { blob, preview: thumb.toDataURL("image/jpeg", 0.8) };
  } finally {
    bitmap.close();
  }
}

export interface UploadRefusal {
  status: number;
  code?: string;
  error: string;
}

/** POST the processed bytes to `url` (a hand-off page's `/api/h/<token>/image`, the owner's
    `/api/i/<token>/assistant/image`); `progress` gets 0..1 while they go up. Resolves the staged
    photo, or rejects with an UploadRefusal. */
export function uploadPhoto(url: string, blob: Blob, progress: (p: number) => void): { done: Promise<BatonPhotoUpload>; abort: () => void } {
  const xhr = new XMLHttpRequest();
  const done = new Promise<BatonPhotoUpload>((resolve, reject) => {
    xhr.open("POST", url);
    xhr.setRequestHeader("Content-Type", blob.type);
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) progress(e.loaded / e.total);
    };
    xhr.onload = () => {
      let body: Record<string, unknown> = {};
      try {
        body = JSON.parse(xhr.responseText) as Record<string, unknown>;
      } catch {
        body = {};
      }
      if (xhr.status === 201 && typeof body.id === "string") return resolve(body as unknown as BatonPhotoUpload);
      reject({ status: xhr.status, ...(typeof body.code === "string" ? { code: body.code } : {}), error: typeof body.error === "string" ? body.error : "Upload failed." } satisfies UploadRefusal);
    };
    xhr.onerror = () => reject({ status: 0, error: "Upload failed." } satisfies UploadRefusal);
    xhr.onabort = () => reject({ status: 0, code: "aborted", error: "Upload stopped." } satisfies UploadRefusal);
    xhr.send(blob);
  });
  return { done, abort: () => xhr.abort() };
}
