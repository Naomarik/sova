// Where each adopted build's worktree is remembered on this host (`<state root>/build-worktrees.json`,
// server/build-worktree-paths.ts): how the file is judged when read (a newer version refused, malformed entries
// dropped, the rest kept), and that a refused file is left as it is.
import { dropScratchAgentDir } from "./testing/scratch-agent-dir";
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { after, beforeEach, test } from "node:test";
import { buildWorktreesFile, parseBuildWorktrees, rememberBuildWorktree, rememberedBuildWorktree, resetBuildWorktreesForTest } from "./build-worktree-paths";
import { resetStateFileForTest, storeBlocked } from "./state-file";

after(() => dropScratchAgentDir());
beforeEach(() => {
  rmSync(buildWorktreesFile(), { force: true });
  resetStateFileForTest();
  resetBuildWorktreesForTest();
});

const save = (v: unknown) => {
  mkdirSync(dirname(buildWorktreesFile()), { recursive: true });
  writeFileSync(buildWorktreesFile(), JSON.stringify(v));
};

test("the file's version decides: newer is refused as newer, anything else not version 1 as not this file", () => {
  // Every version other than 1, on both sides of it: only a higher number is a newer Sova's.
  for (const version of [2, 3, 1.5, 100]) {
    const r = parseBuildWorktrees({ version, paths: {} });
    assert.equal(r.ok, false, `version ${version}`);
    assert.equal(!r.ok && r.newer, true, `version ${version} is a newer Sova's`);
  }
  for (const version of [0, -1, 0.5, "1", "2", null, undefined]) {
    const r = parseBuildWorktrees({ version, paths: {} });
    assert.equal(r.ok, false, `version ${String(version)}`);
    assert.equal(!r.ok && r.newer, undefined, `version ${String(version)} is not a newer Sova's`);
  }
  assert.deepEqual(parseBuildWorktrees({ version: 1, paths: {} }), { ok: true, value: {}, dropped: 0 });
});

test("a file that isn't an object with a paths object is not this file", () => {
  for (const v of [null, undefined, 1, "x", [], [{ version: 1 }], { version: 1 }, { version: 1, paths: null }, { version: 1, paths: [] }, { version: 1, paths: "x" }]) {
    const r = parseBuildWorktrees(v);
    assert.equal(r.ok, false, JSON.stringify(v));
    assert.equal(!r.ok && r.newer, undefined, JSON.stringify(v));
  }
});

test("each malformed entry is dropped and counted; every well-formed one is kept as it is", () => {
  const good = { branch: "feat/a", path: "/w/a" };
  const bad: unknown[] = [
    null,
    1,
    "x",
    [],
    {},
    { branch: "feat/b" },
    { path: "/w/b" },
    { branch: "", path: "/w/b" },
    { branch: "feat/b", path: "" },
    { branch: 1, path: "/w/b" },
    { branch: "feat/b", path: ["/w/b"] },
  ];
  const paths: Record<string, unknown> = { good, extra: { ...good, more: true } };
  bad.forEach((e, i) => (paths[`bad${i}`] = e));
  const r = parseBuildWorktrees({ version: 1, paths });
  assert.ok(r.ok);
  assert.equal(r.dropped, bad.length);
  assert.deepEqual(r.value, { good, extra: good }, "only branch and path are kept");
});

test("read from the file: a malformed entry is forgotten, the others are remembered", () => {
  save({ version: 1, paths: { s1: { branch: "feat/a", path: "/w/a" }, s2: { branch: "feat/b" } } });
  assert.equal(rememberedBuildWorktree("s1", "feat/a"), "/w/a");
  assert.equal(rememberedBuildWorktree("s1", "feat/other"), undefined, "a path holds for its branch only");
  assert.equal(rememberedBuildWorktree("s2", "feat/b"), undefined);
});

test("a newer file: nothing remembered from it, and it is left as it is", () => {
  const newer = { version: 2, paths: { s1: { branch: "feat/a", path: "/w/a" } } };
  save(newer);
  const before = readFileSync(buildWorktreesFile(), "utf8");
  assert.equal(rememberedBuildWorktree("s1", "feat/a"), undefined, "a newer version's entries are not read");
  assert.equal(storeBlocked(buildWorktreesFile())?.state, "newer");
  const warn = console.warn;
  const warned: string[] = [];
  console.warn = (...a: unknown[]) => void warned.push(a.join(" "));
  try {
    rememberBuildWorktree("s3", "feat/c", "/w/c");
  } finally {
    console.warn = warn;
  }
  assert.equal(readFileSync(buildWorktreesFile(), "utf8"), before, "the newer file is never written over");
  assert.equal(warned.length, 1, "the refused write is reported");
  assert.equal(rememberedBuildWorktree("s3", "feat/c"), "/w/c", "kept in memory for this run");
});

test("a missing file starts empty and the first remembered path writes it", () => {
  assert.equal(rememberedBuildWorktree("s1", "feat/a"), undefined);
  rememberBuildWorktree("s1", "feat/a", "/w/a");
  assert.deepEqual(JSON.parse(readFileSync(buildWorktreesFile(), "utf8")), { version: 1, paths: { s1: { branch: "feat/a", path: "/w/a" } } });
  resetBuildWorktreesForTest();
  assert.equal(rememberedBuildWorktree("s1", "feat/a"), "/w/a", "read back after a restart");
});
