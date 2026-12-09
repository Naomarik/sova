import assert from "node:assert/strict";
import { test } from "node:test";
import { appendFileSync, chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, symlinkSync, unlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { tourEditionAssetsFixture, tourEditionFixture } from "../../shared/tour-fixtures";
import { TourStore } from "./store";
import { TOUR_SHARES_FILE, TourShares } from "./shares";
import { TourJobStore } from "./job";
import { TourPrivateStore } from "./private";
import { markTourSessionDeleted } from "./deleted";
import { startTourSweep, sweepMissingTourOwners, tourOwnerStates, tourSweepCounters } from "./sweep";
import { captureTourOwnerRoots, currentTourOwnerRoot, forgetTourOwner, knownTourOwnerState, readKnownTourOwner, rememberTourOwner, scanTourOwnerFiles, tourOwnerPath } from "./ownership";
import { extraSessionRoots, setExtraSessionRoots, SESSIONS_DIR } from "../paths";
import { digest } from "./assets";
import { randomUUID } from "node:crypto";
import { stateRoot } from "../state-root";
import { idleCounters } from "../idle-readout";
import { chatHome, ensureChatHome, homeSessionsDir, homesRoot } from "../chat-homes/root";

const at = "2026-01-02T03:04:05.000Z";
function setup() {
  const root = mkdtempSync(join(tmpdir(), "tour-sweep-")), state = join(root, "state"), sessions = join(root, "sessions");
  mkdirSync(sessions, { recursive: true });
  const store = new TourStore(join(state, "tours")), shares = new TourShares(state, store), jobs = new TourJobStore(join(state, "tour-jobs"));
  const publish = (id: string) => { const e = tourEditionFixture(); e.sessionId = id; store.publishEdition(e, tourEditionAssetsFixture()); return e; };
  const header = (id: string, headerId = id) => writeFileSync(join(sessions, `fixture_${id}.jsonl`), JSON.stringify({ type: "session", version: 3, id: headerId, timestamp: at, cwd: root }) + "\n");
  const knownAbsent = async (id: string) => { header(id); assert.equal(await rememberTourOwner(id, join(sessions, `fixture_${id}.jsonl`), { root: state, sessionRoots: [{ path: sessions, flat: true }] }), true); unlinkSync(join(sessions, `fixture_${id}.jsonl`)); };
  const cleanup = async (id: string) => { markTourSessionDeleted(state, id); shares.deleteSession(id); jobs.removeSession(id); new TourPrivateStore(join(state, "tour-private")).removeSession(id); store.deleteSession(id); forgetTourOwner(id, state); };
  return { root, state, sessions, store, shares, jobs, publish, header, knownAbsent, cleanup, options: { root: state, sessionRoots: [{ path: sessions, flat: true }], cleanup, warning: () => {} }, close: () => rmSync(root, { recursive: true, force: true }) };
}
test("sweep unions source/share/private/job candidates, preserves zero-input owners and reusable shared state", async () => {
  const f = setup(); try {
    f.publish("retained-husk"); f.header("retained-husk");
    f.publish("source-only"); await f.knownAbsent("source-only");
    const e = f.publish("share-only"), preview = f.shares.previewFor(e), made = f.shares.create(e.sessionId, e.manifest.id, e.manifest.editionId, preview.previewId, new Date(Date.now() + 60_000).toISOString());
    f.store.deleteSession("share-only"); await f.knownAbsent("share-only");
    mkdirSync(join(f.state, "tour-private", "private-only", "attempt"), { recursive: true }); await f.knownAbsent("private-only");
    f.jobs.save({ v: 1, id: "orphan-job", tourId: "tour-orphan", sessionId: "job-only", title: "Queued recording", phase: "queued", completed: 0, total: 2, createdAt: at, updatedAt: at });
    await f.knownAbsent("job-only");
    mkdirSync(join(f.state, "tour-accounts"), { recursive: true }); writeFileSync(join(f.state, "tour-accounts", "keep.json"), "shared test-account state");
    mkdirSync(join(f.state, "tour-approvals"), { recursive: true }); writeFileSync(join(f.state, "tour-approvals", "origins.json"), "shared origin approvals");
    const removed: string[] = [];
    const result = await sweepMissingTourOwners({ ...f.options, cleanup: async id => { removed.push(id); await f.cleanup(id); } });
    assert.deepEqual(new Set(removed), new Set(["source-only", "share-only", "private-only", "job-only"]));
    assert.equal(result.removed, 4); assert.equal(result.failed, 0); assert.equal(result.unknown, 0);
    assert.ok(f.store.latestEdition("retained-husk", "tour-demo"), "a header-only retained chat is not a sidebar-filtered orphan");
    assert.equal(f.shares.access(made.token), null); assert.equal(existsSync(join(f.state, "tour-share-snapshots", `${made.link.id}.json`)), false);
    assert.equal(f.jobs.list().length, 0); assert.equal(existsSync(join(f.state, "tour-private", "private-only")), false);
    assert.ok(existsSync(join(f.state, "tour-accounts", "keep.json"))); assert.ok(existsSync(join(f.state, "tour-approvals", "origins.json")));
  } finally { f.close(); }
});
test("incomplete listings and corrupt or identity-reused headers are UNKNOWN, never destructive absence", async () => {
  const f = setup(); try {
    f.publish("ambiguous"); f.publish("corrupt"); f.publish("reused");
    writeFileSync(join(f.sessions, "fixture_corrupt.jsonl"), "not JSON\n"); f.header("reused", "another-chat");
    const notDirectory = join(f.root, "unreadable-root"); writeFileSync(notDirectory, "not a directory");
    const roots = [{ path: f.sessions, flat: true }, { path: notDirectory, flat: true }];
    const states = await tourOwnerStates(["ambiguous", "corrupt", "reused"], roots);
    assert.deepEqual([...states.values()], ["unknown", "unknown", "unknown"]);
    let removals = 0;
    const result = await sweepMissingTourOwners({ ...f.options, sessionRoots: roots, cleanup: async () => { removals++; } });
    assert.equal(removals, 0); assert.equal(result.unknown, 3); assert.ok(f.store.latestEdition("ambiguous", "tour-demo"));
  } finally { f.close(); }
});
test("retained editions survive live and broken owner JSONL symlinks instead of becoming confirmed orphans", async () => {
  for (const broken of [false, true]) {
    const f = setup(); try {
      const id = "linked-owner", edition = f.publish(id), target = join(f.root, "owner-target.jsonl");
      if (!broken) writeFileSync(target, JSON.stringify({ type: "session", version: 3, id, timestamp: at, cwd: f.root }) + "\n");
      symlinkSync(target, join(f.sessions, `fixture_${id}.jsonl`));
      const picture = join(f.store.root, id, edition.manifest.id, "editions", edition.manifest.editionId, "desktop.png"), before = readFileSync(picture);
      let removals = 0;
      const result = await sweepMissingTourOwners({ ...f.options, cleanup: async sid => { removals++; await f.cleanup(sid); } });
      assert.equal(result.unknown, 1, broken ? "broken link is uncertainty, not absent owner" : "a skipped linked transcript is not absent owner");
      assert.equal(result.removed, 0); assert.equal(removals, 0);
      assert.deepEqual(readFileSync(picture), before, "actual retained picture bytes are untouched");
      assert.ok(f.store.readEdition(id, edition.manifest.id, edition.manifest.editionId));
    } finally { f.close(); }
  }
});

test("linked project directories and live or broken scan roots never authorize retained-edition cleanup", async () => {
  for (const rootLink of [false, true]) for (const broken of [false, true]) {
    const f = setup(); try {
      const id = "directory-linked-owner", edition = f.publish(id), target = join(f.root, "owner-target");
      if (!broken) {
        mkdirSync(target);
        writeFileSync(join(target, `fixture_${id}.jsonl`), JSON.stringify({ type: "session", version: 3, id, timestamp: at, cwd: f.root }) + "\n");
      }
      const link = rootLink ? join(f.root, "linked-root") : join(f.sessions, "linked-project");
      symlinkSync(target, link);
      const picture = join(f.store.root, id, edition.manifest.id, "editions", edition.manifest.editionId, "desktop.png"), before = readFileSync(picture);
      const roots = [{ path: rootLink ? link : f.sessions, flat: rootLink }];
      assert.equal((await tourOwnerStates([id], roots)).get(id), "unknown", "neither following nor skipping a link proves owner absence");
      let removals = 0;
      const result = await sweepMissingTourOwners({ ...f.options, sessionRoots: roots, cleanup: async sid => { removals++; await f.cleanup(sid); } });
      assert.equal(result.unknown, 1); assert.equal(result.removed, 0); assert.equal(removals, 0);
      assert.deepEqual(readFileSync(picture), before, "linked directory cannot remove or change retained picture bytes");
      assert.ok(f.store.readEdition(id, edition.manifest.id, edition.manifest.editionId));
    } finally { f.close(); }
  }
});

test("regular project directories still establish retained owners and confirmed missing neighbours", async () => {
  const f = setup(); try {
    const id = "regular-owner"; f.publish(id); f.publish("really-missing"); await f.knownAbsent("really-missing");
    const project = join(f.sessions, "regular-project"); mkdirSync(project);
    writeFileSync(join(project, `fixture_${id}.jsonl`), JSON.stringify({ type: "session", version: 3, id, timestamp: at, cwd: f.root }) + "\n");
    const removed: string[] = [];
    const result = await sweepMissingTourOwners({ ...f.options, sessionRoots: [{ path: f.sessions, flat: false }], cleanup: async sid => { removed.push(sid); await f.cleanup(sid); } });
    assert.deepEqual(removed, ["really-missing"]); assert.equal(result.removed, 1); assert.equal(result.unknown, 0);
    assert.ok(f.store.latestEdition(id, "tour-demo"));
  } finally { f.close(); }
});

test("missing roots and non-transcript links remain UNKNOWN without touching retained pictures", async () => {
  for (const kind of ["missing-root", "flat-non-transcript-link"] as const) {
    const f = setup(); try {
      const e = f.publish("uncertain-owner"), picture = join(f.store.root, e.sessionId, e.manifest.id, "editions", e.manifest.editionId, "desktop.png"), before = readFileSync(picture);
      if (kind === "missing-root") rmSync(f.sessions, { recursive: true });
      else symlinkSync(join(f.root, "missing-target"), join(f.sessions, "unrelated-entry"));
      let removals = 0;
      const result = await sweepMissingTourOwners({ ...f.options, cleanup: async id => { removals++; await f.cleanup(id); } });
      assert.equal(result.unknown, 1, kind); assert.equal(removals, 0, kind); assert.deepEqual(readFileSync(picture), before);
    } finally { f.close(); }
  }
});
test("both missing-owner confirmations receive the same immutable root snapshot", async () => {
  const f = setup(); try {
    f.publish("really-missing"); await f.knownAbsent("really-missing");
    const roots = [{ path: f.sessions, flat: true }], snapshots: (readonly { path: string; flat: boolean }[])[] = [];
    let checks = 0, removals = 0;
    const result = await sweepMissingTourOwners({ ...f.options, sessionRoots: roots, owners: async (ids, snapshot) => {
      snapshots.push(snapshot); const states = await tourOwnerStates(ids, snapshot, f.state);
      if (++checks === 1) { roots[0]!.path = join(f.root, "now-missing-root"); roots.push({ path: join(f.root, "another-root"), flat: false }); }
      return states;
    }, cleanup: async id => { removals++; await f.cleanup(id); } });
    assert.equal(checks, 2); assert.equal(snapshots[0], snapshots[1]); assert.deepEqual(snapshots[1], [{ path: f.sessions, flat: true }]);
    assert.equal(Object.isFrozen(snapshots[0]), true); assert.equal(Object.isFrozen(snapshots[0]![0]), true);
    assert.equal(result.removed, 0); assert.equal(result.unknown, 1); assert.equal(removals, 0, "a changed visibility index is uncertainty even though both scans use the original snapshot");
  } finally { f.close(); }
});
test("default root visibility disappearing never erases a tour, even when the remembered file is gone", async () => {
  const f = setup(), original = extraSessionRoots();
  try {
    mkdirSync(SESSIONS_DIR, { recursive: true });
    f.publish("visibility-hidden"); await f.knownAbsent("visibility-hidden");
    setExtraSessionRoots(() => [f.sessions]);
    assert.equal((await tourOwnerStates(["visibility-hidden"], undefined, f.state)).get("visibility-hidden"), "missing", "positive control: trusted plain parent and exact known-file absence can establish cleanup");
    setExtraSessionRoots(() => []);
    let removed = 0;
    const result = await sweepMissingTourOwners({ root: f.state, cleanup: async () => { removed++; }, warning: () => {} });
    assert.equal(result.unknown, 1); assert.equal(removed, 0); assert.ok(f.store.latestEdition("visibility-hidden", "tour-demo"));
  } finally { setExtraSessionRoots(() => original); f.close(); }
});
test("an unreadable retained-owner directory and an uncertain registry never authorize cleanup", async () => {
  const f = setup(); try {
    const e = f.publish("unreadable-owner"); f.header(e.sessionId);
    assert.equal(await rememberTourOwner(e.sessionId, join(f.sessions, `fixture_${e.sessionId}.jsonl`), { root: f.state, sessionRoots: f.options.sessionRoots }), true);
    const picture = join(f.store.root, e.sessionId, e.manifest.id, "editions", e.manifest.editionId, "desktop.png"), before = readFileSync(picture);
    chmodSync(f.sessions, 0);
    let removed = 0;
    const denied = await sweepMissingTourOwners({ ...f.options, cleanup: async () => { removed++; } });
    assert.equal(denied.removed, 0); assert.equal(denied.unknown, 1); assert.equal(removed, 0); assert.deepEqual(readFileSync(picture), before);
    chmodSync(f.sessions, 0o700);
    await f.knownAbsent(e.sessionId); writeFileSync(join(f.state, "orgs.json"), "{unreadable-registry");
    const unknown = await sweepMissingTourOwners({ ...f.options, cleanup: async () => { removed++; } }); assert.equal(unknown.unknown, 1); assert.equal(removed, 0);
  } finally { if (existsSync(f.sessions)) chmodSync(f.sessions, 0o700); f.close(); }
});
test("missing or corrupt birth records stay UNKNOWN; a validated moved owner updates the private record", async () => {
  const f = setup(); try {
    f.publish("no-provenance"); f.publish("corrupt-provenance"); await f.knownAbsent("corrupt-provenance");
    const bad = join(f.state, "tour-owners", `${digest("corrupt-provenance")}.json`); writeFileSync(bad, "{corrupt");
    let removed = 0;
    const denied = await sweepMissingTourOwners({ ...f.options, cleanup: async () => { removed++; } });
    assert.equal(denied.unknown, 2); assert.equal(removed, 0); assert.equal(readFileSync(bad, "utf8"), "{corrupt");
    f.publish("moved-owner"); await f.knownAbsent("moved-owner");
    const moved = join(f.root, "moved-root"); mkdirSync(moved);
    const path = join(moved, "moved_moved-owner.jsonl"); writeFileSync(path, JSON.stringify({ type: "session", version: 3, id: "moved-owner", timestamp: at, cwd: f.root }) + "\n");
    const roots = [{ path: f.sessions, flat: true }, { path: moved, flat: true }];
    assert.equal((await tourOwnerStates(["moved-owner"], roots, f.state)).get("moved-owner"), "present");
    const recorded = readKnownTourOwner("moved-owner", f.state); assert.equal(recorded.status, "known"); if (recorded.status === "known") assert.equal(recorded.owner.file, path);
    const retained = await sweepMissingTourOwners({ ...f.options, sessionRoots: roots, cleanup: async () => { removed++; } });
    assert.equal(retained.removed, 0); assert.equal(removed, 0); assert.ok(f.store.latestEdition("moved-owner", "tour-demo"));
  } finally { f.close(); }
});
test("admission revalidates deletion and unsafe file replacement after private persistence awaits", async () => {
  for (const change of ["deleted", "symlink"] as const) {
    const f = setup(), id = randomUUID(), file = join(SESSIONS_DIR, `admission_${id}.jsonl`), root = stateRoot();
    let reached!: () => void, release!: () => void;
    const entered = new Promise<void>(resolve => { reached = resolve; }), gate = new Promise<void>(resolve => { release = resolve; });
    try {
      mkdirSync(SESSIONS_DIR, { recursive: true });
      const text = JSON.stringify({ type: "session", version: 3, id, timestamp: at, cwd: f.root }) + "\n"; writeFileSync(file, text);
      const admission = tourOwnerPath(id, async (sid, path) => { const saved = await rememberTourOwner(sid, path); assert.equal(saved, true); reached(); await gate; return saved; });
      await Promise.race([entered, admission.then(() => { throw new Error("Admission skipped its deferred persistence boundary."); })]);
      assert.equal(readKnownTourOwner(id).status, "known", "real private persistence completed before the deferred boundary");
      if (change === "deleted") { markTourSessionDeleted(root, id); forgetTourOwner(id); }
      else { const outside = join(f.root, "outside.jsonl"); writeFileSync(outside, text); unlinkSync(file); symlinkSync(outside, file); }
      release(); assert.equal(await admission, null, change);
      if (change === "deleted") assert.equal(readKnownTourOwner(id).status, "absent", "completed cleanup is not recreated by the pending admission");
      else assert.equal(readKnownTourOwner(id).status, "known", "old birth metadata is never current read permission");
    } finally {
      release?.(); rmSync(file, { force: true }); forgetTourOwner(id); rmSync(join(root, "tour-deleted", `${digest(id)}.json`), { force: true }); f.close();
    }
  }
});
test("a periodic pass lists no root while every candidate's remembered transcript is still in place", async () => {
  const f = setup(); try {
    const remember = async (id: string) => { f.header(id); assert.equal(await rememberTourOwner(id, join(f.sessions, `fixture_${id}.jsonl`), { root: f.state, sessionRoots: f.options.sessionRoots }), true); };
    f.publish("kept-a"); f.publish("kept-b"); await remember("kept-a"); await remember("kept-b");
    let scans = 0, removed = 0;
    const pass = () => sweepMissingTourOwners({ ...f.options, owners: (ids, roots) => tourOwnerStates(ids, roots, f.state, r => { scans++; return scanTourOwnerFiles(r); }), cleanup: async () => { removed++; } });
    const quiet = await pass();
    assert.equal(scans, 0, "no full listing or header sweep for owners proven in place"); assert.equal(quiet.unknown, 0); assert.equal(removed, 0);
    f.publish("not-remembered"); f.header("not-remembered");
    const control = await pass();
    assert.equal(scans, 1, "positive control: an owner with no remembered file still gets the full scan"); assert.equal(control.unknown, 0); assert.equal(removed, 0);
    assert.equal(readKnownTourOwner("not-remembered", f.state).status, "known", "the full scan remembers it");
    await pass(); assert.equal(scans, 1, "and later passes are cheap again");
    unlinkSync(join(f.sessions, "fixture_kept-a.jsonl")); symlinkSync(join(f.root, "elsewhere.jsonl"), join(f.sessions, "fixture_kept-a.jsonl"));
    const linked = await pass(); assert.equal(scans, 2, "a remembered file that became a link is not taken as present"); assert.equal(linked.unknown, 1); assert.equal(removed, 0);
  } finally { f.close(); }
});
test("stop waits for the pass in flight and starts no other; the pending warning is said once until a clean pass", async () => {
  const f = setup(); try {
    f.publish("slow-owner"); markTourSessionDeleted(f.state, "slow-owner"); // Sova's own deletion: cleaned on the first pass.
    let release!: () => void, entered!: () => void, cleaned = 0, warnings = 0;
    const gate = new Promise<void>(r => { release = r; }), started = new Promise<void>(r => { entered = r; });
    const control = startTourSweep({ ...f.options, schedule: () => () => {}, warning: () => { warnings++; }, cleanup: async id => { entered(); await gate; await f.cleanup(id); cleaned++; } });
    await started;
    let stopped = false; const stopping = control.stop().then(() => { stopped = true; });
    await new Promise(r => setTimeout(r, 10)); assert.equal(stopped, false, "stop does not return while the pass is still cleaning");
    release(); await stopping; assert.equal(cleaned, 1); assert.equal((await control.first).removed, 1);
    assert.deepEqual(await control.run(), { checked: 0, removed: 0, unknown: 0, failed: 0 }, "no pass after stop");
    const g = setup(); try {
      g.publish("unknown-owner");
      let tick = () => {}; const noisy = startTourSweep({ ...g.options, schedule: fn => { tick = fn; return () => {}; }, warning: () => { warnings++; } });
      await noisy.first; tick(); await noisy.run(); tick(); await noisy.run();
      assert.equal(warnings, 1, "a lasting UNKNOWN warns once, not every minute"); await noisy.stop();
    } finally { g.close(); }
  } finally { f.close(); }
});
test("absence alone cleans only on a second sighting a minute later over the same folders; Sova's own deletion marker cleans at once", async () => {
  const f = setup(); try {
    f.publish("marked-leftover"); markTourSessionDeleted(f.state, "marked-leftover");
    f.publish("absent-owner"); await f.knownAbsent("absent-owner");
    let clock = Date.parse(at), notes = 0; const removed: string[] = [];
    const sweep = (extra = {}) => startTourSweep({ ...f.options, now: () => clock, schedule: () => () => {}, removedAbsent: (...args: unknown[]) => { assert.deepEqual(args, []); notes++; }, cleanup: async id => { removed.push(id); await f.cleanup(id); }, ...extra });
    const control = sweep();
    assert.equal((await control.first).removed, 1); assert.deepEqual(removed, ["marked-leftover"], "a concrete deletion marker is finished on the first pass after a start");
    clock += 30_000; await control.run(); assert.deepEqual(removed, ["marked-leftover"], "a second sighting under a minute later is not enough");
    clock += 30_000; await control.run(); assert.deepEqual(removed, ["marked-leftover", "absent-owner"], "still missing a minute after the first sighting: cleaned");
    assert.equal(notes, 1, "the absence-only cleanup is told once, with nothing in it"); await control.stop();

    f.publish("returns"); await f.knownAbsent("returns");
    const again = sweep(); await again.first;
    f.header("returns"); clock += 60_000; await again.run();
    unlinkSync(join(f.sessions, "fixture_returns.jsonl")); clock += 60_000; await again.run();
    assert.equal(removed.includes("returns"), false, "a chat that reappeared between sightings starts over");
    clock += 60_000; await again.run(); assert.equal(removed.includes("returns"), true); await again.stop();

    f.publish("restart"); await f.knownAbsent("restart");
    const before = sweep(); await before.first; await before.stop();
    clock += 120_000; const after = sweep(); await after.first;
    assert.equal(removed.includes("restart"), false, "a restart forgets the earlier sighting"); await after.stop();
  } finally { f.close(); }
});
test("a confirmation that throws forgets the earlier sighting: absence must be seen twice again", async () => {
  const f = setup(); try {
    f.publish("flaky-confirm"); await f.knownAbsent("flaky-confirm");
    let clock = Date.parse(at), pass = 0, calls = 0, removed = 0;
    const control = startTourSweep({ ...f.options, now: () => clock, schedule: () => () => {}, removedAbsent: () => {}, cleanup: async () => { removed++; },
      owners: async (ids, roots) => { if (pass === 2 && ++calls === 2) throw new Error("confirmation failed"); return tourOwnerStates(ids, roots, f.state); } });
    pass = 1; const first = await control.first; assert.equal(first.unknown, 1, "pass 1: first sighting");
    pass = 2; clock += 60_000; const failed = await control.run();
    assert.equal(calls, 2, "the second confirmation really threw"); assert.equal(failed.failed, 1); assert.equal(removed, 0);
    pass = 3; clock += 60_000; await control.run();
    assert.equal(removed, 0, "a throw is uncertainty: pass 3 is a new first sighting, not the confirming second");
    pass = 4; clock += 60_000; await control.run(); assert.equal(removed, 1, "two clean sightings a minute apart again");
    await control.stop();
  } finally { f.close(); }
});
test("a change in the visible session folders between sightings starts the count over", async () => {
  const f = setup(), original = extraSessionRoots();
  try {
    mkdirSync(SESSIONS_DIR, { recursive: true });
    const other = join(f.root, "other-root"); mkdirSync(other);
    f.publish("folder-change"); await f.knownAbsent("folder-change");
    let clock = Date.parse(at), removed = 0;
    setExtraSessionRoots(() => [f.sessions]);
    assert.equal((await tourOwnerStates(["folder-change"], undefined, f.state)).get("folder-change"), "missing", "positive control: absence is provable over these folders");
    const control = startTourSweep({ root: f.state, now: () => clock, schedule: () => () => {}, warning: () => {}, removedAbsent: () => {}, cleanup: async () => { removed++; } });
    await control.first;
    setExtraSessionRoots(() => [f.sessions, other]); clock += 60_000; await control.run();
    assert.equal(removed, 0, "the second sighting saw other folders: it is a first sighting again");
    clock += 60_000; await control.run(); assert.equal(removed, 1, "two sightings over the same folders a minute apart"); await control.stop();
  } finally { setExtraSessionRoots(() => original); f.close(); }
});
test("startup failure leaves durable route-denial authority; periodic retry removes leftovers without secret logs or resurrection", async () => {
  const f = setup(); let stop = () => {}; try {
    const e = f.publish("deleted-chat"); await f.knownAbsent(e.sessionId);
    const p = f.shares.previewFor(e), made = f.shares.create(e.sessionId, e.manifest.id, e.manifest.editionId, p.previewId, new Date(Date.now() + 60_000).toISOString());
    const unused = f.shares.previewFor(e, "baton:destination");
    const secret = "fake-sec-21";
    let attempts = 0, tick = () => {}, canceled = false, clock = Date.parse(at); const warnings: unknown[][] = [];
    const control = startTourSweep({ ...f.options, now: () => clock, warning: (...args: unknown[]) => { warnings.push(args); }, schedule: (fn, ms) => { assert.equal(ms, 60_000); tick = fn; return () => { canceled = true; }; }, cleanup: async id => { attempts++; markTourSessionDeleted(f.state, id); if (attempts === 1) throw new Error(secret); await f.cleanup(id); } });
    stop = () => { void control.stop(); };
    const sighted = await control.first;
    assert.equal(sighted.removed, 0); assert.equal(attempts, 0, "absence alone never cleans on the first pass after a start");
    clock += 60_000;
    const first = await control.run();
    assert.equal(first.failed, 1); assert.equal(attempts, 1);
    assert.ok(existsSync(join(f.store.root, e.sessionId)), "simulated cleanup failure really left physical source files");
    assert.equal(f.store.readEdition(e.sessionId, e.manifest.id, e.manifest.editionId), null); assert.equal(f.shares.access(made.token), null);
    assert.equal(f.shares.consumePreview(unused.previewId, e.sessionId, e.manifest.id, e.manifest.editionId, "baton:destination"), null);
    assert.throws(() => f.store.publishEdition({ ...e, manifest: { ...e.manifest, editionId: "late-edition" } }, tourEditionAssetsFixture()), /deleted/);
    f.header(e.sessionId); // A late file with the old id cannot resurrect a deliberately deleted chat.
    tick(); const retried = await control.run(); assert.equal(retried.removed, 1); assert.equal(attempts, 2);
    assert.equal(existsSync(join(f.store.root, e.sessionId)), false); assert.equal(f.shares.sessions().includes(e.sessionId), false);
    assert.equal(existsSync(join(f.state, "tour-share-snapshots", `${made.link.id}.json`)), false);
    assert.equal(JSON.stringify(warnings).includes(secret), false); assert.equal(warnings.length, 1); assert.deepEqual(warnings[0], [], "warning callback receives no exception, path, token or id");
    await control.stop(); assert.equal(canceled, true); tick(); await control.run(); assert.equal(attempts, 2);
  } finally { stop(); f.close(); }
});
test("the regular pass reads only recorded owner files: a full scan runs once per chat it can't settle, then stops until that chat's recorded state changes", async () => {
  // Each case: what the chat's owner looks like, then [full scans, orphan notes, unknown] after 4 passes a minute apart.
  const cases: { name: string; make(f: ReturnType<typeof setup>, roots: { path: string; flat: boolean }[]): Promise<void>; expect: [number, number, number] }[] = [
    { name: "every owner recorded and in place", expect: [0, 0, 0], make: async (f, roots) => { f.publish("kept"); f.header("kept"); assert.equal(await rememberTourOwner("kept", join(f.sessions, "fixture_kept.jsonl"), { root: f.state, sessionRoots: roots }), true); } },
    { name: "no owner record, transcript found by the scan", expect: [1, 0, 0], make: async f => { f.publish("found"); f.header("found"); } },
    { name: "no owner record and no transcript anywhere (stuck since boot)", expect: [1, 1, 1], make: async f => { f.publish("orphan"); } },
    { name: "owner recorded under a folder no longer visible (a detached organization)", expect: [1, 1, 1], make: async (f, roots) => {
      const gone = join(f.root, "detached-org-sessions"); mkdirSync(gone); f.publish("detached");
      const file = join(gone, "fixture_detached.jsonl"); writeFileSync(file, JSON.stringify({ type: "session", version: 3, id: "detached", timestamp: at, cwd: f.root }) + "\n");
      assert.equal(await rememberTourOwner("detached", file, { root: f.state, sessionRoots: [...roots, { path: gone, flat: true }] }), true);
    } },
    { name: "recorded file gone while a visible folder is missing (the scan is never complete)", expect: [1, 1, 1], make: async (f, roots) => { f.publish("incomplete"); await f.knownAbsent("incomplete"); roots.push({ path: join(f.root, "missing-project-sessions"), flat: true }); } },
  ];
  for (const c of cases) {
    const f = setup(); try {
      const roots = [{ path: f.sessions, flat: true }];
      await c.make(f, roots);
      let clock = Date.parse(at), notes = 0, removed = 0; const unknown: number[] = [];
      const before = tourSweepCounters().fullScans;
      const control = startTourSweep({ ...f.options, sessionRoots: roots, now: () => clock, schedule: () => () => {}, orphaned: (...args: unknown[]) => { assert.deepEqual(args, []); notes++; }, cleanup: async () => { removed++; } });
      unknown.push((await control.first).unknown);
      for (let pass = 0; pass < 3; pass++) { clock += 60_000; unknown.push((await control.run()).unknown); }
      await control.stop();
      assert.deepEqual([tourSweepCounters().fullScans - before, notes, unknown.at(-1)], c.expect, c.name);
      assert.equal(removed, 0, `${c.name}: nothing is cleaned without a confirmed absence`);
      assert.ok(unknown.every(n => n === c.expect[2]), `${c.name}: every pass reads the same`);
    } finally { f.close(); }
  }
});
test("a settled chat is checked again when its recorded reading changes: back in view, or its file gone", async () => {
  const f = setup(); try {
    const roots = [{ path: f.sessions, flat: true }], hidden = join(f.root, "detached-org-sessions"); mkdirSync(hidden);
    f.publish("returns"); const file = join(hidden, "fixture_returns.jsonl");
    writeFileSync(file, JSON.stringify({ type: "session", version: 3, id: "returns", timestamp: at, cwd: f.root }) + "\n");
    assert.equal(await rememberTourOwner("returns", file, { root: f.state, sessionRoots: [...roots, { path: hidden, flat: true }] }), true);
    let clock = Date.parse(at), removed = 0; const scans = () => tourSweepCounters().fullScans, start = scans();
    const control = startTourSweep({ ...f.options, sessionRoots: roots, now: () => clock, schedule: () => () => {}, orphaned: () => {}, removedAbsent: () => {}, cleanup: async id => { removed++; await f.cleanup(id); } });
    assert.equal((await control.first).unknown, 1); assert.equal(scans() - start, 1, "one scan settles it");
    clock += 60_000; await control.run(); assert.equal(scans() - start, 1, "settled: no second scan");
    roots.push({ path: hidden, flat: true });
    clock += 60_000; const back = await control.run();
    assert.equal(back.unknown, 0, "its folder is visible again: present from its recorded file alone"); assert.equal(scans() - start, 1);
    unlinkSync(file);
    clock += 60_000; assert.equal((await control.run()).removed, 0, "first sighting of the absence");
    clock += 60_000; assert.equal((await control.run()).removed, 1, "confirmed a minute later and cleaned");
    assert.ok(scans() - start <= 4, `an absence is confirmed with fresh scans, a bounded few (${scans() - start})`);
    const after = scans(); clock += 60_000; await control.run(); assert.equal(scans(), after, "nothing left to scan for"); assert.equal(removed, 1);
    await control.stop();
  } finally { f.close(); }
});
test("a recorded owner file is read without listing its folder; only an absence needs the folder listed", async () => {
  const f = setup(); try {
    f.publish("listed"); f.header("listed");
    assert.equal(await rememberTourOwner("listed", join(f.sessions, "fixture_listed.jsonl"), { root: f.state, sessionRoots: f.options.sessionRoots }), true);
    const owner = readKnownTourOwner("listed", f.state); assert.equal(owner.status, "known"); if (owner.status !== "known") return;
    chmodSync(f.sessions, 0o300); // Searchable and writable, not listable.
    assert.equal(await knownTourOwnerState(owner.owner, f.options.sessionRoots), "present", "present needs the file and its header, not a listing");
    unlinkSync(owner.owner.file);
    assert.equal(await knownTourOwnerState(owner.owner, f.options.sessionRoots), "unknown", "an unlistable folder never proves the file is gone");
    chmodSync(f.sessions, 0o700);
    assert.equal(await knownTourOwnerState(owner.owner, f.options.sessionRoots), "missing", "positive control: a listable folder does");
  } finally { if (existsSync(f.sessions)) chmodSync(f.sessions, 0o700); f.close(); }
});
test("an unchanged recorded owner file has its header read once; a change to the file reads it again", async () => {
  const f = setup(); try {
    const roots = [{ path: f.sessions, flat: true }];
    for (const id of ["read-a", "read-b"]) { f.publish(id); f.header(id); assert.equal(await rememberTourOwner(id, join(f.sessions, `fixture_${id}.jsonl`), { root: f.state, sessionRoots: roots }), true); }
    const headers = () => idleCounters().reads["tour owner headers"]?.count ?? 0;
    let clock = Date.parse(at);
    const control = startTourSweep({ ...f.options, now: () => clock, schedule: () => () => {}, cleanup: async () => { assert.fail("nothing is cleaned"); } });
    const work = () => idleCounters().timers["tour owner sweep"] ?? 0;
    await control.first; const start = headers(), worked = work();
    for (let pass = 0; pass < 3; pass++) { clock += 60_000; assert.equal((await control.run()).unknown, 0); }
    assert.equal(headers() - start, 0, "three passes over two unchanged files read no header");
    assert.equal(work() - worked, 0, "a pass that only stats recorded files is not counted as work");
    appendFileSync(join(f.sessions, "fixture_read-a.jsonl"), JSON.stringify({ type: "message" }) + "\n");
    clock += 60_000; await control.run();
    assert.equal(headers() - start, 1, "the file that grew is read again, the other is not");
    assert.equal(work() - worked, 1, "positive control: the pass that read a header is");
    writeFileSync(join(f.sessions, "fixture_read-b.jsonl"), JSON.stringify({ type: "session", version: 3, id: "someone-else", timestamp: at, cwd: f.root }) + "\n");
    clock += 60_000; assert.equal((await control.run()).unknown, 1, "a header rewritten in place is read and no longer proves the owner");
    await control.stop();
  } finally { f.close(); }
});
test("a settled chat is searched again when a session folder appears or comes back", async () => {
  const f = setup(); try {
    const missing = join(f.root, "project-sessions"), roots = [{ path: f.sessions, flat: true }, { path: missing, flat: true }];
    f.publish("waits"); await f.knownAbsent("waits");
    let clock = Date.parse(at), removed = 0; const scans = () => tourSweepCounters().fullScans, start = scans();
    const control = startTourSweep({ ...f.options, sessionRoots: roots, now: () => clock, schedule: () => () => {}, orphaned: () => {}, removedAbsent: () => {}, cleanup: async id => { removed++; await f.cleanup(id); } });
    await control.first; clock += 60_000; await control.run();
    assert.equal(scans() - start, 1, "a missing folder leaves the scan incomplete: settled after one");
    mkdirSync(missing);
    clock += 60_000; await control.run(); assert.equal(removed, 0, "the folder is back: searched again, a first sighting");
    clock += 60_000; await control.run(); assert.equal(removed, 1, "confirmed a minute later, as before the ledger");
    await control.stop();
  } finally { f.close(); }
});
test("the server's own pass sees a chat home's owner by asking that one home, the same answer the full root list gives", async () => {
  const f = setup(), original = extraSessionRoots(), id = `home-owner-${randomUUID()}`, gone = `gone-home-${randomUUID()}`;
  try {
    mkdirSync(SESSIONS_DIR, { recursive: true }); setExtraSessionRoots(() => [f.sessions]);
    ensureChatHome(id); ensureChatHome(gone); rmSync(chatHome(gone), { recursive: true, force: true });
    const file = join(homeSessionsDir(id), `fixture_${id}.jsonl`); mkdirSync(homeSessionsDir(id), { recursive: true });
    writeFileSync(file, JSON.stringify({ type: "session", version: 3, id, timestamp: at, cwd: f.root }) + "\n");
    // The rule: for each kind of folder, the one-folder answer is the full list's.
    const listed = captureTourOwnerRoots();
    for (const path of [SESSIONS_DIR, f.sessions, homeSessionsDir(id), homeSessionsDir(gone), chatHome(id), join(f.root, "elsewhere")])
      assert.deepEqual(currentTourOwnerRoot(path), listed.find(root => root.path === path), path);
    f.publish(id); assert.equal(await rememberTourOwner(id, file, { root: f.state }), true);
    chmodSync(homesRoot(), 0o100); // Homes can be entered, not listed: a pass that listed them could not see this owner.
    assert.equal(captureTourOwnerRoots().some(root => root.path === homeSessionsDir(id)), false, "positive control: the listing misses the home");
    const result = await sweepMissingTourOwners({ root: f.state, warning: () => {}, cleanup: async () => { assert.fail("nothing is cleaned"); } });
    assert.deepEqual([result.checked, result.unknown], [1, 0], "present from its own home, without listing the homes");
  } finally { chmodSync(homesRoot(), 0o700); setExtraSessionRoots(() => original); rmSync(chatHome(id), { recursive: true, force: true }); f.close(); }
});
test("a pass keeps its state folders' readings only while each folder holds still; every kind of change shows on the next pass", async () => {
  // Each change, made after a pass that kept the readings, against what the next pass must see.
  const changes: { name: string; change(f: ReturnType<typeof setup>): Promise<void> | void; sees(r: { checked: number; removed: number }, removed: string[]): void }[] = [
    { name: "a new job's chat", change: f => { f.jobs.save({ v: 1, id: "new-job", tourId: "tour-new", sessionId: "job-chat", title: "Recording", phase: "queued", completed: 0, total: 2, createdAt: at, updatedAt: at }); }, sees: r => assert.equal(r.checked, 2) },
    { name: "a new tour folder's chat", change: f => { f.publish("published-chat"); }, sees: r => assert.equal(r.checked, 2) },
    { name: "a new owner record", change: async f => { f.header("recorded-chat"); assert.equal(await rememberTourOwner("recorded-chat", join(f.sessions, "fixture_recorded-chat.jsonl"), { root: f.state, sessionRoots: f.options.sessionRoots }), true); }, sees: r => assert.equal(r.checked, 2) },
    { name: "an owner record removed", change: f => { forgetTourOwner("kept", f.state); }, sees: r => assert.equal(r.checked, 0) },
    { name: "a deletion marker", change: f => { markTourSessionDeleted(f.state, "kept"); }, sees: (r, removed) => { assert.equal(r.removed, 1); assert.deepEqual(removed, ["kept"]); } },
  ];
  const original = extraSessionRoots();
  for (const c of changes) {
    const f = setup(); try {
      setExtraSessionRoots(() => [f.sessions]);
      f.header("kept"); assert.equal(await rememberTourOwner("kept", join(f.sessions, "fixture_kept.jsonl"), { root: f.state, sessionRoots: f.options.sessionRoots }), true);
      const folders = ["tours", "tour-jobs", "tour-deleted", "tour-owners"].map(name => join(f.state, name));
      for (const path of folders) mkdirSync(path, { recursive: true });
      // Every folder last changed well before: a change now moves its time even on a coarse clock. The pass's
      // clock runs 3 s ahead, so each folder has held still for 2 s (its change time can't be set back).
      const past = new Date(Date.now() - 60_000); for (const path of folders) utimesSync(path, past, past);
      const removed: string[] = [];
      const pass = () => sweepMissingTourOwners({ root: f.state, now: () => Date.now() + 3000, scans: { settled: new Map() }, warning: () => {}, orphaned: () => {}, cleanup: async id => { removed.push(id); await f.cleanup(id); } });
      assert.deepEqual(await pass(), { checked: 1, removed: 0, unknown: 0, failed: 0 }, `${c.name}: the kept pass`);
      await c.change(f);
      c.sees(await pass(), removed);
    } finally { setExtraSessionRoots(() => original); f.close(); }
  }
});
test("tour-shares.json is memoized while unchanged and still, and invalidated on change", async () => {
  const f = setup();
  let shareReads = 0;
  const origSessions = TourShares.prototype.sessions;
  TourShares.prototype.sessions = function () { shareReads++; return origSessions.call(this); };
  try {
    const pass = (now: () => number) => sweepMissingTourOwners({ ...f.options, now, cleanup: async () => { assert.fail("nothing is cleaned"); } });
    // Missing tour-shares.json returns [] from lstat ENOENT without reading TourShares.
    assert.deepEqual(await pass(() => Date.now() + 3000), { checked: 0, removed: 0, unknown: 0, failed: 0 });
    assert.equal(shareReads, 0, "ENOENT skips TourShares.sessions()");
    const addShare = (id: string) => {
      const e = f.publish(id), preview = f.shares.previewFor(e);
      f.shares.create(e.sessionId, e.manifest.id, e.manifest.editionId, preview.previewId, new Date(Date.now() + 60_000).toISOString());
      f.store.deleteSession(id); f.header(id);
    };
    addShare("share-kept");
    // Within the 2 s stillness guard: not cached.
    assert.equal((await pass(Date.now)).checked, 1);
    assert.equal(shareReads, 1);
    assert.equal((await pass(Date.now)).checked, 1);
    assert.equal(shareReads, 2, "not cached while younger than 2 s");
    // Past the 2 s stillness guard: first pass populates memo, second hits it.
    assert.equal((await pass(() => Date.now() + 3000)).checked, 1);
    assert.equal(shareReads, 3);
    assert.equal((await pass(() => Date.now() + 3000)).checked, 1);
    assert.equal(shareReads, 3, "unchanged tour-shares.json hits the memo");
    // Modifying tour-shares.json invalidates the memo and surfaces the new session.
    addShare("share-added");
    const after = await pass(() => Date.now() + 3000);
    assert.equal(after.checked, 2, "new share session seen after change");
    assert.equal(after.failed, 0);
    assert.equal(shareReads, 4, "changed tour-shares.json re-reads once");
    assert.equal((await pass(() => Date.now() + 3000)).checked, 2);
    assert.equal(shareReads, 4, "unchanged again hits the memo");
  } finally { TourShares.prototype.sessions = origSessions; f.close(); }
});
test("tour-shares.json fails closed and is never cached when corrupt, unreadable, or symlinked", async () => {
  const origSessions = TourShares.prototype.sessions;
  // 1. Corrupt JSON
  {
    const f = setup(); let shareReads = 0;
    TourShares.prototype.sessions = function () { shareReads++; return origSessions.call(this); };
    try {
      writeFileSync(join(f.state, TOUR_SHARES_FILE), "{ not json");
      const pass = () => sweepMissingTourOwners({ ...f.options, now: () => Date.now() + 3000 });
      assert.equal((await pass()).failed, 1, "corrupt tour-shares.json fails closed");
      assert.equal((await pass()).failed, 1, "corrupt failure is never cached");
      assert.equal(shareReads, 2, "throwing reads are re-attempted on every pass");
    } finally { TourShares.prototype.sessions = origSessions; f.close(); }
  }
  // 2. Unreadable file (chmod 0o000 after a cached read)
  {
    const f = setup(); const sharesPath = join(f.state, TOUR_SHARES_FILE);
    try {
      const e = f.publish("share-chmod"), preview = f.shares.previewFor(e);
      f.shares.create(e.sessionId, e.manifest.id, e.manifest.editionId, preview.previewId, new Date(Date.now() + 60_000).toISOString());
      f.store.deleteSession("share-chmod"); f.header("share-chmod");
      const pass = () => sweepMissingTourOwners({ ...f.options, now: () => Date.now() + 3000 });
      assert.equal((await pass()).failed, 0, "initial valid read succeeds and caches");
      chmodSync(sharesPath, 0o000);
      assert.equal((await pass()).failed, 1, "chmod 0o000 invalidates memo and fails closed");
      assert.equal((await pass()).failed, 1, "unreadable failure is never cached");
    } finally { if (existsSync(sharesPath)) chmodSync(sharesPath, 0o600); f.close(); }
  }
  // 3. Symlinked tour-shares.json
  {
    const f = setup(); let shareReads = 0;
    TourShares.prototype.sessions = function () { shareReads++; return origSessions.call(this); };
    try {
      const target = join(f.root, "outside-shares.json");
      writeFileSync(target, JSON.stringify({ version: 1, links: [] }));
      symlinkSync(target, join(f.state, TOUR_SHARES_FILE));
      const pass = () => sweepMissingTourOwners({ ...f.options, now: () => Date.now() + 3000 });
      assert.equal((await pass()).failed, 1, "symlinked tour-shares.json fails closed");
      assert.equal((await pass()).failed, 1, "symlinked tour-shares.json is never cached");
      assert.equal(shareReads, 2, "symlink falls through to TourShares.sessions() each pass");
    } finally { TourShares.prototype.sessions = origSessions; f.close(); }
  }
});
test("a state folder's reading taken within 2 s of its change is never kept: each such pass reads the folder again", async () => {
  const f = setup();
  let jobReads = 0;
  const origList = TourJobStore.prototype.list;
  TourJobStore.prototype.list = function () { jobReads++; return origList.call(this); };
  try {
    f.jobs.save({ v: 1, id: "job-a", tourId: "tour-a", sessionId: "job-chat", title: "Recording", phase: "queued", completed: 0, total: 2, createdAt: at, updatedAt: at });
    f.header("job-chat");
    const pass = (now: () => number) => sweepMissingTourOwners({ ...f.options, now, cleanup: async () => { assert.fail("nothing is cleaned"); } });
    // The folder changed just now: a second change in the same clock tick could leave its stamp as it was, so the
    // reading isn't kept however often the stamp matches.
    const reads = () => { const before = jobReads; return () => jobReads - before; };
    let read = reads(); await pass(Date.now); await pass(Date.now);
    assert.equal(read(), 2, "young: read on each pass");
    // Held still past 2 s (the pass's clock ahead): kept from the first such pass on.
    read = reads(); await pass(() => Date.now() + 3000); await pass(() => Date.now() + 3000);
    assert.equal(read(), 1, "still: read once, then kept");
  } finally { TourJobStore.prototype.list = origList; f.close(); }
});
test("a kept deletion-marker reading never outlives its state root becoming a link, though the marker folder itself stands", async () => {
  const f = setup(), real = join(f.root, "state-real");
  try {
    f.publish("marked");
    markTourSessionDeleted(f.state, "marked");
    const markers = join(f.state, "tour-deleted"), past = new Date(Date.now() - 60_000);
    utimesSync(markers, past, past);
    const cleaned: string[] = [];
    const pass = (cleanup: (id: string) => Promise<void>) => sweepMissingTourOwners({ root: f.state, candidates: async () => ["marked"], owners: async ids => new Map(ids.map(id => [id, "present" as const])), now: () => Date.now() + 3000, warning: () => {}, cleanup });
    // The first pass keeps the folder's reading ("marked" is deleted) and its cleanup fails, so the tours stay.
    const first = await pass(async () => { throw new Error("cleanup failed"); });
    assert.equal(first.failed, 1, "the marker was read as deleted and its cleanup attempted");
    const stamp = (s: { dev: number; ino: number; mtimeMs: number; ctimeMs: number }) => `${s.dev}:${s.ino}:${s.mtimeMs}:${s.ctimeMs}`;
    const before = stamp(lstatSync(markers));
    // The state root becomes a link to where it now is: the marker's status is unknown (a link on the way), while the
    // marker folder, reached through the link, keeps its exact stamp.
    renameSync(f.state, real); symlinkSync(real, f.state);
    assert.equal(stamp(lstatSync(markers)), before, "the marker folder's stamp stands");
    const second = await pass(async id => { cleaned.push(id); });
    assert.deepEqual(cleaned, [], "never cleaned on the kept reading");
    assert.equal(second.removed, 0);
    assert.equal(second.unknown, 1, "the marker reads as unknown");
  } finally { f.close(); }
});
