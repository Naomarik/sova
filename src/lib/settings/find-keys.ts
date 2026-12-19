/**
 * The find box's keys (SettingsFind.tsx), decided here so they are tested without a browser. Pure, DOM- and Solid-free.
 * - Esc closes the box first while it is open, wherever focus is in the dialog; only the next Esc closes the dialog.
 * - `/` opens it from anywhere in the dialog but where the user is typing (text-entry.ts: a switch, radio or button
 *   is not typing), and the key goes no further, so the app's own `/` (Search sessions) never sees it.
 * - Enter opens the row stepped to; with none stepped to, the first match of a typed query; on the empty list, nothing.
 */
import { isTextEntry } from "../text-entry";

export interface FindKeyEvent {
  key: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  target: { tagName?: string | null; type?: string | null; isContentEditable?: boolean } | null;
}

/** What a key pressed in the dialog does to the find box: open it, close it, or nothing (the key goes on). */
export function findKey(e: FindKeyEvent, open: boolean): "open" | "close" | null {
  if (e.key === "Escape") return open ? "close" : null;
  if (e.key !== "/" || e.ctrlKey || e.metaKey || e.altKey || open) return null;
  return isTextEntry(e.target) ? null : "open";
}

/** The row Enter opens: the one stepped to, else a typed query's first match, else none. */
export function enterRow<T>(options: readonly T[], active: number, typed: boolean): T | undefined {
  if (active >= 0) return options[active];
  return typed ? options[0] : undefined;
}
