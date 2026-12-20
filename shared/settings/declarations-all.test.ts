// Item 176: declare.ts's validation runs here, in tests, over EVERY declaration — the declaration modules
// (shared/settings/<screen>.ts) now build with the runtime-only builders in decl-runtime.ts, so no screen's chunk and
// not the Settings frame ships declare.ts's validation and constants. This list fails closed when a declaration module
// is missing from it: every screen in SCREENS must have its shared/settings/<screen>.ts file, no other declaration
// module may sit in the folder unvalidated, and the index must declare every screen.
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { test } from "node:test";
import * as declare from "./declare";
import { SCREENS } from "./declare";
import { DECLARED_SCREENS, SETTINGS, settingsList } from "./index";

/** The shared/settings modules that are not a screen's declaration module (types, builders, helpers, stores, joins). */
const AUX = new Set(["declare.ts", "decl-runtime.ts", "index.ts", "in-force.ts", "retired.ts", "stores.ts", "store-shapes.ts", "ways.ts"]);

test("item 176: declare.ts validates EVERY declaration, and fails closed when a declaration module is missing from the list", () => {
  const files = readdirSync(new URL("./", import.meta.url))
    .filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts") && !f.endsWith(".test.helper.ts"));
  const declarationModules = files.filter((f) => !AUX.has(f)).map((f) => f.replace(/\.ts$/, "")).sort();
  assert.deepEqual(declarationModules, [...SCREENS].sort(), "every screen has one shared/settings/<screen>.ts declaration module and no declaration module is missing from validation");
  assert.deepEqual([...DECLARED_SCREENS].sort(), [...SCREENS].sort(), "the index declares every screen (a screen module missing from the index fails closed)");

  const byScreen = new Map<string, Record<string, declare.Decl>>(SCREENS.map((s) => [s, {}]));
  for (const d of settingsList()) {
    const screen = d.id.slice(0, d.id.indexOf("."));
    const group = byScreen.get(screen);
    assert.ok(group, `${d.id} is declared on a screen in SCREENS`);
    // declare.ts's validating factory accepts the declaration and builds the same frozen object the runtime builder did.
    const again = declare.isSetting(d) ? declare.setting(d as never) : declare.isAction(d) ? declare.action(d as never) : declare.fact(d as never);
    assert.deepEqual(again, d, `${d.id}: declare.ts builds the same object as the runtime builder`);
    group[d.id] = d;
  }
  for (const screen of SCREENS) {
    const decls = byScreen.get(screen)!;
    assert.ok(Object.keys(decls).length > 0, `${screen} declares at least one setting, action or fact`);
    // declare.ts's screen() validation accepts the screen's declarations (key is its id and starts with the screen).
    assert.deepEqual(declare.screen(screen, decls as never), decls);
  }
  assert.equal(Object.keys(SETTINGS).length, settingsList().length, "SETTINGS holds every declaration the index lists");
});
