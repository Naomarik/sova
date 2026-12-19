/**
 * Which screens are rebuilt on the kit, for the rule tests: a screen whose page draws at least one item (a row, fact,
 * button, group, reset, view or editor), an editor whose settings are all in FORM_TO_COME not counting while its form
 * is to come. Derived from the page and forms files alone; no list. And each rebuilt screen's component, as its R1
 * render test names it.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Page, PageItem } from "../../../shared/settings-kit";
import { SCREENS, type Screen } from "../../../shared/settings/declare";
import { FORM_TO_COME } from "../settings-forms/index";
import { PAGES } from "../settings-pages/index";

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
export const rebuiltScreens = (): Screen[] => SCREENS.filter((s) => pageDrawsItem(PAGES[s] as unknown as Page<Screen>));

/** A rebuilt screen's component file, as its R1 render test (src/lib/settings-kit-r1-<screen>.test.ts) names it, or null. */
export function screenComponent(screen: Screen): string | null {
  const lib = join(import.meta.dirname, "..");
  let src: string;
  try {
    src = readFileSync(join(lib, `settings-kit-r1-${screen}.test.ts`), "utf8");
  } catch {
    return null;
  }
  const m = /component:\s*new URL\(\s*["']([^"']+)["']\s*,\s*import\.meta\.url\s*\)/.exec(src);
  return m ? fileURLToPath(new URL(m[1]!, `file://${join(lib, "x.ts")}`)) : null;
}
