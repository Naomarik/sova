// The command palette's opening (§app.command-palette/opening): Ctrl/⌘+K anywhere (the key table's
// `palette.open` row, bound in App), a chat composer's "+", which opens it on that composer's own
// chat at the Actions tab, and the rename key (`session.rename`, commands/app-keys), which opens it
// straight on its title field for that chat. The palette itself is a file of its own the browser fetches on first use;
// this tiny module is what its openers set, so nothing that opens it imports the palette's code.

import { createSignal } from "solid-js";
import type { SessionSummary } from "../../shared/protocol";
import type { PaletteTab } from "../lib/palette";
import type { TabId } from "../lib/pane-tabs";
import type { ArchiveStart } from "../lib/session-actions";

/** What App's shell does for both the command palette and the app keys (commands/app-keys), as one object, so a row
    and its key do exactly what the same act does elsewhere. */
export interface ShellHost {
  /** 768px and up, where the sessions pane collapses. */
  unfolded(): boolean;
  /** Session details on that chat: closed when open on it, else open on its last tab. */
  toggleDetails(path: string): void;
  /** Session details on that chat at `tab`, opening the chat first when it isn't on screen. */
  detailsAt(path: string, tab: TabId): void;
  /** The New Session dialog; `cwd`: set to that folder; `text`: what the new chat's message box starts with. */
  startNewSession(opts?: { cwd?: string; text?: string }): void;
  /** App's optimistic archive: the palette's Archive and the archive key are the sidebar's drop on Archive, with Undo
      (lib/session-actions). */
  archiveStart: ArchiveStart;
}

/** What the palette reads from the app shell besides: App's own lists and doors. */
export interface PaletteHost extends ShellHost {
  /** The sidebar's sessions, in its order. */
  sessions(): readonly SessionSummary[] | undefined;
  /** The chat on screen (a workspace's focused pane), or null. */
  current(): string | null;
  /** The installed extensions, each a page of its own (`#/ext/<id>`). */
  extensions(): readonly { id: string; title: string }[];
  /** Re-read the sessions list (a rename landed). */
  refresh(): void;
  /** The `?` sheet. */
  showShortcuts(): void;
}

export interface PaletteRequest {
  /** The chat its chat actions act on: a "+"'s own composer's; null: the chat on screen (the focused pane). */
  path: string | null;
  /** What `Esc` and the scrim give focus back to: the "+" it was opened from, or what had focus at Ctrl/⌘+K. */
  trigger: HTMLElement | null;
  /** The tab it opens at. */
  tab: PaletteTab;
  /** Open on this session's title field instead of the list (the rename key); Esc there closes it. */
  rename?: string;
}

const [request, setRequest] = createSignal<PaletteRequest | null>(null);

/** The palette's opening now, or null while it's closed. */
export const paletteRequest = request;

/** Opens it; `path` and `trigger` as PaletteRequest says, at `tab` (All by default). */
export const openPalette = (opts: { path?: string | null; trigger?: HTMLElement | null; tab?: PaletteTab; rename?: string } = {}): void => {
  setRequest({ path: opts.path ?? null, trigger: opts.trigger ?? null, tab: opts.tab ?? "all", ...(opts.rename ? { rename: opts.rename } : {}) });
};

/** Opens it from a composer's `plus`, on that composer's chat, at the Actions tab. */
export const openPaletteFrom = (path: string, trigger: HTMLElement): void => openPalette({ path, trigger, tab: "actions" });

export const closePalette = (): void => {
  setRequest(null);
};

/** The open palette's own closing (its Esc's: focus goes back where it was), while one is drawn. */
let dismiss: (() => void) | null = null;

/** The palette registers how it closes, as Esc closes it; returns the unregister. */
export const onPaletteDismiss = (fn: () => void): (() => void) => {
  dismiss = fn;
  return () => {
    if (dismiss === fn) dismiss = null;
  };
};

/** Ctrl/⌘+K: open on the chat on screen, focus going back to what had it; pressed again, closed as Esc closes it (focus
    back where it was). */
export const togglePalette = (focused: Element | null = typeof document === "undefined" ? null : document.activeElement): void => {
  if (request()) (dismiss ?? closePalette)();
  else openPalette({ trigger: typeof HTMLElement !== "undefined" && focused instanceof HTMLElement ? focused : null });
};

/** A phone, where focusing a field raises the keyboard: a coarse pointer, or a window under 768px. */
export const isPhone = (): boolean =>
  typeof window !== "undefined" && ((window.matchMedia?.("(pointer: coarse)").matches ?? false) || window.innerWidth < 768);
