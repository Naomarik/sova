import { execFileSync } from "node:child_process";
import { existsSync, watch as fsWatch, type FSWatcher } from "node:fs";
import { basename, join } from "node:path";
import { sliceCgroupPath, userManagerCgroup } from "./drivers";

/**
 * Systemd unit events with no program run and no poll: a watch (inotify, through `fs.watch`) on a slice's cgroup
 * folder under the user manager's (`…/user@<uid>.service/sova.slice/sova-agents.slice/sova-agents-services.slice`). systemd makes a unit's
 * cgroup folder there when the unit starts (each restart too) and removes it once the unit's last process is gone
 * (its main process failing, exiting, or being stopped), so every start and every end of a unit of that slice is
 * told, with nothing to look at in between. Linux with cgroup v2 only: anywhere else the watch is never armed and its
 * users go on polling. A slice whose folder isn't there yet (no unit has run in it since boot), or that goes (systemd
 * prunes it), is waited for on the nearest folder above it, and watched again once it appears.
 *
 * Two changes of one unit a few ms apart (a start and an end at once) may be told as one event (Bun merges them):
 * a user looks UNIT_LOOK_DELAY_MS after an event, never inside it, so its look sees where the unit ended up.
 */

/** How long after a told change its users look: longer than the window in which two changes are told as one. */
export const UNIT_LOOK_DELAY_MS = 250;

export interface UnitWatch {
  /** Events arrive: every start and end of a unit of the slice is told. */
  readonly armed: boolean;
  /** Why it is not armed, when it never can be here (for the log). */
  readonly why?: string;
  /** Whether unit `unit` (no `.service`) is told: of its prefix, its cgroup in the watched slice now (a running unit
      elsewhere is never told). */
  covers(unit: string): boolean;
  close(): void;
}

export interface UnitWatchHandlers {
  /** Units (no `.service`) whose cgroup appeared or went; [] when the watch can't tell which (look at every one). */
  onChange(units: string[]): void;
  /** After the watch was made: it was lost (no events until it is armed again, `rearmMs` later) or armed again; why, for the log. */
  onArmed?(armed: boolean, why: string): void;
}

export type UnitWatchFactory = (h: UnitWatchHandlers) => UnitWatch;

export interface SliceWatchOptions {
  /** The slice (`sova-agents-services.slice`). */
  slice: string;
  /** Only units whose name starts with this are told (`sova-svc-<state hash>-`); a function is read at each event. */
  prefix: string | (() => string);
  /** The user manager's cgroup folder (default userManagerCgroup(); null: none, never armed). */
  manager?: string | null;
  /** Tests: the folder watch and existence check. */
  watch?: (dir: string, listener: (event: string, name: string | Buffer | null) => void) => Pick<FSWatcher, "close" | "on">;
  exists?: (path: string) => boolean;
  /** How long after the watch is lost it is armed again (default 30 s). */
  rearmMs?: number;
  /** The least systemd version whose units this watch can follow (a unit restarted with `Restart=` needs 254, which
      removes its cgroup folder between two runs; before it the folder stays and its failures are never told). Below
      it, or when the version can't be read, the watch is never armed. */
  minSystemd?: number;
  /** Tests: systemd's version (default systemdVersion()). */
  systemd?: () => number | null;
  timer?: (ms: number, fn: () => void) => () => void;
}

export const UNIT_WATCH_REARM_MS = 30_000;
/** The systemd that removes a restarting unit's cgroup folder between its runs (its auto-restart passes through dead). */
export const RESTART_PRUNES_SYSTEMD = 254;

let version: number | null | undefined;
/** systemd's version, from `systemctl --version`, read once per server; null when it can't be read. */
export function systemdVersion(): number | null {
  if (version === undefined)
    try {
      version = Number(/^systemd (\d+)/m.exec(execFileSync("systemctl", ["--version"], { encoding: "utf8", timeout: 5_000 }))?.[1]) || null;
    } catch {
      version = null;
    }
  return version;
}

const realTimer = (ms: number, fn: () => void) => {
  const t = setTimeout(fn, ms);
  t.unref?.();
  return () => clearTimeout(t);
};

const realWatch: NonNullable<SliceWatchOptions["watch"]> = (dir, listener) => fsWatch(dir, { persistent: false }, listener);

/** A watch on `opts.slice`'s units (see the module's comment); `h.onChange` is told of every unit start and end. */
export function sliceUnitWatch(opts: SliceWatchOptions, h: UnitWatchHandlers): UnitWatch {
  if (opts.minSystemd !== undefined) {
    const v = (opts.systemd ?? systemdVersion)();
    if (v === null || v < opts.minSystemd) {
      const why = v === null ? "systemd's version can't be read" : `systemd ${v} keeps a restarting unit's cgroup folder (its failures are told from ${opts.minSystemd} on)`;
      return { armed: false, why, covers: () => false, close: () => {} };
    }
  }
  const rawManager = opts.manager === undefined ? userManagerCgroup() : opts.manager;
  if (!rawManager) return { armed: false, why: "no user manager cgroup to watch", covers: () => false, close: () => {} };
  const manager: string = rawManager;
  const watchDir = opts.watch ?? realWatch;
  const exists = opts.exists ?? existsSync;
  const timer = opts.timer ?? realTimer;
  const rearmMs = opts.rearmMs ?? UNIT_WATCH_REARM_MS;
  const parts = sliceCgroupPath(opts.slice).split("/").filter(Boolean);
  const target = join(manager, ...parts);
  const prefix = () => (typeof opts.prefix === "function" ? opts.prefix() : opts.prefix);

  let w: Pick<FSWatcher, "close" | "on"> | null = null;
  /** Bumped at each (re)arm: an event of an older watch is dropped. */
  let gen = 0;
  let armed = false;
  /** The watch sits on the slice's own folder, so its units' starts and ends are told (not only the slice's coming). */
  let onSliceNow = false;
  let closed = false;
  let started = false;
  let retry: (() => void) | null = null;

  const setArmed = (on: boolean, why: string) => {
    if (on === armed) return;
    armed = on;
    if (started) h.onArmed?.(on, why);
  };
  const drop = () => {
    gen++;
    onSliceNow = false;
    const old = w;
    w = null;
    try {
      old?.close();
    } catch {
      // already gone
    }
  };
  const lose = (why: string) => {
    drop();
    if (closed) return;
    setArmed(false, why);
    retry ??= timer(rearmMs, () => {
      retry = null;
      arm("armed again");
    });
  };
  const unitOf = (name: string): string | null => (name.endsWith(".service") && name.startsWith(prefix()) ? name.slice(0, -".service".length) : null);

  /** The folder to watch moved (the slice appeared or went): watched again outside this event's dispatch, then every
      unit looked at, since one may have started or ended between the two watches. */
  function moved(why: string): void {
    drop();
    queueMicrotask(() => {
      arm(why);
      if (!closed) h.onChange([]);
    });
  }

  function arm(why: string): void {
    if (closed) return;
    drop();
    // The deepest folder of the slice's path there is: the slice's own, else the one its next folder appears in.
    let dir = manager;
    let depth = 0;
    while (depth < parts.length && exists(join(dir, parts[depth]!))) dir = join(dir, parts[depth++]!);
    if (!exists(dir)) return lose(`${dir} is not there`);
    const mine = ++gen;
    const onSlice = depth === parts.length;
    try {
      w = watchDir(dir, (_event, raw) => {
        if (mine !== gen || closed) return;
        const name = raw === null || raw === undefined ? null : String(raw);
        if (onSlice) {
          // The slice's own folder went (its own name is told): what ran in it is gone; wait for it above.
          if (name === basename(dir) || !exists(dir)) return moved("the slice's folder went");
          if (name === null) return h.onChange([]);
          const unit = unitOf(name);
          if (unit) h.onChange([unit]);
          return;
        }
        // Waiting above the slice: its next folder appeared (or the one watched went).
        if (name === null || name === parts[depth] || !exists(dir)) {
          if (exists(join(dir, parts[depth]!)) || !exists(dir)) moved("the slice's folder appeared");
        }
      });
      w.on("error", (err: Error) => {
        if (mine === gen) lose(`the watch failed: ${err.message}`);
      });
    } catch (err) {
      return lose(`can't watch ${dir}: ${err instanceof Error ? err.message : String(err)}`);
    }
    onSliceNow = onSlice;
    setArmed(true, why);
    // The slice's next folder made between the look above and the watch: no event will tell it, so move down now.
    if (!onSlice && exists(join(dir, parts[depth]!))) moved("the slice's folder appeared while arming");
  }

  arm("armed");
  started = true;
  return {
    get armed() {
      return armed;
    },
    covers: (unit) => onSliceNow && unit.startsWith(prefix()) && exists(join(target, `${unit}.service`)),
    close() {
      closed = true;
      retry?.();
      retry = null;
      drop();
      armed = false;
    },
  };
}
