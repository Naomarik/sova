// Reading a function's own source, and the source of every helper it calls in the same module, for the one-reader
// checks (rule R3, read-point-model-policy and read-point-provider-limits): a reader that answers through its store's
// read point must not open the file itself, directly or through a helper beside it. Test-side only.
import assert from "node:assert/strict";

const IDENT_START = /[A-Za-z_$]/;

/** Index just past the string, template (expressions scanned through), or comment starting at `i`. */
function skipText(source: string, i: number): number {
  const c = source[i]!;
  if (c === '"' || c === "'") {
    for (i++; i < source.length; i++) {
      if (source[i] === "\\") i++;
      else if (source[i] === c) return i + 1;
    }
    return i;
  }
  if (c === "`") {
    for (i++; i < source.length; i++) {
      if (source[i] === "\\") i++;
      else if (source[i] === "$" && source[i + 1] === "{") i = closing(source, i + 1) - 1;
      else if (source[i] === "`") return i + 1;
    }
    return i;
  }
  if (c === "/" && source[i + 1] === "/") {
    const nl = source.indexOf("\n", i + 2);
    return nl < 0 ? source.length : nl + 1;
  }
  if (c === "/" && source[i + 1] === "*") {
    const end = source.indexOf("*/", i + 2);
    return end < 0 ? source.length : end + 2;
  }
  return i + 1;
}

const PAIRS: Record<string, string> = { "(": ")", "[": "]", "{": "}" };

/** Index just past the bracket closing the one at `open`; strings, templates and comments skipped. */
function closing(source: string, open: number): number {
  const stack: string[] = [];
  for (let i = open; i < source.length; ) {
    const c = source[i]!;
    if (c === '"' || c === "'" || c === "`" || (c === "/" && (source[i + 1] === "/" || source[i + 1] === "*"))) {
      i = skipText(source, i);
      continue;
    }
    if (PAIRS[c]) stack.push(PAIRS[c]!);
    else if (c === stack.at(-1)) {
      stack.pop();
      if (!stack.length) return i + 1;
    }
    i++;
  }
  return source.length;
}

/** The `{ ... }` body starting at the first `{` from `at`. */
function bracesFrom(source: string, at: number): string {
  const open = source.indexOf("{", at);
  assert.ok(open >= 0, "the body has an opening brace");
  return source.slice(open, closing(source, open));
}

/** The expression body of an arrow function from `at`: to the top-level `;` or the line's end. */
function expressionFrom(source: string, at: number): string {
  let depth = 0;
  for (let i = at; i < source.length; ) {
    const c = source[i]!;
    if (c === '"' || c === "'" || c === "`" || (c === "/" && (source[i + 1] === "/" || source[i + 1] === "*"))) {
      i = skipText(source, i);
      continue;
    }
    if (PAIRS[c]) depth++;
    else if (c === ")" || c === "]" || c === "}") depth--;
    else if (depth === 0 && (c === ";" || c === "\n")) return source.slice(at, i);
    i++;
  }
  return source.slice(at);
}

/** The source of one function declaration, of a const/let/var arrow or function expression, or of a class method, with its body. */
export function functionBody(source: string, name: string): string {
  const decl = new RegExp(`\\bfunction\\s+${name}\\s*\\(`).exec(source);
  if (decl) {
    const params = closing(source, source.indexOf("(", decl.index));
    return bracesFrom(source, params);
  }
  const assign = new RegExp(`\\b(?:const|let|var)\\s+${name}\\b[^=]*=`).exec(source);
  if (assign) {
    let i = assign.index + assign[0].length;
    const skip = () => {
      for (;;) {
        while (i < source.length && /\s/.test(source[i]!)) i++;
        if (source[i] === "/" && source[i + 1] === "/") {
          const nl = source.indexOf("\n", i + 2);
          i = nl < 0 ? source.length : nl + 1;
        } else if (source[i] === "/" && source[i + 1] === "*") {
          const end = source.indexOf("*/", i + 2);
          i = end < 0 ? source.length : end + 2;
        } else return;
      }
    };
    skip();
    // Only an arrow or function expression is a function: `const doc = this.doc()` is a variable, not the method.
    const tail = source.slice(i, i + 500);
    const fnStart = /^(?:function\b|async\s+(?:\(|function\b|[A-Za-z_$][\w$]*\s*=>)|\(|[A-Za-z_$][\w$]*\s*=>)/.test(tail);
    if (fnStart) {
      if (source.startsWith("async", i) && !IDENT_START.test(source[i + 5] ?? "")) {
        i += 5;
        skip();
      }
      if (source.startsWith("function", i)) {
        const params = closing(source, source.indexOf("(", i));
        return bracesFrom(source, params);
      }
      let depth = 0;
      for (; i < source.length; i++) {
        const c = source[i]!;
        if (c === '"' || c === "'" || c === "`" || (c === "/" && (source[i + 1] === "/" || source[i + 1] === "*"))) {
          i = skipText(source, i) - 1;
          continue;
        }
        if (PAIRS[c]) depth++;
        else if (c === ")" || c === "]" || c === "}") depth--;
        else if (depth === 0 && c === "=" && source[i + 1] === ">") {
          i += 2;
          const start = i;
          while (i < source.length && /\s/.test(source[i]!)) i++;
          return source[i] === "{" ? bracesFrom(source, i) : expressionFrom(source, start);
        }
      }
      assert.fail(`function ${name} has an arrow body`);
    }
  }
  const method = new RegExp(`(?:^|\\n)[ \\t]*(?:(?:public|private|protected|static|async)\\s+)*${name}\\s*\\(`, "g");
  for (const m of source.matchAll(method)) {
    const params = closing(source, source.indexOf("(", m.index));
    // A method with a body (an interface's declaration ends at `;` and is skipped).
    for (let j = params; j < source.length; ) {
      const c = source[j]!;
      if (c === '"' || c === "'" || c === "`") {
        j = skipText(source, j);
        continue;
      }
      if (c === ";") break;
      if (c === "{") return source.slice(j, closing(source, j));
      j++;
    }
  }
  assert.fail(`function ${name} is in the source`);
}

/** Whether `name` is a function declared in this module (a declaration or a const/let/var arrow or function). */
function isLocalFunction(source: string, name: string): boolean {
  if (new RegExp(`\\bfunction\\s+${name}\\s*\\(`).test(source)) return true;
  const assign = new RegExp(`\\b(?:const|let|var)\\s+${name}\\b[^=]*=\\s*`).exec(source);
  if (!assign) return false;
  const head = source.slice(assign.index + assign[0].length, assign.index + assign[0].length + 500);
  if (/^function\b/.test(head)) return true;
  if (!/^(?:async\b|\(|[A-Za-z_$][\w$]*\s*=>)/.test(head)) return false;
  const body = (() => {
    try {
      return functionBody(source, name);
    } catch {
      return "";
    }
  })();
  return head.includes("=>") && body.length > 0;
}

/**
 * The source of `root`'s function plus every local helper it calls, transitively, stopping at `stopAt` (the read
 * point itself, whose own reading is the one allowed). A reader whose helper opens the file is caught by the same
 * forbidden-call check as one that does so itself.
 */
export function reachableBody(source: string, root: string, stopAt: readonly string[] = []): string {
  const seen = new Set<string>();
  const parts: string[] = [];
  const visit = (name: string) => {
    if (seen.has(name) || stopAt.includes(name)) return;
    seen.add(name);
    const body = functionBody(source, name);
    parts.push(body);
    for (const m of body.matchAll(/(?<![\w.$])([A-Za-z_$][\w$]*)\s*\(/g)) {
      const called = m[1]!;
      if (seen.has(called) || stopAt.includes(called)) continue;
      if (isLocalFunction(source, called)) visit(called);
    }
  };
  visit(root);
  return parts.join("\n");
}
