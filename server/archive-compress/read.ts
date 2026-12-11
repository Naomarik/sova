/**
 * Reading a compressed chat's conversation (§app.session-list/archive-compression "Read, never unpacked
 * in place"): the pane and the Overseer read it as they read any archived chat, through a private
 * unpacked copy in Sova's own state folder (`<state root>/compressed-reads/`). The copy is made from the
 * chat's compressed file (an older chat's `<file>.gz`, or the one member of a homed chat's
 * `<id>.tar.gz`), checked against the sha256 and size recorded when it was compressed, and written
 * whole or not at all (a temporary file renamed into place). Its name holds that hash, so a copy that
 * is there is a checked one. (A home entry with no recorded archive hash, which Sova has never written,
 * is read unchecked, under the name `unchecked`, rather than not at all.) Nothing else is written: not the conversation's own place, not the
 * compressed file, not `compressed-sessions.json`. A copy no read has used for a while is removed.
 *
 * Opt-in by call site: only the reads the pane and the Overseer make call `readablePath`; everything the
 * promise still keeps out (a start, a search of transcripts, the digest, worker marks, a fork, a link)
 * never does, and finds no file, as before.
 */
import { createHash } from "node:crypto";
import { closeSync, createReadStream, existsSync, mkdirSync, openSync, readdirSync, renameSync, rmSync, statSync, writeSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, sep } from "node:path";
import { pipeline } from "node:stream/promises";
import { createGunzip } from "node:zlib";
import { chatHome, homeIdOfPath } from "../chat-homes/root";
import { stateRoot } from "../state-root";
import { compressedAt, compressedRows, type CompressedChat } from "./store";
import { readTarGz } from "./tar";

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

/** Where `path` (a compressed chat's conversation, or a file its home held) is read from, and how to make it. */
function planOf(e: CompressedChat, path: string): { copy: string; make: (tmp: string) => Promise<void> } | null {
  const dir = join(readsDir(), e.id);
  if (e.kind === "files") {
    const f = (e.files ?? []).find((x) => x.path === path);
    if (!f) return null;
    return {
      copy: join(dir, f.sha256.slice(0, 16), basename(path)),
      make: async (tmp) => {
        const got = await gunzipTo(f.gz, tmp);
        if (got.sha256 !== f.sha256 || got.size !== f.size) throw new CompressedReadError(`${f.gz} doesn't read back as it was compressed`);
      },
    };
  }
  if (!e.archive) return null;
  const home = e.home ?? chatHome(e.id);
  let rel = relative(home, path);
  if (!rel || rel.startsWith("..") || isAbsolute(rel)) {
    // The home's folder moved since (a Chats folder move): the path names the same file below the home's id.
    const id = homeIdOfPath(path);
    if (id !== e.id) return null;
    rel = relative(chatHome(e.id), path);
    if (!rel || rel.startsWith("..") || isAbsolute(rel)) return null;
  }
  const member = rel.split(sep).join("/");
  const archive = e.archive;
  return {
    copy: join(dir, (e.archiveSha256 ?? "unchecked").slice(0, 16), ...member.split("/")),
    make: async (tmp) => {
      const fd = openSync(tmp, "w", 0o600);
      const archiveHash = createHash("sha256");
      let archiveSize = 0;
      try {
        const entries = await readTarGz(archive, {
          member,
          onMember: (c) => writeAll(fd, c),
          onArchive: (c) => {
            archiveHash.update(c);
            archiveSize += c.length;
          },
        });
        if (!entries.some((x) => x.name === member && !x.link)) throw new CompressedReadError(`${member} isn't in ${archive}`);
      } finally {
        closeSync(fd);
      }
      if (e.archiveSha256 && (archiveHash.digest("hex") !== e.archiveSha256 || (e.archiveSize !== undefined && archiveSize !== e.archiveSize)))
        throw new CompressedReadError(`${archive} doesn't read back as it was compressed`);
    },
  };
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
  const plan = planOf(e, path);
  if (!plan) throw new CompressedReadError(`${path} isn't a file this compressed chat kept`);
  const { copy } = plan;
  used.set(copy, Date.now());
  startSweeps();
  if (existsSync(copy)) return copy;
  const running = making.get(copy);
  if (running) return running;
  const started = (async () => {
    mkdirSync(dirname(copy), { recursive: true, mode: 0o700 });
    const tmp = `${copy}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`;
    try {
      await plan.make(tmp);
      renameSync(tmp, copy);
    } catch (err) {
      rmSync(tmp, { force: true });
      if (err instanceof CompressedReadError) throw err;
      throw new CompressedReadError(`This compressed chat's file can't be read: ${(err as Error).message}`);
    }
    return copy;
  })().finally(() => making.delete(copy));
  making.set(copy, started);
  return started;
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

/** Removes the copies no read has used for IDLE_MS (and any a previous server left). Returns how many went. */
export function sweepReads(now = Date.now(), idleMs = IDLE_MS): number {
  const root = readsDir();
  let gone = 0;
  const visit = (dir: string): boolean => {
    let names: string[];
    try {
      names = readdirSync(dir);
    } catch {
      return true;
    }
    let empty = true;
    for (const name of names) {
      const p = join(dir, name);
      let st;
      try {
        st = statSync(p);
      } catch {
        continue;
      }
      if (st.isDirectory()) {
        if (visit(p)) rmSync(p, { recursive: true, force: true });
        else empty = false;
        continue;
      }
      if (making.has(p)) {
        empty = false;
        continue;
      }
      const last = Math.max(used.get(p) ?? 0, name.endsWith(".tmp") ? st.mtimeMs : 0);
      if (now - last >= idleMs) {
        rmSync(p, { force: true });
        used.delete(p);
        gone++;
      } else empty = false;
    }
    return empty;
  };
  visit(root);
  return gone;
}

let sweeping: ReturnType<typeof setInterval> | null = null;
function startSweeps(): void {
  if (sweeping) return;
  sweeping = setInterval(() => {
    try {
      sweepReads();
    } catch {
      // best effort: a copy left behind is removed at the next sweep
    }
  }, SWEEP_MS);
  sweeping.unref?.();
}

/** Tests only. */
export function resetReadsForTests(): void {
  making.clear();
  used.clear();
  if (sweeping) clearInterval(sweeping);
  sweeping = null;
}

/** Tests only: marks a copy as last used at `at`. */
export function touchForTests(copy: string, at: number): void {
  used.set(copy, at);
}
