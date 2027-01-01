// The reviewed code files, as the Spec tab compares them: the same answer spec_review's own hashing gives
// (the same digest those reviews were saved with), for a tab whose promises name the same files over and
// over. In one reading each folder and file is looked at once; between readings a file's hash is kept while nothing
// about the file moved. Reads only.
import { createHash } from "node:crypto";
import { closeSync, constants, createReadStream, fstatSync, lstatSync, openSync, readFileSync, realpathSync, type BigIntStats } from "node:fs";
import { join } from "node:path";
import type { SpecReview } from "./spec-history";
import { changedMsOf, stampOf } from "./stamp-memo";

const MAX_FILES = 512, MAX_BYTES = 128 * 1024 * 1024;
/** Hashes kept, by path: the files of a few long chats. */
const KEPT = 8192;
/** A file changed this shortly before it was read isn't kept: a second write could leave its times as they were. */
const SETTLED_MS = 2000;
/** Read at once up to this size, and other work gets its turn this often. */
const SMALL = 1024 * 1024, TURN_MS = 10;

const refuse = () => Error("not safe project-relative files");

interface Hashed { hash: string; bytes: number }
const kept = new Map<string, Hashed & { stamp: string }>();
let hashed = 0;
/** Test and measurement: how many files were hashed since the server started. */
export const filesHashed = () => hashed;

const same = (a: BigIntStats, b: BigIntStats) => a.dev === b.dev && a.ino === b.ino;
const stamped = (s: BigIntStats) => `${s.dev}:${stampOf(s)}`;

async function hashOf(path: string, status: BigIntStats): Promise<Hashed> {
  const stamp = stamped(status), had = kept.get(path);
  kept.delete(path);
  if (had?.stamp === stamp) {
    kept.set(path, had); // the last used last
    return had;
  }
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const held = fstatSync(fd, { bigint: true });
    if (!same(held, status) || realpathSync(path) !== path) throw Error("the file was replaced");
    const content = createHash("sha256");
    let bytes = 0;
    if (status.size <= SMALL) {
      const body = readFileSync(fd);
      content.update(body);
      bytes = body.length;
    } else for await (const chunk of createReadStream(path, { fd, autoClose: false })) {
      bytes += (chunk as Buffer).length;
      if (bytes > MAX_BYTES) throw Error("too large");
      content.update(chunk as Buffer);
    }
    hashed++;
    const read = { hash: content.digest("hex"), bytes };
    // Only what stood still, before the reading and through it.
    if (stamped(fstatSync(fd, { bigint: true })) === stamp && Date.now() - changedMsOf(status) >= SETTLED_MS) {
      kept.set(path, { ...read, stamp });
      if (kept.size > KEPT) kept.delete(kept.keys().next().value!);
    }
    return read;
  } finally {
    closeSync(fd);
  }
}

/** One reading of the tab: every file of its reviews is looked at once, however many of them name it. */
export class ReviewedCode {
  private readonly roots = new Map<string, boolean>();
  private readonly looks = new Map<string, { status?: BigIntStats; error?: unknown }>();
  private readonly hashes = new Map<string, Promise<Hashed>>();
  private turn = performance.now();

  /** Whether the reviewed files are still what the review saw. A deleted one changed; one that can't be read says nothing. */
  async standing(review: Pick<SpecReview, "root" | "files" | "digest">): Promise<"current" | "code" | "unreadable"> {
    try {
      return await this.digest(review.root, review.files) === review.digest ? "current" : "code";
    } catch {
      return "unreadable";
    }
  }

  /** The digest an older review was saved with; refuses what it refused. */
  async digest(root: string, files: readonly string[]): Promise<string> {
    if (!files.length || files.length > MAX_FILES) throw refuse();
    const hash = createHash("sha256");
    let remaining = MAX_BYTES;
    for (const file of [...new Set(files)].sort()) {
      const read = await this.read(root, file, remaining);
      if (!read) {
        hash.update(JSON.stringify([file, null]));
        continue;
      }
      if ((remaining -= read.bytes) < 0) throw refuse();
      hash.update(JSON.stringify([file, read.mode, read.hash]));
    }
    return hash.digest("hex");
  }

  /** The sha256 of one file's content, whatever its mode; null when it isn't there. Refuses what `digest` refuses. */
  async file(root: string, file: string): Promise<string | null> {
    return (await this.read(root, file, MAX_BYTES))?.hash ?? null;
  }

  private async read(root: string, file: string, max: number): Promise<Hashed & { mode: number } | undefined> {
    const parts = file.split("/");
    if (!this.isRoot(root) || /[\\\0]/.test(file) || parts.some(p => !p || p === "." || p === ".." || p === ".git")) throw refuse();
    let path = root, status: BigIntStats | undefined;
    for (const part of parts) {
      path = join(path, part);
      if (!(status = this.look(path))) return;
      if (status.isSymbolicLink()) throw refuse();
    }
    if (!status!.isFile() || status!.size > max) throw refuse();
    if (!this.hashes.has(path)) this.hashes.set(path, hashOf(path, status!));
    const read = await this.hashes.get(path)!;
    if (performance.now() - this.turn > TURN_MS) {
      await new Promise(resolve => setImmediate(resolve));
      this.turn = performance.now();
    }
    return { ...read, mode: Number(status!.mode) };
  }

  private isRoot(root: string): boolean {
    if (!this.roots.has(root)) this.roots.set(root, realpathSync(root) === root);
    return this.roots.get(root)!;
  }

  /** Never through a link: each part of the way is looked at itself. */
  private look(path: string): BigIntStats | undefined {
    let had = this.looks.get(path);
    if (!had) {
      try { had = { status: lstatSync(path, { bigint: true }) }; } catch (error) {
        // Only one that isn't there. A file where a folder should be can't be read, as for a review.
        had = (error as NodeJS.ErrnoException).code === "ENOENT" ? { status: undefined } : { error };
      }
      this.looks.set(path, had);
    }
    if ("error" in had) throw had.error;
    return had.status;
  }
}
