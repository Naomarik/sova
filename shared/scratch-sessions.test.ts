// The modes a new scratch session starts with (§app.session-list/scratch): normal, with align and spec off; every other
// minor mode as the default or profile left it.
import assert from "node:assert/strict";
import { test } from "node:test";
import { SCRATCH_MINORS_OFF, scratchModePatch } from "./scratch-sessions";

test("scratchModePatch: Delegate (or any other major mode) goes to normal; only align and spec go off", () => {
  assert.deepEqual([...SCRATCH_MINORS_OFF], ["align", "spec"]);
  assert.deepEqual(scratchModePatch({ mode: "delegate", minorModes: ["vis", "align", "spec"] }), { mode: "normal", minorModes: ["vis"] });
  assert.deepEqual(scratchModePatch({ mode: "delegate", minorModes: [] }), { mode: "normal" }, "no minors to drop: the minors untouched");
  assert.deepEqual(scratchModePatch({ mode: "create", minorModes: ["spec"] }), { mode: "normal", minorModes: [] });
  assert.deepEqual(scratchModePatch({ mode: "normal", minorModes: ["align"] }), { minorModes: [] });
  assert.deepEqual(scratchModePatch({ mode: "normal", minorModes: ["memory", "spec", "vis"] }), { minorModes: ["memory", "vis"] }, "order kept, memory and vis stay");
});

test("scratchModePatch: already normal with neither align nor spec is an empty patch (the caller still pins it)", () => {
  assert.deepEqual(scratchModePatch({ mode: "normal", minorModes: [] }), {});
  assert.deepEqual(scratchModePatch({ mode: "normal", minorModes: ["vis", "memory"] }), {});
});

test("scratchModePatch never shares the caller's array", () => {
  const minorModes = ["vis", "align"];
  const p = scratchModePatch({ mode: "normal", minorModes });
  p.minorModes!.push("x");
  assert.deepEqual(minorModes, ["vis", "align"]);
});
