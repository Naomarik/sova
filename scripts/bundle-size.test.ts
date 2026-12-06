// Run: pnpm test -- scripts/bundle-size.test.ts
// The size guard's measurement: the first-load set is index.html's own scripts and stylesheet
// plus the build manifest's statically imported chunks, and a lazy chunk in `chunks` alone stays
// out of it. Gzipped, the set is what the guard compares with its limit.
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { FIRST_LOAD_LIMIT, firstLoadFiles, measureFirstLoad } from "./bundle-size.ts";

function fixture() {
  const dist = mkdtempSync(join(tmpdir(), "sova-bundle-size-"));
  mkdirSync(join(dist, "assets"));
  writeFileSync(
    join(dist, "index.html"),
    '<script type="module" crossorigin src="/assets/entry.js"></script><link rel="stylesheet" crossorigin href="/assets/entry.css">',
  );
  writeFileSync(
    join(dist, "assets", "sova-chunks.json"),
    JSON.stringify({
      first: ["/assets/entry.js", "/assets/vendor.js", "/assets/entry.css"],
      chunks: ["/assets/entry.js", "/assets/vendor.js", "/assets/entry.css", "/assets/lazy-screen.js"],
    }),
  );
  for (const file of ["entry.js", "vendor.js", "entry.css", "lazy-screen.js"]) writeFileSync(join(dist, "assets", file), `/* ${file} */\n`.repeat(file === "lazy-screen.js" ? 500 : 20));
  return dist;
}

test("the first load is the entry, what it statically imports, and index.html's stylesheet", () => {
  const files = firstLoadFiles(fixture());
  assert.deepEqual(files, ["/assets/entry.css", "/assets/entry.js", "/assets/vendor.js"]);
});

test("a chunk only listed in the build's whole chunk list is not first load", () => {
  assert.ok(!firstLoadFiles(fixture()).includes("/assets/lazy-screen.js"));
});

test("the measurement sums raw and gzipped bytes of exactly that set", () => {
  const load = measureFirstLoad(fixture());
  assert.equal(load.files.length, 3);
  assert.equal(load.raw, load.files.reduce((n, f) => n + f.raw, 0));
  assert.equal(load.gzip, load.files.reduce((n, f) => n + f.gzip, 0));
  assert.ok(load.gzip > 0 && load.gzip < load.raw);
});

test("the guard has a positive limit set from the measured first load", () => {
  assert.ok(FIRST_LOAD_LIMIT > 0);
});

test("a named first-load file that is missing fails rather than measuring less", () => {
  const dist = fixture();
  writeFileSync(join(dist, "assets", "sova-chunks.json"), JSON.stringify({ first: ["/assets/missing.js"] }));
  assert.throws(() => measureFirstLoad(dist), /ENOENT|no such file/i);
});
