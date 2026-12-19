// Rule R1 over rebuilt screens: each screen whose page has sections and whose forms exist has its parity render test
// (src/lib/settings-kit-r1-<screen>.test.ts, one call to r1Render in src/lib/settings-kit/r1.ts), and no stale test
// names a screen without them. A screen gains its page's items before its forms; the render test renders the page
// over the screen's forms, so a screen with no forms yet is not rebuilt for R1.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { SCREENS } from "../../shared/settings/declare";
import { FORMS } from "./settings-forms/index";
import { PAGES } from "./settings-pages/index";

/** Screens with an R1 render test, by the file that calls r1Render. */
function renderedScreens(): Map<string, string> {
  const out = new Map<string, string>();
  for (const file of readdirSync(import.meta.dirname).filter((f) => /^settings-kit-r1-.*\.test\.ts$/.test(f))) {
    const text = readFileSync(join(import.meta.dirname, file), "utf8");
    for (const m of text.matchAll(/r1Render\(\s*["']([a-z-]+)["']/g)) {
      const screen = m[1]!;
      assert.equal(file, `settings-kit-r1-${screen}.test.ts`, `${file} calls r1Render for another screen (${screen})`);
      assert.ok(!out.has(screen), `${screen} has more than one R1 render test (${out.get(screen)}, ${file})`);
      out.set(screen, file);
    }
  }
  return out;
}

test("every rebuilt screen (a page with sections and its forms) has its R1 render test", () => {
  const rebuilt = SCREENS.filter((s) => PAGES[s].sections.length > 0 && FORMS[s].length > 0);
  const covered = renderedScreens();
  const missing = rebuilt.filter((s) => !covered.has(s)).map((s) => `${s} (src/lib/settings-kit-r1-${s}.test.ts)`);
  assert.deepEqual(missing, [], `screens with a page and forms but no R1 render test: ${missing.join(", ")}`);
  const stale = [...covered.keys()].filter((s) => !rebuilt.includes(s as never));
  assert.deepEqual(stale, [], `R1 render tests for screens with no page or forms: ${stale.join(", ")}`);
});
