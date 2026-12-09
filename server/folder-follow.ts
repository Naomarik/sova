// A folder followed by a file watch that comes back by itself: a watch that errors (the folder deleted, a watch
// lost) or can't be set (the folder missing) is tried again every REARM_MS, and once it stands again its owner is told
// as for an event with no name, so what changed while nothing watched is looked at then. Nothing polls while the
// watch stands. Node built-ins only.
import { type FSWatcher, mkdirSync, watch } from "node:fs";
import { noteTimerWork } from "./idle-readout";

/** How soon a lost or missing watch is tried again. */
export const REARM_MS = 30_000;
let rearmMs = REARM_MS;

const standing = new Set<{ dir: string; fail: () => void }>();

/**
 * Follows `dir`: `onEvent` gets each event's file name (null: the watch can't say which, or it stood again after being
 * lost). `make`: the folder is made first when missing (a state folder Sova owns). Returns the stop.
 */
export function followFolder(dir: string, onEvent: (name: string | null) => void, opts: { make?: boolean } = {}): () => void {
  let w: FSWatcher | null = null;
  let retry: ReturnType<typeof setTimeout> | null = null;
  let stopped = false;
  const later = (): void => {
    if (stopped || retry) return;
    retry = setTimeout(() => {
      retry = null;
      noteTimerWork("folder watch re-arm");
      arm(true);
    }, rearmMs);
    retry.unref?.();
  };
  const arm = (again: boolean): void => {
    if (stopped) return;
    try {
      if (opts.make) mkdirSync(dir, { recursive: true });
      const cur = watch(dir, { persistent: false }, (_e, name) => onEvent(name === null ? null : String(name)));
      cur.on("error", () => {
        cur.close();
        if (w !== cur) return;
        w = null;
        later();
      });
      w = cur;
    } catch {
      later();
      return;
    }
    if (again) onEvent(null);
  };
  const entry = { dir, fail: () => void w?.emit("error", new Error("lost (test)")) };
  standing.add(entry);
  arm(false);
  return () => {
    stopped = true;
    w?.close();
    w = null;
    if (retry) clearTimeout(retry);
    retry = null;
    standing.delete(entry);
  };
}

/** Tests: every standing watch of `dir` errors, as a lost watch does. */
export function failFolderWatchesForTest(dir: string): void {
  for (const e of standing) if (e.dir === dir) e.fail();
}

/** Tests: how soon a lost watch is tried again (null: REARM_MS). */
export function setFolderRearmForTest(ms: number | null): void {
  rearmMs = ms ?? REARM_MS;
}
