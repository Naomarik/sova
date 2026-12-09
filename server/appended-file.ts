/**
 * One file read as append-only lines, for the readers the session pane polls every 3 s over files that can
 * be megabytes (§app.subagents-pane/context-tab-skills-read "Live"): a worker's own transcript and a team
 * member's inbox. A read keeps how many bytes it folded, plus a checksum of the file's first and last kept
 * bytes — PiFileFold's rule (server/harness/pi/reader.ts, `appendLines`) — and the next read opens the file,
 * checks device, inode, size and both sums, and hands back only the lines appended since. A replaced inode, a
 * shorter file or a changed sum starts over from byte 0, which the caller does by answering `onReset`.
 *
 * Only newline-ended lines are folded: an unterminated last line comes back as `tail`, so a caller can
 * answer exactly as a whole read would this once; it is read again from its first byte the next time.
 *
 * Reads on one instance are serialized: two callers that share a kept fold (the pane's insight poll and the
 * Inbox tab's route, say) never fold the same bytes twice.
 */
import { createHash } from "node:crypto";
import { type FileHandle, open } from "node:fs/promises";
import { appendLines, type AppendLinesOpts } from "./harness/pi/reader";

/** How much of a kept prefix's start and end are compared, as PiFileFold does. */
const CHECK_BYTES = 4096;
const checksum = (bytes: Buffer): string => createHash("sha1").update(bytes).digest("base64");

/** Content bytes handed to callers since the server started (complete lines and tails, never the two
    checksum windows): tests read it to see a read take only what was appended. */
let totalBytes = 0;
export const appendedBytesRead = (): number => totalBytes;
/** Files opened since the server started: a reader with an unchanged stat must not open one at all. */
let totalOpens = 0;
export const appendedFileOpens = (): number => totalOpens;

export interface AppendedRead {
  /** Complete lines handed to `onLine` this read (a blank line is skipped, as appendLines skips it). */
  lines: number;
  /** Content bytes this read took: the complete lines, their newlines, and the torn tail. */
  bytes: number;
  /** The unterminated last line, "" when the file ends with a newline. Not folded: the next read starts at
      its first byte. */
  tail: string;
  /** True when the file was read from byte 0: the first read, a new inode, a shorter file or a changed sum. */
  reset: boolean;
}

export class AppendedFile {
  private dev = 0;
  private ino = 0;
  private offset = 0;
  private head = { length: 0, sum: "" };
  private tail = { length: 0, sum: "" };
  /** One read at a time: a queued read runs after the one before it, on the same kept fold. */
  private queue: Promise<unknown> = Promise.resolve();

  /**
   * Reads `path`: `onReset` when the kept prefix can no longer be used, then `onLine` for each appended
   * complete line, and the torn last line as `tail`. Never throws for a torn line; an unreadable file
   * throws (and leaves no kept prefix), as a plain read would.
   */
  read(path: string, onLine: (line: string) => void, opts: AppendLinesOpts & { onReset?: () => void } = {}): Promise<AppendedRead> {
    const run = this.queue.then(() => this.readNow(path, onLine, opts));
    this.queue = run.catch(() => undefined);
    return run;
  }

  private async readNow(path: string, onLine: (line: string) => void, opts: AppendLinesOpts & { onReset?: () => void }): Promise<AppendedRead> {
    totalOpens++;
    let fh: FileHandle;
    try {
      fh = await open(path, "r");
    } catch (err) {
      this.reset();
      throw err;
    }
    try {
      return await this.readOn(fh, onLine, opts);
    } catch (err) {
      // A read that throws keeps nothing: the next one starts from byte 0, as PiFileFold's catch does.
      this.reset();
      throw err;
    } finally {
      await fh.close();
    }
  }

  private reset(): void {
    this.offset = 0;
    this.head = { length: 0, sum: "" };
    this.tail = { length: 0, sum: "" };
  }

  private async slice(fh: FileHandle, at: number, length: number): Promise<Buffer> {
    const b = Buffer.alloc(length);
    let got = 0;
    while (got < length) {
      const { bytesRead } = await fh.read(b, got, length - got, at + got);
      if (bytesRead <= 0) break;
      got += bytesRead;
    }
    return b.subarray(0, got);
  }

  /** The folded prefix's last bytes when the file still holds that prefix, else null. */
  private async keptTail(fh: FileHandle, dev: number, ino: number, size: number): Promise<Buffer | null> {
    if (dev !== this.dev || ino !== this.ino || size < this.offset) return null;
    if (checksum(await this.slice(fh, 0, this.head.length)) !== this.head.sum) return null;
    const recent = await this.slice(fh, this.offset - this.tail.length, this.tail.length);
    return checksum(recent) === this.tail.sum ? recent : null;
  }

  private async readOn(fh: FileHandle, onLine: (line: string) => void, opts: AppendLinesOpts & { onReset?: () => void }): Promise<AppendedRead> {
    const { dev, ino, size } = await fh.stat();
    const recent = this.offset > 0 ? await this.keptTail(fh, dev, ino, size) : null;
    const reset = recent === null;
    let last = recent ?? Buffer.alloc(0);
    if (reset) {
      this.reset();
      this.dev = dev;
      this.ino = ino;
      opts.onReset?.();
    }
    const from = this.offset;
    let lines = 0;
    let bytes = 0;
    this.offset = await appendLines(
      fh,
      from,
      size,
      (line) => {
        lines++;
        bytes += Buffer.byteLength(line) + 1;
        onLine(line);
      },
      (chunk) => {
        if (this.head.length === 0) {
          const length = Math.min(chunk.length, CHECK_BYTES);
          this.head = { length, sum: checksum(chunk.subarray(0, length)) };
        }
        // A copy: `chunk` is the reader's buffer, and both windows must be the bytes the lines came from.
        last = chunk.length >= CHECK_BYTES ? Buffer.from(chunk.subarray(chunk.length - CHECK_BYTES)) : Buffer.concat([last, chunk]).subarray(-CHECK_BYTES);
      },
      opts,
    );
    if (this.offset > from) this.tail = { length: last.length, sum: checksum(last) };
    const rest = this.offset < size ? await this.slice(fh, this.offset, size - this.offset) : Buffer.alloc(0);
    const tail = rest.toString("utf8");
    bytes += rest.length;
    totalBytes += bytes;
    return { lines, bytes, tail, reset };
  }
}
