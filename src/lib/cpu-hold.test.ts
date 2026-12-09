// The agents' CPU hold's words (src/lib/cpu-hold.ts): the one standing line the Merge Queue's checking row and the
// Resource monitor show while a check runs under the ceiling. The number is the server's, exactly as placed — never
// rounded, so 0.75 of a core can't read as 1.
import assert from "node:assert/strict";
import { test } from "node:test";
import { holdLine } from "./cpu-hold";

test("the hold's line names the cores the agents keep, exactly as the hold placed them", () => {
  assert.equal(holdLine({ cores: 21 }), "Agents may use at most 21 cores while this runs.");
  assert.equal(holdLine({ cores: 7.5 }), "Agents may use at most 7.5 cores while this runs.");
  assert.equal(holdLine({ cores: 1 }), "Agents may use at most 1 core while this runs.");
  assert.equal(holdLine({ cores: 0.75 }), "Agents may use at most 0.75 cores while this runs.");
});
