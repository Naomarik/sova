// The time on every server log line. Under systemd the journal stamps each line itself; anywhere else (the launchd
// agent's log file on macOS, the installer's background start, a terminal) a line would carry none, so each console
// line is given the time it was written, in UTC, at its start. Imported by server/index.ts before anything logs.
// Nothing heavy may be imported here.

import { fstatSync } from "node:fs";

/** The device and inode of an open fd, as `dev:ino` (null: it can't be read). */
export type StreamOf = (fd: number) => string | null;

const realStreamOf: StreamOf = (fd) => {
  try {
    const st = fstatSync(fd);
    return `${st.dev}:${st.ino}`;
  } catch {
    return null;
  }
};

/**
 * Whether lines written to `fd` need a time of their own: not when that fd is the journal's stream. systemd names the
 * stream in JOURNAL_STREAM (`dev:ino`), and a process started from such a unit inherits the variable with output
 * that may go elsewhere, so the fd itself is compared, as systemd says to.
 */
export function wantsLogTime(fd: number, env: NodeJS.ProcessEnv = process.env, streamOf: StreamOf = realStreamOf): boolean {
  const journal = env.JOURNAL_STREAM?.trim();
  return !journal || streamOf(fd) !== journal;
}

type Write = (...args: unknown[]) => void;

/** One console method that writes `stamp()` first. A first argument that is text takes the stamp into it, so a
    format string (`%s`, `%d`) still formats its arguments. */
export function stamped(write: Write, stamp: () => string): Write {
  return (...args: unknown[]) => {
    if (typeof args[0] === "string") write(`${stamp()} ${args[0]}`, ...args.slice(1));
    else write(stamp(), ...args);
  };
}

/** Each console method and the fd it writes to. */
const METHODS = [["log", 1], ["info", 1], ["debug", 1], ["warn", 2], ["error", 2]] as const;
let installed = false;

/** Stamp every console line of this process from now on, on each stream the journal doesn't stamp (once). Answers
    the methods it stamped. */
export function installLogTime(
  env: NodeJS.ProcessEnv = process.env,
  now: () => Date = () => new Date(),
  streamOf: StreamOf = realStreamOf,
  target: Pick<Console, (typeof METHODS)[number][0]> = console,
): string[] {
  if (target === console) {
    if (installed) return [];
    installed = true;
  }
  const done: string[] = [];
  for (const [m, fd] of METHODS) {
    if (!wantsLogTime(fd, env, streamOf)) continue;
    const write = target[m].bind(target) as Write;
    target[m] = stamped(write, () => now().toISOString()) as (typeof console)[typeof m];
    done.push(m);
  }
  return done;
}
