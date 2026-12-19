// The import walk the first-path and find-index guards share: every import a module runs when it loads (a static
// import, or an `import()` outside every function; never a type-only import, never an `import()` a function makes
// later), followed from one entry, each module answered with the chain that reached it. Not a test file.
import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import ts from "typescript";

/** A file's imports that run when it loads, parsed once per run (keyed by path and text, so a throwaway tree's rewrite reparses). */
const parsed = new Map<string, string[]>();

export function loadImports(file: string): string[] {
  const text = readFileSync(file, "utf8");
  const key = `${file}\0${text}`;
  const hit = parsed.get(key);
  if (hit) return hit;
  const src = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const out: string[] = [];
  for (const node of src.statements) {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      const c = node.importClause;
      // A type-only import, or one whose every name is a type, is erased: it loads nothing.
      const erased = !!c && (c.isTypeOnly || (!c.name && !!c.namedBindings && ts.isNamedImports(c.namedBindings) && c.namedBindings.elements.length > 0 && c.namedBindings.elements.every((e) => e.isTypeOnly)));
      if (!erased) out.push(node.moduleSpecifier.text);
    }
    if (ts.isExportDeclaration(node) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier) && !node.isTypeOnly) out.push(node.moduleSpecifier.text);
  }
  // An `import()` runs at load unless a function holds it (a function runs it later, if ever: `lazy(() => import(…))`).
  if (text.includes("import(")) {
    const visit = (node: ts.Node): void => {
      if (ts.isFunctionLike(node)) return;
      if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword && node.arguments[0] && ts.isStringLiteral(node.arguments[0])) out.push(node.arguments[0].text);
      ts.forEachChild(node, visit);
    };
    visit(src);
  }
  parsed.set(key, out);
  return out;
}

export function resolveSpec(from: string, spec: string): string | null {
  if (!spec.startsWith(".")) return null;
  const base = resolve(dirname(from), spec.replace(/\?.*$/, ""));
  for (const f of [base, `${base}.ts`, `${base}.tsx`, resolve(base, "index.ts"), resolve(base, "index.tsx")]) {
    if (existsSync(f) && statSync(f).isFile() && /\.tsx?$/.test(f)) return f;
  }
  return null;
}

/** Walks every import from `main` that runs at load and answers each module on that path `never` names, with its chain. */
export function walkImports(root: string, main: string, never: readonly (readonly [RegExp, string])[]): { seen: string[]; found: string[] } {
  const seen = new Map<string, string>([[main, ""]]);
  const queue = [main];
  while (queue.length) {
    const file = queue.shift()!;
    for (const spec of loadImports(file)) {
      const next = resolveSpec(file, spec);
      if (next && !seen.has(next)) {
        seen.set(next, file);
        queue.push(next);
      }
    }
  }
  const rel = (f: string) => relative(root, f).replace(/\\/g, "/");
  const chain = (f: string): string => (seen.get(f) ? `${chain(seen.get(f)!)} → ${rel(f)}` : rel(f));
  const found = [...seen.keys()].flatMap((f) => never.filter(([re]) => re.test(rel(f))).map(([, what]) => `${what}: ${chain(f)}`));
  return { seen: [...seen.keys()].map(rel), found };
}
