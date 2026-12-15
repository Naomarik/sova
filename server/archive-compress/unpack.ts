/**
 * Unpacking a compressed chat back into a normal one: Unarchive of a compressed chat
 * (§app.session-list/archive-compression "Unarchive"). Nothing is lost at any step: the chat's own files
 * are made again beside where they go (temporary names), read back and checked against what compressing
 * recorded, and only then put in place; its compressed entry goes after that, and its compressed files
 * last. A failure before the files are in place leaves the chat compressed exactly as it was (the
 * temporary files are removed); one after leaves both forms, the compressed one still the authority, so
 * the next start's finishPending removes the unpacked originals again (their compressed copy is whole).
 *
 * The caller (the archive route) then clears the archive mark as for any archived chat.
 */
import { createHash } from "node:crypto";
import { chmodSync, closeSync, createReadStream, existsSync, linkSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, statSync, symlinkSync, unlinkSync, utimesSync, writeSync } from "node:fs";
import { dirname, isAbsolute, join, normalize, sep } from "node:path";
import { pipeline } from "node:stream/promises";
import { createGunzip } from "node:zlib";
import { withHomesWork } from "../chat-homes/move-root";
import { registerArrivedHome } from "../chat-homes/place";
import { homeArrived } from "../chat-homes/records";
import { chatHome } from "../chat-homes/root";
import { compressedChats, type CompressedChat, dropCompressed } from "./store";
import { readTarGz, sameEntries, type TarEntry, walk } from "./tar";
import { markOwnedAfresh } from "../write-guard";

export class UnpackError extends Error {}

function writeAll(fd: number, c: Buffer): void {
  for (let off = 0; off < c.length; ) off += writeSync(fd, c, off, c.length - off);
}

function rmQuiet(p: string): void {
  try {
    rmSync(p, { recursive: true, force: true });
  } catch {
    // best effort: a leftover temporary file is never listed (no .jsonl name)
  }
}

const tmpName = (p: string): string => `${p}.unpack.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`;

/** An older chat: each `<file>.gz` gunzipped to a temporary file beside its place, checked, then linked into place. */
async function unpackFiles(e: CompressedChat): Promise<string> {
  const files = e.files ?? [];
  if (!files.length) throw new UnpackError("This compressed chat names no file to unpack.");
  for (const f of files) if (existsSync(f.path)) throw new UnpackError(`${f.path} is already there; nothing was unpacked.`);
  const made: { tmp: string; path: string }[] = [];
  /** Files this unpack put in place: removed again if a later one fails (their compressed copy is whole). */
  const placed: string[] = [];
  try {
    for (const f of files) {
      const tmp = tmpName(f.path);
      made.push({ tmp, path: f.path });
      const h = createHash("sha256");
      let size = 0;
      const fd = openSync(tmp, "wx", statSync(f.gz).mode & 0o777);
      try {
        await pipeline(createReadStream(f.gz), createGunzip(), async function* (src: AsyncIterable<Buffer>) {
          for await (const c of src) {
            h.update(c);
            size += c.length;
            writeAll(fd, c);
          }
        });
      } finally {
        closeSync(fd);
      }
      if (h.digest("hex") !== f.sha256 || size !== f.size) throw new UnpackError(`${f.gz} doesn't read back as it was compressed; nothing was unpacked.`);
      // Read back from the disk, as compressing did before it removed the original.
      const back = createHash("sha256").update(readFileSync(tmp)).digest("hex");
      if (back !== f.sha256) throw new UnpackError(`${f.path} didn't write back whole; nothing was unpacked.`);
    }
    // Into place, never over a file: a link fails when the name is taken.
    // Each file's time as it was (a chat's last activity is its conversation's mtime), set before it is in place.
    for (const f of files) {
      const m = made.find((x) => x.path === f.path)!;
      const t = f.mtimeMs ?? (f.path === e.row.path ? Date.parse(e.row.lastActiveAt) : statSync(f.gz).mtimeMs);
      if (Number.isFinite(t)) utimesSync(m.tmp, t / 1000, t / 1000);
    }
    for (const m of made) {
      linkSync(m.tmp, m.path);
      placed.push(m.path);
    }
  } catch (err) {
    for (const p of placed) {
      try {
        unlinkSync(p);
      } catch {
        // left as it is: its compressed copy and entry still stand, and finishPending removes it at the next start
      }
    }
    for (const m of made) rmQuiet(m.tmp);
    throw err instanceof UnpackError ? err : new UnpackError(`This chat couldn't be unpacked: ${(err as Error).message}`);
  }
  for (const m of made) rmQuiet(m.tmp);
  dropCompressed(e.id);
  for (const f of files) rmQuiet(f.gz);
  return e.row.path;
}

/** A path inside `root` for an archive's entry name, or null for one that would leave it. */
export function entryPath(root: string, name: string): string | null {
  const rel = name.replace(/\/$/, "");
  if (!rel || isAbsolute(rel) || rel.split("/").some((s) => s === ".." || s === "")) return null;
  const p = normalize(join(root, ...rel.split("/")));
  return p.startsWith(root + sep) ? p : null;
}

/** A chat with a home: its `<id>.tar.gz` unpacked to a temporary folder beside the home, read back against the
    archive (sha256 of the compressed file, then every entry's size and hash), then renamed into the home's place. */
async function unpackHomeNow(e: CompressedChat): Promise<string> {
  if (!e.archive || !existsSync(e.archive)) throw new UnpackError("This chat's compressed file is missing; nothing was unpacked.");
  const home = chatHome(e.id);
  if (existsSync(home)) throw new UnpackError(`${home} is already there; nothing was unpacked.`);
  const tmp = tmpName(home);
  mkdirSync(tmp, { mode: 0o700 });
  const archiveHash = createHash("sha256");
  let archiveSize = 0;
  let fd: number | null = null;
  const later: { p: string; e: TarEntry }[] = [];
  /** The links made so far: nothing is written under one (it could lead outside the temporary folder). */
  const links: string[] = [];
  try {
    const entries = await readTarGz(e.archive, {
      onArchive: (c) => {
        archiveHash.update(c);
        archiveSize += c.length;
      },
      onStart: (x) => {
        const p = entryPath(tmp, x.name);
        if (p && links.some((l) => p.startsWith(l + sep))) throw new UnpackError(`${x.name} is under a link; nothing was unpacked.`);
        if (!p) throw new UnpackError(`${x.name} would leave the chat's home; nothing was unpacked.`);
        if (x.name.endsWith("/")) {
          mkdirSync(p, { recursive: true, mode: 0o700 });
        } else {
          mkdirSync(dirname(p), { recursive: true, mode: 0o700 });
          if (x.link !== undefined) {
            symlinkSync(x.link, p);
            links.push(p);
          }
          else fd = openSync(p, "wx", 0o600);
        }
        later.push({ p, e: x });
      },
      onData: (c) => {
        if (fd !== null) writeAll(fd, c);
      },
      onEnd: () => {
        if (fd !== null) closeSync(fd);
        fd = null;
      },
    });
    if (e.archiveSha256 && (archiveHash.digest("hex") !== e.archiveSha256 || (e.archiveSize !== undefined && archiveSize !== e.archiveSize)))
      throw new UnpackError(`${e.archive} doesn't read back as it was compressed; nothing was unpacked.`);
    // Each file's mode and time as it was; folders last (writing into one moves its time).
    for (const { p, e: x } of later) {
      if (x.link !== undefined || x.name.endsWith("/")) continue;
      chmodSync(p, x.mode & 0o7777);
      utimesSync(p, x.mtimeMs / 1000, x.mtimeMs / 1000);
    }
    for (const { p, e: x } of later.filter((l) => l.e.name.endsWith("/")).reverse()) {
      chmodSync(p, x.mode & 0o7777 || 0o700);
      utimesSync(p, x.mtimeMs / 1000, x.mtimeMs / 1000);
    }
    // Read back from the disk: the same folders, files and links, each file of the same size and hash.
    const got = walk(tmp).entries;
    for (const g of got) if (!g.name.endsWith("/") && g.link === undefined) g.sha256 = createHash("sha256").update(readFileSync(join(tmp, ...g.name.split("/")))).digest("hex");
    if (!sameEntries(entries, got)) throw new UnpackError("The unpacked home doesn't read back as it was compressed; nothing was unpacked.");
    if (existsSync(home)) throw new UnpackError(`${home} is already there; nothing was unpacked.`);
    renameSync(tmp, home);
  } catch (err) {
    if (fd !== null) closeSync(fd);
    rmQuiet(tmp);
    throw err instanceof UnpackError ? err : new UnpackError(`This chat couldn't be unpacked: ${(err as Error).message}`);
  }
  // Listed again at once, its records (title, archive mark, origin…) read again, and every reader told.
  // As a Transport's arrived home (server/transport/destination.ts): the records first, then the listing.
  homeArrived(e.id);
  if (!registerArrivedHome(e.id)) {
    // Not a home of this state root after all: put it back as it was, compressed.
    rmQuiet(home);
    throw new UnpackError("The unpacked home doesn't belong to this Sova; nothing was unpacked.");
  }
  dropCompressed(e.id);
  rmQuiet(e.archive);
  return e.row.path;
}

/**
 * Unpacks the compressed chat `id` back into a normal (still archived) chat, its files where they were. Returns its
 * conversation's path. Throws UnpackError, with the chat still compressed, when anything doesn't check.
 */
export function unpackChat(id: string): Promise<string> {
  // One unpack per chat at a time: a second caller (a double click, another tab, a send racing an Unarchive) shares it.
  const running = unpacking.get(id);
  if (running) return running;
  const started = (async () => {
    const e = Object.hasOwn(compressedChats(), id) ? compressedChats()[id] : undefined;
    if (!e) throw new UnpackError("That chat isn't compressed.");
    const path = e.kind === "files" ? await unpackFiles(e) : await withHomesWork(`Unpacking ${e.row.title || id}`, () => unpackHomeNow(e));
    // Its conversation as unpacked is Sova's own write, so opening it right away (an Undo of Archive) isn't refused
    // as a file another program just changed: its time is the one it had, its stat this server's.
    markOwnedAfresh(path);
    return path;
  })().finally(() => unpacking.delete(id));
  unpacking.set(id, started);
  return started;
}
const unpacking = new Map<string, Promise<string>>();

/** Tests only. */
export const insideForTests = entryPath;
