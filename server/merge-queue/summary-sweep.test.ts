// Run: pnpm test -- server/merge-queue/summary-sweep.test.ts
// The branch summaries' sweep (summary-sweep.ts): its first pass is the backfill of every idle Ready row (no chat
// counts as idle), a model service that didn't answer gets one automatic retry once cooled down, unusable bullets
// never do, and a look with nothing moved passes over nothing.
import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import type { MergeReady } from "../../shared/merge-queue";
import { scratchRoot } from "../test-scratch";
import { AUTO_RETRY_AFTER_MS, BranchSummaries, type WriterAnswer } from "./branch-summaries";
import { FULL_EVERY_MS, SummarySweep } from "./summary-sweep";

const dir = scratchRoot("sova-summary-sweep-");
const sha = (n: number) => n.toString(16).padStart(40, "0");
const row = (n: number, x: Partial<MergeReady> = {}): MergeReady => ({ branch: `feat/b${n}`, worktree: `/w/${n}`, commit: sha(n), ahead: 1, ...x });

function kit(name: string, answer: (commit: string, call: number) => WriterAnswer) {
  let clock = Date.parse("2026-11-01T00:00:00Z");
  const calls = new Map<string, number>();
  const asks: string[] = [];
  const s = new BranchSummaries({
    fileOf: (root) => join(dir, name, root.replace(/\W/g, "_"), "branch-summaries.json"),
    facts: async (_r, branch, commit) => ({ branch, commit, target: "master", messages: [{ subject: `commit ${commit}`, body: "" }], files: [] }),
    writer: () => async (prompt) => {
      const c = /commit ([0-9a-f]{40})/.exec(prompt)![1]!;
      asks.push(c);
      const n = (calls.get(c) ?? 0) + 1;
      calls.set(c, n);
      return answer(c, n);
    },
    projectOf: () => "p",
    changed: () => {},
    now: () => clock,
  });
  return { s, asks, now: () => clock, tick: (ms: number) => (clock += ms) };
}
const idle = async (s: BranchSummaries, rows: MergeReady[], root: string) => {
  for (let i = 0; i < 100 && rows.some((r) => s.isWriting(root, r.commit)); i++) await new Promise((r) => setTimeout(r, 5));
};

test("backfill, then one cool-down: every branch reaches ready after the provider failed its first calls; unusable waits for Try Again", async () => {
  // The service fails each commit's first call; 4's answer is unusable every time.
  const k = kit("backfill", (c, n) => (c === sha(4) ? { failed: "unusable" } : n === 1 ? null : { bullets: [`Does ${c.slice(-1)}`], model: "prov/a" }));
  const rows = [row(1), row(2, { session: "chat-gone", sessionArchived: true }), row(3, { session: "chat-idle" }), row(4)];
  const sweep = new SummarySweep({ roots: () => ["/p"], readyOf: async () => rows, targetHead: async () => "t1", chatIdle: async () => true, summaries: k.s, now: k.now });
  await sweep.tick();
  await idle(k.s, rows, "/p");
  assert.deepEqual(new Set(k.asks), new Set(rows.map((r) => r.commit)), "the backfill asks for every row, no chat or archived included");
  for (const r of rows) assert.equal(k.s.summaryOf("/p", r.branch, r.commit)?.state, "failed");
  // Nothing moved and not due: no look.
  await sweep.tick();
  assert.equal(k.asks.length, 4);
  // Past the cool-down and a full pass due: the one retry.
  k.tick(Math.max(AUTO_RETRY_AFTER_MS, FULL_EVERY_MS));
  await sweep.tick();
  await idle(k.s, rows, "/p");
  for (const r of rows.slice(0, 3)) assert.equal(k.s.summaryOf("/p", r.branch, r.commit)?.state, "ready", r.branch);
  assert.equal(k.s.summaryOf("/p", "feat/b4", sha(4))?.state, "failed", "unusable bullets aren't retried by themselves");
  assert.equal(k.asks.filter((c) => c === sha(4)).length, 1);
  // Later passes ask for nothing more.
  k.tick(FULL_EVERY_MS * 3);
  await sweep.tick();
  await idle(k.s, rows, "/p");
  assert.equal(k.asks.length, 7);
});

test("a busy chat's branch is skipped; a moved target or a poke passes again at once", async () => {
  const k = kit("busy", () => ({ bullets: ["Ok"], model: "prov/a" }));
  let busy = true;
  let head = "t1";
  const rows = [row(10, { session: "c1" })];
  const sweep = new SummarySweep({ roots: () => ["/p"], readyOf: async () => rows, targetHead: async () => head, chatIdle: async () => !busy, summaries: k.s, now: k.now });
  await sweep.tick();
  assert.equal(k.asks.length, 0);
  busy = false;
  await sweep.tick();
  assert.equal(k.asks.length, 0, "nothing moved: no pass");
  head = "t2";
  await sweep.tick();
  await idle(k.s, rows, "/p");
  assert.equal(k.asks.length, 1, "the target moved: a pass");
  rows.push(row(11));
  sweep.poke("/p");
  await sweep.tick();
  await idle(k.s, rows, "/p");
  assert.equal(k.asks.length, 2, "a poke: a pass");
});

test("a project whose refs read without Git (idle CPU a8): a look with nothing moved reads no Git at all; a ref move or a poke passes once; a retry falling due is spent on the last pass's rows, with no pass", async () => {
  const k = kit("stamped", (c, n) => (n === 1 ? null : { bullets: [`Does ${c.slice(-1)}`], model: "prov/a" }));
  const rows = [row(1), row(2)];
  let stamp = "r1";
  let heads = 0;
  let ready = 0;
  const sweep = new SummarySweep({ roots: () => ["/p"], readyOf: async () => (ready++, rows), targetHead: async () => (heads++, "t1"), stamp: () => stamp, chatIdle: async () => true, summaries: k.s, now: k.now });
  await sweep.tick();
  await idle(k.s, rows, "/p");
  assert.equal(ready, 1, "the backfill");
  for (let i = 0; i < 10; i++) {
    k.tick(FULL_EVERY_MS / 2);
    if (k.now() - Date.parse("2026-11-01T00:00:00Z") >= AUTO_RETRY_AFTER_MS) break;
    await sweep.tick();
  }
  assert.equal(heads, 0, "the target's head is never asked: the stamp says it");
  assert.equal(ready, 1, "nothing moved, no retry due yet: no pass, however long");
  // The one automatic retry comes due: spent on the last pass's rows, with no pass (no branch read again).
  await sweep.tick();
  await idle(k.s, rows, "/p");
  assert.equal(ready, 1, "the retry reads no branch list");
  for (const r of rows) assert.equal(k.s.summaryOf("/p", r.branch, r.commit)?.state, "ready", "the retry wrote them");
  k.tick(FULL_EVERY_MS * 3);
  await sweep.tick();
  assert.equal(ready, 1, "retries spent, nothing moved: no pass");
  stamp = "r2"; // a branch made, moved or deleted
  await sweep.tick();
  assert.equal(ready, 2, "a ref move passes");
  sweep.poke("/p");
  await sweep.tick();
  assert.equal(ready, 3, "a poke passes");
  await sweep.tick();
  assert.equal(ready, 3);
  assert.equal(heads, 0);
});

test("a poke passes only on news: the same branch read idle again at the same commit, as clean or dirty as before, is none; a busy row turning idle, a tree turning clean, a new commit, a bare poke are", async () => {
  const k = kit("pokes", () => ({ bullets: ["Ok"], model: "prov/a" }));
  const busy = new Set(["c2"]);
  const rows = [row(1, { session: "c1" }), row(2, { session: "c2" })];
  let ready = 0;
  const sweep = new SummarySweep({ roots: () => ["/p"], readyOf: async () => (ready++, rows), targetHead: async () => "t1", stamp: () => "r1", chatIdle: async (s) => !busy.has(s), summaries: k.s, now: k.now });
  await sweep.tick();
  await idle(k.s, rows, "/p");
  assert.equal(ready, 1, "the backfill");
  const passes = async () => { await sweep.tick(); await idle(k.s, rows, "/p"); return ready; };
  for (let i = 0; i < 5; i++) sweep.poke("/p", "feat/b1", sha(1), false);
  assert.equal(await passes(), 1, "feat/b1 was asked at that commit, clean, its chat idle: no pass");
  assert.equal(sweep.pokesKnown, 5);
  busy.delete("c2");
  sweep.poke("/p", "feat/b2", sha(2), false);
  assert.equal(await passes(), 2, "feat/b2 was skipped busy: its chat turning idle passes");
  assert.equal(k.asks.filter((c) => c === sha(2)).length, 1);
  // A branch off the list (dirty): its first idle reading passes, the same reading again doesn't; turning clean does.
  sweep.poke("/p", "feat/b3", sha(3), true);
  assert.equal(await passes(), 3);
  sweep.poke("/p", "feat/b3", sha(3), true);
  assert.equal(await passes(), 3, "the same dirty reading again: no pass");
  rows.push(row(3));
  sweep.poke("/p", "feat/b3", sha(3), false);
  assert.equal(await passes(), 4, "the tree turned clean: it passes, and the branch is asked");
  assert.equal(k.asks.filter((c) => c === sha(3)).length, 1);
  sweep.poke("/p", "feat/b1", sha(9), false);
  assert.equal(await passes(), 5, "another commit of an asked branch passes");
  sweep.poke("/p");
  assert.equal(await passes(), 6, "a poke naming no branch passes");
});

test("what the sweep knows forgets removed work: a branch off the list is forgotten only once it is gone from the repository, a project no longer served at the next look", async () => {
  const k = kit("forget", () => ({ bullets: ["Ok"], model: "prov/a" }));
  const rows = [row(1), row(2)];
  const deleted = new Set<string>();
  let roots = ["/p", "/q"];
  let stamp = "r1";
  const sweep = new SummarySweep({ roots: () => roots, readyOf: async () => rows, targetHead: async () => "t1", stamp: () => stamp, branchGone: (_r, b) => deleted.has(b), chatIdle: async () => true, summaries: k.s, now: k.now });
  const pass = async () => { await sweep.tick(); await idle(k.s, rows, "/p"); };
  await pass();
  sweep.poke("/p", "feat/dirty", sha(7), true);
  await pass();
  assert.deepEqual(sweep.knownBranches("/p"), ["feat/b1", "feat/b2", "feat/dirty"], "the list's rows, and the dirty branch its poke named");
  rows.splice(1, 1); // feat/b2 landed: its branch deleted, the refs move
  deleted.add("feat/b2");
  stamp = "r2";
  await pass();
  assert.deepEqual(sweep.knownBranches("/p"), ["feat/b1", "feat/dirty"], "gone from the repository: forgotten; off the list but still there: kept");
  deleted.add("feat/dirty");
  stamp = "r3";
  await pass();
  assert.deepEqual(sweep.knownBranches("/p"), ["feat/b1"]);
  sweep.poke("/p", "feat/dirty", sha(7), true);
  const before = sweep.pokesKnown;
  sweep.poke("/p", "feat/dirty", sha(7), true);
  assert.equal(sweep.pokesKnown, before + 1, "a forgotten branch read again is news once, then known again");
  assert.deepEqual(sweep.knownBranches("/q"), ["feat/b1"]);
  roots = ["/p"];
  await pass();
  assert.deepEqual(sweep.knownBranches("/q"), [], "a project no longer served: forgotten");
});

test("a branch off the list stays known while it exists: alternate pokes of two dirty branches, or a poke during a pass, run no extra pass", async () => {
  const k = kit("race", () => ({ bullets: ["Ok"], model: "prov/a" }));
  let ready = 0;
  let during: (() => void) | null = null;
  const sweep = new SummarySweep({ roots: () => ["/p"], readyOf: async () => { ready++; during?.(); during = null; return []; }, targetHead: async () => "t1", stamp: () => "r1", branchGone: () => false, chatIdle: async () => true, summaries: k.s, now: k.now });
  await sweep.tick();
  assert.equal(ready, 1, "the backfill");
  for (let i = 0; i < 3; i++) {
    sweep.poke("/p", "feat/d1", sha(1), true);
    await sweep.tick();
    sweep.poke("/p", "feat/d2", sha(2), true);
    await sweep.tick();
  }
  assert.equal(ready, 3, "each dirty branch's first reading passes once; the same readings again, alternating, don't");
  // A poke lands while a pass awaits the Ready list: the same reading afterwards is no news.
  during = () => sweep.poke("/p", "feat/d3", sha(3), true);
  sweep.poke("/p");
  await sweep.tick();
  assert.equal(ready, 4);
  await sweep.tick(); // the poke during the pass was news: its pass
  assert.equal(ready, 5);
  const before = sweep.pokesKnown;
  sweep.poke("/p", "feat/d3", sha(3), true);
  await sweep.tick();
  assert.deepEqual([ready, sweep.pokesKnown], [5, before + 1], "the poke told during a pass is still known");
});

test("a project whose refs can't be stamped is looked at as before: its target's head each look, a pass every FULL_EVERY_MS", async () => {
  const k = kit("unstamped", () => ({ bullets: ["Does it"], model: "prov/a" }));
  let heads = 0;
  let ready = 0;
  const sweep = new SummarySweep({ roots: () => ["/p"], readyOf: async () => (ready++, []), targetHead: async () => (heads++, "t1"), stamp: () => null, chatIdle: async () => true, summaries: k.s, now: k.now });
  await sweep.tick();
  await sweep.tick();
  assert.deepEqual([heads, ready], [2, 1]);
  k.tick(FULL_EVERY_MS);
  await sweep.tick();
  assert.deepEqual([heads, ready], [3, 2]);
});

test("what a pass saw is kept for at most 4096 branches per root, the oldest forgotten first", async () => {
  const rows = Array.from({ length: 4097 }, (_, i) => row(i + 1));
  const summaries = { ensure: () => ({ result: "known" }), autoRetry: () => ({ result: "skipped" }) } as unknown as BranchSummaries;
  const sweep = new SummarySweep({ roots: () => ["/p"], readyOf: async () => rows, targetHead: async () => "t1", chatIdle: async () => true, summaries });
  await sweep.pass("/p");
  const newest = rows[rows.length - 1]!;
  sweep.poke("/p", newest.branch, newest.commit, false);
  assert.equal(sweep.pokesKnown, 1, "the newest branch the pass saw is known: its poke is no news");
  sweep.poke("/p", rows[0]!.branch, rows[0]!.commit, false);
  assert.equal(sweep.pokesKnown, 1, "the oldest one was forgotten: its poke is news");
});
