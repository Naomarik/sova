// Rule R1 over rebuilt screens: a screen is rebuilt when its page draws at least one item (a row, fact, button, group,
// reset, view or editor), an editor whose settings are all in FORM_TO_COME (next to FORMS) not counting while its
// form is to come. Each rebuilt screen has its parity render test (src/lib/settings-kit-r1-<screen>.test.ts, one call
// to r1Render in src/lib/settings-kit/r1.test.helper.ts), and no stale test names a screen that draws nothing. No hand-kept list.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { test } from "node:test";
import type { Page, PageItem } from "../../shared/settings-kit";
import { SCREENS, type Screen } from "../../shared/settings/declare";
import { FORMS } from "./settings-forms/index";
import { rebuiltScreens } from "./settings-kit/rebuilt.test.helper";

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

/** Every product component under src/components (no test, no helper). */
function componentFiles(dir = resolve(import.meta.dirname, "../components")): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name);
    if (e.isDirectory()) return componentFiles(p);
    return /\.(?:[cm]?[jt]sx?)$/.test(e.name) && !/\.test\./.test(e.name) ? [p] : [];
  });
}

/** The names a component exports as a binding (`export const|let|var|function|class`, `export { ... }`), code only. */
function exportedNames(code: string): string[] {
  const out: string[] = [];
  for (const m of code.matchAll(/\bexport\s+(?:const|let|var|function|class)\s+([A-Za-z_$][\w$]*)/g)) out.push(m[1]!);
  for (const m of code.matchAll(/\bexport\s*\{([^}]*)\}/g)) {
    for (const part of m[1]!.split(",")) {
      const spec = part.trim().replace(/^type\s+/, "");
      if (!spec) continue;
      const as = /\bas\s+([A-Za-z_$][\w$]*)$/.exec(spec);
      out.push(as ? as[1]! : spec);
    }
  }
  return out;
}

test("no screen component exports R1 named states: they live in a test helper beside it, never in the screen's chunk", () => {
  // A component that exports a `*STATES` binding (R1's named states: shows/enter maps) or names the R1States type
  // ships its R1 fixtures in the app chunk. A screen's R1 named states belong in a test-side helper beside the
  // component (R1Parts.helper, or a helper named as R1Parts.component), which only tests load.
  const root = resolve(import.meta.dirname, "../..");
  const bad: string[] = [];
  for (const file of componentFiles()) {
    const code = readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
    const where = relative(root, file);
    if (/\bR1States\b/.test(code)) bad.push(`${where}: names R1States`);
    for (const name of exportedNames(code)) if (/^[A-Za-z_$][\w$]*STATES$/.test(name)) bad.push(`${where}: exports ${name}`);
  }
  assert.deepEqual(bad, [], "screen components exporting R1 named states: move them to a test helper beside the component (e.g. <Screen>.r1.test.helper.tsx) named in R1Parts.helper");
  // Not vacuous: the scan sees the screens' components, and would see a states export added to one.
  assert.ok(componentFiles().some((f) => f.endsWith("AlignmentSettings.tsx")), "the component scan found no screen component");
  assert.ok(exportedNames("export const X_STATES: R1States = {};").includes("X_STATES"));
  assert.ok(exportedNames("export { EXTENSIONS_STATES } from './x';").includes("EXTENSIONS_STATES"));
});
