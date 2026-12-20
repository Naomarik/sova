import { PHOTO_EDGE_MAX } from "../../shared/baton";

/**
 * Pictures made smaller on the device before they're uploaded: the share page's photos
 * (src/share/photos.ts) and the chat's message box (src/lib/images.ts) both use these steps. Decoding
 * turns a photo upright; drawing onto a canvas drops every metadata segment (EXIF, GPS, camera); the
 * longest side ends at most PHOTO_EDGE_MAX. Nothing here runs at load: the rule is pure, and the
 * canvas steps need a browser only when called.
 */

/** The quality a re-encoded JPEG is saved at. */
export const RESIZE_QUALITY = 0.85;

/** Where a picture's longest edge ends up: at most `max`, never enlarged. Pure. */
export function fitEdge(width: number, height: number, max = PHOTO_EDGE_MAX): { width: number; height: number; scaled: boolean } {
  const long = Math.max(width, height);
  if (long <= max) return { width, height, scaled: false };
  const k = max / long;
  return { width: Math.max(1, Math.round(width * k)), height: Math.max(1, Math.round(height * k)), scaled: true };
}

export type RedrawType = "image/png" | "image/jpeg";

/**
 * What the message box does with one attached picture. Pure.
 * - `keep`: upload the file as it is (the size limit still applies to it).
 * - `measure`: decode it first, then ask again with its upright size.
 * - `redraw`: draw it at `width`×`height` and save it as the first of `types` that fits `limit`
 *   (the last one if none does).
 *
 * A photo (JPEG) is always brought down to the edge, and saved again when it's over the limit even at
 * that size. A GIF is never redrawn: its animation would be lost. A PNG or WebP (a screenshot, a
 * drawing) is left as it is unless it's over the limit; then it's brought down to the edge and kept
 * as a PNG when that fits, else saved as a JPEG.
 */
export type AttachPlan = { action: "keep" } | { action: "measure" } | { action: "redraw"; width: number; height: number; types: RedrawType[] };

export function attachPlan(type: string, bytes: number, limit: number, size?: { width: number; height: number }, edge = PHOTO_EDGE_MAX): AttachPlan {
  const photo = type === "image/jpeg";
  const flat = type === "image/png" || type === "image/webp";
  if (!photo && !flat) return { action: "keep" };
  if (flat && bytes <= limit) return { action: "keep" };
  if (!size) return { action: "measure" };
  const fit = fitEdge(size.width, size.height, edge);
  if (photo && !fit.scaled && bytes <= limit) return { action: "keep" };
  return { action: "redraw", width: fit.width, height: fit.height, types: photo ? ["image/jpeg"] : ["image/png", "image/jpeg"] };
}

/** Decodes with the photo's orientation applied; null when the browser can't open it. */
export async function decodeUpright(file: Blob): Promise<ImageBitmap | null> {
  try {
    return await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    return null;
  }
}

/** Draws `source` at `width`×`height`. `opaque` lays white under it first: JPEG has no transparency,
    and a transparent pixel would come out black. Null when the browser gives no 2D context. */
export function drawScaled(source: CanvasImageSource, width: number, height: number, opaque: boolean): HTMLCanvasElement | null {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  if (opaque) {
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, width, height);
  }
  ctx.drawImage(source, 0, 0, width, height);
  return canvas;
}

/** The canvas saved as `type` (a JPEG at RESIZE_QUALITY); null when the browser can't. */
export const encodeCanvas = (canvas: HTMLCanvasElement, type: RedrawType): Promise<Blob | null> =>
  new Promise((r) => canvas.toBlob(r, type, RESIZE_QUALITY));

/**
 * The message box's step: the file made smaller by `attachPlan`, or the file itself when the rule
 * keeps it or the browser can't open or redraw it (then the caller's size limit decides). Never
 * rejects.
 */
export async function shrinkForAttach(file: Blob, limit: number): Promise<{ blob: Blob; resized: boolean }> {
  const kept = { blob: file, resized: false };
  if (attachPlan(file.type, file.size, limit).action === "keep") return kept;
  const bitmap = await decodeUpright(file);
  if (!bitmap) return kept;
  try {
    const plan = attachPlan(file.type, file.size, limit, { width: bitmap.width, height: bitmap.height });
    if (plan.action !== "redraw") return kept;
    let out: Blob | null = null;
    for (const type of plan.types) {
      const canvas = drawScaled(bitmap, plan.width, plan.height, type === "image/jpeg");
      out = canvas && (await encodeCanvas(canvas, type));
      if (out && out.size <= limit) break;
    }
    return out ? { blob: out, resized: true } : kept;
  } catch {
    return kept;
  } finally {
    bitmap.close();
  }
}
