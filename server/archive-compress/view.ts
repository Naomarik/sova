/**
 * A read of a compressed chat, seen through its private copy (§app.session-list/archive-compression): while a read
 * request about compressed chat X runs (server/archive-compress/guard.ts), its async context carries X's view, and
 * the two shared resolvers consult it, so the request runs unchanged against the copy:
 *   - paths.ts (resolveSessionPath / sessionPathShape) accepts the copy's conversation files as session files;
 *   - chat-homes/root.ts takes the copy's folder as X's home (chatHome, homeSessionsDir, homeIdOfPath,
 *     isHomeSessionFile, homeOfSessionFile, hasHome), for a chat with a home.
 * Nothing outside that request's context sees it. Dependency-free on purpose: those two modules import it.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import { sep } from "node:path";

export interface CompressedView {
  /** The chat's id. */
  id: string;
  /** A chat with a home: its home as it was, and the copy of it read in its place. */
  home?: { original: string; copy: string };
  /** Every file of the chat read through: its place as it was → its copy. */
  files: ReadonlyMap<string, string>;
  /** The copy of the chat's own conversation: what the shared lookups by its id answer inside its view. */
  conversation: string;
  /** False once its request has ended: a timer, watcher or memoized promise first made inside the request keeps
      the context, but finds no view in it after that (endView). */
  active?: boolean;
}

const als = new AsyncLocalStorage<CompressedView>();

/** Runs `fn` with `view` as its context's compressed view. */
export const withView = <T>(view: CompressedView, fn: () => T): T => {
  view.active = true;
  return als.run(view, fn);
};

/** Ends a view: nothing that kept its context sees it any more. */
export const endView = (view: CompressedView): void => void (view.active = false);

/** Runs `fn` outside any view (a long-lived timer or singleton made during a read). */
export const outsideView = <T>(fn: () => T): T => als.exit(fn);

const live = (): CompressedView | undefined => {
  const v = als.getStore();
  return v?.active ? v : undefined;
};

/** The view of the request running now, if any. Cheap: no I/O. */
export const currentView = (): CompressedView | undefined => live();

/** The copy of `id`'s conversation while a read of it runs, else undefined (sessions-index, session-prompt). */
export function viewConversation(id: string): string | undefined {
  const v = live();
  return v && v.id === id ? v.conversation : undefined;
}

/** The copy of `id`'s home while a read of it runs, else undefined. */
export function viewHome(id: string): string | undefined {
  const v = live();
  return v && v.id === id ? v.home?.copy : undefined;
}

/** `p`'s parts below the viewed home's copy (`[id, ...rest]`, as below the homes root), or null. */
export function belowViewHome(p: string): string[] | null {
  const v = live();
  const copy = v?.home?.copy;
  if (!copy || !p.startsWith(copy + sep)) return null;
  return [v.id, ...p.slice(copy.length + 1).split(sep)];
}

/** True when `p` is one of the viewed chat's conversation copies (a session file for the request). */
export function isViewedFile(p: string): boolean {
  const v = live();
  if (!v) return false;
  for (const c of v.files.values()) if (c === p) return true;
  const parts = belowViewHome(p);
  return !!parts && parts.length === 3 && parts[1] === "sessions" && p.endsWith(".jsonl");
}
