/**
 * Items 147 + 166: the shared page closure's gzip budget, recorded in ONE place, and its check for the build's size
 * guard (scripts/bundle-size.ts calls `sharedPageBudgetCheck(dist)` after the build). The shared page closure is the
 * chunk holding `src/components/form/page.tsx` (PageView, the kit rows, the form model and the editor host) and every
 * chunk it imports statically that holds a Kit module of the shared page closure (`src/components/form/*` except the
 * base form kit `index.tsx`, which lives in the first-load app shell, and `src/lib/settings-kit/*`). Every chunk of the
 * closure is summed and named in the message, so a split into a second chunk can never hide shared code from the
 * budget. The closure lands on every rebuilt screen's open, so screen-only features are drawer modules the screens
 * using them import (items 138, 147), never code in the shared closure. The budget is 17 KB gzipped, its basis
 * "16.48 KB measured with section on integration (FR-3)". Node only (the build's guard imports it; no app module does).
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { gzipSync } from "node:zlib";

/** The shared page module whose chunk anchors the budget. */
export const SHARED_PAGE_MODULE = "src/components/form/page.tsx";
/** The shared page closure's gzip budget (17 KB), recorded here and nowhere else. */
export const SHARED_PAGE_BUDGET_BYTES = 17 * 1024;
/** Why the budget is 17 KB: the measured size with section on integration (FR-3), recorded here and nowhere else. */
export const SHARED_PAGE_BUDGET_BASIS = "16.48 KB measured with section on integration (FR-3)";
/** The base form kit module in the first-load app shell: imported by the shared page rows, but not shared page code. */
const FORM_INDEX_MODULE = "src/components/form/index.tsx";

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

/** One chunk of the shared page closure and its gzipped size. */
export interface SharedPagePiece {
  file: string;
  gzipBytes: number;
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

/** The closure's total gzipped size. */
export function sharedPageClosureBytes(pieces: readonly SharedPagePiece[]): number {
  return pieces.reduce((total, piece) => total + piece.gzipBytes, 0);
}

/** Why the shared page closure over the recorded budget fails, naming every chunk of the closure and its size and the
 * total; null when it fits. */
export function sharedPageBudgetProblem(pieces: readonly SharedPagePiece[]): string | null {
  const total = sharedPageClosureBytes(pieces);
  if (total <= SHARED_PAGE_BUDGET_BYTES) return null;
  const named = pieces.map((p) => `${p.file} ${(p.gzipBytes / 1024).toFixed(2)} KB (${p.gzipBytes} bytes)`).join(" + ");
  return `bundle-size: the shared page closure is ${(total / 1024).toFixed(2)} KB gzipped (${total} bytes), over its recorded budget of ${SHARED_PAGE_BUDGET_BYTES / 1024} KB (${SHARED_PAGE_BUDGET_BYTES} bytes, basis: ${SHARED_PAGE_BUDGET_BASIS}, recorded in src/lib/settings-kit/page-budget.ts): ${named}. Move screen-only code into a drawer module the screens using it import (items 138, 147): the shared page closure lands on every rebuilt screen's open.`;
}

/**
 * The build's check of the shared page closure against SHARED_PAGE_BUDGET_BYTES: reads dist/assets/sova-chunks.json,
 * finds every chunk of the closure, gzips each at level 9, prints each chunk's size and the total. Answers false
 * (having printed why) when the closure is over budget, when the manifest lists modules but holds no shared page
 * chunk, when a closure chunk or one of its static imports is missing, or when the manifest is missing; on a manifest
 * whose chunks list no modules it says it wasn't measured and answers true.
 */
export function sharedPageBudgetCheck(dist: string): boolean {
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
  const pieces: SharedPagePiece[] = [];
  for (const chunk of closure) {
    const path = join(dist, chunk.file.replace(/^\//, ""));
    if (!existsSync(path)) {
      console.error(`bundle-size: the shared page closure names the chunk ${chunk.file}, which is missing from the build, so its budget can't be checked.`);
      return false;
    }
    pieces.push({ file: chunk.file, gzipBytes: gzipSync(readFileSync(path), { level: 9 }).length });
  }
  const total = sharedPageClosureBytes(pieces);
  console.log(`shared page closure (${pieces.length} ${pieces.length === 1 ? "chunk" : "chunks"}): ${(total / 1024).toFixed(2)} KB gzipped (budget ${SHARED_PAGE_BUDGET_BYTES / 1024} KB) · ${pieces.map((p) => `${p.file} ${(p.gzipBytes / 1024).toFixed(2)} KB`).join(" + ")}`);
  const problem = sharedPageBudgetProblem(pieces);
  if (problem) {
    console.error(problem);
    return false;
  }
  return true;
}
