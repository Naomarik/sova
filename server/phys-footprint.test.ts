// Run: pnpm test server/phys-footprint.test.ts. The macOS footprint reading: where it sits in rusage_info_v2, and
// that no other host gets a reader (the real read is checked on a Mac, by hand).
import assert from "node:assert/strict";
import { test } from "node:test";
import { FOOTPRINT_WORD, footprintOf, footprintReader, RUSAGE_WORDS } from "./phys-footprint";

test("the footprint is word 9 of rusage_info_v2, after the resident size; none reads as null", () => {
  const words = new BigUint64Array(RUSAGE_WORDS);
  words[8] = 2n * 1024n ** 3n; // ri_resident_size
  assert.equal(footprintOf(words), null);
  words[FOOTPRINT_WORD] = 11n * 1024n ** 3n;
  assert.equal(footprintOf(words), 11 * 1024 ** 3);
});

test("off macOS there is no reader, and the ladder keeps RSS", () => {
  assert.equal(footprintReader(process.pid, "linux"), null);
  assert.equal(footprintReader(process.pid, "win32"), null);
});
