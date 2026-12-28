// An outside link's own menu, on a link in a message (or anything Markdown draws): its rows. How the
// menu opens, sits and closes is every such menu's (lib/context-menu); what Open Link does is a
// click's (lib/link-open). Pure and DOM-free at import, so the rules run under `pnpm test`;
// components/LinkContextMenu.tsx draws it.

/** The link the menu is for: its address and the words it shows. */
export interface LinkTarget {
  href: string;
  text: string;
}

export type LinkRowId = "open" | "profile" | "copy" | "copy-text";

export interface LinkMenuRow {
  id: LinkRowId;
  label: string;
  /** The row's second line. */
  description?: string;
}

/** The label over a link's rows for this computer's other networks (lib/link-reach). */
export const OPEN_ON_LABEL = "Open on";

/** A link's words as a reader sees them: whitespace collapsed, ends trimmed. */
export const linkWords = (raw: string): string => raw.replace(/\s+/g, " ").trim();

/** The words are the address itself (as written, or as the browser reads it), so copying them copies nothing new. */
export function wordsAreAddress(text: string, href: string): boolean {
  const t = linkWords(text);
  if (!t) return true;
  const bare = (s: string) => s.replace(/\/+$/, "");
  return t === href || bare(t) === bare(href);
}

/**
 * The rows for one link. Open in Sova's Profile only in Sova's app window on this computer, where
 * Open Link goes to the user's browser; Copy Link Text only when the words aren't the address.
 * `outside`: on an extension's page, where Open Link is a new tab wherever Sova is shown.
 */
export function linkMenuRows(link: LinkTarget, appWindow: boolean, outside = false): LinkMenuRow[] {
  const rows: LinkMenuRow[] = [{ id: "open", label: "Open Link", description: outside ? "In a new tab" : "In your browser" }];
  if (appWindow) rows.push({ id: "profile", label: "Open in Sova's Profile", description: "Without your browser's sign-ins" });
  rows.push({ id: "copy", label: "Copy Link" });
  if (!wordsAreAddress(link.text, link.href)) rows.push({ id: "copy-text", label: "Copy Link Text" });
  return rows;
}
