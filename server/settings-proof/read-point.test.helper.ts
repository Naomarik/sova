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

/** What the test's read answered just before the hand edit, with the file's stat as the edit then keeps it, and after. */
export interface HandEdited<R> {
  before: R;
  after: R;
}
/**
 * The edit: of a JSON file's document (a function), or of a text file's whole text (`{ text }`, for a store that keeps
 * one value as plain text, a secret's file).
 */
type Edit = ((doc: Record<string, unknown>) => Record<string, unknown>) | { text: (text: string) => string };

/** The rewrite: compact JSON (or the edited text) padded with spaces to the file's byte length, in place, its time set back to STILL. */
function rewrite(file: string, edit: Edit): void {
  const before = stamp(file);
  const old = readFileSync(file, "utf8");
  const text = typeof edit === "function" ? JSON.stringify(edit(JSON.parse(old) as Record<string, unknown>)) : edit.text(old);
  assert.ok(text.length <= before.size, `the hand edit fits the file's ${before.size} bytes`);
  writeFileSync(file, text.padEnd(before.size, " "));
  utimesSync(file, STILL, STILL);
  const after = stamp(file);
  assert.equal(after.size, before.size, "the hand edit keeps the file's size");
  assert.equal(after.mtimeMs, before.mtimeMs, "the hand edit keeps the file's mtime");
  assert.equal(after.ino, before.ino, "the hand edit keeps the file's inode");
}

/**
 * By hand, in the one order that tests a cache: the file's time set to STILL, then `read()` (so a cache keyed on the
 * file's stat now holds the stat the edit keeps), then the file rewritten in place, keeping its size, mtime and inode
 * (compact JSON padded to its byte length; the owners write indented JSON, so it has room), then `read()` again. A
 * reader that caches on the file's time, size or inode answers the old value after. A text file's edit pads the same
 * way, so its reader must take trailing spaces as nothing (a key's file is trimmed). The test asserts on what is
 * returned: `before` is the value the last save stored, `after` the value the edit wrote. A failure message names no
 * value of the file.
 */
export function handEdit<R>(file: string, edit: Edit, read: () => Promise<R>): Promise<HandEdited<R>>;
export function handEdit<R>(file: string, edit: Edit, read: () => R): HandEdited<R>;
export function handEdit<R>(file: string, edit: Edit, read: () => R | Promise<R>): HandEdited<R> | Promise<HandEdited<R>> {
  utimesSync(file, STILL, STILL);
  const before = read();
  if (before instanceof Promise)
    return before.then(async (b) => {
      rewrite(file, edit);
      return { before: b, after: await read() };
    });
  rewrite(file, edit);
  return { before, after: read() as R };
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
