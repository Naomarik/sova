// Run: pnpm test -- src/lib/settings-tab-classes.test.ts
// Each class a Settings tab writes has a rule in a stylesheet that is loaded with it, and each rule a Settings
// stylesheet holds has a class that is written. Profiles' roles ran together when their classes had no rule anywhere,
// Extensions' review lost its columns when its classes were renamed and their rules weren't, and Models glued a
// Fireworks model to its reason when the component that imported the rules went: all of it builds clean and draws
// every word, so only this sees it.
//
// Every tab is covered, found in the dialog's own list (settings/screens.tsx): the files it reaches, those it loads
// later included, against the stylesheets of those files, of the dialog and of the app's first load. A class made at
// run time (`tone-${x}`) is held to its written part. One handed on as a plain argument or a variable isn't seen.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { PAGES } from "./settings/pages";

const SRC = fileURLToPath(new URL("..", import.meta.url));
const at = (path: string): string => resolve(SRC, path);

/** The classes that are written and meant to have no rule: each stands beside a styled one, for what else reads it.
    A name nothing reads doesn't belong here: it goes from the markup. */
const HOOKS: Readonly<Record<string, string>> = {
  "accounts-add": "the sign-in link finds its form by it (lib/accounts-sign-in.tsx)",
  "accounts-part-body": "accounts-provider-on-open.test.ts tells an open provider by it",
  "choice-note": "settings-kit-public-links.test.ts finds a card's further line by it",
  "composite-grid": "the card grid's name, in its own tests; its cards' .composite-grid-card has the rules",
  "confirm-option-label": "the option's words, in the tests of the row's press area",
  "fold-body": "styled in Accounts alone (ProviderKeys.css); the fold tests find any fold's contents by it",
  "fold-group": "styled in Accounts alone (ProviderKeys.css); the fold tests find any folded group by it",
  "mq-landhow": "the merge queue's browser test measures its cards by it",
  picker: "the model row's name, in the kit's markup rules (settings-kit-r1-rules.test.ts)",
  reorder: "the Up and Down pair's name, in the kit's markup rules",
  "row-refused": "a refused model's line, in the kit's markup rules",
  "row-select": "the select row's name, in the kit's own tests",
  "row-switch": "styled in Models alone; the switch row's name, in the kit's markup rules",
  "toggle-text": "a switch's words, in the kit's markup rules",
};

const text = (() => {
  const read = new Map<string, string>();
  return (file: string): string => {
    if (!read.has(file)) read.set(file, readFileSync(file, "utf8"));
    return read.get(file)!;
  };
})();

const STATIC = /^(?:import|export)\s+(?!type\b)(?:[^;"']*?\sfrom\s*)?["'](\.[^"']+)["']/gm;
const LATER = /\bimport\(\s*(?:\/\*[^*]*\*\/\s*)?["'](\.[^"']+)["']\s*\)/g;
/** The files under src/ a file imports, by a pattern of imports. */
function importsOf(file: string, pattern: RegExp): string[] {
  const found = [...text(file).matchAll(pattern)].map((m) => resolve(dirname(file), m[1]!));
  return found.flatMap((p) => [p, `${p}.ts`, `${p}.tsx`, `${p}/index.ts`, `${p}/index.tsx`].filter((f) => f.startsWith(SRC) && /\.(tsx?|css)$/.test(f) && existsSync(f)).slice(0, 1));
}

/** Everything `entries` load, themselves included; `later`: what they load on demand too, but not through `known`. */
function reach(entries: readonly string[], known: ReadonlySet<string> = new Set(), later = false): Set<string> {
  const seen = new Set<string>();
  const queue = [...entries];
  for (let file = queue.pop(); file !== undefined; file = queue.pop()) {
    if (seen.has(file)) continue;
    seen.add(file);
    if (file.endsWith(".css")) continue;
    queue.push(...importsOf(file, STATIC));
    if (later && !known.has(file)) queue.push(...importsOf(file, LATER));
  }
  return seen;
}

/** A run-time part of a class. */
const ANY = "\0";
/** Every string an expression in a class attribute can come to, ANY where only the run knows. */
function stringsOf(node: ts.Node): string[] {
  if (ts.isStringLiteralLike(node)) return [node.text];
  if (ts.isJsxExpression(node)) return node.expression ? stringsOf(node.expression) : [""];
  if (ts.isParenthesizedExpression(node) || ts.isAsExpression(node)) return stringsOf(node.expression);
  if (ts.isConditionalExpression(node)) return [...stringsOf(node.whenTrue), ...stringsOf(node.whenFalse)];
  if (ts.isTemplateExpression(node))
    return node.templateSpans.reduce<string[]>((all, span) => all.flatMap((s) => stringsOf(span.expression).map((x) => s + x + span.literal.text)), [node.head.text]);
  if (ts.isBinaryExpression(node)) {
    const kind = node.operatorToken.kind;
    if (kind === ts.SyntaxKind.AmpersandAmpersandToken) return ["", ...stringsOf(node.right)];
    if (kind === ts.SyntaxKind.BarBarToken || kind === ts.SyntaxKind.QuestionQuestionToken) return [...stringsOf(node.left), ...stringsOf(node.right)];
  }
  // The kit's cls(…) joins its arguments with spaces.
  if (ts.isCallExpression(node) && node.expression.getText() === "cls") return node.arguments.flatMap(stringsOf);
  return [ANY];
}

/** The classes a component writes: its class and *Class attributes, and the names of each classList. */
const classesOf = (() => {
  const known = new Map<string, Set<string>>();
  return (file: string): Set<string> => {
    const had = known.get(file);
    if (had) return had;
    const out = new Set<string>();
    const add = (values: readonly string[]) => values.forEach((v) => v.split(/\s+/).forEach((c) => c.replaceAll(ANY, "") && out.add(c)));
    const visit = (node: ts.Node): void => {
      if (ts.isJsxAttribute(node) && node.initializer) {
        const name = node.name.getText();
        if (/^(class|[a-z]+Class)$/.test(name)) add(stringsOf(node.initializer));
        else if (name === "classList" && ts.isJsxExpression(node.initializer) && node.initializer.expression && ts.isObjectLiteralExpression(node.initializer.expression))
          add(node.initializer.expression.properties.flatMap((p) => (p.name && (ts.isIdentifier(p.name) || ts.isStringLiteral(p.name)) ? [p.name.text] : [])));
      }
      ts.forEachChild(node, visit);
    };
    visit(ts.createSourceFile(file, text(file), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX));
    known.set(file, out);
    return out;
  };
})();

const rulesOf = (css: string): Set<string> => new Set([...text(css).replace(/\/\*[\s\S]*?\*\/|"[^"]*"/g, "").matchAll(/\.([a-zA-Z][\w-]*)/g)].map((m) => m[1]!));
/** Whether a written class, with its run-time parts, can be this one. */
const names = (written: string, rule: string): boolean =>
  written.includes(ANY) ? new RegExp(`^${written.split(ANY).map((s) => s.replace(/[-]/g, "\\-")).join(".*")}$`).test(rule) : written === rule;

const isCss = (f: string) => f.endsWith(".css");
const isTsx = (f: string) => f.endsWith(".tsx") && !f.includes(".test.");
const FIRST = reach([at("main.tsx")]);
const DIALOG = reach([at("components/SettingsDialog.tsx")]);
const SHARED = new Set([...FIRST, ...DIALOG]);
const SCREENS = at("components/settings/screens.tsx");
const TABS = importsOf(SCREENS, LATER).filter(isTsx);
/** What is Settings' own: not in the app's first load, but for the form kit and the settings folder. */
const ours = (file: string): boolean => !FIRST.has(file) || /\/components\/(form|settings)\//.test(file);

const shown = (written: string): string => written.replaceAll(ANY, "…");
const usedHooks = new Set<string>();

test("the dialog's list of tabs is read, and the app's own stylesheet with it", () => {
  assert.equal(TABS.length, PAGES.length, "one screen for each tab of the rail");
  assert.ok(FIRST.has(at("design/base.css")) && DIALOG.has(at("components/SettingsDialog.css")));
});

for (const tab of TABS)
  test(`${relative(SRC, tab)}: each class it writes has a rule in a stylesheet loaded with it`, () => {
    const files = new Set([...reach([tab], SHARED, true), ...DIALOG]);
    const rules = [...new Set([...SHARED, ...files])].filter(isCss).map(rulesOf);
    const all = [...new Set(rules.flatMap((r) => [...r]))];
    const has = new Set(all);
    const bare: string[] = [];
    for (const file of [...files].filter((f) => isTsx(f) && ours(f)))
      for (const c of classesOf(file)) {
        if (c.includes(ANY) ? all.some((r) => names(c, r)) : has.has(c)) continue;
        if (c in HOOKS) usedHooks.add(c);
        else bare.push(`${shown(c)} (${relative(SRC, file)})`);
      }
    assert.deepEqual(bare.sort(), []);
  });

test("each class on the list of hooks is still written, and still has no rule", () => {
  assert.deepEqual(Object.keys(HOOKS).filter((c) => !usedHooks.has(c)), []);
});

test("each rule of a Settings stylesheet, and each settings-* rule of base.css, is for a class something writes", () => {
  const files = [...new Set([...FIRST, ...DIALOG, ...TABS.flatMap((t) => [...reach([t], SHARED, true)])])];
  const base = at("design/base.css");
  const written = [...new Set(files.filter(isTsx).flatMap((f) => [...classesOf(f)]))];
  const code = files.filter((f) => /\.tsx?$/.test(f)).map(text).join("\n");
  const dead = files
    .filter((f) => isCss(f) && (f === base || !FIRST.has(f)))
    .flatMap((f) => [...rulesOf(f)].filter((r) => (f !== base || r.startsWith("settings-")) && !written.some((c) => names(c, r)) && !new RegExp(`["'\` ]${r}["'\` ]`).test(code)).map((r) => `.${r} (${relative(SRC, f)})`));
  assert.deepEqual(dead.sort(), []);
});
