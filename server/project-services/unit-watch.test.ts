import assert from "node:assert/strict";
import { watch as fsWatch, mkdirSync, mkdtempSync, rmSync, rmdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { sliceUnitWatch, type UnitWatch } from "./unit-watch";

/**
 * The unit watch over a stand-in user manager cgroup (a scratch folder): systemd makes a unit's folder in its slice at
 * each start and removes it at its end, and makes the slice's own folders on first use and prunes them. Real
 * inotify through fs.watch, as on a host; nothing is spawned. Each step waits for the event it causes.
 */

const roots: string[] = [];
after(() => {
  for (const r of roots) rmSync(r, { recursive: true, force: true });
});
const scratch = () => {
  const r = mkdtempSync(join(tmpdir(), "sova-unit-watch-"));
  roots.push(r);
  return r;
};
const PREFIX = "sova-svc-abc-";

const SLICE = "sova-services.slice";
/** A folder of another prefix's unit, made or removed in `slice`: never told, but it parts two changes of one name. */
const apart = (slice: string) => {
  const other = join(slice, "sova-hook-abc-apart.service");
  try {
    rmdirSync(other);
  } catch {
    mkdirSync(other);
  }
};

/** A watch whose told units queue up; `next()` waits (5 s at most) for the next batch. Bun tells two changes of one
    name in a row as one (the watch's users look after a delay, UNIT_LOOK_DELAY_MS), so a step that must be told on its
    own changes another name first (`apart`): a change of another name between them keeps both. */
function told(manager: string | null, extra: Partial<Parameters<typeof sliceUnitWatch>[0]> = {}) {
  const batches: string[][] = [];
  const armed: [boolean, string][] = [];
  let wake: (() => void) | null = null;
  const w: UnitWatch = sliceUnitWatch({ slice: SLICE, prefix: PREFIX, manager, ...extra }, {
    onChange: (u) => {
      batches.push(u);
      wake?.();
    },
    onArmed: (on, why) => armed.push([on, why]),
  });
  const next = async (): Promise<string[]> => {
    const deadline = Date.now() + 5_000;
    while (!batches.length) {
      if (Date.now() > deadline) throw new Error("no event within 5 s");
      await new Promise<void>((r) => {
        wake = r;
        setTimeout(r, 100);
      });
      wake = null;
    }
    return batches.shift()!;
  };
  return { w, next, batches, armed };
}

test("every start and end of a unit of its own prefix in the slice is told, by name; another prefix's never", async () => {
  const mgr = scratch();
  const slice = join(mgr, "sova.slice", SLICE);
  mkdirSync(slice, { recursive: true });
  const { w, next, batches } = told(mgr);
  try {
    assert.equal(w.armed, true);
    // Inotify keeps the order: the foreign unit's events come first, so seeing only ours proves they were dropped.
    mkdirSync(join(slice, "sova-hook-abc-x.service"));
    mkdirSync(join(slice, `${PREFIX}i1-web.service`));
    assert.deepEqual(await next(), [`${PREFIX}i1-web`]);
    assert.equal(w.covers(`${PREFIX}i1-web`), true);
    assert.equal(w.covers(`${PREFIX}i2-web`), false);
    assert.equal(w.covers("sova-hook-abc-x"), false, "another prefix's unit is never told, so never covered");
    rmdirSync(join(slice, "sova-hook-abc-x.service"));
    rmdirSync(join(slice, `${PREFIX}i1-web.service`));
    assert.deepEqual(await next(), [`${PREFIX}i1-web`]);
    assert.deepEqual(batches, []);
  } finally {
    w.close();
  }
});

test("a slice with no folder yet is waited for above it, and its units are told once it appears; a pruned slice the same", async () => {
  const mgr = scratch();
  mkdirSync(join(mgr, "sova.slice", "sova-chats.slice"), { recursive: true });
  const { w, next } = told(mgr);
  try {
    assert.equal(w.armed, true, "armed on the folder above it");
    const slice = join(mgr, "sova.slice", SLICE);
    mkdirSync(slice);
    // Its appearance: every unit is looked at ([]), since one may have started before the deeper watch.
    assert.deepEqual(await next(), []);
    mkdirSync(join(slice, `${PREFIX}i1-web.service`));
    assert.deepEqual(await next(), [`${PREFIX}i1-web`]);
    apart(slice);
    rmdirSync(join(slice, `${PREFIX}i1-web.service`));
    assert.deepEqual(await next(), [`${PREFIX}i1-web`]);
    apart(slice);
    // systemd prunes the empty slice: told as "look at every one", then watched again once it is back.
    rmdirSync(slice);
    assert.deepEqual(await next(), []);
    mkdirSync(slice);
    assert.deepEqual(await next(), []);
    mkdirSync(join(slice, `${PREFIX}i2-api.service`));
    assert.deepEqual(await next(), [`${PREFIX}i2-api`]);
    assert.equal(w.armed, true);
  } finally {
    w.close();
  }
});

test("a slice made while the watch arms above it: nothing in it counts as covered until the watch moves onto it, which it does at once", async () => {
  const mgr = scratch();
  const above = join(mgr, "sova.slice");
  mkdirSync(join(above, "sova-chats.slice"), { recursive: true });
  const slice = join(above, SLICE);
  const unit = `${PREFIX}i1-web`;
  let raced = false;
  const { w, next } = told(mgr, {
    // systemd makes the slice, with a unit in it, after the watch found it missing and before inotify watches its parent.
    watch: (dir, listener) => {
      if (!raced && dir === above) {
        raced = true;
        mkdirSync(join(slice, `${unit}.service`), { recursive: true });
      }
      return fsWatch(dir, { persistent: false }, listener);
    },
  });
  try {
    assert.ok(raced);
    assert.equal(w.covers(unit), false, "watched only above its slice: not covered");
    // The move onto the slice: every unit is looked at ([]).
    assert.deepEqual(await next(), []);
    assert.equal(w.covers(unit), true);
    rmdirSync(join(slice, `${unit}.service`));
    assert.deepEqual(await next(), [unit], "its end is told");
  } finally {
    w.close();
  }
});

test("a systemd that keeps a restarting unit's cgroup folder (before 254), or whose version can't be read: never armed, and why", () => {
  const mgr = scratch();
  mkdirSync(join(mgr, "sova.slice", SLICE), { recursive: true });
  for (const [v, armed] of [[253, false], [null, false], [254, true]] as const) {
    const { w } = told(mgr, { minSystemd: 254, systemd: () => v });
    assert.equal(w.armed, armed, `systemd ${v}`);
    if (!armed) assert.match(w.why ?? "", v === null ? /can't be read/ : /systemd 253 keeps/);
    w.close();
  }
});

test("no user manager cgroup: never armed, no re-arm timer, and why", () => {
  const timers: (() => void)[] = [];
  const { w, armed } = told(null, {
    timer: (_ms, fn) => {
      timers.push(fn);
      return () => {};
    },
  });
  assert.equal(w.armed, false);
  assert.match(w.why ?? "", /no user manager cgroup to watch/);
  assert.equal(timers.length, 0, "no re-arm timer is scheduled when there is no user manager cgroup");
  assert.deepEqual(armed, [], "the state at the start is read from `armed`, never told");
  w.close();
});

test("a watch that fails is told lost once, armed again `rearmMs` later, and told armed", () => {
  const mgr = scratch();
  mkdirSync(join(mgr, "sova.slice", SLICE), { recursive: true });
  let fail = true;
  const handlers: Record<string, (e: Error) => void> = {};
  const timers: (() => void)[] = [];
  const { w, armed } = told(mgr, {
    rearmMs: 30_000,
    timer: (ms, fn) => {
      assert.equal(ms, 30_000);
      timers.push(fn);
      return () => {};
    },
    watch: () => {
      if (fail) throw new Error("ENOSPC: no inotify watches left");
      return { close: () => {}, on: ((ev: string, fn: (e: Error) => void) => ((handlers[ev] = fn), undefined)) as never };
    },
  });
  assert.equal(w.armed, false);
  assert.equal(timers.length, 1, "a re-arm is planned");
  fail = false;
  timers.shift()!();
  assert.equal(w.armed, true);
  assert.deepEqual(armed, [[true, "armed again"]]);
  // A running watch that errors: lost, told once, another re-arm planned.
  handlers.error!(new Error("inotify gone"));
  assert.equal(w.armed, false);
  assert.deepEqual(armed.at(-1), [false, "the watch failed: inotify gone"]);
  assert.equal(timers.length, 1);
  w.close();
});
