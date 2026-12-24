// Whether a project's coding session (a build) is merged, as the session list says it (`org.finished`,
// §app.organizations/org-sessions): git's answer, read in the background only when the branch's ref files moved
// (at most every 30 s when they can't be stamped); until git has answered, what the build's statechart recorded; a
// Merge Branch updates it at once; a changed answer tells the build's row.
import { scratchAgentDir } from "./testing/scratch-agent-dir";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { buildMerged, buildMergedStats, noteBuildMerged, resetBuildMerged, setBuildReader, setBuildStamper, sweepBuildRefs, BUILD_TTL_MS } from "./build-merged";
import { seedBuildEffectsForTest, type BuildRow } from "./build-loadout";
import { rowChangeSeq, rowChangedSince, rowsFollowed, runRowSweeps } from "./list-generation";
import { readWorktree, readWorktreeRefs, refReadingStats } from "./project-worktrees";

const tree = { path: "/w/proj-x", branch: "sova/x", base: "abc", target: "main" };
const row = (extra: Partial<BuildRow> = {}): BuildRow => ({ sessionId: "s1", kind: "coding", createdAt: "2026-09-01T00:00:00Z", worktree: tree, turn: "idle", workers: 0, configuration: [], ...extra });
const tick = () => new Promise((r) => setTimeout(r, 0));

test("git is asked exactly when the ref stamp moved, however long it stood", async () => {
  resetBuildMerged();
  let reads = 0;
  let merged = false;
  let stamp = "a";
  setBuildStamper(() => stamp);
  setBuildReader(async () => (reads++, { merged, branch: true }));
  let now = 1_000;
  assert.equal(buildMerged(row(), "/w/proj", now), false, "nothing recorded, git not read yet");
  await tick();
  await tick();
  assert.equal(reads, 1, "the first listing reads once");
  for (const later of [1, BUILD_TTL_MS, 10 * BUILD_TTL_MS, 1_000 * BUILD_TTL_MS]) {
    assert.equal(buildMerged(row(), "/w/proj", now + later), false);
    await tick();
  }
  assert.equal(reads, 1, "an unmoved stamp is never read again, whatever the time");
  merged = true;
  stamp = "b"; // the branch was merged: the target's ref moved
  assert.equal(buildMerged(row(), "/w/proj", (now += 1)), false, "the last answer while git is read");
  await tick();
  assert.equal(buildMerged(row(), "/w/proj", now), true, "merged at the next look after the move");
  assert.equal(reads, 2, "one read per move");
});

test("refs that can't be stamped are read at most every BUILD_TTL_MS", async () => {
  resetBuildMerged();
  let reads = 0;
  setBuildStamper(() => null);
  setBuildReader(async () => (reads++, { merged: false, branch: true }));
  buildMerged(row(), "/w/proj", 1_000);
  await tick();
  await tick();
  assert.equal(reads, 1);
  buildMerged(row(), "/w/proj", 1_000 + BUILD_TTL_MS - 1);
  await tick();
  assert.equal(reads, 1, "inside the TTL");
  buildMerged(row(), "/w/proj", 1_000 + BUILD_TTL_MS);
  await tick();
  assert.equal(reads, 2, "at the TTL");
});

test("a Git read that failed is asked again after BUILD_TTL_MS though the refs never moved; a rejected one too", async () => {
  for (const fails of ["error", "reject"] as const) {
    resetBuildMerged();
    let reads = 0;
    let broken = true;
    setBuildStamper(() => "a");
    setBuildReader(async () => {
      reads++;
      if (broken && fails === "reject") throw new Error("index.lock exists");
      return broken ? { merged: false, branch: true, error: "index.lock exists" } : { merged: true, branch: true };
    });
    buildMerged(row(), "/w/proj", 1_000);
    await tick();
    await tick();
    assert.equal(reads, 1, `${fails}: the first read`);
    buildMerged(row(), "/w/proj", 1_000 + BUILD_TTL_MS - 1);
    await tick();
    assert.equal(reads, 1, `${fails}: inside the TTL, not again`);
    broken = false; // the passing hiccup is over; the refs never moved
    assert.equal(buildMerged(row(), "/w/proj", 1_000 + BUILD_TTL_MS), false, `${fails}: the recorded answer while git is read again`);
    await tick();
    await tick();
    assert.equal(reads, 2, `${fails}: at the TTL, read again`);
    assert.equal(buildMerged(row(), "/w/proj", 1_000 + BUILD_TTL_MS), true, `${fails}: git's answer now`);
    buildMerged(row(), "/w/proj", 1_000 + 10 * BUILD_TTL_MS);
    await tick();
    assert.equal(reads, 2, `${fails}: a good answer under an unmoved stamp stands, whatever the time`);
  }
});

test("a recorded merge or a deleted branch stands only while git can't say otherwise", async () => {
  resetBuildMerged();
  setBuildStamper(() => "a");
  setBuildReader(async () => ({ merged: false, branch: false }));
  assert.equal(buildMerged(row({ merged: { at: "t", commit: "c" } }), "/w/proj", 1), true, "recorded, before git answers");
  await tick();
  await tick();
  assert.equal(buildMerged(row({ merged: { at: "t", commit: "c" } }), "/w/proj", 1), true, "the branch is gone: the record decides");
  resetBuildMerged();
  setBuildStamper(() => "a");
  setBuildReader(async () => ({ merged: false, branch: true }));
  buildMerged(row({ sessionId: "s2", merged: { at: "t", commit: "c" } }), "/w/proj", 1);
  await tick();
  await tick();
  assert.equal(buildMerged(row({ sessionId: "s2", merged: { at: "t", commit: "c" } }), "/w/proj", 1), false, "the branch exists and git says not merged");
});

test("a build in the project root is never merged; a Merge Branch is known at once", async () => {
  resetBuildMerged();
  let reads = 0;
  setBuildStamper(() => "a");
  setBuildReader(async () => (reads++, { merged: true, branch: true }));
  assert.equal(buildMerged(row({ worktree: undefined, inRoot: "it isn't a Git repository." }), "/w/proj", 1), false);
  await tick();
  assert.equal(reads, 0, "no worktree, no git");
  noteBuildMerged("s3", true, 2);
  assert.equal(buildMerged(row({ sessionId: "s3" }), "/w/proj", 2), true, "the note, before any read");
});

test("only an answer that changes what the list shows tells the build's row", async () => {
  resetBuildMerged();
  const path = join(scratchAgentDir, "sessions", "s-row.jsonl");
  writeFileSync(path, "");
  seedBuildEffectsForTest("s-row", { path, made: {} });
  let merged = false;
  let stamp = "a";
  setBuildStamper(() => stamp);
  setBuildReader(async () => ({ merged, branch: true }));
  const r = row({ sessionId: "s-row" });
  let seq = rowChangeSeq();
  buildMerged(r, "/w/proj", 1);
  await tick();
  await tick();
  assert.equal(rowChangedSince(path, seq), false, "git agrees with the record: nothing to tell");
  stamp = "b"; // moved, same answer
  buildMerged(r, "/w/proj", 2);
  await tick();
  assert.equal(rowChangedSince(path, seq), false, "a move with the same answer tells nothing");
  merged = true;
  stamp = "c";
  buildMerged(r, "/w/proj", 3);
  await tick();
  assert.equal(rowChangedSince(path, seq), true, "merged now: the row is told");
  seq = rowChangeSeq();
  noteBuildMerged("s-row", true, 4);
  assert.equal(rowChangedSince(path, seq), false, "a note of what it shows already tells nothing");
  noteBuildMerged("s-row", false, 5);
  assert.equal(rowChangedSince(path, seq), true, "a note that changes it does");
  // Merged outside Sova with no listing in between: the next listing's start (runRowSweeps, what a listing that keeps
  // rows runs first) sees the target's ref move and tells the row, so that listing builds it again. Removing
  // build-merged's followRows("coding", …) leaves the sweep unregistered and fails this.
  assert.equal(rowsFollowed("coding"), true, "coding rows are told by event");
  seq = rowChangeSeq();
  merged = true;
  stamp = "d";
  runRowSweeps();
  for (let i = 0; i < 50 && !rowChangedSince(path, seq); i++) await tick();
  assert.equal(rowChangedSince(path, seq), true, "the listing's sweep reads the moved refs and tells the row");
});

test("a sweep re-stamps every located build with no listing, and reads only a moved one", async () => {
  resetBuildMerged();
  const reads: string[] = [];
  const stamps: Record<string, string> = { a1: "x", a2: "x" };
  setBuildStamper((r) => stamps[r.sessionId]!);
  setBuildReader(async (r) => (reads.push(r.sessionId), { merged: false, branch: true }));
  buildMerged(row({ sessionId: "a1" }), "/w/proj", 1);
  buildMerged(row({ sessionId: "a2" }), "/w/proj", 1);
  await tick();
  await tick();
  assert.deepEqual(reads.sort(), ["a1", "a2"]);
  const locates = buildMergedStats.locates;
  sweepBuildRefs(2);
  await tick();
  assert.equal(reads.length, 2, "nothing moved: no read");
  stamps.a2 = "y";
  sweepBuildRefs(3);
  await tick();
  assert.deepEqual(reads.slice(2), ["a2"], "only the moved one");
  buildMerged(row({ sessionId: "a1" }), "/w/proj", 4);
  await tick();
  assert.equal(buildMergedStats.locates, locates, "a located build is never located again");
});

test("real git: an unmoved branch costs no Git run; merging it into its target shows at the next look", async () => {
  resetBuildMerged();
  const g = (cwd: string, ...args: string[]) =>
    execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", ...args], { cwd, encoding: "utf8" }).trim();
  const root = join(scratchAgentDir, "client");
  mkdirSync(root);
  g(root, "init", "-q", "-b", "main");
  writeFileSync(join(root, "a"), "1");
  g(root, "add", "a");
  g(root, "commit", "-q", "-m", "one");
  const base = g(root, "rev-parse", "HEAD");
  const wt = join(scratchAgentDir, "client-x");
  g(root, "worktree", "add", "-q", "-b", "sova/x", wt);
  writeFileSync(join(wt, "b"), "2");
  g(wt, "add", "b");
  g(wt, "commit", "-q", "-m", "two");
  const r = row({ sessionId: "real", worktree: { path: wt, branch: "sova/x", base, target: "main" } });
  // The real reader, each read kept: a look waits on the reads it started (a started read counts its Git run at once).
  const reads: Promise<unknown>[] = [];
  let firstRead!: () => void;
  const located = new Promise<void>((res) => (firstRead = res));
  setBuildReader((loc, at) => {
    const read = readWorktreeRefs(loc.worktree, at);
    reads.push(read);
    firstRead();
    return read;
  });
  const buildReadsSettled = () => Promise.all(reads);
  buildMerged(r, root, 1);
  await located; // the worktree located, then its first read started
  await buildReadsSettled();
  assert.equal(buildMerged(r, root, 2), false, "unmerged");
  const gitRuns = refReadingStats.git;
  for (let i = 0; i < 5; i++) buildMerged(r, root, 3 + i * BUILD_TTL_MS);
  sweepBuildRefs(10 * BUILD_TTL_MS);
  await buildReadsSettled();
  assert.equal(refReadingStats.git, gitRuns, "no Git while the refs stand");
  writeFileSync(join(wt, "c"), "dirty");
  buildMerged(r, root, 11 * BUILD_TTL_MS);
  await buildReadsSettled();
  assert.equal(refReadingStats.git, gitRuns, "an uncommitted edit moves no ref");
  g(root, "merge", "-q", "--ff-only", "sova/x");
  assert.equal(buildMerged(r, root, 12 * BUILD_TTL_MS), false, "the last answer while git is read");
  await buildReadsSettled();
  assert.equal(buildMerged(r, root, 13 * BUILD_TTL_MS), true, "merged at the next look after the move");
  assert.equal(refReadingStats.git, gitRuns + 1, "one read after the move");
});

test("a landed branch git fails to read is Done, and right on the page, within 30 seconds of git's recovery, whoever looked in between", async () => {
  const path = join(scratchAgentDir, "fails");
  const w = { path: join(scratchAgentDir, "fails-x"), branch: "sova/x", base: "", target: "main" };
  mkdirSync(path);
  // Git answers with an ordinary error while `bad` holds: a program of its name, first on PATH.
  const bin = join(scratchAgentDir, "bin-fails");
  mkdirSync(bin);
  const real = process.env.PATH!.split(":").map((d) => join(d, "git")).find((f) => existsSync(f))!;
  const g = (cwd: string, ...args: string[]) => execFileSync(real, ["-c", "user.name=t", "-c", "user.email=t@example.invalid", "-c", "commit.gpgsign=false", ...args], { cwd, encoding: "utf8" }).trim();
  g(path, "init", "-q", "-b", "main");
  g(path, "commit", "-q", "--allow-empty", "-m", "one");
  w.base = g(path, "rev-parse", "HEAD");
  g(path, "worktree", "add", "-q", "-b", w.branch, w.path);
  g(w.path, "commit", "-q", "--allow-empty", "-m", "its work");
  g(path, "merge", "-q", w.branch);
  const loc = row({ sessionId: "s-fails", worktree: w });
  const fails = (bad: boolean) => writeFileSync(join(bin, "git"), `#!/bin/sh\n${bad ? 'case "$*" in *--is-ancestor*) exit 128;; esac\n' : ""}exec '${real}' "$@"\n`, { mode: 0o755 });
  const PATH = process.env.PATH;
  const clock = Date.now;
  let now = clock();
  try {
    fails(true);
    process.env.PATH = `${bin}:${PATH}`;
    Date.now = () => now;
    const list = async () => {
      const read = new Promise<void>((ok) => setBuildReader(async (r, at) => readWorktreeRefs(r.worktree, at).finally(() => setImmediate(ok))));
      const reads = buildMergedStats.reads;
      buildMerged(loc, path, now);
      await tick(); // located, the first time
      if (buildMergedStats.reads > reads) await read;
      return buildMerged(loc, path, now);
    };
    const page = async () => (await readWorktree(w, path)).merged;
    // Looks a second short of 30 apart, each reader's own and the other's before it; then git recovers.
    for (const looks of [["list"], ["page"], ["page", "list"], ["list", "page"], ["page", "list", "page"]]) {
      resetBuildMerged();
      setBuildStamper(null);
      g(path, "commit", "-q", "--allow-empty", "-m", "the target moves"); // no reading kept from before answers
      fails(true);
      for (const l of looks) {
        assert.equal(await (l === "list" ? list() : page()), false, looks.join());
        now += 29_000;
      }
      fails(false);
      now += 1000; // 30 seconds after the last of them
      assert.equal(await page(), true, `the page, after ${looks.join()}`);
      assert.equal(await list(), true, `the list, after ${looks.join()}`);
    }
    // While it fails, the page's polls ask git once in that time.
    fails(true);
    g(path, "commit", "-q", "--allow-empty", "-m", "the target moves");
    await page();
    const asked = refReadingStats.git;
    for (let i = 0; i < 5; i++) await page();
    assert.equal(refReadingStats.git, asked);
  } finally {
    Date.now = clock;
    process.env.PATH = PATH;
    resetBuildMerged();
  }
});
