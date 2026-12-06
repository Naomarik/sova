/**
 * The agents' priority on macOS while the agents' CPU limit is on (server/agent-cpu.ts): a chat, a worker, a project
 * service or its waited-for run, a merge queue step and the page build after landings start under
 * `/usr/sbin/taskpolicy -c utility`. taskpolicy execs the program in place (same pid, exit code and signals), and the
 * utility QoS clamp is inherited by everything the program starts (fork, exec, posix_spawn, a new session) and only
 * raised again on purpose, so Sova itself and the user's apps come first when the cores are short. It stands in for
 * the worker niceness, which macOS's scheduler ignores between processes. With the limit off nothing is prefixed.
 */
import { accessSync, constants } from "node:fs";
import { delimiter, isAbsolute, join, resolve } from "node:path";

export const TASKPOLICY = "/usr/sbin/taskpolicy";
/** The prefix: utility QoS for the program and all it starts. */
export const QOS_PREFIX: readonly string[] = [TASKPOLICY, "-c", "utility"];

const executable = (file: string): boolean => {
  try {
    accessSync(file, constants.X_OK);
    return true;
  } catch {
    return false;
  }
};

/**
 * `argv` under the QoS prefix (pure but for `isExec`). Only when the program is found as the spawn would find it (a
 * path against `cwd`, a name on `path`): a missing program then fails to start as it always did, never as
 * taskpolicy's exit 66.
 */
export function withQos(argv: readonly string[], o: { cwd?: string; path?: string }, isExec: (file: string) => boolean = executable): string[] {
  const prog = argv[0];
  if (!prog || !isExec(TASKPOLICY)) return [...argv];
  const found = prog.includes("/") ? isExec(isAbsolute(prog) ? prog : resolve(o.cwd ?? process.cwd(), prog)) : (o.path ?? "").split(delimiter).some((d) => !!d && isExec(join(d, prog)));
  return found ? [...QOS_PREFIX, ...argv] : [...argv];
}

let on = false;
/** Whether the agents start under the clamp (the limit is on and holds on this Mac). */
export const qosOn = (): boolean => on;
/** server/agent-cpu-mac/index.ts, as the limit comes on or goes off. */
export const setQosOn = (v: boolean): void => void (on = v);

/** `argv` under utility QoS while the limit is on (withQos), else as it is. */
export function qosArgv(argv: readonly string[], o: { cwd?: string; path?: string }): string[] {
  return on ? withQos(argv, o) : [...argv];
}
