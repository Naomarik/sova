/**
 * Reading a chat's conversation for its word lookup (server/search-index/index.ts): the lines of its file as
 * bytes, from the plain file, from its `<file>.gz` (an older compressed chat) or from its member of the
 * `<id>.tar.gz` (a compressed chat with a home), always streamed in memory. Nothing is written anywhere: never the
 * private unpacked copy server/archive-compress/read.ts makes for the transcript reads.
 */
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { open } from "node:fs/promises";
import { pipeline } from "node:stream/promises";
import { createGunzip } from "node:zlib";
import { readTarGz, type TarEntry } from "../archive-compress/tar";

/** Where a conversation's bytes come from. */
export type Source =
  | { kind: "plain"; path: string }
  | { kind: "gz"; gz: string }
  | { kind: "tar"; archive: string; member: string };

/** A read stopped on purpose (every wanted line read), or by the caller's deadline. */
class Stop extends Error {}
export class Deadline extends Error {}
/** The conversation doesn't read as the index recorded it: a member missing or of another size, a line not where it was. */
export class SourceMismatch extends Error {}

const CHUNK = 1024 * 1024;

/**
 * Splits a byte stream into lines (without their newline), each with its first byte's offset, and hashes every
 * byte in the same pass. A line that spans chunks is joined once, from its parts.
 */
export class LineSplitter {
  readonly hash = createHash("sha256");
  size = 0;
  private parts: Buffer[] = [];
  private partStart = 0;
  constructor(private readonly onLine: (line: Buffer, offset: number) => void) {}
  feed(chunk: Buffer): void {
    this.hash.update(chunk);
    const base = this.size;
    this.size += chunk.length;
    let from = 0;
    for (;;) {
      const nl = chunk.indexOf(0x0a, from);
      if (nl < 0) break;
      if (this.parts.length) {
        this.parts.push(chunk.subarray(from, nl));
        this.onLine(Buffer.concat(this.parts), this.partStart);
        this.parts = [];
      } else this.onLine(chunk.subarray(from, nl), base + from);
      from = nl + 1;
    }
    if (from < chunk.length) {
      if (!this.parts.length) this.partStart = base + from;
      this.parts.push(Buffer.from(chunk.subarray(from)));
    }
  }
  /** The last line, when the file doesn't end with a newline. */
  end(): void {
    if (this.parts.length) this.onLine(Buffer.concat(this.parts), this.partStart);
    this.parts = [];
  }
}

/**
 * Streams every byte of a source to `onChunk` (in memory). For a tar member, `onMemberStart` gets the member's
 * header and `onArchive` the compressed bytes (to check the archive's sha256 in the same pass). Resolves false
 * when the tar has no such member. `onChunk` may throw Stop to end the read early.
 */
async function stream(source: Source, onChunk: (c: Buffer) => void, hooks: { onArchive?: (c: Buffer) => void; onMemberStart?: (e: TarEntry) => void } = {}): Promise<boolean> {
  if (source.kind === "plain") {
    const fh = await open(source.path, "r");
    try {
      const buf = Buffer.alloc(CHUNK);
      for (let pos = 0; ; ) {
        const { bytesRead } = await fh.read(buf, 0, buf.length, pos);
        if (bytesRead <= 0) return true;
        pos += bytesRead;
        onChunk(buf.subarray(0, bytesRead));
      }
    } finally {
      await fh.close();
    }
  }
  if (source.kind === "gz") {
    await pipeline(createReadStream(source.gz), createGunzip(), async function* (src: AsyncIterable<Buffer>) {
      for await (const c of src) onChunk(c);
    });
    return true;
  }
  let found = false;
  await readTarGz(source.archive, {
    member: source.member,
    onArchive: hooks.onArchive,
    onStart: (e) => {
      if (e.name !== source.member) return;
      found = true;
      hooks.onMemberStart?.(e);
    },
    onMember: onChunk,
  });
  return found;
}

/** Reads a whole source through `split`, with the hooks `stream` takes. */
export async function readAll(source: Source, split: LineSplitter, hooks: { onArchive?: (c: Buffer) => void; onMemberStart?: (e: TarEntry) => void } = {}): Promise<boolean> {
  const found = await stream(source, (c) => split.feed(c), hooks);
  split.end();
  return found;
}

export interface Span {
  offset: number;
  length: number;
}

/**
 * The bytes of the lines at `spans` (ascending offsets), handed to `onLine(i, bytes)` in order. A plain file is read
 * at each offset; a compressed one is streamed only as far as its last wanted line. `expectSize`: the conversation's size
 * the index recorded (a tar member's header is checked against it). Throws Deadline when `clock()` passes
 * `deadline`, SourceMismatch when the source doesn't hold the lines where the index said.
 */
export async function readSpans(source: Source, spans: readonly Span[], onLine: (i: number, line: Buffer) => void, opts: { deadline: number; clock: () => number; expectSize: number }): Promise<void> {
  if (!spans.length) return;
  if (source.kind === "plain") {
    const fh = await open(source.path, "r");
    try {
      for (let i = 0; i < spans.length; i++) {
        if ((i & 15) === 0 && opts.clock() > opts.deadline) throw new Deadline();
        const s = spans[i]!;
        const buf = Buffer.alloc(s.length);
        let got = 0;
        while (got < s.length) {
          const { bytesRead } = await fh.read(buf, got, s.length - got, s.offset + got);
          if (bytesRead <= 0) throw new SourceMismatch("the conversation is shorter than its index says");
          got += bytesRead;
        }
        onLine(i, buf);
      }
    } finally {
      await fh.close();
    }
    return;
  }
  let next = 0;
  let pos = 0;
  let parts: Buffer[] = [];
  const onChunk = (c: Buffer): void => {
    if (opts.clock() > opts.deadline) throw new Deadline();
    const base = pos;
    pos += c.length;
    while (next < spans.length) {
      const s = spans[next]!;
      const end = s.offset + s.length;
      if (s.offset >= pos) return;
      const from = Math.max(0, s.offset - base);
      const to = Math.min(c.length, end - base);
      parts.push(Buffer.from(c.subarray(from, to)));
      if (end > pos) return;
      onLine(next++, parts.length === 1 ? parts[0]! : Buffer.concat(parts));
      parts = [];
    }
    throw new Stop();
  };
  try {
    const found = await stream(source, onChunk, {
      onMemberStart: (e) => {
        if (e.size !== opts.expectSize) throw new SourceMismatch("the compressed conversation isn't the one indexed");
      },
    });
    if (!found) throw new SourceMismatch("the compressed home doesn't hold the conversation");
  } catch (err) {
    if (err instanceof Stop) return;
    throw err;
  }
  if (next < spans.length) throw new SourceMismatch("the conversation is shorter than its index says");
}
