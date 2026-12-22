// Run: pnpm test -- src/lib/settings-tab-classes.test.ts
// A Settings tab's own classes and its own stylesheet name each other. Extensions' review ran its lines together and
// lost its columns when its classes were renamed and their rules weren't, and Models glued a Fireworks model to its
// reason when the component that imported the rules went: both build clean and draw every word, so only this sees it.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const TABS: { tsx: string; css: string; prefix: RegExp }[] = [
  { tsx: "GeneralSettings", css: "GeneralSettings", prefix: /^(settings-(updates|general|server)|chats-folder)-/ },
  { tsx: "NotificationsSettings", css: "NotificationsSettings", prefix: /^notifications-/ },
  { tsx: "ModelsSettings", css: "ModelsSettings", prefix: /^(models|fireworks)-/ },
  { tsx: "McpSettings", css: "McpServersSettings", prefix: /^mcps-/ },
  { tsx: "SearchSettings", css: "SearchSettings", prefix: /^search-/ },
  { tsx: "ExtensionsSettings", css: "ExtensionsSettings", prefix: /^(exts?|mcp)-/ },
];

const read = (name: string): string => readFileSync(new URL(`../components/${name}`, import.meta.url), "utf8");

/** The classes a component writes: every word of its class attributes, the strings inside an expression included. */
function classesOf(tsx: string): Set<string> {
  const values = [...tsx.matchAll(/\bclass=(?:"([^"]*)"|\{([^}]*)\})/g)].map((m) => m[1] ?? [...m[2]!.matchAll(/["'`]([^"'`]*)["'`]/g)].map((s) => s[1]).join(" "));
  return new Set(values.join(" ").split(/\s+/).filter(Boolean));
}

const rulesOf = (css: string): Set<string> => new Set([...css.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/\.([a-zA-Z][\w-]*)/g)].map((m) => m[1]!));

for (const tab of TABS)
  test(`${tab.tsx}: each of its own classes has a rule in the stylesheet it imports, and each rule a class`, () => {
    const tsx = read(`${tab.tsx}.tsx`);
    assert.ok(tsx.includes(`import "./${tab.css}.css"`), "the tab imports its own stylesheet");
    const own = (names: Set<string>) => [...names].filter((c) => tab.prefix.test(c)).sort();
    assert.deepEqual(own(classesOf(tsx)), own(rulesOf(read(`${tab.css}.css`))));
  });
