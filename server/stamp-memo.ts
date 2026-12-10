// Small files and folders read by a stamp (technical note t11): one whose (inode, size, mtime, ctime) is what it was
// when it was last read is not read or parsed again; one stat answers. One changed within SETTLE_MS of the read is not
// kept (a second write in the same clock tick could leave its stamp as it was). Each caller stats the file itself, so
// the stat is counted where it is made (server/idle-readout.ts). Node built-ins only.
import { readFileSync, statSync } from "node:fs";
import { noteRead } from "./idle-readout";

/** What a stamp is made of: a stat taken with `{ bigint: true }`. */
export interface StatTimes {
  ino: bigint;
  size: bigint;
  mtimeNs: bigint;
  ctimeNs: bigint;
}

/** How young a change is when a reading of it is not kept: file times are coarse (a clock tick of a few ms). */
export const SETTLE_MS = 50;

/** A file or folder's stamp: its identity, size and times. */
export const stampOf = (st: StatTimes): string => `${st.ino}:${st.size}:${st.mtimeNs}:${st.ctimeNs}`;

/** When it last changed, in ms: its mtime or ctime, whichever is later. */
export const changedMsOf = (st: StatTimes): number => Number((st.mtimeNs > st.ctimeNs ? st.mtimeNs : st.ctimeNs) / 1_000_000n);

/** Whether a reading made at `now` of what `st` describes may be kept: it changed at least SETTLE_MS before. */
export const settledAt = (st: StatTimes, now = Date.now()): boolean => now - changedMsOf(st) >= SETTLE_MS;

/** A file's (mtime, size), "-" when it can't be stat'ed: a cheaper stamp for a file only this process replaces. */
export function statStamp(file: string): string {
  try {
    const st = statSync(file);
    return `${st.mtimeMs}:${st.size}`;
  } catch {
    return "-";
  }
}

/** Readings by path, each held while its stat's stamp stands. A reading of something changed within SETTLE_MS of it
    is not held. The value held is the one handed out: a caller that changes it copies it first. */
export class SettledReads<T> {
  readonly #held = new Map<string, { stamp: string; value: T }>();
  /** `path`'s value as last read while `st` (taken by the caller just now) has its stamp; else `read()`, held when
      settled once it returns. A `read` that throws leaves nothing held. */
  read(path: string, st: StatTimes, read: () => T): T {
    const stamp = stampOf(st);
    const hit = this.#held.get(path);
    if (hit?.stamp === stamp) return hit.value;
    this.#held.delete(path);
    const value = read();
    if (settledAt(st)) this.#held.set(path, { stamp, value });
    return value;
  }
  /** Forgets `path` (missing, or read some other way). */
  forget(path: string): void {
    this.#held.delete(path);
  }
}

const memo = new SettledReads<unknown>();

/** How many times a file was read and parsed (tests and measurement). */
export let stampedReads = 0;

/** The file's JSON, or undefined when it is missing or not JSON; read again only when its stamp moved. Each caller gets
    its own copy, so nothing a caller changes reaches the next one. */
export function readJsonByStamp(file: string): unknown {
  let st: StatTimes;
  try {
    st = statSync(file, { bigint: true });
  } catch {
    memo.forget(file);
    return undefined;
  }
  const value = memo.read(file, st, () => {
    try {
      const text = readFileSync(file, "utf8");
      stampedReads++;
      noteRead("small state files", text.length);
      return JSON.parse(text) as unknown;
    } catch {
      return undefined;
    }
  });
  return value === undefined ? undefined : structuredClone(value);
}
