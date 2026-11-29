import { type InLine, inLineOfEntries, type MergeQueues, type ProjectQueue } from "./queue";
import { servedKey } from "./served";

/**
 * Turning a project's merge queue off (§app.merge-queue/switch, al_1 q2): what the confirm lists, when the switch is
 * refused, and what turning it off does to the branches the queue holds. The switch itself (its file, the served
 * rule, the route) is switch.ts and the toggle route's; this is called by that route, after the switch reads off.
 * Turning it back on is the same call first (turnOff, while the switch still reads off: it removes whatever a crash
 * left in line), then the switch: nothing is re-queued, each branch waits for a new Land.
 */

export interface SwitchOffDeps {
  /** The server's queues (null: the queue isn't started). */
  queues: () => MergeQueues | null;
  /** The project's open release, if any (the releaser's records). */
  openRelease: (root: string) => { tag?: string | null; state: string } | null;
}

let override: SwitchOffDeps | null = null;
/** Tests: stand in the queues and the releaser. */
export function setSwitchOffDepsForTest(d: SwitchOffDeps | null): void {
  override = d;
}

async function depsNow(): Promise<SwitchOffDeps> {
  if (override) return override;
  const [{ mergeQueues }, { releaser }] = await Promise.all([import("./wire"), import("../project-services/release-wire")]);
  return { queues: () => mergeQueues(), openRelease: (root) => releaser()?.openRecord(root) ?? null };
}

/** The loaded queue of `root` (never loads one: a queue that isn't loaded holds no branch in line). */
async function loadedOf(qs: MergeQueues | null, root: string): Promise<{ key: string; q: ProjectQueue } | null> {
  if (!qs) return null;
  for (const key of [...new Set([root, servedKey(root)])]) {
    const p = qs.peek(key);
    const q = p ? await p.catch(() => null) : null;
    if (q) return { key, q };
  }
  return null;
}

export const RELEASE_OPEN_WORDS = "A release is open for this project: finish or cancel it before turning the merge queue off.";
export const SAVE_WAITS_WORDS = "A settings save is waiting to land: wait for it, or cancel it, before turning the merge queue off.";

/** Why turning `root`'s queue off is refused now, or null: a release is open, or a settings save waits for the queue. */
export async function switchBlocked(root: string): Promise<string | null> {
  const d = await depsNow();
  if (d.openRelease(root) ?? d.openRelease(servedKey(root))) return RELEASE_OPEN_WORDS;
  const l = await loadedOf(d.queues(), root);
  if (l?.q.saveWaits()) return SAVE_WAITS_WORDS;
  return null;
}

/** What the confirm lists: the branches the queue holds (`waiting`: every one not checking; `openRequests`: those
 *  whose request is open on the host), from the loaded queue, else from its records on disk (no queue is loaded to
 *  answer: what turnOff would remove is what the confirm names). Zeros when none. */
export async function inLineOf(root: string): Promise<InLine> {
  const qs = (await depsNow()).queues();
  const l = await loadedOf(qs, root);
  if (l) return l.q.inLine();
  return inLineOfEntries(qs ? qs.recordedEntries(root) : []);
}

/**
 * The switch reads off now: the running check stops, every entry the queue holds is removed ("merge queue switched
 * off"; nothing of a branch deleted, landed history kept), each branch's chat hears one line, and the queue is
 * unloaded (its records stay on disk). Called after the switch is written, so nothing new joins meanwhile.
 */
export async function turnOff(root: string): Promise<{ removed: number }> {
  const qs = (await depsNow()).queues();
  if (!qs) return { removed: 0 };
  // Not loaded but recorded (a turn-off a crash cut short, or a stop): loaded now, while the switch reads off, so
  // nothing it held is ever resumed; an off queue starts no run meanwhile.
  const l = (await loadedOf(qs, root)) ?? (qs.recorded(root) ? { key: root, q: await qs.get(root) } : null);
  if (!l) return { removed: 0 };
  const removed = await l.q.switchOff();
  await qs.unload(l.key);
  return { removed: removed.length };
}
