/** Reads source modules' dynamic import() calls with the TypeScript parser, the same rule the Settings on-open
    guard (scripts/bundle-size.ts) and the shared Kit page chunk plugin (scripts/kit-page-chunk.ts) use: comments
    between import( and the specifier are allowed, and the comment marker is classified for the on-open guard. */
import ts from "typescript";

/** A dynamic import's target source, marker and whether the call sits at module scope. */
export type SourceMarker =
  | { kind: "normal" }
  | { kind: "user-action" }
  | { kind: "on-open"; group: string }
  | { kind: "invalid-on-open" }
  | { kind: "invalid-user-action" };

export interface SourceDynamicImport {
  spec: string;
  marker: SourceMarker;
  moduleScope: boolean;
  /** The function holding the import is called at module load (an IIFE, or a binding invoked in a top-level statement). */
  runsAtModuleLoad: boolean;
  /** The binding's name when `runsAtModuleLoad` comes from a named function. */
  moduleLoadCall: string | null;
}

/** Identifier names called in top-level statements (outside every function body), for spotting a marked import whose
    loader function runs at module load. */
function topLevelCalls(sf: ts.SourceFile): Set<string> {
  const names = new Set<string>();
  const visit = (node: ts.Node): void => {
    if (ts.isFunctionLike(node) || ts.isClassLike(node)) return;
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)) names.add(node.expression.text);
    ts.forEachChild(node, visit);
  };
  for (const stmt of sf.statements) visit(stmt);
  return names;
}

/** The name a function expression/arrow is bound to (`const load = () => …`), else its declaration name or null. */
function functionBindingOf(fn: ts.Node): string | null {
  if (ts.isFunctionDeclaration(fn) && fn.name) return fn.name.text;
  let parent: ts.Node | undefined = fn.parent;
  while (parent && (ts.isParenthesizedExpression(parent) || ts.isAsExpression(parent) || ts.isSatisfiesExpression(parent))) parent = parent.parent;
  if (parent && ts.isVariableDeclaration(parent) && ts.isIdentifier(parent.name) && parent.initializer && parent.initializer === fn) return parent.name.text;
  return null;
}

/** Whether a function expression is called where it is written (an IIFE), parenthesized or not. */
function isCalledInline(fn: ts.Node): boolean {
  const unwrap = (n: ts.Node): ts.Node => {
    let cur = n;
    while (ts.isParenthesizedExpression(cur) || ts.isAsExpression(cur) || ts.isSatisfiesExpression(cur)) cur = cur.expression;
    return cur;
  };
  let parent: ts.Node | undefined = fn.parent;
  while (parent && (ts.isParenthesizedExpression(parent) || ts.isAsExpression(parent) || ts.isSatisfiesExpression(parent))) parent = parent.parent;
  return !!parent && ts.isCallExpression(parent) && unwrap(parent.expression) === fn;
}

/** Reads a dynamic import's comments between the import keyword and its specifier. Only a block comment whose whole
    trimmed body is `user-action`, placed after `import(` and before the specifier, is the user-action marker; a
    near-miss containing both "user" and "action" (including a line comment) is invalid. An on-open one-of marker is
    a block comment whose body is `on-open: one-of <group>`. */
function sourceMarkerOf(between: string): SourceMarker {
  const open = between.indexOf("(");
  let exactUser = false;
  let nearMissUser = false;
  let onOpenAttempt = false;
  let onOpenGroup: string | null = null;
  const comment = /\/\*([\s\S]*?)\*\/|\/\/[^\r\n]*/g;
  for (let match = comment.exec(between); match; match = comment.exec(between)) {
    const block = match[0].startsWith("/*");
    const body = block ? match[1]! : match[0].slice(2);
    const placedInside = open >= 0 && match.index > open;
    if (block && placedInside && body.trim() === "user-action") exactUser = true;
    else if (/user/i.test(body) && /action/i.test(body)) nearMissUser = true;
    if (/on-open/.test(body)) {
      onOpenAttempt = true;
      if (block && placedInside) {
        const group = /^\s*on-open:\s*one-of\s+([A-Za-z0-9][A-Za-z0-9_.-]*)\s*$/.exec(body);
        if (group) onOpenGroup = group[1]!;
      }
    }
  }
  if (nearMissUser) return { kind: "invalid-user-action" };
  if (exactUser) return { kind: "user-action" };
  if (onOpenAttempt) return onOpenGroup ? { kind: "on-open", group: onOpenGroup } : { kind: "invalid-on-open" };
  return { kind: "normal" };
}

/** Reads a source module's dynamic import calls, with their marker and whether each sits outside every function,
    arrow and method body. Every import() counts toward a screen's on-open cost unless its call carries the exact
    user-action block comment (inside a function) or belongs to an on-open one-of group. */
export function sourceDynamicImports(file: string, text: string): SourceDynamicImport[] {
  const kind = file.endsWith(".tsx") ? ts.ScriptKind.TSX : file.endsWith(".jsx") ? ts.ScriptKind.JSX : ts.ScriptKind.TS;
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, kind);
  const out: SourceDynamicImport[] = [];
  const topCalls = topLevelCalls(sf);
  const visit = (node: ts.Node, ancestors: readonly ts.Node[]): void => {
    if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
      const arg = node.arguments[0];
      if (arg && ts.isStringLiteralLike(arg)) {
        const between = text.slice(node.expression.end, arg.getStart(sf));
        const inFunction = ancestors.some((a) => ts.isFunctionLike(a));
        const fn = [...ancestors].reverse().find((a) => ts.isFunctionLike(a));
        let runsAtModuleLoad = false;
        let moduleLoadCall: string | null = null;
        if (fn) {
          const outer = ancestors.slice(0, ancestors.indexOf(fn));
          const outsideAllFunctions = !outer.some((a) => ts.isFunctionLike(a));
          if (outsideAllFunctions && isCalledInline(fn)) {
            runsAtModuleLoad = true;
            moduleLoadCall = functionBindingOf(fn);
          } else if (outsideAllFunctions && functionBindingOf(fn) && topCalls.has(functionBindingOf(fn)!)) {
            runsAtModuleLoad = true;
            moduleLoadCall = functionBindingOf(fn);
          }
        }
        out.push({ spec: arg.text, marker: sourceMarkerOf(between), moduleScope: !inFunction, runsAtModuleLoad, moduleLoadCall });
      }
    }
    const next = [...ancestors, node];
    ts.forEachChild(node, (child) => visit(child, next));
  };
  visit(sf, []);
  return out;
}

