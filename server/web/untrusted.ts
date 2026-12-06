// What the web tools hand the model: web text fenced as untrusted, with the characters a page could
// hide instructions in taken out, and Sova's own notices outside the fence, in a form no page text
// can take (§ web tools: untrusted text).
import { defang, UNTRUSTED_CLOSE, UNTRUSTED_OPEN } from "../memory/recall";

/** The prefix of every line Sova itself writes around web text. Page text never carries it. */
export const NOTICE = "[Sova]";

/**
 * Characters that change nothing a reader sees but can carry hidden text or reorder what is shown:
 * zero-width and joiner marks, bidirectional controls, invisible operators, the byte-order mark, Unicode
 * tag characters (U+E0000..U+E007F), variation selectors and the C0/C1 controls other than tab and
 * newline.
 */
const HIDDEN =
  // eslint-disable-next-line no-control-regex
  /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u00AD\u061C\u115F\u1160\u180E\u200B-\u200F\u202A-\u202E\u2060-\u206F\u3164\uFE00-\uFE0F\uFEFF\uFFA0]|\uDB40[\uDC00-\uDDEF]/g;

/** Web text with its hidden characters removed and its line ends made plain. Pure. */
export function cleanWebText(text: string): string {
  return text.replace(/\r\n?/g, "\n").replace(HIDDEN, "");
}

/** Web text made safe to fence: cleaned, its fence markers made inert, and any `[Sova]` it carries
    rewritten so it can never pass for a notice of Sova's own. Pure. */
export function inertWebText(text: string): string {
  return defang(cleanWebText(text)).replace(/\[\s*sova\s*\]/gi, "(Sova)");
}

/** One block of web text inside the untrusted fence. Pure. */
export function fenceWeb(text: string): string {
  return `${UNTRUSTED_OPEN}\n${inertWebText(text)}\n${UNTRUSTED_CLOSE}`;
}

/** One of Sova's own notices: a line (or lines) that start with NOTICE. Pure. */
export function notice(text: string): string {
  return text
    .split("\n")
    .map((line) => `${NOTICE} ${line}`)
    .join("\n");
}
