// Run: pnpm test -- src/lib/settings-kit-166.test.ts
// Item 166 + 175: the shared page closure budget sums every chunk holding shared page code, dedupes chunks and names
// each chunk and shared module with its size in the message, so a split can never hide code. Item 175 counts only
// the modules reached from page.tsx's own static import closure (a screen's own modules sitting in the page chunk
// are excluded). Budget 17 KB (17 * 1024), basis "13.87 KB measured on Kit with the honest module count (item 175)",
// recorded in src/lib/settings-kit/page-budget.ts. Report-only by the user's ruling: over budget prints a warning line
// and passes; the fail-closed checks and the declare guard still fail red.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { gzipSync } from "node:zlib";
import {
  sharedPageBudgetCheck,
  sharedPageBudgetProblem,
  sharedPageClosureBytes,
  sharedPageClosureChunks,
  sharedPageMissingImports,
  sharedPageModule,
  sharedPageSourceModules,
  SHARED_PAGE_BUDGET_BASIS,
  SHARED_PAGE_BUDGET_BYTES,
  SHARED_PAGE_MODULE,
  type ChunkNodeForBudget,
} from "./settings-kit/page-budget";

type Graph = Record<string, ChunkNodeForBudget & { dynamic?: readonly string[] }>;

function scratch(files: Record<string, Buffer | string>, graph: Graph): { dir: string; cleanup: () => void } {
  const dir = mkdtempSync(join(tmpdir(), "kit-166-"));
  mkdirSync(join(dir, "assets"), { recursive: true });
  for (const [file, content] of Object.entries(files)) writeFileSync(join(dir, "assets", file), content);
  writeFileSync(join(dir, "assets", "sova-chunks.json"), JSON.stringify({ graph }));
  return { dir, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}

function capturing<T>(fn: () => T): { result: T; errors: string[]; warnings: string[] } {
  const errors: string[] = [];
  const warnings: string[] = [];
  const original = console.error;
  const originalWarn = console.warn;
  console.error = (...args: unknown[]) => {
    errors.push(args.map(String).join(" "));
  };
  console.warn = (...args: unknown[]) => {
    warnings.push(args.map(String).join(" "));
  };
  try {
    return { result: fn(), errors, warnings };
  } finally {
    console.error = original;
    console.warn = originalWarn;
  }
}

test("item 166: the budget is 17 KB with its basis recorded in page-budget.ts", () => {
  assert.equal(SHARED_PAGE_BUDGET_BYTES, 17 * 1024);
  assert.match(SHARED_PAGE_BUDGET_BASIS, /13\.87 KB measured on Kit with the honest module count \(item 175/);
});

test("item 166: a split chunk holding rows is summed into the shared page closure, so an over-budget split warns and passes (report-only; the page chunk alone is 4.6 KB)", () => {
  const page = randomBytes(4700);
  const rows = randomBytes(13000);
  const pageGzip = gzipSync(page, { level: 9 }).length;
  const rowsGzip = gzipSync(rows, { level: 9 }).length;
  assert.ok(pageGzip < SHARED_PAGE_BUDGET_BYTES, `the page chunk alone is under budget (${pageGzip} bytes)`);
  assert.ok(pageGzip + rowsGzip > SHARED_PAGE_BUDGET_BYTES, `the closure is over budget (${pageGzip + rowsGzip} bytes)`);
  const { dir, cleanup } = scratch(
    { "page-small.js": page, "rows-split.js": rows },
    {
      "/assets/page-small.js": {
        module: null,
        modules: sharedPageSourceModules().filter((m) => m !== "src/components/form/rows.tsx"),
        imports: ["/assets/rows-split.js"],
      },
      "/assets/rows-split.js": { module: null, modules: ["src/components/form/rows.tsx"], imports: [] },
    },
  );
  try {
    // The old guard measured the page chunk alone: 4.6 KB passes it.
    assert.equal(sharedPageBudgetProblem([{ file: "/assets/page-small.js", gzipBytes: pageGzip }]), null);
    const { result, errors, warnings } = capturing(() => sharedPageBudgetCheck(dir));
    assert.equal(result, true, "the split chunk holding rows is summed into the over-budget warning (report-only) and passes");
    assert.deepEqual(errors, [], "an over-budget size is a warning, never an error");
    const msg = warnings.join("\n");
    assert.match(msg, /warning \(report-only by the user's ruling\)/, `prints a warning line: ${msg}`);
    assert.ok(msg.includes("/assets/page-small.js"), `names the page chunk: ${msg}`);
    assert.ok(msg.includes(`(${pageGzip} bytes)`), `names the page chunk's size: ${msg}`);
    assert.ok(msg.includes("/assets/rows-split.js"), `names the split chunk: ${msg}`);
    assert.ok(msg.includes(`(${rowsGzip} bytes)`), `names the split chunk's size: ${msg}`);
    assert.ok(msg.includes(`(${pageGzip + rowsGzip} bytes)`), `names the summed total: ${msg}`);
    assert.ok(msg.includes("17 KB"), `names the 17 KB budget: ${msg}`);
    assert.ok(msg.includes("13.87 KB measured on Kit with the honest module count (item 175"), `names the basis: ${msg}`);
    assert.ok(msg.includes("src/components/form/rows.tsx"), `names the split chunk's shared module: ${msg}`);
  } finally {
    cleanup();
  }
});

test("item 166: the closure is the page chunk plus each statically imported chunk holding a Kit module, deduped; dynamic drawers and non-kit chunks are left out", () => {
  const graph: Graph = {
    "/assets/page.js": {
      module: null,
      modules: [SHARED_PAGE_MODULE, "src/lib/settings-kit/form.ts"],
      imports: ["/assets/section.js", "/assets/rows-split.js", "/assets/index.js", "/assets/draft.js", "/assets/section.js"],
      dynamic: ["/assets/drawer.js"],
    },
    "/assets/section.js": {
      module: null,
      modules: ["src/lib/settings-kit/section.ts"],
      imports: ["/assets/form-extra.js", "/assets/page.js"],
    },
    "/assets/form-extra.js": { module: null, modules: ["src/lib/settings-kit/facts.ts"], imports: [] },
    "/assets/rows-split.js": { module: null, modules: ["src/components/form/rows.tsx"], imports: [] },
    "/assets/index.js": {
      module: "index.html",
      modules: ["src/components/form/index.tsx", "src/App.tsx"],
      imports: ["/assets/vendor.js"],
    },
    "/assets/vendor.js": { module: null, modules: [], imports: [] },
    "/assets/draft.js": { module: null, modules: ["src/lib/settings-draft.ts"], imports: [] },
    "/assets/drawer.js": { module: null, modules: ["src/components/form/number-row.tsx"], imports: [] },
  };
  assert.deepEqual(
    sharedPageClosureChunks(graph).map((c) => c.file),
    ["/assets/page.js", "/assets/section.js", "/assets/rows-split.js", "/assets/form-extra.js"],
  );
  assert.equal(sharedPageModule("src/components/form/index.tsx"), false, "the base form kit in the app shell is not shared page code");
  assert.equal(sharedPageModule("src/components/form/rows.tsx"), true);
  assert.equal(sharedPageModule("src/components/form/editor.tsx"), true);
  assert.equal(sharedPageModule("src/lib/settings-kit/section.ts"), true);
  assert.equal(sharedPageModule("src/lib/settings-draft.ts"), false);
  assert.equal(sharedPageModule("shared/settings/declare.ts"), false);
  assert.deepEqual(sharedPageMissingImports(graph), []);
});

test("item 166: sharedPageBudgetProblem names every chunk and its size, sums the pieces and checks the 17 KB budget", () => {
  const at = [{ file: "/assets/page.js", gzipBytes: SHARED_PAGE_BUDGET_BYTES }];
  assert.equal(sharedPageBudgetProblem(at), null, "at the budget passes");
  assert.equal(sharedPageClosureBytes(at), SHARED_PAGE_BUDGET_BYTES);
  const msg = sharedPageBudgetProblem([
    { file: "/assets/page.js", gzipBytes: 16_091 },
    { file: "/assets/section.js", gzipBytes: 764 },
    { file: "/assets/rows-split.js", gzipBytes: 13_000 },
  ]);
  assert.ok(msg, "over budget fails");
  assert.ok(msg.includes("/assets/page.js 15.71 KB (16091 bytes)"), `names the page chunk and its size: ${msg}`);
  assert.ok(msg.includes("/assets/section.js 0.75 KB (764 bytes)"), `names the section chunk and its size: ${msg}`);
  assert.ok(msg.includes("/assets/rows-split.js 12.70 KB (13000 bytes)"), `names the split chunk and its size: ${msg}`);
  assert.ok(msg.includes("(29855 bytes)"), `names the total: ${msg}`);
  assert.ok(msg.includes("17 KB (17408 bytes"), `names the budget: ${msg}`);
});

test("item 166: the check sums deduped closure chunks (a chunk imported twice counts once) and ignores a large dynamic drawer chunk", () => {
  const page = randomBytes(8000);
  const section = randomBytes(5000);
  const twice = scratch(
    { "page.js": page, "section.js": section },
    {
      "/assets/page.js": {
        module: null,
        modules: sharedPageSourceModules().filter((m) => m !== "src/lib/settings-kit/section.ts"),
        imports: ["/assets/section.js", "/assets/section.js"],
      },
      "/assets/section.js": { module: null, modules: ["src/lib/settings-kit/section.ts"], imports: ["/assets/page.js"] },
    },
  );
  try {
    const { result, errors } = capturing(() => sharedPageBudgetCheck(twice.dir));
    assert.equal(result, true, `deduped sum is under 17 KB; errors: ${errors.join(" ")}`);
  } finally {
    twice.cleanup();
  }
  const lazy = scratch(
    { "page.js": randomBytes(1000), "drawer.js": randomBytes(40_000) },
    {
      "/assets/page.js": { module: null, modules: sharedPageSourceModules(), imports: [], dynamic: ["/assets/drawer.js"] },
      "/assets/drawer.js": { module: null, modules: ["src/components/form/number-row.tsx"], imports: [] },
    },
  );
  try {
    const { result, errors } = capturing(() => sharedPageBudgetCheck(lazy.dir));
    assert.equal(result, true, `a drawer chunk loaded dynamically is not part of the closure; errors: ${errors.join(" ")}`);
  } finally {
    lazy.cleanup();
  }
});

test("item 166: the declare guard still fails red through sharedPageBudgetCheck (not a report-only size check)", () => {
  const declared = scratch(
    { "page.js": randomBytes(1000), "frame.js": "x" },
    {
      "/assets/page.js": { module: null, modules: [...sharedPageSourceModules()], imports: [] },
      "/assets/frame.js": {
        module: "src/components/SettingsDialog.tsx",
        modules: ["src/components/SettingsDialog.tsx", "shared/settings/declare.ts"],
        imports: [],
        dynamic: [],
      },
    },
  );
  try {
    const { result, errors, warnings } = capturing(() => sharedPageBudgetCheck(declared.dir));
    assert.equal(result, false, "declare.ts in the Settings frame chunk closure still fails the build red");
    assert.match(errors.join("\n"), /shared\/settings\/declare\.ts must ship with no screen and not the Settings frame/);
    assert.deepEqual(warnings, [], "the failure is not downgraded to a size warning");
  } finally {
    declared.cleanup();
  }
});

test("item 166: the check fails closed on a missing manifest, no modules, no page chunk, a missing import or a missing chunk file", () => {
  const dir = mkdtempSync(join(tmpdir(), "kit-166-"));
  try {
    assert.equal(capturing(() => sharedPageBudgetCheck(dir)).result, false, "no manifest fails closed");
    mkdirSync(join(dir, "assets"), { recursive: true });
    writeFileSync(join(dir, "assets", "sova-chunks.json"), JSON.stringify({ graph: { "/assets/a.js": { module: "src/x.ts" } } }));
    assert.equal(capturing(() => sharedPageBudgetCheck(dir)).result, false, "a manifest listing no modules fails closed");
    writeFileSync(join(dir, "assets", "sova-chunks.json"), JSON.stringify({ graph: { "/assets/a.js": { module: null, modules: ["src/x.ts"] } } }));
    assert.equal(capturing(() => sharedPageBudgetCheck(dir)).result, false, "a manifest whose chunks hold no shared page module fails closed");
    writeFileSync(join(dir, "assets", "a.js"), "x");
    writeFileSync(
      join(dir, "assets", "sova-chunks.json"),
      JSON.stringify({
        graph: {
          "/assets/a.js": { module: null, modules: [SHARED_PAGE_MODULE], imports: ["/assets/missing.js"] },
        },
      }),
    );
    assert.equal(capturing(() => sharedPageBudgetCheck(dir)).result, false, "an import the manifest doesn't list fails closed");
    writeFileSync(
      join(dir, "assets", "sova-chunks.json"),
      JSON.stringify({
        graph: {
          "/assets/a.js": { module: null, modules: [SHARED_PAGE_MODULE], imports: ["/assets/section.js"] },
          "/assets/section.js": { module: null, modules: ["src/lib/settings-kit/section.ts"], imports: [] },
        },
      }),
    );
    assert.equal(capturing(() => sharedPageBudgetCheck(dir)).result, false, "a closure chunk file missing from disk fails closed");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
