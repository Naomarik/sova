/**
 * Keeps the Settings kit's shared page code in one chunk (FR-3): form/page.tsx's static closure within
 * src/components/form/ and src/lib/settings-kit/ (minus modules already on the app's first-load static
 * closure, and minus anything the find box's index statically imports, so find-index never loads Kit page
 * or component code) is the shared page code. Rollup's manualChunks cannot be used for this: assigning those modules as a
 * manual chunk makes Rollup absorb page.tsx's first-load dependencies (form/index, ui, api, auth, ...) into the
 * chunk, and onlyExplicitManualChunks makes the shared entry dependencies split out, changing the first load.
 *
 * Instead the Vite plugin below adds a side-effect import of page.tsx to any other src module that statically
 * imports one of the shared modules, so Rollup's normal chunking sees every such importer also needs page.tsx and
 * keeps the whole closure in one shared chunk without touching the first-load graph.
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import { sourceDynamicImports } from "./source-dynamic-imports";

const STATIC_IMPORT = /(?:^|[\n;])\s*(?:import|export)\s+(?!type\b)(?:[^;"']*?\sfrom\s+)?["']([^"']+)["']/g;
const EXTS = [".tsx", ".ts", ".mjs", ".js", "/index.tsx", "/index.ts", ""];

export interface KitPageClosure {
  root: string;
  page: string;
  pageClosure: Set<string>;
  firstPath: Set<string>;
  shared: Set<string>;
  /** Outside-closure source files whose static chunk already loads page.tsx (or only reachable through one),
      so anchoring them is unnecessary and would only perturb their chunk's bytes. */
  safe: Set<string>;
  /** Files reachable from src/main.tsx by static or dynamic imports (the source set that can enter the build). */
  reachable: Set<string>;
}

/** Resolves a relative static import from `from` to an existing TS/JS source file, ignoring styles and data. */
export function resolveStaticImport(from: string, spec: string): string | null {
  if (!spec.startsWith(".") || /\.(css|json)$/.test(spec)) return null;
  const base = resolve(from, "..", spec);
  for (const ext of EXTS) {
    const file = base + ext;
    if (existsSync(file) && statSync(file).isFile() && /\.(tsx?|m?js)$/.test(file)) return file;
  }
  return null;
}

function staticClosure(entry: string): Set<string> {
  const seen = new Set<string>();
  const visit = (file: string): void => {
    if (seen.has(file)) return;
    seen.add(file);
    let text = "";
    try {
      text = readFileSync(file, "utf8");
    } catch {
      return;
    }
    for (const match of text.matchAll(STATIC_IMPORT)) {
      const spec = match[1];
      if (!spec) continue;
      const next = resolveStaticImport(file, spec);
      if (next) visit(next);
    }
  };
  visit(entry);
  return seen;
}

/** The kit page's shared closure, derived from the sources at config load (not a hand list). */
export function deriveKitPageClosure(root: string): KitPageClosure {
  const page = resolve(root, "src/components/form/page.tsx");
  const pageClosure = staticClosure(page);
  const rel = (file: string): string => relative(root, file).replace(/\\/g, "/");
  const firstPath = new Set([...staticClosure(resolve(root, "src/main.tsx"))].map(rel));
  const findIndex = new Set([...staticClosure(resolve(root, "src/lib/settings/find-index.ts"))].map(rel));
  const shared = new Set(
    [...pageClosure]
      .map(rel)
      .filter((r) => (r.startsWith("src/components/form/") || r.startsWith("src/lib/settings-kit/")) && !firstPath.has(r) && !findIndex.has(r)),
  );
  // Which outside modules already live in a static chunk that loads page.tsx: every static importer of a
  // page-loading module loads it too, and a module is safe when it is not dynamically imported and all its
  // static importers are safe. Those modules need no side-effect anchor; skipping them keeps their chunks
  // byte-identical. A lazy module (import(...)) or one reached from a non-page importer is anchored.
  const files = new Map<string, { staticTargets: string[]; dynamicTargets: string[] }>();
  const walk = (dir: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = resolve(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (/\.(tsx?|m?js)$/.test(entry.name) && !/\.test\.(tsx?|m?js)$/.test(entry.name)) {
        const text = readFileSync(full, "utf8");
        const staticTargets: string[] = [];
        for (const match of text.matchAll(STATIC_IMPORT)) {
          if (!match[1]) continue;
          const target = resolveStaticImport(full, match[1]);
          if (target) staticTargets.push(target);
        }
        const dynamicTargets: string[] = [];
        if (/\b(?:import|export)\s*\(/.test(text)) {
          for (const imp of sourceDynamicImports(full, text)) {
            const target = resolveStaticImport(full, imp.spec);
            if (target) dynamicTargets.push(target);
          }
        }
        files.set(full, { staticTargets, dynamicTargets });
      }
    }
  };
  walk(resolve(root, "src"));
  const reachable = new Set<string>();
  const markReachable = (file: string): void => {
    if (reachable.has(file)) return;
    const info = files.get(file);
    if (!info) return;
    reachable.add(file);
    for (const target of info.staticTargets) markReachable(target);
    for (const target of info.dynamicTargets) markReachable(target);
  };
  markReachable(resolve(root, "src/main.tsx"));
  for (const file of [...files.keys()]) if (!reachable.has(file)) files.delete(file);
  const importers = new Map<string, Set<string>>();
  const dynamicTargets = new Set<string>();
  for (const [file, info] of files) {
    for (const target of info.staticTargets) {
      let set = importers.get(target);
      if (!set) importers.set(target, (set = new Set()));
      set.add(file);
    }
    for (const target of info.dynamicTargets) dynamicTargets.add(target);
  }
  const loadsPage = new Set<string>();
  const markLoadsPage = (file: string): void => {
    if (loadsPage.has(file)) return;
    loadsPage.add(file);
    for (const importer of importers.get(file) ?? []) markLoadsPage(importer);
  };
  for (const [file, info] of files) if (info.staticTargets.includes(page)) markLoadsPage(file);
  const safeFiles = new Set(loadsPage);
  let changed = true;
  while (changed) {
    changed = false;
    for (const file of files.keys()) {
      if (safeFiles.has(file) || pageClosure.has(file) || dynamicTargets.has(file)) continue;
      const itsImporters = importers.get(file);
      if (!itsImporters || itsImporters.size === 0) continue;
      if ([...itsImporters].every((importer) => safeFiles.has(importer))) {
        safeFiles.add(file);
        changed = true;
      }
    }
  }
  const safe = new Set([...safeFiles].map(rel));
  const reachableRel = new Set([...reachable].map(rel));
  return { root, page, pageClosure, firstPath, shared, safe, reachable: reachableRel };
}

/** The side-effect page.tsx import to prepend to `code`, or null when the file is inside the closure, already
    imports page.tsx, or imports none of the shared Kit modules (and when it is not a source module under src/). */
export function kitPageImportFor(closure: KitPageClosure, file: string, code: string): string | null {
  const clean = file.split("?")[0]!;
  if (!clean.startsWith(resolve(closure.root, "src")) || !/\.(tsx?|m?js)$/.test(clean)) return null;
  const relFile = relative(closure.root, clean).replace(/\\/g, "/");
  if (!closure.reachable.has(relFile) || closure.pageClosure.has(clean) || closure.safe.has(relFile)) return null;
  let importsPage = false;
  let importsShared = false;
  for (const match of code.matchAll(STATIC_IMPORT)) {
    const spec = match[1];
    if (!spec) continue;
    const target = resolveStaticImport(clean, spec);
    if (!target) continue;
    if (target === closure.page) importsPage = true;
    if (closure.shared.has(relative(closure.root, target).replace(/\\/g, "/"))) importsShared = true;
  }
  if (!importsShared || importsPage) return null;
  const spec = relative(dirname(clean), closure.page).replace(/\\/g, "/");
  return spec.startsWith(".") ? spec : `./${spec}`;
}
