// Run: pnpm test -- src/lib/settings-kit-r1-cache.test.ts
// The SSR compile cache's invalidation (src/lib/settings-kit/r1.test.helper.ts): a changed row file recompiles on the next load,
// and a stale compiled copy is never used. Compiles two small scratch TSX files (not the kit), so it stays fast;
// first run in a fresh .cache compiles them once.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { compileSsr } from "./settings-kit/r1.test.helper";

const { renderToString } = await import("solid-js/web");

test("the SSR cache recompiles a changed row file between two loads; a stale copy is never used", async () => {
  const dir = mkdtempSync(join(tmpdir(), "sova-r1-cache-"));
  try {
    const row = join(dir, "row.tsx");
    const entry = join(dir, "entry.tsx");
    writeFileSync(entry, 'export * as row from "./row";\n');
    const source = (mark: string) => `export const Row = () => <p data-item="scratch#${mark}">${mark}</p>;\n`;

    writeFileSync(row, source("one"));
    const first = await import(pathToFileURL(compileSsr(entry)).href);
    const firstHtml = renderToString((() => first.row.Row({})) as never);
    assert.ok(firstHtml.includes('data-item="scratch#one"'), `first load shows its own mark: ${firstHtml}`);

    writeFileSync(row, source("two"));
    const second = await import(pathToFileURL(compileSsr(entry)).href);
    const secondHtml = renderToString((() => second.row.Row({})) as never);
    assert.ok(secondHtml.includes('data-item="scratch#two"'), `a changed row file recompiles; the stale copy was used: ${secondHtml}`);
    assert.ok(!secondHtml.includes("scratch#one"), secondHtml);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a relative import() a file never also imports statically is a lazy part: it is not compiled (one that couldn't compile is left out), and loading it gets the throwing stub", async () => {
  const dir = mkdtempSync(join(tmpdir(), "sova-r1-lazy-"));
  try {
    const lazy = join(dir, "lazy.tsx");
    const entry = join(dir, "entry.tsx");
    const statically = join(dir, "statically.tsx");
    // TSX that can't compile: a static import must still fail the compile; the lazy part is never compiled.
    writeFileSync(lazy, "export default () => <p>broken {{{ ;\n");
    writeFileSync(entry, 'export const Page = () => <p>fine</p>;\nexport const loadLazy = () => import("./lazy");\n');
    writeFileSync(statically, 'import Lazy from "./lazy";\nexport const Page = () => <Lazy />;\n');
    const out = await import(pathToFileURL(compileSsr(entry)).href);
    assert.ok(renderToString((() => out.Page({})) as never).includes("fine"), "the entry compiled with its lazy part left out");
    const mod = await out.loadLazy();
    assert.throws(() => mod.default(), /the page drew a part its file loads lazily/);
    assert.throws(() => compileSsr(statically), "a static import of the same file is compiled, and fails");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
