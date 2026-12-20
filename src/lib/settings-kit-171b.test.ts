// Run: pnpm test -- src/lib/settings-kit-171b.test.ts
// Item 171b: every fold summary (plain or exclusive, section or group) is at least the 44 px phone tap target in the
// kit's own fold stylesheet next to the fold module (src/components/form/fold-view.css, loaded by fold-view.tsx), inside
// a @media (max-width: 767px) block, its content kept centred — so every screen with folds gets it, and the shared JS
// carries none of it.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const css = () => readFileSync(new URL("../components/form/fold-view.css", import.meta.url), "utf8");
const foldSource = () => readFileSync(new URL("../components/form/fold-view.tsx", import.meta.url), "utf8");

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

/** The rules inside @media (max-width: 767px) blocks (every breakpoint up to 767px: 767, 766 ... the phone widths). */
function phoneRules(text: string): { selectors: string[]; decls: Record<string, string> }[] {
  const clean = text.replace(/\/\*[\s\S]*?\*\//g, "");
  const out: { selectors: string[]; decls: Record<string, string> }[] = [];
  for (const m of clean.matchAll(/@media[^{]*\(\s*max-width\s*:\s*(\d+)px\s*\)[^{]*\{/g)) {
    if (Number(m[1]) > 767) continue;
    // Balance braces to the block's end.
    let depth = 1;
    let i = m.index! + m[0].length;
    const start = i;
    for (; i < clean.length && depth > 0; i++) {
      if (clean[i] === "{") depth++;
      else if (clean[i] === "}") depth--;
    }
    out.push(...rulesOf(clean.slice(start, i - 1)));
  }
  return out;
}

test("item 171b: the kit's fold stylesheet gives every fold summary (.fold-summary and .group-fold) the 44 px phone tap target at 767px and below, content centred, and fold-view loads it", () => {
  const rules = phoneRules(css());
  const token = /--tap-min:\s*44px;/.exec(readFileSync(new URL("../design/tokens.css", import.meta.url), "utf8"));
  assert.ok(token, "var(--tap-min) is a 44px token");
  const summary = rules.find((r) => r.decls["min-height"] === "var(--tap-min)" && r.selectors.some((s) => s.endsWith(".fold-summary")) && r.selectors.some((s) => s.includes(".group-fold")));
  assert.ok(summary, "a @media (max-width: 767px) rule gives .fold-summary and .group-fold min-height: var(--tap-min) (rules: " + JSON.stringify(rules) + ")");
  assert.ok(summary!.selectors.every((s) => s.startsWith(".settings-modal ")), "scoped under the Settings modal");
  assert.equal(summary!.decls["align-items"], "center", "the summary's content stays centred");
  assert.match(foldSource(), /import "\.\/fold-view\.css";/, "fold-view.tsx loads fold-view.css (every screen with folds gets it)");
});
