// Rule R1 over rebuilt screens: a screen is rebuilt when its page draws at least one item (a row, fact, button, group,
// reset, view or editor), an editor whose settings are all in FORM_TO_COME (next to FORMS) not counting while its
// form is to come. Each rebuilt screen has its parity render test (src/lib/settings-kit-r1-<screen>.test.ts, one call
// to r1Render in src/lib/settings-kit/r1.test.helper.ts), and no stale test names a screen that draws nothing. No hand-kept list.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import type { Page, PageItem } from "../../shared/settings-kit";
import { SCREENS, type Screen } from "../../shared/settings/declare";
import { FORMS, FORM_TO_COME } from "./settings-forms/index";
import { PAGES } from "./settings-pages/index";

/** Whether a page draws at least one item: a FORM_TO_COME editor doesn't count until its form comes. */
export function pageDrawsItem(page: Page<Screen>): boolean {
  const walk = (items: readonly PageItem<Screen>[]): boolean =>
    items.some((i) => {
      if ("group" in i) return i.items.length === 0 || walk(i.items);
      if ("editor" in i) return !i.settings.every((id) => Object.hasOwn(FORM_TO_COME, id));
      return true;
    });
  return page.sections.some((s) => walk(s.items));
}

/** The screens rebuilt: those whose page draws an item. */
const rebuiltScreens = (): Screen[] => SCREENS.filter((s) => pageDrawsItem(PAGES[s] as unknown as Page<Screen>));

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

test("every screen whose page draws an item has its R1 render test", () => {
  const screens = rebuiltScreens();
  const covered = renderedScreens();
  const missing = screens.filter((s) => !covered.has(s)).map((s) => `${s} (src/lib/settings-kit-r1-${s}.test.ts)`);
  assert.deepEqual(missing, [], `screens whose page draws an item but have no R1 render test: ${missing.join(", ")}`);
  const stale = [...covered.keys()].filter((s) => !screens.includes(s as Screen));
  assert.deepEqual(stale, [], `R1 render tests for screens whose page draws nothing: ${stale.join(", ")}`);
});

/** Screens with an R2 generated suite, by the file that calls r2Suite. */
function provenScreens(): Map<string, string> {
  const out = new Map<string, string>();
  for (const file of readdirSync(import.meta.dirname).filter((f) => /^settings-r2-.*\.test\.ts$/.test(f))) {
    const text = readFileSync(join(import.meta.dirname, file), "utf8");
    for (const m of text.matchAll(/r2Suite\(\s*["']([a-z-]+)["']/g)) {
      const screen = m[1]!;
      assert.equal(file, `settings-r2-${screen}.test.ts`, `${file} calls r2Suite for another screen (${screen})`);
      assert.ok(!out.has(screen), `${screen} has more than one R2 suite (${out.get(screen)}, ${file})`);
      out.set(screen, file);
    }
  }
  return out;
}

test("every screen with a kit form has its R2 generated suite, derived from its forms file", () => {
  const screens = SCREENS.filter((s) => FORMS[s].length > 0);
  const covered = provenScreens();
  const missing = screens.filter((s) => !covered.has(s)).map((s) => `${s} (src/lib/settings-r2-${s}.test.ts)`);
  assert.deepEqual(missing, [], `screens with a kit form but no R2 generated suite: ${missing.join(", ")}`);
  const stale = [...covered.keys()].filter((s) => !screens.includes(s as Screen));
  assert.deepEqual(stale, [], `R2 suites for screens with no kit form: ${stale.join(", ")}`);
});
