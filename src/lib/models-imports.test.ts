// Run: pnpm test -- src/lib/models-imports.test.ts
// Settings → Models' real import graph (the panel component and every relative src/ import it reaches, transitively;
// Kit's own modules excluded as in form-inventory item 148): the shared WorkerSlotRow component (three Selects and a
// raw RetryButton, used by ~20 screens) and the old FireworksModels component are not in Models' graph. Models takes
// `sentence` from the pure src/lib/sentence.ts instead, so cut the edge rather than rewriting shared WorkerSlotRow.
// Time (R6): under 0.2 s fresh (reads src files with TypeScript's own resolver; no compile, no imports of the app).
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { test } from "node:test";
import ts from "typescript";

const ROOT = join(import.meta.dirname, "../..");
const KIT_MODULES = ["src/components/form/", "src/lib/settings-kit/"];
const isKit = (f: string): boolean => KIT_MODULES.some((k) => f.startsWith(k));

const TS_RESOLVE: ts.CompilerOptions = {
  moduleResolution: ts.ModuleResolutionKind.Bundler,
  module: ts.ModuleKind.ESNext,
  target: ts.ScriptTarget.ES2022,
  jsx: ts.JsxEmit.Preserve,
  allowImportingTsExtensions: true,
  noEmit: true,
};
const tsHost = ts.createCompilerHost(TS_RESOLVE);
const resolveSrcImport = (from: string, spec: string): string | null => {
  if (!spec.startsWith(".")) return null;
  const resolved = ts.resolveModuleName(spec, join(ROOT, from), TS_RESOLVE, tsHost).resolvedModule;
  if (!resolved) return null;
  const rel = relative(ROOT, resolved.resolvedFileName).split("\\").join("/");
  return rel.startsWith("src/") && !rel.endsWith(".d.ts") ? rel : null;
};

/** Every relative src/ module the Models panel reaches, transitively, stopping at Kit's own modules. */
function modelsGraph(): string[] {
  const start = "src/components/ModelsSettings.tsx";
  const seen = new Set<string>();
  const queue = [start];
  while (queue.length) {
    const file = queue.shift()!;
    if (seen.has(file) || isKit(file)) continue;
    seen.add(file);
    const text = readFileSync(join(ROOT, file), "utf8");
    for (const m of text.matchAll(/(?:from\s+|import\s*\(\s*|import\s+)(["'])(\.[^"']+)\1/g)) {
      const next = resolveSrcImport(file, m[2]!);
      if (next && !seen.has(next) && !isKit(next)) queue.push(next);
    }
  }
  return [...seen].sort();
}

test("Models' import graph has no WorkerSlotRow.tsx and no FireworksModels.tsx; sentence comes from src/lib/sentence.ts", () => {
  const graph = modelsGraph();
  assert.ok(graph.includes("src/components/ModelsSettings.tsx"), "the panel starts the graph");
  assert.ok(graph.includes("src/components/ModelsSearch.tsx"), "the screen's own search module is in the graph");
  assert.ok(!graph.includes("src/components/WorkerSlotRow.tsx"), "WorkerSlotRow.tsx (shared Selects and RetryButton) is not in Models' graph");
  assert.ok(!graph.includes("src/components/FireworksModels.tsx"), "the old FireworksModels component is not in Models' graph");
  assert.ok(graph.includes("src/lib/sentence.ts"), "Models takes sentence() from the pure sentence module");
  // The graph really walks: some src/lib module is reached, and only src/ files are listed.
  assert.ok(graph.some((f) => f.startsWith("src/lib/")), "imported src/lib modules are in the graph");
  assert.ok(graph.every((f) => f.startsWith("src/")), "only src/ modules are in the graph");
});
