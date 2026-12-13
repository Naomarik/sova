/**
 * The macOS process table the agents' CPU throttler reads (server/agent-cpu-mac/throttler.ts), through libSystem by
 * `bun:ffi`: every pid (`proc_listallpids`), each one's parent, group, session, owner, state, flags and start time
 * (`proc_pidinfo(PROC_PIDTBSDINFO)` and `getsid`), its CPU with its reaped children's (`proc_pid_rusage(RUSAGE_INFO_V6)`,
 * in mach time, scaled to ns by `mach_timebase_info`), and its arguments and environment (`sysctl(KERN_PROCARGS2)`,
 * own processes only; also the chat supervisor's look at a chat's own process, server/chat-runtime/supervisor.ts).
 * About 1.4 ms for every pid of a busy Mac. No addon and no program run: `ps` costs ~14 ms a call and loses the CPU
 * of exited children.
 *
 * Bun only (`bun:ffi` is Bun's; Node has none): `loadLibproc()` answers null on Node or off macOS, and the agents'
 * CPU limit then says it needs Bun. Parsers of the raw structs are pure and exported for tests.
 */
import { createRequire } from "node:module";
import type { ProcInfo, ProcReader } from "./throttler";

/** The part of `bun:ffi` used here (no Bun types in this repository). */
interface BunFfi {
  dlopen<K extends string>(path: string, symbols: Record<K, { args: unknown[]; returns: unknown }>): { symbols: Record<K, (...a: unknown[]) => number> };
  FFIType: Record<"ptr" | "i32" | "u32" | "u64", unknown>;
  ptr(view: ArrayBufferView): unknown;
}

/** `proc_bsdinfo`'s size and the offsets read from it (sys/proc_info.h). */
export const BSDINFO_SIZE = 136;
const PROC_PIDTBSDINFO = 3;
/** pbi_flags: traced (a debugger holds it: never signalled). */
export const PROC_FLAG_TRACED = 2;
/** pbi_status: stopped, zombie (sys/proc.h). */
export const SSTOP = 4;
export const SZOMB = 5;
const RUSAGE_INFO_V6 = 6;
/** rusage_info_v6 in 64-bit words: user 2, system 3, child user 12, child system 13 (sys/resource.h). */
const RUSAGE_WORDS = 64;
const CTL_KERN = 1;
const KERN_PROCARGS2 = 49;
/** The most a process's arguments and environment take (KERN_ARGMAX on macOS). */
const ARGS_MAX = 1024 * 1024;

/** proc_bsdinfo's fields the throttler reads (pure). */
export function parseBsdInfo(buf: Uint8Array): Omit<ProcInfo, "sid"> {
  const v = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const u32 = (o: number) => v.getUint32(o, true);
  const sec = Number(v.getBigUint64(120, true));
  const usec = Number(v.getBigUint64(128, true));
  const status = u32(4);
  return {
    pid: u32(12),
    ppid: u32(16),
    uid: u32(20),
    pgid: u32(100),
    stopped: status === SSTOP,
    zombie: status === SZOMB,
    traced: (u32(0) & PROC_FLAG_TRACED) !== 0,
    start: sec * 1000 + Math.floor(usec / 1000),
  };
}

/**
 * The arguments and environment in a KERN_PROCARGS2 buffer (pure): argc, the exec path, NUL padding, argc arguments,
 * then the environment's `KEY=value` strings up to an empty one. Only strings read whole: a buffer cut short gives
 * what came before the cut.
 */
export function parseProcArgs(buf: Uint8Array, len: number): { argv: string[]; env: string[] } {
  const argv: string[] = [];
  const env: string[] = [];
  if (len < 4) return { argv, env };
  const argc = new DataView(buf.buffer, buf.byteOffset, len).getInt32(0, true);
  let i = 4;
  const nextString = (): string | null => {
    if (i >= len) return null;
    const s = i;
    while (i < len && buf[i] !== 0) i++;
    // Cut short: never a part of a value.
    if (i >= len) return null;
    const str = new TextDecoder().decode(buf.subarray(s, i));
    i++;
    return str;
  };
  // The exec path, then the NULs that pad it.
  if (nextString() === null) return { argv, env };
  while (i < len && buf[i] === 0) i++;
  for (let a = 0; a < argc; a++) {
    const arg = nextString();
    if (arg === null) return { argv, env };
    argv.push(arg);
  }
  for (;;) {
    const kv = nextString();
    if (!kv) return { argv, env };
    env.push(kv);
  }
}

/** The environment in a KERN_PROCARGS2 buffer (pure, parseProcArgs): only `keys` are returned. */
export function parseProcArgsEnv(buf: Uint8Array, len: number, keys: readonly string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const kv of parseProcArgs(buf, len).env) {
    const eq = kv.indexOf("=");
    if (eq <= 0) continue;
    const k = kv.slice(0, eq);
    if (keys.includes(k)) out[k] = kv.slice(eq + 1);
  }
  return out;
}

let loaded: ProcReader | null | undefined;

/** The real reader on macOS under Bun, else null (asked once). */
export function loadLibproc(): ProcReader | null {
  if (loaded !== undefined) return loaded;
  loaded = null;
  if (process.platform !== "darwin" || !process.versions.bun) return null;
  try {
    // A variable, so Node's loader never resolves it (this file loads on Node too).
    const name = "bun:ffi";
    const { dlopen, FFIType, ptr } = createRequire(import.meta.url)(name) as BunFfi;
    const lib = dlopen("/usr/lib/libSystem.B.dylib", {
      proc_listallpids: { args: [FFIType.ptr, FFIType.i32], returns: FFIType.i32 },
      proc_pidinfo: { args: [FFIType.i32, FFIType.i32, FFIType.u64, FFIType.ptr, FFIType.i32], returns: FFIType.i32 },
      proc_pid_rusage: { args: [FFIType.i32, FFIType.i32, FFIType.ptr], returns: FFIType.i32 },
      getsid: { args: [FFIType.i32], returns: FFIType.i32 },
      mach_timebase_info: { args: [FFIType.ptr], returns: FFIType.i32 },
      sysctl: { args: [FFIType.ptr, FFIType.u32, FFIType.ptr, FFIType.ptr, FFIType.ptr, FFIType.u64], returns: FFIType.i32 },
    });
    const s = lib.symbols;
    const tb = new Uint32Array(2);
    s.mach_timebase_info(ptr(tb));
    const nsPerTick = tb[0]! / (tb[1]! || 1);
    let pids = new Int32Array(4096);
    const bsd = new Uint8Array(BSDINFO_SIZE);
    const ru = new BigUint64Array(RUSAGE_WORDS);
    const mib = new Int32Array(3);
    const args = new Uint8Array(ARGS_MAX);
    const argsLen = new BigUint64Array(1);
    /** Read `pid`'s KERN_PROCARGS2 into `args` (its length in `argsLen`); false when unreadable. */
    const procArgs = (pid: number) => {
      mib[0] = CTL_KERN;
      mib[1] = KERN_PROCARGS2;
      mib[2] = pid;
      argsLen[0] = BigInt(args.byteLength);
      return s.sysctl(ptr(mib), 3, ptr(args), ptr(argsLen), null, 0) === 0;
    };
    loaded = {
      pids() {
        for (;;) {
          const n = s.proc_listallpids(ptr(pids), pids.byteLength);
          if (n <= 0) return [];
          // A full buffer may have cut the list: grow and ask again.
          if (n < pids.length) return Array.from(pids.subarray(0, n)).filter((p) => p > 0);
          pids = new Int32Array(pids.length * 2);
        }
      },
      info(pid) {
        if (s.proc_pidinfo(pid, PROC_PIDTBSDINFO, 0, ptr(bsd), BSDINFO_SIZE) !== BSDINFO_SIZE) return null;
        const i = parseBsdInfo(bsd);
        if (i.pid !== pid) return null;
        const sid = s.getsid(pid);
        return { ...i, sid: sid > 0 ? sid : 0 };
      },
      cpuNs(pid) {
        if (s.proc_pid_rusage(pid, RUSAGE_INFO_V6, ptr(ru)) !== 0) return null;
        return Number(ru[2]! + ru[3]! + ru[12]! + ru[13]!) * nsPerTick;
      },
      env(pid, keys) {
        return procArgs(pid) ? parseProcArgsEnv(args, Number(argsLen[0]), keys) : null;
      },
      args(pid) {
        return procArgs(pid) ? parseProcArgs(args, Number(argsLen[0])) : null;
      },
      kill(pid, sig) {
        process.kill(pid, sig);
      },
    };
  } catch (err) {
    console.log(`[agent-cpu] the macOS process table isn't readable here: ${err instanceof Error ? err.message : String(err)}`);
    loaded = null;
  }
  return loaded;
}
