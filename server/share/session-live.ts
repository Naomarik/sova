import { watch, type FSWatcher } from "node:fs";
import { onDesignChanged } from "../design/store";
import { closeLink, onViewersChanged, openViewerCount, pushView, sweepViewers, viewerCount } from "../session-share-presence";
import { sessionShareView, sourceReadable } from "../session-share-view";
import { getShare, linkByHash, linkState, listShares, type ShareRecord } from "../session-shares";
import { sourceKey, sourceOf } from "./session-routes";
import { isReadable } from "../archive-compress/read";

/**
 * The live side of session shares (§app.session-share/snapshot): open pages get a `view` push when
 * what they show changed, and pages of a link that died are closed.
 *
 * - Follow live: while a live share has an open page, the minting host watches its session file
 *   (TUI-owned sessions too: only the file is read). Appends are debounced by LIVE_DEBOUNCE_MS and
 *   the view is rebuilt from whole entries, then pushed; it never streams a reply as it is written.
 *   A watch starts and stops on the reconcile tick (RECONCILE_MS), so a share with no open page
 *   costs nothing.
 * - Update to now, a mode switch and a title change push the new view at once (pushShareView).
 * - A change to a shared chat's designs (onDesignChanged: a version landing, a removal, a restore),
 *   debounced by LIVE_DEBOUNCE_MS per chat, rebuilds the view of each of its shares with an open
 *   page and pushes it only when its Lookbooks changed: a page being written changes the store many
 *   times a second and never what a share shows (§app.session-share/lookbook).
 * - Every SWEEP_MS, open pages whose link expired or was turned off, or whose share no longer reads
 *   (the file gone or unparseable, the cut no longer in it), close with 4410.
 */

export const LIVE_DEBOUNCE_MS = 1000;
export const RECONCILE_MS = 2000;
export const SWEEP_MS = 30_000;

const watching = new Map<string, { path: string; watcher: FSWatcher; timer: NodeJS.Timeout | null }>();

/** Per share, the newest build started: an older one that finishes later is never sent. */
const builds = new Map<string, number>();
let buildSeq = 0;
/** Per share, the lineage of the last view pushed. */
const pushed = new Map<string, string | undefined>();
/** Per share, the Lookbooks of the last view pushed (JSON), so a design change that changes none sends nothing. */
const pushedLookbooks = new Map<string, string>();

/**
 * Rebuild a share's view (its newest page) and push it to its open pages. The build is bound to
 * the share's source as it was when it started (sourceKey: mode, cut, title, stopped): after the
 * await, a share that narrowed or changed meanwhile (live → snapshot, a new cut, stopped) gets
 * nothing from this build (the change pushes its own), and a build overtaken by a newer one is
 * dropped. Right before sending, every open page whose link no longer reads is closed first.
 * The frame says `reset` whenever its view's lineage differs from the last one pushed, so a reset
 * owed by a build that was overtaken or dropped is carried by the next one that is sent. Every view
 * carries its lineage, and a page replaces a view of another lineage whatever the flag says (the
 * first push after a start knows no earlier one, so it says nothing).
 */
export async function pushShareView(shareId: string, opts: { onlyIfLookbooksChanged?: boolean } = {}): Promise<void> {
  if (!viewerCount(shareId)) return;
  const hit = getShare(shareId);
  if (!hit || hit.share.stoppedAt) return;
  const mine = ++buildSeq;
  builds.set(shareId, mine);
  const key = sourceKey(hit.share);
  const view = await sessionShareView(sourceOf(hit.share)).catch(() => null);
  if (builds.get(shareId) !== mine) return; // a newer build owns the push
  builds.delete(shareId);
  const now = getShare(shareId);
  if (!view || !now || now.share.stoppedAt || sourceKey(now.share) !== key) return;
  const lookbooks = JSON.stringify(view.lookbooks ?? []);
  if (opts.onlyIfLookbooksChanged && pushedLookbooks.get(shareId) === lookbooks) return;
  closeDeadViewers();
  const reset = pushed.has(shareId) && pushed.get(shareId) !== view.lineage;
  pushed.set(shareId, view.lineage);
  pushedLookbooks.set(shareId, lookbooks);
  pushView(shareId, view, reset);
}

function unwatch(shareId: string): void {
  const w = watching.get(shareId);
  if (!w) return;
  if (w.timer) clearTimeout(w.timer);
  w.watcher.close();
  watching.delete(shareId);
}

function watchShare(share: ShareRecord): void {
  const current = watching.get(share.id);
  if (current?.path === share.sessionPath) return;
  unwatch(share.id);
  let watcher: FSWatcher;
  try {
    watcher = watch(share.sessionPath, { persistent: false });
  } catch {
    return; // the file is gone: its pages answer the dead page on their next read
  }
  const entry = { path: share.sessionPath, watcher, timer: null as NodeJS.Timeout | null };
  watcher.on("change", () => {
    if (entry.timer) return;
    entry.timer = setTimeout(() => {
      entry.timer = null;
      void pushShareView(share.id);
    }, LIVE_DEBOUNCE_MS);
    entry.timer.unref();
  });
  watcher.on("error", () => unwatch(share.id));
  watching.set(share.id, entry);
}

/** Watch exactly the live shares that have an open page. */
export function reconcileLiveWatches(): void {
  const want = new Map<string, ShareRecord>();
  for (const s of listShares().shares) if (s.mode === "live" && !s.stoppedAt && viewerCount(s.id) > 0) want.set(s.id, s);
  for (const id of [...watching.keys()]) if (!want.has(id)) unwatch(id);
  for (const s of want.values()) watchShare(s);
}

/** Close the open pages whose link no longer opens (store state only; synchronous). */
function closeDeadViewers(now = Date.now(), unreadable: ReadonlySet<string> = new Set()): number {
  return sweepViewers((key) => {
    const hit = linkByHash(key.hash);
    if (!hit) return { ok: false };
    // A session file that is gone, or a cut no longer in it, answers the dead page: its pages close.
    if (unreadable.has(hit.share.id) || !isReadable(hit.share.sessionPath)) return { ok: false };
    const state = linkState(hit.link, hit.share, now);
    return state === "live" ? { ok: true } : state === "expired" ? { ok: false, why: "expired" } : { ok: false };
  });
}

/** Close the open pages of every link that no longer opens, and of every share whose source no
    longer reads (its file unparseable, its cut gone): the same dead page its API answers. */
export async function sweepSessionViewers(now = Date.now()): Promise<number> {
  const unreadable = new Set<string>();
  const shares = listShares().shares.filter((s) => !s.stoppedAt && viewerCount(s.id) > 0);
  await Promise.all(
    shares.map(async (s) => {
      if (!(await sourceReadable(sourceOf(s)).catch(() => false))) unreadable.add(s.id);
    }),
  );
  return closeDeadViewers(now, unreadable);
}

/** Close the open pages of these links now (a revoke or relink). */
export function closeLinks(hashes: readonly string[]): void {
  for (const h of hashes) closeLink(h);
}

/** Per chat, the pending push of its shares after a design change. */
const designTimers = new Map<string, NodeJS.Timeout>();

/** A chat's designs changed: once LIVE_DEBOUNCE_MS has passed, push each of its open shares whose Lookbooks changed. */
export function designsChanged(sessionId: string): void {
  if (designTimers.has(sessionId)) return;
  const t = setTimeout(() => {
    designTimers.delete(sessionId);
    for (const s of listShares(sessionId).shares) if (!s.stoppedAt && viewerCount(s.id) > 0) void pushShareView(s.id, { onlyIfLookbooksChanged: true }).catch(() => {});
  }, LIVE_DEBOUNCE_MS);
  t.unref();
  designTimers.set(sessionId, t);
}

let timers: NodeJS.Timeout[] = [];
let offDesigns: (() => void) | null = null;
let offViewers: (() => void) | null = null;

/** The reconcile and the sweep run only while a page is open on some share: with none, a live share has nothing to
    watch and no page to close. The first page arms them (and reconciles at once); the last one's close stops them. */
function armTimers(): void {
  const wanted = openViewerCount() > 0;
  if (wanted && !timers.length) {
    timers = [setInterval(reconcileLiveWatches, RECONCILE_MS), setInterval(() => void sweepSessionViewers().catch(() => 0), SWEEP_MS)];
    for (const t of timers) t.unref();
    reconcileLiveWatches();
  } else if (!wanted && timers.length) {
    for (const t of timers) clearInterval(t);
    timers = [];
    reconcileLiveWatches(); // no page left: every watch ends
  }
}

/** Whether the reconcile and sweep timers are armed (tests). */
export const sessionShareTimersArmed = (): boolean => timers.length > 0;

/** Hear design changes (once): whatever serves share sockets in this process calls it. */
export function ensureDesignPushes(): void {
  offDesigns ??= onDesignChanged(designsChanged);
}

export function startSessionShareLive(): void {
  if (offViewers) return;
  offViewers = onViewersChanged(armTimers);
  armTimers();
  ensureDesignPushes();
}

export function stopSessionShareLive(): void {
  offViewers?.();
  offViewers = null;
  for (const t of timers) clearInterval(t);
  timers = [];
  offDesigns?.();
  offDesigns = null;
  for (const t of designTimers.values()) clearTimeout(t);
  designTimers.clear();
  for (const id of [...watching.keys()]) unwatch(id);
}

/** Shares whose file is watched now (tests). */
export const watchedShares = (): string[] => [...watching.keys()];
