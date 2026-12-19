// What Settings knows of which declarations are shown and available: each declaration's own condition read
// against the facts the server answered, a fact not known reading as not holding; and the facts the find box reads
// are exactly the ones the declarations' conditions name, a secret declaration's included.
import assert from "node:assert/strict";
import { test } from "node:test";
import { declOf, settingsList } from "../../../shared/settings/index";
import { FACT_READ_MS, FACT_READERS, readSettingsFacts } from "./find-facts";
import { conditionsNamed, settingsWorld } from "./find-world";

test("the conditions the declarations name: Team briefing's switch, Public links' route, this computer's CPU limit, and a Jev key not from the environment (a secret's)", () => {
  assert.deepEqual(conditionsNamed(), { values: ["experimental.team-briefing", "public-links.route"], holds: ["agent-cpu", "jev-key-not-from-env"] });
});

// The rule over every declaration, secret ones included, read here rather than through conditionsNamed: a condition no
// reader answers stays unknown forever, so what it guards is never shown or always says why not (a section link to
// Decisions' key once always said the key came from the environment).
test("every visibleWhen and available any declaration names has a reader, and no reader answers a condition none names", () => {
  const decls = settingsList();
  const values = [...new Set(decls.flatMap((d) => (d.visibleWhen ? [d.visibleWhen.setting] : [])))].sort();
  const holds = [...new Set(decls.flatMap((d) => (d.available ? [d.available.when] : [])))].sort();
  assert.deepEqual({ values: Object.keys(FACT_READERS.values).sort(), holds: Object.keys(FACT_READERS.holds).sort() }, { values, holds });
  assert.deepEqual(conditionsNamed(), { values, holds });
});

test("a declaration is shown while its condition's setting has the value it names, and available while its fact holds", () => {
  const brief = "experimental.briefing-mode";
  const cpu = "general.agent-cpu";
  const plain = "experimental.team-briefing";
  const cpuWhy = declOf(cpu)!.available!.because;
  const at = (values: Record<string, unknown>, holds: Record<string, boolean>) => settingsWorld({ values, holds });
  // Nothing known: the guarded ones are left out, the plain one is always in.
  const none = at({}, {});
  assert.deepEqual([none.visibility(brief), none.visibility(cpu), none.visibility(plain)], [
    { shown: false, available: true },
    { shown: true, available: false },
    { shown: true, available: true },
  ]);
  assert.deepEqual([none.world.shown(brief), none.world.unavailable(cpu), none.world.unavailable(plain)], [false, cpuWhy, null]);
  // A hidden one says why in its declaration's own words; one with no condition has nothing to say.
  assert.deepEqual([none.world.hiddenBecause(brief), none.world.hiddenBecause(plain)], ["Turn on Team briefing first.", undefined]);
  // The facts say Team briefing is on and the CPU can be limited.
  const on = at({ "experimental.team-briefing": true }, { "agent-cpu": true });
  assert.deepEqual([on.visibility(brief), on.visibility(cpu)], [{ shown: true, available: true }, { shown: true, available: true }]);
  // The other way: Team briefing off, the CPU can't be limited.
  const off = at({ "experimental.team-briefing": false }, { "agent-cpu": false });
  assert.deepEqual([off.visibility(brief), off.visibility(cpu)], [{ shown: false, available: true }, { shown: true, available: false }]);
});

test("a fact whose read fails stays unknown; the others are kept", async () => {
  const facts = await readSettingsFacts({
    values: { a: async () => 1, b: async () => Promise.reject(new Error("down")) },
    holds: { c: async () => true, d: async () => Promise.reject(new Error("down")) },
  });
  assert.deepEqual(facts, { values: { a: 1 }, holds: { c: true } });
});

test("a fact whose read hangs counts as unknown after its time, and the others are kept: the read never waits on it", async () => {
  assert.equal(FACT_READ_MS, 2000, "two seconds per read");
  const hung = () => new Promise<never>(() => {});
  const started = Date.now();
  const facts = await readSettingsFacts({ values: { a: async () => 1, b: hung }, holds: { c: async () => true, d: hung } }, 50);
  assert.deepEqual(facts, { values: { a: 1 }, holds: { c: true } });
  assert.ok(Date.now() - started < 1000, "settled at the timeout, not later");
});
