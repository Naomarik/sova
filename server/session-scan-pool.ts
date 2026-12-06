// The list's file reads on a few threads (§app.session-list/first-listing): scanFile (server/session-scan.ts) is
// pure file-to-record work, so a small pool of Bun Workers runs it and the main thread only stats files and
// builds rows. Small files, and grown files whose align scan carries stored entries (cloning those to a thread
// would cost more than reading the new lines), are read on the main thread. A pool that can't start, or a
// thread that fails, hands its jobs to the main thread: the answer is the same either way, only slower.
//
// session-scan-worker.ts is loaded by URL: the dev watcher follows imports, so an edit to it (or to what only it
// imports) restarts nothing; restart the dev server by hand.
import { availableParallelism } from "node:os";
import { Worker } from "node:worker_threads";
import { type FileScan, type ScanJob, scanFile, scanIo } from "./session-scan";

export { scanIo };

/** Files smaller than this are read on the main thread: a hop to a thread costs more than the read. */
const SMALL_FILE = 64 * 1024;
/** A thread with nothing to do this long is stopped (started again at the next job). */
const IDLE_MS = 60_000;

/** How many threads: SOVA_LIST_SCAN_WORKERS (0: none, every read on the main thread), else half the cores, 1 to 4. */
function poolSize(): number {
  const set = process.env.SOVA_LIST_SCAN_WORKERS;
  if (set !== undefined && set !== "" && Number.isInteger(Number(set)) && Number(set) >= 0) return Math.min(Number(set), 16);
  return Math.max(1, Math.min(4, Math.floor(availableParallelism() / 2)));
}

interface Pending {
  job: ScanJob;
  resolve: (r: FileScan | null) => void;
  reject: (e: unknown) => void;
}

interface Thread {
  worker: Worker;
  jobs: Map<number, Pending>;
  idle: ReturnType<typeof setTimeout> | null;
  /** It has answered a job: it started. */
  answered: boolean;
  /** The thread's own byte count at its last answer: what it adds to scanIo. */
  bytes: number;
}

type Reply = ({ id: number; ok: true; scan: FileScan | null } | { id: number; ok: false; name: string; message: string }) & { bytes: number };

/** Counts for tests and measurement: jobs each way, and threads that failed. */
export const scanPoolStats = { threaded: 0, inline: 0, failed: 0, started: 0 };

const settings = { size: poolSize(), smallFile: SMALL_FILE, url: new URL("./session-scan-worker.ts", import.meta.url) as URL | string };
/** Tests: the pool's size, the small-file cut, the worker's URL. Stops the running threads. */
export function configureScanPool(o: { size?: number; smallFile?: number; url?: URL | string }): void {
  stopScanPool();
  if (o.size !== undefined) settings.size = o.size;
  if (o.smallFile !== undefined) settings.smallFile = o.smallFile;
  if (o.url !== undefined) settings.url = o.url;
  broken = false;
}

const threads: (Thread | null)[] = [];
let nextId = 1;
/** A thread failed to start: every read stays on the main thread for this process. */
let broken = false;

function onThreadGone(t: Thread, slot: number): void {
  if (threads[slot] === t) threads[slot] = null;
  if (t.idle) clearTimeout(t.idle);
  // Its jobs go to the main thread: the same answers.
  for (const p of t.jobs.values()) scanFile(p.job).then(p.resolve, p.reject);
  t.jobs.clear();
}

function startThread(slot: number): Thread | null {
  try {
    const worker = new Worker(settings.url, { smol: true } as ConstructorParameters<typeof Worker>[1]);
    const t: Thread = { worker, jobs: new Map(), idle: null, answered: false, bytes: 0 };
    worker.unref();
    worker.on("message", (msg: Reply) => {
      t.answered = true;
      if (msg.bytes > t.bytes) {
        scanIo.bytes += msg.bytes - t.bytes;
        t.bytes = msg.bytes;
      }
      const p = t.jobs.get(msg.id);
      if (!p) return;
      t.jobs.delete(msg.id);
      if (msg.ok) p.resolve(msg.scan);
      else p.reject(Object.assign(new Error(msg.message), { name: msg.name }));
      settle(t, slot);
    });
    worker.on("error", (err) => {
      scanPoolStats.failed++;
      console.error("[sessions] a list read thread failed; its reads go to the main thread", err);
      // A thread that never answered couldn't start: stop asking for threads.
      if (!t.answered) broken = true;
      onThreadGone(t, slot);
      void worker.terminate().catch(() => {});
    });
    worker.on("exit", () => onThreadGone(t, slot));
    scanPoolStats.started++;
    return t;
  } catch (err) {
    broken = true;
    scanPoolStats.failed++;
    console.error("[sessions] list read threads can't start; reading on the main thread", err);
    return null;
  }
}

/** After a job: keep the process alive only while a thread has work, and stop a thread idle for long. */
function settle(t: Thread, slot: number): void {
  if (t.jobs.size > 0) return;
  t.worker.unref();
  if (t.idle) clearTimeout(t.idle);
  t.idle = setTimeout(() => {
    if (t.jobs.size === 0 && threads[slot] === t) {
      threads[slot] = null;
      void t.worker.terminate().catch(() => {});
    }
  }, IDLE_MS);
  t.idle.unref?.();
}

/** The least busy thread, started when its slot is empty; null: none can run. */
function pick(): { t: Thread; slot: number } | null {
  if (broken || settings.size <= 0) return null;
  let best: { t: Thread; slot: number } | null = null;
  for (let slot = 0; slot < settings.size; slot++) {
    let t = threads[slot] ?? null;
    if (!t) {
      t = startThread(slot);
      if (!t) return best;
      threads[slot] = t;
    }
    if (t.jobs.size === 0) return { t, slot };
    if (!best || t.jobs.size < best.t.jobs.size) best = { t, slot };
  }
  return best;
}

/** scanFile, on a thread of the pool when one can run it, else here. Same answer, same errors. */
export function scanSessionFile(job: ScanJob): Promise<FileScan | null> {
  const here = job.size < settings.smallFile || !!job.prev.align?.entries;
  const at = here ? null : pick();
  if (!at) {
    scanPoolStats.inline++;
    return scanFile(job);
  }
  scanPoolStats.threaded++;
  const { t, slot } = at;
  const id = nextId++;
  return new Promise<FileScan | null>((resolve, reject) => {
    t.jobs.set(id, { job, resolve, reject });
    if (t.idle) {
      clearTimeout(t.idle);
      t.idle = null;
    }
    t.worker.ref();
    try {
      t.worker.postMessage({ id, job });
    } catch (err) {
      t.jobs.delete(id);
      settle(t, slot);
      scanFile(job).then(resolve, reject);
    }
  }).then((scan) => (scan ? revive(scan) : null));
}

/** A thread's answer as the main thread's own: the outline mark comes back as a plain Uint8Array. */
function revive(scan: FileScan): FileScan {
  const mark: Uint8Array | undefined = scan.outline?.mark;
  if (mark && !Buffer.isBuffer(mark)) scan.outline = { ...scan.outline!, mark: Buffer.from(mark.buffer, mark.byteOffset, mark.byteLength) };
  return scan;
}

/** Stop every thread (tests, shutdown); jobs still running finish on the main thread. */
export function stopScanPool(): void {
  for (let slot = 0; slot < threads.length; slot++) {
    const t = threads[slot];
    if (!t) continue;
    threads[slot] = null;
    if (t.idle) clearTimeout(t.idle);
    const jobs = [...t.jobs.values()];
    t.jobs.clear();
    void t.worker.terminate().catch(() => {});
    for (const p of jobs) scanFile(p.job).then(p.resolve, p.reject);
  }
}

/** Threads running now (tests). */
export const scanThreads = (): number => threads.filter(Boolean).length;
