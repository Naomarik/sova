// Run: pnpm test -- src/app-lazy-screens.test.ts
// The route switch's screens and the dialogs no landing card opens are fetched on demand: App
// reaches each through `import()` and never imports its module statically. The landing page's own
// cards (mesh, extensions, explanations) and the shell/chat primitives stay in the first load.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const SRC = fileURLToPath(new URL("./", import.meta.url));
const APP = resolve(SRC, "App.tsx");

/** Screens the route switch can draw, plus the dialogs/palette not opened from the landing page. */
const LAZY = [
  "components/AccessPage",
  "components/OverseerView",
  "components/UsageView",
  "components/AgentsView",
  "components/ExplanationsView",
  "components/GroupView",
  "components/ProjectsView",
  "components/OrgsView",
  "components/MeshView",
  "components/SharesPage",
  "components/SharePage",
  "components/ExtensionView",
  "components/NewSessionDialog",
  "components/SettingsDialog",
  "components/MeshDetails",
  "components/MeshProposalDialog",
  "components/ResourceMonitor",
  "components/SessionPane",
];

/** The landing page's cards and the first-load primitives that must stay eager. */
const EAGER = [
  // Rendered in place of a chat by SessionView (a host that needs an update), so it travels with
  // the chat's own load: a dynamic import of it could not split, and the screen is 13 lines.
  "components/HostUpdatePage",
  "components/MeshCard", "components/ExtensionCards", "components/ExplanationsCard", "components/Sidebar", "components/SessionView", "components/ui"];

const stem = (file: string) => relative(SRC, file).replace(/\.(tsx?|css)$/, "").replace(/\\/g, "/");

function importsOf(file: string): { static: string[]; dynamic: string[] } {
  const src = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const out = { static: [] as string[], dynamic: [] as string[] };
  const visit = (node: ts.Node) => {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier) && !node.importClause?.isTypeOnly) out.static.push(node.moduleSpecifier.text);
    if (ts.isExportDeclaration(node) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier) && !node.isTypeOnly) out.static.push(node.moduleSpecifier.text);
    if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword && node.arguments[0] && ts.isStringLiteral(node.arguments[0])) out.dynamic.push(node.arguments[0].text);
    ts.forEachChild(node, visit);
  };
  visit(src);
  return out;
}

const imports = importsOf(APP);
const stems = (specs: string[]) => specs.filter((s) => s.startsWith(".")).map((s) => stem(resolve(dirname(APP), s)));

test("every screen and non-landing dialog is reached through import()", () => {
  const dynamic = stems(imports.dynamic);
  assert.deepEqual(LAZY.filter((name) => !dynamic.includes(name)), []);
});

test("no lazily loaded screen is also imported statically by App", () => {
  const eager = stems(imports.static);
  assert.deepEqual(LAZY.filter((name) => eager.includes(name)), []);
});

test("the landing cards, sidebar, chat view and ui primitives stay in the first load", () => {
  const eager = stems(imports.static);
  assert.deepEqual(EAGER.filter((name) => !eager.includes(name)), []);
});

test("the scan can see a static import and a dynamic one", () => {
  const probe = ts.createSourceFile(
    "x.tsx",
    'import A from "./components/Sidebar"; const B = lazy(() => import("./components/MeshView").then((m) => ({ default: m.MeshView })));',
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  const found = { static: [] as string[], dynamic: [] as string[] };
  const visit = (node: ts.Node) => {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) found.static.push(node.moduleSpecifier.text);
    if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword && node.arguments[0] && ts.isStringLiteral(node.arguments[0])) found.dynamic.push(node.arguments[0].text);
    ts.forEachChild(node, visit);
  };
  visit(probe);
  assert.deepEqual(found.static, ["./components/Sidebar"]);
  assert.deepEqual(found.dynamic, ["./components/MeshView"]);
});
