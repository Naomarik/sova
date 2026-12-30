// q5 (§tools.spec-agreed/never-lands): the one porcelain reader keeps agreed.md, first-wording/** and reports/** out of
// every uncommitted count, in any project, whatever Git's quoting, renames, folded untracked folders, tracking or staging.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { countUncommitted, entryIsKeptBeside, isKeptBesideRepoPath, parsePorcelain, uncommittedEntries } from "../pi-config/extensions/spec/core/porcelain.mjs";

test("kept-beside paths: agreed.md, first-wording/**, reports/** and the draft's .gitignore under any draft, trailing slashes tolerated", () => {
  for (const p of [".sova/spec/drafts/d/.gitignore", ".sova/spec/drafts/d/agreed.md", ".sova/spec/drafts/d/first-wording/claims/a/x.md", ".sova/spec/drafts/d/reports/", ".sova/spec/drafts/d/reports/check.md", "./.sova/spec/drafts/d/agreed.md"]) {
    assert.equal(isKeptBesideRepoPath(p), true, p);
  }
  for (const p of [".sova/spec/drafts/d/draft.json", ".sova/spec/drafts/d/spec/claims/a/x.md", "src/agreed.md", ".sova/spec/claims/a/x.md"]) assert.equal(isKeptBesideRepoPath(p), false, p);
});

test("porcelain: tracked, staged, modified, quoted, rename arrows, folded untracked directories", () => {
  const dir = mkdtempSync(join(tmpdir(), "porcelain-"));
  const only = join(dir, ".sova/spec/drafts/only");
  mkdirSync(join(only, "first-wording/a"), { recursive: true });
  mkdirSync(join(only, "reports"), { recursive: true });
  writeFileSync(join(only, "agreed.md"), "x\n");
  writeFileSync(join(only, "first-wording/a/x.md"), "y\n");
  writeFileSync(join(only, "reports/check.md"), "z\n");
  const out = [
    " M .sova/spec/drafts/d/agreed.md",
    "A  .sova/spec/drafts/d/reports/check.md",
    "?? .sova/spec/drafts/d/first-wording/",
    '?? ".sova/spec/drafts/d/reports/a file.md"',
    "R  .sova/spec/drafts/d/agreed.md -> .sova/spec/drafts/d/first-wording/old.md",
    "R  src/old.ts -> .sova/spec/drafts/d/agreed.md",
    "R  .sova/spec/drafts/d/agreed.md -> src/new.ts",
    "?? .sova/spec/drafts/only/",
  ].join("\n") + "\n";
  const parsed = parsePorcelain(out);
  assert.deepEqual(parsed.map((e) => [e.status, e.path, e.from]), [
    [" M", ".sova/spec/drafts/d/agreed.md", undefined],
    ["A ", ".sova/spec/drafts/d/reports/check.md", undefined],
    ["??", ".sova/spec/drafts/d/first-wording/", undefined],
    ["??", ".sova/spec/drafts/d/reports/a file.md", undefined],
    ["R ", ".sova/spec/drafts/d/first-wording/old.md", ".sova/spec/drafts/d/agreed.md"],
    ["R ", ".sova/spec/drafts/d/agreed.md", "src/old.ts"],
    ["R ", "src/new.ts", ".sova/spec/drafts/d/agreed.md"],
    ["??", ".sova/spec/drafts/only/", undefined],
  ]);
  const kept = parsed.map((e) => entryIsKeptBeside(e, { cwd: dir }));
  assert.deepEqual(kept, [true, true, true, true, true, false, false, true]);
  assert.equal(countUncommitted(out, { cwd: dir }), 2);
  assert.deepEqual(uncommittedEntries(out, { cwd: dir }).map((e) => e.path), [".sova/spec/drafts/d/agreed.md", "src/new.ts"], "a rename is kept only when both sides are kept");
});

test("porcelain -z: new then old path for renames; a folded folder holding draft parts still counts", () => {
  const dir = mkdtempSync(join(tmpdir(), "porcelain-z-"));
  const mixed = join(dir, ".sova/spec/drafts/m");
  mkdirSync(join(mixed, "reports"), { recursive: true });
  writeFileSync(join(mixed, "reports/check.md"), "x\n");
  writeFileSync(join(mixed, "draft.json"), "{}\n");
  const z = "R  .sova/spec/drafts/d/first-wording/new.md\0.sova/spec/drafts/d/agreed.md\0?? .sova/spec/drafts/m/\0?? src/a.ts\0";
  const entries = parsePorcelain(z, { zero: true });
  assert.deepEqual(entries.map((e) => [e.path, e.from]), [[".sova/spec/drafts/d/first-wording/new.md", ".sova/spec/drafts/d/agreed.md"], [".sova/spec/drafts/m/", undefined], ["src/a.ts", undefined]]);
  assert.deepEqual(uncommittedEntries(z, { zero: true, cwd: dir }).map((e) => e.path), [".sova/spec/drafts/m/", "src/a.ts"], "a collapsed folder carrying other files counts");
});
