// Run: pnpm test src/lib/profiles-role-rows.test.ts
// The rules behind Settings → Profiles' folded role rows: which rows hold something Save waits for (they open
// themselves), and what adding or removing a fallback stages for every kind of role.
import assert from "node:assert/strict";
import { test } from "node:test";
import { fallbackStage, type FallbackTarget } from "./profiles-fallback";
import { HELPER } from "./profiles-r1-fixtures.test.helper";
import { waitingRows, workerWords } from "./profiles-role-rows";
import type { Helpers } from "./profiles-settings";

const edited = (fn: (h: any) => void): Helpers => {
  const h = HELPER();
  fn(h);
  return h;
};

test("a row waits while its worker is unfinished, its fallback is its primary, or a team box is refused", () => {
  const cases: [string, (h: any) => void, string[], string[]][] = [
    ["nothing", () => undefined, [], []],
    ["no model", (h) => (h.delegate.planning.primary.model = ""), ["planning"], []],
    ["no effort", (h) => (h.reviewer.primary.effort = ""), ["reviewer"], []],
    ["an unfinished fallback", (h) => (h.teams.monitor.fallback = { backend: "pi", model: "", effort: "" }), ["monitor"], []],
    ["a fallback that is the primary", (h) => (h.specWriter.fallback = { ...h.specWriter.primary }), ["spec"], []],
    ["a refused number", (h) => (h.teams.monitor.contextPct = "1e"), ["monitor"], []],
    ["the handover's number, in the coordinator's row", (h) => (h.teams.handover.retireTimeoutMinutes = 0), ["coordinator"], []],
    ["a blank role name", (h) => (h.teams.coordinator.role = "  "), ["coordinator"], ["coordinator"]],
    ["two roles of one name", (h) => (h.teams.monitor.role = "coordinator"), ["monitor"], ["monitor"]],
    ["roles that are off", (h) => Object.assign(h, { teams: null, specWriter: null, reviewer: null }), [], []],
  ];
  for (const [what, fn, rows, instructions] of cases) assert.deepEqual(waitingRows(edited(fn)), { rows, instructions }, what);
});

test("a team role with no effort asks for one; a fallback equal to its primary says so", () => {
  const pick = { backend: "pi" as const, model: "zai/glm-5.3" };
  const options = { backends: [{ id: "pi", label: "pi", efforts: ["low"], models: [{ id: pick.model, name: "glm-5.3", efforts: ["low"] }] }] } as never;
  assert.equal(workerWords(pick, null, options, options, false).note?.text, "Choose an effort.");
  const whole = { ...pick, effort: "low" };
  assert.equal(workerWords(whole, null, options, options, false).note, null);
  assert.match(workerWords(whole, whole, options, options, false).note?.text ?? "", /^Same as the primary\./);
});

test("Add Fallback starts on the primary's backend with no model, and Remove Fallback clears it, for every kind of role", () => {
  const targets: [FallbackTarget, (h: any) => any][] = [
    [{ kind: "delegate", route: "planning" }, (h) => h.delegate.planning],
    [{ kind: "team", role: "coordinator" }, (h) => h.teams.coordinator],
    [{ kind: "team", role: "monitor" }, (h) => h.teams.monitor],
    [{ kind: "review", id: "spec" }, (h) => h.specWriter],
    [{ kind: "review", id: "reviewer" }, (h) => h.reviewer],
  ];
  for (const [target, at] of targets) {
    const added = fallbackStage({ library: { mine: HELPER() } }, "mine", target, "add");
    assert.deepEqual(at(added.library.mine).fallback, { backend: at(HELPER()).primary.backend, model: "", effort: "" });
    const removed = fallbackStage(added, "mine", target, "remove");
    assert.deepEqual(removed.library.mine, HELPER(), "the rest of the profile is as it was");
  }
});
