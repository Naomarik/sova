// Run: pnpm test -- src/lib/settings-kit-chunk-closure.test.ts
// The Settings build guards over the emitted chunk-graph manifest (dist/assets/sova-chunks.json): the shared page
// closure's 17 KB report-only budget summed over every closure chunk (items 166/175, page-budget.ts) and the
// declare.ts guard over the Settings frame and each screen's chunk closure (item 176, declare-guard.ts).
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, posix } from "node:path";
import { test } from "node:test";
import { gzipSync } from "node:zlib";
import * as budget from "./settings-kit/page-budget";
import { sharedPageBudgetCheck, sharedPageBudgetProblem, sharedPageClosureBytes, sharedPageClosureChunks, sharedPageMissingImports, sharedPageModule, sharedPageSourceModules, SHARED_PAGE_BUDGET_BASIS, SHARED_PAGE_BUDGET_BYTES, SHARED_PAGE_MODULE, type ChunkNodeForBudget } from "./settings-kit/page-budget";
import { declareGuardCheck, declareGuardProblems, DECLARE_MODULE, SETTINGS_FRAME_MODULE, type GuardManifest } from "./settings-kit/declare-guard";
import { fileURLToPath } from "node:url";
import ts from "typescript";

// ── items 166/175: shared page closure budget ──
{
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
}

// ── item 175: honest shared module count ──
{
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
}

// ── item 176: declare.ts build guard ──
{
function capturing<T>(fn: () => T): { result: T; errors: string[]; logs: string[] } {
  const errors: string[] = [];
  const logs: string[] = [];
  const originalError = console.error;
  const originalLog = console.log;
  console.error = (...args: unknown[]) => errors.push(args.map(String).join(" "));
  console.log = (...args: unknown[]) => logs.push(args.map(String).join(" "));
  try {
    return { result: fn(), errors, logs };
  } finally {
    console.error = originalError;
    console.log = originalLog;
  }
}

function scratch(manifest: GuardManifest): { dir: string; cleanup: () => void } {
  const dir = mkdtempSync(join(tmpdir(), "kit-176-"));
  mkdirSync(join(dir, "assets"), { recursive: true });
  writeFileSync(join(dir, "assets", "sova-chunks.json"), JSON.stringify(manifest));
  return { dir, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}

const FRAME = "/assets/SettingsDialog.js";
const DECLARE = "/assets/declare.js";
const graphBase: NonNullable<GuardManifest["graph"]> = {
  "/assets/index.js": { module: "index.html", modules: ["src/App.tsx"], imports: [] },
  "/assets/decl-runtime.js": { module: null, modules: ["shared/settings/decl-runtime.ts"], imports: [] },
  [DECLARE]: { module: null, modules: [DECLARE_MODULE], imports: [] },
  [FRAME]: { module: SETTINGS_FRAME_MODULE, modules: [SETTINGS_FRAME_MODULE], imports: ["/assets/decl-runtime.js"], dynamic: ["/assets/OverseerSettings.js", "/assets/overseer.js", "/assets/find-index.js", "/assets/read-settings-facts.js"] },
  "/assets/OverseerSettings.js": { module: "src/components/OverseerSettings.tsx", modules: ["src/components/OverseerSettings.tsx"], imports: ["/assets/decl-runtime.js"] },
  "/assets/overseer.js": { module: "shared/settings/overseer.ts", modules: ["shared/settings/overseer.ts"], imports: ["/assets/decl-runtime.js"] },
  "/assets/find-index.js": { module: "src/lib/settings/find-index.ts", modules: ["src/lib/settings/find-index.ts"], imports: ["/assets/decl-runtime.js"] },
  // A fact reader is still a skipped later chunk (item 180: only the find box's index came off the skip list).
  "/assets/read-settings-facts.js": { module: "src/lib/settings/read-settings-facts.ts", modules: ["src/lib/settings/read-settings-facts.ts"], imports: [DECLARE] },
};

test("item 176: the guard fails when declare.ts sits in a screen panel's or a screen declarations module's chunk closure, naming the screen chunk and the chunk that holds declare.ts", () => {
  const panel = { ...graphBase, [FRAME]: { ...graphBase[FRAME]!, dynamic: ["/assets/OverseerSettings.js", "/assets/overseer.js"] }, "/assets/OverseerSettings.js": { module: "src/components/OverseerSettings.tsx", modules: ["src/components/OverseerSettings.tsx"], imports: ["/assets/decl-runtime.js", DECLARE] } };
  assert.deepEqual(declareGuardProblems({ first: ["/assets/index.js"], graph: panel }), [
    `the screen chunk /assets/OverseerSettings.js (src/components/OverseerSettings.tsx) loads ${DECLARE_MODULE} (in ${DECLARE})`,
  ]);
  // A screen's own declarations chunk (dynamic from the frame too) importing declare.ts is flagged the same way.
  const decl = { ...graphBase, "/assets/overseer.js": { module: "shared/settings/overseer.ts", modules: ["shared/settings/overseer.ts"], imports: [DECLARE] } };
  assert.deepEqual(declareGuardProblems({ first: ["/assets/index.js"], graph: decl }), [
    `the screen chunk /assets/overseer.js (shared/settings/overseer.ts) loads ${DECLARE_MODULE} (in ${DECLARE})`,
  ]);
  // Through a static import chain, too.
  const chain = { ...graphBase, "/assets/OverseerSettings.js": { module: "src/components/OverseerSettings.tsx", modules: ["src/components/OverseerSettings.tsx"], imports: ["/assets/mid.js"] }, "/assets/mid.js": { module: null, modules: ["src/lib/x.ts"], imports: [DECLARE] } };
  assert.deepEqual(declareGuardProblems({ first: ["/assets/index.js"], graph: chain }), [
    `the screen chunk /assets/OverseerSettings.js (src/components/OverseerSettings.tsx) loads ${DECLARE_MODULE} (in ${DECLARE})`,
  ]);
  const { dir, cleanup } = scratch({ first: ["/assets/index.js"], graph: panel });
  try {
    const { result, errors } = capturing(() => declareGuardCheck(dir));
    assert.equal(result, false, "the build guard fails");
    const msg = errors.join("\n");
    assert.match(msg, /shared\/settings\/declare\.ts must ship with no screen and not the Settings frame \(item 176\)/);
    assert.match(msg, /\/assets\/OverseerSettings\.js .* loads shared\/settings\/declare\.ts/);
  } finally {
    cleanup();
  }
});

test("item 176: the guard fails when declare.ts is in the Settings frame's own chunk closure", () => {
  const frame = { ...graphBase, [FRAME]: { module: SETTINGS_FRAME_MODULE, modules: [SETTINGS_FRAME_MODULE], imports: ["/assets/decl-runtime.js", DECLARE], dynamic: [] } };
  assert.deepEqual(declareGuardProblems({ first: ["/assets/index.js"], graph: frame }), [
    `the Settings frame's chunk closure loads ${DECLARE_MODULE} (in ${DECLARE})`,
  ]);
});

test("item 176 + 180: the guard passes when declare.ts is only in a skipped fact reader, names the chunks it checked (the find box's index included), and FAILS when the find-index chunk carries declare.ts", () => {
  const manifest = { first: ["/assets/index.js"], graph: graphBase };
  assert.deepEqual(declareGuardProblems(manifest), [], "declare.ts in a skipped fact reader is not the frame's or a checked chunk's closure; find-index is clean");
  const { dir, cleanup } = scratch(manifest);
  try {
    const { result, errors, logs } = capturing(() => declareGuardCheck(dir));
    assert.equal(result, true, `clean manifest passes: ${errors.join(" ")}`);
    assert.match(logs.join("\n"), /settings declare guard: shared\/settings\/declare\.ts is in no screen chunk closure \(3 screen chunks checked\) and not the Settings frame/);
  } finally {
    cleanup();
  }
  // Item 180, red first: the forced scenario Accounts reported — the find-index chunk statically carries declare.ts
  // (through src/lib/settings/search.ts). The old guard skipped the find index and passed it; the new one fails it,
  // naming the find-index chunk.
  const forced = { ...graphBase, "/assets/find-index.js": { module: "src/lib/settings/find-index.ts", modules: ["src/lib/settings/find-index.ts", "src/lib/settings/search.ts"], imports: ["/assets/decl-runtime.js", DECLARE] } };
  assert.deepEqual(declareGuardProblems({ first: ["/assets/index.js"], graph: forced }), [
    `the screen chunk /assets/find-index.js (src/lib/settings/find-index.ts) loads ${DECLARE_MODULE} (in ${DECLARE})`,
  ]);
  const bad = scratch({ first: ["/assets/index.js"], graph: forced });
  try {
    const { result, errors } = capturing(() => declareGuardCheck(bad.dir));
    assert.equal(result, false, "the forced find-index scenario fails the build guard");
    assert.match(errors.join("\n"), /\/assets\/find-index\.js .* loads shared\/settings\/declare\.ts \(in \/assets\/declare\.js\)/);
  } finally {
    bad.cleanup();
  }
});

test("item 176: the frame chunk is found by its modules list when Rollup leaves its facade null (the frame folds a shared chunk)", () => {
  const folded = {
    first: ["/assets/index.js"],
    graph: {
      ...graphBase,
      [FRAME]: { module: null, modules: ["src/lib/settings-draft.ts", SETTINGS_FRAME_MODULE], imports: ["/assets/decl-runtime.js"], dynamic: ["/assets/OverseerSettings.js", "/assets/overseer.js"] },
    },
  };
  assert.deepEqual(declareGuardProblems(folded), []);
  const bad = {
    ...folded,
    graph: {
      ...folded.graph,
      [FRAME]: { ...folded.graph[FRAME], imports: ["/assets/decl-runtime.js", DECLARE] },
    },
  };
  assert.deepEqual(declareGuardProblems(bad), [`the Settings frame's chunk closure loads ${DECLARE_MODULE} (in ${DECLARE})`]);
});

test("item 176: the guard fails closed on a missing manifest, a manifest with no modules, or a frame chunk that lists no dynamic imports", () => {
  const empty = mkdtempSync(join(tmpdir(), "kit-176-"));
  try {
    assert.equal(capturing(() => declareGuardCheck(empty)).result, false, "no manifest fails closed");
  } finally {
    rmSync(empty, { recursive: true, force: true });
  }
  assert.deepEqual(declareGuardProblems({ graph: { "/assets/a.js": { module: "x.ts" } } }), ["the chunk manifest lists no modules, so declare.ts can't be checked"]);
  const noDynamic = { first: [], graph: { [FRAME]: { module: SETTINGS_FRAME_MODULE, modules: [SETTINGS_FRAME_MODULE] } } };
  assert.deepEqual(declareGuardProblems(noDynamic), [`the Settings frame chunk ${FRAME} lists no dynamic imports, so its screens' chunk closures can't be checked`]);
});
}

// ── item 181: row helpers, button-row and UNREACHABLE placement (typed AST) ──
{
const ROOT = fileURLToPath(new URL("../../", import.meta.url));

type ImportBinding = { local: string; imported: string; typeOnly: boolean };
type ImportSpec = { module: string; typeOnly: boolean; defaultName?: string; namespace?: string; named: ImportBinding[] };

function parseSource(rel: string): ts.SourceFile {
  const text = readFileSync(join(ROOT, rel), "utf8");
  return ts.createSourceFile(rel, text, ts.ScriptTarget.Latest, true, rel.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
}

/** A relative specifier resolved from the importing file's repo-relative path, without an extension. */
function resolveModule(fromFile: string, spec: string): string {
  return posix.normalize(posix.join(posix.dirname(fromFile), spec)).replace(/\.(tsx?|jsx?|mjs)$/, "");
}

function importsOf(sf: ts.SourceFile): ImportSpec[] {
  const out: ImportSpec[] = [];
  for (const stmt of sf.statements) {
    if (!ts.isImportDeclaration(stmt) || !ts.isStringLiteral(stmt.moduleSpecifier)) continue;
    const clause = stmt.importClause;
    const clauseTypeOnly = !!clause?.isTypeOnly;
    const spec: ImportSpec = { module: stmt.moduleSpecifier.text, typeOnly: clauseTypeOnly, named: [] };
    if (clause?.name) spec.defaultName = clause.name.text;
    if (clause?.namedBindings) {
      if (ts.isNamespaceImport(clause.namedBindings)) spec.namespace = clause.namedBindings.name.text;
      else
        for (const el of clause.namedBindings.elements) {
          spec.named.push({
            local: el.name.text,
            imported: (el.propertyName ?? el.name).text,
            typeOnly: clauseTypeOnly || el.isTypeOnly,
          });
        }
    }
    out.push(spec);
  }
  return out;
}

function declaredNames(sf: ts.SourceFile): Set<string> {
  const out = new Set<string>();
  for (const stmt of sf.statements) {
    if (ts.isVariableStatement(stmt)) {
      for (const decl of stmt.declarationList.declarations) if (ts.isIdentifier(decl.name)) out.add(decl.name.text);
    } else if ((ts.isFunctionDeclaration(stmt) || ts.isClassDeclaration(stmt)) && stmt.name) out.add(stmt.name.text);
  }
  return out;
}

function exportedNames(sf: ts.SourceFile): Set<string> {
  const out = new Set<string>();
  for (const stmt of sf.statements) {
    const modifiers = ts.canHaveModifiers(stmt) ? ts.getModifiers(stmt) : undefined;
    if (!modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)) continue;
    if (ts.isVariableStatement(stmt)) {
      for (const decl of stmt.declarationList.declarations) if (ts.isIdentifier(decl.name)) out.add(decl.name.text);
    } else if ((ts.isFunctionDeclaration(stmt) || ts.isClassDeclaration(stmt) || ts.isInterfaceDeclaration(stmt) || ts.isTypeAliasDeclaration(stmt)) && stmt.name) {
      out.add(stmt.name.text);
    }
  }
  return out;
}

/** Names exported as runtime values (variables, functions, classes) — never interfaces or type aliases. */
function exportedValueNames(sf: ts.SourceFile): Set<string> {
  const out = new Set<string>();
  for (const stmt of sf.statements) {
    const modifiers = ts.canHaveModifiers(stmt) ? ts.getModifiers(stmt) : undefined;
    if (!modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)) continue;
    if (ts.isVariableStatement(stmt)) {
      for (const decl of stmt.declarationList.declarations) if (ts.isIdentifier(decl.name)) out.add(decl.name.text);
    } else if ((ts.isFunctionDeclaration(stmt) || ts.isClassDeclaration(stmt)) && stmt.name) out.add(stmt.name.text);
  }
  return out;
}

function identifiersIn(sf: ts.SourceFile): Set<string> {
  const out = new Set<string>();
  const visit = (node: ts.Node): void => {
    if (ts.isIdentifier(node)) out.add(node.text);
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return out;
}

const ROW_HELPERS = ["rowReading", "readingId", "rowBusy", "rowWhy", "rowPinned", "rowUnavailable"] as const;

test("item 181: the base form kit on first load carries no row status helper or ConfirmOptions; rows.tsx and button-row.tsx own them", () => {
  const index = parseSource("src/components/form/index.tsx");
  const carried = identifiersIn(index);
  for (const name of [...ROW_HELPERS, "ConfirmOptions", "ConfirmOptionsProps"]) {
    assert.ok(
      !carried.has(name),
      `src/components/form/index.tsx (the app first load) carries ${name}: keep row helpers in rows.tsx and ConfirmOptions in button-row.tsx`,
    );
  }
  for (const spec of importsOf(index)) {
    assert.ok(!spec.module.includes("shared/settings-kit"), `the base form kit imports nothing from the Settings kit contract (found ${spec.module})`);
  }
  const rowsExports = exportedValueNames(parseSource("src/components/form/rows.tsx"));
  for (const name of ROW_HELPERS) assert.ok(rowsExports.has(name), `rows.tsx defines ${name}`);
  const rowsImports = importsOf(parseSource("src/components/form/rows.tsx"));
  for (const spec of rowsImports) {
    if (!/(^|\/)index$/.test(spec.module)) continue;
    for (const binding of spec.named) {
      assert.ok(!(ROW_HELPERS as readonly string[]).includes(binding.imported), `rows.tsx gets its helpers from itself, not from the first-load form kit (${binding.local} <- ${binding.imported})`);
    }
  }
  const buttonRowExports = exportedNames(parseSource("src/components/form/button-row.tsx"));
  const buttonRowValues = exportedValueNames(parseSource("src/components/form/button-row.tsx"));
  assert.ok(buttonRowExports.has("ConfirmOptionsProps"), "button-row.tsx defines ConfirmOptionsProps");
  assert.ok(buttonRowValues.has("ConfirmOptions"), "button-row.tsx defines the value ConfirmOptions");
  assert.ok(buttonRowValues.has("ConfirmBox"), "button-row.tsx keeps the value ConfirmBox");
  assert.ok(buttonRowValues.has("ButtonRow"), "button-row.tsx keeps the value ButtonRow");
});

test("item 181: no screen or kit file imports ButtonRow, ConfirmBox or ConfirmOptions from rows; rows.tsx defines none of them", () => {
  const offenders: string[] = [];
  const watched = ["ButtonRow", "ConfirmBox", "ConfirmOptions", "ConfirmBoxParts", "ConfirmBoxProps", "ConfirmOptionsProps"];
  const walk = (relDir: string) => {
    for (const entry of readdirSync(join(ROOT, relDir), { withFileTypes: true })) {
      const rel = `${relDir}/${entry.name}`;
      if (entry.isDirectory()) {
        walk(rel);
        continue;
      }
      if (!/\.(tsx?|m?js)$/.test(entry.name) || /\.test\.(tsx?|m?js)$/.test(entry.name)) continue;
      for (const spec of importsOf(parseSource(rel))) {
        if (!/(^|\/)rows$/.test(spec.module)) continue;
        for (const binding of spec.named) {
          if (watched.includes(binding.imported)) offenders.push(`${rel} imports ${binding.imported}${binding.local !== binding.imported ? ` as ${binding.local}` : ""} from ${spec.module}`);
        }
      }
      if (rel === "src/components/form/rows.tsx") {
        const exported = exportedNames(parseSource(rel));
        for (const name of ["ButtonRow", "ConfirmBox", "ConfirmOptions"]) {
          if (exported.has(name)) offenders.push("rows.tsx still defines ButtonRow/ConfirmBox/ConfirmOptions");
        }
      }
    }
  };
  walk("src");
  assert.deepEqual(offenders, []);
});

test("item 181: DecisionSettings draws its worker picker from model-worker.tsx, never the combined model-row entry", () => {
  const file = "src/components/DecisionSettings.tsx";
  const specs = importsOf(parseSource(file));
  // Import ownership: the runtime symbol ModelWorkerRow from the actual product module, whatever local alias it has.
  const worker = specs.some(
    (s) =>
      resolveModule(file, s.module) === "src/components/form/model-worker" &&
      s.named.some((binding) => !binding.typeOnly && binding.imported === "ModelWorkerRow"),
  );
  assert.ok(worker, "DecisionSettings imports the value ModelWorkerRow (any local alias) from the actual src/components/form/model-worker module");
  assert.ok(!specs.some((s) => resolveModule(file, s.module) === "src/components/form/model-row"), "DecisionSettings loads no model-ref or model-pick picker on open");
});

test("item 181: UNREACHABLE lives in the shared page closure (action-state), so Voice loads no http chunk for it", async () => {
  const actionFile = "src/lib/settings-kit/action-state.ts";
  const action = parseSource(actionFile);
  assert.ok(exportedValueNames(action).has("UNREACHABLE"), "action-state.ts exports the value UNREACHABLE");
  assert.ok(sharedPageSourceModules().includes(actionFile), "action-state.ts is in the shared page closure");
  const httpFile = "src/lib/settings-kit/http.ts";
  const http = parseSource(httpFile);
  assert.ok(!declaredNames(http).has("UNREACHABLE"), "http.ts does not define its own UNREACHABLE");
  const httpFromAction = importsOf(http).some(
    (s) =>
      resolveModule(httpFile, s.module) === "src/lib/settings-kit/action-state" &&
      s.named.some((binding) => !binding.typeOnly && binding.imported === "UNREACHABLE"),
  );
  assert.ok(httpFromAction, "http.ts imports the value UNREACHABLE from the actual action-state module");
  const actionMod = await import("./settings-kit/action-state");
  const httpMod = await import("./settings-kit/http");
  assert.equal(typeof actionMod.UNREACHABLE, "string", "action-state's UNREACHABLE is a runtime string");
  assert.equal(httpMod.UNREACHABLE, actionMod.UNREACHABLE, "http.ts re-exports action-state's UNREACHABLE");
  for (const file of ["src/lib/settings-forms/voice.ts", "src/lib/voice-screen.tsx"]) {
    const specs = importsOf(parseSource(file));
    // Only a value import of the source symbol UNREACHABLE (any local alias) counts, from its resolved module.
    const supplies = specs.flatMap((s) =>
      s.named
        .filter((binding) => !binding.typeOnly && binding.imported === "UNREACHABLE")
        .map((binding) => ({ from: resolveModule(file, s.module), local: binding.local })),
    );
    assert.ok(
      supplies.some((s) => s.from === "src/lib/settings-kit/action-state"),
      `${file} imports the value UNREACHABLE from the actual src/lib/settings-kit/action-state module`,
    );
    assert.ok(!supplies.some((s) => /(^|\/)http$/.test(s.from)), `${file} does not import the http chunk for its words`);
  }
});
}
