// The rule (AGENTS.md "Commands and extensibility", agents/server/commands/overview.md): an extension's own page runs
// unsandboxed in three places and no other: its page view, New Session's tab and the session pane's tab. Read from the
// source: a fourth frame of `/ext/<id>/` fails here, and so does a session pane that keeps extensions' tabs apart from
// Sova's own. The page view's and New Session's frames are held by ns-ext-tab-rule.test.ts.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

const root = join(import.meta.dirname, "..");
const sources = (dir: string): string[] =>
  readdirSync(join(root, dir), { withFileTypes: true }).flatMap((d) =>
    d.isDirectory() ? sources(join(dir, d.name)) : /\.tsx?$/.test(d.name) && !d.name.includes(".test.") ? [join(dir, d.name)] : [],
  );
const code = (f: string) => readFileSync(join(root, f), "utf8").replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, "");
const count = (src: string, re: RegExp) => src.match(re)?.length ?? 0;

test("an extension's page is framed in three places and no other", () => {
  const framing = sources(".").filter((f) => {
    const src = code(f);
    return /<iframe[\s>]|createElement\("iframe"\)/.test(src) && /extFrameSrc|createExtFrame|\/ext\//.test(src);
  });
  assert.deepEqual(framing.sort(), ["components/ExtensionView.tsx", "components/NewSessionDialog.tsx", "components/SessionExtTab.tsx"]);
});

test("only the session pane draws that frame", () => {
  assert.deepEqual(sources(".").filter((f) => /SessionExtTabFrame|\/SessionExtTab["']/.test(code(f))).sort(), ["components/SessionExtTab.tsx", "components/SessionPane.tsx"]);
});

test("the session pane's frame loads the extension's own page, tells only Sova's origin, and hears nothing", () => {
  const src = code("components/SessionExtTab.tsx");
  assert.equal(count(src, /<iframe[\s>]/g), 1);
  assert.match(src, /const src = untrack\(\(\) => extFrameSrc\(props\.tab\.extension, /);
  assert.match(src, /src=\{src\}/);
  assert.doesNotMatch(src, /innerHTML|outerHTML|insertAdjacentHTML|srcdoc/);
  assert.equal(count(src, /postMessage\(/g), 1);
  assert.match(src, /postMessage\(\{[^}]*\}, location\.origin\)/);
  assert.doesNotMatch(src, /addEventListener|onmessage|onMessage/, "whatever the frame posts, nothing here listens");
});

test("Sova's tabs and extensions' are one list, drawn by one strip and one panel", () => {
  const src = code("components/SessionPane.tsx");
  assert.equal(count(src, /role="tablist"/g), 1);
  assert.equal(count(src, /role="tab"/g), 1, "one button draws every tab");
  assert.equal(count(src, /role="tabpanel"/g), 1);
  assert.match(src, /<For each=\{drawn\(\)\}>\{\(id\) => entryOf\(id\)!\.draw\(/, "the panel is what the chosen entry draws");
  assert.doesNotMatch(src, /<iframe[\s>]|<Match[\s>]/, "no lane of its own for either kind");
});
