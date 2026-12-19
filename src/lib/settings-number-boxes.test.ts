import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

/**
 * Every number box in the Settings dialog keeps exactly what was typed (blank, half-typed, a
 * letter): it goes red and Save waits, it never snaps back or wipes (Settings QA decision q2).
 * A `type="number"` input can't: the browser hands back "" for "1e" or "-", and the form then
 * writes "" over the text on the screen. So a Settings box is a text box with inputmode numeric.
 * Only number boxes in forms that wait for Save Changes; General → Sessions in Recent is outside.
 */
const components = join(dirname(fileURLToPath(import.meta.url)), "..", "components");

/** SettingsDialog.tsx, everything under components/settings/ (the screens' chunk table among them), every component
    those import, statically or by import(), and every component those import in turn (General's sections through
    GeneralSettings.tsx). */
function settingsFiles(): string[] {
  const dialog = join(components, "SettingsDialog.tsx");
  const imported = (from: string) =>
    [...readFileSync(from, "utf8").matchAll(/(?:from |import\()"(\.\.?\/[\w/-]+)"/g)]
      .map((m) => resolve(dirname(from), `${m[1]}.tsx`))
      .filter((f) => f.startsWith(components) && existsSync(f));
  const roots = [dialog, ...readdirSync(join(components, "settings")).filter((f) => f.endsWith(".tsx")).map((f) => join(components, "settings", f))];
  const files = new Set(roots);
  for (const r of roots) {
    for (const f of imported(r)) {
      files.add(f);
      for (const g of imported(f)) files.add(g);
    }
  }
  return [...files];
}

test("no Settings tab uses a type=number box: each keeps the typed text", () => {
  const files = settingsFiles();
  assert.ok(files.some((f) => f.endsWith("OverseerSettings.tsx")) && files.some((f) => f.endsWith("BatonSettings.tsx")), "the scan reaches the tabs");
  const found = files.filter((f) => /type=["{]?"?number"/.test(readFileSync(f, "utf8"))).map((f) => f.slice(components.length + 1));
  assert.deepEqual(found, [], "use type=\"text\" inputmode=\"numeric\" and hold the text in the draft");
});
