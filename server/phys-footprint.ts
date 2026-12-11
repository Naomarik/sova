/**
 * This process's physical footprint on macOS (`ri_phys_footprint`, what Activity Monitor shows as Memory): what it
 * holds in RAM plus what macOS compressed or swapped out of it. RSS leaves the last two out, so on a Mac short of
 * memory a process can hold 11 GB while its RSS reads 2 GB. Read through libSystem's `proc_pid_rusage` by
 * `bun:ffi` (as server/agent-cpu-mac/libproc.ts reads the process table): no addon, no program run, about a
 * microsecond a read.
 *
 * Bun on macOS only (`bun:ffi` is Bun's; Node has none): `footprintReader()` answers null anywhere else, or when the
 * first read fails, and the caller keeps RSS. Imports nothing but node:module: the stall recorder's watchdog loads it
 * at boot.
 */
import { createRequire } from "node:module";

/** The part of `bun:ffi` used here (no Bun types in this repository). */
interface BunFfi {
  dlopen<K extends string>(path: string, symbols: Record<K, { args: unknown[]; returns: unknown }>): { symbols: Record<K, (...a: unknown[]) => number> };
  FFIType: Record<"ptr" | "i32", unknown>;
  ptr(view: ArrayBufferView): unknown;
}

/** rusage_info_v2 (sys/resource.h): a 16-byte uuid, then 64-bit words; the footprint is word 9, after the resident
    size (word 8). Every later version starts the same way. */
export const RUSAGE_INFO_V2 = 2;
export const RUSAGE_WORDS = 20;
export const FOOTPRINT_WORD = 9;

/** The footprint in a rusage_info_v2 buffer, in bytes; null when it reads none (pure, for tests). */
export function footprintOf(words: BigUint64Array): number | null {
  const v = Number(words[FOOTPRINT_WORD] ?? 0n);
  return Number.isFinite(v) && v > 0 ? v : null;
}

/** A reader of `pid`'s footprint (default this process), or null: not macOS, not Bun, or the first read failed. */
export function footprintReader(pid: number = process.pid, platform: NodeJS.Platform = process.platform): (() => number | null) | null {
  if (platform !== "darwin" || !process.versions.bun) return null;
  try {
    // A variable, so Node's loader never resolves it (this file loads on Node too).
    const name = "bun:ffi";
    const { dlopen, FFIType, ptr } = createRequire(import.meta.url)(name) as BunFfi;
    const lib = dlopen("/usr/lib/libSystem.B.dylib", {
      proc_pid_rusage: { args: [FFIType.i32, FFIType.i32, FFIType.ptr], returns: FFIType.i32 },
    });
    const words = new BigUint64Array(RUSAGE_WORDS);
    const at = ptr(words);
    const read = (): number | null => (lib.symbols.proc_pid_rusage(pid, RUSAGE_INFO_V2, at) === 0 ? footprintOf(words) : null);
    // The probe: a reader whose first read fails is no reader.
    return read() === null ? null : read;
  } catch {
    return null;
  }
}
