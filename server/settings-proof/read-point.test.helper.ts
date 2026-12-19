// What the read-point tests (rule R3, server/settings-proof/read-point-*.test.ts) share: the hand edit that leaves a
// file's stat as it was, the ordered pairs of a setting's values, and the product's modules with their imports for
// the owner scans. Test-side only.
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { dirname, join, normalize, relative } from "node:path";
import { importsOf } from "./imports.test.helper";

/** A whole second, so a time set on a file reads back exactly. */
export const STILL = 1_700_000_000;

/** Every ordered pair of different values. */
export const pairs = <T>(vs: readonly T[]): (readonly [T, T])[] =>
  vs.flatMap((a) => vs.filter((b) => JSON.stringify(a) !== JSON.stringify(b)).map((b) => [a, b] as const));

/** A dotted path set in a copy of a document. */
export function setAt(doc: Record<string, unknown>, key: string, v: unknown): Record<string, unknown> {
  const out = structuredClone(doc);
  const parts = key.split(".");
  let at = out;
  for (const p of parts.slice(0, -1)) at = (at[p] ??= {}) as Record<string, unknown>;
  at[parts.at(-1)!] = v;
  return out;
}

const stamp = (file: string) => {
  const s = statSync(file);
  return { mtimeMs: s.mtimeMs, size: s.size, ino: s.ino };
};

/** Set the file's time to STILL: call it after the second save, so the hand edit that follows keeps the same time. */
export const still = (file: string): void => utimesSync(file, STILL, STILL);

/**
 * By hand: the file rewritten in place as compact JSON padded with spaces to its byte length, its time set back, so
 * that nothing a stat shows changes: the same inode, the same size and the same time. A reader that caches on the
 * file's time, size or inode misses it. The owners write indented JSON, so the compact text has room to spare.
 */
export function handEdit(file: string, edit: (doc: Record<string, unknown>) => Record<string, unknown>): void {
  const before = stamp(file);
  const text = JSON.stringify(edit(JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>));
  assert.ok(text.length <= before.size, `the hand edit fits the file's ${before.size} bytes: ${text}`);
  writeFileSync(file, text.padEnd(before.size, " "));
  utimesSync(file, STILL, STILL);
  assert.deepEqual(stamp(file), before, "the hand edit leaves the file's time, size and inode as they were");
}

const ROOT = join(import.meta.dirname, "..", "..");

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (name === "node_modules" || name.startsWith(".")) return [];
    return statSync(p).isDirectory() ? files(p) : /\.tsx?$/.test(name) && !/\.test\.|test\.helper|\.fixture\./.test(name) ? [p] : [];
  });
}

export interface Source {
  path: string;
  text: string;
  /** Each import or re-export: the repo path it names (no extension; a package's as written) and the names it takes. */
  found: { from: string; names: string[] }[];
}

/** Every product module (server, src, shared, pi-config's extensions) with its imports, in every form. */
export function productSources(): Source[] {
  return ["server", "src", "shared", "pi-config/extensions"]
    .flatMap((d) => files(join(ROOT, d)))
    .map((p) => {
      const path = relative(ROOT, p);
      const text = readFileSync(p, "utf8");
      const from = (spec: string) => (spec.startsWith(".") ? normalize(join(dirname(path), spec)) : spec).replace(/\.tsx?$/, "");
      return { path, text, found: importsOf(text).map((i) => ({ from: from(i.spec), names: i.names })) };
    });
}

/** The modules that import any of `names` from `module` (or the whole module: a namespace, a bare or dynamic import). */
export const importersOf = (sources: Source[], module: string, names: readonly string[]): string[] =>
  sources.filter((f) => f.found.some((i) => i.from === module && i.names.some((n) => n === "*" || names.includes(n)))).map((f) => f.path).sort();

/**
 * Each name a module other than the owner takes from the owner's module beyond what it may: the read point, what
 * every module may (rules over a value given, defaults, types) and what this module may (with why, kept by the test).
 */
export function reachBeyond(sources: Source[], owner: string, allowed: { readPoint: readonly string[]; any: readonly string[]; per: Record<string, { names: string[] }> }): string[] {
  const module = owner.replace(/\.ts$/, "");
  return sources
    .filter((f) => f.path !== owner)
    .flatMap((f) =>
      f.found
        .filter((i) => i.from === module)
        .flatMap((i) => i.names.filter((n) => !allowed.readPoint.includes(n) && !allowed.any.includes(n) && !allowed.per[f.path]?.names.includes(n)).map((n) => `${f.path}: ${n}`)),
    );
}
