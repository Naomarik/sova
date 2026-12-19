// The find box's index (src/lib/settings/find-index.ts) is the declarations' words, Kit's page text and what decides
// a section's state, nothing else: walking every import it runs at load (the walk settings-first-path uses), no
// screen's form or kit module rides in its chunk. On a screen branch a form is real code (rows, routes, the kit's
// http), so a path to settings-forms put each screen's form in the index and pushed it over its 48 KB limit
// (scripts/bundle-size.ts). The one kit module it may reach is settings-kit/section.ts: pure, type-only imports,
// the rule for a section's state that a link and a hit both follow.
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { walkImports } from "./import-walk.test.helper";
import { FORM_TO_COME as KIT_FORM_TO_COME } from "./lib/settings-forms/index";
import { FORM_TO_COME } from "./lib/settings/form-to-come";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const INDEX = resolve(ROOT, "src/lib/settings/find-index.ts");

/** Never in the index's chunk: a pattern over the module's path from the repo root. */
const NEVER: readonly [RegExp, string][] = [
  [/^src\/lib\/settings-forms\//, "a screen's form"],
  [/^src\/lib\/settings-kit\/(?!section\.ts$)/, "the settings kit beyond its section rule"],
  [/^src\/components\//, "a component"],
  [/^src\/lib\/settings-draft\.ts$/, "the Settings draft registry"],
  [/^src\/lib\/api\.ts$/, "the app's routes"],
];

test("the find index reaches no screen's form, no kit module but the section rule, no component and no route", () => {
  const { seen, found } = walkImports(ROOT, INDEX, NEVER);
  assert.deepEqual(found, []);
  // The walk reaches what the index is made of, so an empty answer isn't a walk that went nowhere.
  for (const m of ["src/lib/settings-pages/index.ts", "src/lib/settings/page-sections.ts", "src/lib/settings-kit/section.ts", "src/lib/settings/form-to-come.ts"]) {
    assert.ok(seen.includes(m), `${m} is in the index's walk`);
  }
});

test("the frame's list of editors still to come is Kit's, entry for entry", () => {
  assert.deepEqual(FORM_TO_COME, KIT_FORM_TO_COME);
});
