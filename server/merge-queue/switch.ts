import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { servedKey } from "../../pi-config/extensions/worktrees/served.ts";
import { projectKey } from "./store";
import { stateRoot } from "../state-root";

/**
 * A project's merge queue switch (al_1 q1): kept on this computer, beside the queue's own records
 * (`<state root>/merge-queue/<project key>/switch.json`), never in the project's .sova/project.json. A flip takes
 * effect at once and commits nothing. A project with no file is on: only turning it off writes one, and turning it
 * back on removes it.
 *
 * Only this server writes the file, so what it last wrote is kept in memory; the file is the answer after a restart.
 */

export const SWITCH_FILE = "switch.json";

interface SwitchFile {
  v: 1;
  on: false;
  /** When it was turned off (ISO 8601). */
  at: string;
}

export class QueueSwitch {
  private readonly known = new Map<string, boolean>();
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
    const key = servedKey(root);
    const hit = this.known.get(key);
    if (hit !== undefined) return hit;
    let on = true;
    try {
      const raw = JSON.parse(readFileSync(this.fileOf(key), "utf8")) as Partial<SwitchFile>;
      on = !(raw?.v === 1 && raw.on === false);
    } catch {
      on = true;
    }
    this.known.set(key, on);
    if (this.known.size > 500) for (const k of [...this.known.keys()].slice(0, 250)) this.known.delete(k);
    return on;
  }

  /** When it was turned off (ISO 8601); undefined while on. */
  offSince(root: string): string | undefined {
    if (this.isOn(root)) return undefined;
    try {
      const raw = JSON.parse(readFileSync(this.fileOf(servedKey(root)), "utf8")) as Partial<SwitchFile>;
      return typeof raw.at === "string" ? raw.at : undefined;
    } catch {
      return undefined;
    }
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
    this.known.set(key, on);
    return true;
  }

  /** Forget what was read (tests; a state root moved). */
  forget(): void {
    this.known.clear();
  }
}

let live: { base: string; s: QueueSwitch } | null = null;

/** The server's switch, over `<state root>/merge-queue` (followed when the state root moves, as in tests). */
export function queueSwitch(base: string = join(stateRoot(), "merge-queue")): QueueSwitch {
  if (!live || live.base !== base) live = { base, s: new QueueSwitch(base) };
  return live.s;
}
