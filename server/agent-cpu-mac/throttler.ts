/**
 * The agents' CPU limit on macOS (Settings → General, server/agent-cpu.ts): "Agents may use at most N of M cores",
 * held by Sova itself, since macOS has no group CPU cap a user process can set (no cgroups; RLIMIT_CPU limits total
 * seconds; QoS clamps and nice are priority only). While the limit is on, this throttler measures every unit Sova
 * started under it and pauses them in short slices (SIGSTOP, then SIGCONT) so that together they use at most N cores
 * on average: a token bucket refilled at N cores, as systemd's CPUQuota does on Linux.
 *
 * - **Units.** Each launcher hands over the units it starts: a chat or worker process and a project service or its
 *   waited-for runs ("agent"), a merge queue step or the page build after landings ("landing"). A unit is its
 *   leader's session, everything that descends from a member, every session a member opened, every session its
 *   chat's commands noted (sessions.ts: a bash command is a session of its own, and its background processes keep
 *   that session after their shell is gone and launchd has adopted them) once the throttler finds it the unit's (a note
 *   is anyone's to write: its shell descends from the unit, or it is gone and left only fresh orphans), and any
 *   process whose environment names one of its chats (SOVA_CHAT_ID, or PI_SESSION_ID, which pi gives every bash
 *   command; macOS shows the environment of programs other than its own only). A process that starts a session of its own with a cleared environment
 *   escapes; so does what macOS services start (open, launchctl, Docker's VM).
 * - **Landings first.** While a merge queue step runs, the agents together get what the step does not use, at most
 *   three quarters of the limit (HELD_SHARE, as Linux holds their slices) and at least a quarter while the step is
 *   held back (checks first, as Linux's weights give them), the landing getting the rest, all of it when the agents
 *   are idle. Otherwise agents are paused before landings, and the landings' own bucket pauses them only when they
 *   alone go over N.
 * - **Fail open.** A member paused for MAX_STOP_MS runs a tick (then may pause again) as long as the limit can pay for
 *   it; many busy processes far over a small limit take turns instead, so those runs never take it past the cap. A
 *   tick that comes late (the server's loop was held up) continues everything and pauses nothing; counting starts
 *   afresh at the next tick.
 * - **Signals.** One per pid, never to a group: a unit is paused parents first and continued children first, so no
 *   process group is orphaned while stopped (the kernel would send it SIGHUP). Never the server, nothing it didn't
 *   start as a unit, nothing traced (a debugger holds it), nothing a kill path has already sent SIGTERM.
 * - **Crash safety.** Before each pause the paused set (pid and start time) is written to a file in the state root;
 *   at the next server start everything in it that is still the same process is continued (resumeRecorded).
 *
 * Over a merge queue step it also measures what the time-out rule (server/merge-queue/cpu-limit.ts) asks of Linux's
 * cgroup counters: the CPU the agents used, how long the limit held the landings back (never the pauses that only keep
 * the agents to their share), and the step's own CPU.
 *
 * Everything outside (the process table, the signal function, the clock, the paused-set file) is injected: tests
 * never signal a process they didn't start.
 */

/** One process, as the throttler reads it. */
export interface ProcInfo {
  pid: number;
  ppid: number;
  pgid: number;
  sid: number;
  uid: number;
  /** In state T (stopped). */
  stopped: boolean;
  zombie: boolean;
  /** Being traced (a debugger): never signalled. */
  traced: boolean;
  /** When it started, ms since the epoch. */
  start: number;
}

/** The process table (libproc.ts on macOS; a stand-in in tests). */
export interface ProcReader {
  pids(): number[];
  /** null: gone or unreadable. */
  info(pid: number): ProcInfo | null;
  /** Its CPU time and its reaped children's, ns; null when gone. */
  cpuNs(pid: number): number | null;
  /** The named variables of its environment; null when unreadable. */
  env(pid: number, keys: readonly string[]): Record<string, string> | null;
  /** Its arguments and whole environment (`KEY=value`); null when unreadable. Not every stand-in reads them. */
  args?(pid: number): { argv: string[]; env: string[] } | null;
  kill(pid: number, sig: "SIGSTOP" | "SIGCONT"): void;
}

export type UnitKind = "agent" | "landing";

/** A unit handed to the throttler. */
export interface UnitReg {
  id: string;
  kind: UnitKind;
  /** Its leader (a session leader: Sova starts each unit detached). */
  pid: number;
  /** When it was started (ms); a process on that pid that started more than START_SLACK_MS away is another one. */
  startedAt?: number;
  /** The chat ids whose environment tag marks its processes. */
  tags?: readonly string[];
  /** Its commands' notes of their sessions (sessions.ts), read at each scan. */
  sessions?: () => SessionNote[];
  /** A note whose session is over, or whose pid is another process's now. */
  forget?: (pid: number) => void;
  /** The throttler took it on (its commands note their sessions from now), and let it go (no more notes). */
  open?: () => void;
  close?: () => void;
}

/** A command's note of its session: its shell's pid, and when the note was written (ms). */
export interface SessionNote {
  pid: number;
  at: number;
}

/** A source of units read at each scan: a detached driver's records. */
export interface UnitProvider {
  key: string;
  units(): UnitReg[];
}

/** One entry of the paused set's file. */
export interface PausedEntry {
  pid: number;
  start: number;
}

export interface PausedStore {
  read(): PausedEntry[];
  /** Whole or not at all; an empty list clears it. */
  write(entries: PausedEntry[]): void;
}

/** What the limit did over one unit's run (a merge queue step), for the time-out rule. */
export interface WindowStats {
  /** The agents' CPU over it (not the unit's own), ns. */
  othersNs: number;
  /** How long the throttler held a landing (a step) paused over it, ms: the limit holding the step back, as Linux's
      `throttled_usec` of the whole limit; never the pauses that only keep the agents to their share. */
  heldMs: number;
  /** The unit's own CPU over it, ns. */
  ownNs: number;
}

export interface ThrottlerDeps {
  reader: ProcReader;
  now: () => number;
  paused: PausedStore;
  selfPid: number;
  uid: number;
  log?: (line: string) => void;
  tickMs?: number;
  scanMs?: number;
  maxStopMs?: number;
  burstMs?: number;
  debtMs?: number;
}

export const TICK_MS = 25;
/** How often the process table is read whole (membership); between scans only members' CPU is read. */
export const SCAN_MS = 250;
/** The longest a member stays paused at a time, while the limit can pay for a tick each (rotate). */
export const MAX_STOP_MS = 500;
/** A tick this late continues everything first. */
export const LATE_TICKS = 4;
/** Unused budget kept, per core of the limit (a short burst after a quiet spell). */
export const BURST_MS = 100;
/** Overuse carried, per core of the limit (a fork storm between scans, a forced run). */
export const DEBT_MS = 1_000;
/** A unit's record is written within moments of its leader's start. */
export const START_SLACK_MS = 2_000;
/** A command notes its session after its shell's startup files: at most this long after the shell started. */
export const NOTE_AFTER_START_MS = 60_000;
/** What a command's shell left behind started at most this long before the scan before the one that read its note. */
export const ORPHAN_SLACK_MS = 500;
/** The environment variables that tag a chat's processes. */
export const TAG_KEYS = ["SOVA_CHAT_ID", "PI_SESSION_ID"] as const;
/** The paused set's file is cleared once nothing has been paused for this long. */
const CLEAR_AFTER_MS = 2_000;

interface Member {
  pid: number;
  start: number;
  ppid: number;
  pgid: number;
  sid: number;
  /** Its CPU (own and reaped children's) at the last reading, ns. */
  last: number;
  /** The cores it used over the last tick it ran whole (-1: not yet seen running). */
  rate: number;
  depth: number;
}

interface Unit {
  reg: UnitReg;
  /** It came from a provider's records (not handed over by a launcher). */
  listed?: boolean;
  /** A scan has looked for it. */
  seen?: boolean;
  sids: Set<number>;
  /** Its notes the throttler found to be its own: the noted pid → that shell's start (-1: gone when found). */
  noted: Map<number, number>;
  members: Map<number, Member>;
  /** CPU counted this tick, ns. */
  used: number;
}

interface OpenWindow {
  id: string;
  stats: WindowStats;
}

const key = (pid: number, start: number) => `${pid}:${start}`;
const closeOf = (reg: UnitReg) => {
  try {
    reg.close?.();
  } catch {
    /* tried */
  }
};

export class Throttler {
  private readonly d: Required<Omit<ThrottlerDeps, "log">> & { log: (line: string) => void };
  private cores: number | null = null;
  private readonly regs = new Map<string, UnitReg>();
  private readonly providers = new Map<string, UnitProvider>();
  private readonly units = new Map<string, Unit>();
  /** Processes this throttler paused: pid → its start, unit, and when it was paused. */
  private readonly ours = new Map<number, { start: number; unit: string; kind: UnitKind; since: number }>();
  /** pid:start of each process the paused set's file holds. */
  private readonly persisted = new Map<string, PausedEntry>();
  /** pid:start of processes a kill path has sent SIGTERM: never paused again. */
  private readonly spared = new Set<string>();
  /** pid:start → the chat ids its environment names ([]: none), read once per process. */
  private readonly tagsOf = new Map<string, string[]>();
  private readonly windows = new Set<OpenWindow>();
  private stoppedSince: Record<UnitKind, number | null> = { agent: null, landing: null };
  private bucket = { all: 0, landing: 0, agents: 0 };
  /** The share of the limit the agents keep while a merge queue step runs (1: no hold). */
  private heldShare = 1;
  private wasHolding = false;
  private lastTick: number | null = null;
  private lastScan: number | null = null;
  private lastPaused = 0;
  private selfSid = 0;

  constructor(deps: ThrottlerDeps) {
    this.d = {
      tickMs: TICK_MS,
      scanMs: SCAN_MS,
      maxStopMs: MAX_STOP_MS,
      burstMs: BURST_MS,
      debtMs: DEBT_MS,
      log: () => {},
      ...deps,
    } as Throttler["d"];
    this.selfSid = this.d.reader.info(this.d.selfPid)?.sid ?? 0;
  }

  /** The limit in cores while it holds, else null. */
  limit(): number | null {
    return this.cores;
  }

  /** The merge queue steps held as landings now (server/agent-cpu.ts's hold fact, for the notices). */
  landings(): number {
    return [...this.regs.values()].filter((r) => r.kind === "landing").length;
  }

  /**
   * Hold the agents to `cores` (null: no limit; everything paused is continued at once). `heldShare`: while a landing
   * (a merge queue step) runs, the agents together keep at most this share of the limit, and at least its complement
   * while the landing is held back — so checks go first as Linux's weights make them — the landing getting the rest
   * (server/agent-cpu.ts HELD_SHARE, the three quarters Linux holds the agents' parent to); 1 keeps no such hold.
   */
  setCores(cores: number | null, heldShare = 1): void {
    this.heldShare = Math.min(1, Math.max(0, heldShare));
    if (cores === this.cores) return;
    this.cores = cores;
    this.bucket = { all: 0, landing: 0, agents: 0 };
    this.lastTick = null;
    if (cores === null) {
      this.continueAll(true);
      // Taken on afresh when it comes on again.
      for (const u of this.units.values()) closeOf(u.reg);
      this.units.clear();
      this.lastScan = null;
    }
  }

  register(reg: UnitReg): void {
    this.regs.set(reg.id, reg);
  }

  addProvider(p: UnitProvider): void {
    this.providers.set(p.key, p);
  }

  /** A unit's end, or its kill: everything of it this throttler paused is continued (children first), and it is
      measured no more. */
  release(id: string): void {
    this.regs.delete(id);
    const u = this.units.get(id);
    if (!u) return;
    this.cont([...this.ours].filter(([, o]) => o.unit === id).map(([pid]) => pid));
    for (const m of u.members.values()) this.spared.add(key(m.pid, m.start));
    this.units.delete(id);
    closeOf(u.reg);
  }

  /** A kill path sent these pids SIGTERM: each one this throttler paused is continued now, so it acts on it, and
      none is paused again. */
  afterTerm(pids: readonly number[]): void {
    const mine: number[] = [];
    for (const pid of pids) {
      const info = this.d.reader.info(pid);
      if (info) this.spared.add(key(pid, info.start));
      if (this.ours.has(pid)) mine.push(pid);
    }
    this.cont(mine);
  }

  /** Start measuring a unit's run for the time-out rule; `end` gives what the limit did over it. */
  openWindow(id: string): { end(): WindowStats } {
    const w: OpenWindow = { id, stats: { othersNs: 0, heldMs: 0, ownNs: 0 } };
    this.windows.add(w);
    return {
      end: () => {
        this.windows.delete(w);
        return { ...w.stats };
      },
    };
  }

  /** Every process this throttler paused, continued (children first). `forget`: the paused set's file is cleared too. */
  continueAll(forget = false): void {
    this.cont([...this.ours.keys()]);
    this.stoppedSince = { agent: null, landing: null };
    if (forget && this.persisted.size) this.persist([]);
  }

  /** One tick (the timer's; tests call it). */
  tick(): void {
    if (this.cores === null) return;
    const now = this.d.now();
    const gap = this.lastTick === null ? 0 : now - this.lastTick;
    const late = this.lastTick !== null && gap > this.d.tickMs * LATE_TICKS;
    const dt = late ? 0 : gap;
    this.lastTick = now;
    // What held the landings back over the tick just past (the time-out rule's held time): never the pauses that only
    // keep the agents to their share.
    const heldLanding = [...this.ours.values()].some((o) => o.kind === "landing");
    if (late) {
      // The loop was held up: nothing may stay paused for that long. Everything runs, the counters start afresh from
      // here, and nothing is paused before the next tick that comes on time.
      if (this.ours.size) this.d.log(`a tick came ${Math.round(gap)} ms late: everything continued`);
      this.continueAll();
      this.bucket = { all: 0, landing: 0, agents: 0 };
    }
    if (this.lastScan === null || now - this.lastScan >= this.d.scanMs) this.scan(now);
    this.measure(dt);
    let landing = 0;
    let agents = 0;
    for (const u of this.units.values()) if (u.reg.kind === "landing") landing += u.used;
    else agents += u.used;
    for (const w of this.windows) {
      const own = this.units.get(w.id);
      w.stats.ownNs += own?.used ?? 0;
      w.stats.othersNs += agents - (own?.reg.kind === "agent" ? own.used : 0);
      if (heldLanding) w.stats.heldMs += dt;
    }
    if (late) return;
    const refill = this.cores * dt * 1e6;
    const burst = this.cores * this.d.burstMs * 1e6;
    const debt = -this.cores * this.d.debtMs * 1e6;
    const clamp = (v: number) => Math.min(burst, Math.max(debt, v));
    this.bucket.all = clamp(this.bucket.all + refill - landing - agents);
    // Landing first. While a step runs (a landing handed over), the agents keep their share of the limit and the landing
    // the rest plus whatever of the agents' share they leave unused. Checks first: while the step is held back (in
    // debt, or paused) the agents keep a quarter, so it gets the rest, as Linux's weights give it; otherwise the
    // agents get what the step leaves — never more than three quarters, never less than a quarter — and an idle step
    // leaves them the three quarters, taking only what they don't use. Else the landings alone are held to the limit,
    // and the agents pause first whenever the two together go over it.
    const holding = this.heldShare < 1 && [...this.regs.values()].some((r) => r.kind === "landing");
    if (holding !== this.wasHolding) this.bucket.agents = 0;
    this.wasHolding = holding;
    let want: Record<UnitKind, boolean>;
    /** How much more each class may owe before its debt is forgiven (its bucket's floor): what its forced runs may
        spend (rotate). */
    let room: Record<UnitKind, number>;
    if (holding) {
      // Checks first: a step the limit is holding back keeps the agents to a quarter and takes the rest; one it is not
      // holding leaves them what it does not use, at most three quarters and at least a quarter.
      const heldBack = this.bucket.landing < 0 || this.stoppedSince.landing !== null;
      const usedShare = refill > 0 ? landing / refill : 0;
      const agentShare = heldBack ? 1 - this.heldShare : Math.min(this.heldShare, Math.max(1 - this.heldShare, 1 - usedShare));
      const share = refill * agentShare;
      this.bucket.agents = Math.min(burst * agentShare, Math.max(debt * agentShare, this.bucket.agents + share - agents));
      // Agents held back (paused, or in debt) want at least their share: it stays theirs. Agents under it leave the landing
      // what they don't use.
      const busy = this.stoppedSince.agent !== null || this.bucket.agents < 0;
      this.bucket.landing = clamp(this.bucket.landing + refill - landing - (busy ? share : Math.min(agents, share)));
      want = { landing: this.bucket.landing < 0, agent: this.bucket.agents < 0 };
      room = { landing: this.bucket.landing - debt, agent: this.bucket.agents - debt * agentShare };
    } else {
      this.bucket.landing = clamp(this.bucket.landing + refill - landing);
      want = { landing: this.bucket.landing < 0, agent: this.bucket.all < 0 || this.bucket.landing < 0 };
      room = { landing: this.bucket.landing - debt, agent: this.bucket.all - debt };
    }
    this.apply(want, room, now);
  }

  /** What the throttler holds now (tests, the log). */
  snapshot() {
    return {
      cores: this.cores,
      paused: [...this.ours.keys()].sort((a, b) => a - b),
      units: [...this.units.values()].map((u) => ({ id: u.reg.id, kind: u.reg.kind, members: [...u.members.keys()].sort((a, b) => a - b) })),
      bucket: { ...this.bucket },
    };
  }

  // ---- membership ----------------------------------------------------------------------------------

  private scan(now: number): void {
    const prevScan = this.lastScan;
    this.lastScan = now;
    const r = this.d.reader;
    const table = new Map<number, ProcInfo>();
    for (const pid of r.pids()) {
      if (pid === this.d.selfPid) continue;
      const i = r.info(pid);
      if (i && i.uid === this.d.uid && !i.zombie) table.set(pid, i);
    }
    // The units: those handed over, then the providers' records (a provider that throws counts none).
    const wanted = new Map(this.regs);
    for (const p of this.providers.values()) {
      try {
        for (const reg of p.units()) if (!wanted.has(reg.id)) wanted.set(reg.id, reg);
      } catch {
        /* none from it this scan */
      }
    }
    // A unit no longer listed (a chat whose process ended: it stops when idle) is held while anything of it still
    // runs (what its commands left behind), then let go. One handed over and released (a step) goes at its release.
    for (const [id, u] of [...this.units]) if (!wanted.has(id) && (!u.listed || !u.members.size)) this.release(id);
    for (const [id, reg] of wanted) {
      const u = this.units.get(id);
      if (u) u.reg = reg;
      else {
        this.units.set(id, { reg, sids: new Set(), noted: new Map(), members: new Map(), used: 0, listed: !this.regs.has(id) });
        try {
          reg.open?.();
        } catch {
          /* its commands go unnoted */
        }
      }
    }
    const sidsLive = new Set<number>();
    for (const i of table.values()) sidsLive.add(i.sid);
    // Leaders, the commands' noted shells, and the chat ids each unit answers to.
    const leaderOf = new Map<number, string>();
    const tagged = new Map<string, string>();
    for (const [id, u] of this.units) {
      const lead = table.get(u.reg.pid);
      const own = (i: ProcInfo) => u.reg.startedAt === undefined || Math.abs(i.start - u.reg.startedAt) <= START_SLACK_MS;
      if (lead && own(lead)) {
        leaderOf.set(lead.pid, id);
        this.addSid(u, lead.sid);
      } else if (!lead && !u.seen) {
        // Gone before any scan saw it: every unit is started in a session of its own, so what it left (its background
        // processes, adopted by launchd) still holds its pid as their session.
        this.addSid(u, u.reg.pid);
      }
      u.seen = true;
      for (const t of u.reg.tags ?? []) if (t) tagged.set(t, id);
      let notes: SessionNote[] = [];
      try {
        notes = u.reg.sessions?.() ?? [];
      } catch {
        /* none this scan */
      }
      // A note is no proof: its folder is the chat's commands' to write, and anything may be named in it. One counts only
      // once the throttler has found it the unit's (u.noted), and is forgotten when it isn't.
      const kept = new Map<number, number>();
      for (const n of notes) {
        const shell = table.get(n.pid);
        const known = u.noted.get(n.pid);
        if (shell && shell.start <= n.at + START_SLACK_MS && shell.start >= n.at - NOTE_AFTER_START_MS) {
          // The command's shell, still running: the unit's, and so is its session, when the unit started it. One that
          // isn't shown to be stays unclaimed, and is looked at again at the next scan.
          if (known !== shell.start && !this.descends(shell, u, table)) continue;
          kept.set(n.pid, shell.start);
          leaderOf.set(shell.pid, id);
          this.addSid(u, shell.sid);
        } else if (!shell && sidsLive.has(n.pid) && (known !== undefined || this.leftBehind(n.pid, table, (prevScan ?? now) - ORPHAN_SLACK_MS))) {
          // Its shell is gone; what it left still holds its session.
          kept.set(n.pid, known ?? -1);
          this.addSid(u, n.pid);
        } else {
          // Nothing of it is left, its pid is another process's now, or it names what isn't the unit's.
          u.reg.forget?.(n.pid);
        }
      }
      u.noted = kept;
    }
    const sidOwner = new Map<number, string>();
    for (const [id, u] of this.units) for (const s of u.sids) if (!sidOwner.has(s)) sidOwner.set(s, id);
    const live = new Set<string>();
    for (const i of table.values()) live.add(key(i.pid, i.start));
    for (const k of this.tagsOf.keys()) if (!live.has(k)) this.tagsOf.delete(k);
    for (const k of this.spared) if (!live.has(k)) this.spared.delete(k);
    // Environment tags, read once per process, and only of one no leader or session claims.
    const tagsOf = (i: ProcInfo): string[] => {
      if (!tagged.size) return [];
      const k = key(i.pid, i.start);
      let t = this.tagsOf.get(k);
      if (!t) {
        const env = r.env(i.pid, TAG_KEYS);
        t = env ? TAG_KEYS.map((n) => env[n]).filter((v): v is string => !!v) : [];
        this.tagsOf.set(k, t);
      }
      return t;
    };
    // Each process's unit: its own leadership, its session, its tag, else its parent's.
    const owner = new Map<number, string | null>();
    const ownerOf = (pid: number, depth = 0): string | null => {
      if (owner.has(pid)) return owner.get(pid)!;
      const i = table.get(pid);
      if (!i || depth > 256) return null;
      owner.set(pid, null);
      let id = leaderOf.get(pid) ?? sidOwner.get(i.sid) ?? null;
      if (!id) for (const t of tagsOf(i)) if ((id = tagged.get(t) ?? null)) break;
      if (!id && i.ppid > 1) id = ownerOf(i.ppid, depth + 1);
      owner.set(pid, id);
      return id;
    };
    const seenSids = new Map<string, Set<number>>();
    for (const i of table.values()) {
      const id = ownerOf(i.pid);
      if (!id) continue;
      const u = this.units.get(id)!;
      this.addSid(u, i.sid);
      (seenSids.get(id) ?? seenSids.set(id, new Set()).get(id)!).add(i.sid);
      const m = u.members.get(i.pid);
      if (m && m.start === i.start) {
        m.ppid = i.ppid;
        m.pgid = i.pgid;
        m.sid = i.sid;
        continue;
      }
      // New: one that started since the last scan counts all its CPU; one there before (the limit just came on,
      // a server restart, a late find) counts from now.
      const cpu = r.cpuNs(i.pid);
      if (cpu === null) continue;
      const fresh = prevScan !== null && i.start >= prevScan;
      u.members.set(i.pid, { pid: i.pid, start: i.start, ppid: i.ppid, pgid: i.pgid, sid: i.sid, last: fresh ? 0 : cpu, rate: -1, depth: 0 });
    }
    // A session no live process holds any more is forgotten.
    for (const [id, u] of this.units) {
      const seen = seenSids.get(id) ?? new Set();
      for (const s of u.sids) if (!seen.has(s)) u.sids.delete(s);
      for (const m of u.members.values()) m.depth = this.depthOf(u, m);
    }
  }
  /** Whether a process descends from the unit: an ancestor is its leader, a member, or in a session it holds. */
  private descends(i: ProcInfo, u: Unit, table: Map<number, ProcInfo>): boolean {
    let p = table.get(i.ppid);
    for (let d = 0; p && p.pid > 1 && d < 256; d++, p = table.get(p.ppid)) {
      const m = u.members.get(p.pid);
      const leader = p.pid === u.reg.pid && (u.reg.startedAt === undefined || Math.abs(p.start - u.reg.startedAt) <= START_SLACK_MS);
      if (leader || (m && m.start === p.start) || u.sids.has(p.sid)) return true;
    }
    return false;
  }

  /**
   * Whether session `sid` is what a command's shell left when it exited before any scan saw it (`( a & b & ); exit`):
   * its leader gone, launchd the only parent of it outside it, and all of it started since `since` (the scan before
   * the one that first read its note). A user's terminal or any session with a live link elsewhere never is, nor one
   * older than the note could be.
   */
  private leftBehind(sid: number, table: Map<number, ProcInfo>, since: number): boolean {
    let any = false;
    for (const i of table.values()) {
      if (i.sid !== sid) continue;
      if (i.start < since || (i.ppid > 1 && table.get(i.ppid)?.sid !== sid)) return false;
      any = true;
    }
    return any;
  }

  private addSid(u: Unit, sid: number): void {
    // Never the server's own session, nor launchd's.
    if (sid > 1 && sid !== this.selfSid) u.sids.add(sid);
  }

  private depthOf(u: Unit, m: Member): number {
    let d = 0;
    let p = u.members.get(m.ppid);
    while (p && d < 256) {
      d++;
      p = u.members.get(p.ppid);
    }
    return d;
  }

  // ---- measuring -------------------------------------------------------------------------------------

  /** Each unit's CPU since the last tick. A member that is gone was reaped: by a member parent, whose reaped
      children's time takes its total (so it isn't counted twice), or by someone else (launchd, the server), and then
      what it used since the last reading is lost (at most a tick). */
  private measure(dt: number): void {
    const r = this.d.reader;
    for (const u of this.units.values()) {
      u.used = 0;
      const now = new Map<number, number>();
      const gone: Member[] = [];
      for (const m of u.members.values()) {
        const v = r.cpuNs(m.pid);
        if (v === null) gone.push(m);
        else now.set(m.pid, v);
      }
      for (const g of gone) {
        u.members.delete(g.pid);
        this.ours.delete(g.pid);
        const parent = u.members.get(g.ppid);
        if (parent && now.has(parent.pid)) parent.last += g.last;
      }
      for (const [pid, v] of now) {
        const m = u.members.get(pid)!;
        const used = Math.max(0, v - m.last);
        u.used += used;
        // Ran the whole tick (signals go out only at ticks): what it uses when it runs.
        if (dt > 0 && !this.ours.has(pid)) m.rate = used / (dt * 1e6);
        m.last = v;
      }
    }
  }

  // ---- signals ---------------------------------------------------------------------------------------

  private apply(want: Record<UnitKind, boolean>, room: Record<UnitKind, number>, now: number): void {
    for (const kind of ["landing", "agent"] as const) {
      if (want[kind]) {
        this.pauseKind(kind, now);
        this.rotate(kind, room[kind], now);
      } else if (this.stoppedSince[kind] !== null || [...this.ours.values()].some((o) => o.kind === kind)) {
        this.cont([...this.ours].filter(([, o]) => o.kind === kind).map(([pid]) => pid));
        this.stoppedSince[kind] = null;
      }
    }
    if (this.ours.size) this.lastPaused = now;
    else if (this.persisted.size && now - this.lastPaused >= CLEAR_AFTER_MS) this.persist([]);
  }

  private pauseKind(kind: UnitKind, now: number): void {
    const add: { m: Member; unit: string }[] = [];
    for (const [id, u] of this.units) {
      if (u.reg.kind !== kind) continue;
      for (const m of u.members.values()) if (!this.ours.has(m.pid) && !this.spared.has(key(m.pid, m.start))) add.push({ m, unit: id });
    }
    this.stoppedSince[kind] ??= now;
    if (!add.length) return;
    // Parents before children: a stopped group never loses its leader while it is stopped.
    add.sort((a, b) => a.m.depth - b.m.depth);
    const r = this.d.reader;
    const go: { m: Member; unit: string }[] = [];
    for (const a of add) {
      const i = r.info(a.m.pid);
      // Gone, another process on its pid, traced, or already stopped by someone else: left alone.
      if (!i || i.start !== a.m.start || i.zombie || i.traced || i.stopped) continue;
      go.push(a);
    }
    if (!go.length) return;
    // The paused set reaches its file before the first SIGSTOP: a server killed now leaves nothing stopped for good.
    if (go.some((a) => !this.persisted.has(key(a.m.pid, a.m.start)))) {
      const all = new Map(this.persisted);
      for (const a of go) all.set(key(a.m.pid, a.m.start), { pid: a.m.pid, start: a.m.start });
      if (!this.persist([...all.values()])) return;
    }
    for (const a of go) {
      try {
        r.kill(a.m.pid, "SIGSTOP");
        this.ours.set(a.m.pid, { start: a.m.start, unit: a.unit, kind, since: now });
      } catch {
        /* gone */
      }
    }
  }

  /**
   * Fail open, within the cap: a member paused for the longest pause runs this tick, longest paused first, as long as
   * what those runs cost (each one's cores when it last ran, a core when unknown, for a tick) fits in what its class may
   * still owe (`room`). The rest wait their turn, so many busy processes far over a small limit take turns, each
   * paused for about members × tick / limit, and never run together past it (a whole class continued at once would
   * average members × tick / longest pause cores, whatever the limit). With the member go the stopped ones of any
   * process group of its session that a child of it leads: it never leaves a group stopped with its last link to the
   * session gone (the kernel would hang it up).
   */
  private rotate(kind: UnitKind, room: number, now: number): void {
    const due = [...this.ours].filter(([, o]) => o.kind === kind && now - o.since >= this.d.maxStopMs).sort(([, a], [, b]) => a.since - b.since);
    if (!due.length) return;
    const memberOf = (pid: number) => {
      const o = this.ours.get(pid);
      return o ? this.units.get(o.unit)?.members.get(pid) : undefined;
    };
    const cost = (m: Member | undefined) => (m && m.rate >= 0 ? m.rate : 1) * this.d.tickMs * 1e6;
    const go = new Set<number>();
    for (const [pid, o] of due) {
      if (go.has(pid)) continue;
      const m = memberOf(pid);
      const bundle = [pid];
      if (m) {
        const members = this.units.get(o.unit)!.members;
        const groups = new Set<number>();
        for (const c of members.values()) if (c.ppid === m.pid && c.sid === m.sid && c.pgid !== m.pgid) groups.add(c.pgid);
        for (const c of members.values()) if (groups.has(c.pgid) && c.sid === m.sid && this.ours.has(c.pid) && !go.has(c.pid)) bundle.push(c.pid);
      }
      const spend = bundle.reduce((s, p) => s + cost(memberOf(p)), 0);
      if (spend > room) break;
      room -= spend;
      for (const p of bundle) go.add(p);
    }
    this.cont([...go]);
  }

  /** SIGCONT to each of `pids` this throttler paused, children first. */
  private cont(pids: number[]): void {
    const depth = (pid: number) => {
      const o = this.ours.get(pid);
      return o ? (this.units.get(o.unit)?.members.get(pid)?.depth ?? 0) : 0;
    };
    for (const pid of [...pids].sort((a, b) => depth(b) - depth(a))) {
      const o = this.ours.get(pid);
      if (!o) continue;
      this.ours.delete(pid);
      // Another process on its pid now: not ours to signal.
      if (this.d.reader.info(pid)?.start !== o.start) continue;
      try {
        this.d.reader.kill(pid, "SIGCONT");
      } catch {
        /* gone */
      }
    }
  }

  /** Write the paused set; false when the file can't be written (then nothing is paused). */
  private persist(entries: PausedEntry[]): boolean {
    try {
      this.d.paused.write(entries);
    } catch (err) {
      this.d.log(`couldn't write the paused set (${err instanceof Error ? err.message : String(err)}): nothing paused`);
      return false;
    }
    this.persisted.clear();
    for (const e of entries) this.persisted.set(key(e.pid, e.start), e);
    return true;
  }
}

/**
 * At a server's start: every process the paused set's file names that is still that process (same pid and start
 * time) is continued, newest first (children before their parents), then the file is cleared. What it continued.
 */
export function resumeRecorded(reader: Pick<ProcReader, "info" | "kill">, store: PausedStore): number[] {
  let entries: PausedEntry[];
  try {
    entries = store.read();
  } catch {
    return [];
  }
  if (!entries.length) return [];
  const done: number[] = [];
  for (const e of [...entries].sort((a, b) => b.start - a.start)) {
    const i = reader.info(e.pid);
    if (!i || i.start !== e.start) continue;
    try {
      reader.kill(e.pid, "SIGCONT");
      done.push(e.pid);
    } catch {
      /* gone */
    }
  }
  try {
    store.write([]);
  } catch {
    /* tried */
  }
  return done;
}
