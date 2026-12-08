import { execFile } from "node:child_process";
import { type Dirent, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, watch, writeFileSync } from "node:fs";
import { sessionTmpBase } from "../pi-config/extensions/sandbox/session-policy.ts";
import { dirname, join } from "node:path";
import {
  JOB_TIME_LIMIT_MS,
  JOBS_DIR_ENV,
  JOBS_DIR_NAME,
  JOBS_WAKE_SOURCE,
  pendingCards,
  readAllJobs,
  readJob,
  readSessionJobs,
  runningJobs,
  sessionJobsDir,
  writeJob,
  type JobCard,
  type JobEndHow,
  type JobRecord,
} from "../pi-config/extensions/subagents/job-store.ts";
import { publishWakes } from "../pi-config/extensions/subagents/wake-store.ts";
import { cgroupProcs, JOBS_UNIT_PREFIX_ENV, realProc } from "./background-jobs-capture";
import { idlePeriod, noteRead, noteTimerWork } from "./idle-readout";
import { sessionRowChanged } from "./list-generation";
import { canonicalPath } from "./paths";
import { stateHash } from "./project-services/store";
import { stateRoot } from "./state-root";
import { wakeDirFor, wakesOn, wakesWritten } from "./wake-keeper";

/**
 * Background jobs, the server's half (§app/background-jobs): the records a chat writes when it keeps a
 * job (server/background-jobs-capture.ts), the keeper that notices a job's end and asks for its card,
 * and Stop. A job's end card is delivered by its own chat (pi-config/extensions/wake-nudge.ts), which
 * the wake keeper brings back for it as for a nudge: the end publishes a `jobs` wake item.
 */

export const jobsDir = () => join(stateRoot(), JOBS_DIR_NAME);
export const jobsUnitPrefix = (hash = stateHash()) => `sova-job-${hash}-`;

/** A chat process's job variables: only under the systemd driver, and only where wakes are on. */
export function jobsEnv(driver: "systemd" | "detached" | undefined): Record<string, string> {
  if (driver !== "systemd" || !wakesOn()) return {};
  return { [JOBS_DIR_ENV]: jobsDir(), [JOBS_UNIT_PREFIX_ENV]: jobsUnitPrefix() };
}

/**
 * Set (`only`) in a worker's, team member's or hidden chat's process when it keeps jobs but its own
 * extensions don't name wake-nudge.ts: the chat loads that file anyway, only to deliver its jobs' end
 * cards (no `wake_nudge` tool), so a worker's job wakes the worker (§app.background-jobs/end-card).
 */
export const JOB_CARDS_ENV = "SOVA_JOB_CARDS";
export const WAKE_NUDGE_FILE = "wake-nudge.ts";
export function jobCardsEnv(spec: { builtins: string[] | null; extensions: readonly string[] } | undefined, jobs: Record<string, string>): Record<string, string> {
  if (!spec || !jobs[JOBS_DIR_ENV]) return {};
  if (spec.builtins && !spec.builtins.includes("bash")) return {};
  if (spec.extensions.some((e) => e === WAKE_NUDGE_FILE || e.endsWith(`/${WAKE_NUDGE_FILE}`))) return {};
  return { [JOB_CARDS_ENV]: "only" };
}

type Exec = (file: string, args: string[]) => Promise<{ code: number; stdout: string; stderr: string }>;
const realExec: Exec = (file, args) =>
  new Promise((ok) => execFile(file, args, { timeout: 30_000 }, (err, stdout, stderr) => ok({ code: err ? (typeof err.code === "number" ? err.code : 1) : 0, stdout: String(stdout), stderr: String(stderr) })));

/** Is the job still running: its cgroup holds a process (systemd), else its unit is active. */
export async function jobAlive(j: JobRecord, exec: Exec = realExec): Promise<boolean> {
  if (j.cgroup) return cgroupProcs(j.cgroup).length > 0;
  const r = await exec("systemctl", ["--user", "is-active", j.unit]);
  return r.stdout.trim() === "active" || r.stdout.trim() === "activating" || r.stdout.trim() === "deactivating";
}

function exitOf(j: JobRecord): number | null {
  if (!j.exitFile) return null;
  try {
    const n = Number(readFileSync(j.exitFile, "utf8").trim());
    return Number.isInteger(n) ? n : null;
  } catch {
    return null;
  }
}

/** How a job that is gone ended, and what its chat gets (§app.background-jobs/end-card). */
export function endOf(j: JobRecord, at: number, bootId: string, exit: number | null): { how: JobEndHow; card: JobCard; exit?: number | null } {
  if (j.bootId && bootId && j.bootId !== bootId) return { how: "restart", card: "wake" };
  if (j.stop?.why === "stop") return { how: "stopped", card: "note" };
  if (j.stop?.why === "archive" || j.stop?.why === "teardown") return { how: "archived", card: "none" };
  if (j.stop?.why === "worker") return { how: "worker-stopped", card: "none" };
  if (at - j.startedAt >= JOB_TIME_LIMIT_MS - 60_000) return { how: "time-limit", card: "wake" };
  // Every job that exits wakes its chat, however soon: its kept line promised that.
  if (j.kind === "requested") return { how: "exited", card: "wake", exit };
  return { how: "exited", card: "wake" };
}

export interface JobKeeperDeps {
  dir: string;
  /** Where a chat's wake records go (a chat with a home keeps them there); null: no wake store. */
  wakeDir: string | ((sessionId: string) => string) | null;
  now(): number;
  bootId(): string;
  alive(j: JobRecord): Promise<boolean>;
  exit(j: JobRecord): number | null;
  /** Ask the service manager to stop a job's unit (its own grace, then SIGKILL). */
  stopUnit(j: JobRecord): Promise<void>;
  /** Where the keeper keeps the time of its last sweep, for a late end. */
  stateFile: string;
  log(line: string): void;
  /**
   * Follow the store by watches (the real keeper): its folders for records written, each running
   * job's cgroup for its end, a timer for its time limit. Without it (a test that checks by hand)
   * each check reads the whole store.
   */
  watch?: WatchFn;
  /** A chat's running jobs changed (one kept, ended or stopped): `path` is its session file. */
  changed?(path: string): void;
  /** How often a running job no event follows is checked (default 5 s). */
  tickMs?: number;
}

/** Publish a chat's pending end cards as `jobs` wake items, so the wake keeper brings it back. */
export function publishJobWakes(dir: string, wakes: string | null, sessionId: string, path: string, now = Date.now()): void {
  if (!wakes) return;
  const items = pendingCards(dir, sessionId)
    .filter((j) => j.ended!.card === "wake")
    .map((j) => ({ id: j.id, at: j.ended!.at }));
  publishWakes({ dir: wakes, sessionId, path }, JOBS_WAKE_SOURCE, items, now);
  wakesWritten(wakes);
}

/** What a requested job leaves once it ended: its env file, and its own sandbox tmp. */
export function cleanUpAfter(dir: string, j: JobRecord): void {
  try {
    rmSync(join(sessionJobsDir(dir, j.sessionId), `${j.id}.env`), { force: true });
    if (j.scratch && j.scratch.startsWith(`${sessionTmpBase()}/`)) rmSync(j.scratch, { recursive: true, force: true });
  } catch {
    /* best effort */
  }
}

/** One thing the keeper watches; closed when it no longer needs it. */
export interface Watching {
  close(): void;
}
/**
 * Watch a file or folder: `on` hears each change (the name in a folder, or null), `lost` once if the
 * watch fails later (it is closed then). Null: it can't be watched (no such path, or no watch left:
 * ENOSPC, EMFILE).
 */
export type WatchFn = (path: string, on: (name: string | null) => void, lost: () => void) => Watching | null;

export const realWatch: WatchFn = (path, on, lost) => {
  try {
    const w = watch(path, { persistent: false }, (_ev, name) => on(name ? String(name) : null));
    w.on("error", () => {
      try {
        w.close();
      } catch {
        /* closed */
      }
      lost();
    });
    return w;
  } catch {
    return null;
  }
};

/** While jobs run, a slow check of them all besides their events, in case an event was never heard. */
export const JOB_SAFETY_MS = 60_000;
/** Events that come together (a cgroup emptying, then going) make one check. */
const SOON_MS = 50;
/** setTimeout's longest wait. */
const MAX_TIMER_MS = 2 ** 31 - 1;
const JOB_FILE_RE = /^(j\d+)\.json$/;
const EXIT_FILE_RE = /^j\d+\.exit$/;
const recordBytes = (j: JobRecord) => JSON.stringify(j).length + 1;

/** What the keeper did, counted (the idle read-out; tests). */
export interface JobKeeperStats {
  /** Passes over the whole store: one at start (more only where it can't be watched). */
  storePasses: number;
  /** Records read after the start, as their folder's watch named them (or a folder read whole). */
  recordReads: number;
  /** Checks of running jobs (each asks the jobs it checks whether they are alive). */
  sweeps: number;
  /** Writes of the `.keeper` time. */
  stateWrites: number;
  /** Watches that couldn't be set or failed later: their folder or job is polled until one is set again. */
  watchFailures: number;
}

export class JobKeeper {
  private sweeping: Promise<void> | null = null;
  private again: "all" | Set<string> | null = null;
  private lastSweep: number;
  private first = true;
  /** Every job not yet ended, by `<folder>/<job id>`: what the keeper follows. Null until its one pass over the store. */
  private running: Map<string, JobRecord> | null = null;
  /** The store's own watch (new chat folders); false once it couldn't be set: its listing is polled then. */
  private top: Watching | null = null;
  private topPolled = false;
  /** Each chat folder's watch (a record written); a folder whose watch couldn't be set is polled instead. */
  private folders = new Map<string, Watching>();
  private polledFolders = new Set<string>();
  /** Each running job's cgroup watch (its end); a job with none is polled at the old tick. */
  private ends = new Map<string, Watching>();
  private limits = new Map<string, ReturnType<typeof setTimeout>>();
  private safety: { timer: ReturnType<typeof setInterval>; ms: number } | null = null;
  private poll: { timer: ReturnType<typeof setInterval>; ms: number } | null = null;
  private soonTimer: ReturnType<typeof setTimeout> | null = null;
  private stopped = false;
  private warned = false;
  readonly stats: JobKeeperStats = { storePasses: 0, recordReads: 0, sweeps: 0, stateWrites: 0, watchFailures: 0 };
  constructor(private readonly d: JobKeeperDeps) {
    this.lastSweep = this.readLast();
  }
  private readLast(): number {
    try {
      const n = Number(readFileSync(this.d.stateFile, "utf8").trim());
      return Number.isFinite(n) ? n : 0;
    } catch {
      return 0;
    }
  }
  private saveLast(at: number): void {
    this.stats.stateWrites++;
    try {
      mkdirSync(dirname(this.d.stateFile), { recursive: true, mode: 0o700 });
      writeFileSync(`${this.d.stateFile}.tmp`, `${at}\n`, { mode: 0o600 });
      renameSync(`${this.d.stateFile}.tmp`, this.d.stateFile);
    } catch {
      /* the next sweep writes again */
    }
  }
  private fail(what: string): void {
    this.stats.watchFailures++;
    if (this.warned) return;
    this.warned = true;
    this.d.log(`${what} can't be watched: polling it every ${(this.d.tickMs ?? 5_000) / 1000} s until a watch can be set (logged once)`);
  }
  private report(err: unknown): void {
    this.d.log(`check failed: ${err instanceof Error ? err.message : String(err)}`);
  }

  /** Whether this keeper answers for the store at `dir` from what it follows. */
  serves(dir: string): boolean {
    return !!this.running && !!this.d.watch && !this.stopped && this.d.dir === dir;
  }

  /** What the keeper follows now (tests, the read-out): jobs, watched and polled folders, and the checks' pace (0: none). */
  following(): { jobs: number; folders: number; polled: number; safetyMs: number; pollMs: number } {
    return { jobs: this.running?.size ?? 0, folders: this.folders.size, polled: this.polledFolders.size + (this.topPolled ? 1 : 0), safetyMs: this.safety?.ms ?? 0, pollMs: this.poll?.ms ?? 0 };
  }

  /** The jobs not yet ended, as the keeper follows them. */
  runningJobs(): JobRecord[] {
    return [...(this.running?.values() ?? [])];
  }

  /**
   * Check running jobs now (`only`: these keys; default every one). A check under way runs once more
   * after it, so nothing heard is lost.
   */
  async tick(only?: Set<string>): Promise<void> {
    if (this.sweeping) {
      if (!only || this.again === "all") this.again = "all";
      else this.again = new Set([...(this.again ?? []), ...only]);
      return this.sweeping;
    }
    this.sweeping = (async () => {
      try {
        let next: "all" | Set<string> = only ?? "all";
        for (;;) {
          await this.sweep(next === "all" ? undefined : next);
          if (!this.again) break;
          next = this.again;
          this.again = null;
        }
      } finally {
        this.sweeping = null;
      }
    })();
    return this.sweeping;
  }

  /** A check of every running job soon: one may have ended. */
  private soon(): void {
    if (this.soonTimer || this.stopped) return;
    this.soonTimer = setTimeout(() => {
      this.soonTimer = null;
      void this.tick().catch((err) => this.report(err));
    }, SOON_MS);
    this.soonTimer.unref?.();
  }

  /**
   * The one pass over the store: the store and every chat's folder watched first (a record written
   * meanwhile is heard), then every record read once, and the jobs not ended followed. Ended ones are
   * never read again.
   */
  private load(): void {
    const d = this.d;
    this.running = new Map();
    this.stats.storePasses++;
    if (d.watch) {
      try {
        mkdirSync(d.dir, { recursive: true, mode: 0o700 });
      } catch {
        /* watched below if it can be */
      }
      this.armTop();
      this.listTop(false);
    }
    const all = readAllJobs(d.dir);
    noteRead("job records", all.reduce((n, j) => n + recordBytes(j), 0));
    // The check this pass belongs to asks each of them next.
    for (const j of runningJobs(all)) this.follow(j, undefined, false);
    this.pace();
  }

  /** Without watches (a keeper checked by hand): the whole store read again, each running job followed as it is now. */
  private reread(): void {
    this.stats.storePasses++;
    const all = readAllJobs(this.d.dir);
    noteRead("job records", all.reduce((n, j) => n + recordBytes(j), 0));
    const now = new Map(runningJobs(all).map((j) => [`${encodeURIComponent(j.sessionId)}/${j.id}`, j]));
    for (const [key] of this.running!) if (!now.has(key)) this.forget(key);
    for (const [key, j] of now) if (this.running!.has(key)) this.running!.set(key, j);
    else this.follow(j, key);
  }

  private armTop(): void {
    const w = this.d.watch!(
      this.d.dir,
      (name) => (name ? this.folderSeen(name) : this.listTop()),
      () => {
        this.top = null;
        this.lose("the job store");
      },
    );
    if (w) {
      this.top = w;
      this.topPolled = false;
    } else this.lose("the job store");
  }
  private lose(what: string): void {
    if (this.stopped) return;
    this.topPolled = true;
    this.fail(what);
    this.pace();
  }

  /** Every chat folder in the store, each watched (a new one read whole). */
  private listTop(read = true): void {
    let names: Dirent[];
    try {
      names = readdirSync(this.d.dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const n of names) if (n.isDirectory()) this.folderSeen(n.name, read);
  }

  /** A chat folder appeared (or the store's watch named it): watch it, then read what it already holds. */
  private folderSeen(name: string, read = true): void {
    if (!this.d.watch || this.stopped || this.folders.has(name) || this.polledFolders.has(name)) return;
    try {
      if (!statSync(join(this.d.dir, name)).isDirectory()) return;
    } catch {
      return;
    }
    this.armFolder(name);
    if (read) this.readFolder(name);
  }

  private armFolder(name: string): void {
    const w = this.d.watch!(
      join(this.d.dir, name),
      (file) => this.folderChanged(name, file),
      () => {
        this.folders.delete(name);
        if (this.stopped) return;
        if (!existsSync(join(this.d.dir, name))) return this.dropFolder(name);
        this.polledFolders.add(name);
        this.fail(`the job folder ${name}`);
        this.pace();
      },
    );
    if (w) {
      this.folders.set(name, w);
      this.polledFolders.delete(name);
    } else {
      this.polledFolders.add(name);
      this.fail(`the job folder ${name}`);
      this.pace();
    }
  }

  private sessionOf(name: string): string | null {
    try {
      return decodeURIComponent(name);
    } catch {
      return null;
    }
  }

  /** A folder's records read whole: when it is new, polled, or its watch couldn't say which file moved. */
  private readFolder(name: string): void {
    const sid = this.sessionOf(name);
    if (sid === null || !this.running) return;
    if (!existsSync(join(this.d.dir, name))) return this.dropFolder(name);
    const all = readSessionJobs(this.d.dir, sid);
    this.stats.recordReads += all.length;
    noteRead("job records", all.reduce((n, j) => n + recordBytes(j), 0));
    const seen = new Set<string>();
    for (const j of runningJobs(all)) {
      seen.add(j.id);
      this.note(name, j);
    }
    for (const [key, j] of this.running) {
      if (key.startsWith(`${name}/`) && !seen.has(key.slice(name.length + 1))) {
        this.forget(key);
        this.d.changed?.(j.path);
      }
    }
  }

  /** The chat was deleted, its jobs stopped and its folder dropped: nothing left there to follow. */
  private dropFolder(name: string): void {
    this.folders.get(name)?.close();
    this.folders.delete(name);
    this.polledFolders.delete(name);
    for (const [key] of this.running ?? []) if (key.startsWith(`${name}/`)) this.forget(key);
    this.pace();
  }

  private folderChanged(name: string, file: string | null): void {
    if (this.stopped || !this.running) return;
    if (!existsSync(join(this.d.dir, name))) return this.dropFolder(name);
    if (file === null) return this.readFolder(name);
    if (EXIT_FILE_RE.test(file)) return this.soon();
    const m = JOB_FILE_RE.exec(file);
    if (!m) return;
    const sid = this.sessionOf(name);
    if (sid === null) return;
    this.stats.recordReads++;
    const j = readJob(this.d.dir, sid, m[1]!);
    if (j) noteRead("job records", recordBytes(j));
    const key = `${name}/${m[1]}`;
    if (!j || j.ended) {
      const had = this.running.get(key);
      if (had) {
        this.forget(key);
        this.d.changed?.(had.path);
      }
      return;
    }
    this.note(name, j);
  }

  /** A record not ended: followed if new (its chat's row moves), kept current if known (a stop asked). */
  private note(name: string, j: JobRecord): void {
    const key = `${name}/${j.id}`;
    if (this.running!.has(key)) {
      this.running!.set(key, j);
      return;
    }
    this.follow(j, key);
    this.d.changed?.(j.path);
    // A job that ended before it was heard of ends now.
    this.soon();
  }

  /** Follow a job: its cgroup's events say when it empties, and a timer stops it at its time limit. */
  private follow(j: JobRecord, key = `${encodeURIComponent(j.sessionId)}/${j.id}`, checkIfGone = true): void {
    const d = this.d;
    this.running!.set(key, j);
    if (d.watch) {
      this.armEnd(key, j, checkIfGone);
      const wait = Math.min(MAX_TIMER_MS, Math.max(0, j.startedAt + JOB_TIME_LIMIT_MS - d.now()));
      const t = setTimeout(() => {
        noteTimerWork("jobs keeper");
        this.soon();
      }, wait);
      t.unref?.();
      this.limits.set(key, t);
    }
    this.pace();
  }

  /** Watch a running job's cgroup for its end; one without a cgroup, or whose watch can't be set, is polled. */
  private armEnd(key: string, j: JobRecord, checkIfGone = true): void {
    if (!j.cgroup || this.ends.has(key)) return;
    const w = this.d.watch!(
      `${j.cgroup}/cgroup.events`,
      () => this.soon(),
      () => {
        this.ends.delete(key);
        // Lost with its cgroup, most likely: check it now; still running, it is polled.
        this.soon();
        this.pace();
      },
    );
    if (w) this.ends.set(key, w);
    // Gone already (it ended), or no watch left: checked now (a poll checks it itself), then polled while it runs.
    else if (checkIfGone) this.soon();
  }

  private forget(key: string): void {
    this.running?.delete(key);
    this.ends.get(key)?.close();
    this.ends.delete(key);
    const t = this.limits.get(key);
    if (t) clearTimeout(t);
    this.limits.delete(key);
    this.pace();
  }

  /** Running jobs whose end no event tells: polled at the old tick. */
  private unfollowed(): Set<string> {
    return new Set([...(this.running?.keys() ?? [])].filter((key) => !this.ends.has(key)));
  }

  /**
   * The checks' pace. While jobs run, the slow safety check of them all. At the old tick, a poll of
   * only what no watch follows: a folder or the store whose watch failed (and a try to watch it
   * again), a job whose end no event tells. Neither with nothing to check. A keeper with no watches
   * (checked by hand) sets no timer.
   */
  private pace(): void {
    if (!this.d.watch || this.stopped || !this.running) return;
    const jobs = this.running.size > 0;
    if (jobs && !this.safety) {
      // The test servers' knob (SOVA_IDLE_TICK_SCALE) shortens it, so the standing idle test sees it.
      const ms = idlePeriod(JOB_SAFETY_MS);
      const timer = setInterval(() => {
        noteTimerWork("jobs keeper");
        void this.tick().catch((err) => this.report(err));
      }, ms);
      timer.unref?.();
      this.safety = { timer, ms };
    } else if (!jobs && this.safety) {
      clearInterval(this.safety.timer);
      this.safety = null;
    }
    const ms = this.topPolled || this.polledFolders.size > 0 || this.unfollowed().size > 0 ? this.d.tickMs ?? 5_000 : 0;
    if ((this.poll?.ms ?? 0) === ms) return;
    if (this.poll) clearInterval(this.poll.timer);
    this.poll = null;
    if (!ms) return;
    const timer = setInterval(() => {
      noteTimerWork("jobs keeper");
      void this.pollNow().catch((err) => this.report(err));
    }, ms);
    timer.unref?.();
    this.poll = { timer, ms };
  }

  /** One poll: what no watch follows, read again, each watch tried again; then the jobs no event follows, checked. */
  async pollNow(): Promise<void> {
    if (this.stopped || !this.running) return;
    if (this.topPolled) {
      this.armTop();
      this.listTop();
    }
    for (const name of [...this.polledFolders]) {
      this.polledFolders.delete(name);
      this.armFolder(name);
      this.readFolder(name);
    }
    for (const [key, j] of this.running) this.armEnd(key, j, false);
    const only = this.unfollowed();
    if (only.size) await this.tick(only);
    this.pace();
  }

  private async sweep(only?: Set<string>): Promise<void> {
    const d = this.d;
    if (!this.running) this.load();
    else if (!d.watch) this.reread();
    this.stats.sweeps++;
    const now = d.now();
    const boot = d.bootId();
    // A job that ended while no server ran ended some time after the last sweep of the one before.
    const since = this.first ? this.lastSweep : 0;
    this.first = false;
    const jobs = [...this.running!.entries()].filter(([key]) => !only || only.has(key));
    for (const [key, j] of jobs) {
      const restarted = !!j.bootId && !!boot && j.bootId !== boot;
      if (!restarted && (await d.alive(j))) {
        if (now - j.startedAt >= JOB_TIME_LIMIT_MS && !j.stop) {
          // The scope's own limit stops it; this covers a unit that has none.
          d.log(`${j.sessionId} ${j.id}: over the time limit, stopping it`);
          await d.stopUnit(j).catch(() => {});
        }
        continue;
      }
      const fresh = readJob(d.dir, j.sessionId, j.id) ?? j;
      this.forget(key);
      d.changed?.(j.path);
      if (fresh.ended) continue;
      const endAt = since && since > fresh.startedAt && since < now - 60_000 ? since : now;
      const end = endOf(fresh, endAt, boot, d.exit(fresh));
      const late = endAt < now - 60_000 ? now - endAt : undefined;
      fresh.ended = { at: endAt, how: end.how, card: end.card, ...("exit" in end ? { exit: end.exit } : {}), ...(late ? { late } : {}) };
      writeJob(d.dir, fresh);
      cleanUpAfter(d.dir, fresh);
      d.log(`${fresh.sessionId} ${fresh.id}: ended (${end.how}; card: ${end.card})`);
      if (end.card === "wake") {
        try {
          publishJobWakes(d.dir, typeof d.wakeDir === "function" ? d.wakeDir(fresh.sessionId) : d.wakeDir, fresh.sessionId, fresh.path, now);
        } catch (err) {
          d.log(`${fresh.sessionId}: wake not published: ${err instanceof Error ? err.message : String(err)}`);
        }
      }
    }
    // When the jobs still followed were last known alive: what a late end is put down to. With none
    // checked there is nothing to date, so nothing is written.
    if (jobs.length) this.saveLast(now);
  }

  /** Start following: the one pass over the store and its first check, now. */
  start(): Promise<void> {
    return this.tick();
  }

  /** The server is stopping: every job followed was alive until now (a late end is put down to it). */
  stop(): void {
    if (this.stopped) return;
    if (this.running?.size) this.saveLast(this.d.now());
    this.stopped = true;
    if (this.safety) clearInterval(this.safety.timer);
    if (this.poll) clearInterval(this.poll.timer);
    if (this.soonTimer) clearTimeout(this.soonTimer);
    this.safety = this.poll = this.soonTimer = null;
    for (const t of this.limits.values()) clearTimeout(t);
    for (const w of [...this.ends.values(), ...this.folders.values(), this.top]) w?.close();
    this.limits.clear();
    this.ends.clear();
    this.folders.clear();
    this.top = null;
  }
}

export const stopUnitReal = async (j: JobRecord, exec: Exec = realExec): Promise<void> => {
  await exec("systemctl", ["--user", "stop", "--no-block", j.unit]);
};

let keeper: JobKeeper | null = null;

/** Start the real keeper (`SOVA_JOBS_TICK_MS` shortens the check of a job no event follows, for a test server). */
export function startJobKeeper(env: NodeJS.ProcessEnv = process.env, over: Partial<JobKeeperDeps> = {}): JobKeeper | null {
  if (process.platform !== "linux") return null;
  const n = Number(env.SOVA_JOBS_TICK_MS);
  keeper?.stop();
  keeper = new JobKeeper({
    dir: jobsDir(),
    wakeDir: wakesOn() ? wakeDirFor : null,
    now: Date.now,
    bootId: () => realProc.bootId(),
    alive: (j) => jobAlive(j),
    exit: exitOf,
    stopUnit: (j) => stopUnitReal(j),
    stateFile: join(jobsDir(), ".keeper"),
    log: (line) => console.log(`[background-jobs] ${line}`),
    watch: realWatch,
    changed: (path) => sessionRowChanged(canonicalPath(path)),
    tickMs: n > 0 ? n : idlePeriod(5_000),
    ...over,
  });
  void keeper.start().catch((err) => console.log(`[background-jobs] start failed: ${err instanceof Error ? err.message : String(err)}`));
  return keeper;
}

/** The server is stopping (server/index.ts shutdown). */
export function stopJobKeeper(): void {
  keeper?.stop();
  keeper = null;
}

/** The keeper's counts (the idle read-out). */
export const jobKeeperStats = (): JobKeeperStats | null => (keeper ? { ...keeper.stats } : null);

/** Sweep now (after a stop, so its end shows at once). */
export const sweepJobs = () => keeper?.tick() ?? Promise.resolve();

/** Ask one job to stop (§app.background-jobs/stopping): its record says why, then its unit stops. */
export async function stopJob(sessionId: string, id: string, why: NonNullable<JobRecord["stop"]>["why"], o: { dir?: string; stopUnit?: (j: JobRecord) => Promise<void>; now?: number } = {}): Promise<JobRecord | null> {
  const dir = o.dir ?? jobsDir();
  const j = readJob(dir, sessionId, id);
  if (!j || j.ended) return j;
  if (!j.stop) {
    j.stop = { at: o.now ?? Date.now(), why };
    writeJob(dir, j);
  }
  await (o.stopUnit ?? stopUnitReal)(j);
  return j;
}

/** Stop every running job of these chats. */
export async function stopJobsOf(sessionIds: string[], why: NonNullable<JobRecord["stop"]>["why"], o: { dir?: string; stopUnit?: (j: JobRecord) => Promise<void> } = {}): Promise<number> {
  const dir = o.dir ?? jobsDir();
  let n = 0;
  for (const sid of sessionIds) {
    for (const j of runningJobs(readSessionJobs(dir, sid))) {
      await stopJob(sid, j.id, why, o).catch(() => {});
      n++;
    }
  }
  return n;
}

/**
 * Stop every running job of this state root (`bun scripts/stop-chats.ts`, Sova stopped for good): no
 * card. The units' stop is the service manager's; the next keeper, if any, records the ends.
 */
export async function stopAllJobs(o: { dir?: string; stopUnit?: (j: JobRecord) => Promise<void> } = {}): Promise<JobRecord[]> {
  const dir = o.dir ?? jobsDir();
  const out: JobRecord[] = [];
  for (const j of runningJobs(readAllJobs(dir))) {
    const r = await stopJob(j.sessionId, j.id, "teardown", o).catch(() => null);
    if (r) out.push(r);
  }
  return out;
}

/** A job as the pane and the catalogue show it. */
export interface JobView {
  id: string;
  sessionId: string;
  command: string;
  cwd: string;
  kind: "kept" | "requested";
  startedAt: number;
  output: string | null;
  noOutput: boolean;
  worker: string | null;
  stopping: boolean;
}

export const jobView = (j: JobRecord, worker: string | null = j.worker ?? null): JobView => ({
  id: j.id,
  sessionId: j.sessionId,
  command: j.command,
  cwd: j.cwd,
  kind: j.kind,
  startedAt: j.startedAt,
  output: j.output ?? null,
  noOutput: !!j.noOutput,
  worker,
  stopping: !!j.stop,
});

/** A chat's running jobs and its workers' (`workers`: worker session id → worker id). */
export function chatJobs(sessionId: string, workers: Map<string, string>, dir = jobsDir()): JobView[] {
  const out = runningJobs(readSessionJobs(dir, sessionId)).map((j) => jobView(j, null));
  for (const [sid, wid] of workers) out.push(...runningJobs(readSessionJobs(dir, sid)).map((j) => jobView(j, wid)));
  return out;
}

/** The jobs not yet ended, from the keeper that follows them when it serves this store; null: read the store. */
const followed = (dir: string): JobRecord[] | null => (keeper?.serves(dir) ? keeper.runningJobs() : null);

/** How many running jobs a chat has (no worker's): the session list's marker. */
export const runningJobCount = (sessionId: string, dir = jobsDir()): number => {
  const known = followed(dir);
  if (known) return known.filter((j) => j.sessionId === sessionId).length;
  return existsSync(dir) ? runningJobs(readSessionJobs(dir, sessionId)).length : 0;
};

/** Every chat's running-job count, as one listing reads it (runningJobCounts). */
export interface JobCounts {
  /** Session id → its running jobs (no worker's), only chats with at least one. */
  counts: ReadonlyMap<string, number>;
  /** Each chat's job folder as `<folder name>:<mtimeMs>`, one per line: moves with every record written.
      Empty when the keeper answers: it tells a changed count by the chat's row (sessionRowChanged). */
  stamp: string;
}

/** A folder written this recently is read again at every call: a later write in the same clock tick
    could leave its mtime where it was. */
export const JOB_FOLDER_SETTLE_MS = 2_000;
const folderReads = new Map<string, Map<string, { mtimeMs: number; running: number }>>();

/**
 * Every chat's running-job count in one pass over the jobs folder: one listing, one stat per chat
 * that ever had a job, and a chat's records read again only when its folder moved (a record is
 * written whole, by rename, so the folder's mtime moves with each) or was written within
 * JOB_FOLDER_SETTLE_MS. Counts are what runningJobCount says for each chat. While the keeper follows
 * the store (the server), it answers from what it follows and reads nothing.
 */
export function runningJobCounts(dir = jobsDir(), now = Date.now()): JobCounts {
  const known = followed(dir);
  if (known) {
    const counts = new Map<string, number>();
    for (const j of known) counts.set(j.sessionId, (counts.get(j.sessionId) ?? 0) + 1);
    return { counts, stamp: "" };
  }
  let names: Dirent[];
  try {
    names = readdirSync(dir, { withFileTypes: true });
  } catch {
    folderReads.delete(dir);
    return { counts: new Map(), stamp: "" };
  }
  const prev = folderReads.get(dir);
  const next = new Map<string, { mtimeMs: number; running: number }>();
  const counts = new Map<string, number>();
  const stamp: string[] = [];
  for (const d of names) {
    if (!d.isDirectory()) continue;
    let mtimeMs: number | null = null;
    try {
      mtimeMs = statSync(join(dir, d.name)).mtimeMs;
    } catch {
      // gone since the listing
    }
    stamp.push(`${d.name}:${mtimeMs ?? "-"}`);
    if (mtimeMs === null) continue;
    let sessionId: string;
    try {
      sessionId = decodeURIComponent(d.name);
    } catch {
      continue;
    }
    const had = prev?.get(d.name);
    const running = had && had.mtimeMs === mtimeMs && now - mtimeMs >= JOB_FOLDER_SETTLE_MS ? had.running : runningJobs(readSessionJobs(dir, sessionId)).length;
    next.set(d.name, { mtimeMs, running });
    if (running > 0) counts.set(sessionId, (counts.get(sessionId) ?? 0) + running);
  }
  folderReads.set(dir, next);
  return { counts, stamp: stamp.join("\n") };
}

/** The running jobs as the resource monitor charges them: each
    with its unit's cgroup, to the chat that left it; a worker's to its parent session as that worker
    (`ownerOf`: a worker chat's session id → its parent's session file and worker id). A job with no
    cgroup (no systemd) is not measured. Read from the keeper while it follows the store. */
export function monitorJobs(
  ownerOf: (sessionId: string) => { parentPath: string; workerId: string } | undefined,
  dir = jobsDir(),
): { cgroup: string; session: string; worker?: string }[] {
  const known = followed(dir);
  if (!known && !existsSync(dir)) return [];
  const out: { cgroup: string; session: string; worker?: string }[] = [];
  for (const j of known ?? runningJobs(readAllJobs(dir))) {
    if (!j.cgroup) continue;
    const w = ownerOf(j.sessionId);
    out.push(w ? { cgroup: j.cgroup, session: w.parentPath, worker: w.workerId } : { cgroup: j.cgroup, session: j.path });
  }
  return out;
}
