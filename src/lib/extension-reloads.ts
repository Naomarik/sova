/**
 * What a page does when an extension in Development mode is reloaded (by its chat's reload tool, or Reload Extension).
 * Each place on Sova's screens listens here and asks that extension again; its misses and mute start over.
 *
 * News comes two ways: every window reads each such extension's `rev` with the extension list it polls anyway, and the
 * extension's own page, or its tab in the session pane, waits on GET /api/extensions/:id/rev (followReloads). Whichever is first tells; the other is
 * then no news. With nothing in Development mode neither happens.
 */
import { untrack } from "solid-js";
import type { ExtensionInfo } from "../../shared/protocol";

const listeners = new Set<(id: string) => void>();
/** The last reload this page has heard of, per extension. */
const seen = new Map<string, number>();
/** This page has read the list once: an extension in Development mode since then may have been reloaded meanwhile. */
let started = false;

/** Call `fn` with the id of each extension that was reloaded; returns the unsubscribe. */
export function onExtensionReloaded(fn: (id: string) => void): () => void {
  listeners.add(fn);
  return () => void listeners.delete(fn);
}

/** The extension's `rev` as just read: the first in the page's first list is where it starts, any later one is a reload. An answer that was on
    its way since before a reload carries an earlier one, and is no news. */
export function noteExtensionRev(id: string, rev: number): void {
  const was = seen.get(id);
  if (was !== undefined && rev <= was) return;
  seen.set(id, rev);
  if (was !== undefined || started) untrack(() => {
      for (const fn of [...listeners]) fn(id);
    });
}

/** How often the extension list is read while one is in Development mode, so every window hears of a reload soon. */
export const DEV_LIST_POLL_MS = 3000;

/** The list as just read: each reload in it is told. True while any extension is in Development mode. */
export function noteExtensionList(list: readonly ExtensionInfo[] | undefined): boolean {
  const on = (list ?? []).filter((e) => e.dev);
  const ids = new Set(on.map((e) => e.id));
  if (list) for (const id of [...seen.keys()]) if (!ids.has(id)) seen.delete(id);
  for (const e of on) noteExtensionRev(e.id, e.dev!.rev);
  if (list) started = true;
  return on.length > 0;
}
