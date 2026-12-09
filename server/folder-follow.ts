// A folder followed by a file watch that comes back by itself: a watch that errors or can't be set (the folder
// missing) is tried again every REARM_MS, and once it stands again its owner is told as for an event with no name, so
// what changed while nothing watched is looked at then. A folder deleted or moved away raises no error (Node and Bun
// tell only an event naming the folder itself, then nothing more): such an event, or one with no name, checks that
// the folder is still the one watched, and a watch on a folder gone or replaced is lost the same way. Nothing polls
// while the watch stands. Node built-ins only.
import { type FSWatcher, mkdirSync, statSync, watch } from "node:fs";
import { basename } from "node:path";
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
  const self = basename(dir);
  const inoNow = (): number | null => {
    try {
      return statSync(dir).ino;
    } catch {
      return null;
    }
  };
  /** The watch can't hear this folder any more: dropped, and set again (at once when a folder is there again). */
  const lost = (cur: FSWatcher): void => {
    cur.close();
    if (w !== cur) return;
    w = null;
    if (opts.make || inoNow() !== null) arm(true);
    else later();
  };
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
      const at = statSync(dir).ino;
      const cur = watch(dir, { persistent: false }, (_e, name) => {
        const n = name === null ? null : String(name);
        if ((n === null || n === self) && w === cur && inoNow() !== at) return lost(cur);
        onEvent(n);
      });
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
