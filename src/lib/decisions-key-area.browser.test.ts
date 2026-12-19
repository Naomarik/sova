// Run: pnpm test -- src/lib/decisions-key-area.browser.test.ts (Solid's reactive build).
// Desk 3's lesson for Decisions' key area: the replacement box is per visit — leaving the screen (its root disposed)
// clears it, and a reopened screen starts without it. The Remove Key confirm is Kit's own confirm on the action
// binding (item 65), cleared by the visit's end.
import assert from "node:assert/strict";
import { test } from "node:test";
if (!import.meta.resolve("solid-js").endsWith("/dist/solid.js")) throw new Error("run with --conditions=browser (the *.browser.test.ts invocation)");
import { snapshotSource } from "./decisions-states.test.helper";
const solid = await import("solid-js");
const { createKeyAreaState, createDecisionScreenWiring } = await import("./decisions-screen");

test("the key area's replacement box resets when the screen is left", () => {
  const source = snapshotSource({}, []);
  let left!: ReturnType<typeof createKeyAreaState>;
  solid.createRoot((dispose) => {
    left = createKeyAreaState(source);
    left.setEditing(true);
    assert.equal(left.editing(), true);
    dispose();
  });
  assert.equal(left.editing(), false, "leaving the screen clears the replacement box");
  let next!: ReturnType<typeof createKeyAreaState>;
  solid.createRoot(() => {
    next = createKeyAreaState(source);
  });
  assert.equal(next.editing(), false, "a reopened screen starts with no replacement box");
});

test("the screen opens and closes its live wiring and gives the page both forms", () => {
  let opened = 0;
  let closed = 0;
  const forms = [{ name: "staged" }, { name: "key" }] as never;
  let wiring!: { forms: readonly unknown[] };
  const dispose = solid.createRoot((d) => {
    wiring = createDecisionScreenWiring({ forms, open: async () => void opened++, close: () => void closed++ });
    return d;
  });
  assert.equal(opened, 1, "the screen opens its live wiring on mount");
  assert.equal(wiring.forms.length, 2, "the page is given both forms (staged and key)");
  assert.equal(closed, 0, "nothing closes while the screen stays");
  dispose();
  assert.equal(closed, 1, "the screen closes its live wiring on leaving");
});
