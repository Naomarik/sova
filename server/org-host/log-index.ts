// A line index of the transition log's segment files, so a read parses only the lines it wants instead of the
// whole log (one org's log runs to ~200 MB). Per file it keeps, per newline-ended line, where the line is and the
// few fields a read filters on (at, session, project, event, feed); a read takes the matching lines from disk and
// parses them again, so every caller gets fresh rows, exactly as a read of the whole file would give them.
//
// A file's index stands while its (inode, size, mtime) does. A file that grew in place (the open month taking
// appends) is indexed from where the index ends; one that shrank, was replaced or changed under the indexed bytes
// is indexed again from its start. The bytes after the last newline (a line being written, or a torn one) are
// never indexed: each read reads them again.
//
// Memory: 33 bytes per indexed line in typed arrays (up to twice that while an array grows) plus each file's
// distinct strings, at most `logIndexLimit.lines` (1M, ~33 MB) lines over all files, the least recently read
// files dropped first; a single file larger than that stays indexed alone.
//
// A same-size rewrite in place within one mtime tick goes unnoticed: the log is only appended to, and an import
// adds files of its own.
import { fstatSync, readSync } from "node:fs";

/** The most lines indexed over all files (a test lowers it). */
export const logIndexLimit = { lines: 1_000_000 };

/** How many bytes before the indexed end are kept to notice a rewrite under them. */
const GUARD = 64;
const CHUNK = 8 * 1024 * 1024;
/** Lines closer than this are read in one go. */
const GAP = 16 * 1024;
/** The string id of a line without that field. */
export const NONE = 0xffffffff;

/** What a read filters on, per line. */
export interface LineKeys {
  /** `+row.at` (so the read's `<`/`>` compare as they do on the row). */
  at: number;
  /** `row.session ?? ""` when a string, else no session a filter can name. */
  session: string | null;
  project: string | null;
  event: string | null;
  quiet: boolean;
}

class Strings {
  readonly list: string[] = [];
  private readonly ids = new Map<string, number>();
  id(s: string | null): number {
    if (s == null) return NONE;
    let i = this.ids.get(s);
    if (i === undefined) {
      i = this.list.length;
      this.list.push(s);
      this.ids.set(s, i);
    }
    return i;
  }
  has(s: string): number {
    return this.ids.get(s) ?? NONE;
  }
}

export class FileIndex {
  ino = 0;
  size = 0;
  mtimeMs = 0;
  /** Bytes indexed: up to and including the last newline seen. */
  end = 0;
  /** Lines indexed (blank and broken ones included), for a problem's line number. */
  lines = 0;
  /** The indexed bytes just before `end`, and the file's first bytes: a rewrite in place changes one or the other. */
  guard: Buffer = Buffer.alloc(0);
  head: Buffer = Buffer.alloc(0);
  /** Line numbers (1-based) of indexed lines that are not JSON. */
  problems: number[] = [];
  n = 0;
  off = new Float64Array(0);
  len = new Uint32Array(0);
  at = new Float64Array(0);
  ses = new Uint32Array(0);
  proj = new Uint32Array(0);
  ev = new Uint32Array(0);
  quiet = new Uint8Array(0);
  readonly strings = new Strings();

  private grow(): void {
    const cap = Math.max(1024, this.off.length * 2);
    const g = <T extends Float64Array | Uint32Array | Uint8Array>(a: T, make: (n: number) => T): T => {
      const b = make(cap);
      b.set(a);
      return b;
    };
    this.off = g(this.off, (n) => new Float64Array(n));
    this.len = g(this.len, (n) => new Uint32Array(n));
    this.at = g(this.at, (n) => new Float64Array(n));
    this.ses = g(this.ses, (n) => new Uint32Array(n));
    this.proj = g(this.proj, (n) => new Uint32Array(n));
    this.ev = g(this.ev, (n) => new Uint32Array(n));
    this.quiet = g(this.quiet, (n) => new Uint8Array(n));
  }

  add(off: number, len: number, k: LineKeys): void {
    if (this.n === this.off.length) this.grow();
    const i = this.n++;
    this.off[i] = off;
    this.len[i] = len;
    this.at[i] = k.at;
    this.ses[i] = this.strings.id(k.session);
    this.proj[i] = this.strings.id(k.project);
    this.ev[i] = this.strings.id(k.event);
    this.quiet[i] = k.quiet ? 1 : 0;
  }
}

/** The keys of a parsed row; `null` for a line that is not JSON. */
export function keysOf(line: string): { keys: LineKeys; row: unknown } | null {
  let row: unknown;
  try {
    row = JSON.parse(line);
  } catch {
    return null;
  }
  const r = (row && typeof row === "object" ? row : {}) as Record<string, unknown>;
  const session = r.session ?? "";
  return {
    row,
    keys: {
      at: +(r.at as number),
      session: typeof session === "string" ? session : null,
      project: typeof r.project === "string" ? r.project : null,
      event: typeof r.event === "string" ? r.event : null,
      quiet: r.feed === "quiet",
    },
  };
}

const cache = new Map<string, FileIndex>();

/** For tests: how many lines are indexed, over how many files, and how many bytes the indexer read. */
export const indexStats = { files: 0, lines: 0, bytesRead: 0 };

export function clearLogIndex(): void {
  cache.clear();
  indexStats.files = 0;
  indexStats.lines = 0;
}

function readAt(fd: number, start: number, length: number): Buffer {
  const buf = Buffer.alloc(length);
  let got = 0;
  while (got < length) {
    const n = readSync(fd, buf, got, length - got, start + got);
    if (n <= 0) break;
    got += n;
  }
  indexStats.bytesRead += got;
  return got < length ? buf.subarray(0, got) : buf;
}

/** Index `[ix.end, size)`'s newline-ended lines. */
function extend(ix: FileIndex, fd: number, size: number): void {
  let pos = ix.end;
  while (pos < size) {
    const buf = readAt(fd, pos, Math.min(CHUNK, size - pos));
    if (!buf.length) break;
    let start = 0;
    let nl = buf.indexOf(0x0a, start);
    if (nl < 0 && buf.length === CHUNK && pos + buf.length < size) {
      // one line longer than a chunk: read it whole
      let to = pos + buf.length;
      let found = -1;
      while (to < size && found < 0) {
        const more = readAt(fd, to, Math.min(CHUNK, size - to));
        if (!more.length) break;
        const i = more.indexOf(0x0a);
        found = i >= 0 ? to + i : -1;
        to += more.length;
      }
      if (found < 0) break;
      const line = readAt(fd, pos, found - pos + 1);
      indexLine(ix, pos, line.subarray(0, line.length - 1));
      pos = found + 1;
      continue;
    }
    while (nl >= 0) {
      indexLine(ix, pos + start, buf.subarray(start, nl));
      start = nl + 1;
      nl = buf.indexOf(0x0a, start);
    }
    if (start === 0) break; // no newline left before the end of the file
    pos += start;
    if (buf.length < CHUNK) break;
  }
  ix.end = pos;
  const g = Math.min(GUARD, ix.end);
  ix.guard = g ? readAt(fd, ix.end - g, g) : Buffer.alloc(0);
  if (ix.head.length < GUARD) ix.head = readAt(fd, 0, Math.min(GUARD, ix.end));
}

function indexLine(ix: FileIndex, off: number, bytes: Buffer): void {
  ix.lines++;
  const line = bytes.toString("utf8");
  if (!line.trim()) return;
  const k = keysOf(line);
  if (!k) {
    ix.problems.push(ix.lines);
    return;
  }
  ix.add(off, bytes.length, k.keys);
}

function evict(keep: string): void {
  let total = 0;
  for (const ix of cache.values()) total += ix.n;
  for (const [file, ix] of cache) {
    if (total <= logIndexLimit.lines) break;
    if (file === keep) continue;
    cache.delete(file);
    total -= ix.n;
  }
  indexStats.files = cache.size;
  indexStats.lines = total;
}

/** The file's index, current with its bytes up to the last newline, and the bytes after it (decoded); `fd` is the
    file, open for reading. */
export function indexOf(file: string, fd: number): { ix: FileIndex; tail: string; tailLine: number } {
  const st = fstatSync(fd);
  let ix = cache.get(file);
  if (ix) cache.delete(file); // re-inserted below: the map's order is the reads' order
  // unchanged; or grown (an append) with the indexed bytes' ends as they were. Anything else (shrunk, replaced,
  // touched at the same size: no append) is indexed again.
  const same = ix && ix.ino === st.ino && ix.size === st.size && ix.mtimeMs === st.mtimeMs;
  const grown = ix && ix.ino === st.ino && st.size > ix.size && guardHolds(ix, fd);
  if (ix && !same && !grown) ix = undefined;
  if (!ix) {
    ix = new FileIndex();
    ix.ino = st.ino;
  }
  if (ix.size !== st.size || ix.mtimeMs !== st.mtimeMs || ix.end === 0) extend(ix, fd, st.size);
  ix.size = st.size;
  ix.mtimeMs = st.mtimeMs;
  cache.set(file, ix);
  evict(file);
  const tail = st.size > ix.end ? readAt(fd, ix.end, st.size - ix.end).toString("utf8") : "";
  return { ix, tail, tailLine: ix.lines + 1 };
}

function guardHolds(ix: FileIndex, fd: number): boolean {
  if (ix.head.length && !readAt(fd, 0, ix.head.length).equals(ix.head)) return false;
  return !ix.guard.length || readAt(fd, ix.end - ix.guard.length, ix.guard.length).equals(ix.guard);
}

/** The lines `hit` (indexes into `ix`, ascending) read back, near ones in one read. */
export function linesAt(fd: number, ix: FileIndex, hit: number[]): string[] {
  const out: string[] = [];
  let a = 0;
  while (a < hit.length) {
    const start = ix.off[hit[a]!]!;
    let b = a;
    while (b + 1 < hit.length) {
      const next = hit[b + 1]!;
      const end = ix.off[hit[b]!]! + ix.len[hit[b]!]!;
      if (ix.off[next]! - end > GAP || ix.off[next]! + ix.len[next]! - start > CHUNK) break;
      b++;
    }
    const buf = readAt(fd, start, ix.off[hit[b]!]! + ix.len[hit[b]!]! - start);
    for (let i = a; i <= b; i++) {
      const o = ix.off[hit[i]!]! - start;
      out.push(buf.subarray(o, o + ix.len[hit[i]!]!).toString("utf8"));
    }
    a = b + 1;
  }
  return out;
}
