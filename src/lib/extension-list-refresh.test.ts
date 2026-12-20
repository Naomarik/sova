import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const SRC = resolve(dirname(fileURLToPath(import.meta.url)), "..");

/** The module a file imports `name` from (a value import, as written), resolved to a path. */
function importedFrom(file: string, name: string): string {
  const path = resolve(SRC, file);
  const src = ts.createSourceFile(path, readFileSync(path, "utf8"), ts.ScriptTarget.Latest, true, path.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  for (const node of src.statements) {
    if (!ts.isImportDeclaration(node) || !ts.isStringLiteral(node.moduleSpecifier)) continue;
    const named = node.importClause?.namedBindings;
    if (named && ts.isNamedImports(named) && named.elements.some((e) => !e.isTypeOnly && e.name.text === name)) {
      return resolve(dirname(path), node.moduleSpecifier.text);
    }
  }
  throw new Error(`${file} imports no ${name}`);
}

// The app sets the list's refresh through one module, Settings → Extensions' live assembly calls it through another
// (its words' module re-exports it, and the assembly's default listChanged calls it). If either ever reaches a copy
// of its own, an install in Settings stops refreshing the list. Desk 2 F1: E3 moved the call from the component into
// src/lib/extensions-screen.ts, and the default listChanged is held here too (a no-op default goes red on the second test).
test("Settings → Extensions' change reaches the very refresh the app sets", async () => {
  const setter = (await import(importedFrom("App.tsx", "setExtensionListRefresh"))) as { setExtensionListRefresh: (fn: () => void) => void };
  const caller = (await import(importedFrom("lib/extensions-screen.ts", "extensionListChanged"))) as { extensionListChanged: () => void };
  let calls = 0;
  setter.setExtensionListRefresh(() => calls++);
  caller.extensionListChanged();
  assert.equal(calls, 1);
  setter.setExtensionListRefresh(() => {});
});

test("the screen assembly's default list refresh is the very refresh the app sets", async () => {
  const { createExtensionsScreen } = await import("./extensions-screen");
  const { plainCells } = await import("./settings-kit/cells");
  const setter = (await import(importedFrom("App.tsx", "setExtensionListRefresh"))) as { setExtensionListRefresh: (fn: () => void) => void };
  let calls = 0;
  setter.setExtensionListRefresh(() => calls++);
  try {
    const screen = createExtensionsScreen({
      transport: async () => new Response("no route", { status: 404 }),
      cells: plainCells,
      fetchInstalled: async () => ({ rows: [], others: [], has: "1.22", home: "/home/me" }),
      updates: async () => null,
      every: () => () => {},
      announce: () => {},
      ensureHome: async () => {},
    });
    screen.live.refresh();
    assert.equal(calls, 1, "the default listChanged calls the module the app sets");
    screen.live.dispose();
  } finally {
    setter.setExtensionListRefresh(() => {});
  }
});
