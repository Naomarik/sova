/**
 * The agents' CPU limit on this Mac, one per server (server/agent-cpu.ts turns it on and off; throttler.ts holds it).
 * The launchers call in here, and every call is a no-op while the limit is off, so with it off everything runs as it
 * always did:
 *
 * - qos.ts's clamp is on exactly while the limit holds here.
 * - `addProvider` / `register` / `release`: the units the throttler holds.
 * - `afterTerm`: every kill path, right after its SIGTERM, so a paused process acts on it.
 * - `openWindow`: what the limit did over a merge queue step, for the time-out rule.
 */
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { stateRoot } from "../state-root";
import { loadLibproc } from "./libproc";
import { setQosOn } from "./qos";
import { resumeRecorded, Throttler, TICK_MS, type PausedEntry, type PausedStore, type ProcReader, type UnitProvider, type UnitReg, type WindowStats } from "./throttler";

export const PAUSED_FILE = "agent-cpu-paused.json";

const log = (line: string) => console.log(`[agent-cpu] ${line}`);

/** The paused set's file: a JSON list, written whole (temp file, then rename); an empty list removes it. */
export function fileStore(file: () => string): PausedStore {
  return {
    read() {
      try {
        const v = JSON.parse(readFileSync(file(), "utf8")) as { paused?: PausedEntry[] } | null;
        return (v?.paused ?? []).filter((e) => Number.isInteger(e?.pid) && e.pid > 1 && typeof e.start === "number");
      } catch {
        return [];
      }
    },
    write(entries) {
      const f = file();
      if (!entries.length) return rmSync(f, { force: true });
      mkdirSync(dirname(f), { recursive: true });
      const tmp = `${f}.${process.pid}.tmp`;
      writeFileSync(tmp, `${JSON.stringify({ paused: entries })}\n`, { mode: 0o600 });
      renameSync(tmp, f);
    },
  };
}

export const pausedFile = (): string => join(stateRoot(), PAUSED_FILE);

export interface MacCpuDeps {
  reader: () => ProcReader | null;
  store: PausedStore;
  now: () => number;
  /** Starts the throttler's timer; answers its stop. */
  every: (ms: number, fn: () => void) => () => void;
}

const realEvery = (ms: number, fn: () => void) => {
  const t = setInterval(fn, ms);
  t.unref?.();
  return () => clearInterval(t);
};

export class MacCpu {
  private t: Throttler | null = null;
  private stopTimer: (() => void) | null = null;
  private readonly providers = new Map<string, UnitProvider>();
  private readonly d: MacCpuDeps;
  /** Its exit hook while the throttler holds (nothing stays paused past this server), removed when it goes off. */
  private exitHook: (() => void) | null = null;

  constructor(deps: Partial<MacCpuDeps> = {}) {
    this.d = { reader: loadLibproc, store: fileStore(pausedFile), now: Date.now, every: realEvery, ...deps };
  }

  /** Whether this computer's process table can be read (macOS, on Bun). */
  readable(): boolean {
    return this.d.reader() !== null;
  }

  /** The limit in force, in cores, or null. */
  cores(): number | null {
    return this.t?.limit() ?? null;
  }

  /** The merge queue steps the throttler holds as landings now (server/agent-cpu.ts's hold fact, for the notices). */
  landings(): number {
    return this.t?.landings() ?? 0;
  }

  /** Hold the agents to `cores`, or let them go (null); `heldShare`: what the agents keep at most while a merge queue
      step runs — a quarter of it while the step wants CPU, checks first (Throttler.setCores). False when the process
      table can't be read. */
  set(cores: number | null, heldShare?: number): boolean {
    if (cores === null) {
      // Off: everything paused runs again, the paused set's file goes, and the throttler, its timer and its exit hook
      // go with it, so nothing of the limit runs any more (§app.load-priority/ceiling: off means off).
      this.stopTimer?.();
      this.stopTimer = null;
      this.t?.setCores(null);
      this.t = null;
      if (this.exitHook) process.off("exit", this.exitHook);
      this.exitHook = null;
      setQosOn(false);
      return true;
    }
    if (!this.t) {
      const reader = this.d.reader();
      if (!reader) return false;
      this.t = new Throttler({ reader, now: this.d.now, paused: this.d.store, selfPid: process.pid, uid: process.getuid?.() ?? 0, log });
      for (const p of this.providers.values()) this.t.addProvider(p);
    }
    this.t.setCores(cores, heldShare);
    setQosOn(true);
    this.stopTimer ??= this.d.every(TICK_MS, () => this.t?.tick());
    if (!this.exitHook) {
      // Nothing stays paused past this server, whatever ends it short of SIGKILL (the next start covers that).
      this.exitHook = () => this.t?.continueAll(true);
      process.once("exit", this.exitHook);
    }
    return true;
  }

  /** A detached driver's records: read at every scan, whether or not the limit is on yet. */
  addProvider(p: UnitProvider): void {
    this.providers.set(p.key, p);
    this.t?.addProvider(p);
  }

  register(reg: UnitReg): void {
    if (this.cores() !== null) this.t!.register(reg);
  }

  release(id: string): void {
    this.t?.release(id);
  }

  afterTerm(pids: readonly number[]): void {
    if (pids.length) this.t?.afterTerm(pids);
  }

  openWindow(id: string): { end(): WindowStats } {
    if (this.cores() === null) return { end: () => ({ othersNs: 0, heldMs: 0, ownNs: 0 }) };
    return this.t!.openWindow(id);
  }

  /** Continue everything now (the paused set's file cleared too). */
  continueAll(): void {
    this.t?.continueAll(true);
  }

  /**
   * The server is stopping (a restart, Update Sova, the operator): everything it paused runs again now and nothing is
   * paused after, as Linux lifts its hold on the way out. The chats run on past the server, so none is left waiting
   * on the next start (which also continues what a SIGKILL left: resumeLeftover). What it continued.
   */
  letGo(): number {
    // Never on: nothing to let go of.
    if (!this.t) return 0;
    const paused = this.t.snapshot().paused.length;
    this.set(null);
    if (paused) log(`continued ${paused} paused process(es) on the way out`);
    return paused;
  }

  /** At a server's start: what a server before this one left paused (killed with SIGKILL, or a crash) is continued. */
  resumeLeftover(): number[] {
    // Nothing recorded: the process table is never opened.
    if (!this.d.store.read().length) return [];
    const reader = this.d.reader();
    if (!reader) return [];
    const done = resumeRecorded(reader, this.d.store);
    if (done.length) log(`continued ${done.length} process(es) an earlier server left paused`);
    return done;
  }

  /** Tests: the throttler, to tick it by hand. */
  throttler(): Throttler | null {
    return this.t;
  }
}

let shared: MacCpu | null = null;
export const macCpu = (): MacCpu => (shared ??= new MacCpu());
/** Tests: another (null: a fresh real one at the next call). */
export const setMacCpuForTest = (m: MacCpu | null): void => void (shared = m);
