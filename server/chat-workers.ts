// The server's worker registry (al_3 stage 4, design §2.4; §app.chat-processes/workers): the one
// factory every worker, team member and hidden chat is started by, from one loadout (WorkerSpec), as a
// chat process of its own. A parent never talks to a worker's process: each start, send, abort and stop
// comes here (from the parent in this process, directly; from a parent in a process of its own, over
// its link), and each worker's events go back to whoever watches it, from a ring kept per worker. A
// record per worker, written before its process starts, outlives the server: the next one knows what
// each recorded process is.
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { isNoAnswer, NO_ANSWER, type WorkerCursor, type WorkerFeedFrame, type WorkerHost, type WorkerKind, type WorkerRef, type WorkerSpec, type WorkerStart, type WorkerState } from "../shared/chat-runtime";
import type { FrameOf } from "../shared/chat-runtime-wire";
import { CRASH_RESUME_TEXT } from "./auto-resume";
import { acquireChatHandle } from "./chat-handle";
import { isArchived } from "./archived-sessions";
import { checkHelperSpec, removals } from "./check-chat-loadout";
import { writeStoreAtomic } from "./state-file";
import type { RemoteChatHandle } from "./chat-handle-remote";
import type { ChatDeath } from "./chat-runtime/supervisor";
import { crashResumeOn, crashSkip } from "./chat-runtime/crash";
import type { InflightMarker } from "./chat-runtime/inflight";
import { sessionHolds } from "./session-holds";
import { createWorkerSession } from "./harness/pi/worker-session";
import { placedByParent } from "./chat-homes/place";
import { homeOf, membersFromRegistry, registerHomeMember, reloadHome, setHelperRecordSource } from "./chat-homes/records";
import { appendChange } from "./chat-homes/changes";
import { chatHome, hasHome, homeIdOfPath, homeOfSessionFile, homesRoot, listHomeIds } from "./chat-homes/root";
import { logAutoResume } from "./overseer-store";
import { stateRoot } from "./state-root";
import { type SeatSource, SPEC_OFF, stampFor } from "./review-callers";
import { movedOf } from "./transport/moved";
import type { ReviewSeat } from "../shared/spec-ledger";

/** Frames kept per worker for its watchers (a re-watch from a cursor replays from here). */
export const WORKER_RING_MAX = 2000;
/** A run that settled with nobody watching: after this, the parent chat is opened once to take it. */
export const UNWATCHED_SETTLE_MS = 10_000;
/** A parent that did not open for a settle is tried again after these (then it is the next server's). */
const SETTLE_RETRY_MS = [10_000, 30_000, 90_000];
/** How much of a dead worker's log its error keeps (§app.chat-processes/worker-crash). */
const DEATH_LINES = 20;
const DEATH_BYTES = 2048;

export const workersDir = () => join(stateRoot(), "chats", "workers");
/** A homed chat's helpers' records (§app.chat-homes/lifetime): `<home>/workers/`, beside their conversations. */
export const homeWorkersDir = (homeId: string) => join(chatHome(homeId), "workers");

/** A parent chat, as its link or its binding names it. */
type Parent = { sessionId: string; path: string };
type EndCause = Extract<WorkerFeedFrame, { t: "ended" }>["cause"];

export interface WorkerRecord {
  v: 1;
  chatId: string;
  path: string;
  key: string;
  kind: WorkerKind;
  parent: WorkerSpec["parent"];
  spec: WorkerSpec;
  state: WorkerRef["state"];
  ended?: { cause: EndCause; detail?: string; logTail?: string[]; at: string };
  startedAt: string;
  /** The last settle key a watcher was told of or its parent was opened for: a server that takes the
      worker back announces only a settle after it. */
  seenSettleKey?: string;
  /** Its first task while not yet taken (cleared once it is): a server that dies first leaves the
      start for the next one to finish. `from`: the session file's size when the start began. */
  task?: { text: string; key: string; from: number; images?: WorkerStart["images"] };
}

/** Where a worker's chat process runs: the router (server/chat-host.ts) does the processes. */
export interface WorkerProcesses {
  /** Start the worker chat's process and open it as that worker; its handle once open. */
  start(rec: WorkerRecord): Promise<RemoteChatHandle>;
  /** Stop its process (a kill): resolves when it is gone. */
  stop(rec: WorkerRecord): Promise<void>;
}

interface Watcher {
  fn: (f: WorkerFeedFrame) => void;
}

interface Live {
  rec: WorkerRecord;
  handle: RemoteChatHandle | null;
  /** The process its feed is from (the mirror's worker.proc), and the frames of that process. */
  proc: string | null;
  seq: number;
  ring: { cursor: WorkerCursor; event: unknown }[];
  watchers: Set<Watcher>;
  queue: WorkerState["queue"];
  lastState: string;
  lastSettledKey: string | null;
  /** Settle keys the parent chat was opened for already (once per settle). */
  opened: Set<string>;
  settleTimer: NodeJS.Timeout | null;
  /** A start or a reopen in flight. */
  opening: Promise<RemoteChatHandle> | null;
  /** Its first task being handed over (once at a time). */
  finishing: Promise<void> | null;
}

/** Kinds whose settles nobody opens the parent for: a design session reports to no one (q6). */
const SILENT_KINDS: ReadonlySet<WorkerKind> = new Set<WorkerKind>(["design", "design-coordinator", "design-describer"]);

const log = (line: string) => console.log(`[chat-workers] ${line}`);

const workerKilledListeners = new Set<(chatId: string) => void>();
/** Hear every worker chat a stop ends (never its idle stop). */
export function onWorkerKilled(fn: (chatId: string) => void): () => void {
  workerKilledListeners.add(fn);
  return () => workerKilledListeners.delete(fn);
}

function sizeOf(path: string): number {
  try {
    return statSync(path).size;
  } catch {
    return 0;
  }
}

/** The death text (§app.chat-processes/worker-crash): how it ended, then its last output. */
export function deathText(d: Pick<ChatDeath, "exit" | "signal" | "logTail">): string {
  const how = d.exit !== null ? `exit ${d.exit}` : d.signal ? `signal ${d.signal}` : "it stopped answering";
  let tail = d.logTail.filter((l) => l.trim()).slice(-DEATH_LINES).join("\n");
  if (Buffer.byteLength(tail) > DEATH_BYTES) tail = Buffer.from(tail).subarray(-DEATH_BYTES).toString("utf8").replace(/^\uFFFD+/, "");
  return `This worker's process stopped unexpectedly (${how})${tail.trim() ? `\nLast output: ${tail.trim()}` : ""}`;
}

/** A worker chat as the wake keeper sees it: who brings it back, and whether it can come back. */
export interface WakeOwner {
  parentPath: string;
  parentSessionId: string;
  workerId: string;
  /** Its process runs now. */
  running: boolean;
  /** Its record ended: how. `killed`: stopped on purpose, so nothing brings it back. */
  ended?: EndCause;
}

export class WorkerRegistry {
  private readonly live = new Map<string, Live>();
  private readonly keys = new Map<string, string>();
  private readonly starting = new Map<string, Promise<WorkerRef>>();
  private readonly dir: () => string;
  /** The real registry also keeps and reads records in chat homes (a test's own folder does not). */
  private readonly homes: boolean;
  private readonly now: () => number;

  constructor(
    private readonly procs: WorkerProcesses,
    o: {
      dir?: () => string;
      now?: () => number;
      autoResume?: () => boolean;
      openParent?: (path: string) => Promise<unknown>;
      /** Whether a parent session is archived: a report never opens it (§app.chat-processes/workers). */
      archived?: (sessionId: string) => boolean;
      logResume?: (args: { path: string; parent: string; workerId: string }, why?: string) => void;
      /** What a new worker's stamp is made from (WorkerSpec.served): its chat's Spec, and its seat in a review. */
      review?: SeatSource & { release(seat: ReviewSeat): Promise<void> };
    } = {},
  ) {
    this.dir = o.dir ?? workersDir;
    this.homes = o.dir === undefined;
    this.now = o.now ?? Date.now;
    this.autoResume = o.autoResume ?? crashResumeOn;
    this.openParent = o.openParent ?? ((path) => acquireChatHandle(path));
    this.archived = o.archived ?? isArchived;
    this.logResume = o.logResume ?? logAutoResume;
    this.review = o.review;
    for (const rec of this.readAll()) this.track(rec);
    if (this.homes) membersFromRegistry();
    // Clean Up and compression ask the registry, not the disk, whether a helper is still in use.
    // An archived chat's helpers are read when first asked about (wake): the in-use check reads them all first.
    if (this.homes)
      setHelperRecordSource(() => {
        this.wakeAll();
        return [...this.live.values()].map((l) => l.rec);
      });
  }
  private readonly review: (SeatSource & { release(seat: ReviewSeat): Promise<void> }) | undefined;
  private readonly autoResume: () => boolean;
  private readonly openParent: (path: string) => Promise<unknown>;
  private readonly archived: (sessionId: string) => boolean;
  private readonly logResume: (args: { path: string; parent: string; workerId: string }, why?: string) => void;

  // ---- records ------------------------------------------------------------------------------------

  /** A helper's record sits in the home holding its conversation (its top chat's, at any depth), else in the server's folder. */
  private dirOf(rec: Pick<WorkerRecord, "path">): string {
    const home = this.homes ? homeOfSessionFile(rec.path) : null;
    return home ? join(home, "workers") : this.dir();
  }
  private write(rec: WorkerRecord): void {
    const dir = this.dirOf(rec);
    if (dir !== this.dir()) {
      const home = homeIdOfPath(rec.path)!;
      // A home removed by its chat's Delete is never made again by a helper's late write.
      if (!hasHome(home)) return;
      // Its records (seen, signals, attachments…) go to the same home from its first write (server/chat-homes/records.ts).
      registerHomeMember(rec.chatId, home);
    }
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    const f = join(dir, `${encodeURIComponent(rec.chatId)}.json`);
    const first = dir !== this.dir() && !existsSync(f);
    writeStoreAtomic(f, `${JSON.stringify(rec)}\n`, { mode: 0o600 });
    // A new helper of a homed chat: its record and its conversation are new in that home (the change log).
    if (first) {
      const home = homeIdOfPath(rec.path)!;
      appendChange(homesRoot(), home, "workers");
      appendChange(homesRoot(), home, "sessions");
    }
  }
  /** Every record, the server's folder and every home's, all before any chat opens: server start decides "worker or
      ordinary chat" by whether a record is loaded. Finished helpers' records are kept and loaded too, except an
      archived chat's: only their names are read (each helper's home is known), the records when first asked about. */
  private readAll(): WorkerRecord[] {
    const out = this.readDir(this.dir());
    if (this.homes) out.push(...this.readHomes());
    return out;
  }
  /** Every home's records, an archived chat's deferred (wake). A home whose chat moved to another device is a safety
      copy here: its helpers aren't this server's (§app.transport/moved-row). */
  private readHomes(): WorkerRecord[] {
    const out: WorkerRecord[] = [];
    this.deferred.clear();
    for (const id of listHomeIds()) {
      if (movedOf(id)) continue;
      const dir = homeWorkersDir(id);
      if (!this.archived(id)) {
        out.push(...this.readDir(dir));
        continue;
      }
      let names: string[];
      try {
        names = readdirSync(dir);
      } catch {
        continue; // no helpers
      }
      let any = false;
      for (const n of names)
        if (n.endsWith(".json")) {
          any = true;
          try {
            registerHomeMember(decodeURIComponent(n.slice(0, -5)), id);
          } catch {
            // not a name of ours
          }
        }
      if (any) this.deferred.set(id, dir);
    }
    return out;
  }
  /** Archived chats' homes whose helpers' records are not read yet, by home id. */
  private readonly deferred = new Map<string, string>();
  private booted = false;
  /** Read the deferred records of the home holding `id` (a helper, or a chat), if it has any. */
  private wakeFor(id: string | undefined): void {
    if (!this.deferred.size || !id) return;
    const home = this.deferred.has(id) ? id : homeOf(id);
    if (home) this.wake(home);
  }
  private wake(homeId: string): void {
    const dir = this.deferred.get(homeId);
    if (dir === undefined) return;
    this.deferred.delete(homeId);
    for (const rec of this.readDir(dir)) {
      if (this.live.has(rec.chatId)) continue;
      const l = this.track(rec);
      // As settleBoot did for every record read at the start.
      if (this.booted && l.rec.state === "open") this.set(l, { state: "idle" });
    }
  }
  private wakeAll(): void {
    for (const id of [...this.deferred.keys()]) this.wake(id);
  }
  /** A home that arrived from outside (Transport): its helpers' records are tracked now, as a start would have. Records
      already tracked are left as they are. Returns how many were new. */
  adoptHome(homeId: string): number {
    if (!this.homes) return 0;
    this.deferred.delete(homeId);
    reloadHome(homeId);
    let n = 0;
    for (const rec of this.readDir(homeWorkersDir(homeId))) {
      if (this.live.has(rec.chatId)) continue;
      this.track(rec);
      n++;
    }
    return n;
  }
  /** One folder's records; a home's helpers are known to belong to it from here on. */
  private readDir(dir: string): WorkerRecord[] {
    let names: string[];
    try {
      names = readdirSync(dir);
    } catch {
      return [];
    }
    const out: WorkerRecord[] = [];
    for (const n of names) {
      if (!n.endsWith(".json")) continue;
      try {
        const rec = JSON.parse(readFileSync(join(dir, n), "utf8")) as WorkerRecord;
        if (rec?.v === 1 && rec.chatId && rec.path) {
          out.push(rec);
          const home = this.homes ? homeIdOfPath(rec.path) : null;
          if (home) registerHomeMember(rec.chatId, home);
        }
      } catch {
        // half-written or foreign: not a worker of ours
      }
    }
    return out;
  }
  private track(rec: WorkerRecord): Live {
    const l: Live = {
      rec,
      handle: null,
      proc: null,
      seq: 0,
      ring: [],
      watchers: new Set(),
      queue: { steering: [], followUp: [] },
      lastState: "",
      lastSettledKey: rec.seenSettleKey ?? null,
      opened: new Set(),
      settleTimer: null,
      opening: null,
      finishing: null,
    };
    this.live.set(rec.chatId, l);
    this.keys.set(rec.key, rec.chatId);
    return l;
  }
  private set(l: Live, patch: Partial<WorkerRecord>): void {
    l.rec = { ...l.rec, ...patch };
    this.write(l.rec);
  }

  /** The record of worker chat `chatId` (the router's launch env reads its spec). */
  record(chatId: string): WorkerRecord | undefined {
    this.wakeFor(chatId);
    return this.live.get(chatId)?.rec;
  }
  /** The records of one chat's workers, oldest first. */
  recordsOf(parentSessionId: string): WorkerRecord[] {
    this.wakeFor(parentSessionId);
    return [...this.live.values()].map((l) => l.rec).filter((r) => r.parent.sessionId === parentSessionId);
  }
  /** Whether `chatId` is a worker chat's (its process is the registry's, never an ordinary chat). */
  has(chatId: string): boolean {
    this.wakeFor(chatId);
    return this.live.has(chatId);
  }

  private ref(l: Live): WorkerRef {
    return {
      chatId: l.rec.chatId,
      sessionId: l.rec.chatId,
      sessionFile: l.rec.path,
      workerId: l.rec.parent.workerId,
      kind: l.rec.kind,
      pid: l.handle && !l.handle.closed ? l.handle.at.pid : null,
      state: l.rec.state,
    };
  }

  private get(chatId: string): Live {
    this.wakeFor(chatId);
    const l = this.live.get(chatId);
    if (!l) throw new Error(`No worker chat ${chatId} on this server.`);
    return l;
  }

  // ---- the factory --------------------------------------------------------------------------------

  /** Start a worker chat (idempotent by key): its session file, its record, its process, its task. */
  start(req: WorkerStart): Promise<WorkerRef> {
    const pending = this.starting.get(req.key);
    if (pending) return pending;
    this.wakeFor(req.spec.parent.sessionId);
    const known = this.keys.get(req.key);
    if (known) {
      const l = this.live.get(known)!;
      // A start this server or the last recorded and never finished: finished now, its ref once the task is taken.
      if (l.rec.state !== "ended" && l.rec.task) return this.finishStart(l).then(() => this.ref(l));
      return l.opening ? l.opening.then(() => this.ref(l)) : Promise.resolve(this.ref(l));
    }
    const p = this.startNew(req).finally(() => this.starting.delete(req.key));
    this.starting.set(req.key, p);
    return p;
  }

  private async startNew(asked: WorkerStart): Promise<WorkerRef> {
    // A helper of a check chat's helper has the check's limits too, by its parent's own record.
    const check = this.live.get(asked.spec.parent.sessionId)?.rec.spec.check;
    // The server's own stamp, on a start, a resume and a successor alike: before anything of the new worker exists.
    const { review: _review, succeeds: _succeeds, served: _served, ...plain } = asked.spec;
    const stamp = this.review && asked.spec.kind === "worker" ? await stampFor({ ...asked, spec: check ? { ...asked.spec, check } : asked.spec }, this.recordsOf(asked.spec.parent.sessionId), this.review) : undefined;
    const own = stamp ? { ...plain, served: stamp.served } : plain;
    const req = { ...asked, spec: check ? checkHelperSpec(own, removals(check.remove)) : own };
    // A team member created with its role and no task (§app.teams/briefing): its record and session
    // file exist, but nothing runs until its first instruction — a new chat's shape, not a worker's.
    const waitsForBrief = req.task === null && req.waitingForBrief === true;
    // A helper of a chat with a home writes into that home, at any depth (§app.chat-homes/new-chats).
    const file = createWorkerSession(placedByParent(req.session, req.spec.parent.path), req.spec.cwd);
    const rec: WorkerRecord = {
      v: 1,
      chatId: file.sessionId,
      path: file.path,
      key: req.key,
      kind: req.spec.kind,
      parent: req.spec.parent,
      spec: req.spec,
      state: "open",
      startedAt: new Date(this.now()).toISOString(),
      ...(req.task !== null ? { task: { text: req.task, key: `${req.key}:task`, from: sizeOf(file.path), ...(req.images?.length ? { images: req.images } : {}) } } : {}),
    };
    // Recorded before its process exists: a server that dies in between knows what it was.
    this.write(rec);
    const l = this.track(rec);
    try {
      // Waiting for its brief: no process, so no model call and no memory. Its first instruction
      // opens it (deliver → open), and a start that fails is reported then, in that instruction's answer.
      if (!waitsForBrief) await this.open(l);
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err);
      this.end(l, "died", { detail });
      throw err instanceof Error ? err : new Error(detail);
    }
    // The one it takes over from keeps what it recorded; the rest of its work is free again.
    if (stamp?.replaces) await this.review!.release(stamp.replaces).catch((err) => log(`${rec.chatId}: the review work of ${asked.spec.succeeds} was not taken back (${err instanceof Error ? err.message : String(err)})`));
    await this.finishStart(l);
    return this.ref(l);
  }

  /** Hand a start's first task over, once (under its key; not again if its session already holds it). */
  private finishStart(l: Live): Promise<void> {
    const task = l.rec.task;
    if (!task) return Promise.resolve();
    l.finishing ??= (async () => {
      try {
        // Taken by a process that has since gone (its receipts with it), the answer lost: its session says so.
        if (!sessionHolds(l.rec.path, task)) await this.deliver(l, { text: task.text, key: task.key, ...(task.images ? { images: task.images } : {}) });
        this.set(l, { task: undefined });
      } catch (err) {
        // Nobody holds it yet: a worker whose task was refused is stopped, never left running unowned.
        await this.stop(l.rec.chatId, "its task was not accepted");
        throw err;
      } finally {
        l.finishing = null;
      }
    })();
    return l.finishing;
  }

  /** Its process, started (or started again: an idle stop, a crash resume) and open. */
  private open(l: Live): Promise<RemoteChatHandle> {
    if (l.handle && !l.handle.closed) return Promise.resolve(l.handle);
    l.opening ??= (async () => {
      try {
        const handle = await this.procs.start(l.rec);
        this.attach(l, handle);
        if (l.rec.state !== "open") this.set(l, { state: "open" });
        return handle;
      } finally {
        l.opening = null;
      }
    })();
    return l.opening;
  }

  private async deliver(l: Live, input: { text: string; key: string; delivery?: "steer" | "followUp"; images?: WorkerStart["images"] }): Promise<{ queued: boolean }> {
    const h = await this.open(l);
    const receipt = await h.call("send", { text: input.text, key: input.key, origin: "server", report: false, ...(input.delivery ? { delivery: input.delivery } : {}), ...(input.images ? { images: input.images } : {}) });
    return { queued: receipt.queued };
  }

  async send(chatId: string, input: { text: string; delivery: "prompt" | "steer" | "followUp"; key: string; images?: WorkerStart["images"] }): Promise<{ queued: boolean }> {
    const l = this.get(chatId);
    if (l.rec.state === "ended") throw new Error(`${l.rec.parent.workerId} has ended`);
    return this.deliver(l, { text: input.text, key: input.key, ...(input.delivery === "prompt" ? {} : { delivery: input.delivery }), ...(input.images?.length ? { images: input.images } : {}) });
  }

  async abort(chatId: string): Promise<void> {
    const l = this.get(chatId);
    if (l.handle && !l.handle.closed) await l.handle.call("abort", {});
  }

  /** Kill: its process stopped, its record ended. Repeating it is harmless. */
  async stop(chatId: string, reason: string): Promise<void> {
    const l = this.live.get(chatId);
    if (!l || l.rec.state === "ended") return;
    log(`${chatId} (${l.rec.parent.workerId}): stopping (${reason})`);
    // A report still waiting to open its parent goes with it (an archived parent opens for none).
    this.cancelSettle(l);
    this.set(l, { state: "ended", ended: { cause: "killed", at: new Date(this.now()).toISOString() } });
    // Stopping a worker stops its background jobs; its idle stop doesn't (§app.background-jobs/stopping).
    for (const fn of workerKilledListeners) {
      try {
        fn(chatId);
      } catch (err) {
        log(`${chatId}: a stop listener failed: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
    await this.procs.stop(l.rec).catch((err) => log(`${chatId}: stop failed: ${err instanceof Error ? err.message : String(err)}`));
    l.handle = null;
    this.ended(l, { t: "ended", cause: "killed" });
  }

  /** The workers of parent session `parentSessionId` whose records have not ended. */
  list(parentSessionId: string): WorkerRef[] {
    this.wakeFor(parentSessionId);
    return [...this.live.values()].filter((l) => l.rec.parent.sessionId === parentSessionId && l.rec.state !== "ended").map((l) => this.ref(l));
  }

  /** Whether worker chat `chatId` runs a turn now (starting, running or compacting): what a Move waits on (§app.transport/safe-transport). */
  working(chatId: string): boolean {
    this.wakeFor(chatId);
    const l = this.live.get(chatId);
    if (!l) return false;
    const s = this.stateOf(l).status;
    return s === "running" || s === "starting";
  }

  /** Helpers being parked (a Move's switch): their process's end is no crash and no idle stop. */
  private readonly parking = new Set<string>();

  /**
   * A Move's switch (§app.transport/switch): the worker's process stopped and its record left idle, never
   * ended, so it comes back waiting on the device its chat moves to. True when it was running a turn.
   */
  async park(chatId: string): Promise<boolean> {
    this.wakeFor(chatId);
    const l = this.live.get(chatId);
    if (!l || l.rec.state === "ended") return false;
    const wasRunning = this.working(chatId);
    this.cancelSettle(l);
    this.parking.add(chatId);
    try {
      if (l.handle && !l.handle.closed) await this.procs.stop(l.rec).catch((err) => log(`${chatId}: park stop failed: ${err instanceof Error ? err.message : String(err)}`));
      l.handle = null;
      if (l.rec.state !== "idle") this.set(l, { state: "idle" });
      this.broadcast(l, { t: "ended", cause: "idle" });
      this.stateChanged(l);
    } finally {
      this.parking.delete(chatId);
    }
    return wasRunning;
  }

  /** Every helper whose record hasn't ended (a Chats folder move parks them all: §app.chat-homes/chats-folder). */
  unendedIds(): string[] {
    return [...this.live.values()].filter((l) => l.rec.state !== "ended").map((l) => l.rec.chatId);
  }

  /**
   * After a Chats folder move switched the homes root: every helper whose record was read from a home of `oldRoot`
   * leaves memory, and every home's records are read again from the current root (their paths rewritten by the move).
   * Returns how many records are tracked from the homes now.
   */
  rehome(oldRoot: string): number {
    if (!this.homes) return 0;
    for (const [id, l] of this.live) {
      if (!l.rec.path.startsWith(oldRoot + "/")) continue;
      this.cancelSettle(l);
      this.live.delete(id);
      this.keys.delete(l.rec.key);
    }
    let n = 0;
    for (const rec of this.readHomes()) {
      if (this.live.has(rec.chatId)) continue;
      this.track(rec);
      n++;
    }
    membersFromRegistry();
    return n;
  }

  /** After a Move: these helpers leave this server's memory; their records' files stay as they are (the safety copy). */
  forget(chatIds: readonly string[]): void {
    for (const id of chatIds) {
      const l = this.live.get(id);
      if (!l) continue;
      this.cancelSettle(l);
      this.live.delete(id);
      this.keys.delete(l.rec.key);
    }
  }

  /** Stop every worker under parent session `parentSessionId` (it was archived or deleted), at any depth: a level at a
      time, so one that is still running can't start another behind the walk. */
  async stopAllOf(parentSessionId: string, reason: string): Promise<void> {
    this.wakeFor(parentSessionId);
    const seen = new Set<string>([parentSessionId]);
    for (let level = [parentSessionId]; level.length; ) {
      const mine = [...this.live.values()].filter((l) => level.includes(l.rec.parent.sessionId) && !seen.has(l.rec.chatId));
      // Every report still waiting to open the parent, an ended worker's included.
      for (const l of mine) this.cancelSettle(l), seen.add(l.rec.chatId);
      await Promise.all(mine.filter((l) => l.rec.state !== "ended").map((l) => this.stop(l.rec.chatId, reason)));
      level = mine.map((l) => l.rec.chatId);
    }
  }

  /** The keeper's view of worker chat `chatId`, if it is one. */
  wakeOwner(chatId: string): WakeOwner | undefined {
    this.wakeFor(chatId);
    const l = this.live.get(chatId);
    if (!l) return undefined;
    return {
      parentPath: l.rec.parent.path,
      parentSessionId: l.rec.parent.sessionId,
      workerId: l.rec.parent.workerId,
      running: !!l.handle && !l.handle.closed,
      ...(l.rec.state === "ended" && l.rec.ended ? { ended: l.rec.ended.cause } : {}),
    };
  }

  /** Start a stopped worker's process under its recorded loadout: nothing is sent to it. */
  async reopen(chatId: string): Promise<void> {
    const l = this.get(chatId);
    if (l.rec.state === "ended") throw new Error(`${l.rec.parent.workerId} has ended`);
    await this.open(l);
  }

  /** Every worker chat of parent session `parentSessionId`, ended ones too. */
  chatsOf(parentSessionId: string): string[] {
    this.wakeFor(parentSessionId);
    return [...this.live.values()].filter((l) => l.rec.parent.sessionId === parentSessionId).map((l) => l.rec.chatId);
  }

  // ---- the feed -----------------------------------------------------------------------------------

  /**
   * Watch worker `chatId`: from `cursor` (the frames after it, from this ring or the process's own, or
   * a gap), then its state, then each frame as it comes. Returns the unwatch.
   */
  watch(chatId: string, cursor: WorkerCursor | null, fn: (f: WorkerFeedFrame) => void): () => void {
    const l = this.get(chatId);
    const w: Watcher = { fn };
    l.watchers.add(w);
    if (l.settleTimer) {
      clearTimeout(l.settleTimer);
      l.settleTimer = null;
    }
    if (l.lastSettledKey) this.seen(l, l.lastSettledKey);
    const emit = (f: WorkerFeedFrame) => {
      if (l.watchers.has(w)) safe(w.fn, f);
    };
    const tail = () => {
      emit({ t: "state", cursor: { proc: l.proc ?? "", seq: l.seq }, state: this.stateOf(l) });
      const e = l.rec.ended;
      if (l.rec.state !== "ended" || !e) return;
      // An older server's record of a worker it stopped with itself (it ran workers as its children).
      const legacy = (e.cause as string) === "server-stopped";
      const detail = legacy ? "Sova's server stopped this worker with it" : e.detail;
      emit({ t: "ended", cause: legacy ? "died" : e.cause, ...(detail ? { detail } : {}), ...(e.logTail ? { logTail: e.logTail } : {}) });
    };
    if (!cursor || !l.proc) {
      if (cursor) emit({ t: "gap" });
      tail();
    } else if (cursor.proc !== l.proc) {
      emit({ t: "gap" });
      tail();
    } else {
      const oldest = l.ring[0]?.cursor.seq ?? l.seq + 1;
      if (cursor.seq + 1 >= oldest) {
        for (const f of l.ring) if (f.cursor.seq > cursor.seq) emit({ t: "event", cursor: f.cursor, event: f.event });
        tail();
      } else if (l.handle && !l.handle.closed) {
        // Older than this ring: the process's own may still have it. Frames that come meanwhile wait.
        const waiting: WorkerFeedFrame[] = [];
        const hold = (f: WorkerFeedFrame) => void waiting.push(f);
        w.fn = hold;
        void l.handle
          .call("feedSince", { proc: cursor.proc, seq: cursor.seq })
          .catch(() => ({ gap: true as const }))
          .then((r) => {
            if (!l.watchers.has(w)) return;
            w.fn = fn;
            if ("gap" in r) emit({ t: "gap" });
            else for (const f of r.frames) if (f.cursor.seq < oldest) emit({ t: "event", cursor: f.cursor, event: f.event });
            for (const f of l.ring) if (f.cursor.seq > cursor.seq) emit({ t: "event", cursor: f.cursor, event: f.event });
            const seen = l.ring.at(-1)?.cursor.seq ?? 0;
            for (const f of waiting) if (f.t !== "event" || f.cursor.seq > seen) emit(f);
            tail();
          });
      } else {
        emit({ t: "gap" });
        tail();
      }
    }
    return () => void l.watchers.delete(w);
  }

  private broadcast(l: Live, f: WorkerFeedFrame): void {
    for (const w of [...l.watchers]) safe(w.fn, f);
  }

  /** The worker as its watchers see it, from its process's mirror and its record. */
  private stateOf(l: Live): WorkerState {
    const m = l.handle && !l.handle.closed ? l.handle.mirror : null;
    const status: WorkerState["status"] =
      l.rec.state === "ended" ? "ended" : l.opening && !m ? "starting" : !m ? "idle" : m.running || m.starting || m.compacting ? "running" : "idle";
    return {
      status,
      sessionId: l.rec.chatId,
      sessionFile: l.rec.path,
      pid: m ? l.handle!.at.pid : null,
      model: m?.model?.ref ?? l.rec.spec.model,
      thinking: m?.thinking ?? l.rec.spec.thinking,
      lastSettled: m?.worker?.lastSettled ?? null,
      ...(m?.streamTrip ? { trip: m.streamTrip.detail } : {}),
      queue: l.queue,
      ...(m?.worker?.keys ? { keys: true as const } : {}),
    };
  }

  private stateChanged(l: Live): void {
    const state = this.stateOf(l);
    const json = JSON.stringify(state);
    if (json === l.lastState) return;
    l.lastState = json;
    this.broadcast(l, { t: "state", cursor: { proc: l.proc ?? "", seq: l.seq }, state });
    const key = state.lastSettled?.key ?? null;
    if (key && key !== l.lastSettledKey) {
      l.lastSettledKey = key;
      if (l.watchers.size) this.seen(l, key);
      else this.unwatchedSettle(l, key);
    }
  }

  private cancelSettle(l: Live): void {
    if (l.settleTimer) clearTimeout(l.settleTimer);
    l.settleTimer = null;
  }

  private seen(l: Live, key: string): void {
    if (l.rec.seenSettleKey !== key) this.set(l, { seenSettleKey: key });
  }

  /** A run settled and nobody watches: after a while, the parent chat is opened (once per settle)
      so its manager reattaches and takes the report. */
  private unwatchedSettle(l: Live, key: string, retry = 0): void {
    if (l.watchers.size || l.opened.has(key)) return;
    // Nothing reports to the main chat for these: a settle never opens the parent.
    if (SILENT_KINDS.has(l.rec.kind)) return;
    if (this.archived(l.rec.parent.sessionId)) return;
    if (l.settleTimer) clearTimeout(l.settleTimer);
    l.settleTimer = setTimeout(
      () => {
        l.settleTimer = null;
        if (l.watchers.size || l.opened.has(key) || l.lastSettledKey !== key) return;
        // Archived meanwhile: an archived parent is never opened for a report.
        if (this.archived(l.rec.parent.sessionId)) return;
        // Seen only once the parent opened: a failed open is tried again, and after the last try left to the next server.
        l.opened.add(key);
        log(`${l.rec.chatId} (${l.rec.parent.workerId}) settled with nobody watching: opening its parent`);
        this.openParent(l.rec.parent.path).then(
          () => this.seen(l, key),
          (err) => {
            l.opened.delete(key);
            log(`its parent ${l.rec.parent.path} did not open: ${err instanceof Error ? err.message : String(err)}`);
            if (retry < SETTLE_RETRY_MS.length) this.unwatchedSettle(l, key, retry + 1);
          },
        );
      },
      retry ? SETTLE_RETRY_MS[retry - 1]! : UNWATCHED_SETTLE_MS,
    );
    l.settleTimer.unref?.();
  }

  // ---- what the router tells it -------------------------------------------------------------------

  /** A worker chat's process is linked (its start, a take-back after a restart, a reload's replacement). */
  attach(l: Live | string, handle: RemoteChatHandle): void {
    const live = typeof l === "string" ? this.live.get(l) : l;
    if (!live) return;
    live.handle = handle;
    this.noteProc(live);
    this.stateChanged(live);
  }

  /** A process this server took back whose mirror says it is a worker (a server restart): the record's. */
  adopt(handle: RemoteChatHandle): boolean {
    this.wakeFor(handle.mirror.sessionId);
    const l = this.live.get(handle.mirror.sessionId);
    if (!l) return false;
    this.attach(l, handle);
    return true;
  }

  private noteProc(l: Live): void {
    const w = l.handle?.mirror.worker;
    const proc = w?.proc ?? null;
    if (!proc) return;
    // The process's feed is past what this server got (a take-back, or frames sent while no server was
    // linked): this ring starts there, so an older cursor reads the process's own ring (feedSince).
    const seq = typeof w?.seq === "number" ? w.seq : 0;
    if (proc === l.proc) {
      if (seq > l.seq) {
        l.seq = seq;
        l.ring = [];
        // A watcher missed them: it resyncs from its file and the next state.
        this.broadcast(l, { t: "gap" });
      }
      return;
    }
    if (l.proc) this.broadcast(l, { t: "ended", cause: "reload" });
    l.proc = proc;
    l.seq = seq;
    l.ring = [];
  }

  /** A worker chat's mirror changed. */
  onState(handle: RemoteChatHandle): void {
    const l = this.live.get(handle.mirror.sessionId);
    if (!l || l.handle !== handle) return;
    this.noteProc(l);
    this.stateChanged(l);
  }

  /** One frame of a worker chat's feed. */
  onFeed(handle: RemoteChatHandle, f: FrameOf<"feed">): void {
    const l = this.live.get(handle.mirror.sessionId);
    if (!l) return;
    if (f.cursor.proc !== l.proc) {
      if (l.proc) this.broadcast(l, { t: "ended", cause: "reload" });
      l.proc = f.cursor.proc;
      l.ring = [];
      l.seq = 0;
    }
    if (f.cursor.seq <= l.seq) return;
    l.seq = f.cursor.seq;
    l.ring.push({ cursor: f.cursor, event: f.event });
    if (l.ring.length > WORKER_RING_MAX) l.ring.splice(0, l.ring.length - WORKER_RING_MAX);
    const ev = f.event as { type?: string; steering?: unknown; followUp?: unknown };
    if (ev?.type === "queue_update") l.queue = { steering: strings(ev.steering), followUp: strings(ev.followUp) };
    this.broadcast(l, { t: "event", cursor: f.cursor, event: f.event });
    if (ev?.type === "queue_update") this.stateChanged(l);
  }

  /** Its process ended on purpose (it said why), or the supervisor stopped it as idle. */
  onExit(chatId: string, cause: string): void {
    const l = this.live.get(chatId);
    if (!l || l.rec.state === "ended") return;
    if (this.parking.has(chatId)) return; // parked for a Move: park() records it idle
    if (cause === "reload") return; // the replacement takes the handle over
    l.handle = null;
    if (cause === "archived") return; // a stop the registry asked for: stop() records it
    // An idle stop, an operator's, a close: the worker waits, and its next instruction reopens it.
    this.waitIdle(l);
  }

  private waitIdle(l: Live): void {
    this.set(l, { state: "idle" });
    this.broadcast(l, { t: "ended", cause: "idle" });
    this.stateChanged(l);
  }

  /**
   * Its process died (§app.chat-processes/worker-crash), under the one crash rule (crashSkip): a run
   * in flight is continued once; with none it waits idle; otherwise it ends with the death text.
   */
  died(d: ChatDeath, marker: InflightMarker | null): void {
    const l = this.live.get(d.chatId);
    if (!l || l.rec.state === "ended") return;
    if (this.parking.has(d.chatId)) return; // parked for a Move: park() records it idle
    // A reopen is in flight (this death's resume, or a late second report of the same death): the
    // process now starting is not the one that died.
    if (l.opening) return log(`${d.chatId}: a death reported while it reopens; ignored`);
    l.handle = null;
    const detail = deathText(d);
    const logTail = d.logTail.slice(-DEATH_LINES);
    const args = { path: l.rec.path, parent: l.rec.parent.path, workerId: l.rec.parent.workerId };
    const why = crashSkip(marker, this.autoResume());
    if (why === "no run in flight") {
      log(`${d.chatId} (${l.rec.parent.workerId}) died idle (${detail.split("\n")[0]}): it waits for its next instruction`);
      this.logResume(args, why);
      return this.waitIdle(l);
    }
    if (!why) {
      log(`${d.chatId} (${l.rec.parent.workerId}) died mid-run: reopening it once to continue`);
      this.broadcast(l, { t: "ended", cause: "died", detail, logTail, resuming: true });
      void (async () => {
        const h = await this.open(l);
        await h.call("markResuming", {});
        await h.call("send", { text: CRASH_RESUME_TEXT, key: `${l.rec.key}:crash:${d.at}`, origin: "server", report: false });
      })().then(
        () => this.logResume(args),
        (err) => {
          const msg = err instanceof Error ? err.message : String(err);
          log(`${d.chatId}: the crash resume failed: ${msg}`);
          this.logResume(args, `reopen failed: ${msg}`);
          this.end(l, "died", { detail, logTail });
        },
      );
      return;
    }
    this.logResume(args, why);
    this.end(l, "died", { detail, logTail });
  }

  /** At boot, after the take-back: a record with no process that ended in order waits, idle. */
  settleBoot(): void {
    this.booted = true;
    for (const l of this.live.values()) {
      if (l.rec.state === "ended" || l.opening || (l.handle && !l.handle.closed)) continue;
      if (l.rec.state === "open") this.set(l, { state: "idle" });
    }
  }

  private end(l: Live, cause: EndCause, o: { detail?: string; logTail?: string[] }): void {
    this.set(l, { state: "ended", ended: { cause, ...(o.detail ? { detail: o.detail } : {}), ...(o.logTail?.length ? { logTail: o.logTail } : {}), at: new Date(this.now()).toISOString() } });
    this.ended(l, { t: "ended", cause, ...(o.detail ? { detail: o.detail } : {}), ...(o.logTail?.length ? { logTail: o.logTail } : {}) });
  }

  private ended(l: Live, f: Extract<WorkerFeedFrame, { t: "ended" }>): void {
    this.broadcast(l, f);
    this.stateChanged(l);
  }

  // ---- hosts --------------------------------------------------------------------------------------

  /** A parent reaches its own workers only: worker ids repeat in every session. The parent is the
      one its link or its binding names, never what a request says. */
  private mine(parent: Parent, chatId: string): string {
    const l = this.live.get(chatId);
    if (!l || l.rec.parent.sessionId !== parent.sessionId) throw new Error(`No worker chat ${chatId} for this session.`);
    return chatId;
  }
  private async startFor(parent: Parent, req: WorkerStart): Promise<WorkerRef> {
    const p = req?.spec?.parent;
    if (!p || p.sessionId !== parent.sessionId) throw new Error("A worker chat is started by its own parent session only.");
    const known = this.keys.get(req.key);
    if (known) this.mine(parent, known);
    // Its parent's file as the link or binding names it (canonical), never as the request spells it.
    return this.start(p.path === parent.path ? req : { ...req, spec: { ...req.spec, parent: { ...p, path: parent.path } } });
  }

  /** Why this chat gets no seat for a review, or null: what a start of it would be refused for, asked before one. */
  private async reviewRefusal(parent: Parent, review: NonNullable<WorkerSpec["review"]>): Promise<string | null> {
    if (!this.review) return null;
    if (!this.review.specOn(parent.path)) return SPEC_OFF;
    const got = await this.review.seat(parent, review);
    return "refused" in got ? got.refused : null;
  }

  /** The worker host of a parent chat in this process. */
  bind(parent: Parent): WorkerHost {
    return {
      start: (req) => this.startFor(parent, req),
      review: (review) => this.reviewRefusal(parent, review),
      send: async (chatId, input) => this.send(this.mine(parent, chatId), input),
      abort: async (chatId) => this.abort(this.mine(parent, chatId)),
      stop: async (chatId, reason) => this.stop(this.mine(parent, chatId), reason),
      watch: (chatId, cursor, fn) => this.watch(this.mine(parent, chatId), cursor, fn),
      list: async () => this.list(parent.sessionId),
    };
  }

  /** Per parent chat process: its watches, by worker chat. */
  private readonly parentWatches = new Map<RemoteChatHandle, Map<string, () => void>>();

  /** A `wk` frame of a parent chat in a process of its own: run, then answered on its link. */
  serve(parent: RemoteChatHandle, f: FrameOf<"wk"> | FrameOf<"wk.watch"> | FrameOf<"wk.unwatch">): void {
    const who: Parent = { sessionId: parent.mirror.sessionId, path: parent.path };
    if (f.t === "wk.watch") {
      let mine = this.parentWatches.get(parent);
      if (!mine) this.parentWatches.set(parent, (mine = new Map()));
      mine.get(f.chatId)?.();
      try {
        mine.set(f.chatId, this.watch(this.mine(who, f.chatId), f.cursor, (frame) => parent.sendWorker({ t: "wk.feed", chatId: f.chatId, frame })));
      } catch (err) {
        parent.sendWorker({ t: "wk.feed", chatId: f.chatId, frame: { t: "ended", cause: "died", detail: err instanceof Error ? err.message : String(err) } });
      }
      return;
    }
    if (f.t === "wk.unwatch") {
      const mine = this.parentWatches.get(parent);
      mine?.get(f.chatId)?.();
      mine?.delete(f.chatId);
      return;
    }
    const a = (f.args ?? {}) as Record<string, unknown>;
    const run = async (): Promise<unknown> => {
      switch (f.op) {
        case "start":
          return this.startFor(who, a as unknown as WorkerStart);
        case "review":
          return this.reviewRefusal(who, a.review as NonNullable<WorkerSpec["review"]>);
        case "send":
          return this.send(this.mine(who, String(a.chatId)), a.input as Parameters<WorkerRegistry["send"]>[1]);
        case "abort":
          return this.abort(this.mine(who, String(a.chatId)));
        case "stop":
          return this.stop(this.mine(who, String(a.chatId)), String(a.reason ?? "stopped"));
        case "list":
          return this.list(who.sessionId);
      }
    };
    void run().then(
      (result) => parent.sendWorker({ t: "wk.result", id: f.id, ok: true, result: result ?? null }),
      (err) => {
        const message = err instanceof Error ? err.message : String(err);
        parent.sendWorker({ t: "wk.result", id: f.id, ok: false, error: { message, ...(isNoAnswer(err) ? { code: NO_ANSWER } : {}) } });
      },
    );
  }

  /** A parent chat's link ended (or its process is gone): its watches go (its next control asks again). */
  parentUnlinked(parent: RemoteChatHandle): void {
    for (const off of this.parentWatches.get(parent)?.values() ?? []) off();
    this.parentWatches.delete(parent);
  }
}

function safe(fn: (f: WorkerFeedFrame) => void, f: WorkerFeedFrame): void {
  try {
    fn(f);
  } catch (err) {
    console.error("[chat-workers] watcher failed", err);
  }
}

const strings = (v: unknown): string[] => (Array.isArray(v) ? v.map((x) => String(x)) : []);
