import { servedKey as readServedKey } from "../../pi-config/extensions/worktrees/served.ts";

/** Tests: real paths resolved from disk, not reused. */
export const servedKeyWork = { resolved: 0 };

/** One synchronous run's keys: a listing asks the key of the same few project roots once per row. Gone at the end of
    the run (a microtask), so a key is never older than the run that asked for it. */
let thisRun: Map<string, string> | null = null;

/** A path as merge-served.json compares it (pi-config's servedKey: realpath'd when it exists, absolute, no trailing
    slash), worked out once per path in one synchronous run. */
export function servedKey(path: string): string {
  if (!thisRun) {
    const mine = new Map<string, string>();
    thisRun = mine;
    queueMicrotask(() => { if (thisRun === mine) thisRun = null; });
  }
  const hit = thisRun.get(path);
  if (hit !== undefined) return hit;
  servedKeyWork.resolved++;
  const key = readServedKey(path);
  thisRun.set(path, key);
  return key;
}
