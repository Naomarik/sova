/**
 * One chat's word lookup (§app.session-list/archive-compression "Search index"): the encoding of
 * `<state root>/search-index/<chat id>.idx`, and the tokenizer both its builder and its queries use.
 *
 * What it holds: no conversation text. For each user or assistant message of the chat's conversation file
 * (the messages the Overseer's search reads, server/overseer-roundup.ts searchFile) the line's byte offset and
 * length in the file as it was, who wrote it, when, and its entry id; and for each distinct token of the
 * messages' lowercased text, the ordinals of the messages that hold it.
 *
 * A token is a maximal run of [a-z0-9_.-] or any character at or above U+0080, in the message's lowercased
 * text. Every occurrence of a word made only of those characters lies inside one token, so "every message
 * whose text contains the word" is exactly the union of the postings of the tokens that contain it. A word
 * with any other character (`/`, `+`, `:`, quotes…) takes the tokens of its parts as candidates and is
 * verified against the message's own text (server/search-index/index.ts).
 *
 * The file: one JSON header line (IndexHeader), then the body, zstd-compressed:
 *   varint tokenCount, then each token as varint byteLength + UTF-8 bytes (sorted, distinct)
 *   varint msgCount, then each message: varint offsetDelta (from the previous message's offset), varint length,
 *     byte who (0 user, 1 assistant), float64 at, varint idLength + 1 (0: no id) + UTF-8 bytes
 *   for each token in order: varint count, then count varint deltas of ascending message ordinals
 */
import { zstdCompressSync, zstdDecompressSync } from "node:zlib";

/** Bumped when the tokenizer, the scope of what is indexed or the layout changes: an index of another version
    reads as absent, so the retry pass makes it again. */
export const INDEX_VERSION = 1;

/** What the index was built from: the conversation file as read (its size and sha256 over every byte), and its
    mtime when it was a plain file (0 when built from a compressed copy). */
export interface IndexStamp {
  size: number;
  mtimeMs: number;
  sha256: string;
}

export interface IndexHeader extends IndexStamp {
  v: number;
  id: string;
  /** The conversation file it was built from (the row's path then): `homes:<path below the Chats folder>`, or
      absolute outside it (server/search-index/index.ts storedPath). */
  path: string;
  builtAt: number;
  /** Built from the compressed copy (the one-time catch-up), not the plain file. */
  fromCompressed?: boolean;
  /** Made from a compressed home: that archive's sha256 ("unchecked" when it had none recorded). */
  fromArchive?: string;
  msgs: number;
  tokens: number;
}

export interface IndexedMessage {
  offset: number;
  length: number;
  who: "user" | "assistant";
  at: number;
  id: string | null;
}

/** A decoded index, ready to query. */
export interface ChatIndex {
  header: IndexHeader;
  tokens: string[];
  msgs: IndexedMessage[];
  /** The ascending message ordinals of tokens[i]: post[postStart[i]] up to post[postStart[i + 1]] (one flat array
      per chat, never one per token). */
  post: Uint32Array;
  postStart: Uint32Array;
}

/** Whether a UTF-16 code unit belongs to a token (lowercased text). */
export const isTokenChar = (c: number): boolean => (c >= 97 && c <= 122) || (c >= 48 && c <= 57) || c === 95 || c === 45 || c === 46 || c >= 128;

/** The distinct tokens of a lowercased text. */
export function tokensOf(lower: string, into: Set<string> = new Set()): Set<string> {
  let start = -1;
  for (let i = 0; i <= lower.length; i++) {
    const tok = i < lower.length && isTokenChar(lower.charCodeAt(i));
    if (tok) {
      if (start < 0) start = i;
    } else if (start >= 0) {
      into.add(lower.slice(start, i));
      start = -1;
    }
  }
  return into;
}

/** Whether a (lowercased) word is answered from the index alone: every character a token character. */
export function exactWord(word: string): boolean {
  if (!word) return false;
  for (let i = 0; i < word.length; i++) if (!isTokenChar(word.charCodeAt(i))) return false;
  return true;
}

/**
 * What a word with other characters than token ones asks of the tokens around it. Its runs of token characters,
 * in order, between the other characters: the first (when the word starts with one) ends a token, the last (when
 * it ends with one) starts a token, and every run between two other characters is a whole token. A message holds
 * the word only if it holds a token for each; it is then checked against its text.
 */
export function wordShape(word: string): { part: string; at: "suffix" | "prefix" | "whole" | "inside" }[] {
  const runs: { part: string; from: number; to: number }[] = [];
  let start = -1;
  for (let i = 0; i <= word.length; i++) {
    const tok = i < word.length && isTokenChar(word.charCodeAt(i));
    if (tok) {
      if (start < 0) start = i;
    } else if (start >= 0) {
      runs.push({ part: word.slice(start, i), from: start, to: i });
      start = -1;
    }
  }
  return runs.map((r) => {
    const opensWord = r.from === 0;
    const closesWord = r.to === word.length;
    // Both ends inside the word: a whole token. Only one end at a separator: that end is the token's end.
    const at = opensWord && closesWord ? "inside" : opensWord ? "suffix" : closesWord ? "prefix" : "whole";
    return { part: r.part, at };
  });
}

// ---- bytes ------------------------------------------------------------------------------------------

class Writer {
  private buf = Buffer.alloc(64 * 1024);
  len = 0;
  private room(n: number): void {
    if (this.len + n <= this.buf.length) return;
    let size = this.buf.length * 2;
    while (size < this.len + n) size *= 2;
    const next = Buffer.alloc(size);
    this.buf.copy(next, 0, 0, this.len);
    this.buf = next;
  }
  /** A non-negative integer up to 2^53, seven bits a byte. */
  varint(n: number): void {
    this.room(8);
    while (n >= 0x80) {
      this.buf[this.len++] = (n % 0x80) | 0x80;
      n = Math.floor(n / 0x80);
    }
    this.buf[this.len++] = n;
  }
  byte(n: number): void {
    this.room(1);
    this.buf[this.len++] = n;
  }
  f64(n: number): void {
    this.room(8);
    this.buf.writeDoubleLE(n, this.len);
    this.len += 8;
  }
  bytes(b: Buffer): void {
    this.room(b.length);
    b.copy(this.buf, this.len);
    this.len += b.length;
  }
  done(): Buffer {
    return this.buf.subarray(0, this.len);
  }
}

class Reader {
  pos = 0;
  constructor(private readonly buf: Buffer) {}
  varint(): number {
    let n = 0;
    let mul = 1;
    for (;;) {
      if (this.pos >= this.buf.length) throw new Error("the index ends early");
      const b = this.buf[this.pos++]!;
      n += (b & 0x7f) * mul;
      if (b < 0x80) return n;
      mul *= 0x80;
      if (mul > 2 ** 56) throw new Error("a number in the index is too long");
    }
  }
  byte(): number {
    if (this.pos >= this.buf.length) throw new Error("the index ends early");
    return this.buf[this.pos++]!;
  }
  f64(): number {
    if (this.pos + 8 > this.buf.length) throw new Error("the index ends early");
    const v = this.buf.readDoubleLE(this.pos);
    this.pos += 8;
    return v;
  }
  str(n: number): string {
    if (this.pos + n > this.buf.length) throw new Error("the index ends early");
    const s = this.buf.toString("utf8", this.pos, this.pos + n);
    this.pos += n;
    return s;
  }
}

/** The file's bytes for one chat's messages and postings (`postings`: token → ascending ordinals). */
export function encodeIndex(header: Omit<IndexHeader, "v" | "msgs" | "tokens">, msgs: readonly IndexedMessage[], postings: ReadonlyMap<string, readonly number[]>): Buffer {
  const tokens = [...postings.keys()].sort();
  const w = new Writer();
  w.varint(tokens.length);
  for (const t of tokens) {
    const b = Buffer.from(t, "utf8");
    w.varint(b.length);
    w.bytes(b);
  }
  w.varint(msgs.length);
  let prev = 0;
  for (const m of msgs) {
    w.varint(m.offset - prev);
    prev = m.offset;
    w.varint(m.length);
    w.byte(m.who === "user" ? 0 : 1);
    w.f64(m.at);
    if (m.id === null) w.varint(0);
    else {
      const b = Buffer.from(m.id, "utf8");
      w.varint(b.length + 1);
      w.bytes(b);
    }
  }
  for (const t of tokens) {
    const list = postings.get(t)!;
    w.varint(list.length);
    let last = 0;
    for (const m of list) {
      w.varint(m - last);
      last = m;
    }
  }
  const full: IndexHeader = { v: INDEX_VERSION, ...header, msgs: msgs.length, tokens: tokens.length };
  return Buffer.concat([Buffer.from(JSON.stringify(full) + "\n", "utf8"), zstdCompressSync(w.done())]);
}

/** The header alone (no body decoded), or null for a file that isn't an index of this version. */
export function decodeHeader(file: Buffer): IndexHeader | null {
  const nl = file.indexOf(0x0a);
  if (nl < 0) return null;
  try {
    const h = JSON.parse(file.toString("utf8", 0, nl)) as IndexHeader;
    if (!h || h.v !== INDEX_VERSION || typeof h.id !== "string" || typeof h.path !== "string" || typeof h.size !== "number" || typeof h.mtimeMs !== "number" || typeof h.sha256 !== "string") return null;
    return h;
  } catch {
    return null;
  }
}

/** A whole index file, decoded; null when it isn't an index of this version. Throws on a damaged body. */
export function decodeIndex(file: Buffer): ChatIndex | null {
  const header = decodeHeader(file);
  if (!header) return null;
  const r = new Reader(zstdDecompressSync(file.subarray(file.indexOf(0x0a) + 1)));
  const tokens: string[] = new Array(r.varint());
  for (let i = 0; i < tokens.length; i++) tokens[i] = r.str(r.varint());
  const msgs: IndexedMessage[] = new Array(r.varint());
  let prev = 0;
  for (let i = 0; i < msgs.length; i++) {
    const offset = prev + r.varint();
    prev = offset;
    const length = r.varint();
    const who = r.byte() === 0 ? "user" : "assistant";
    const at = r.f64();
    const idLen = r.varint();
    msgs[i] = { offset, length, who, at, id: idLen === 0 ? null : r.str(idLen - 1) };
  }
  const postStart = new Uint32Array(tokens.length + 1);
  let post = new Uint32Array(Math.max(16, tokens.length * 2));
  let n = 0;
  for (let i = 0; i < tokens.length; i++) {
    postStart[i] = n;
    const count = r.varint();
    if (n + count > post.length) {
      const next = new Uint32Array(Math.max(n + count, post.length * 2));
      next.set(post.subarray(0, n));
      post = next;
    }
    let last = 0;
    for (let k = 0; k < count; k++) {
      last += r.varint();
      if (last >= msgs.length) throw new Error("a posting names a message the index doesn't hold");
      post[n++] = last;
    }
  }
  postStart[tokens.length] = n;
  if (header.msgs !== msgs.length || header.tokens !== tokens.length) throw new Error("the index's header doesn't match its body");
  return { header, tokens, msgs, post: post.slice(0, n), postStart };
}
