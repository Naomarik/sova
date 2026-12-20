/**
 * Item 176: the Settings bundle guard for shared/settings/declare.ts. declare.ts holds validation and constants
 * (CONTEXTS, MOMENTS, SCREENS, constructors) that must ship with NO screen's chunk closure and NOT the Settings frame:
 * the frame was freed of it in item 174, and the declaration modules (shared/settings/<screen>.ts) build with the
 * runtime-only builders in shared/settings/decl-runtime.ts, so every screen's on-open chunk is free of it too. This
 * check fails the build when declare.ts's module appears in the frame's chunk closure or in any screen's chunk closure
 * — the chunks the frame loads dynamically for the screens (each screen's panel and its own declarations module),
 * plus what they import statically, less what the first load and the frame already hold. Item 180: the find box's
 * index (find-index.ts) is checked the same way, so a declare import there (src/lib/settings/search.ts) cannot come
 * back unnoticed; the fact readers and index.html are still skipped as later, non-screen chunks.
 *
 * Called from `sharedPageBudgetCheck` (scripts/bundle-size.ts's build guard entry point, unchanged) whenever the
 * manifest holds the Settings frame chunk; Node only.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

/** The declarations module that holds validation and constants: it must not ship with any screen or the frame. */
export const DECLARE_MODULE = "shared/settings/declare.ts";
/** The module the Settings frame's chunk is named for (scripts/bundle-size.ts SETTINGS_FRAME_MODULE). */
export const SETTINGS_FRAME_MODULE = "src/components/SettingsDialog.tsx";
/** The frame's dynamic chunks that are not checked: the fact readers and the app shell (item 180 took the find box's
 * index off this list so a declare import there is caught like a screen's). */
const NON_SCREEN_LATER = new Set(["src/lib/settings/read-settings-facts.ts", "src/lib/settings/find-facts.ts", "index.html"]);

export interface GuardChunkNode {
  module: string | null;
  modules?: readonly string[];
  imports?: readonly string[];
  dynamic?: readonly string[];
}

/** Whether a chunk holds the Settings frame module, named for it or folded into a shared chunk whose facade is another module. */
const isFrameChunk = (node: GuardChunkNode): boolean => node.module === SETTINGS_FRAME_MODULE || (node.modules ?? []).includes(SETTINGS_FRAME_MODULE);

export interface GuardManifest {
  first?: readonly string[];
  graph?: Readonly<Record<string, GuardChunkNode>>;
}

/**
 * Why declare.ts is in the frame's or a screen's chunk closure, one line each; empty when it is in none (and when the
 * manifest names no frame chunk, which is not this check's to fail: scripts/bundle-size.ts's frame guard does). Fails
 * closed with one line when the manifest lists no modules or the frame chunk lists no dynamic imports.
 */
export function declareGuardProblems(manifest: GuardManifest): string[] {
  const graph = manifest.graph ?? {};
  if (!Object.values(graph).some((n) => Array.isArray(n.modules))) return ["the chunk manifest lists no modules, so declare.ts can't be checked"];
  const frame = Object.entries(graph).find(([, n]) => isFrameChunk(n));
  if (!frame) return [];
  const [frameFile, frameNode] = frame;
  const first = new Set(manifest.first ?? []);
  const holdsDeclare = (file: string): boolean => (graph[file]?.modules ?? []).includes(DECLARE_MODULE);
  const closure = (start: string, have: ReadonlySet<string>): Set<string> => {
    const out = new Set<string>();
    const visit = (file: string): void => {
      if (out.has(file) || have.has(file)) return;
      const node = graph[file];
      if (!node) return;
      out.add(file);
      for (const imported of node.imports ?? []) visit(imported);
    };
    visit(start);
    return out;
  };
  const problems: string[] = [];
  const frameClosure = closure(frameFile, first);
  for (const file of frameClosure) {
    if (holdsDeclare(file)) problems.push(`the Settings frame's chunk closure loads ${DECLARE_MODULE} (in ${file})`);
  }
  const loaded = new Set([...first, ...frameClosure]);
  const dynamic = frameNode.dynamic;
  if (!Array.isArray(dynamic)) {
    problems.push(`the Settings frame chunk ${frameFile} lists no dynamic imports, so its screens' chunk closures can't be checked`);
    return problems;
  }
  for (const start of dynamic) {
    const node = graph[start];
    if (!node || first.has(start) || loaded.has(start)) continue;
    if (node.module !== null && NON_SCREEN_LATER.has(node.module)) continue;
    if ((node.modules?.length ?? 0) === 0) continue;
    for (const file of closure(start, loaded)) {
      if (holdsDeclare(file)) problems.push(`the screen chunk ${start} (${node.module ?? node.modules?.[0] ?? "?"}) loads ${DECLARE_MODULE} (in ${file})`);
    }
  }
  return [...new Set(problems)];
}

/** The build's check of declare.ts's guard over dist/assets/sova-chunks.json: prints why and answers false when
 * declare.ts appears in the frame's or any screen's chunk closure (or the manifest can't be measured). */
export function declareGuardCheck(dist: string): boolean {
  const manifestPath = join(dist, "assets", "sova-chunks.json");
  if (!existsSync(manifestPath)) {
    console.error("bundle-size: the build has no assets/sova-chunks.json, so shared/settings/declare.ts's guard can't be checked.");
    return false;
  }
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as GuardManifest;
  const problems = declareGuardProblems(manifest);
  if (problems.length > 0) {
    console.error(`bundle-size: shared/settings/declare.ts must ship with no screen and not the Settings frame (item 176): ${problems.join("; ")}. Build declarations with the runtime-only builders in shared/settings/decl-runtime.ts.`);
    return false;
  }
  const graph = manifest.graph ?? {};
  const first = new Set(manifest.first ?? []);
  const frame = Object.entries(graph).find(([, n]) => isFrameChunk(n));
  const checked = (frame?.[1].dynamic ?? []).filter((f) => {
    const node = graph[f];
    return !!node && !first.has(f) && !(node.module !== null && NON_SCREEN_LATER.has(node.module));
  });
  console.log(`settings declare guard: shared/settings/declare.ts is in no screen chunk closure (${checked.length} screen chunks checked) and not the Settings frame`);
  return true;
}
