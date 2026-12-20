/**
 * The `src/` files the server and the chat processes load at runtime, found by walking the import graph from every
 * non-test file under `server/` and `shared/` (test support, golden fixtures, type-only imports and a `src/` file's own
 * lazy import() left out). The
 * test of `server/restart-paths.ts` holds its list to this walk. Node builtins only.
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";

const CODE = /\.(?:[cm]?[jt]sx?)$/;
/** Tests, their helpers (`*.test.helper.ts`: test support, loaded only by tests) and fixtures. */
const TEST = /\.test\.[cm]?[jt]sx?$|\.test\.helper\.[cm]?[jt]sx?$|\.fixture\.[cm]?[jt]sx?$/;
const SKIP_DIRS = new Set(["node_modules", "testing", "golden", "tests", "fixtures"]);
/** Test-only folders whose name doesn't say test: `server/typing-fixture/` is the one Chrome file's fixture page,
 *  bundled only by server/typing-fixture-build.test.helper.ts. Nothing the server runs imports it, and
 *  scripts/bundle-size.ts's fixtureInBuild fails a production build that holds it. */
const TEST_ONLY_DIRS = new Set(["server/typing-fixture"]);

function sources(repo: string, dir: string, out: string[] = []): string[] {
  let names: string[];
  try {
    names = readdirSync(dir);
  } catch {
    return out;
  }
  for (const n of names) {
    const p = join(dir, n);
    let st;
    try {
      st = statSync(p);
    } catch {
      continue;
    }
    if (st.isDirectory()) {
      if (!SKIP_DIRS.has(n) && !TEST_ONLY_DIRS.has(relative(repo, p).replace(/\\/g, "/"))) sources(repo, p, out);
    } else if (CODE.test(n) && !TEST.test(n) && !n.endsWith(".d.ts")) out.push(p);
  }
  return out;
}

/** Keywords after which a `/` starts a regex literal rather than a division. */
const REGEX_AFTER_WORD = new Set(["return", "typeof", "instanceof", "in", "of", "new", "delete", "void", "throw", "case", "do", "else", "yield", "await"]);

/** The text with every comment blanked out, in one pass that knows string, template and regex literals, so a `/*` in a
 *  `//` comment, a `//` in a block comment or either inside a string or regex never hides or invents code. Strings are
 *  kept as they are (the specifiers live in them); a comment becomes a space (a newline for a line comment). */
export function stripComments(text: string): string {
  let out = "";
  let i = 0;
  const n = text.length;
  // Each open template's `${` brace depth: a `}` at depth 0 goes back into the template.
  const templates: number[] = [];
  // The last significant character outside comments, and the word it ends, to tell a regex from a division.
  let prev = "";
  let prevWord = "";
  const regexAllowed = () => {
    if (prev === "") return true;
    if (/[\w$]/.test(prev)) return REGEX_AFTER_WORD.has(prevWord);
    return !/[)\]}]/.test(prev) || prev === "}";
  };
  const template = (): void => {
    // At a template's text (after its opening ` or a closing `}`): copy up to its end or the next `${`.
    while (i < n) {
      const c = text[i]!;
      if (c === "\\") {
        out += text.slice(i, i + 2);
        i += 2;
      } else if (c === "`") {
        out += c;
        i++;
        templates.pop();
        prev = "`";
        return;
      } else if (c === "$" && text[i + 1] === "{") {
        out += "${";
        i += 2;
        prev = "{";
        return;
      } else {
        out += c;
        i++;
      }
    }
  };
  while (i < n) {
    const c = text[i]!;
    const d = text[i + 1];
    if (c === "/" && d === "/") {
      const end = text.indexOf("\n", i);
      i = end < 0 ? n : end;
      out += " ";
    } else if (c === "/" && d === "*") {
      const end = text.indexOf("*/", i + 2);
      const body = text.slice(i, end < 0 ? n : end + 2);
      out += body.includes("\n") ? "\n" : " ";
      i += body.length;
    } else if (c === '"' || c === "'") {
      let j = i + 1;
      while (j < n && text[j] !== c && text[j] !== "\n") j += text[j] === "\\" ? 2 : 1;
      out += text.slice(i, j + 1);
      i = j + 1;
      prev = c;
    } else if (c === "`") {
      out += c;
      i++;
      templates.push(0);
      template();
    } else if (c === "/" && regexAllowed()) {
      let j = i + 1;
      let cls = false;
      while (j < n && text[j] !== "\n") {
        const r = text[j]!;
        if (r === "\\") j++;
        else if (r === "[") cls = true;
        else if (r === "]") cls = false;
        else if (r === "/" && !cls) break;
        j++;
      }
      out += text.slice(i, j + 1);
      i = j + 1;
      prev = "/";
      prevWord = "";
    } else {
      if (templates.length && (c === "{" || c === "}")) {
        if (c === "{") templates[templates.length - 1]!++;
        else if (templates[templates.length - 1] === 0) {
          out += c;
          i++;
          template();
          continue;
        } else templates[templates.length - 1]!--;
      }
      out += c;
      i++;
      if (!/\s/.test(c)) {
        prevWord = /[\w$]/.test(c) ? (/[\w$]/.test(prev) ? prevWord + c : c) : "";
        prev = c;
      }
    }
  }
  return out;
}

/** The relative specifiers a file loads at runtime: static imports and re-exports that aren't type-only, bare
 *  side-effect imports and (with `dynamic`) import() of a string literal. */
export function runtimeSpecifiers(text: string, dynamic = true): string[] {
  const out: string[] = [];
  const code = stripComments(text);
  for (const m of code.matchAll(/\b(import|export)\s+(type\s+)?([^;'"`]*?)\s*from\s*["']([^"']+)["']/g)) {
    if (m[2]) continue;
    out.push(m[4]!);
  }
  for (const m of code.matchAll(/\bimport\s*["']([^"']+)["']/g)) out.push(m[1]!);
  if (dynamic) for (const m of code.matchAll(/\bimport\(\s*["']([^"']+)["']\s*\)/g)) out.push(m[1]!);
  return out.filter((s) => s.startsWith("."));
}

function resolveSpec(from: string, spec: string): string | null {
  const base = resolve(dirname(from), spec);
  const tries = [base, base.replace(/\.js$/, ".ts"), base.replace(/\.js$/, ".tsx"), `${base}.ts`, `${base}.tsx`, `${base}.js`, `${base}.mjs`, join(base, "index.ts"), join(base, "index.tsx")];
  for (const t of tries) {
    try {
      if (existsSync(t) && statSync(t).isFile()) return t;
    } catch {
      /* go on */
    }
  }
  return null;
}

/** The repo-relative `src/` files reachable at runtime from `server/` and `shared/`, sorted. */
export function serverImportedSrc(repo: string): string[] {
  const src = join(repo, "src") + "/";
  const seen = new Set<string>();
  const found = new Set<string>();
  const stack = [...sources(repo, join(repo, "server")), ...sources(repo, join(repo, "shared"))];
  while (stack.length) {
    const f = stack.pop()!;
    if (seen.has(f)) continue;
    seen.add(f);
    if (f.startsWith(src)) found.add(relative(repo, f));
    let text: string;
    try {
      text = readFileSync(f, "utf8");
    } catch {
      continue;
    }
    // The server's own lazy imports run; a src/ file's lazy ones are the page's (a vis kind's Solid View), never the server's.
    for (const s of runtimeSpecifiers(text, !f.startsWith(src))) {
      const r = resolveSpec(f, s);
      // Only Sova's own code: what the walk reaches under server/, shared/ and src/ (pi-config counts whole already).
      if (r && !r.includes("/node_modules/") && (r.startsWith(src) || r.startsWith(join(repo, "server") + "/") || r.startsWith(join(repo, "shared") + "/"))) stack.push(r);
    }
  }
  return [...found].sort();
}
