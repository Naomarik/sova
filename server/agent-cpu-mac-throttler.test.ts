// The agents' CPU throttler on macOS (server/agent-cpu-mac/throttler.ts) against a stand-in process table on a
// stand-in clock: processes burn CPU while not stopped, SIGSTOP/SIGCONT only flip a flag, so no real process is ever
// signalled. The rules: the cap holds at N cores over any demand; landings come first; nothing stays paused past the
// longest pause; a late tick continues everything; parents are paused before children and continued after them, one
// pid at a time; nothing outside the units (the server, other users, traced or foreign-stopped processes) is touched;
// orphans and tagged processes stay members; the paused set is on file before every SIGSTOP and a later start
// continues it; a kill path's SIGTERM is never left stuck behind a pause.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { HELD_SHARE } from "./agent-cpu";
import { slowedByLimit } from "./merge-queue/cpu-limit";
import { MAX_STOP_MS, resumeRecorded, Throttler, TICK_MS, type PausedEntry, type PausedStore, type ProcInfo, type ProcReader, type UnitReg } from "./agent-cpu-mac/throttler";

const SELF = 100;
const UID = 501;

interface P {
  info: ProcInfo;
  /** Own CPU, ns. */
  own: number;
  /** Reaped children's CPU, ns. */
  reaped: number;
  env: Record<string, string>;
  /** Cores it would use when running. */
  demand: number;
}

/** A process table on a clock: `advance` burns each running process's demand. */
class Table implements ProcReader {
  readonly procs = new Map<number, P>();
  readonly sent: [number, string][] = [];
  /** The paused set on file when each SIGSTOP went out. */
  readonly onFileAtStop: PausedEntry[][] = [];
  store: Mem | null = null;
  constructor(public now: number) {}
  spawn(pid: number, o: { ppid: number; sid?: number; pgid?: number; demand?: number; env?: Record<string, string>; uid?: number; traced?: boolean; start?: number }): number {
    const parent = this.procs.get(o.ppid);
    this.procs.set(pid, {
      info: { pid, ppid: o.ppid, sid: o.sid ?? parent?.info.sid ?? pid, pgid: o.pgid ?? parent?.info.pgid ?? pid, uid: o.uid ?? UID, stopped: false, zombie: false, traced: !!o.traced, start: o.start ?? this.now },
      own: 0,
      reaped: 0,
      env: o.env ?? { ...(parent?.env ?? {}) },
      demand: o.demand ?? 0,
    });
    return pid;
  }
  /** It exits and is reaped: by its parent when that is alive (its CPU moves into the parent's reaped time), else by
      launchd. Its children are reparented to launchd. */
  exit(pid: number): void {
    const p = this.procs.get(pid)!;
    this.procs.delete(pid);
    const parent = this.procs.get(p.info.ppid);
    if (parent) parent.reaped += p.own + p.reaped;
    for (const c of this.procs.values()) if (c.info.ppid === pid) c.info.ppid = 1;
  }
  advance(ms: number): void {
    this.now += ms;
    for (const p of this.procs.values()) if (!p.info.stopped) p.own += p.demand * ms * 1e6;
  }
  cpu(pid: number): number {
    const p = this.procs.get(pid);
    return p ? p.own : 0;
  }
  pids() {
    return [SELF, ...this.procs.keys()];
  }
  info(pid: number) {
    if (pid === SELF) return { pid, ppid: 1, sid: SELF, pgid: SELF, uid: UID, stopped: false, zombie: false, traced: false, start: 0 };
    const p = this.procs.get(pid);
    return p ? { ...p.info } : null;
  }
  cpuNs(pid: number) {
    const p = this.procs.get(pid);
    return p ? p.own + p.reaped : null;
  }
  env(pid: number, keys: readonly string[]) {
    const p = this.procs.get(pid);
    return p ? Object.fromEntries(keys.filter((k) => p.env[k] !== undefined).map((k) => [k, p.env[k]!])) : null;
  }
  kill(pid: number, sig: "SIGSTOP" | "SIGCONT") {
    assert.ok(pid > 1, `a signal to ${pid}`);
    assert.notEqual(pid, SELF, "the server is never signalled");
    const p = this.procs.get(pid);
    if (!p) throw new Error("ESRCH");
    if (sig === "SIGSTOP") this.onFileAtStop.push(this.store?.entries ?? []);
    p.info.stopped = sig === "SIGSTOP";
    this.sent.push([pid, sig]);
  }
}

class Mem implements PausedStore {
  entries: PausedEntry[] = [];
  read() {
    return [...this.entries];
  }
  write(e: PausedEntry[]) {
    this.entries = [...e];
  }
}

/** The share the agents keep while a step runs, as the server sets it (server/agent-cpu.ts HELD_SHARE). */
const HELD = HELD_SHARE;

function setup(cores: number | null = 2, heldShare = HELD) {
  const t = new Table(1_000_000);
  const store = new Mem();
  t.store = store;
  const th = new Throttler({ reader: t, now: () => t.now, paused: store, selfPid: SELF, uid: UID });
  th.setCores(cores, heldShare);
  /** Run `ms` of ticks, calling `each` after every one. */
  const run = (ms: number, each?: () => void) => {
    for (let i = 0; i < ms / TICK_MS; i++) {
      t.advance(TICK_MS);
      th.tick();
      each?.();
    }
  };
  return { t, th, store, run };
}

/** A unit led by `pid` (a session leader the server started), with `n` busy children of `demand` cores each. */
function unit(t: Table, th: Throttler, o: { id: string; pid: number; kind?: "agent" | "landing"; n?: number; demand?: number; tags?: string[] }): number[] {
  t.spawn(o.pid, { ppid: SELF, sid: o.pid, pgid: o.pid, demand: 0 });
  const kids: number[] = [];
  for (let i = 1; i <= (o.n ?? 0); i++) kids.push(t.spawn(o.pid + i, { ppid: o.pid, demand: o.demand ?? 1 }));
  const reg: UnitReg = { id: o.id, kind: o.kind ?? "agent", pid: o.pid, startedAt: t.now, ...(o.tags ? { tags: o.tags } : {}) };
  th.register(reg);
  return kids;
}

const cores = (t: Table, pids: number[], fromNs: number, ms: number) => (pids.reduce((s, p) => s + t.cpu(p), 0) - fromNs) / (ms * 1e6);
const sum = (t: Table, pids: number[]) => pids.reduce((s, p) => s + t.cpu(p), 0);

describe("the cap", () => {
  test("the agents together use at most N cores on average, whatever they ask for; under N, nothing is ever paused", () => {
    for (const limit of [1, 2, 3, 6])
      for (const demand of [0.5, 2, 4, 10]) {
        const { t, th, run } = setup(limit);
        const a = unit(t, th, { id: "a", pid: 1000, n: 2, demand: demand / 2 });
        run(500);
        const from = sum(t, a);
        run(10_000);
        const used = cores(t, a, from, 10_000);
        const want = Math.min(limit, demand);
        assert.ok(Math.abs(used - want) <= want * 0.06, `limit ${limit}, demand ${demand}: used ${used.toFixed(2)}`);
        if (demand < limit) assert.deepEqual(t.sent, [], `limit ${limit}, demand ${demand}: paused`);
      }
  });

  test("many busy processes far over a small limit: the forced runs that keep each one's pauses short stay within the cap too", () => {
    // 32 busy cores at a 1-core limit (and at 2): a whole class continued for a tick every longest pause would average
    // 32 × 25 / 525 ≈ 1.5 cores whatever the limit.
    for (const [limit, n] of [[1, 32], [2, 32], [1, 64]] as const) {
      const { t, th, run } = setup(limit);
      const a = unit(t, th, { id: "a", pid: 1000, n, demand: 1 });
      run(2_000);
      const from = sum(t, a);
      run(10_000);
      const used = cores(t, a, from, 10_000);
      assert.ok(Math.abs(used - limit) <= limit * 0.06, `limit ${limit}, ${n} busy: used ${used.toFixed(3)}`);
    }
  });

  test("off, nothing is measured or paused; turning it off continues everything at once and clears the file", () => {
    const { t, th, store, run } = setup(1);
    const a = unit(t, th, { id: "a", pid: 1000, n: 2, demand: 2 });
    run(300);
    assert.ok(a.some((p) => t.procs.get(p)!.info.stopped) || store.entries.length);
    th.setCores(null);
    assert.ok(a.every((p) => !t.procs.get(p)!.info.stopped));
    assert.deepEqual(store.entries, []);
    const n = t.sent.length;
    run(1_000);
    assert.equal(t.sent.length, n);
  });
});

describe("landings first", () => {
  test("while a step runs: it gets what it uses, the agents what is left — at most three quarters, a quarter while it is held back", () => {
    // [limit, the landing's demand, the agents' demand]: the landing gets min(its demand, the limit less what the agents
    // use of their share); the agents get min(their demand, the share), where the share is what the step leaves, never
    // more than three quarters, and a quarter while the step is held back (in debt, or paused). Never more than the
    // limit together.
    for (const [limit, landing, agentsDemand] of [[2, 0.1, 4], [2, 1, 4], [2, 4, 4], [4, 1, 0.5], [4, 3, 8], [1, 4, 4], [2, 0, 4], [4, 0, 8]] as const) {
      const { t, th, run } = setup(limit);
      const a = agentsDemand ? unit(t, th, { id: "agents", pid: 1000, n: 4, demand: agentsDemand / 4 }) : [];
      const l = unit(t, th, { id: "check", pid: 2000, kind: "landing", n: 2, demand: landing / 2 });
      run(500);
      const fa = sum(t, a);
      const fl = sum(t, l);
      run(10_000);
      const usedL = cores(t, l, fl, 10_000);
      const usedA = cores(t, a, fa, 10_000);
      const share = Math.min(HELD, Math.max(1 - HELD, 1 - landing / limit));
      const wantA = Math.min(agentsDemand, limit * share);
      const wantL = Math.min(landing, limit - wantA);
      const what = `limit ${limit}, landing ${landing}, agents ${agentsDemand}: landing ${usedL.toFixed(2)}, agents ${usedA.toFixed(2)}`;
      assert.ok(Math.abs(usedL - wantL) <= Math.max(0.05, wantL * 0.06), what);
      // The agents' share, give or take the tick the longest pause lets a heavy group run.
      assert.ok(Math.abs(usedA - wantA) <= Math.max(0.05, wantA * 0.12), what);
      assert.ok(usedA + usedL <= limit * 1.06, what);
      // A step within the limit's three quarters is never paused; one past them may be.
      if (landing <= limit * HELD) assert.ok(!t.sent.some(([p]) => l.includes(p) || p === 2000), `${what}: the landing was paused`);
    }
  });

  test("no step running: the agents have the whole limit; a step's end gives it back", () => {
    const { t, th, run } = setup(2);
    const a = unit(t, th, { id: "agents", pid: 1000, n: 4, demand: 1 });
    unit(t, th, { id: "check", pid: 2000, kind: "landing", n: 1, demand: 1 });
    run(1_000);
    th.release("check");
    run(500);
    const fa = sum(t, a);
    run(10_000);
    assert.ok(Math.abs(cores(t, a, fa, 10_000) - 2) <= 0.12, `${cores(t, a, fa, 10_000)}`);
  });

  test("without a held share (1), landings first means only that agents pause before landings", () => {
    const { t, th, run } = setup(2, 1);
    const a = unit(t, th, { id: "agents", pid: 1000, n: 4, demand: 1 });
    const l = unit(t, th, { id: "check", pid: 2000, kind: "landing", n: 1, demand: 1.5 });
    run(500);
    const fa = sum(t, a);
    const fl = sum(t, l);
    run(10_000);
    assert.ok(Math.abs(cores(t, l, fl, 10_000) - 1.5) <= 0.09);
    assert.ok(cores(t, a, fa, 10_000) <= 1.0);
  });
});

describe("failing open", () => {
  test("no process stays paused longer than the longest pause, however far over the limit its unit is, while the limit can pay a tick each; past that, members take turns", () => {
    // [limit, members, the longest pause allowed]: 8 busy members at 1 core fit a tick each within the longest pause;
    // 32 or 64 don't (a tick each costs more than the limit gives), so each waits its turn: about members × tick / limit.
    for (const [limit, n, bound] of [[1, 8, MAX_STOP_MS + TICK_MS], [1, 32, (32 * TICK_MS) / 1 + 2 * TICK_MS], [2, 64, (64 * TICK_MS) / 2 + 2 * TICK_MS]] as const) {
      const { t, th, run } = setup(limit);
      const a = unit(t, th, { id: "a", pid: 1000, n, demand: n === 8 ? 2 : 1 });
      const since = new Map<number, number>();
      let longest = 0;
      run(10_000, () => {
        for (const p of a) {
          const stopped = t.procs.get(p)!.info.stopped;
          if (stopped && !since.has(p)) since.set(p, t.now);
          if (!stopped) since.delete(p);
          if (since.has(p)) longest = Math.max(longest, t.now - since.get(p)!);
        }
      });
      assert.ok(longest > 0 && longest <= bound, `limit ${limit}, ${n} busy: longest pause ${longest} ms (at most ${bound})`);
    }
  });

  test("a late tick (the server's loop held up) continues everything and pauses nothing; the next on-time tick counts afresh", () => {
    const { t, th, run } = setup(1);
    const a = unit(t, th, { id: "a", pid: 1000, n: 2, demand: 4 });
    run(200);
    assert.ok(a.some((p) => t.procs.get(p)!.info.stopped), "paused before");
    // One more, running all along (as a member continued for its tick would be), burns far over the limit meanwhile.
    const runnable = a.find((p) => !t.procs.get(p)!.info.stopped) ?? t.spawn(1009, { ppid: 1000, demand: 4 });
    const n = t.sent.length;
    t.advance(2_000);
    th.tick();
    const sent = t.sent.slice(n);
    assert.ok(!sent.some(([, s]) => s === "SIGSTOP"), `the late tick paused: ${JSON.stringify(sent)}`);
    assert.ok([...a, runnable].every((p) => !t.procs.get(p)!.info.stopped), "everything runs after the late tick");
    // The 2 s it burned isn't owed: the next on-time ticks hold the limit from now, not from a debt.
    const all = [...new Set([...a, runnable])];
    const from = sum(t, all);
    run(5_000);
    assert.ok(Math.abs(cores(t, all, from, 5_000) - 1) <= 0.06, `${cores(t, all, from, 5_000).toFixed(3)}`);
  });
});

describe("signals", () => {
  test("one pid at a time: parents paused before their children, children continued before their parents", () => {
    const { t, th, run } = setup(1);
    t.spawn(1000, { ppid: SELF, sid: 1000, pgid: 1000 });
    t.spawn(1001, { ppid: 1000, demand: 1 });
    t.spawn(1002, { ppid: 1001, pgid: 1002, demand: 1 });
    t.spawn(1003, { ppid: 1002, demand: 1 });
    th.register({ id: "a", kind: "agent", pid: 1000, startedAt: t.now });
    run(3_000);
    const depth: Record<number, number> = { 1000: 0, 1001: 1, 1002: 2, 1003: 3 };
    // Group the signals into each pass: a run of one signal kind.
    let pass: [number, string][] = [];
    const passes: [number, string][][] = [];
    for (const s of t.sent) {
      if (pass.length && pass[0]![1] !== s[1]) (passes.push(pass), (pass = []));
      pass.push(s);
    }
    if (pass.length) passes.push(pass);
    assert.ok(passes.length >= 4);
    for (const p of passes) {
      const d = p.map(([pid]) => depth[pid]!);
      const sorted = [...d].sort((x, y) => (p[0]![1] === "SIGSTOP" ? x - y : y - x));
      assert.deepEqual(d, sorted, `${p[0]![1]}: ${JSON.stringify(p)}`);
    }
  });

  test("never the server, nothing outside a unit, another user's, a traced one, or one someone else stopped", () => {
    const { t, th, run } = setup(1);
    unit(t, th, { id: "a", pid: 1000, n: 2, demand: 2 });
    const outside = t.spawn(3000, { ppid: SELF, sid: 3000, demand: 2 }); // the usage helper, a tunnel
    const other = t.spawn(1010, { ppid: 1000, demand: 2, uid: 0 });
    const traced = t.spawn(1011, { ppid: 1000, demand: 2, traced: true });
    const held = t.spawn(1012, { ppid: 1000, demand: 2 });
    t.procs.get(held)!.info.stopped = true; // a debugger's or a job control stop
    run(3_000);
    for (const p of [SELF, outside, other, traced, held]) assert.ok(!t.sent.some(([q]) => q === p), `${p} was signalled`);
    assert.equal(t.procs.get(held)!.info.stopped, true, "left as someone else stopped it");
  });
});

describe("membership", () => {
  test("a bash command's background processes stay in the chat's unit after the shell is gone, by the session it noted; a cleared env in a new session escapes", () => {
    const { t, th, run } = setup(1);
    // The chat (unit leader), its bash command in a session of its own that noted it, and the command's subshell's two
    // busy children. macOS hides the environment of its own programs (sh, yes): no tag on them.
    t.spawn(1000, { ppid: SELF, sid: 1000, env: { SOVA_CHAT_ID: "chat-1" } });
    const notes = new Map<number, number>();
    const forgotten: number[] = [];
    th.register({ id: "chat", kind: "agent", pid: 1000, startedAt: t.now, tags: ["chat-1"], sessions: () => [...notes].map(([pid, at]) => ({ pid, at })), forget: (pid) => void (notes.delete(pid), forgotten.push(pid)) });
    const shell = t.spawn(1001, { ppid: 1000, sid: 1001, pgid: 1001, env: {} });
    notes.set(shell, t.now);
    const sub = t.spawn(1002, { ppid: shell, env: {} });
    const y1 = t.spawn(1003, { ppid: sub, demand: 1, env: {} });
    const y2 = t.spawn(1004, { ppid: sub, demand: 1, env: {} });
    // Gone before any scan saw them: `( yes & yes & ); exit`.
    t.exit(sub);
    t.exit(shell);
    assert.deepEqual([t.procs.get(y1)!.info.ppid, t.procs.get(y2)!.info.ppid], [1, 1]);
    // One whose environment macOS shows, in a session of its own (a node daemon), names the chat through pi's tag;
    // one that cleared it all in a new session escapes.
    const tagged = t.spawn(1005, { ppid: 1, sid: 1005, env: { PI_SESSION_ID: "chat-1" }, demand: 1 });
    const escaped = t.spawn(1006, { ppid: 1, sid: 1006, env: {}, demand: 1 });
    run(500);
    const from = sum(t, [y1, y2, tagged]);
    run(10_000);
    const used = cores(t, [y1, y2, tagged], from, 10_000);
    assert.ok(Math.abs(used - 1) <= 0.06, `the chat's orphans used ${used.toFixed(2)}`);
    assert.ok(!t.sent.some(([p]) => p === escaped), "the escapee was paused");
    // Same-session orphans with a cleared env count too: the session was seen.
    const sibling = t.spawn(1007, { ppid: 1, sid: 1005, env: {}, demand: 1 });
    run(500);
    assert.ok(th.snapshot().units.find((u) => u.id === "chat")!.members.includes(sibling));
    // Once nothing of a noted session is left, its note is forgotten; so is one whose pid another process holds now.
    t.exit(y1);
    t.exit(y2);
    t.now += 120_000;
    const later = t.spawn(1010, { ppid: 1, sid: 1010, demand: 1, env: {} });
    notes.set(later, t.now - 100_000);
    run(500);
    assert.deepEqual(forgotten.sort(), [shell, later]);
    assert.ok(!th.snapshot().units.find((u) => u.id === "chat")!.members.includes(later));
  });

  test("a note is no proof of ownership: an unrelated session a chat's note names is never paused, while the chat's own orphans are", () => {
    const { t, th, run } = setup(1);
    t.spawn(1000, { ppid: SELF, sid: 1000, env: { SOVA_CHAT_ID: "chat-1" } });
    const notes = new Map<number, number>();
    th.register({ id: "chat", kind: "agent", pid: 1000, startedAt: t.now, tags: ["chat-1"], sessions: () => [...notes].map(([pid, at]) => ({ pid, at })), forget: (pid) => void notes.delete(pid) });
    // The chat over its cap: its own command's two busy children.
    const shell = t.spawn(1001, { ppid: 1000, sid: 1001, pgid: 1001, env: {} });
    notes.set(shell, t.now);
    const own = [t.spawn(1002, { ppid: shell, demand: 1, env: {} }), t.spawn(1003, { ppid: shell, demand: 1, env: {} })];
    // The user's terminal (not Sova's): a login shell, just started, and its busy jobs, the same user's.
    t.spawn(50, { ppid: 1, sid: 50, env: {} });
    const login = t.spawn(3000, { ppid: 50, sid: 3000, pgid: 3000, env: {} });
    const jobs = [t.spawn(3001, { ppid: login, demand: 1, env: {} }), t.spawn(3002, { ppid: login, demand: 1, env: {} })];
    // An older leaderless session of orphans (a `nohup … &` from a closed terminal tab).
    t.spawn(4000, { ppid: 1, sid: 4000, env: {} });
    const left = t.spawn(4001, { ppid: 4000, demand: 1, env: {} });
    run(10_000);
    t.exit(4000);
    // A command of the chat's writes notes naming both, fresh.
    notes.set(login, t.now);
    notes.set(4000, t.now);
    run(5_000);
    for (const p of [50, login, ...jobs, left]) assert.ok(!t.sent.some(([q]) => q === p), `${p}, not the chat's, was signalled`);
    assert.ok(own.every((p) => t.sent.some(([q, s]) => q === p && s === "SIGSTOP")), "the chat's own command is held");
    const members = th.snapshot().units.find((u) => u.id === "chat")!.members;
    assert.ok(![login, ...jobs, left].some((p) => members.includes(p)), JSON.stringify(members));
  });

  test("a step that is gone before any scan still holds what it left behind, by its session", () => {
    const { t, th, run } = setup(1);
    t.spawn(1000, { ppid: SELF, sid: 1000 });
    const y1 = t.spawn(1001, { ppid: 1000, demand: 1 });
    const y2 = t.spawn(1002, { ppid: 1000, demand: 1 });
    th.register({ id: "step", kind: "landing", pid: 1000, startedAt: t.now });
    t.exit(1000);
    run(500);
    const from = sum(t, [y1, y2]);
    run(10_000);
    const used = cores(t, [y1, y2], from, 10_000);
    assert.ok(Math.abs(used - 1) <= 0.06, `${used.toFixed(2)}`);
  });

  test("the units a provider lists are read at each scan; a leader on a reused pid isn't the unit's", () => {
    const { t, th, run } = setup(1);
    t.spawn(1000, { ppid: SELF, sid: 1000, demand: 2 });
    let list: UnitReg[] = [{ id: "svc", kind: "agent", pid: 1000, startedAt: t.now }];
    th.addProvider({ key: "p", units: () => list });
    run(500);
    assert.deepEqual(th.snapshot().units.map((u) => [u.id, u.members]), [["svc", [1000]]]);
    // It ends, and a later process gets its pid (a pid is reused only once its session is gone): not the unit's.
    t.exit(1000);
    run(500);
    t.now += 60_000;
    t.spawn(1000, { ppid: 1, sid: 1000, demand: 2 });
    run(500);
    assert.deepEqual(th.snapshot().units.map((u) => u.members), [[]]);
    assert.ok(!t.sent.some(([p, s]) => p === 1000 && s === "SIGSTOP" && t.procs.get(1000)!.info.stopped));
    list = [];
    run(500);
    assert.deepEqual(th.snapshot().units, []);
  });

  test("a chat taken on opens its notes; off closes them, and on again opens them afresh", () => {
    const { t, th, run } = setup(1);
    const said: string[] = [];
    t.spawn(1000, { ppid: SELF, sid: 1000 });
    th.addProvider({ key: "chats", units: () => [{ id: "chat", kind: "agent", pid: 1000, startedAt: t.now - 10, open: () => void said.push("open"), close: () => void said.push("close") }] });
    run(500);
    th.setCores(null);
    th.setCores(1);
    run(500);
    assert.deepEqual(said, ["open", "close", "open"]);
  });

  test("a chat whose process ended (it stops when idle) is held while what its commands left still runs, then let go", () => {
    const { t, th, run } = setup(1);
    let closed = 0;
    t.spawn(1000, { ppid: SELF, sid: 1000 });
    const left = [t.spawn(1001, { ppid: 1, sid: 1000, demand: 1 }), t.spawn(1002, { ppid: 1, sid: 1000, demand: 1 })];
    let listed = true;
    th.addProvider({ key: "chats", units: () => (listed ? [{ id: "chat", kind: "agent", pid: 1000, startedAt: t.now - 10, close: () => void closed++ }] : []) });
    run(500);
    t.exit(1000);
    listed = false;
    run(500);
    const from = sum(t, left);
    run(5_000);
    assert.ok(Math.abs(cores(t, left, from, 5_000) - 1) <= 0.08, "still held");
    assert.equal(closed, 0);
    for (const p of left) t.exit(p);
    run(500);
    assert.deepEqual([closed, th.snapshot().units], [1, []]);
  });

  test("a member reaped by a member is counted once", () => {
    const { t, th, run } = setup(4);
    t.spawn(1000, { ppid: SELF, sid: 1000 });
    th.register({ id: "a", kind: "agent", pid: 1000, startedAt: t.now });
    const kid = t.spawn(1001, { ppid: 1000, demand: 1 });
    run(1_000);
    const before = th.snapshot();
    const w = th.openWindow("a");
    run(1_000);
    t.exit(kid);
    run(1_000);
    const s = w.end();
    assert.ok(before.units[0]!.members.includes(kid));
    // A core for the first second of the window, none after: the parent's reaped time isn't counted again.
    assert.ok(Math.abs(s.ownNs / 1e9 - 1) <= 0.06, `${s.ownNs / 1e9} s`);
  });
});

describe("crash safety", () => {
  test("every SIGSTOP goes out with its process already in the paused set's file; the file empties once nothing is paused", () => {
    const { t, th, store, run } = setup(1);
    const a = unit(t, th, { id: "a", pid: 1000, n: 3, demand: 1 });
    run(2_000);
    const stops = t.sent.filter(([, s]) => s === "SIGSTOP");
    assert.ok(stops.length > 3);
    stops.forEach(([pid], i) => assert.ok(t.onFileAtStop[i]!.some((e) => e.pid === pid && e.start === t.procs.get(pid)!.info.start), `stop ${i} of ${pid}`));
    for (const p of a) t.procs.get(p)!.demand = 0;
    run(3_000);
    assert.deepEqual(store.entries, []);
  });

  test("a file that can't be written pauses nothing", () => {
    const t = new Table(1_000_000);
    const th = new Throttler({ reader: t, now: () => t.now, paused: { read: () => [], write: () => { throw new Error("EROFS"); } }, selfPid: SELF, uid: UID });
    th.setCores(1);
    unit(t, th, { id: "a", pid: 1000, n: 2, demand: 2 });
    for (let i = 0; i < 40; i++) (t.advance(TICK_MS), th.tick());
    assert.deepEqual(t.sent, []);
  });

  test("at the next start, what the file names is continued if it is still the same process, newest first; the file is cleared", () => {
    const t = new Table(1_000_000);
    t.spawn(1000, { ppid: 1, start: 10 });
    t.spawn(1001, { ppid: 1000, start: 20 });
    t.spawn(1002, { ppid: 1, start: 99 }); // reused pid: recorded with another start
    for (const p of [1000, 1001, 1002]) t.procs.get(p)!.info.stopped = true;
    const store = new Mem();
    store.entries = [{ pid: 1000, start: 10 }, { pid: 1001, start: 20 }, { pid: 1002, start: 30 }, { pid: 1003, start: 40 }];
    assert.deepEqual(resumeRecorded(t, store), [1001, 1000]);
    assert.deepEqual(t.sent, [[1001, "SIGCONT"], [1000, "SIGCONT"]]);
    assert.equal(t.procs.get(1002)!.info.stopped, true);
    assert.deepEqual(store.entries, []);
  });
});

describe("kill paths", () => {
  test("after a SIGTERM, a paused process is continued and never paused again; a released unit's paused members go children first", () => {
    const { t, th, run } = setup(1);
    const a = unit(t, th, { id: "a", pid: 1000, n: 2, demand: 2 });
    run(100);
    const paused = a.filter((p) => t.procs.get(p)!.info.stopped);
    assert.ok(paused.length);
    th.afterTerm(paused);
    assert.ok(paused.every((p) => !t.procs.get(p)!.info.stopped));
    const n = t.sent.length;
    run(2_000);
    assert.ok(!t.sent.slice(n).some(([p, s]) => paused.includes(p) && s === "SIGSTOP"), "paused again after its SIGTERM");

    const b = setup(1);
    b.t.spawn(1000, { ppid: SELF, sid: 1000, demand: 1 });
    b.t.spawn(1001, { ppid: 1000, demand: 1 });
    b.t.spawn(1002, { ppid: 1001, demand: 1 });
    b.th.register({ id: "b", kind: "landing", pid: 1000, startedAt: b.t.now });
    for (let i = 0; i < 40 && ![1000, 1001, 1002].every((p) => b.t.procs.get(p)!.info.stopped); i++) b.run(TICK_MS);
    assert.ok([1000, 1001, 1002].every((p) => b.t.procs.get(p)!.info.stopped), JSON.stringify(b.t.sent));
    const from = b.t.sent.length;
    b.th.release("b");
    assert.deepEqual(b.t.sent.slice(from), [[1002, "SIGCONT"], [1001, "SIGCONT"], [1000, "SIGCONT"]]);
  });
});

describe("over a merge queue step", () => {
  test("the agents' CPU, how long the limit held work back, and the step's own CPU", () => {
    const { t, th, run } = setup(2);
    unit(t, th, { id: "agents", pid: 1000, n: 2, demand: 1.5 });
    // It wants 2 cores: more than the 1.5 a check that keeps the agents to their quarter gets, so the limit holds it.
    unit(t, th, { id: "check", pid: 2000, kind: "landing", n: 2, demand: 1 });
    run(500);
    const w = th.openWindow("check");
    run(10_000);
    const s = w.end();
    // A check that wants CPU goes first: beside it the agents keep a quarter of the limit (0.5 of 2 cores), and the
    // check gets the rest (1.5), using what it wants. Over it the throttler held the step back where the agents'
    // share was not enough: that held time is the time-out rule's.
    assert.ok(Math.abs(s.othersNs / 1e10 - 2 * (1 - HELD)) <= 0.08, `others ${s.othersNs / 1e10}`);
    assert.ok(Math.abs(s.ownNs / 1e10 - 2 * HELD) <= 0.1, `own ${s.ownNs / 1e10}`);
    assert.ok(s.heldMs > 0, `the step was held back while the agents used their share: ${s.heldMs} ms`);
  });

  test("a step within what the limit leaves it is never held back: no held time for the time-out rule", () => {
    const { t, th, run } = setup(2);
    unit(t, th, { id: "agents", pid: 1000, n: 2, demand: 0.75 });
    unit(t, th, { id: "check", pid: 2000, kind: "landing", n: 1, demand: 1 });
    run(500);
    const w = th.openWindow("check");
    run(10_000);
    const s = w.end();
    // The agents want 1.5 cores and the check 1: it uses what it wants, the agents get what is left, and nothing is
    // held back — so the time-out rule reads no held time at all.
    assert.equal(s.heldMs, 0, `the step was never paused: ${JSON.stringify(s)}`);
    assert.ok(Math.abs(s.ownNs / 1e10 - 1) <= 0.08, `own ${s.ownNs / 1e10}`);
    assert.ok(Math.abs(s.othersNs / 1e10 - 1) <= 0.08, `others ${s.othersNs / 1e10}`);
  });

  test("the time-out rule's held time is the check's (the landings'), never the pauses that only keep the agents to their share", () => {
    // [the check's demand, slowed]: at a 1-core limit beside four busy agents, a check that wants CPU leaves them a
    // quarter; one of 0.1 cores fits in the three quarters it gets and is never held back, one of 2 cores is.
    for (const [demand, slowed] of [[0.1, false], [2, true]] as const) {
      const { t, th, run } = setup(1);
      unit(t, th, { id: "agents", pid: 1000, n: 4, demand: 1 });
      unit(t, th, { id: "check", pid: 2000, kind: "landing", n: 1, demand });
      run(500);
      const w = th.openWindow("check");
      run(10_000);
      const s = w.end();
      const window = { ms: 10_000, cores: 1, othersUsec: s.othersNs / 1000, throttledUsec: s.heldMs * 1000, ownUsec: s.ownNs / 1000 };
      assert.equal(slowedByLimit(window), slowed, `a check of ${demand} cores: ${JSON.stringify(s)}`);
    }
  });
});

describe("a server that stops", () => {
  test("lets go of everything it paused on its way out, clears the paused set's file, and pauses nothing after", async () => {
    const { MacCpu } = await import("./agent-cpu-mac");
    const t = new Table(1_000_000);
    const store = new Mem();
    t.store = store;
    let tick: (() => void) | null = null;
    const m = new MacCpu({ reader: () => t, store, now: () => t.now, every: (_ms, fn) => ((tick = fn), () => (tick = null)) });
    assert.ok(m.set(1, HELD));
    const kids = [1001, 1002, 1003];
    // MacCpu runs the throttler as this process's user: the stand-in processes are that user's, whatever its uid.
    const uid = process.getuid?.() ?? 0;
    t.spawn(1000, { ppid: process.pid, sid: 1000, uid });
    for (const k of kids) t.spawn(k, { ppid: 1000, demand: 2, uid });
    m.register({ id: "a", kind: "agent", pid: 1000, startedAt: t.now });
    for (let i = 0; i < 40 && !kids.every((k) => t.procs.get(k)!.info.stopped); i++) (t.advance(TICK_MS), tick!());
    assert.ok(kids.every((k) => t.procs.get(k)!.info.stopped), "paused before the stop");
    assert.ok(store.entries.length);
    assert.equal(m.letGo(), kids.length + 1, "the leader and its three");
    assert.ok(kids.every((k) => !t.procs.get(k)!.info.stopped), "running again");
    assert.deepEqual(store.entries, []);
    assert.equal(tick, null, "its timer stopped");
    assert.equal(m.cores(), null);
  });
});
