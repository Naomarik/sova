import { execFile } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { hostname, tmpdir } from "node:os";
import { basename, dirname, isAbsolute, join } from "node:path";
import { draftOfficial } from "../pi-config/extensions/spec/core/official.mjs";
import { DRAFT_DIRS, DRAFT_JSON, onlyKeptBeside } from "../pi-config/extensions/worktrees/draft-files.ts";

/**
 * Which of a worktree's spec drafts aren't official yet (§chat.worktrees/readiness), by the draft tool's own
 * rule (§tools.spec/draft-official, `official.mjs`), the one the merge queue's docs step reads too: run here
 * on the drafts' files, never as a spec tool or a subprocess. Cached per folder until a stat of anything
 * it read changes.
 */

/** What the cache compares: the inode, size and both times, so a rewrite that keeps the size and puts the time back still shows. */
const stamp = (path: string): string => {
  try {
    const st = statSync(path);
    return `${st.ino}:${st.size}:${st.mtimeMs}:${st.ctimeMs}`;
  } catch {
    return "-";
  }
};

/** The same to the nanosecond: what a file's hash may be reused on. */
const fileStamp = (st: { ino: bigint; size: bigint; mtimeNs: bigint; ctimeNs: bigint }): string => `${st.ino}:${st.size}:${st.mtimeNs}:${st.ctimeNs}`;

/** A file written this recently may be written again within one clock tick, unseen by its stat: no hash of it is kept. */
const SETTLED_MS = 2000;
/** Tests: the window, to see the kept answers within one test (each edit then waits out the clock's tick). */
export const draftSettle = { ms: SETTLED_MS };
const MAX_HASHES = 100_000;
/** A draft's own files, most of them what its base says: their hashes, while their stats stand. */
const hashes = new Map<string, { stamp: string; hash: string | undefined }>();

/** Whether a stat is old enough for what was read under it to be kept (SETTLED_MS). */
const settled = (st: { mtimeNs: bigint; ctimeNs: bigint }): boolean =>
  Date.now() - Number(st.mtimeNs / 1_000_000n) > draftSettle.ms && Date.now() - Number(st.ctimeNs / 1_000_000n) > draftSettle.ms;

/** A file's sha256, read again only when its stat moved (inode, size, mtime or ctime, to the nanosecond: a rewrite that
    puts the time back still moves ctime); undefined: unreadable. `read` hears each real read. */
function hashFile(path: string, read?: () => void): string | undefined {
  let st;
  try {
    st = statSync(path, { bigint: true });
  } catch {
    return undefined;
  }
  const now = fileStamp(st);
  const hit = hashes.get(path);
  if (hit?.stamp === now) return hit.hash;
  read?.();
  draftWork.files++;
  const buf = readOr(path);
  const hash = buf ? sha(buf) : undefined;
  if (settled(st)) {
    if (hashes.size >= MAX_HASHES) hashes.clear();
    hashes.set(path, { stamp: now, hash });
  }
  return hash;
}

/** A folder's listing, kept while every folder in it stats the same: an entry added, removed or renamed moves its
    folder's mtime and ctime, so no folder is read again while none did. */
const MAX_LISTINGS = 5000;
const listings = new Map<string, { dirs: [path: string, stamp: string][]; value: unknown }>();
const dirStamp = (path: string): { stamp: string; settled: boolean } => {
  try {
    const st = statSync(path, { bigint: true });
    return st.isDirectory() ? { stamp: fileStamp(st), settled: settled(st) } : { stamp: "!dir", settled: true };
  } catch {
    return { stamp: "-", settled: true };
  }
};
/** `list`'s answer, reused while each folder it read (`root`, and each one `list` names to `reading` just before reading
    it) stats as it did before it was read: an entry written meanwhile shows on the next pass, never hides. */
function listed<T>(kind: string, root: string, list: (reading: (dir: string) => void) => T): T {
  const key = `${kind}\0${root}`;
  const hit = listings.get(key);
  if (hit && hit.dirs.every(([p, was]) => dirStamp(p).stamp === was)) return hit.value as T;
  draftWork.listings++;
  const before = new Map<string, { stamp: string; settled: boolean }>([[root, dirStamp(root)]]);
  const value = list((dir) => void (before.has(dir) || before.set(dir, dirStamp(dir))));
  if ([...before.values()].every((s) => s.settled)) {
    if (listings.size >= MAX_LISTINGS) listings.clear();
    listings.set(key, { dirs: [...before].map(([p, s]): [string, string] => [p, s.stamp]), value });
  } else listings.delete(key);
  return value;
}

/** One spec file's claims by name and content: `cut` is a function of the two, and most worktrees of a repository hold
    the same files. Bounded by the bytes they were cut from, oldest first. */
const MAX_CUT_BYTES = 64 * 1024 * 1024;
const cuts = new Map<string, { value: unknown; bytes: number }>();
let cutBytes = 0;

function keepCut(key: string, value: unknown, bytes: number): void {
  cuts.set(key, { value, bytes });
  cutBytes += bytes;
  for (const [k, v] of cuts) {
    if (cutBytes <= MAX_CUT_BYTES) break;
    cuts.delete(k);
    cutBytes -= v.bytes;
  }
}

/** What judging one folder's drafts shares: each file read once, each draft's meta parsed once, and the record files
    cut once, however many drafts ask. `seen` lists every path the answer rests on. */
function draftPass(seen: Set<string>) {
  const files = new Map<string, Buffer | null>();
  const metas = new Map<string, unknown>();
  return {
    seen: (path: string) => void seen.add(path),
    read(path: string): Buffer | null {
      if (!files.has(path)) {
        seen.add(path);
        draftWork.reads++;
        files.set(path, readOr(path));
      }
      return files.get(path)!;
    },
    hash: (path: string): string | undefined => hashFile(path, () => void draftWork.reads++),
    cut<T>(rel: string, buf: Buffer | null, cut: (rel: string, buf: Buffer | null) => T): T {
      if (!buf) return cut(rel, buf);
      const key = `${rel}\0${sha(buf)}`;
      const hit = cuts.get(key);
      if (hit) {
        cuts.delete(key);
        cuts.set(key, hit);
        return hit.value as T;
      }
      draftWork.cuts++;
      const value = cut(rel, buf);
      keepCut(key, value, buf.length);
      return value;
    },
    json<T>(dir: string, parse: (dir: string) => T): T {
      const path = join(dir, "draft.json");
      seen.add(path);
      // With what the receipt store keeps for it (a landing's promotions, when its draft.json is tracked).
      const store = receiptStoreOf(dir);
      if (store) seen.add(store);
      if (!metas.has(path)) {
        const d = parse(dir);
        metas.set(path, d === null || d === undefined ? d : (storedDraftJson(dir, d) as T));
      }
      return metas.get(path) as T;
    },
  };
}

/** Tests: the work done, cumulative; a shared read or cut doesn't count. `files`: files read for a kept hash or
    receipt; `listings`: folders listed again; `folders`: folders whose drafts were judged (a kept answer isn't);
    `turns`: cold reads that waited for a turn of their own (nextColdRead). */
export const draftWork = { reads: 0, cuts: 0, files: 0, listings: 0, folders: 0, turns: 0 };

/** One folder's answer: what it came to, and every path it rests on as that path's stamp stood. */
type KeptDrafts = { stamps: [path: string, stamp: string][]; names: string[] };
const cache = new Map<string, KeptDrafts>();
/** How many folders' answers the cache keeps: past the worktrees and their folders one machine holds (a few hundred), so
    a pass over all of them never drops an answer it is about to ask for again. Past the bound the oldest answer goes, one
    folder at a time: a whole clear made the next pass read every folder again. Tests: the bound. */
export const draftCache = { folders: 2000 };

/** Whether a folder's answer is kept: a pass over it, each path it read stat-ing as it did then. */
function draftsKept(dir: string): boolean {
  const hit = cache.get(dir);
  return !!hit && hit.stamps.every(([p, was]) => stamp(p) === was);
}

/** Keep a folder's answer as the newest, past the bound dropping the oldest answers: the map's order is their age. */
function keepDrafts(dir: string, answer: KeptDrafts): void {
  cache.delete(dir);
  cache.set(dir, answer);
  for (const oldest of cache.keys()) {
    if (cache.size <= draftCache.folders) break;
    cache.delete(oldest);
  }
}

/** A folder's kept answer, made the newest (asked again, so a full cache drops another folder's first); undefined: it has
    to be read, or has none. Stats only. */
function keptDrafts(dir: string): string[] | undefined {
  if (!draftsKept(dir)) return undefined;
  const hit = cache.get(dir)!;
  keepDrafts(dir, hit);
  return [...hit.names];
}

/** The drafts a proof reads in `<dir>/.sova/spec/drafts/`, by name, sorted: real folders whose names don't start with a dot,
    but one holding only what a chat keeps beside a draft (its agreed list, first wording and reports), which is none. Undefined: the folder can't be read. */
export function draftNamesIn(dir: string): string[] | undefined {
  const draftsDir = join(dir, ".sova", "spec", "drafts");
  return subdirsOf(draftsDir)?.filter((n) => !n.startsWith(".") && !onlyKeptBeside(join(draftsDir, n)));
}

/** The real folders directly in `dir`, by name, sorted (listed); undefined: it can't be read. */
function subdirsOf(dir: string): readonly string[] | undefined {
  return listed("subdirs", dir, () => {
    try {
      return readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name).sort();
    } catch {
      return undefined;
    }
  });
}

/** The names of the drafts in `<dir>/.sova/spec/drafts/` not official (or unreadable), sorted (§chat.worktrees/ready-to-land);
    undefined when the folder has none. */
export function unofficialDrafts(dir: string): string[] | undefined {
  const specRoot = join(dir, ".sova", "spec");
  const draftsDir = join(specRoot, "drafts");
  const names = draftNamesIn(dir);
  if (!names?.length) return undefined;
  const kept = keptDrafts(dir);
  if (kept) return kept;
  draftWork.folders++;
  const left: string[] = [];
  const read = new Set<string>([draftsDir]);
  // A folder that is no draft now may become one with nothing else moving: the answer rests on it too.
  for (const n of subdirsOf(draftsDir) ?? []) if (!n.startsWith(".") && !names.includes(n)) read.add(join(draftsDir, n));
  const pass = draftPass(read);
  for (const n of names) {
    const r = draftOfficial(specRoot, join(draftsDir, n), draftsDir, pass);
    // Unreadable: nobody knows its state, so it isn't official (as the merge queue's docs step reads it too).
    if (r) for (const p of r.read) read.add(p);
    else read.add(join(draftsDir, n)).add(join(draftsDir, n, "draft.json"));
    if (!r?.official) left.push(n);
  }
  const stamps = [...read].map((p): [string, string] => [p, stamp(p)]);
  keepDrafts(dir, { stamps, names: left });
  return [...left];
}

/** A macrotask: the loop runs whatever else is ready before the work after it. */
const macrotask = (): Promise<void> => new Promise((done) => setTimeout(done, 0));

/** Cold reads take turns, each a macrotask after the last: no two folders' drafts are read in one turn, so a restart's
    pass over every worktree (all of them asked at once) never holds the loop for the seconds their reads add up to. */
let coldReads: Promise<void> = Promise.resolve();
function nextColdRead(): Promise<void> {
  draftWork.turns++;
  const turn = coldReads.then(macrotask);
  coldReads = turn;
  return turn;
}

/** A folder's drafts as unofficialDrafts answers them, its cold pass taken in its own turn (nextColdRead). A folder with
    no drafts, or one whose answer stands, is answered at once: it reads no file, so no other folder waits on it. */
async function draftsHere(dir: string): Promise<string[] | undefined> {
  if (!draftNamesIn(dir)?.length) return undefined;
  const kept = keptDrafts(dir);
  if (kept) return kept;
  await nextColdRead();
  return unofficialDrafts(dir);
}

/** Whether `commit` is an ancestor of (or is) `ref` in the repository at `cwd`. */
export type AncestorCheck = (commit: string, ref: string, cwd: string) => Promise<boolean>;

/**
 * The receipt a merge queue landing leaves on a draft it made official (§chat.worktrees/readiness): `draft.json`'s
 * `landed`. The draft stays in the branch folder, whose spec never gets the queue's spec commit, so the draft tool's
 * rule alone can't see it landed there. `commit` is the spec commit, `target` the branch it landed on, `hash` the
 * draft's own hash over its `spec/` (draftsHash's `each`) as it landed.
 */
export interface LandedReceipt {
  commit: string;
  target: string;
  hash: string;
  at: string;
  /** The merge-queue run that landed it, or how the receipt was written (a backfill). */
  by: string;
}

const HEX_SHA = /^[0-9a-f]{40,64}$/;
const HEX256 = /^[0-9a-f]{64}$/;
/** A branch name readiness may hand to git as `refs/heads/<target>`. */
const REF_NAME = /^(?!-)(?!.*\.\.)[A-Za-z0-9._/-]{1,200}$/;

/** A draft's landing receipt, when it is well formed. */
export function landedReceiptOf(draftDir: string): LandedReceipt | null {
  // The receipt store's first (a tracked draft.json's landing), then draft.json's own.
  const kept = validReceipt(storedReceipts(receiptStoreOf(draftDir)).drafts[basename(draftDir)]?.landed);
  if (kept) return kept;
  const file = join(draftDir, "draft.json");
  let st;
  try {
    st = statSync(file, { bigint: true });
  } catch {
    return null;
  }
  const now = fileStamp(st);
  const hit = receipts.get(file);
  if (hit?.stamp === now) return hit.receipt && { ...hit.receipt };
  draftWork.files++;
  const receipt = receiptIn(file);
  if (settled(st)) {
    if (receipts.size >= MAX_HASHES) receipts.clear();
    receipts.set(file, { stamp: now, receipt });
  }
  return receipt && { ...receipt };
}
/** Each draft.json's receipt, while its stat stands (as hashFile keeps a hash). */
const receipts = new Map<string, { stamp: string; receipt: LandedReceipt | null }>();
function receiptIn(file: string): LandedReceipt | null {
  let d: unknown;
  try {
    d = JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return null;
  }
  return validReceipt((d as { landed?: Partial<LandedReceipt> } | null)?.landed);
}
function validReceipt(l: Partial<LandedReceipt> | undefined | null): LandedReceipt | null {
  if (!l || typeof l !== "object") return null;
  if (typeof l.commit !== "string" || !HEX_SHA.test(l.commit) || typeof l.hash !== "string" || !HEX256.test(l.hash) || typeof l.target !== "string" || !REF_NAME.test(l.target)) return null;
  return { commit: l.commit, target: l.target, hash: l.hash, at: typeof l.at === "string" ? l.at : "", by: typeof l.by === "string" ? l.by : "" };
}

/** The draft tool's own writer lock (`<drafts>/.lock`, its token, taken with an exclusive create): `fn` runs holding it,
 *  so a chat's `evidence` or `land` never interleaves with it. A lock held past `waitMs` is another writer's, or a dead
 *  one's for `recover`: never taken over, `busy` instead. */
export async function withDraftsLock<T>(draftsDir: string, fn: () => T, waitMs = 3000): Promise<{ busy: true; held: string } | { busy: false; value: T }> {
  const lock = join(draftsDir, ".lock");
  const token = `${process.pid} ${hostname()} ${randomBytes(8).toString("hex")} ${new Date().toISOString()}`;
  const end = Date.now() + waitMs;
  for (;;) {
    try {
      writeFileSync(lock, token, { flag: "wx" });
      break;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "EEXIST") throw err;
      if (Date.now() >= end) return { busy: true, held: readOr(lock)?.toString("utf8").trim() ?? "?" };
      await new Promise((done) => setTimeout(done, 100));
    }
  }
  try {
    return { busy: false, value: fn() };
  } finally {
    if (readOr(lock)?.toString("utf8") === token) rmSync(lock, { force: true });
  }
}

/**
 * Write what a landing leaves on the draft in `draftDir` (atomically, a temp file renamed over `draft.json`; the caller
 * holds withDraftsLock): the spec tool's promotion entries `promotions` not there yet, and the `receipt` when given (a
 * target landing; a landing whose docs commit is in the folder needs the promotions alone, official.mjs's own rule).
 * Nothing else in the draft changes. → whether `draft.json` changed (false: already so, or not a readable draft).
 */
export function writeLandedReceipt(draftDir: string, receipt: LandedReceipt | null, promotions: readonly unknown[] = []): boolean {
  const file = join(draftDir, "draft.json");
  let d: Record<string, unknown>;
  try {
    d = JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return false;
  }
  if (!d || typeof d !== "object" || Array.isArray(d)) return false;
  const had = Array.isArray(d.promotions) ? (d.promotions as unknown[]) : [];
  const seen = new Set(had.map((x) => JSON.stringify(x)));
  const more = promotions.filter((x) => !seen.has(JSON.stringify(x)));
  const l = landedReceiptOf(draftDir);
  const same = !receipt || (!!l && l.commit === receipt.commit && l.target === receipt.target && l.hash === receipt.hash);
  if (same && !more.length) return false;
  const next = { ...d, ...(more.length ? { promotions: [...had, ...more] } : {}), ...(same ? {} : { landed: receipt }) };
  const tmp = join(draftDir, `.draft.json.${process.pid}.${Date.now()}.tmp`);
  writeFileSync(tmp, JSON.stringify(next, null, 2) + "\n");
  renameSync(tmp, file);
  return true;
}

/**
 * The receipt store (al_1 a6): a landing's receipt for a draft whose `draft.json` is tracked in Git is kept outside the
 * tracked tree, so the branch folder doesn't read as changed by it: in the folder's own Git dir (`<git-dir>/sova/
 * landed-drafts.json`, one per worktree, never seen by `git status` nor by any other worktree), by draft name, the same
 * `landed` and `promotions` that draft.json would carry. Every reader here reads a draft's draft.json with it merged
 * (storedDraftJson); an untracked draft.json carries its receipt itself, as before.
 */
export interface StoredReceipts {
  drafts: Record<string, { landed?: LandedReceipt; promotions?: unknown[] }>;
}

/** The store's file for the worktree holding `draftDir` (`<root>/.sova/spec/drafts/<name>`); null: it isn't in a Git
 *  worktree. A `.git` folder is the main checkout's own; a `.git` file names the worktree's Git dir. */
export function receiptStoreOf(draftDir: string): string | null {
  const root = join(draftDir, "..", "..", "..", "..");
  const dotGit = join(root, ".git");
  const at = stamp(dotGit);
  const hit = storeFiles.get(root);
  if (hit && hit.stamp === at) return hit.file;
  const file = storeFileAt(root, dotGit);
  if (storeFiles.size > 500) storeFiles.clear();
  storeFiles.set(root, { stamp: at, file });
  return file;
}
const storeFiles = new Map<string, { stamp: string; file: string | null }>();
function storeFileAt(root: string, dotGit: string): string | null {
  let gitDir: string | null = null;
  try {
    const st = statSync(dotGit);
    if (st.isDirectory()) gitDir = dotGit;
    else {
      const m = /^gitdir:\s*(.+?)\s*$/m.exec(readFileSync(dotGit, "utf8"));
      if (m) gitDir = isAbsolute(m[1]!) ? m[1]! : join(root, m[1]!);
    }
  } catch {
    return null;
  }
  return gitDir ? join(gitDir, "sova", "landed-drafts.json") : null;
}

const storeReads = new Map<string, { stamp: string; value: StoredReceipts }>();
/** The store's receipts (empty when it has none or can't be read), kept while its stat stands. */
export function storedReceipts(file: string | null): StoredReceipts {
  if (!file) return { drafts: {} };
  const now = stamp(file);
  const hit = storeReads.get(file);
  if (hit?.stamp === now) return hit.value;
  let value: StoredReceipts = { drafts: {} };
  try {
    const j = JSON.parse(readFileSync(file, "utf8")) as Partial<StoredReceipts>;
    if (j && typeof j.drafts === "object" && j.drafts && !Array.isArray(j.drafts)) value = { drafts: j.drafts };
  } catch {
    /* none yet */
  }
  if (storeReads.size > 500) storeReads.clear();
  storeReads.set(file, { stamp: now, value });
  return value;
}

/** A draft's draft.json (parsed) with what the store keeps for it merged in: its promotions after the file's own (each
 *  once), and its `landed` when the store has one. null: no readable draft.json. */
export function storedDraftJson(draftDir: string, parsed?: unknown): Record<string, unknown> | null {
  let d: unknown = parsed;
  if (parsed === undefined) {
    try {
      d = JSON.parse(readFileSync(join(draftDir, "draft.json"), "utf8"));
    } catch {
      return null;
    }
  }
  if (!d || typeof d !== "object" || Array.isArray(d)) return null;
  const kept = storedReceipts(receiptStoreOf(draftDir)).drafts[basename(draftDir)];
  if (!kept) return d as Record<string, unknown>;
  const own = d as Record<string, unknown>;
  const had = Array.isArray(own.promotions) ? (own.promotions as unknown[]) : [];
  const seen = new Set(had.map((x) => JSON.stringify(x)));
  const more = (Array.isArray(kept.promotions) ? kept.promotions : []).filter((x) => !seen.has(JSON.stringify(x)));
  return { ...own, ...(more.length ? { promotions: [...had, ...more] } : {}), ...(kept.landed ? { landed: kept.landed } : {}) };
}

/** Write a landing's receipt for the draft in `draftDir` into the store (as writeLandedReceipt does into draft.json;
 *  the caller holds withDraftsLock). → whether the store changed. */
export function storeLandedReceipt(draftDir: string, receipt: LandedReceipt | null, promotions: readonly unknown[] = []): boolean {
  const file = receiptStoreOf(draftDir);
  if (!file || !existsSync(join(draftDir, "draft.json"))) return false;
  const all = structuredClone(storedReceipts(file));
  const name = basename(draftDir);
  const was = all.drafts[name] ?? {};
  const own = storedDraftJson(draftDir);
  const had = Array.isArray(own?.promotions) ? (own.promotions as unknown[]) : [];
  const seen = new Set(had.map((x) => JSON.stringify(x)));
  const more = promotions.filter((x) => !seen.has(JSON.stringify(x)));
  const l = landedReceiptOf(draftDir);
  const same = !receipt || (!!l && l.commit === receipt.commit && l.target === receipt.target && l.hash === receipt.hash);
  if (same && !more.length) return false;
  all.drafts[name] = { ...was, ...(more.length ? { promotions: [...(was.promotions ?? []), ...more] } : {}), ...(same ? {} : { landed: receipt! }) };
  mkdirSync(dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  writeFileSync(tmp, JSON.stringify(all, null, 2) + "\n");
  renameSync(tmp, file);
  return true;
}

/** One draft's own hash over its `spec/` files, as draftsHash's `each` computes it; undefined: no such draft. */
export function draftSpecHash(draftsDir: string, name: string): string | undefined {
  if (!DRAFT_NAME.test(name) || !existsSync(join(draftsDir, name))) return undefined;
  return eachHash(draftsDir, name);
}

/** Which of a folder's drafts git shows landed, though no receipt says so: of `names`, those proved. */
export type DraftProof = (dir: string, names: readonly string[]) => Promise<ReadonlySet<string>>;

/** The git a proof needs (a GitRunner). */
type ProofGit = (args: readonly string[], opts: { cwd: string; env?: Record<string, string> }) => Promise<{ code: number | null; stdout: string }>;

/** What a caller already knows, so an answer it has stands instead of being read again: the git its reads should go
    through (`git` here is the one specAt unpacks old specs with), and — only when the folder is checked out at `head` —
    the branch's head and the target's commit, which the drafts answer is kept under. */
export interface DraftsRead {
  git?: ProofGit;
  at?: { head: string; targetOid: string };
}

/** Git for a read no caller gave a runner for: the same answers, one process of its own, with the timeout that read had
    before it could be handed a runner. */
const ownGitAfter = (timeoutMs: number): ProofGit => (args, o) =>
  new Promise((done) => {
    execFile("git", [...args], { cwd: o.cwd, timeout: timeoutMs, maxBuffer: 16 * 1024 * 1024, env: { ...process.env, GIT_OPTIONAL_LOCKS: "0", ...o.env } }, (err, stdout) =>
      done({ code: err ? (typeof (err as { code?: unknown }).code === "number" ? (err as { code: number }).code : 1) : 0, stdout: String(stdout ?? "") }),
    );
  });

/** One scratch folder per process for the specs of old commits; each commit's is kept a while (reading one is 100 ms or
    so, and a pass asks for the same few). */
let specScratch: string | null = null;
const specsAt = new Map<string, Promise<string | null>>();
const MAX_SPECS_AT = 16;
function scratchDir(): string {
  if (specScratch && existsSync(specScratch)) return specScratch;
  specScratch = mkdtempSync(join(tmpdir(), `sova-spec-at-${process.pid}-`));
  const made = specScratch;
  process.once("exit", () => rmSync(made, { recursive: true, force: true }));
  return specScratch;
}

/** Git, for the two reads below: with an index of its own, so the checkout's and the repository's are never touched. */
const gitIndex = (index: string): Record<string, string> => ({ GIT_INDEX_FILE: index, GIT_OPTIONAL_LOCKS: "0" });

/** The target's `.sova/spec` at `commit`, unpacked: its folder, or null when it has none. */
function specAt(git: ProofGit, commit: string, cwd: string): Promise<string | null> {
  const hit = specsAt.get(commit);
  if (hit) return hit;
  const dest = join(scratchDir(), commit);
  const read = (async (): Promise<string | null> => {
    mkdirSync(dest, { recursive: true });
    const index = `${dest}.index`;
    const tree = await git(["read-tree", `${commit}:.sova/spec`], { cwd, env: gitIndex(index) });
    const out = tree.code === 0 ? await git(["checkout-index", "-a", `--prefix=${join(dest, ".sova", "spec")}/`], { cwd, env: gitIndex(index) }) : null;
    rmSync(index, { force: true });
    return tree.code === 0 && out?.code === 0 ? join(dest, ".sova", "spec") : null;
  })().catch(() => null);
  specsAt.set(commit, read);
  while (specsAt.size > MAX_SPECS_AT) {
    const oldest = specsAt.keys().next().value!;
    specsAt.delete(oldest);
    rmSync(join(scratchDir(), oldest), { recursive: true, force: true });
  }
  return read;
}

/** Subjects naming a draft's landing on one target head, by draft, newest first (`Spec: land draft <name> at <sha>`). */
const landingSubjects = new Map<string, Promise<Map<string, string[]>>>();
function landingCommits(git: ProofGit, cwd: string, oid: string): Promise<Map<string, string[]>> {
  const hit = landingSubjects.get(oid);
  if (hit) return hit;
  const read = git(["log", "--format=%H%x1f%s", "--grep=^Spec: land draft ", oid], { cwd }).then((r) => {
    const by = new Map<string, string[]>();
    if (r.code !== 0) return by;
    for (const line of r.stdout.split("\n")) {
      const [sha, subject] = line.split("\u001f");
      const name = sha ? /^Spec: land draft (\S+) at /.exec(subject ?? "")?.[1] : undefined;
      if (name) by.set(name, [...(by.get(name) ?? []), sha!]);
    }
    return by;
  });
  landingSubjects.set(oid, read);
  while (landingSubjects.size > 8) landingSubjects.delete(landingSubjects.keys().next().value!);
  return read;
}

/** How many of a draft's landing commits to look at: a name landed more than this often isn't a draft still in a folder. */
const MAX_LANDINGS = 3;

/**
 * A draft is proved landed when it matches the target now, or matches the target at the commit that landed it: the
 * commit whose subject says it landed that draft, or the branch's own tip on the target (§chat.worktrees/nothing-left).
 * A draft edited since matches none. Only the drafts' own files and the spec at those commits are read: no spec tool.
 * Each answer stands while the drafts folder, the head and the target stay put. `target` is the branch it lands on, or
 * how to name it for a folder; none named or none there: master, else main.
 */
export function draftProofVia(git: ProofGit, target?: { name: string; oid: string } | ((dir: string) => string | null), read?: DraftsRead): DraftProof {
  return async (dir, names) => {
    const proved = new Set<string>();
    if (!names.length) return proved;
    const fixed = typeof target === "object" ? target : null;
    const landsOn = typeof target === "function" ? target(dir) : null;
    const refs = fixed ? null : await git(["for-each-ref", "--format=%(refname) %(objectname)", "refs/heads/master", "refs/heads/main", ...(landsOn ? [`refs/heads/${landsOn}`] : [])], { cwd: dir });
    const lines = refs?.code === 0 ? refs.stdout.split("\n").map((l) => l.split(" ")) : [];
    const oid = fixed?.oid ?? ((landsOn ? lines.find((l) => l[0] === `refs/heads/${landsOn}`) : undefined) ?? lines.find((l) => l[0] === "refs/heads/master") ?? lines.find((l) => l[0] === "refs/heads/main"))?.[1];
    const head = oid ? (await git(["rev-parse", "HEAD"], { cwd: dir })).stdout.trim() : "";
    if (!oid || !head) return proved;
    const key = `${oid}\0${head}\0${names.join(",")}\0${draftsStamp(dir)}`;
    const memo = proofMemo.get(dir);
    if (memo?.key === key) return memo.proved;
    const draftsDir = join(dir, ".sova", "spec", "drafts");
    const subjects = await landingCommits(git, dir, oid);
    const tipOnTarget = (await git(["merge-base", "--is-ancestor", head, oid], { cwd: dir })).code === 0;
    const at = async (name: string, commit: string): Promise<boolean> => {
      const spec = await specAt(read?.git ?? ownGitAfter(60_000), commit, dir);
      if (!spec) return false;
      const r = draftOfficial(spec, join(draftsDir, name), draftsDir, draftPass(new Set()));
      return !!r?.official;
    };
    for (const n of names) {
      const commits = [oid, ...(subjects.get(n) ?? []).slice(0, MAX_LANDINGS), ...(tipOnTarget ? [head] : [])];
      for (const c of commits) {
        if (await at(n, c).catch(() => false)) {
          proved.add(n);
          break;
        }
      }
    }
    if (proofMemo.size > 500) proofMemo.clear();
    proofMemo.set(dir, { key, proved });
    return proved;
  };
}
const proofMemo = new Map<string, { key: string; proved: ReadonlySet<string> }>();

/** Each folder's one kept drafts answer, while everything it rests on stands: the unofficial names (a claim file under
    `.sova/spec` outside the drafts decides them), every file under the folder's drafts (draftsStamp: a stamp of 19,000
    files is megabytes, so a folder keeps only its newest answer), the receipts' store, the branch's head and the
    target's commit. Only a caller that gives `at` gets one, and only while every receipt the drafts carry names the
    target itself: a receipt on another branch is proved against that ref, whose move no fact here names. */
const leftMemo = new Map<string, { key: string; answer: string[] }>();

/** Tests: forget the kept drafts answers. */
export function resetDraftsLeft(): void {
  leftMemo.clear();
}

/** The receipt store's own stamp (a landing writes it without touching the drafts folder). */
const storeStamp = (draftsDir: string, name: string): string => {
  const file = receiptStoreOf(join(draftsDir, name));
  return file ? stamp(file) : "-";
};

/** The answer, kept for its folder under `key` when there is one (`key` null: a read failed, so nothing is kept). A
    folder gone from the repository keeps its one entry until the oldest of 500 is dropped. */
function keptLeft(dir: string, key: string | null, answer: string[]): string[] {
  if (key) {
    if (leftMemo.size >= 500 && !leftMemo.has(dir)) leftMemo.delete(leftMemo.keys().next().value!);
    leftMemo.set(dir, { key, answer });
  }
  return [...answer];
}

/**
 * The drafts not proved landed (§chat.worktrees/nothing-left): those the draft tool's rule says aren't official in the
 * folder (unofficialDrafts), less each carrying a landing receipt that still speaks for it (its `spec/` unchanged since,
 * by hash, and its spec commit on `refs/heads/<target>`), and, given a `proof`, each git shows landed. A draft the
 * target already tracks (an old one on the main branch, inherited or even edited: al_1 q1) is never the folder's to
 * land, so never left. `target` names the branch it lands on (none, or none there: master, else main). Its drafts are
 * read in a turn of their own (draftsHere), never back to back with another folder's. `undefined`: the folder has
 * none.
 */
export async function draftsLeft(dir: string, isAncestor: AncestorCheck, proof?: DraftProof, target?: (dir: string) => string | null, read: DraftsRead = {}): Promise<string[] | undefined> {
  const left = await draftsHere(dir);
  if (!left?.length) return left;
  const draftsDir = join(dir, ".sova", "spec", "drafts");
  const git = read.git ?? ownGitAfter(30_000);
  const targetName = target?.(dir) ?? null;
  const targetOid = read.at && HEX_SHA.test(read.at.targetOid) && targetName ? read.at.targetOid : null;
  // Read before any git: whether these drafts' receipts still keep them, and whether every one of them names the target
  // itself (the only branch whose move the kept answer names).
  const receipts = left.map((n) => landedReceiptOf(join(draftsDir, n)));
  const kept = targetOid && read.at && receipts.every((r) => !r || r.target === targetName) ? `${read.at.head}\0${targetOid}\0${targetName}\0${proof ? 1 : 0}\0${left.join(",")}\0${draftsStamp(dir)}\0${storeStamp(draftsDir, left[0]!)}` : null;
  const hit = leftMemo.get(dir);
  if (kept && hit?.key === kept) return [...hit.answer];
  const tracked = await targetTracksDrafts(git, dir, targetName, targetOid);
  const onTarget = tracked.names;
  const out: string[] = [];
  for (const [i, n] of left.entries()) {
    if (onTarget.has(n)) continue;
    const r = receipts[i];
    const landed = !!r && draftSpecHash(draftsDir, n) === r.hash && (await isAncestor(r.commit, targetOid && r.target === targetName ? targetOid : `refs/heads/${r.target}`, dir).catch(() => false));
    if (!landed) out.push(n);
  }
  if (!out.length || !proof) return keptLeft(dir, tracked.read ? kept : null, out);
  // A proof that threw proved nothing and is kept as nothing: the next read asks it again.
  const proved = await proof(dir, out).then(
    (set) => set,
    () => null,
  );
  return keptLeft(dir, tracked.read && proved ? kept : null, out.filter((n) => !proved?.has(n)));
}

/** The repository a folder belongs to, read off disk (no git): its git common dir, so every worktree of one project
    shares what a commit's tree holds. A linked worktree's `.git` file names `<common>/worktrees/<name>`. */
const repoKeys = new Map<string, string>();
function repoKeyOf(dir: string): string {
  const hit = repoKeys.get(dir);
  if (hit) return hit;
  const dotGit = join(dir, ".git");
  let key = dotGit;
  try {
    if (!statSync(dotGit).isDirectory()) {
      const m = /^gitdir:\s*(.+?)\s*$/m.exec(readFileSync(dotGit, "utf8"));
      if (m) {
        const gitDir = isAbsolute(m[1]!) ? m[1]! : join(dir, m[1]!);
        key = basename(dirname(gitDir)) === "worktrees" ? dirname(dirname(gitDir)) : gitDir;
      }
    }
  } catch {
    // No `.git` to read: the folder itself keys it.
  }
  if (repoKeys.size >= 500) repoKeys.delete(repoKeys.keys().next().value!);
  repoKeys.set(dir, key);
  return key;
}

/** The draft folders one commit's `.sova/spec/drafts` holds, read once per commit of a repository: every folder of it
    answers alike from that tree, so one `ls-tree <oid>` serves every branch asking about it (never a ref name: the key
    and the read are the same commit). A failed read is kept by nobody. */
const trackedDrafts = new Map<string, Promise<ReadonlySet<string> | null>>();
function trackedDraftsAt(git: ProofGit, dir: string, commit: string): Promise<ReadonlySet<string> | null> {
  const key = `${repoKeyOf(dir)}\0${commit}`;
  const hit = trackedDrafts.get(key);
  if (hit) return hit;
  const read = git(["ls-tree", "--name-only", commit, "--", ".sova/spec/drafts/"], { cwd: dir, env: { GIT_OPTIONAL_LOCKS: "0" } })
    .then((r) => (r.code === 0 ? new Set(r.stdout.split("\n").map((l) => l.trim().slice(".sova/spec/drafts/".length)).filter(Boolean)) : null))
    .catch(() => null);
  trackedDrafts.set(key, read);
  void read.then((set) => {
    if (!set) trackedDrafts.delete(key);
  });
  while (trackedDrafts.size >= 200) trackedDrafts.delete(trackedDrafts.keys().next().value!);
  return read;
}

/** The draft folders the target tracks (a named branch, else master, else main): its commit's when `oid` is named (one
 *  read per commit), else the ref's; none when git can't say. `read`: a read that succeeded, so the answer may be kept;
 *  a failed oid read falls back to the refs for this call only. */
async function targetTracksDrafts(git: ProofGit, dir: string, target: string | null, oid: string | null): Promise<{ names: ReadonlySet<string>; read: boolean }> {
  if (oid) {
    const at = await trackedDraftsAt(git, dir, oid);
    if (at) return { names: at, read: true };
  }
  const refs = [...(target ? [`refs/heads/${target}`] : []), "refs/heads/master", "refs/heads/main"];
  for (const ref of refs) {
    const r = await git(["ls-tree", "--name-only", ref, "--", ".sova/spec/drafts/"], { cwd: dir, env: { GIT_OPTIONAL_LOCKS: "0" } });
    if (r.code !== 0) continue;
    return { names: new Set(r.stdout.split("\n").map((l) => l.trim().slice(".sova/spec/drafts/".length)).filter(Boolean)), read: !oid };
  }
  return { names: new Set<string>(), read: false };
}

/** The spec drafts as an approval pins them (§chat.worktrees/landing-answers): one hash over every file under each
    draft's `spec/` (lines `<draft>/<path under spec/> <sha256>`, sorted, joined by "\n"; `draft.json`, where notes,
    evidence and receipts go, apart), each draft's own hash over its lines, and the names. The draft tool's `land`
    and the merge queue compute the same. undefined: no drafts. */
export interface DraftsHash {
  hash: string;
  names: string[];
  each: Record<string, string>;
}

export const DRAFT_NAME = /^[a-z0-9][a-z0-9_-]{0,63}$/;
const sha = (buf: Buffer) => createHash("sha256").update(buf).digest("hex");
const readOr = (path: string): Buffer | null => {
  try {
    return readFileSync(path);
  } catch {
    return null;
  }
};
/** Every file under `dir`, relative, `/`-separated, sorted; read again only once a folder in it moved (listed). */
function filesUnder(dir: string): readonly string[] {
  return listed("files", dir, (reading) => walk(dir, "", reading).sort());
}
/** The walk itself: each folder goes to `reading` before it is read. */
function walk(dir: string, rel: string, reading: (dir: string) => void): string[] {
  const out: string[] = [];
  let entries: import("node:fs").Dirent[];
  const here = rel ? join(dir, rel) : dir;
  reading(here);
  try {
    entries = readdirSync(here, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const e of entries) {
    const r = rel ? `${rel}/${e.name}` : e.name;
    if (e.isDirectory()) out.push(...walk(dir, r, reading));
    else if (e.isFile()) out.push(r);
  }
  return out;
}

/** Every file of the drafts themselves under a drafts folder, relative to it, sorted: each draft's `draft.json`, `base/`,
    `evidence/` and `spec/` (draft-files.ts), in the folders draftNamesIn may name. What else is there (an agreed list, a
    first wording, the reports, a stray file, the draft tool's lock) is neither walked nor named, so it is never a change. */
function draftFilesUnder(draftsDir: string): readonly string[] {
  return listed("draft-files", draftsDir, (reading) => {
    const out: string[] = [];
    for (const n of subdirsOf(draftsDir) ?? []) {
      if (n.startsWith(".")) continue;
      const folder = join(draftsDir, n);
      reading(folder);
      let entries: import("node:fs").Dirent[];
      try {
        entries = readdirSync(folder, { withFileTypes: true });
      } catch {
        continue;
      }
      for (const e of entries) {
        if (e.name === DRAFT_JSON && e.isFile()) out.push(`${n}/${DRAFT_JSON}`);
        else if (e.isDirectory() && (DRAFT_DIRS as readonly string[]).includes(e.name)) out.push(...walk(draftsDir, `${n}/${e.name}`, reading));
      }
    }
    return out.sort();
  });
}

export function draftsHash(dir: string): DraftsHash | undefined {
  const draftsDir = join(dir, ".sova", "spec", "drafts");
  const names = subdirsOf(draftsDir)?.filter((n) => DRAFT_NAME.test(n) && !onlyKeptBeside(join(draftsDir, n)));
  if (!names?.length) return undefined;
  const all: string[] = [];
  const each: Record<string, string> = {};
  for (const n of names) {
    const lines = draftLines(draftsDir, n);
    each[n] = hashOf(lines);
    all.push(...lines);
  }
  return { hash: hashOf(all), names, each };
}

const hashOf = (lines: string[]) => createHash("sha256").update([...lines].sort().join("\n")).digest("hex");
/** One draft's lines `<draft>/<path under spec/> <sha256>`. */
function draftLines(draftsDir: string, n: string): string[] {
  const lines: string[] = [];
  for (const rel of filesUnder(join(draftsDir, n, "spec"))) {
    const hash = hashFile(join(draftsDir, n, "spec", rel));
    if (hash) lines.push(`${n}/${rel} ${hash}`);
  }
  return lines;
}
const eachHash = (draftsDir: string, n: string): string => hashOf(draftLines(draftsDir, n));

/** The drafts that changed since an approval recorded `pressed`, sorted; [] when none did. Without per-draft hashes a
    changed whole names every draft. */
export function draftsChanged(pressed: { hash: string; names: string[]; each?: Record<string, string> } | undefined, now: DraftsHash | undefined): string[] {
  if (!pressed || (now?.hash ?? null) === pressed.hash) return [];
  const names = [...new Set([...pressed.names, ...(now?.names ?? [])])].sort();
  if (!pressed.each) return names;
  return names.filter((n) => (pressed.each![n] ?? null) !== (now?.each[n] ?? null));
}

/** A cheap stamp of a worktree's drafts (every file of theirs, draftFilesUnder, by path, inode, size and both
    times, so a rewrite that puts the time back moves it too): a drafts edit moves it, with no commit (the merge queue's
    watch on a branch sent back for its drafts). "" when none. Stats only: no file is read. */
export function draftsStamp(dir: string): string {
  const draftsDir = join(dir, ".sova", "spec", "drafts");
  const parts: string[] = [];
  for (const rel of draftFilesUnder(draftsDir)) {
    try {
      const st = statSync(join(draftsDir, rel), { bigint: true });
      parts.push(`${rel}:${fileStamp(st)}`);
    } catch {
      parts.push(`${rel}:-`);
    }
  }
  return parts.join("\n");
}

/** A content hash over every file of a worktree's drafts (draftFilesUnder: each draft's `draft.json`, where notes and
    evidence go, included): what a fix that only records a note moves, which `draftsHash` leaves out by design.
    undefined: no drafts folder. */
export function draftsFingerprint(dir: string): string | undefined {
  const draftsDir = join(dir, ".sova", "spec", "drafts");
  try {
    statSync(draftsDir);
  } catch {
    return undefined;
  }
  const lines: string[] = [];
  for (const rel of draftFilesUnder(draftsDir)) lines.push(`${rel} ${hashFile(join(draftsDir, rel)) ?? "-"}`);
  return createHash("sha256").update(lines.join("\n")).digest("hex");
}
