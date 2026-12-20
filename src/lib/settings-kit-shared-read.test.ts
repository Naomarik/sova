// One live read per screen (src/components/form/shared-read.ts): the worker picker's rows share the live model list,
// so a screen with many worker rows makes one request, not one per row (the review desk's count before Profiles).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { onCleanup } from "solid-js";
import { sharedRead } from "../components/form/shared-read";

test("rows on one screen share one read; the last row to go disposes of it; the next screen reads afresh", () => {
  let reads = 0;
  let disposed = 0;
  const live = sharedRead(() => {
    reads++;
    onCleanup(() => void disposed++);
    return { n: reads };
  });
  const rows = [live.acquire(), live.acquire(), live.acquire(), live.acquire()];
  assert.equal(reads, 1, "four worker rows, one request");
  assert.ok(rows.every((r) => r === rows[0]), "each row reads the same list");
  live.release();
  live.release();
  live.release();
  assert.equal(disposed, 0, "held while a row still shows");
  live.release();
  assert.equal(disposed, 1, "the last row to go disposes of it");
  live.release();
  assert.equal(disposed, 1, "an extra release does nothing");
  live.acquire();
  assert.equal(reads, 2, "the next screen reads afresh");
});

test("the model row reads the live list only through the shared read", () => {
  const src = readFileSync(join(import.meta.dirname, "..", "components", "form", "model-worker-core.tsx"), "utf8");
  const calls = [...src.matchAll(/liveDelegateOptions\(\)/g)].length;
  assert.equal(calls, 1, "one call, inside sharedRead's maker");
  assert.match(src, /sharedRead\(\(\) => liveDelegateOptions\(\)\)/, "the whole ResourceReturn is shared, so the unchecked banner's retry can refetch the same read");
  assert.match(src, /liveOptions\.acquire\(\)/);
});
