// The pictures a design session is given: one ordered set per run, chosen at Start, and the ones the Creative Director
// sends a design later. Each is kept by name and role, never by its bytes: the bytes are read from the chat's images (or
// the found screen's saved shot) each time a message is sent, so a restarted session gets them again.
//
// No count limit: every picture the set holds goes, unless a message would grow past what one line to the model may
// carry. Then the tail of the order goes as words, and the message says which.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DESIGN_ASSET_SCHEME, isScreenshot, shotWords, type DesignAsset } from "../../shared/design-assets";
import { readAssetPart, readAssets } from "./assets";
import { pictureWords, textDescribes } from "./describe";
import { designRoot } from "./store";

/** What a picture is for, in a designer's message: the screen being rebuilt (a pasted screenshot on Rebuild), a pasted
    screenshot for its feel, a screen the Creative Director found (a picture of the page being rebuilt), or a page image
    the page may place. */
export type DesignPictureRole = "rebuild" | "feel" | "screen" | "page";

export interface DesignPicture {
  /** The image's name (a3), or the found screen's picture id (s3). */
  name: string;
  role: DesignPictureRole;
  /** A found screen's picture: its file among the coordinator's shots, the width it was taken at, and its outline. */
  file?: string;
  size?: string;
  outline?: string;
  /** A picture kept before pictures were kept by name: its bytes as they were saved. */
  data?: string;
  mime?: string;
}

/** The most one message to a design may hold, text and pictures (as base64) together: under the 4 MiB a single line to
    the Claude Code backend may carry (its session bridge's maxLineBytes), with room for the framing around it. */
export const PICTURE_BUDGET_BYTES = Math.floor(3.5 * 1024 * 1024);

/** The found screen's pictures, where the Creative Director's browse saved them. */
export const shotsDirOf = (sessionId: string): string => join(designRoot(), sessionId, "shots");

type Image = { type: "image"; data: string; mimeType: string };

/** A picture's bytes, base64, as it goes to the model: an image's describing PNG (1024px at most), a found screen's
    saved shot. Null when they can't be read (gone, or never drawn). */
export function pictureData(sessionId: string, p: DesignPicture, known?: ReadonlyMap<string, DesignAsset>): Image | null {
  if (p.data) return { type: "image", data: p.data, mimeType: p.mime ?? "image/png" };
  if (p.file) {
    try {
      return { type: "image", data: readFileSync(join(shotsDirOf(sessionId), p.file)).toString("base64"), mimeType: "image/png" };
    } catch {
      return null;
    }
  }
  const a = (known ?? new Map(readAssets(sessionId).assets.map((x) => [x.name, x]))).get(p.name);
  const png = a && readAssetPart(sessionId, a, "describe");
  return png?.length ? { type: "image", data: Buffer.from(png).toString("base64"), mimeType: "image/png" } : null;
}

/** A set's pictures fitted into one message beside `textBytes` of text, in order. From the first that doesn't fit, it and
    every later one go as words (`words`), so the size cut is always the tail. One whose picture can't be read (not drawn
    yet, or gone) goes as words alone (`unread`), and the rest carry on. */
export function fitPictures(sessionId: string, pictures: readonly DesignPicture[], textBytes: number, budget = PICTURE_BUDGET_BYTES): Fit {
  const known = new Map(readAssets(sessionId).assets.map((x) => [x.name, x]));
  const out: Fit = { sent: [], words: [], unread: [] };
  let used = textBytes;
  for (const p of pictures) {
    if (out.words.length) {
      out.words.push(p);
      continue;
    }
    const image = pictureData(sessionId, p, known);
    if (!image) {
      out.unread.push(p);
      continue;
    }
    if (used + image.data.length > budget) {
      out.words.push(p);
      continue;
    }
    used += image.data.length;
    out.sent.push({ p, image });
  }
  return out;
}

interface Fit {
  sent: { p: DesignPicture; image: Image }[];
  /** Past the message's size limit: the tail of the order. */
  words: DesignPicture[];
  /** No picture of it could be read. */
  unread: DesignPicture[];
}

/** Each name once, the first role it came with kept. */
export function uniquePictures(list: readonly DesignPicture[]): DesignPicture[] {
  const seen = new Set<string>();
  return list.filter((p) => (seen.has(p.name) ? false : (seen.add(p.name), true)));
}

/** Pictures by the chat's image names, each with the role it has as an image: a pasted screenshot is a reference (its
    Rebuild or Feel as the brief set it, else Feel), any other image one the page may place. Unknown names are left out. */
export function picturesOfImages(sessionId: string, names: readonly string[], screenUse: (name: string) => "rebuild" | "feel" | undefined = () => undefined): DesignPicture[] {
  const known = new Map(readAssets(sessionId).assets.map((a) => [a.name, a]));
  return names.flatMap((n) => {
    const a = known.get(n);
    if (!a) return [];
    return [{ name: n, role: isScreenshot(a) ? (screenUse(n) === "rebuild" ? "rebuild" : "feel") : "page" } satisfies DesignPicture];
  });
}

/** Whether a set holds the page to rebuild: a Rebuild screenshot or a found screen. */
export const rebuildsPage = (pictures: readonly DesignPicture[]): boolean => pictures.some((p) => p.role === "rebuild" || p.role === "screen");

const roleWords = (p: DesignPicture): string => (p.role === "rebuild" || p.role === "screen" ? "the screen to rebuild" : p.role === "feel" ? "its feel" : "a page image");

/** How a legend is written: for a designer that reads pictures or not; `words`: whether each picture's line carries what is
    known of it (true), or only those the message's own text doesn't (a function naming those it already describes is
    false for them); `later`: for a message after the first. */
export interface PictureOpts {
  vision: boolean;
  words: boolean | ((name: string) => boolean);
  later?: boolean;
}
const wordsFor = (opts: PictureOpts, p: DesignPicture): boolean => (typeof opts.words === "function" ? opts.words(p.name) : opts.words);

/** One picture's line in the legend. `words`: also give what is known of it, for a message whose text doesn't carry it
    (anything but the launched brief, which lists them under PAGE IMAGES and REFERENCE SCREENSHOTS). */
function pictureLine(sessionId: string, p: DesignPicture, words: boolean, known: ReadonlyMap<string, DesignAsset>): string {
  const a = known.get(p.name);
  if (p.role === "screen") return `${p.name}, the screen to rebuild (a screen Sova found${p.size ? `, ${p.size} width` : ""}).`;
  if (p.role === "rebuild") return `${p.name}, the screen to rebuild (a screenshot the user supplied). A reference only: never put it in your page.${words ? pictureWords(sessionId, p.name) : ""}`;
  if (p.role === "feel") {
    // The Creative Director's words for it, which say how to use it (the user's own, when they wrote them).
    const w = a ? shotWords(a) : null;
    const how = w?.words.feel ? `: ${w.words.feel.replace(/\s+/g, " ").trim().replace(/[.\s]+$/, "")}` : "";
    return `${p.name}, its feel${how}. A reference only: never put it in your page.${words ? pictureWords(sessionId, p.name, { feel: false }) : ""}`;
  }
  return `${p.name}, a page image: place it by its address, ${DESIGN_ASSET_SCHEME}${p.name}.${words ? pictureWords(sessionId, p.name) : ""}`;
}

/**
 * The legend that goes with a message's pictures: each attached one numbered in the order attached, with its name and
 * its role; then the ones that come as words only, past the size limit. For a designer that reads no pictures, the
 * same names, all in words. `words`: the message's own text doesn't carry what is known of them, so each line does.
 */
export function pictureLegend(sessionId: string, fit: { sent: readonly { p: DesignPicture }[]; words: readonly DesignPicture[]; unread?: readonly DesignPicture[] }, opts: PictureOpts): string {
  const known = new Map(readAssets(sessionId).assets.map((a) => [a.name, a]));
  const unread = fit.unread ?? [];
  const all = [...fit.sent.map((s) => s.p), ...unread, ...fit.words];
  if (!all.length) return "";
  // A found screen's outline is in no other text, so it always comes with it; an image's words only when the text lacks them.
  const wordsOnly = (list: readonly DesignPicture[]) => list.map((p) => `- ${p.name} (${roleWords(p)})${wordsFor(opts, p) || p.role === "screen" ? pictureWordsLine(sessionId, p, known) : ""}`).join("\n");
  if (!opts.vision) {
    return [`PICTURES: your model reads no pictures, so none is attached${opts.later ? " to this message" : ""}. In words only:`, wordsOnly(all), "Work from their words."].join("\n");
  }
  const lines = [`PICTURES WITH THIS MESSAGE: ${fit.sent.length}, in the order attached.`];
  fit.sent.forEach((s, i) => lines.push(`- Picture ${i + 1}: ${pictureLine(sessionId, s.p, wordsFor(opts, s.p), known)}`));
  if (!fit.sent.length) lines[0] = "PICTURES WITH THIS MESSAGE: none attached.";
  if (unread.length) {
    lines.push(`In words only, as no picture of ${unread.length === 1 ? "it" : "them"} could be read (no picture attached): ${unread.map((p) => p.name).join(", ")}. Work from their words.`);
    if (unread.some((p) => wordsFor(opts, p) || p.role === "screen")) lines.push(wordsOnly(unread));
  }
  if (fit.words.length) {
    lines.push(`In words only, over the message's size limit (no picture attached): ${fit.words.map((p) => p.name).join(", ")}. Work from their words.`);
    if (fit.words.some((p) => wordsFor(opts, p) || p.role === "screen")) lines.push(wordsOnly(fit.words));
  }
  return lines.join("\n");
}

/** A words-only picture's words, after its name: an outline for a found screen, else what is known of the image. */
function pictureWordsLine(sessionId: string, p: DesignPicture, known: ReadonlyMap<string, DesignAsset>): string {
  if (p.role === "screen") return p.outline?.trim() ? `\n  Outline: ${p.outline.trim()}` : "";
  if (p.role === "feel") {
    const a = known.get(p.name);
    const w = a ? shotWords(a) : null;
    return `${w?.words.feel ? `: ${w.words.feel.replace(/\s+/g, " ").trim()}` : ""}${pictureWords(sessionId, p.name, { feel: false })}`;
  }
  return pictureWords(sessionId, p.name);
}

/** A design's message with its pictures: the legend to add to its text, the pictures to attach, and which went how. */
export interface PicturedMessage {
  legend: string;
  images: Image[];
  /** Names attached as pictures, and those that went as words for a designer that reads pictures. */
  sent: string[];
  words: string[];
}

/** What a message costs on the line to the model: its text as JSON (escaped as it is sent) and each picture's base64. */
const lineBytes = (text: string, fit: Pick<Fit, "sent">): number => Buffer.byteLength(JSON.stringify(text)) + fit.sent.reduce((n, s) => n + s.image.data.length, 0);

/** The pictures of a set for one design's message: fitted beside its text when it reads pictures, all in words when not.
    The whole message is measured, legend and escaping included: while it is over the budget the last picture sent joins
    the words, so what goes never passes it. */
export function picturesForMessage(sessionId: string, pictures: readonly DesignPicture[], text: string, opts: PictureOpts, budget = PICTURE_BUDGET_BYTES): PicturedMessage {
  if (!pictures.length) return { legend: "", images: [], sent: [], words: [] };
  if (!opts.vision) {
    const legend = pictureLegend(sessionId, { sent: [], words: pictures }, opts);
    return { legend, images: [], sent: [], words: [] };
  }
  const fit = fitPictures(sessionId, pictures, Buffer.byteLength(JSON.stringify(text)), budget);
  let legend = pictureLegend(sessionId, fit, opts);
  while (fit.sent.length && lineBytes(`${text}\n\n${legend}`, fit) > budget) {
    fit.words.unshift(fit.sent.pop()!.p);
    legend = pictureLegend(sessionId, fit, opts);
  }
  return { legend, images: fit.sent.map((s) => s.image), sent: fit.sent.map((s) => s.p.name), words: fit.words.map((p) => p.name) };
}
