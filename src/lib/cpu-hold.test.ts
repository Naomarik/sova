// The agents' CPU hold's words (src/lib/cpu-hold.ts): the one standing line the Merge Queue's checking row and the
// Resource monitor show while a check runs under the ceiling.
import assert from "node:assert/strict";
import { test } from "node:test";
import { holdLine } from "./cpu-hold";

test("the hold's line names the cores the agents keep, digits and all", () => {
  assert.equal(holdLine({ cores: 21 }), "Agents may use at most 21 cores while this runs.");
  assert.equal(holdLine({ cores: 1 }), "Agents may use at most 1 core while this runs.");
  assert.equal(holdLine({ cores: 0.5 }), "Agents may use at most 1 core while this runs.", "a fraction rounds, never prints as 0.5");
});
