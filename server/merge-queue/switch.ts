import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { inForce } from "../../shared/settings/in-force";
import { MERGE_QUEUE } from "../../shared/settings/merge-queue";
import type { InForceOf } from "../../shared/settings-kit/read-point";
import { servedKey } from "./served-key";
import { projectKey } from "./store";
import { stateRoot } from "../state-root";

/**
 * A project's merge queue switch (al_1 q1): kept on this computer, beside the queue's own records
 * (`<state root>/merge-queue/<project key>/switch.json`), never in the project's .sova/project.json. A flip takes
 * effect at once and commits nothing. A project with no file is on: only turning it off writes one, and turning it
 * back on removes it.
 *
 * The file is the answer at every read: an edit made outside this server's QueueSwitch (a hand edit, another server
 * on the same state root) is seen at the next read, not only after a restart.
 */

export const SWITCH_FILE = "switch.json";

interface SwitchFile {
  v: 1;
  on: false;
  /** When it was turned off (ISO 8601). */
  at: string;
}

/** The switch document as the file holds it (parsed JSON), or undefined when missing or unreadable. */
function switchDoc(file: string): unknown {
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return undefined;
  }
}

/** The switch file of `root` (a main checkout) under `base` (the queue's records folder). */
const switchFileOf = (base: string, root: string): string => join(base, projectKey(servedKey(root)), SWITCH_FILE);

/** Settings → Merge Queue's read point answer for a project's switch: its value, what is stored and why. */
export type MergeQueueSwitchInForce = InForceOf<"merge-queue.on">;

/**
 * The one read point of Settings → Merge Queue's switch (rule R3): `merge-queue.on` from this computer's switch file
 * (`<base>/<project key>/switch.json`), read afresh at every call through the shared in-force rule. No file, an
 * unreadable or refused one, or a file holding no usable `on` holds the default on (true); a version 1 file saying
 * on false or true is stored. QueueSwitch.isOn and offSince answer through the same read.
 */
export function queueSwitchInForce(root: string, base: string = join(stateRoot(), "merge-queue")): MergeQueueSwitchInForce {
  const doc = switchDoc(switchFileOf(base, root));
  return { "merge-queue.on": inForce(MERGE_QUEUE["merge-queue.on"], { doc }) };
}

export class QueueSwitch {
  constructor(
    /** The queue's records folder (`<state root>/merge-queue`). */
    private readonly base: string,
    private readonly now: () => number = Date.now,
  ) {}

  private fileOf(key: string): string {
    return join(this.base, projectKey(key), SWITCH_FILE);
  }

  /** The merge queue of `root` (a main checkout) is switched on here. No file, or one that doesn't parse: on. */
  isOn(root: string): boolean {
    return queueSwitchInForce(root, this.base)["merge-queue.on"].value;
  }

  /** When it was turned off (ISO 8601); undefined while on. */
  offSince(root: string): string | undefined {
    if (this.isOn(root)) return undefined;
    const raw = switchDoc(this.fileOf(servedKey(root))) as Partial<SwitchFile> | undefined;
    return typeof raw?.at === "string" ? raw.at : undefined;
  }

  /** Turn the queue of `root` on or off; true: it changed. */
  set(root: string, on: boolean): boolean {
    const key = servedKey(root);
    if (this.isOn(key) === on) return false;
    const file = this.fileOf(key);
    if (on) rmSync(file, { force: true });
    else {
      mkdirSync(join(this.base, projectKey(key)), { recursive: true });
      const data: SwitchFile = { v: 1, on: false, at: new Date(this.now()).toISOString() };
      const tmp = `${file}.${process.pid}.${randomBytes(4).toString("hex")}.tmp`;
      writeFileSync(tmp, `${JSON.stringify(data)}\n`, { mode: 0o600 });
      renameSync(tmp, file);
    }
    return true;
  }
}

let live: { base: string; s: QueueSwitch } | null = null;

/** The server's switch, over `<state root>/merge-queue` (followed when the state root moves, as in tests). */
export function queueSwitch(base: string = join(stateRoot(), "merge-queue")): QueueSwitch {
  if (!live || live.base !== base) live = { base, s: new QueueSwitch(base) };
  return live.s;
}
