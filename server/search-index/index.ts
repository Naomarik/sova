/**
 * The word lookup of archived chats (§app.session-list/archive-compression "Search index"): one file per chat,
 * `<state root>/search-index/<chat id>.idx` (folder 0700, file 0600, written whole or not at all through
 * server/state-file.ts), made from the chat's conversation file while it is still a plain file, or once from its
 * compressed copy (the one-time catch-up). It holds no conversation text (server/search-index/format.ts): a hit's
 * snippet is read from the chat itself, a compressed one streamed in memory (server/search-index/source.ts).
 *
 * Its queries answer exactly what the Overseer's search (server/overseer-roundup.ts searchFile) finds in the
 * same file: the user and assistant messages whose text (images left out) holds every word, case-insensitively,
 * and at least one of the `any` words when there are some; how many, and the newest few.
 *
 * Freshness: an index states the file it was made from (size, mtime, sha256). A compressed chat's index is used
 * when that matches what compressing recorded (an older chat: its file's sha256 and size; a chat with a home: its
 * conversation's sha256 and size as it went into the archive, or, for an index made from the archive itself,
 * that archive's sha256); a plain chat's when its file's size and mtime are unchanged. Anything else reads as
 * stale (so does an index whose body doesn't decode, or whose message lines aren't where it says once read), and
 * the caller reads the file itself (or, compressed, reports it as not indexed yet) while the retry pass remakes it.
 *
 * Memory: decoded indexes stay loaded under a 64 MB cap, least recently used first out, and all of them (with the
 * token dictionary) go after 10 minutes without a search; a remade or removed chat's old tokens stay in memory
 * only until then, never on disk.
 *
 * Nothing here imports server/sessions-index.ts: the archive hook there calls in.
 */
import { createHash } from "node:crypto";
import { closeSync, mkdirSync, openSync, readdirSync, readFileSync, readSync, statSync, unlinkSync } from "node:fs";
import { isAbsolute, join, relative, sep } from "node:path";
import { homesRoot } from "../chat-homes/root";
import { joinedText, lineEntry, lineNeedle } from "../harness/pi/reader";
import { memberOf } from "../archive-compress/read";
import { compressedAt, compressedRows, type CompressedChat } from "../archive-compress/store";
import { stateRoot } from "../state-root";
import { writeStoreAtomic } from "../state-file";
import { type ChatIndex, decodeHeader, decodeIndex, encodeIndex, exactWord, type IndexedMessage, type IndexHeader, type IndexStamp, tokensOf, wordShape } from "./format";
import { Deadline, LineSplitter, readAll, readSpans, type Source, SourceMismatch } from "./source";

export type { IndexStamp } from "./format";

/** The folder every chat's index lives in. */
export const indexDir = (): string => join(stateRoot(), "search-index");

const SAFE_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,199}$/;
/** A chat's index file; null for an id that can't be a file name of its own. */
export function indexFileOf(id: string): string | null {
  return SAFE_ID.test(id) ? join(indexDir(), `${id}.idx`) : null;
}

/** An index that couldn't be made: the chat's file is missing, changed while it was read, or doesn't read back as
    its compressed record says. */
export class IndexError extends Error {}

// ---- building -------------------------------------------------------------------------------------

const USER = lineNeedle("user");
const ASSISTANT = lineNeedle("assistant");

/** Collects one conversation's indexed messages and postings as its lines stream by. */
function collector(): { split: LineSplitter; msgs: IndexedMessage[]; postings: Map<string, number[]> } {
  const msgs: IndexedMessage[] = [];
  const postings = new Map<string, number[]>();
  const seen = new Set<string>();
  const split = new LineSplitter((line, offset) => {
    // The lines searchFile looks at: one that may be a user's or assistant's message, and is.
    if (!line.includes(USER) && !line.includes(ASSISTANT)) return;
    const h = lineEntry(line);
    if (!h || (h.kind !== "user" && h.kind !== "assistant")) return;
    const said = joinedText(h, { images: false });
    if (!said) return;
    const ord = msgs.length;
    msgs.push({ offset, length: line.length, who: h.kind, at: atOf(h), id: h.id ?? null });
    seen.clear();
    for (const t of tokensOf(said.toLowerCase(), seen)) {
      const list = postings.get(t);
      if (list) list.push(ord);
      else postings.set(t, [ord]);
    }
  });
  return { split, msgs, postings };
}

/** A message's time, as searchFile gives it. */
function atOf(h: { sentAt?: number; at?: string }): number {
  return typeof h.sentAt === "number" ? h.sentAt : typeof h.at === "string" ? Date.parse(h.at) || 0 : 0;
}

/** Each chat's count of drops: a build that started before a drop never writes after it. */
const drops = new Map<string, number>();

function writeIndex(id: string, bytes: Buffer, gen: number): void {
  if ((drops.get(id) ?? 0) !== gen) throw new IndexError("the chat's index was removed while it was being made");
  const file = indexFileOf(id)!;
  mkdirSync(indexDir(), { recursive: true, mode: 0o700 });
  writeStoreAtomic(file, bytes, { mode: 0o600 });
  forget(id);
  staleSeen.delete(id);
}

function fileOrThrow(id: string): string {
  const file = indexFileOf(id);
  if (!file) throw new IndexError(`${id} can't name an index file`);
  return file;
}

/**
 * Makes (or remakes) a chat's index from its plain conversation file `path`, in one read that also hashes it, and
 * writes it whole. Returns what it was made from. Throws IndexError when the file is missing or changed while it
 * was read, and whatever the write throws.
 */
export async function indexChat(id: string, path: string): Promise<IndexStamp> {
  fileOrThrow(id);
  const gen = drops.get(id) ?? 0;
  let before;
  try {
    before = statSync(path);
  } catch (err) {
    throw new IndexError(`${path} can't be read: ${(err as Error).message}`);
  }
  const c = collector();
  try {
    await readAll({ kind: "plain", path }, c.split);
  } catch (err) {
    throw new IndexError(`${path} can't be read: ${(err as Error).message}`);
  }
  const after = statSync(path, { throwIfNoEntry: false });
  if (!after || after.size !== before.size || after.mtimeMs !== before.mtimeMs || after.ino !== before.ino || c.split.size !== before.size)
    throw new IndexError(`${path} changed while it was being indexed`);
  const stamp: IndexStamp = { size: c.split.size, mtimeMs: before.mtimeMs, sha256: c.split.hash.digest("hex") };
  writeIndex(id, encodeIndex({ id, path: storedPath(path), ...stamp, builtAt: Date.now() }, c.msgs, c.postings), gen);
  return stamp;
}

/** Where a compressed chat's own conversation is, compressed: the source to stream and what it must read back as. */
function compressedSource(e: CompressedChat, path: string): { source: Source; size?: number; sha256?: string; mtimeMs?: number } | null {
  if (e.kind === "files") {
    const f = (e.files ?? []).find((x) => x.path === path);
    return f ? { source: { kind: "gz", gz: f.gz }, size: f.size, sha256: f.sha256, mtimeMs: f.mtimeMs } : null;
  }
  const member = e.archive ? memberOf(e, path) : null;
  return member ? { source: { kind: "tar", archive: e.archive!, member } } : null;
}

/**
 * Makes a compressed chat's index from its compressed copy (the one-time catch-up), streamed in memory: an older
 * chat's `<file>.gz`, checked against the sha256 and size recorded when it was compressed; a chat with a home, its
 * conversation's member of `<id>.tar.gz`, the archive checked against its recorded sha256 and size in the same
 * pass. Nothing is unpacked or written but the index. Throws IndexError when it doesn't read back as recorded.
 */
export async function indexCompressedChat(e: CompressedChat): Promise<IndexStamp> {
  fileOrThrow(e.id);
  const gen = drops.get(e.id) ?? 0;
  const path = e.row.path;
  const at = compressedSource(e, path);
  if (!at) throw new IndexError(`${e.id}'s compressed record doesn't name its conversation`);
  const c = collector();
  const archive = { hash: createHash("sha256"), size: 0 };
  let memberMtime = 0;
  try {
    const found = await readAll(at.source, c.split, {
      onArchive: (chunk) => {
        archive.hash.update(chunk);
        archive.size += chunk.length;
      },
      onMemberStart: (m) => {
        memberMtime = m.mtimeMs;
      },
    });
    if (!found) throw new IndexError(`${e.archive} doesn't hold the chat's conversation`);
  } catch (err) {
    if (err instanceof IndexError) throw err;
    throw new IndexError(`${e.id}'s compressed conversation can't be read: ${(err as Error).message}`);
  }
  const sha256 = c.split.hash.digest("hex");
  if (e.kind === "files") {
    if (sha256 !== at.sha256 || c.split.size !== at.size) throw new IndexError(`${(at.source as { gz: string }).gz} doesn't read back as it was compressed`);
  } else if (e.archiveSha256 && (archive.hash.digest("hex") !== e.archiveSha256 || (e.archiveSize !== undefined && archive.size !== e.archiveSize)))
    throw new IndexError(`${e.archive} doesn't read back as it was compressed`);
  const stamp: IndexStamp = { size: c.split.size, mtimeMs: e.kind === "files" ? (at.mtimeMs ?? 0) : memberMtime, sha256 };
  const from = e.kind === "home" ? { fromArchive: e.archiveSha256 ?? "unchecked" } : {};
  writeIndex(e.id, encodeIndex({ id: e.id, path: storedPath(path), ...stamp, builtAt: Date.now(), fromCompressed: true, ...from }, c.msgs, c.postings), gen);
  return stamp;
}

/** A conversation's path as a header keeps it: below the Chats folder, relative to it (`homes:<id>/sessions/…`),
    so moving the Chats folder leaves no index naming the old one; elsewhere, absolute. */
function storedPath(path: string): string {
  let root: string;
  try {
    root = homesRoot();
  } catch {
    return path;
  }
  const rel = relative(root, path);
  return rel && !rel.startsWith("..") && !isAbsolute(rel) ? `homes:${rel.split(sep).join("/")}` : path;
}

function resolvedPath(stored: string): string {
  return stored.startsWith("homes:") ? join(homesRoot(), ...stored.slice(6).split("/")) : stored;
}

/** The conversation file a chat's index was made from, as it is named now (a Chats folder move followed);
    null when it has no index of this version. */
export function indexedSourcePath(id: string): string | null {
  const h = headerOf(id)?.header;
  if (!h) return null;
  try {
    return resolvedPath(h.path);
  } catch {
    return null;
  }
}

// ---- removing -------------------------------------------------------------------------------------

/**
 * Removes a chat's index, and any half-written one of it a crash left: none of its tokens stays on disk. A build of
 * it already running writes nothing. No-op when it has none.
 */
export function dropIndex(id: string): void {
  const file = indexFileOf(id);
  if (!file) return;
  drops.set(id, (drops.get(id) ?? 0) + 1);
  forget(id);
  staleSeen.delete(id);
  rmQuiet(file);
  let names: string[] = [];
  try {
    names = readdirSync(indexDir());
  } catch {
    return;
  }
  const prefix = `${id}.idx.`;
  for (const n of names) if (n.startsWith(prefix) && n.endsWith(".tmp")) rmQuiet(join(indexDir(), n));
}

function rmQuiet(file: string): void {
  try {
    unlinkSync(file);
  } catch {
    // already gone
  }
}

/** Every chat with an index file (of any version), by id. */
export function indexedIds(): string[] {
  let names: string[];
  try {
    names = readdirSync(indexDir());
  } catch {
    return [];
  }
  return names.filter((n) => n.endsWith(".idx")).map((n) => n.slice(0, -4));
}

// ---- reading --------------------------------------------------------------------------------------

/** A loaded chat index: its header as read (by the file's stat), its body once a query needs it. */
interface Loaded {
  stat: string;
  header: IndexHeader | null;
  index?: ChatIndex & { gids: Uint32Array };
}
const cache = new Map<string, Loaded>();
/** Compressed chats whose index a snippet read found not matching their compressed home (until remade). */
const staleSeen = new Set<string>();

const statKey = (st: { ino: number; size: number; mtimeMs: number }): string => `${st.ino}:${st.size}:${st.mtimeMs}`;
const HEAD_BYTES = 16 * 1024;

/** A chat's index header, from memory when its file is as last read; null when it has none of this version. */
function headerOf(id: string): Loaded | null {
  const file = indexFileOf(id);
  if (!file) return null;
  const st = statSync(file, { throwIfNoEntry: false });
  if (!st) {
    forget(id);
    return null;
  }
  const key = statKey(st);
  const had = cache.get(id);
  if (had && had.stat === key) return had;
  let header: IndexHeader | null = null;
  try {
    const fd = openSync(file, "r");
    try {
      const buf = Buffer.alloc(Math.min(HEAD_BYTES, st.size));
      const n = readSync(fd, buf, 0, buf.length, 0);
      header = decodeHeader(buf.subarray(0, n));
    } finally {
      closeSync(fd);
    }
    if (!header && st.size > HEAD_BYTES) header = decodeHeader(readFileSync(file));
  } catch {
    header = null;
  }
  if (header && header.id !== id) header = null;
  // Another file than the one found stale: judged afresh.
  staleSeen.delete(id);
  forget(id);
  const loaded: Loaded = { stat: key, header };
  cache.set(id, loaded);
  return loaded;
}

// ---- memory -----------------------------------------------------------------------------------------
//
// Decoded bodies are kept under a byte cap, least recently used first out; after IDLE_MS with no search, every
// body and the token dictionary go (the headers stay: a few hundred bytes a chat). A whole-archive search past the
// cap decodes the rest again (cold: about 0.7 s for 1,250 chats on the corpus copy).

/** What the loaded bodies may hold together (estimated bytes). */
let capBytes = 64 * 1024 * 1024;
const IDLE_MS = 10 * 60_000;
/** The loaded bodies, by id, least recently used first, with each one's estimated bytes. */
const bodies = new Map<string, number>();
let bodyBytes = 0;
let lastUse = 0;
let idleTimer: ReturnType<typeof setTimeout> | null = null;

/** A body's estimated bytes: its arrays, and each message's object. */
const bytesOf = (idx: ChatIndex & { gids: Uint32Array }): number => idx.post.byteLength + idx.postStart.byteLength + idx.gids.byteLength + idx.msgs.length * 96 + 256;

/** Drops a chat's loaded header and body. */
function forget(id: string): void {
  unload(id);
  cache.delete(id);
}

function unload(id: string): void {
  const n = bodies.get(id);
  if (n === undefined) return;
  bodies.delete(id);
  bodyBytes -= n;
  const l = cache.get(id);
  if (l) l.index = undefined;
}

/** Every body, then the token dictionary and the word memo (nothing refers to their numbers any more).
    Invariant this relies on: a search maps tokens to their numbers (bitsOf, messagesWith) only synchronously,
    before its first await; never use a gid or a bitmap after an await, or a release in between renumbers them. */
function releaseAll(): void {
  for (const id of [...bodies.keys()]) unload(id);
  gTokens.length = 0;
  gIds.clear();
  partBits.clear();
}

function noteUse(): void {
  lastUse = Date.now();
  if (idleTimer) return;
  const check = (): void => {
    const left = lastUse + IDLE_MS - Date.now();
    if (left > 0) {
      idleTimer = setTimeout(check, left);
      idleTimer.unref?.();
      return;
    }
    idleTimer = null;
    releaseAll();
  };
  idleTimer = setTimeout(check, IDLE_MS);
  idleTimer.unref?.();
}

/** Tests: the cap, and what is loaded now. */
export function setIndexMemoryCapForTests(bytes: number | null): void {
  capBytes = bytes ?? 64 * 1024 * 1024;
}
export const indexMemoryForTests = (): { bytes: number; bodies: number; tokens: number } => ({ bytes: bodyBytes, bodies: bodies.size, tokens: gTokens.length });
/** Tests: what the idle timer does. */
export const releaseIdleForTests = releaseAll;

/** Every token a loaded index holds, each with a number of its own (until the memory is released when idle). */
const gTokens: string[] = [];
const gIds = new Map<string, number>();
function gid(t: string): number {
  let n = gIds.get(t);
  if (n === undefined) {
    n = gTokens.length;
    gTokens.push(t);
    gIds.set(t, n);
  }
  return n;
}

/** The body of a chat's index, decoded once per file version. Null when it can't be (a damaged file: stale). */
function bodyOf(id: string, l: Loaded): (ChatIndex & { gids: Uint32Array }) | null {
  noteUse();
  if (l.index) {
    const n = bodies.get(id)!;
    bodies.delete(id);
    bodies.set(id, n);
    return l.index;
  }
  try {
    const idx = decodeIndex(readFileSync(indexFileOf(id)!));
    if (!idx || idx.header.id !== id) return null;
    const gids = new Uint32Array(idx.tokens.length);
    for (let i = 0; i < idx.tokens.length; i++) gids[i] = gid(idx.tokens[i]!);
    l.index = { ...idx, gids };
    // The token strings now live in gTokens; the chat keeps only their numbers.
    l.index.tokens = [];
    const n = bytesOf(l.index);
    bodies.set(id, n);
    bodyBytes += n;
    // Over the cap: the least recently used go, never the one just loaded.
    for (const old of bodies.keys()) {
      if (bodyBytes <= capBytes || old === id) break;
      unload(old);
    }
    return l.index;
  } catch {
    return null;
  }
}

type PartAt = ReturnType<typeof wordShape>[number]["at"];
const fits: Record<PartAt, (token: string, part: string) => boolean> = {
  inside: (t, p) => t.includes(p),
  suffix: (t, p) => t.endsWith(p),
  prefix: (t, p) => t.startsWith(p),
  whole: (t, p) => t === p,
};

/** Which global tokens hold a word part where it must be, memoized and extended as tokens are added. */
const partBits = new Map<string, { bits: Uint8Array; upTo: number }>();
const PART_MEMO = 32;
function bitsOf(part: string, at: PartAt): Uint8Array {
  const key = `${at}:${part}`;
  const fit = fits[at];
  let m = partBits.get(key);
  if (m) {
    partBits.delete(key);
    partBits.set(key, m);
  } else {
    m = { bits: new Uint8Array(Math.max(1024, gTokens.length + (gTokens.length >> 2))), upTo: 0 };
    partBits.set(key, m);
    if (partBits.size > PART_MEMO) partBits.delete(partBits.keys().next().value!);
  }
  if (m.upTo < gTokens.length) {
    if (m.bits.length < gTokens.length) {
      const next = new Uint8Array(gTokens.length + (gTokens.length >> 2));
      next.set(m.bits);
      m.bits = next;
    }
    for (let i = m.upTo; i < gTokens.length; i++) if (fit(gTokens[i]!, part)) m.bits[i] = 1;
    m.upTo = gTokens.length;
  }
  return m.bits;
}

/** The messages (a mark per ordinal) holding a token that holds `part` where `at` says. */
function messagesWith(idx: ChatIndex & { gids: Uint32Array }, part: string, at: PartAt): Uint8Array {
  const out = new Uint8Array(idx.msgs.length);
  const bits = bitsOf(part, at);
  const { post, postStart } = idx;
  for (let i = 0; i < idx.gids.length; i++) {
    if (!bits[idx.gids[i]!]) continue;
    for (let k = postStart[i]!, end = postStart[i + 1]!; k < end; k++) out[post[k]!] = 1;
  }
  return out;
}

/** The messages that may hold `word`: exactly those that do when it is a token word; else those holding a token
    for each of its parts, where the word's shape puts it (format.ts wordShape). */
function candidates(idx: ChatIndex & { gids: Uint32Array }, word: string): Uint8Array {
  if (exactWord(word)) return messagesWith(idx, word, "inside");
  const out = new Uint8Array(idx.msgs.length).fill(1);
  for (const { part, at } of wordShape(word)) {
    const has = messagesWith(idx, part, at);
    for (let i = 0; i < out.length; i++) out[i] = out[i]! & has[i]!;
  }
  return out;
}

export type IndexState = "fresh" | "stale" | "absent";

/** A chat's state and what to read its messages from. */
function stateOf(id: string, path: string): { state: IndexState; loaded?: Loaded; source?: Source } {
  const l = headerOf(id);
  if (!l?.header) return { state: "absent" };
  const h = l.header;
  const e = compressedRows().size > 0 ? compressedAt(path) : undefined;
  if (staleSeen.has(id)) return { state: "stale" };
  if (e) {
    const at = compressedSource(e, path);
    if (!at) return { state: "stale" };
    if (e.kind === "files") return at.sha256 === h.sha256 && at.size === h.size ? { state: "fresh", loaded: l, source: at.source } : { state: "stale" };
    // A home: made from the conversation exactly as it went into the archive (its recorded sha256 and size), or
    // from this very archive (the catch-up). An entry with neither record is stale: the catch-up remakes it.
    const same = e.conv ? e.conv.sha256 === h.sha256 && e.conv.size === h.size : !!h.fromArchive && h.fromArchive === (e.archiveSha256 ?? "unchecked");
    return same ? { state: "fresh", loaded: l, source: at.source } : { state: "stale" };
  }
  const st = statSync(path, { throwIfNoEntry: false });
  if (!st || st.size !== h.size || st.mtimeMs !== h.mtimeMs) return { state: "stale" };
  return { state: "fresh", loaded: l, source: { kind: "plain", path } };
}

/**
 * Whether a chat's index can answer for its conversation now: "fresh"; "stale" (made from another version of it,
 * damaged, or not matching its compressed record: make it again); "absent" (none, or of another index version).
 * Cheap: a stat of the index and, for a plain chat, one of its file; nothing compressed is read.
 */
export function indexState(id: string, path: string): IndexState {
  return stateOf(id, path).state;
}

export interface IndexedSnippet {
  who: "user" | "assistant";
  at: number;
  text: string;
  entryId: string | null;
}

export type IndexedSearch =
  | { state: "hit"; matches: number; snippets: IndexedSnippet[] }
  | { state: "stale" }
  | { state: "absent" }
  | { state: "timeout" };

/**
 * One chat's matching messages through its index: what searchFile(path, words, …, any) finds in its file, counted
 * the same way, its newest `keep` (default 3) handed out newest first, each made into text by `snippet` (the
 * caller's snippetOf, given the message's text, images left out). `words` and `any` lowercased, as the Overseer
 * passes them. A word of token characters only is answered from the index; any other is checked against the text
 * of the messages that hold its parts. Never unpacks a compressed chat; the messages it reads are streamed in
 * memory. "timeout" when `clock()` passes `deadline` before it is done. Never throws for a read: a conversation that
 * can't be read as its index says (gone, damaged, unreadable) answers "stale", and stays stale until remade.
 */
export async function searchIndexed(
  s: { id: string; path: string },
  words: readonly string[],
  opts: { any?: readonly string[]; deadline: number; clock?: () => number; snippet: (said: string) => string; keep?: number },
): Promise<IndexedSearch> {
  const clock = opts.clock ?? Date.now;
  const keep = opts.keep ?? 3;
  const any = opts.any ?? [];
  const st = stateOf(s.id, s.path);
  if (st.state !== "fresh") return { state: st.state };
  const idx = bodyOf(s.id, st.loaded!);
  if (!idx) {
    // Damaged: stale from now on, so the retry pass remakes it.
    staleSeen.add(s.id);
    return { state: "stale" };
  }
  if (clock() > opts.deadline) return { state: "timeout" };
  const n = idx.msgs.length;
  const hit = new Uint8Array(n).fill(1);
  for (const w of words) {
    const c = candidates(idx, w);
    for (let i = 0; i < n; i++) hit[i] = hit[i]! & c[i]!;
  }
  if (any.length) {
    const some = new Uint8Array(n);
    for (const w of any) {
      const c = candidates(idx, w);
      for (let i = 0; i < n; i++) some[i] = some[i]! | c[i]!;
    }
    for (let i = 0; i < n; i++) hit[i] = hit[i]! & some[i]!;
  }
  const verify = words.some((w) => !exactWord(w)) || any.some((w) => !exactWord(w));
  const ords: number[] = [];
  for (let i = 0; i < n; i++) if (hit[i]) ords.push(i);
  const read = async (want: number[], onSaid: (k: number, said: string) => void): Promise<void> => {
    await readSpans(st.source!, want.map((o) => idx.msgs[o]!), (k, line) => {
      const m = idx.msgs[want[k]!]!;
      const h = lineEntry(line);
      if (!h || h.kind !== m.who || (h.id ?? null) !== m.id) throw new SourceMismatch("a message isn't where the index says");
      onSaid(k, joinedText(h, { images: false }));
    }, { deadline: opts.deadline, clock, expectSize: idx.header.size });
  };
  const newest: { o: number; said: string }[] = [];
  let matches = 0;
  try {
    if (verify) {
      await read(ords, (k, said) => {
        const lower = said.toLowerCase();
        if (!words.every((w) => lower.includes(w))) return;
        if (any.length && !any.some((w) => lower.includes(w))) return;
        matches++;
        newest.push({ o: ords[k]!, said });
        if (newest.length > keep) newest.shift();
      });
    } else {
      matches = ords.length;
      const want = ords.slice(Math.max(0, ords.length - keep));
      await read(want, (k, said) => newest.push({ o: want[k]!, said }));
    }
  } catch (err) {
    if (err instanceof Deadline) return { state: "timeout" };
    // Whatever else stops the read (the file gone, a line not where the index says, a damaged .gz or .tar.gz, an
    // unreadable file): this chat's index can't answer, now or later, until it is made again. Named once.
    if (!staleSeen.has(s.id)) console.warn(`[search-index] ${s.id}: its conversation can't be read as its index says (${(err as Error)?.message ?? String(err)}); searched without it until the index is made again`);
    staleSeen.add(s.id);
    return { state: "stale" };
  }
  const snippets = newest.reverse().map(({ o, said }) => {
    const m = idx.msgs[o]!;
    return { who: m.who, at: m.at, text: opts.snippet(said), entryId: m.id };
  });
  return { state: "hit", matches, snippets };
}

/** Tests: forget every loaded index, as a new process would. */
export function resetIndexCacheForTests(): void {
  releaseAll();
  cache.clear();
  staleSeen.clear();
  partBits.clear();
  gTokens.length = 0;
  gIds.clear();
  drops.clear();
}
