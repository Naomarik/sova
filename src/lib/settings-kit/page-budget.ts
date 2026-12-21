/**
 * Items 147 + 166 + 175: the shared page closure's gzip budget, recorded in ONE place, and its check for the build's
 * size guard (scripts/bundle-size.ts calls `sharedPageBudgetCheck(dist)` after the build).
 *
 * The shared page closure is the code that lands on every rebuilt screen's open: the Kit modules reached from
 * `src/components/form/page.tsx`'s own static import closure (page, form, rows, section, section-where, action-state,
 * declarations, held-state, editor and what they import — `src/components/form/*` except the app-shell `index.tsx`,
 * and `src/lib/settings-kit/*`). It lives in the chunk holding `src/components/form/page.tsx` (PageView, the kit rows,
 * the form model and the editor host) and in every chunk that chunk imports statically holding a Kit module.
 *
 * A built chunk can also hold a screen's own modules beside the shared page code (on Kit's branch the Alignment
 * pilot's AlignmentSettings.tsx, its form, alignment-draft, fold-view, group and reset-button sit in the page chunk
 * only because the pilot's drawer imports are static); item 175: those are NOT shared page code and are not counted.
 * Each closure chunk's gzipped bytes are attributed to the modules the manifest's module list names for it, in
 * proportion to each module's minified source size (esbuild, the build's own minifier; a `.css` module weighs 0
 * because its bytes go to the CSS chunk, never the JS chunk), and only the shares of the shared modules above are
 * summed and named in the message. The shares of one chunk always add up to that chunk's gzipped size.
 *
 * It fails closed: a missing manifest, a manifest that lists no modules, no chunk holding the page module, a closure
 * chunk or static import the manifest doesn't list, a chunk file missing from disk, a closure chunk's module missing
 * from the source tree, or a shared module reached from page.tsx that no closure chunk's module list names. Every
 * chunk and shared module is named with its size in the message, so a split or an unlisted module can never hide
 * shared code from the budget. The closure lands on every rebuilt screen's open, so screen-only features are drawer
 * modules the screens using them import (items 138, 147), never code in the shared closure.
 *
 * The 17 KB gzipped budget is report-only by the user's ruling (page size is not a blocker): the check prints the
 * closure's figures and, when over budget, a warning line, and passes. Its basis is `13.87 KB measured on Kit with
 * the honest module count (item 175: only modules reached from page.tsx's static closure; the Alignment pilot's
 * screen modules in the page chunk excluded; measures 13.85 KB after item 66's page.tsx compaction)`. The structural
 * fail-closed checks above and the declare guard still fail the build.
 * Node only (the build's guard imports it; no app module does).
 */
import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, extname, join, normalize, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { transformSync } from "esbuild";
import { declareGuardCheck, SETTINGS_FRAME_MODULE as DECLARE_GUARD_FRAME_MODULE } from "./declare-guard";

/** The shared page module whose chunk anchors the budget. */
export const SHARED_PAGE_MODULE = "src/components/form/page.tsx";
/** The shared page closure's gzip budget (17 KB), recorded here and nowhere else. Report-only by the user's ruling
 * (page size is not a blocker): over budget warns and never fails the build. */
export const SHARED_PAGE_BUDGET_BYTES = 17 * 1024;
/** Why the budget is 17 KB: the measured honest shared-module size, recorded here and nowhere else. */
export const SHARED_PAGE_BUDGET_BASIS =
  "13.87 KB measured on Kit with the honest module count (item 175: only modules reached from page.tsx's static closure; the Alignment pilot's screen modules in the page chunk excluded)";
/** The base form kit module in the first-load app shell: imported by the shared page rows, but not shared page code. */
const FORM_INDEX_MODULE = "src/components/form/index.tsx";
/** The repo root the shared modules' source sizes are read from (`src/lib/settings-kit/page-budget.ts` is three
 * levels down); tests may pass another root to `sharedPageSourceModules` / `sharedPageBudgetCheck`. */
const REPO_ROOT = fileURLToPath(new URL("../../../", import.meta.url));

export interface ChunkNodeForBudget {
  module: string | null;
  /** Every repo module the chunk holds, repo-relative (Frame's build manifest lists them). */
  modules?: readonly string[];
  /** The chunk files this chunk imports statically (its `dynamic` imports are drawer chunks, not the closure). */
  imports?: readonly string[];
}

export interface SharedPageChunk {
  file: string;
  modules: readonly string[];
}

/** One shared module of a closure chunk and the chunk bytes attributed to it. */
export interface SharedPageModulePiece {
  module: string;
  bytes: number;
}

/** One chunk of the shared page closure and the bytes attributed to its shared modules (or the whole chunk when
 * `modules` is left out, as a direct budget check over whole chunks). */
export interface SharedPagePiece {
  file: string;
  gzipBytes: number;
  /** The chunk's shared modules and their attributed bytes; named in the message when over budget. */
  modules?: readonly SharedPageModulePiece[];
}

/** Whether a repo module is Kit's shared page code: `src/components/form/*` (except the app-shell `index.tsx`) and
 * `src/lib/settings-kit/*`. A chunk holding any such module is part of the closure when the page chunk imports it. */
export function sharedPageModule(module: string): boolean {
  if (module === FORM_INDEX_MODULE) return false;
  return module.startsWith("src/components/form/") || module.startsWith("src/lib/settings-kit/");
}

/** The built chunk holding the shared page module: the chunk whose `modules` list names it; null when the manifest
 * lists no modules (an older build) or no chunk holds it. */
export function sharedPageChunk(graph: Readonly<Record<string, ChunkNodeForBudget>>): SharedPageChunk | null {
  for (const [file, node] of Object.entries(graph)) {
    const modules = node.modules ?? [];
    if (modules.includes(SHARED_PAGE_MODULE)) return { file, modules };
  }
  return null;
}

/**
 * Every chunk of the shared page closure, deduped, the page chunk first: the chunk holding the shared page module and
 * every chunk reachable from it through static `imports` that holds a Kit module (`sharedPageModule`). Only chunks in
 * the closure are followed further, so a non-kit chunk in the static graph (the app shell, settings-draft, declare)
 * contributes nothing; dynamic drawer imports are never followed. Empty when the manifest holds no page chunk.
 */
export function sharedPageClosureChunks(graph: Readonly<Record<string, ChunkNodeForBudget>>): SharedPageChunk[] {
  const page = sharedPageChunk(graph);
  if (!page) return [];
  const closure: SharedPageChunk[] = [];
  const seen = new Set<string>();
  const queue = [page.file];
  while (queue.length > 0) {
    const file = queue.shift() as string;
    if (seen.has(file)) continue;
    seen.add(file);
    const node = graph[file];
    if (!node) continue;
    const modules = node.modules ?? [];
    if (file !== page.file && !modules.some(sharedPageModule)) continue;
    closure.push({ file, modules });
    for (const imported of node.imports ?? []) queue.push(imported);
  }
  return closure;
}

/**
 * Static imports of the closure's chunks that the manifest doesn't list, so the check can fail closed: a split chunk
 * missing from the manifest would hide its size from the sum.
 */
export function sharedPageMissingImports(graph: Readonly<Record<string, ChunkNodeForBudget>>): string[] {
  const missing: string[] = [];
  for (const chunk of sharedPageClosureChunks(graph)) {
    for (const imported of graph[chunk.file]?.imports ?? []) {
      if (!graph[imported]) missing.push(`${chunk.file} imports ${imported}`);
    }
  }
  return missing;
}

/** Whether an import/re-export clause is only `type` specifiers (`{ type A, type B }`), which TypeScript erases. */
function typeOnlyClause(clause: string): boolean {
  const braces = /^\{([\s\S]*)\}$/.exec(clause.trim());
  if (!braces) return false;
  const parts = braces[1]!.split(",").map((part) => part.trim()).filter(Boolean);
  return parts.length > 0 && parts.every((part) => /^type\s+/.test(part));
}

/** The runtime import/re-export specifiers of a source file (relative ones only; `import type` / `export type` and
 * all-`type` named clauses are erased and dynamic `import(...)` is never part of the static closure). */
function staticImports(source: string): string[] {
  const specs: string[] = [];
  const re = /(?:^|\n)[ \t]*(?:import|export)\s+(?!type\b)([^;]*?)\bfrom\s*["']([^"']+)["']|(?:^|\n)[ \t]*import\s*["']([^"']+)["']/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(source)) !== null) {
    const spec = match[2] ?? match[3];
    if (match[2] && typeOnlyClause(match[1] ?? "")) continue;
    if (spec && spec.startsWith(".")) specs.push(spec);
  }
  return specs;
}

/** The file a relative specifier names, trying the source extensions this repo uses; null when no file exists. */
function resolveImport(fromAbs: string, spec: string): string | null {
  const base = normalize(resolve(dirname(fromAbs), spec));
  for (const candidate of [base, `${base}.ts`, `${base}.tsx`, `${base}.js`, `${base}.css`, join(base, "index.ts"), join(base, "index.tsx")]) {
    if (existsSync(candidate) && statSync(candidate).isFile()) return candidate;
  }
  return null;
}

/**
 * The shared Kit modules reached from `src/components/form/page.tsx`'s own static import closure (item 175): every
 * runtime import/re-export followed from the page module, kept when it is shared page code (`sharedPageModule`).
 * Sorted repo-relative paths. Throws when the page module's own source is missing under `root`.
 */
export function sharedPageSourceModules(root: string = REPO_ROOT): readonly string[] {
  const repoRoot = resolve(root);
  const start = resolve(repoRoot, SHARED_PAGE_MODULE);
  if (!existsSync(start)) throw new Error(`the shared page module ${SHARED_PAGE_MODULE} isn't under ${repoRoot}`);
  const seen = new Set<string>();
  const shared = new Set<string>();
  const visit = (abs: string): void => {
    if (seen.has(abs)) return;
    seen.add(abs);
    const rel = relative(repoRoot, abs).split(sep).join("/");
    if (rel.startsWith("..")) return;
    if (sharedPageModule(rel)) shared.add(rel);
    let source: string;
    try {
      source = readFileSync(abs, "utf8");
    } catch {
      return;
    }
    for (const spec of staticImports(source)) {
      const target = resolveImport(abs, spec);
      if (target) visit(target);
    }
  };
  visit(start);
  return [...shared].sort();
}

/** Minified source bytes per module (esbuild, the build's own minifier), cached per absolute path; a stylesheet
 * weighs 0 because its bytes are emitted to the CSS chunk, never the JS chunk whose bytes are being attributed. */
const MINIFIED_BYTES = new Map<string, number>();

function moduleWeight(root: string, module: string): number {
  const abs = resolve(root, module);
  const cached = MINIFIED_BYTES.get(abs);
  if (cached !== undefined) return cached;
  const ext = extname(abs);
  let weight = 0;
  if (ext !== ".css") {
    const source = readFileSync(abs, "utf8");
    const loader = ext === ".tsx" ? "tsx" : ext === ".ts" ? "ts" : ext === ".jsx" ? "jsx" : "js";
    weight = transformSync(source, { loader, minify: true, format: "esm", jsx: "preserve", legalComments: "none" }).code.length;
  }
  MINIFIED_BYTES.set(abs, weight);
  return weight;
}

/**
 * The gzipped bytes of one closure chunk attributed to each module the manifest lists for it, in proportion to each
 * module's minified source size; the shares add up to the chunk's gzipped size exactly. Throws when a listed module
 * isn't a readable source file under `root`, so the check can fail closed rather than undercount.
 */
export function sharedPageChunkShares(
  file: string,
  modules: readonly string[],
  gzipBytes: number,
  root: string = REPO_ROOT,
): readonly SharedPageModulePiece[] {
  const repoRoot = resolve(root);
  const weighted = modules.map((module) => {
    const abs = resolve(repoRoot, module);
    if (!existsSync(abs)) throw new Error(`${file} lists the module ${module}, which isn't under ${repoRoot}`);
    return { module, weight: moduleWeight(repoRoot, module) };
  });
  const totalWeight = weighted.reduce((sum, w) => sum + w.weight, 0);
  if (totalWeight <= 0) return weighted.map((w) => ({ module: w.module, bytes: 0 }));
  const ideals = weighted.map((w) => ({ module: w.module, exact: (gzipBytes * w.weight) / totalWeight }));
  const shares = ideals.map((i) => Math.floor(i.exact));
  let remaining = gzipBytes - shares.reduce((sum, n) => sum + n, 0);
  const order = ideals
    .map((ideal, index) => ({ index, fraction: ideal.exact - Math.floor(ideal.exact) }))
    .sort((a, b) => b.fraction - a.fraction || a.index - b.index);
  for (let k = 0; remaining > 0; k++, remaining--) {
    const at = order[k % order.length]!.index;
    shares[at] = (shares[at] ?? 0) + 1;
  }
  return ideals.map((ideal, index) => ({ module: ideal.module, bytes: shares[index]! }));
}

/** The closure's total gzipped size. */
export function sharedPageClosureBytes(pieces: readonly SharedPagePiece[]): number {
  return pieces.reduce((total, piece) => total + piece.gzipBytes, 0);
}

/** Why the shared page closure over the recorded report-only budget warns, naming every chunk of the closure with its
 * size, the shared modules and their sizes when given, and the total; null when it fits. */
export function sharedPageBudgetProblem(pieces: readonly SharedPagePiece[]): string | null {
  const total = sharedPageClosureBytes(pieces);
  if (total <= SHARED_PAGE_BUDGET_BYTES) return null;
  const named = pieces
    .map((piece) => {
      const head = `${piece.file} ${(piece.gzipBytes / 1024).toFixed(2)} KB (${piece.gzipBytes} bytes)`;
      const modules = piece.modules ?? [];
      if (modules.length === 0) return head;
      return `${head} [${modules.map((m) => `${m.module} ${(m.bytes / 1024).toFixed(2)} KB (${m.bytes} bytes)`).join(", ")}]`;
    })
    .join(" + ");
  return `bundle-size: the shared page closure is ${(total / 1024).toFixed(2)} KB gzipped (${total} bytes), over its recorded budget of ${SHARED_PAGE_BUDGET_BYTES / 1024} KB (${SHARED_PAGE_BUDGET_BYTES} bytes, basis: ${SHARED_PAGE_BUDGET_BASIS}, recorded in src/lib/settings-kit/page-budget.ts): ${named}. Move screen-only code into a drawer module the screens using it import (items 138, 147): the shared page closure lands on every rebuilt screen's open.`;
}

/**
 * The build's check of the shared page closure against SHARED_PAGE_BUDGET_BYTES: reads dist/assets/sova-chunks.json,
 * finds every chunk of the closure, gzips each at level 9, attributes its bytes to the modules the manifest lists for
 * it, sums only the shared modules reached from page.tsx's own static import closure (item 175) and prints each
 * shared module's size and the total. Over budget it prints a warning line and still answers true: the budget is
 * report-only by the user's ruling (page size is not a blocker) and never fails the build. It answers false (having
 * printed why) only for structural failures: the manifest lists modules but holds no shared page chunk, a closure
 * chunk or one of its static imports is missing, the manifest is missing or lists no modules, a module or the page
 * module's source is missing, a shared module reached from page.tsx isn't named by any closure chunk's module list,
 * or the declare guard fails.
 */
export function sharedPageBudgetCheck(dist: string, root: string = REPO_ROOT): boolean {
  const manifest = join(dist, "assets", "sova-chunks.json");
  if (!existsSync(manifest)) {
    console.error("bundle-size: the build has no assets/sova-chunks.json, so the shared page closure's budget can't be checked.");
    return false;
  }
  const graph = (JSON.parse(readFileSync(manifest, "utf8")) as { graph?: Record<string, ChunkNodeForBudget> }).graph ?? {};
  if (!Object.values(graph).some((n) => Array.isArray(n.modules))) {
    console.error(`bundle-size: this build's chunk manifest lists no modules, so the shared page closure (${SHARED_PAGE_MODULE}) can't be found and its ${SHARED_PAGE_BUDGET_BYTES / 1024} KB budget can't be checked.`);
    return false;
  }
  const closure = sharedPageClosureChunks(graph);
  if (closure.length === 0) {
    console.error(`bundle-size: no built chunk holds the shared page module ${SHARED_PAGE_MODULE}, so the shared page closure's budget can't be checked.`);
    return false;
  }
  const missing = sharedPageMissingImports(graph);
  if (missing.length > 0) {
    console.error(`bundle-size: the shared page closure imports chunks the manifest doesn't list (${missing.join("; ")}), so its ${SHARED_PAGE_BUDGET_BYTES / 1024} KB budget can't be checked.`);
    return false;
  }
  for (const chunk of closure) {
    const path = join(dist, chunk.file.replace(/^\//, ""));
    if (!existsSync(path)) {
      console.error(`bundle-size: the shared page closure names the chunk ${chunk.file}, which is missing from the build, so its budget can't be checked.`);
      return false;
    }
  }
  let sharedModules: readonly string[];
  try {
    sharedModules = sharedPageSourceModules(root);
  } catch (error) {
    console.error(`bundle-size: the shared page closure's shared modules can't be worked out from the source tree (${root}): ${(error as Error).message}.`);
    return false;
  }
  const shared = new Set(sharedModules);
  const namedInClosure = new Set<string>();
  const pieces: SharedPagePiece[] = [];
  for (const chunk of closure) {
    const path = join(dist, chunk.file.replace(/^\//, ""));
    const gzipBytes = gzipSync(readFileSync(path), { level: 9 }).length;
    let shares: readonly SharedPageModulePiece[];
    try {
      shares = sharedPageChunkShares(chunk.file, chunk.modules, gzipBytes, root);
    } catch (error) {
      console.error(`bundle-size: the shared page closure's budget can't be attributed: ${(error as Error).message}, so its ${SHARED_PAGE_BUDGET_BYTES / 1024} KB budget can't be checked.`);
      return false;
    }
    const sharedShares = shares.filter((share) => shared.has(share.module));
    for (const share of sharedShares) namedInClosure.add(share.module);
    pieces.push({
      file: chunk.file,
      gzipBytes: sharedShares.reduce((sum, share) => sum + share.bytes, 0),
      modules: sharedShares,
    });
  }
  const unlisted = sharedModules.filter((module) => !namedInClosure.has(module));
  if (unlisted.length > 0) {
    console.error(`bundle-size: the shared page closure reaches ${unlisted.join(", ")} from ${SHARED_PAGE_MODULE}, but no closure chunk's module list names ${unlisted.length === 1 ? "it" : "them"}, so the ${SHARED_PAGE_BUDGET_BYTES / 1024} KB budget can't be checked.`);
    return false;
  }
  const total = sharedPageClosureBytes(pieces);
  const moduleCount = pieces.reduce((sum, piece) => sum + (piece.modules?.length ?? 0), 0);
  const shown = pieces
    .map((piece) => `${piece.file} ${(piece.gzipBytes / 1024).toFixed(2)} KB (${piece.modules?.map((m) => `${m.module} ${(m.bytes / 1024).toFixed(2)} KB`).join(", ")})`)
    .join(" + ");
  console.log(`shared page closure (${pieces.length} ${pieces.length === 1 ? "chunk" : "chunks"}, ${moduleCount} shared ${moduleCount === 1 ? "module" : "modules"}): ${(total / 1024).toFixed(2)} KB gzipped (budget ${SHARED_PAGE_BUDGET_BYTES / 1024} KB) · ${shown}`);
  // Item 176: the same build guard entry point checks that shared/settings/declare.ts ships with no screen and not the
  // Settings frame (only when the manifest holds the frame chunk; scripts/bundle-size.ts's frame guard fails a real
  // build with no frame chunk, and small fixtures without one aren't full builds).
  if (Object.values(graph).some((n) => n.module === DECLARE_GUARD_FRAME_MODULE || (n.modules ?? []).includes(DECLARE_GUARD_FRAME_MODULE)) && !declareGuardCheck(dist)) return false;
  const problem = sharedPageBudgetProblem(pieces);
  if (problem) console.warn(`warning (report-only by the user's ruling): ${problem}`);
  return true;
}
