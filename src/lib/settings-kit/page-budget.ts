/**
 * Item 147: the shared page chunk's gzip budget, recorded in ONE place, and its check for the build's size guard
 * (scripts/bundle-size.ts calls `sharedPageBudgetCheck(dist)` after the build). The shared page chunk is the chunk
 * holding `src/components/form/page.tsx` (PageView, the kit rows, the form model and the editor host); it lands on
 * every rebuilt screen's open, so screen-only features are drawer modules the screens using them import (items 138,
 * 147), never code in the shared chunk. The budget is 16 KB gzipped; the message names the chunk and its size and the
 * place the budget is recorded. Node only (the build's guard imports it; no app module does).
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { gzipSync } from "node:zlib";

/** The shared page module whose chunk the budget is for. */
export const SHARED_PAGE_MODULE = "src/components/form/page.tsx";
/** The shared page chunk's gzip budget (16 KB), recorded here and nowhere else. */
export const SHARED_PAGE_BUDGET_BYTES = 16 * 1024;

export interface ChunkNodeForBudget {
  module: string | null;
  /** Every repo module the chunk holds, repo-relative (Frame's build manifest lists them). */
  modules?: readonly string[];
}

export interface SharedPageChunk {
  file: string;
  modules: readonly string[];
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

/** Why a shared page chunk over the recorded budget fails, naming the chunk and its size; null when it fits. */
export function sharedPageBudgetProblem(file: string, gzipBytes: number): string | null {
  if (gzipBytes <= SHARED_PAGE_BUDGET_BYTES) return null;
  return `bundle-size: the shared page chunk (${file}) is ${(gzipBytes / 1024).toFixed(2)} KB gzipped (${gzipBytes} bytes), over its recorded budget of ${SHARED_PAGE_BUDGET_BYTES / 1024} KB (${SHARED_PAGE_BUDGET_BYTES} bytes, recorded in src/lib/settings-kit/page-budget.ts). Move screen-only code into a drawer module the screens using it import (items 138, 147): the shared page chunk lands on every rebuilt screen's open.`;
}

/**
 * The build's check of the shared page chunk against SHARED_PAGE_BUDGET_BYTES: reads dist/assets/sova-chunks.json,
 * finds the chunk whose `modules` include the shared page module, gzips it at level 9 and prints its size. Answers
 * false (having printed why) when the chunk is over budget, when the manifest lists modules but holds no shared page
 * chunk, or when the manifest is missing; on a manifest whose chunks list no modules it says it wasn't measured and
 * answers true.
 */
export function sharedPageBudgetCheck(dist: string): boolean {
  const manifest = join(dist, "assets", "sova-chunks.json");
  if (!existsSync(manifest)) {
    console.error("bundle-size: the build has no assets/sova-chunks.json, so the shared page chunk's budget can't be checked.");
    return false;
  }
  const graph = (JSON.parse(readFileSync(manifest, "utf8")) as { graph?: Record<string, ChunkNodeForBudget> }).graph ?? {};
  if (!Object.values(graph).some((n) => Array.isArray(n.modules))) {
    console.error(`bundle-size: this build's chunk manifest lists no modules, so the shared page chunk (${SHARED_PAGE_MODULE}) can't be found and its ${SHARED_PAGE_BUDGET_BYTES / 1024} KB budget can't be checked.`);
    return false;
  }
  const chunk = sharedPageChunk(graph);
  if (!chunk) {
    console.error(`bundle-size: no built chunk holds the shared page module ${SHARED_PAGE_MODULE}, so the shared page chunk's budget can't be checked.`);
    return false;
  }
  const gzip = gzipSync(readFileSync(join(dist, chunk.file.replace(/^\//, ""))), { level: 9 }).length;
  console.log(`shared page chunk: ${chunk.file} · ${(gzip / 1024).toFixed(2)} KB gzipped (budget ${SHARED_PAGE_BUDGET_BYTES / 1024} KB)`);
  const problem = sharedPageBudgetProblem(chunk.file, gzip);
  if (problem) {
    console.error(problem);
    return false;
  }
  return true;
}
