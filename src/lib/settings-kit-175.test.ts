// Run: pnpm test -- src/lib/settings-kit-175.test.ts
// Item 175: the honest shared page budget counts only the Kit modules reached from page.tsx's own static import
// closure (page, form, rows, follow-field, section, section-where, action-state, declarations, held-state, editor), never a screen's
// own modules that merely sit in the same built chunk (the Alignment pilot's fold-view, group, reset-button,
// AlignmentSettings, its form) — each closure chunk's gzipped bytes are attributed to the modules its manifest module
// list names, in proportion to each module's minified source size, so the shares add up to the chunk's size. Report-only
// by the user's ruling: over budget prints a warning line and passes; fail-closed structural checks still fail red.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { gzipSync } from "node:zlib";
import * as budget from "./settings-kit/page-budget";
import { SHARED_PAGE_BUDGET_BYTES, SHARED_PAGE_MODULE, sharedPageBudgetCheck } from "./settings-kit/page-budget";

type Graph = Record<string, budget.ChunkNodeForBudget>;

/** Every shared page module reached from page.tsx's own static imports (named literally so this test loads and fails
 * on the old whole-chunk measure before item 175's exports exist). */
const SHARED = [
  "src/components/form/editor.tsx",
  "src/components/form/follow-field.tsx",
  "src/components/form/page.tsx",
  "src/components/form/rows.tsx",
  "src/lib/settings-kit/action-state.ts",
  "src/lib/settings-kit/declarations.ts",
  "src/lib/settings-kit/form.ts",
  "src/lib/settings-kit/held-state.ts",
  "src/lib/settings-kit/section-where.ts",
  "src/lib/settings-kit/section.ts",
];
const DRAWER = "src/components/form/fold-view.tsx";

function scratch(files: Record<string, Buffer | string>, graph: Graph): { dir: string; cleanup: () => void } {
  const dir = mkdtempSync(join(tmpdir(), "kit-175-"));
  mkdirSync(join(dir, "assets"), { recursive: true });
  for (const [file, content] of Object.entries(files)) writeFileSync(join(dir, "assets", file), content);
  writeFileSync(join(dir, "assets", "sova-chunks.json"), JSON.stringify({ graph }));
  return { dir, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}

function capturing<T>(fn: () => T): { result: T; errors: string[]; warnings: string[]; logs: string[] } {
  const errors: string[] = [];
  const warnings: string[] = [];
  const logs: string[] = [];
  const originalError = console.error;
  const originalWarn = console.warn;
  const originalLog = console.log;
  console.error = (...args: unknown[]) => {
    errors.push(args.map(String).join(" "));
  };
  console.warn = (...args: unknown[]) => {
    warnings.push(args.map(String).join(" "));
  };
  console.log = (...args: unknown[]) => {
    logs.push(args.map(String).join(" "));
  };
  try {
    return { result: fn(), errors, warnings, logs };
  } finally {
    console.error = originalError;
    console.warn = originalWarn;
    console.log = originalLog;
  }
}

test("item 175: the honest budget counts only modules reached from page.tsx's static closure: a screen drawer in the page chunk is not counted, a real shared module still counts", () => {
  const chunk = randomBytes(18_000);
  const whole = gzipSync(chunk, { level: 9 }).length;
  assert.ok(whole > SHARED_PAGE_BUDGET_BYTES, `the fixture's page chunk alone is over 17 KB (${whole} bytes), as the old whole-chunk measure counted it`);
  const { dir, cleanup } = scratch(
    { "page.js": chunk },
    { "/assets/page.js": { module: null, modules: [...SHARED, DRAWER], imports: [] } },
  );
  try {
    const { result, errors, logs } = capturing(() => sharedPageBudgetCheck(dir));
    assert.equal(result, true, `only the shared modules' shares are counted (page.tsx + rows.tsx, not the pilot's fold-view drawer), so the fixture fits: ${errors.join(" ")}`);
    const shown = logs.join("\n");
    assert.match(shown, /src\/components\/form\/page\.tsx \d+\.\d+ KB/, `names the shared page module and its size: ${shown}`);
    assert.match(shown, /src\/components\/form\/rows\.tsx \d+\.\d+ KB/, `names the real shared module rows.tsx and its size: ${shown}`);
    assert.ok(!shown.includes("fold-view.tsx"), `the screen drawer in the page chunk is not counted or named: ${shown}`);
    assert.ok(!shown.includes("AlignmentSettings.tsx"));
  } finally {
    cleanup();
  }
});

test("item 175: a shared module still counts on its own — over budget warns and passes (report-only), naming the shared module and its size, never the screen drawer", () => {
  const chunk = randomBytes(30_000);
  const { dir, cleanup } = scratch(
    { "page.js": chunk },
    { "/assets/page.js": { module: null, modules: [...SHARED, DRAWER], imports: [] } },
  );
  try {
    const { result, errors, warnings } = capturing(() => sharedPageBudgetCheck(dir));
    assert.equal(result, true, "the shared modules' shares are over 17 KB on their own, but the budget is report-only and passes");
    assert.deepEqual(errors, [], "an over-budget size is a warning, never an error");
    const msg = warnings.join("\n");
    assert.match(msg, /warning \(report-only by the user's ruling\)/, `prints a warning line: ${msg}`);
    assert.match(msg, /the shared page closure is \d+\.\d+ KB gzipped/, `names the total: ${msg}`);
    assert.match(msg, /src\/components\/form\/page\.tsx \d+\.\d+ KB \(\d+ bytes\)/, `names the shared page module and its size: ${msg}`);
    assert.match(msg, /src\/components\/form\/rows\.tsx \d+\.\d+ KB \(\d+ bytes\)/, `names the shared rows module and its size: ${msg}`);
    assert.ok(!msg.includes("fold-view.tsx"), `the drawer is not counted even in the failure message: ${msg}`);
    assert.ok(msg.includes("17 KB (17408 bytes"), `names the 17 KB budget: ${msg}`);
  } finally {
    cleanup();
  }
});

test("item 175: the source closure is page.tsx's own static imports (no type-only imports, no screen drawer); the shares add up to the chunk's gzipped bytes and a stylesheet weighs nothing", () => {
  const modules = budget.sharedPageSourceModules();
  assert.deepEqual([...modules], SHARED);
  for (const notShared of [DRAWER, "src/components/form/group.tsx", "src/components/form/reset-button.tsx", "src/components/AlignmentSettings.tsx", "src/lib/settings-kit/http.ts", "src/lib/settings-kit/solid.ts", "src/components/form/index.tsx"]) {
    assert.ok(!modules.includes(notShared), `${notShared} is not reached from page.tsx's own static imports`);
  }
  const shares = budget.sharedPageChunkShares("/assets/page.js", [SHARED_PAGE_MODULE, DRAWER, "src/components/form/fold-view.css"], 10_000);
  assert.equal(shares.reduce((sum, share) => sum + share.bytes, 0), 10_000, "the attributed shares add up to the chunk's gzipped size");
  const byName = new Map(shares.map((share) => [share.module, share.bytes]));
  assert.equal(byName.get("src/components/form/fold-view.css"), 0, "a stylesheet's bytes are in the CSS chunk, not the JS chunk");
  assert.ok((byName.get("src/components/form/page.tsx") ?? 0) > (byName.get(DRAWER) ?? 0), "weights follow each module's minified source size");
});

test("item 175: the check fails closed when a listed module or page.tsx's source is missing, or a shared module is not named by any closure chunk", () => {
  const withModules = (modules: readonly string[]) =>
    scratch({ "page.js": "x".repeat(200) }, { "/assets/page.js": { module: null, modules, imports: [] } });
  const missingModule = withModules([...SHARED, "src/components/form/gone.tsx"]);
  try {
    const { result, errors } = capturing(() => sharedPageBudgetCheck(missingModule.dir));
    assert.equal(result, false, "a manifest module missing from the source tree fails closed");
    assert.match(errors.join("\n"), /src\/components\/form\/gone\.tsx/, `names the missing module: ${errors.join(" ")}`);
  } finally {
    missingModule.cleanup();
  }
  const unlisted = withModules([SHARED_PAGE_MODULE]);
  try {
    const { result, errors } = capturing(() => sharedPageBudgetCheck(unlisted.dir));
    assert.equal(result, false, "a shared module reached from page.tsx that no closure chunk names fails closed");
    assert.match(errors.join("\n"), /src\/components\/form\/rows\.tsx/, `names the unlisted shared module: ${errors.join(" ")}`);
  } finally {
    unlisted.cleanup();
  }
  const complete = withModules(SHARED);
  try {
    const emptyRoot = mkdtempSync(join(tmpdir(), "kit-175-root-"));
    try {
      const { result, errors } = capturing(() => sharedPageBudgetCheck(complete.dir, emptyRoot));
      assert.equal(result, false, "a source tree without page.tsx fails closed");
      assert.match(errors.join("\n"), /src\/components\/form\/page\.tsx/, `names the missing page module: ${errors.join(" ")}`);
    } finally {
      rmSync(emptyRoot, { recursive: true, force: true });
    }
  } finally {
    complete.cleanup();
  }
});
