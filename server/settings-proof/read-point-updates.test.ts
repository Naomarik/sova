// Run: pnpm test -- server/settings-proof/read-point-updates.test.ts
// Settings → General's Updates file (the `updates` store), one read point (rule R3): Update from, Check for updates
// automatically and Upgrade automatically come from server/updates/state.ts updatesInForce, read afresh on every call,
// which the UpdatesManager (its settings() and every read of the file) and so the row's GET /api/updates follow.
// Generated from the declarations (every ordered pair of each setting's values): save through the owner's writer,
// read; save another; rewrite the file by hand in place keeping its time, size and inode, read. A cached answer fails
// at the second save or the hand edit. A missing or invalid field is its default. Then a scan: only the owner names the
// file, only the manager reads the whole file, and the manager reads its settings through updatesInForce.
// Time (R6): under 1 s fresh; the manager is made with a stand-in check-only install, so no program runs.
import "../testing/scratch-agent-dir.ts";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, rmSync, statSync } from "node:fs";
import { dirname, join, normalize, relative } from "node:path";
import { describe, test } from "node:test";
import { isSetting, placesOf, settingsList, STORES, type Setting, type Store } from "../../shared/settings";
import type { UpdateSource } from "../../shared/protocol";
import { updatesFile, updatesInForce, writeUpdatesFile, type UpdatesFile } from "../updates/state";
import { UpdatesManager } from "../updates/manager";
import { importsOf } from "./imports.test.helper";
import { readsThrough, type Use } from "./read-point-picks.test.helper";
import { handEdit } from "./read-point.test.helper";

type Id = "general.update-source" | "general.auto-check" | "general.auto-upgrade";
const SETTINGS = settingsList().filter((d): d is Setting => isSetting(d) && d.store === "updates");
const FILE = () => updatesFile();
const pairs = (vs: unknown[]) => vs.flatMap((a) => vs.filter((b) => !Object.is(a, b)).map((b) => [a, b] as const));

const manager = (): UpdatesManager =>
  new UpdatesManager({
    file: FILE(),
    jobsDir: join(dirname(FILE()), "updates", "jobs"),
    repo: "",
    checksOff: true,
    startedHead: null,
    install: async () => ({ kind: "check-only", whyNot: "test", checkout: null, unit: null, launcher: null, installPort: null, noExtensions: false, noAppEntry: false }),
    git: () => {
      throw new Error("no git in the read point test");
    },
    now: () => Date.parse("2026-12-01T00:00:00Z"),
    timers: { set: () => 0 as never, clear: () => {} },
    startDelayMs: 0,
    launch: async () => null,
    port: () => 0,
    healthUrl: () => "",
    pid: 1,
    uid: 1,
    jobEnv: () => ({}),
    serverLog: "",
    log: () => {},
    restart: async () => null,
  });

const base = (over: Partial<UpdatesFile> = {}): UpdatesFile => ({
  source: { kind: "stable" },
  autoCheck: true,
  autoUpgrade: false,
  lastCheck: null,
  lastUpgrade: null,
  releases: null,
  holdAfter: null,
  ...over,
});
const SAVE: Record<Id, (v: unknown) => UpdatesFile> = {
  "general.update-source": (v) => base({ source: v as UpdateSource }),
  "general.auto-check": (v) => base({ autoCheck: v as boolean }),
  "general.auto-upgrade": (v) => base({ autoUpgrade: v as boolean }),
};
const PICK: Record<Id, (s: { source: UpdateSource; autoCheck: boolean; autoUpgrade: boolean }) => unknown> = {
  "general.update-source": (s) => s.source,
  "general.auto-check": (s) => s.autoCheck,
  "general.auto-upgrade": (s) => s.autoUpgrade,
};
const VALUES: Record<Id, unknown[]> = {
  "general.update-source": [{ kind: "stable" }, { kind: "master" }, { kind: "branch", branch: "feat/x" }, { kind: "release", tag: "v0.18.2" }],
  "general.auto-check": [true, false],
  "general.auto-upgrade": [false, true],
};

async function reads(id: Id) {
  const m = manager();
  return { updatesInForce: updatesInForce()[id].value, settings: PICK[id](m.settings()), "GET /api/updates": PICK[id]((await m.state()).settings) };
}
const all = (v: unknown) => ({ updatesInForce: v, settings: v, "GET /api/updates": v });

describe("the updates store's read point follows every write", () => {
  test("the store is the one the declarations name, its owner the read point's module", () => {
    assert.equal((STORES.updates as Store).owner, "server/updates/state.ts");
    assert.deepEqual(SETTINGS.map((d) => d.id).sort(), Object.keys(VALUES).sort(), "a new updates setting needs its field in updatesInForce");
  });

  for (const d of SETTINGS)
    for (const [a, b] of pairs(VALUES[d.id as Id]))
      test(`${d.id}: save ${JSON.stringify(a)}, save ${JSON.stringify(b)}, edit by hand back to ${JSON.stringify(a)}`, async () => {
        const id = d.id as Id;
        writeUpdatesFile(FILE(), SAVE[id](a));
        assert.deepEqual(await reads(id), all(a), "after the first save");
        writeUpdatesFile(FILE(), SAVE[id](b));
        const key = id === "general.update-source" ? "source" : id === "general.auto-check" ? "autoCheck" : "autoUpgrade";
        const edited = await handEdit(FILE(), (doc) => ({ ...doc, [key]: a }), () => reads(id));
        assert.deepEqual(edited.before, all(b), "after the second save");
        assert.deepEqual(edited.after, all(a), "after the hand edit");
        assert.equal(updatesInForce()[id].why, "stored");
      });
});

describe("the updates store's read point says what is stored and why", () => {
  test("no file, or fields the parse refuses, are the declarations' defaults", () => {
    rmSync(FILE(), { force: true });
    assert.deepEqual(updatesInForce()["general.update-source"], { value: { kind: "stable" }, why: "default", stored: undefined });
    assert.deepEqual(updatesInForce()["general.auto-check"], { value: true, why: "default", stored: undefined });
    assert.deepEqual(updatesInForce()["general.auto-upgrade"], { value: false, why: "default", stored: undefined });
    writeUpdatesFile(FILE(), base({ source: { kind: "nightly" } as never, autoCheck: "yes" as never, autoUpgrade: 1 as never }));
    assert.equal(updatesInForce()["general.update-source"].why, "default");
    assert.equal(updatesInForce()["general.auto-check"].why, "default");
    assert.equal(updatesInForce()["general.auto-upgrade"].why, "default");
  });
});

// ── The scan ────────────────────────────────────────────────────────────────

const ROOT = join(import.meta.dirname, "..", "..");
const OWNER = "server/updates/state.ts";
const READ_POINT = ["updatesInForce"];
const ALL = () => SETTINGS.map((d) => d.id as Id);
const READERS: Record<string, (u: Use) => readonly Id[]> = {
  updatesInForce: (u) => ("whole" in u ? ALL() : ALL().filter((id) => id === u.field)),
};
function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (name === "node_modules" || name.startsWith(".")) return [];
    return statSync(p).isDirectory() ? files(p) : /\.tsx?$/.test(name) && !/\.test\.|test\.helper|\.fixture\./.test(name) ? [p] : [];
  });
}
const sources = ["server", "src", "shared", "pi-config/extensions"]
  .flatMap((d) => files(join(ROOT, d)))
  .map((p) => {
    const path = relative(ROOT, p);
    const from = (spec: string) => (spec.startsWith(".") ? normalize(join(dirname(path), spec)) : spec).replace(/\.tsx?$/, "");
    const text = readFileSync(p, "utf8");
    return { path, text, found: importsOf(text).map((i) => ({ from: from(i.spec), names: i.names })) };
  });
const importersOf = (module: string, names: string[]) =>
  sources.filter((f) => f.found.some((i) => i.from === module && i.names.some((n) => n === "*" || names.includes(n)))).map((f) => f.path).sort();

describe("the updates store has one read point", () => {
  test("only the owner names the file string; only the manager reads the whole file; it reads its settings through updatesInForce", () => {
    const namers = sources.filter((f) => f.path !== OWNER && /["'`]updates\.json["'`]/.test(f.text)).map((f) => f.path);
    assert.deepEqual(namers, [], "only server/updates/state.ts names updates.json");
    assert.deepEqual(importersOf("server/updates/state", ["readUpdatesFile"]), ["server/updates/manager.ts"], "the manager is the whole file's only reader");
    const callers = importersOf("server/updates/state", READ_POINT);
    assert.deepEqual(callers, ["server/updates/manager.ts"], "the manager reads the settings through updatesInForce");
    const src = sources.find((f) => f.path === "server/updates/manager.ts")!;
    const reads = readsThrough(src.text, READERS, src.found.filter((i) => i.from === "server/updates/state").flatMap((i) => i.names));
    assert.deepEqual(reads, ALL().sort(), "the manager reads all three settings through the read point");
    for (const id of ALL()) assert.ok(placesOf(SETTINGS.find((d) => d.id === id)!).some((p) => p.by?.includes("server/updates/manager.ts")), `${id}: the manager is its declared place`);
  });
});
