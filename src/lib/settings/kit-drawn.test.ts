// KIT_DRAWN is the screens whose panel draws Kit's PageView over the screen's own page, read here from the source:
// each screen's entry in SettingsDialog's panel table, the components it names, and whether one of those components'
// files renders <PageView and imports src/lib/settings-pages/<screen>. Both ways, so the set can neither lag a screen
// the kit now draws nor keep one drawn by hand again.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { SCREENS, type Screen } from "../../../shared/settings/declare";
import { KIT_DRAWN } from "./kit-drawn";

const COMPONENTS = fileURLToPath(new URL("../../components/", import.meta.url));
const DIALOG = resolve(COMPONENTS, "SettingsDialog.tsx");

/** Each screen's entry in the dialog's panel table, by its key. */
function panelEntries(src: string): Map<string, string> {
  const start = src.indexOf("const SCREEN: Record<SettingsTab");
  assert.ok(start >= 0, "SettingsDialog.tsx has its panel table");
  const body = src.slice(start, src.indexOf("\n  };", start));
  const out = new Map<string, string>();
  const keys = [...body.matchAll(/^\s{4}(?:"([a-z-]+)"|([a-z]+)):\s/gm)];
  keys.forEach((m, i) => out.set(m[1] ?? m[2]!, body.slice(m.index, keys[i + 1]?.index ?? body.length)));
  return out;
}

/** The file a component name is imported from, in SettingsDialog.tsx. */
function fileOf(src: string, name: string): string | null {
  for (const m of src.matchAll(/import\s*\{([^}]*)\}\s*from\s*"(\.[^"]+)"/g)) {
    if (m[1]!.split(",").some((n) => n.trim().replace(/^type\s+/, "") === name)) {
      const base = resolve(dirname(DIALOG), m[2]!);
      return [`${base}.tsx`, `${base}.ts`].find((f) => existsSync(f)) ?? null;
    }
  }
  return null;
}

const drawsPage = (file: string, screen: Screen): boolean => {
  const text = readFileSync(file, "utf8");
  return /<PageView\b/.test(text) && text.includes(`settings-pages/${screen}"`);
};

test("KIT_DRAWN is exactly the screens whose panel draws Kit's PageView over their own page", () => {
  const src = readFileSync(DIALOG, "utf8");
  const entries = panelEntries(src);
  assert.deepEqual([...entries.keys()].sort(), [...SCREENS].sort(), "the table reads one entry per screen");
  const drawn = SCREENS.filter((screen) => {
    const names = [...entries.get(screen)!.matchAll(/<([A-Z]\w+)/g)].map((m) => m[1]!);
    return names.some((n) => {
      const file = fileOf(src, n);
      return !!file && drawsPage(file, screen);
    });
  });
  assert.ok(drawn.length > 0, "the reading finds at least one kit-drawn screen, so an empty answer isn't a reading that went nowhere");
  assert.deepEqual([...KIT_DRAWN].sort(), drawn.sort());
});
