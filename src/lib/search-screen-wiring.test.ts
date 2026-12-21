// Run: pnpm test -- src/lib/search-screen-wiring.test.ts
// Rule: Settings → Search's component (src/components/SearchSettings.tsx) calls the very wiring the live browser test
// drives (createSearchScreen in src/lib/search-screen.ts), with the page's own fetcher, transport and cells, and no
// announcement of its own (so the default is the app's one live region, ui-state's announce). If the component ever
// wires the screen itself — skips createSearchScreen, passes a plain transport, or silences the announcement — no
// behavioural test sees it: src/lib/search-live.browser.test.ts mounts createSearchScreen, not the component.
// Time (R6): about 0.1-0.2 s (TypeScript parses three small files; no DOM, no server).
import assert from "node:assert/strict";
import { test } from "node:test";
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const SRC = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SCREEN = "components/SearchSettings.tsx";

function parse(file: string): ts.SourceFile {
  const path = resolve(SRC, file);
  return ts.createSourceFile(path, readFileSync(path, "utf8"), ts.ScriptTarget.Latest, true, path.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
}

/** A module specifier written in `file`, resolved to the file on disk (`.ts`/`.tsx` added). */
function modulePath(file: string, spec: string): string {
  const base = resolve(dirname(resolve(SRC, file)), spec);
  for (const candidate of [base, `${base}.ts`, `${base}.tsx`, `${base}/index.ts`, `${base}/index.tsx`]) {
    if (existsSync(candidate)) return candidate;
  }
  return `${base}.ts`;
}

/** The module a file imports `name` from (a value import, as written), resolved to a path. */
function importedFrom(file: string, name: string): string {
  for (const node of parse(file).statements) {
    if (!ts.isImportDeclaration(node) || !ts.isStringLiteral(node.moduleSpecifier)) continue;
    const named = node.importClause?.namedBindings;
    if (!named || !ts.isNamedImports(named)) continue;
    if (named.elements.some((e) => !e.isTypeOnly && e.name.text === name)) {
      return modulePath(file, node.moduleSpecifier.text);
    }
  }
  throw new Error(`${file} imports no ${name}`);
}

/** What a file imports a local name as: its imported name and the module it comes from (resolved). */
function importOf(file: string, local: string): { name: string; from: string } {
  for (const node of parse(file).statements) {
    if (!ts.isImportDeclaration(node) || !ts.isStringLiteral(node.moduleSpecifier)) continue;
    const named = node.importClause?.namedBindings;
    if (!named || !ts.isNamedImports(named)) continue;
    for (const e of named.elements) {
      if (!e.isTypeOnly && e.name.text === local) {
        return { name: (e.propertyName ?? e.name).text, from: modulePath(file, node.moduleSpecifier.text) };
      }
    }
  }
  throw new Error(`${file} imports no ${local}`);
}

/** The object literal passed to createSearchScreen inside SearchSettings (no spreads: every part named). */
function wiring(): Map<string, ts.Expression> {
  const src = parse(SCREEN);
  const fn = src.statements.find((n): n is ts.FunctionDeclaration => ts.isFunctionDeclaration(n) && n.name?.text === "SearchSettings");
  assert.ok(fn, "SearchSettings.tsx declares function SearchSettings");
  let call: ts.CallExpression | undefined;
  const visit = (n: ts.Node): void => {
    if (call) return;
    if (ts.isCallExpression(n) && ts.isIdentifier(n.expression) && n.expression.text === "createSearchScreen") call = n;
    ts.forEachChild(n, visit);
  };
  if (fn.body) visit(fn.body);
  assert.ok(call, "SearchSettings calls createSearchScreen (the wiring src/lib/search-live.browser.test.ts drives)");
  const arg = call.arguments[0];
  assert.ok(arg && ts.isObjectLiteralExpression(arg), "createSearchScreen is handed an object literal");
  const props = new Map<string, ts.Expression>();
  for (const p of arg.properties) {
    assert.ok(ts.isPropertyAssignment(p), "no spread or shorthand in createSearchScreen's options");
    const name = ts.isIdentifier(p.name) || ts.isStringLiteral(p.name) ? p.name.text : undefined;
    assert.ok(name, "createSearchScreen's options are named");
    props.set(name, p.initializer);
  }
  return props;
}

test("Settings → Search's component calls the screen wiring the live test drives, with the page's own fetcher, transport and cells", () => {
  assert.equal(importedFrom(SCREEN, "createSearchScreen"), resolve(SRC, "lib/search-screen.ts"), "createSearchScreen comes from the module the live browser test drives");
  assert.equal(importedFrom(SCREEN, "getSearchSettings"), resolve(SRC, "lib/api.ts"), "the fetcher is the app's getSearchSettings");
  assert.equal(importedFrom(SCREEN, "pageTransport"), resolve(SRC, "lib/settings-kit/solid.ts"), "the transport is the page's own");
  assert.equal(importedFrom(SCREEN, "solidCells"), resolve(SRC, "lib/settings-kit/solid.ts"), "the cells are the page's own");

  const props = wiring();
  const ident = (key: string): string => {
    const v = props.get(key);
    assert.ok(v && ts.isIdentifier(v), `createSearchScreen gets ${key}`);
    return v.text;
  };
  assert.equal(ident("fetcher"), "getSearchSettings");
  assert.equal(ident("transport"), "pageTransport", "the plain page transport; createSearchScreen wraps it in standingTransport");
  assert.equal(ident("cells"), "solidCells");
});

test("Settings → Search's component never silences or replaces the app's live region announce", () => {
  const props = wiring();
  const announce = props.get("announce");
  if (announce) {
    assert.ok(ts.isIdentifier(announce), "no hand-written announce function: pass the app's or leave the default");
    const imp = importOf(SCREEN, announce.text);
    assert.equal(imp.name, "announce");
    assert.equal(imp.from, resolve(SRC, "lib/ui-state.ts"), "the announce is ui-state's live region");
    assert.equal(imp.from, importedFrom("App.tsx", "announce"), "the very announce the app sets");
    return;
  }
  // No announce passed: createSearchScreen's default must be ui-state's announce, the very one the app sets.
  assert.equal(importOf("lib/search-screen.ts", "appAnnounce").name, "announce");
  assert.equal(importOf("lib/search-screen.ts", "appAnnounce").from, resolve(SRC, "lib/ui-state.ts"));
  assert.equal(importedFrom("App.tsx", "announce"), resolve(SRC, "lib/ui-state.ts"));
  const screenSource = readFileSync(resolve(SRC, "lib/search-screen.ts"), "utf8");
  assert.match(screenSource, /announce:\s*opts\.announce\s*\?\?\s*appAnnounce/, "createSearchScreen defaults to the app's announce");
});
