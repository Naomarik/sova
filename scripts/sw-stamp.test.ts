// Run: pnpm test -- scripts/sw-stamp.test.ts
// The stamp that makes the service worker follow the build: the served sw.js carries a digest of
// assets/sova-chunks.json, the list its install handler seeds, and its cache name carries the same
// digest. A release that renamed a chunk therefore serves different worker bytes: the browser
// installs it, install runs, and the new chunks are seeded. The repo's own public/sw.js keeps the
// placeholder and is valid JS read as it is.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import { SW_STAMP_PLACEHOLDER, buildStamp, stampWorker } from "./sw-stamp.ts";

const SOURCE = readFileSync(new URL("../public/sw.js", import.meta.url), "utf8");
const manifest = (chunks: string[]) => JSON.stringify({ first: chunks.slice(0, 1), chunks }, null, 2);
const ONE = manifest(["/assets/index-a1.js", "/assets/ProjectsView-b2.js"]);
const OTHER = manifest(["/assets/index-c3.js", "/assets/ProjectsView-d4.js"]);

/** The worker's own text run against a stub `self`, as the browser runs it; returns the cache it opens at install. */
function cacheNameOf(source: string): string {
  const handlers = new Map<string, (event: unknown) => void>();
  const opened: string[] = [];
  const cache = { match: async () => undefined, put: async () => {}, addAll: async () => {} };
  const self = {
    location: new URL("http://127.0.0.1:4810"),
    addEventListener: (type: string, fn: (event: unknown) => void) => handlers.set(type, fn),
    skipWaiting: async () => {},
    clients: { claim: async () => {} },
    registration: {},
  };
  const caches = {
    open: async (name: string) => {
      opened.push(name);
      return cache;
    },
    keys: async () => [...opened],
    delete: async () => true,
    match: async () => undefined,
  };
  runInNewContext(source, { self, caches, fetch: async () => new Response("", { status: 503 }), URL, Response });
  handlers.get("install")!({ waitUntil: () => {} });
  assert.equal(opened.length, 1, "install opens exactly one cache");
  return opened[0]!;
}

test("the repo's own worker is valid JS and holds the one placeholder the build replaces", () => {
  assert.equal(SOURCE.split(`"${SW_STAMP_PLACEHOLDER}"`).length, 2, "the placeholder appears exactly once");
  // Read as it is (a dev server, a plain read): it still runs, and opens the cache named for that file.
  assert.equal(cacheNameOf(SOURCE), `sova-v4-${SW_STAMP_PLACEHOLDER}`);
});

test("the stamped worker carries the manifest's digest, and its cache name carries it too", () => {
  const stamped = stampWorker(SOURCE, ONE);
  assert.ok(!stamped.includes(SW_STAMP_PLACEHOLDER), "no placeholder is left in the served worker");
  assert.ok(stamped.includes(`"${buildStamp(ONE)}"`), "the digest is in the worker's bytes");
  assert.equal(cacheNameOf(stamped), `sova-v4-${buildStamp(ONE)}`);
  assert.match(buildStamp(ONE), /^[0-9a-f]{12}$/);
});

test("a changed manifest changes the stamp and the cache, so the browser installs the worker again", () => {
  const a = stampWorker(SOURCE, ONE);
  const b = stampWorker(SOURCE, OTHER);
  assert.notEqual(buildStamp(ONE), buildStamp(OTHER));
  assert.notEqual(a, b);
  assert.notEqual(cacheNameOf(a), cacheNameOf(b));
});

test("the same manifest stamps the same worker: an unchanged build leaves the browser's copy alone", () => {
  assert.equal(stampWorker(SOURCE, ONE), stampWorker(SOURCE, manifest(["/assets/index-a1.js", "/assets/ProjectsView-b2.js"])));
});

test("a worker without exactly one placeholder is refused rather than served unstamped", () => {
  assert.throws(() => stampWorker("const CACHE = 'sova-v4';", ONE), /exactly once/);
  assert.throws(() => stampWorker(`const A = "${SW_STAMP_PLACEHOLDER}"; const B = "${SW_STAMP_PLACEHOLDER}";`, ONE), /exactly once/);
});
