/**
 * Reading a compressed chat (§app.session-list/archive-compression "Read as it was"): every read of it goes
 * through a private unpacked copy in Sova's own state folder (`<state root>/compressed-reads/`), never its own
 * place. An older chat: a copy of each of its files, made from its `<file>.gz`. A chat with a home: one copy of the
 * whole home (every folder and file, never a link), made from its `<id>.tar.gz`. Each copy is checked against the
 * sha256 and size recorded when it was compressed and written whole or not at all (made under a temporary name,
 * renamed into place); its name holds that hash, so a copy that is there is a checked one. (A home entry with no
 * recorded archive hash, which Sova has never written, is read unchecked, under the name `unchecked`.) Folders 0700,
 * files 0600. Nothing else is written: not the chat's own place, not the compressed file, not
 * `compressed-sessions.json`. A copy no read has used for 30 minutes is removed, and all copies together are kept
 * under a size cap, least recently used first; a copy a request is reading is never removed.
 *
 * `readablePath` is the transcript reads' way in (GET /api/transcript, the Overseer's, session_read's, a peer's);
 * `viewOf` is every other read's (server/archive-compress/guard.ts runs the request in the copy's view).
 */
import { createHash } from "node:crypto";
import { closeSync, createReadStream, existsSync, mkdirSync, openSync, readdirSync, realpathSync, renameSync, rmSync, statSync, writeSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, sep } from "node:path";
import { pipeline } from "node:stream/promises";
import { createGunzip } from "node:zlib";
import { chatHome, homeIdOfPath } from "../chat-homes/root";
import { stateRoot } from "../state-root";
import { compressedAt, compressedChats, compressedRows, type CompressedChat } from "./store";
import { entryPath } from "./unpack";
import { readTarGz } from "./tar";
import { type CompressedView, outsideView } from "./view";

/** Where the unpacked copies are: `<state root>/compressed-reads/<chat id>/<hash prefix>/<relative path>`. */
export const readsDir = (): string => join(stateRoot(), "compressed-reads");

/** A copy unused this long goes at the next sweep. */
const IDLE_MS = 30 * 60_000;
const SWEEP_MS = 10 * 60_000;

/** Each copy's read in progress (one unpack per copy at a time), by the copy's path. */
const making = new Map<string, Promise<string>>();
/** When each copy was last handed out, by its path. */
const used = new Map<string, number>();

/** Thrown when a compressed chat's compressed file is missing or doesn't read back as recorded. */
export class CompressedReadError extends Error {}

/** A file-kind chat's file: where its copy goes and how to make it. */
function filePlan(e: CompressedChat, path: string): { copy: string; make: (tmp: string) => Promise<void> } | null {
  const f = (e.files ?? []).find((x) => x.path === path);
  if (!f) return null;
  return {
    copy: join(readsDir(), e.id, f.sha256.slice(0, 16), basename(path)),
    make: async (tmp) => {
      const got = await gunzipTo(f.gz, tmp);
      if (got.sha256 !== f.sha256 || got.size !== f.size) throw new CompressedReadError(`${f.gz} doesn't read back as it was compressed`);
    },
  };
}

/** A homed chat's file `path` as the archive names it (`sessions/<file>.jsonl`), or null when it isn't the home's. */
export function memberOf(e: CompressedChat, path: string): string | null {
  const home = e.home ?? chatHome(e.id);
  let rel = relative(home, path);
  if (!rel || rel.startsWith("..") || isAbsolute(rel)) {
    // The home's folder moved since (a Chats folder move): the path names the same file below the home's id.
    const id = homeIdOfPath(path);
    if (id !== e.id) return null;
    rel = relative(chatHome(e.id), path);
    if (!rel || rel.startsWith("..") || isAbsolute(rel)) return null;
  }
  return rel.split(sep).join("/");
}

/** Where a homed chat's whole home is copied: `<reads>/<id>/home-<archive hash prefix>/`. */
const homeCopyOf = (e: CompressedChat): string => join(readsDir(), e.id, `home-${(e.archiveSha256 ?? "unchecked").slice(0, 16)}`);

/** Unpacks the whole archive into the folder `tmp` (made here): every folder and file, never a link (a read
    follows none), each name kept inside `tmp`; then checks the archive's own sha256 and size. */
async function unpackHomeTo(e: CompressedChat, tmp: string): Promise<void> {
  const archive = e.archive!;
  mkdirSync(tmp, { mode: 0o700 });
  const archiveHash = createHash("sha256");
  let archiveSize = 0;
  let fd: number | null = null;
  try {
    await readTarGz(archive, {
      onArchive: (c) => {
        archiveHash.update(c);
        archiveSize += c.length;
      },
      onStart: (x) => {
        if (x.link !== undefined) return;
        const p = entryPath(tmp, x.name);
        if (!p) throw new CompressedReadError(`${x.name} would leave the chat's home`);
        if (x.name.endsWith("/")) mkdirSync(p, { recursive: true, mode: 0o700 });
        else {
          mkdirSync(dirname(p), { recursive: true, mode: 0o700 });
          fd = openSync(p, "wx", 0o600);
        }
      },
      onData: (c) => {
        if (fd !== null) writeAll(fd, c);
      },
      onEnd: () => {
        if (fd !== null) closeSync(fd);
        fd = null;
      },
    });
  } finally {
    if (fd !== null) closeSync(fd);
  }
  if (e.archiveSha256 && (archiveHash.digest("hex") !== e.archiveSha256 || (e.archiveSize !== undefined && archiveSize !== e.archiveSize)))
    throw new CompressedReadError(`${archive} doesn't read back as it was compressed`);
}

/** One copy made at a time per place; a copy there is a whole and checked one (renamed in only when it is). */
function copyOnce(copy: string, make: (tmp: string) => Promise<void>): Promise<string> {
  used.set(copy, Date.now());
  startSweeps();
  if (existsSync(copy)) return Promise.resolve(copy);
  const running = making.get(copy);
  if (running) return running;
  const started = (async () => {
    mkdirSync(dirname(copy), { recursive: true, mode: 0o700 });
    const tmp = `${copy}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`;
    try {
      await make(tmp);
      renameSync(tmp, copy);
    } catch (err) {
      rmSync(tmp, { recursive: true, force: true });
      if (err instanceof CompressedReadError) throw err;
      throw new CompressedReadError(`This compressed chat's file can't be read: ${(err as Error).message}`);
    }
    return copy;
  })().finally(() => making.delete(copy));
  making.set(copy, started);
  return started;
}

/**
 * A compressed chat's whole home, read through (§app.session-list/archive-compression "What else it allows"): a
 * checked private copy of every folder and file it held (its conversations, records, helpers, mailboxes, cards,
 * offers, attachments, shared folder), made on the first read, never a link. Null when `id` isn't a compressed chat
 * with a home. Throws CompressedReadError as readablePath does. Never writes anything outside `readsDir()`.
 */
export async function readableHome(id: string): Promise<string | null> {
  if (compressedRows().size === 0) return null;
  const e = Object.hasOwn(compressedChats(), id) ? compressedChats()[id] : undefined;
  if (!e || e.kind !== "home") return null;
  if (!e.archive) throw new CompressedReadError("This chat's compressed file is missing");
  return copyOnce(homeCopyOf(e), (tmp) => unpackHomeTo(e, tmp));
}

/** Every byte of `c` (a write may take fewer than it was given). */
function writeAll(fd: number, c: Buffer): void {
  for (let off = 0; off < c.length; ) off += writeSync(fd, c, off, c.length - off);
}

async function gunzipTo(gz: string, out: string): Promise<{ sha256: string; size: number }> {
  const h = createHash("sha256");
  let size = 0;
  const fd = openSync(out, "w", 0o600);
  try {
    await pipeline(createReadStream(gz), createGunzip(), async function* (src: AsyncIterable<Buffer>) {
      for await (const c of src) {
        h.update(c);
        size += c.length;
        writeAll(fd, c);
      }
    });
  } finally {
    closeSync(fd);
  }
  return { sha256: h.digest("hex"), size };
}

/**
 * The file to read `path` from: `path` itself unless it belongs to a compressed chat (a map lookup, no
 * disk read, while nothing is compressed); for a compressed chat's conversation, or a file its home held,
 * its checked unpacked copy, made on the first read. Throws CompressedReadError when the compressed file
 * is gone or doesn't read back as recorded; never writes anything outside `readsDir()`.
 */
export async function readablePath(path: string): Promise<string> {
  if (compressedRows().size === 0) return path;
  const e = compressedAt(path);
  if (!e) return path;
  if (e.kind === "home") {
    const member = memberOf(e, path);
    if (member === null) throw new CompressedReadError(`${path} isn't a file this compressed chat kept`);
    const home = await readableHome(e.id);
    const file = join(home!, ...member.split("/"));
    if (!existsSync(file)) throw new CompressedReadError(`${member} isn't in ${e.archive}`);
    return file;
  }
  const plan = filePlan(e, path);
  if (!plan) throw new CompressedReadError(`${path} isn't a file this compressed chat kept`);
  return copyOnce(plan.copy, plan.make);
}

/** `readablePath` for a route: the file, or the sentence its failure answers. */
export async function readableOrError(path: string): Promise<{ file: string } | { error: string }> {
  try {
    return { file: await readablePath(path) };
  } catch (err) {
    if (err instanceof CompressedReadError) return { error: err.message };
    throw err;
  }
}

/** Whether `path` can be read: on disk, or a compressed chat's file (whose copy `readablePath` makes). */
export function isReadable(path: string): boolean {
  return existsSync(path) || (compressedRows().size > 0 && compressedAt(path) !== undefined);
}

/** All copies together are kept under this size: past it, the least recently used ones not being read go first. */
const CAP_BYTES = 2 * 1024 ** 3;
/** The copies a request is reading now (a view holds them), by path: never removed while held. */
const held = new Map<string, number>();

/** Bytes under `p` (a file, or a folder's files). */
function sizeOf(p: string): number {
  let st;
  try {
    st = statSync(p);
  } catch {
    return 0;
  }
  if (!st.isDirectory()) return st.size;
  let n = 0;
  for (const name of readdirSync(p)) n += sizeOf(join(p, name));
  return n;
}

/**
 * Removes the copies no read has used for IDLE_MS (and any a previous server left), then, while all the copies
 * together are over `capBytes`, the least recently used ones. A copy being made or read now is never removed. A copy
 * is a unit: one file (an older chat's), or one whole home folder (`home-*`). Returns how many went.
 */
export function sweepReads(now = Date.now(), idleMs = IDLE_MS, capBytes = CAP_BYTES): number {
  const root = readsDir();
  const units: { p: string; last: number; size: number }[] = [];
  const visit = (dir: string): void => {
    let names: string[];
    try {
      names = readdirSync(dir);
    } catch {
      return;
    }
    for (const name of names) {
      const p = join(dir, name);
      let st;
      try {
        st = statSync(p);
      } catch {
        continue;
      }
      if (st.isDirectory() && !name.startsWith("home-")) {
        visit(p);
        continue;
      }
      if (making.has(p) || held.has(p)) continue;
      units.push({ p, last: Math.max(used.get(p) ?? 0, name.endsWith(".tmp") ? st.mtimeMs : 0), size: sizeOf(p) });
    }
  };
  visit(root);
  let gone = 0;
  const drop = (u: { p: string }) => {
    rmSync(u.p, { recursive: true, force: true });
    used.delete(u.p);
    gone++;
  };
  const kept = units.filter((u) => (now - u.last >= idleMs ? (drop(u), false) : true));
  let total = sizeOf(root);
  for (const u of kept.sort((x, y) => x.last - y.last)) {
    if (total <= capBytes) break;
    drop(u);
    total -= u.size;
  }
  // Folders left empty.
  const prune = (dir: string): boolean => {
    let names: string[];
    try {
      names = readdirSync(dir);
    } catch {
      return false;
    }
    let empty = true;
    for (const name of names) {
      const p = join(dir, name);
      if (statSync(p).isDirectory() && !name.startsWith("home-") && prune(p)) rmSync(p, { recursive: true, force: true });
      else empty = false;
    }
    return empty;
  };
  prune(root);
  return gone;
}

/**
 * The view a read request about compressed chat `e` runs in (server/archive-compress/view.ts): its whole home's
 * checked copy (a chat with a home), or a checked copy of each of its files (an older chat), held until `release`.
 * Throws CompressedReadError as readablePath does.
 */
export async function viewOf(e: CompressedChat): Promise<{ view: CompressedView; release: () => void }> {
  const units: string[] = [];
  let view: CompressedView;
  if (e.kind === "home") {
    const copy = realpathSync((await readableHome(e.id))!);
    units.push(homeCopyOf(e));
    const member = memberOf(e, e.row.path);
    if (member === null) throw new CompressedReadError(`${e.row.path} isn't a file this compressed chat kept`);
    view = { id: e.id, home: { original: e.home ?? chatHome(e.id), copy }, files: new Map(), conversation: join(copy, ...member.split("/")) };
  } else {
    const files = new Map<string, string>();
    for (const f of e.files ?? []) {
      const copy = await readablePath(f.path);
      units.push(copy);
      files.set(f.path, realpathSync(copy));
    }
    const conversation = files.get(e.row.path);
    if (!conversation) throw new CompressedReadError(`${e.row.path} isn't a file this compressed chat kept`);
    view = { id: e.id, files, conversation };
  }
  for (const u of units) held.set(u, (held.get(u) ?? 0) + 1);
  let released = false;
  return {
    view,
    release: () => {
      if (released) return;
      released = true;
      for (const u of units) {
        used.set(u, Date.now());
        const n = (held.get(u) ?? 1) - 1;
        if (n > 0) held.set(u, n);
        else held.delete(u);
      }
    },
  };
}

let sweeping: ReturnType<typeof setInterval> | null = null;
function startSweeps(): void {
  if (sweeping) return;
  // Never inside the read that first needed it (server/archive-compress/view.ts).
  sweeping = outsideView(() => setInterval(() => {
    try {
      sweepReads();
    } catch {
      // best effort: a copy left behind is removed at the next sweep
    }
  }, SWEEP_MS));
  sweeping.unref?.();
}

/** Tests only. */
export function resetReadsForTests(): void {
  making.clear();
  used.clear();
  held.clear();
  if (sweeping) clearInterval(sweeping);
  sweeping = null;
}

/** Tests only: marks a copy as last used at `at`. */
export function touchForTests(copy: string, at: number): void {
  used.set(copy, at);
}
