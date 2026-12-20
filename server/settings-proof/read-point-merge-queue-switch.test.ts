// Settings → Merge Queue's switch (`merge-queue-switch` store, <state root>/merge-queue/<project key>/switch.json), one
// read point (rule R3, the template of read-point-session-titles.test.ts): merge-queue.on's value in force comes from
// server/merge-queue/switch.ts queueSwitchInForce(root, base), read afresh at every call through the shared in-force rule
// and QueueSwitch.isOn/offSince answer through the same read. Generated over stored values: write through the owner's
// writer (QueueSwitch.set) or the file itself, read; rewrite the file by hand, in place, keeping its time, size and inode,
// read. A cached answer anywhere on the path (the old QueueSwitch known map included) fails at the hand edit. Then what
// is stored and why: no file, an unreadable or refused file and a file with no usable on hold the default on (true); a
// version 1 file saying false or true is stored; each project and base is its own. Then the scans: only the owner opens
// switch.json, callers are declared places or show-only, each setting a caller reads is one it is a place of, and
// QueueSwitch.isOn answers through the read point.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, describe, test } from "node:test";
import { isSetting, placesOf, settingsList, STORES, type Setting, type Store } from "../../shared/settings";
import { QueueSwitch, SWITCH_FILE, queueSwitchInForce, type MergeQueueSwitchInForce } from "../merge-queue/switch";
import { servedKey } from "../merge-queue/served";
import { projectKey } from "../merge-queue/store";
import { readsThrough, type Use } from "./read-point-picks.test.helper";
import { handEdit, importersOf, productSources, reachBeyond } from "./read-point.test.helper";

type Id = keyof MergeQueueSwitchInForce;
const ID = "merge-queue.on";
const SETTINGS = settingsList().filter((d): d is Setting => isSetting(d) && d.store === "merge-queue-switch");
const dirs: string[] = [];
const freshDir = (prefix: string): string => {
  const dir = mkdtempSync(join(tmpdir(), `sova-mqs-${prefix}-`));
  dirs.push(dir);
  return dir;
};
after(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});
const freshBase = () => freshDir("base");
const freshRoot = () => freshDir("root");
const fileOf = (base: string, root: string) => join(base, projectKey(servedKey(root)), SWITCH_FILE);
const writeFileOf = (base: string, root: string, text: string) => {
  const file = fileOf(base, root);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text);
};

/** Each way the switch is read: the read point and the server's QueueSwitch. */
function reads(base: string, root: string, sw = new QueueSwitch(base)) {
  const p = queueSwitchInForce(root, base)[ID];
  return {
    queueSwitchInForce: { value: p.value, why: p.why, stored: p.stored },
    "QueueSwitch.isOn (the server's read)": sw.isOn(root),
  };
}
const stored = (v: boolean) => ({ queueSwitchInForce: { value: v, why: "stored", stored: v }, "QueueSwitch.isOn (the server's read)": v });
const defaultOn = { queueSwitchInForce: { value: true, why: "default", stored: undefined }, "QueueSwitch.isOn (the server's read)": true };

describe("the merge queue's switch read point follows every write", () => {
  test("the store is the one the declarations name, its owner the read point's module, its one setting the switch", () => {
    assert.equal((STORES["merge-queue-switch"] as Store).owner, "server/merge-queue/switch.ts");
    assert.deepEqual(SETTINGS.map((d) => d.id), [ID]);
  });

  test("the owner writer stores off; on removes the file and reads the default on; a version 1 file saying on is stored true", () => {
    const base = freshBase();
    const root = freshRoot();
    const sw = new QueueSwitch(base, () => Date.UTC(2026, 10, 29));
    assert.deepEqual(reads(base, root, sw), defaultOn, "no file: on");
    assert.equal(sw.set(root, true), false, "already on");
    assert.equal(sw.set(root, false), true);
    assert.deepEqual(reads(base, root, sw), stored(false), "off through the writer is stored");
    assert.equal(sw.offSince(root), "2026-11-29T00:00:00.000Z");
    assert.equal(sw.set(root, true), true);
    assert.deepEqual(reads(base, root, sw), defaultOn, "on removes the file");
    writeFileOf(base, root, JSON.stringify({ v: 1, on: true, at: "2026-11-29T00:00:00.000Z" }));
    assert.deepEqual(reads(base, root, sw), stored(true), "a version 1 file saying on is stored true");
  });

  test("hand edits in place, keeping size, time and inode, are seen at the next read both ways", () => {
    const base = freshBase();
    const root = freshRoot();
    const sw = new QueueSwitch(base);
    const file = fileOf(base, root);
    const doc = (on: boolean) => JSON.stringify({ v: 1, on, at: "2026-11-29T00:00:00.000Z" });
    writeFileOf(base, root, `${doc(false)}${" ".repeat(128)}`);
    const toTrue = handEdit(file, (d) => ({ ...d, on: true }), () => reads(base, root, sw));
    assert.deepEqual(toTrue.before, stored(false), "before the hand edit");
    assert.deepEqual(toTrue.after, stored(true), "after the hand edit to true");
    const toFalse = handEdit(file, (d) => ({ ...d, on: false }), () => reads(base, root, sw));
    assert.deepEqual(toFalse.before, stored(true), "before the hand edit back");
    assert.deepEqual(toFalse.after, stored(false), "after the hand edit back to false");
  });
});

describe("the merge queue's switch read point says what is stored and why", () => {
  test("missing, unreadable and refused files hold the default on; valid false and true are stored; each project and base is its own; read afresh", () => {
    const base = freshBase();
    const root = freshRoot();
    const sw = new QueueSwitch(base);
    assert.deepEqual(reads(base, root, sw), defaultOn);
    for (const text of [
      "not json",
      "{",
      "null",
      "[]",
      "3",
      JSON.stringify({ v: 2, on: false }),
      JSON.stringify({ v: 1, on: "no" }),
      JSON.stringify({ v: 1, on: null }),
      JSON.stringify({ v: 1 }),
      JSON.stringify({ on: false }),
    ]) {
      writeFileOf(base, root, text);
      assert.deepEqual(reads(base, root, sw), defaultOn, text);
    }
    writeFileOf(base, root, JSON.stringify({ v: 1, on: false, at: "t1" }));
    assert.deepEqual(reads(base, root, sw), stored(false));
    writeFileOf(base, root, JSON.stringify({ v: 1, on: true, at: "t2" }));
    assert.deepEqual(reads(base, root, sw), stored(true), "read afresh on every call, even on the same QueueSwitch instance");
    rmSync(fileOf(base, root));
    assert.deepEqual(reads(base, root, sw), defaultOn, "a deleted file turns the queue back on at the next read");
    writeFileOf(base, root, JSON.stringify({ v: 1, on: false, at: "t3" }));
    const otherRoot = freshRoot();
    assert.deepEqual(reads(base, otherRoot, sw), defaultOn, "another project's switch is its own");
    const otherBase = freshBase();
    writeFileOf(otherBase, root, JSON.stringify({ v: 1, on: false, at: "t4" }));
    assert.deepEqual(reads(base, root, sw), stored(false), "another base doesn't change the first");
    assert.deepEqual(reads(otherBase, root, new QueueSwitch(otherBase)), stored(false));
  });
});

// ── The scan ────────────────────────────────────────────────────────────────

const OWNER = "server/merge-queue/switch.ts";
const OWNER_MODULE = "server/merge-queue/switch";
/** The read point and the owner's switch (its isOn and set). */
const READ_POINT = ["queueSwitchInForce", "queueSwitch", "QueueSwitch"];
/** What any module may take from the owner beside the read point: the file's name and the answer type. */
const ANY = ["SWITCH_FILE", "MergeQueueSwitchInForce"];
/** Modules that may take more from the owner, the names, and why. */
const PER: Record<string, { names: string[]; why: string }> = {
  "server/merge-queue/served.ts": { names: ["*"], why: "dynamically imports queueSwitch when the served rule starts (the switchedOn check)" },
  "server/merge-queue/wire.ts": { names: ["*"], why: "dynamically imports queueSwitch when the merge queues start (the switchedOn check)" },
};
/** Product modules that name switch.json outside the owner, and why none of them opens it behind the read point. */
const NAMES_FILE: Record<string, string> = {
  "shared/settings/stores.ts": "the store's declaration",
};
/** Callers that only show or flip the switch, and why. */
const SHOW_ONLY: Record<string, { shows: "all"; why: string }> = {
  "server/merge-queue/switch-routes.ts": { shows: "all", why: "Settings → Merge Queue's own switch route: shows whether the queue is on and flips it" },
};

const sources = productSources();
const declared = settingsList().filter((d) => isSetting(d) && d.store === "merge-queue-switch");
const named = new Set(declared.flatMap((d) => placesOf(d).flatMap((p) => p.by ?? [])));
const callers = () => importersOf(sources, OWNER_MODULE, READ_POINT).filter((m) => m !== OWNER).sort();
/** Every read of the read point is the one setting the file keeps. */
const READERS: Record<string, (use: Use) => readonly Id[]> = Object.fromEntries(READ_POINT.map((n) => [n, () => [ID as Id]]));

describe("the merge queue's switch has one read point", () => {
  test("only the owner reaches the owner's readers or opens switch.json", () => {
    assert.deepEqual(reachBeyond(sources, OWNER, { readPoint: READ_POINT, any: ANY, per: PER }), [], "read this computer's switch through server/merge-queue/switch.ts queueSwitchInForce or QueueSwitch");
    for (const m of Object.keys(PER)) assert.ok(sources.find((f) => f.path === m)?.found.some((i) => i.from === OWNER_MODULE), `${m} still imports the owner`);
    const name = /["'`](?:[^"'`\n]*\/)?switch\.json["'`]/;
    const naming = sources.filter((f) => f.path !== OWNER && name.test(f.text)).map((f) => f.path);
    assert.deepEqual(naming.filter((m) => !NAMES_FILE[m]), [], "only the owner opens switch.json");
    for (const m of Object.keys(NAMES_FILE)) assert.ok(naming.includes(m), `${m} still names the file`);
    assert.ok(name.test(sources.find((f) => f.path === OWNER)!.text), "the file scan finds the owner's own read");
  });

  test("every caller of the read point is a place a declaration names, or show-only", () => {
    const found = callers();
    assert.deepEqual(found.filter((m) => !named.has(m) && !SHOW_ONLY[m]), [], "a module that follows the merge queue's switch is one of its places: add it to the follower's by");
    for (const m of ["server/merge-queue/served.ts", "server/merge-queue/wire.ts", "server/merge-queue/switch-routes.ts", "server/project-services/release-wire.ts"])
      assert.ok(found.includes(m), `${m} calls the read point`);
  });

  test("each setting a caller reads through the read point is one it is a place of, or one it only shows", () => {
    const stray = callers()
      .filter((m) => !SHOW_ONLY[m])
      .flatMap((m) => {
        const src = sources.find((f) => f.path === m)!;
        const taken = src.found.filter((i) => i.from === OWNER_MODULE).flatMap((i) => i.names);
        return readsThrough(src.text, READERS, taken)
          .filter((id) => !placesOf(SETTINGS.find((d) => d.id === id)!).some((p) => p.by?.includes(m)))
          .map((id) => `${m}: ${id}`);
      });
    assert.deepEqual(stray, [], "a module that reads the merge queue's switch is one of its places");
  });

  test("QueueSwitch.isOn answers through queueSwitchInForce, never opening the file on its own", () => {
    const base = freshBase();
    const root = freshRoot();
    const sw = new QueueSwitch(base);
    writeFileOf(base, root, JSON.stringify({ v: 1, on: false, at: "t1" }));
    assert.equal(queueSwitchInForce(root, base)[ID].value, false);
    assert.equal(sw.isOn(root), false, "isOn answers the read point's value in force");
    writeFileOf(base, root, JSON.stringify({ v: 1, on: true, at: "t2" }));
    assert.equal(queueSwitchInForce(root, base)[ID].value, true);
    assert.equal(sw.isOn(root), true, "a later write to the same file is seen at the next isOn");
    // Divergent: a refused version says off in the file, while the read point holds the default on.
    writeFileOf(base, root, JSON.stringify({ v: 2, on: false, at: "t3" }));
    assert.equal((JSON.parse(readFileSync(fileOf(base, root), "utf8")) as { on: boolean }).on, false, "the stored document says off");
    assert.deepEqual(queueSwitchInForce(root, base)[ID], { value: true, why: "default", stored: undefined });
    assert.equal(sw.isOn(root), true, "isOn answers the read point's default, not the refused stored off");
    rmSync(fileOf(base, root));
    assert.equal(sw.isOn(root), true, "no file: on");
  });
});
