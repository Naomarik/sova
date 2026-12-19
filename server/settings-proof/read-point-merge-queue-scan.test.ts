// Settings → Merge Queue's scan choice (`merge-queue-scan` store, <state root>/merge-queue/<project key>/scan.json), one
// read point (rule R3, the template of read-point-session-titles.test.ts): merge-queue.scan-here's value in force comes
// from server/merge-queue/scan-level.ts scanLevelInForce(dir), read afresh at every call through the shared in-force
// rule, and readScanOverride, scanSetting and scanLevelOf answer through the same file read. Generated over levels: save
// A through the owner's writer (writeScanOverride), read; save B, read; rewrite the file by hand, in place, keeping its
// time, size and inode, read. A cached answer anywhere on the path fails at the second save or the hand edit. Then what
// is stored and why: missing, unreadable and refused files hold the default null; cleared and valid levels; each folder
// its own. Then the scans: only the owner opens scan.json, callers are declared places or show-only, and each setting a
// caller reads is one it is a place of.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, test } from "node:test";
import { isSetting, placesOf, settingsList, STORES, type Setting, type Store } from "../../shared/settings";
import { SCAN_LEVELS, type ScanLevel } from "../../shared/merge-queue-settings";
import { readScanOverride, scanLevelInForce, scanLevelOf, scanSetting, writeScanOverride, type MergeQueueScanInForce } from "../merge-queue/scan-level";
import { readsThrough, type Use } from "./read-point-picks.test.helper";
import { handEdit, importersOf, pairs, productSources, reachBeyond } from "./read-point.test.helper";

type Id = keyof MergeQueueScanInForce;
const ID = "merge-queue.scan-here";
const SETTINGS = settingsList().filter((d): d is Setting => isSetting(d) && d.store === "merge-queue-scan");
const dirs: string[] = [];
const freshDir = (): string => {
  const dir = mkdtempSync(join(tmpdir(), "sova-mqscan-read-point-"));
  dirs.push(dir);
  return dir;
};
after(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});
const fileOf = (dir: string) => join(dir, "scan.json");
const VALUES = [...SCAN_LEVELS] as ScanLevel[];

/** Each way the scan choice is read: the read point, the owner's override read and the two effective-level readers. */
function reads(dir: string) {
  const p = scanLevelInForce(dir)[ID];
  return {
    scanLevelInForce: { value: p.value, why: p.why, stored: p.stored },
    "readScanOverride (the row's read)": readScanOverride(dir)?.level ?? null,
    "scanSetting (the screen's view)": scanSetting(undefined, dir).effective,
    "scanLevelOf (a run's choice)": scanLevelOf(undefined, dir),
  };
}
const all = (v: ScanLevel) => ({
  scanLevelInForce: { value: v, why: "stored", stored: v },
  "readScanOverride (the row's read)": v,
  "scanSetting (the screen's view)": v,
  "scanLevelOf (a run's choice)": v,
});
const defaults = {
  scanLevelInForce: { value: null, why: "default", stored: undefined },
  "readScanOverride (the row's read)": null,
  "scanSetting (the screen's view)": "names-and-secrets",
  "scanLevelOf (a run's choice)": "names-and-secrets",
};

describe("the scan choice's read point follows every write", () => {
  test("the store is the one the declarations name, its owner the read point's module, its one setting the level", () => {
    assert.equal((STORES["merge-queue-scan"] as Store).owner, "server/merge-queue/scan-level.ts");
    assert.deepEqual(SETTINGS.map((d) => d.id), [ID]);
  });

  for (const [a, b] of pairs(VALUES) as [ScanLevel, ScanLevel][])
    test(`save ${a}, save ${b}, edit by hand back to ${a}`, () => {
      const dir = freshDir();
      writeScanOverride(dir, a);
      assert.deepEqual(reads(dir), all(a), "after the first save");
      writeScanOverride(dir, b);
      writeFileSync(fileOf(dir), `${readFileSync(fileOf(dir), "utf8")}${" ".repeat(128)}`);
      const edited = handEdit(fileOf(dir), (doc) => ({ ...doc, level: a }), () => reads(dir));
      assert.deepEqual(edited.before, all(b), "after the second save");
      assert.deepEqual(edited.after, all(a), "after the hand edit");
    });

  test("clearing removes the choice: the default null is in force and the project's level stands", () => {
    const dir = freshDir();
    writeScanOverride(dir, "off");
    assert.deepEqual(reads(dir), all("off"));
    writeScanOverride(dir, null);
    assert.deepEqual(reads(dir), defaults);
    assert.equal(scanSetting("secrets-only", dir).effective, "secrets-only", "with no override the project's choice is effective");
    assert.equal(scanSetting("secrets-only", dir).from, "project");
    assert.equal(scanLevelOf("off", dir), "off");
  });
});

describe("the scan choice's read point says what is stored and why", () => {
  test("missing, unreadable and refused files hold the default null; valid levels are stored", () => {
    const dir = freshDir();
    assert.deepEqual(reads(dir), defaults);
    for (const text of [
      "not json",
      "{",
      "null",
      "[]",
      "3",
      JSON.stringify({ v: 2, level: "off" }),
      JSON.stringify({ v: "1", level: "off" }),
      JSON.stringify({ v: 1, level: "nope" }),
      JSON.stringify({ v: 1, level: null }),
      JSON.stringify({ v: 1 }),
      JSON.stringify({ level: "off" }),
    ]) {
      writeFileSync(fileOf(dir), text);
      assert.deepEqual(reads(dir), defaults, text);
      assert.equal(readScanOverride(dir), null, text);
    }
    for (const level of VALUES) {
      writeFileSync(fileOf(dir), JSON.stringify({ v: 1, level, at: "2026-12-04T00:00:00.000Z" }));
      assert.deepEqual(reads(dir), all(level));
    }
  });

  test("each queue folder's file is its own and the read point reads it afresh", () => {
    const one = freshDir();
    const two = freshDir();
    writeScanOverride(one, "off");
    assert.equal(scanLevelInForce(one)[ID].value, "off");
    assert.deepEqual(reads(two), defaults);
    writeScanOverride(two, "secrets-only");
    assert.equal(scanLevelInForce(two)[ID].value, "secrets-only");
    assert.equal(scanLevelInForce(one)[ID].value, "off", "another folder's choice is its own");
    writeFileSync(fileOf(one), JSON.stringify({ v: 1, level: "names-and-secrets" }));
    assert.equal(scanLevelInForce(one)[ID].value, "names-and-secrets", "read afresh on every call");
  });
});

// ── The scan ────────────────────────────────────────────────────────────────

const OWNER = "server/merge-queue/scan-level.ts";
const OWNER_MODULE = "server/merge-queue/scan-level";
/** The read point and the owner's readers. */
const READ_POINT = ["scanLevelInForce", "readScanOverride", "scanSetting", "scanLevelOf"];
/** What any module may take from the owner beside the read point: types, constants, pure helpers and the writer. */
const ANY = ["SCAN_FILE", "SCAN_WORDS", "MergeQueueScanInForce", "ScanOverride", "writeScanOverride", "scans", "scansNames"];
/** Modules that may take more from the owner, the names, and why. */
const PER: Record<string, { names: string[]; why: string }> = {
  "server/merge-queue/setup-map.ts": { names: ["*"], why: "dynamically imports scanSetting to show the scan level in force on the setup map" },
};
/** Product modules that name scan.json outside the owner, and why none of them opens it behind the read point. */
const NAMES_FILE: Record<string, string> = {
  "shared/settings/stores.ts": "the store's declaration",
};
/** Callers that only show the scan choice, and why. */
const SHOW_ONLY: Record<string, { shows: "all"; why: string }> = {
  "server/merge-queue/settings.ts": { shows: "all", why: "Settings → Merge Queue's settings view: shows the scan level in effect and where it comes from" },
};

const sources = productSources();
const declared = settingsList().filter((d) => isSetting(d) && d.store === "merge-queue-scan");
const named = new Set(declared.flatMap((d) => placesOf(d).flatMap((p) => p.by ?? [])));
const callers = () => importersOf(sources, OWNER_MODULE, READ_POINT).filter((m) => m !== OWNER).sort();
/** Every read of the read point is the one setting the file keeps. */
const READERS: Record<string, (use: Use) => readonly Id[]> = Object.fromEntries(READ_POINT.map((n) => [n, () => [ID as Id]]));

describe("the scan choice has one read point", () => {
  test("only the owner reaches the owner's readers or opens scan.json", () => {
    assert.deepEqual(reachBeyond(sources, OWNER, { readPoint: READ_POINT, any: ANY, per: PER }), [], "read this computer's scan choice through server/merge-queue/scan-level.ts scanLevelInForce or its readers");
    for (const m of Object.keys(PER)) assert.ok(sources.find((f) => f.path === m)?.found.some((i) => i.from === OWNER_MODULE), `${m} still imports the owner`);
    const name = /["'`](?:[^"'`\n]*\/)?scan\.json["'`]/;
    const naming = sources.filter((f) => f.path !== OWNER && name.test(f.text)).map((f) => f.path);
    assert.deepEqual(naming.filter((m) => !NAMES_FILE[m]), [], "only the owner opens scan.json");
    for (const m of Object.keys(NAMES_FILE)) assert.ok(naming.includes(m), `${m} still names the file`);
    assert.ok(name.test(sources.find((f) => f.path === OWNER)!.text), "the file scan finds the owner's own read");
  });

  test("every caller of the read point is a place a declaration names, or show-only", () => {
    const found = callers();
    assert.deepEqual(found.filter((m) => !named.has(m) && !SHOW_ONLY[m]), [], "a module that follows the scan choice is one of its places: add it to the follower's by");
    for (const m of ["server/merge-queue/queue.ts", "server/merge-queue/settings.ts", "server/merge-queue/setup-map.ts"]) assert.ok(found.includes(m), `${m} calls the read point`);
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
    assert.deepEqual(stray, [], "a module that reads the scan choice is one of its places");
  });
});
