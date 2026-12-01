#!/usr/bin/env -S node --import tsx
// The first-load size guard: the whole request set a cold first paint needs, gzipped. It is the
// entry script, every chunk the entry statically imports (vendor chunks included), and every
// script/stylesheet index.html names. The build emits that set in assets/sova-chunks.json
// (vite.config.ts's sova-client-assets), so vendor splitting cannot hide bytes from the guard.
//
//   node --import tsx scripts/bundle-size.ts [dist]
//
// pnpm run build runs it after the app build; a first load over the limit fails the build.
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { gzipSync } from "node:zlib";

/** The measured first load on this branch (955,589 B gzipped) + 5%: 1,003,369 B. */
export const FIRST_LOAD_LIMIT = 1_003_369;

export interface FirstLoadEntry {
  file: string;
  raw: number;
  gzip: number;
}

export interface FirstLoad {
  files: FirstLoadEntry[];
  raw: number;
  gzip: number;
}

const ASSET = /^\/assets\/[^"]+\.(?:js|css)$/;

/** The first load's files, root-relative as index.html and the build manifest name them. */
export function firstLoadFiles(dist: string): string[] {
  const html = readFileSync(join(dist, "index.html"), "utf8");
  const files = new Set<string>();
  for (const match of html.matchAll(/<(?:script|link)\b[^>]*\b(?:src|href)="(\/assets\/[^"]+\.(?:js|css))"/g)) files.add(match[1]!);
  const manifest = join(dist, "assets", "sova-chunks.json");
  if (existsSync(manifest)) {
    const parsed = JSON.parse(readFileSync(manifest, "utf8")) as { first?: unknown };
    if (Array.isArray(parsed.first)) for (const file of parsed.first) if (typeof file === "string" && ASSET.test(file)) files.add(file);
  }
  return [...files].sort();
}

/** Raw and gzipped bytes of each file, and of the set. A named file that isn't there is an error. */
export function measureFirstLoad(dist: string): FirstLoad {
  const files = firstLoadFiles(dist).map((file) => {
    const path = join(dist, file.replace(/^\//, ""));
    const bytes = readFileSync(path);
    return { file, raw: bytes.length, gzip: gzipSync(bytes, { level: 9 }).length };
  });
  return { files, raw: files.reduce((sum, f) => sum + f.raw, 0), gzip: files.reduce((sum, f) => sum + f.gzip, 0) };
}

const kb = (n: number) => `${(n / 1024).toFixed(0)} KB`;

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const dist = resolve(process.argv[2] ?? join(import.meta.dirname, "..", "dist"));
  const load = measureFirstLoad(dist);
  console.log(`first load: ${load.files.length} files · ${kb(load.raw)} raw · ${kb(load.gzip)} gzipped`);
  for (const f of load.files) console.log(`  ${f.file} · ${kb(f.raw)} raw · ${kb(f.gzip)} gzipped`);
  if (load.gzip > FIRST_LOAD_LIMIT) {
    console.error(`bundle-size: the first load is ${kb(load.gzip)} gzipped, over the ${kb(FIRST_LOAD_LIMIT)} limit. Move the new code off the first path or raise the limit in scripts/bundle-size.ts with the reason.`);
    process.exit(1);
  }
}
