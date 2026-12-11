// The git folder's reading for the new session card (server/git-folder.ts): sizes by stat, the
// two warnings and the line between them, the entry cap, the cache. Real files in a temp folder
// shaped like a git folder (the summary that carries it: git-folder.integration.test.ts).
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { lstat, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, beforeEach, test } from "node:test";
import { clearGitFolderCache, GIT_FOLDER_FOLDER_BATCH, GIT_FOLDER_STAT_BATCH, GIT_FOLDER_TTL_MS, gitFolderReading, measureGitFolder, OVERDUE_LOOSE, OVERDUE_PACKS, STUCK_LOCK_MS } from "./git-folder";

const tmp = realpathSync(mkdtempSync(join(tmpdir(), "sova-gitfolder-")));
after(() => rmSync(tmp, { recursive: true, force: true }));
beforeEach(() => clearGitFolderCache());
let n = 0;
const NOW = Date.UTC(2026, 9, 26, 12);

/** A git-folder-shaped tree: `packs` pack files of 1,000 bytes, `loose` loose objects of 10 bytes, a 100-byte config. */
function folder(o: { packs?: number; loose?: number; locks?: Record<string, number> } = {}): string {
  const dir = join(tmp, `g${n++}`, ".git");
  mkdirSync(join(dir, "objects", "pack"), { recursive: true });
  mkdirSync(join(dir, "objects", "info", "commit-graphs"), { recursive: true });
  writeFileSync(join(dir, "config"), "x".repeat(100));
  for (let i = 0; i < (o.packs ?? 0); i++) writeFileSync(join(dir, "objects", "pack", `pack-${i}.pack`), "p".repeat(1000));
  for (let i = 0; i < (o.loose ?? 0); i++) {
    const fan = join(dir, "objects", (i % 256).toString(16).padStart(2, "0"));
    mkdirSync(fan, { recursive: true });
    writeFileSync(join(fan, `obj${i}`), "l".repeat(10));
  }
  for (const [rel, ageMs] of Object.entries(o.locks ?? {})) {
    const p = join(dir, rel);
    writeFileSync(p, "");
    utimesSync(p, (NOW - ageMs) / 1000, (NOW - ageMs) / 1000);
  }
  return dir;
}

test("the size is every file's size, and a quiet folder carries no warning", async () => {
  const dir = folder({ packs: 3, loose: 5 });
  const r = await measureGitFolder(dir, NOW);
  assert.deepEqual(r, { path: dir, bytes: 3 * 1000 + 5 * 10 + 100, partial: false, packs: 3, loose: 5, warning: null, checkedAt: NOW });
  assert.equal(await measureGitFolder(join(tmp, "nothing-here"), NOW), null);
});

test("stuck: a cleanup lock more than an hour old, the oldest named; a fresh one is a cleanup running", async () => {
  const fresh = await measureGitFolder(folder({ locks: { "objects/pack/multi-pack-index.lock": STUCK_LOCK_MS - 60_000 } }), NOW);
  assert.equal(fresh?.warning, null);
  const dir = folder({ packs: OVERDUE_PACKS + 5, locks: { "objects/pack/multi-pack-index.lock": STUCK_LOCK_MS + 60_000, "objects/info/commit-graphs/commit-graph-chain.lock": 3 * STUCK_LOCK_MS } });
  const r = await measureGitFolder(dir, NOW);
  assert.deepEqual(r?.warning, { kind: "stuck", lock: "commit-graph-chain.lock", path: join(dir, "objects/info/commit-graphs/commit-graph-chain.lock"), since: NOW - 3 * STUCK_LOCK_MS }, "stuck wins over overdue");
});

test("a killed maintenance or gc run's lock (maintenance.lock, gc.pid) 2 hours old reads as stuck", async () => {
  for (const rel of ["objects/maintenance.lock", "gc.pid"]) {
    const dir = folder({ locks: { [rel]: 2 * 60 * 60_000 } });
    const r = await measureGitFolder(dir, NOW);
    assert.equal(r?.warning?.kind, "stuck", rel);
    assert.equal(r?.warning?.kind === "stuck" && r.warning.lock, rel.split("/").pop());
  }
});

test("overdue: more than 50 pack files or more than 6,700 loose objects, each count only when it is over", async () => {
  assert.equal((await measureGitFolder(folder({ packs: OVERDUE_PACKS }), NOW))?.warning, null, "exactly 50 is not over");
  assert.deepEqual((await measureGitFolder(folder({ packs: OVERDUE_PACKS + 1 }), NOW))?.warning, { kind: "overdue", packs: OVERDUE_PACKS + 1 });
  assert.deepEqual((await measureGitFolder(folder({ loose: OVERDUE_LOOSE + 1 }), NOW))?.warning, { kind: "overdue", loose: OVERDUE_LOOSE + 1 });
});

test("the entry cap makes the size a lower bound, and the pack count stays whole", async () => {
  const dir = folder({ packs: 4, loose: 40 });
  const r = await measureGitFolder(dir, NOW, 10);
  assert.equal(r?.partial, true);
  assert.equal(r?.packs, 4, "the pack folder is walked first");
  assert.ok(r!.bytes < 4 * 1000 + 40 * 10 + 100);
});

/** A git folder with a 1,000-byte pack file, a 100-byte config, `loose` loose objects in one fan folder
    and `folds` ref folders of `per` three-byte files each: 5 + folds folders, 4 + loose + folds × per entries. */
function fan(folds: number, per: number, loose = 0): string {
  const dir = join(tmp, `g${n++}`, ".git");
  mkdirSync(join(dir, "objects", "pack"), { recursive: true });
  mkdirSync(join(dir, "objects", "aa"), { recursive: true });
  writeFileSync(join(dir, "config"), "x".repeat(100));
  writeFileSync(join(dir, "objects", "pack", "pack-0.pack"), "p".repeat(1000));
  for (let i = 0; i < loose; i++) writeFileSync(join(dir, "objects", "aa", `obj${i}`), "l".repeat(10));
  for (let f = 0; f < folds; f++) {
    const d = join(dir, "refs", `b${f}`);
    mkdirSync(d, { recursive: true });
    for (let i = 0; i < per; i++) writeFileSync(join(d, `f${i}`), "r".repeat(3));
  }
  return dir;
}

/** The walk with its two file calls counted: how many ran at once for each, and how many awaited rounds
    it took (a round starts when one starts with none of its kind in flight, so the walk waited for it). */
async function counted(dir: string) {
  let running = 0;
  let peak = 0;
  let listPeak = 0;
  let rounds = 0;
  const reading = await measureGitFolder(dir, NOW, undefined, {
    lstat: async (p) => {
      if (running === 0) rounds++;
      peak = Math.max(peak, ++running);
      try {
        return await lstat(p);
      } finally {
        running--;
      }
    },
    readdir: async (p) => {
      if (running === 0) rounds++;
      listPeak = Math.max(listPeak, ++running);
      try {
        return await readdir(p);
      } finally {
        running--;
      }
    },
  });
  return { reading, peak, listPeak, rounds };
}

test("a round reads a batch of folders and stats their entries together: stat calls bounded, rounds by folders, not entries", async () => {
  const FOLDS = 100;
  const FOLDERS = 5 + FOLDS;
  // A round is one awaited listing and one awaited batch of stats: two turns per GIT_FOLDER_FOLDER_BATCH
  // folders, and the three folders the queue walks before it fans out (pack and the root, objects, then
  // the fan folder and refs) take a round each.
  const roundsBound = 2 * (Math.ceil(FOLDERS / GIT_FOLDER_FOLDER_BATCH) + 4);
  for (const [folds, per, loose] of [[0, 0, 200], [FOLDS, 1, 0], [FOLDS, 5, 120], [FOLDS, 40, 120]] as const) {
    const dir = fan(folds, per, loose);
    const { reading, peak, listPeak, rounds } = await counted(dir);
    const label = `${folds} ref folders of ${per}, ${loose} loose objects`;
    assert.deepEqual(reading, { path: dir, bytes: 1000 + 100 + 10 * loose + 3 * per * folds, partial: false, packs: 1, loose, warning: null, checkedAt: NOW }, `${label}: the reading is every file's size`);
    assert.ok(peak <= GIT_FOLDER_STAT_BATCH, `${label}: ${peak} stat'd at once`);
    assert.ok(listPeak <= GIT_FOLDER_FOLDER_BATCH, `${label}: ${listPeak} listed at once`);
    assert.equal(peak, GIT_FOLDER_STAT_BATCH, `${label}: the batch is filled`);
    assert.ok(rounds <= roundsBound, `${label}: ${rounds} awaited rounds, never one per entry (${4 + loose + folds * per} entries, bound ${roundsBound})`);
  }
});

test("a batch at a time reads the same folder as one at a time, wherever the cap cuts", async () => {
  // 89 entries: 4 packs, 1 config, 44 folders, 40 loose objects; the whole folder is 4,500 bytes.
  const dir = folder({ packs: 4, loose: 40 });
  for (let cap = 1; cap <= 100; cap++)
    assert.deepEqual(await measureGitFolder(dir, NOW, cap), await measureGitFolder(dir, NOW, cap, { batch: 1, folders: 1 }), `cap ${cap}`);
  assert.deepEqual(await measureGitFolder(dir, NOW, 89), { path: dir, bytes: 4500, partial: false, packs: 4, loose: 40, warning: null, checkedAt: NOW }, "89 entries is the whole folder");
  assert.deepEqual(await measureGitFolder(dir, NOW, 46), { path: dir, bytes: 4100, partial: true, packs: 4, loose: 0, warning: null, checkedAt: NOW }, "a cap of 46 stops in the folder names, before a loose object is counted");
});

test("a reading is reused for 5 minutes per folder", async () => {
  const dir = folder({ packs: 1 });
  let now = NOW;
  const first = await gitFolderReading(dir, () => now);
  writeFileSync(join(dir, "objects", "pack", "pack-new.pack"), "p".repeat(1000));
  now += GIT_FOLDER_TTL_MS - 1;
  assert.equal(await gitFolderReading(dir, () => now), first, "cached");
  now += 2;
  assert.equal((await gitFolderReading(dir, () => now))?.packs, 2, "read again once stale");
});
