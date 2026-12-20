/**
 * Keeps the Settings kit's shared page code in one chunk (FR-3): form/page.tsx's static closure within
 * src/components/form/ and src/lib/settings-kit/ (minus modules already on the app's first-load static
 * closure) is the shared page code. Rollup's manualChunks cannot be used for this: assigning those modules as a
 * manual chunk makes Rollup absorb page.tsx's first-load dependencies (form/index, ui, api, auth, ...) into the
 * chunk, and onlyExplicitManualChunks makes the shared entry dependencies split out, changing the first load.
 *
 * Instead the Vite plugin below adds a side-effect import of page.tsx to any other src module that statically
 * imports one of the shared modules, so Rollup's normal chunking sees every such importer also needs page.tsx and
 * keeps the whole closure in one shared chunk without touching the first-load graph.
 */
import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";

const STATIC_IMPORT = /(?:^|[\n;])\s*(?:import|export)\s+(?!type\b)(?:[^;"']*?\sfrom\s+)?["']([^"']+)["']/g;
const EXTS = [".tsx", ".ts", ".mjs", ".js", "/index.tsx", "/index.ts", ""];

export interface KitPageClosure {
  root: string;
  page: string;
  pageClosure: Set<string>;
  firstPath: Set<string>;
  shared: Set<string>;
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
  const shared = new Set(
    [...pageClosure]
      .map(rel)
      .filter((r) => (r.startsWith("src/components/form/") || r.startsWith("src/lib/settings-kit/")) && !firstPath.has(r)),
  );
  return { root, page, pageClosure, firstPath, shared };
}

/** The side-effect page.tsx import to prepend to `code`, or null when the file is inside the closure, already
    imports page.tsx, or imports none of the shared Kit modules (and when it is not a source module under src/). */
export function kitPageImportFor(closure: KitPageClosure, file: string, code: string): string | null {
  const clean = file.split("?")[0]!;
  if (!clean.startsWith(resolve(closure.root, "src")) || !/\.(tsx?|m?js)$/.test(clean)) return null;
  if (closure.pageClosure.has(clean)) return null;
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
