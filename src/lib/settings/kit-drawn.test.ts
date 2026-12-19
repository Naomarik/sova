// KIT_DRAWN is the screens whose panel draws Kit's PageView over the screen's own page, read here from the source:
// each screen's entry in the dialog's screen-chunk table (components/settings/screens.tsx), the component files it
// imports, and whether one of those files, or a component file it imports in turn, renders <PageView and imports
// src/lib/settings-pages/<screen>. Both ways, so the set can neither lag a screen the kit now draws nor keep one drawn
// by hand again.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { SCREENS, type Screen } from "../../../shared/settings/declare";
import { KIT_DRAWN } from "./kit-drawn";

const TABLE = fileURLToPath(new URL("../../components/settings/screens.tsx", import.meta.url));

/** Each screen's entry in the screen-chunk table, by its key. */
function panelEntries(src: string): Map<string, string> {
  const start = src.indexOf("export const SCREEN_CHUNKS");
  assert.ok(start >= 0, "screens.tsx has its screen-chunk table");
  const body = src.slice(start, src.indexOf("\n};", start));
  const out = new Map<string, string>();
  const keys = [...body.matchAll(/^\s{2}(?:"([a-z-]+)"|([a-z]+)):\s/gm)];
  keys.forEach((m, i) => out.set(m[1] ?? m[2]!, body.slice(m.index, keys[i + 1]?.index ?? body.length)));
  return out;
}

/** A relative module path from `from`, as the file it names. */
function fileAt(from: string, spec: string): string | null {
  const base = resolve(dirname(from), spec);
  return [`${base}.tsx`, `${base}.ts`].find((f) => existsSync(f)) ?? null;
}

/** The component files an entry imports (its declarations, shared/settings/*, aside). */
const entryFiles = (entry: string): string[] =>
  [...entry.matchAll(/import\("(\.[^"]+)"\)/g)].map((m) => m[1]!).filter((p) => !p.includes("shared/settings/")).flatMap((p) => fileAt(TABLE, p) ?? []);

/** A component file's own relative imports of components, one level down (a screen wrapping its panel). */
const componentImports = (file: string): string[] =>
  [...readFileSync(file, "utf8").matchAll(/from\s*"(\.[^"]+)"/g)].flatMap((m) => fileAt(file, m[1]!) ?? []).filter((f) => f.endsWith(".tsx"));

const drawsPage = (file: string, screen: Screen): boolean => {
  const text = readFileSync(file, "utf8");
  return /<PageView\b/.test(text) && text.includes(`settings-pages/${screen}"`);
};

test("KIT_DRAWN is exactly the screens whose panel draws Kit's PageView over their own page", () => {
  const entries = panelEntries(readFileSync(TABLE, "utf8"));
  assert.deepEqual([...entries.keys()].sort(), [...SCREENS].sort(), "the table reads one entry per screen");
  const drawn = SCREENS.filter((screen) => {
    const files = entryFiles(entries.get(screen)!);
    assert.ok(files.length > 0, `${screen}: its entry imports its panel`);
    return files.some((f) => drawsPage(f, screen) || componentImports(f).some((g) => drawsPage(g, screen)));
  });
  assert.ok(drawn.length > 0, "the reading finds at least one kit-drawn screen, so an empty answer isn't a reading that went nowhere");
  assert.deepEqual([...KIT_DRAWN].sort(), drawn.sort());
});
