// Run: pnpm test -- server/settings-raw-readers.test.ts
// Each declared store (shared/settings/stores.ts) is opened by its owner: the one module that reads and writes its file.
// A second module that names the same file reads its own copy, the bug behind Settings saved and then ignored on one path
// (a mode file read beside the default profile's, a chat's mode read instead of the Overseer's saved switch). This scans
// product code (server/, src/, shared/, pi-config/; tests left out, and the declarations in shared/settings/, which open
// nothing) for each store's file name outside its owner, comments left out, and counts the hits per store and file. Two
// more modules may name a store's file, each by what the store declares: a mirror store's writer (`mirror.by`), and, for a
// store that declares `sync`, the mesh's list of the documents it carries (SYNC_LIST), which names each synced file.
//
// The counts are a generated snapshot, server/settings-raw-readers-baseline.test.json, with no reasons and no hand
// classification: many hits are only the same name (settings.json, models.json, auth.json are also pi's). It only
// shrinks. A new hit, or more of one, fails here: read the value through its owner. A file that now has fewer than the
// snapshot says fails too, until the snapshot is lowered with
// WRITE_RAW_READERS_SNAPSHOT=1 pnpm test -- server/settings-raw-readers.test.ts, which never raises a count.
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { test } from "node:test";
import { STORES, STORE_IDS } from "../shared/settings";

const ROOT = join(import.meta.dirname, "..");
const BASELINE = join(import.meta.dirname, "settings-raw-readers-baseline.test.json");
const PRODUCT = ["server", "src", "shared", "pi-config"];
/** The mesh's list of the documents it carries (server/sync/docs.ts): it names the file of every store that declares `sync`. */
const SYNC_LIST = "server/sync/docs.ts";
const SKIP_DIRS = new Set(["node_modules", "dist", "build", ".cache", "testing"]);

function files(dir: string): string[] {
  if (!existsSync(join(ROOT, dir))) return [];
  return readdirSync(join(ROOT, dir), { withFileTypes: true }).flatMap((e) => {
    const p = `${dir}/${e.name}`;
    if (e.isDirectory()) return SKIP_DIRS.has(e.name) ? [] : files(p);
    return /\.(tsx?|mjs)$/.test(e.name) && !/\.test(\.helper)?\.(tsx?|mjs)$/.test(e.name) ? [p] : [];
  });
}

/** A store's file name as code names it: the last part of its path, when that part has no slot (`<row key>.json` has). */
const nameOf = (file: string): string | null => {
  if (file.startsWith("browser:")) return null;
  const last = file.slice(file.lastIndexOf("/") + 1);
  return last.includes("<") ? null : last;
};
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** The text without its comments: whole comment lines, and a `// …` after code. */
const code = (text: string): string =>
  text
    .split("\n")
    .filter((l) => !/^\s*(\/\/|\/\*|\*)/.test(l))
    .map((l) => l.replace(/\s\/\/\s.*$/, ""))
    .join("\n");

type Counts = Record<string, Record<string, number>>;

/** Per store, the product files outside its owner that name its file, and how often. */
function scan(): Counts {
  const all = PRODUCT.flatMap(files).filter((f) => !f.startsWith("shared/settings/")).map((f) => [f, code(readFileSync(join(ROOT, f), "utf8"))] as const);
  const out: Counts = {};
  for (const id of STORE_IDS) {
    const store = STORES[id];
    const name = nameOf(store.file);
    if (!name) continue;
    const owners = new Set([store.owner, ...(store.mirror ? [store.mirror.by] : []), ...(store.sync ? [SYNC_LIST] : [])]);
    const re = new RegExp(`(?<![\\w.-])${escape(name)}(?![\\w-])`, "g");
    for (const [f, text] of all) {
      if (owners.has(f)) continue;
      const n = text.match(re)?.length ?? 0;
      if (n) (out[id] ??= {})[f] = n;
    }
  }
  return out;
}

const flat = (c: Counts): [string, number][] => Object.entries(c).flatMap(([s, fs]) => Object.entries(fs).map(([f, n]) => [`${s} ${f}`, n] as [string, number]));

test("no product module names a declared store's file outside its owner beyond the shrinking snapshot", () => {
  const now = scan();
  if (process.env.WRITE_RAW_READERS_SNAPSHOT && !existsSync(BASELINE)) writeFileSync(BASELINE, `${JSON.stringify(now, null, 2)}\n`);
  const baseline = JSON.parse(readFileSync(BASELINE, "utf8")) as Counts;
  const was = new Map(flat(baseline));
  const grown = flat(now).filter(([k, n]) => n > (was.get(k) ?? 0));
  assert.deepEqual(grown, [], "these modules name a declared store's file outside its owner (shared/settings/stores.ts `owner`), more often than the snapshot allows: read the value through its owner instead");
  if (process.env.WRITE_RAW_READERS_SNAPSHOT) {
    const lowered: Counts = {};
    for (const [s, fs] of Object.entries(baseline).sort(([a], [b]) => a.localeCompare(b)))
      for (const f of Object.keys(fs).sort()) if (now[s]?.[f]) (lowered[s] ??= {})[f] = Math.min(fs[f]!, now[s][f]);
    writeFileSync(BASELINE, `${JSON.stringify(lowered, null, 2)}\n`);
  }
  const shrunk = flat(baseline).filter(([k, n]) => (new Map(flat(now)).get(k) ?? 0) < n);
  assert.deepEqual(shrunk, [], `${relative(ROOT, BASELINE)} counts names these files no longer have: lower it (WRITE_RAW_READERS_SNAPSHOT=1)`);
});
