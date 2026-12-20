// Run: pnpm test -- src/lib/settings-kit-154.test.ts
// Item 154: Kit CSS for every card grid's title (src/components/form/composite-grid.css, loaded by composite-grid.tsx):
// a long unbroken title wraps with overflow-wrap: anywhere, clamps to two lines, and stays clear of the selected
// card's check mark — exactly as Themes' interim in ThemesSettings.css, for every screen drawing CompositeGrid.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const css = () => readFileSync(new URL("../components/form/composite-grid.css", import.meta.url), "utf8");
const gridSource = () => readFileSync(new URL("../components/form/composite-grid.tsx", import.meta.url), "utf8");

function rulesOf(text: string): { selectors: string[]; decls: Record<string, string> }[] {
  const out: { selectors: string[]; decls: Record<string, string> }[] = [];
  const clean = text.replace(/\/\*[\s\S]*?\*\//g, "");
  for (const m of clean.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const decls: Record<string, string> = {};
    for (const d of m[2]!.split(";")) {
      const at = d.indexOf(":");
      if (at > 0) decls[d.slice(0, at).trim()] = d.slice(at + 1).trim();
    }
    out.push({ selectors: m[1]!.split(",").map((s) => s.trim().replace(/\s+/g, " ")).filter(Boolean), decls });
  }
  return out;
}

test("item 154: card grid titles wrap anywhere, clamp to two lines and clear the check mark, in the kit's own stylesheet every card grid loads", () => {
  const rules = rulesOf(css());
  const title = rules.find((r) => r.selectors.includes(".settings-modal .composite-grid-card .choice-title"));
  assert.ok(title, "the card grid's title rule (.settings-modal .composite-grid-card .choice-title) is in composite-grid.css");
  assert.equal(title!.decls["overflow-wrap"], "anywhere", "a long unbroken title wraps inside the card");
  assert.equal(title!.decls["display"], "-webkit-box");
  assert.equal(title!.decls["-webkit-box-orient"], "vertical");
  assert.equal(title!.decls["-webkit-line-clamp"], "2", "clamps to two lines");
  assert.equal(title!.decls["overflow"], "hidden");
  // The check mark sits at the card's top-right (Themes' .settings-theme-check: right 14px inside the card); the
  // title keeps the same space clear as today's card and Themes' interim.
  const tokens = readFileSync(new URL("../design/tokens.css", import.meta.url), "utf8");
  assert.match(tokens, /--space-5:\s*24px;/, "var(--space-5) is a 24px token");
  assert.equal(title!.decls["padding-right"], "var(--space-5)", "the title's right padding clears the check mark");
  // It applies to every card grid, not one screen: the selector names only the grid's classes, and the grid module
  // itself imports the stylesheet (so no screen drawing a grid can miss it).
  assert.ok(!title!.selectors.some((s) => /themes|settings-theme/.test(s)), "the rule isn't scoped to Themes' classes");
  assert.match(gridSource(), /import "\.\/composite-grid\.css";/, "composite-grid.tsx loads composite-grid.css");
});
