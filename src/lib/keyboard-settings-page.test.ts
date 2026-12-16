// Settings → Keyboard when a set holds older defaults than this Sova's, drawn by the real component: every .tsx under
// src/ compiled as Vite compiles it (babel-preset-solid) for Solid's server renderer, so the page is read as text with
// no DOM (as overseer-card-rows.test.ts). What a press does is in keyboard-defaults.test.ts and
// keyboard-sets-saving.test.ts. An older release is stood in by the set's saved `defaults`.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { after, test } from "node:test";
import ts from "typescript";

const req = createRequire(createRequire(import.meta.url).resolve("vite-plugin-solid"));
const babel = req("@babel/core") as { transformSync(code: string, o: Record<string, unknown>): { code?: string | null } | null };
const solidPreset = req.resolve("babel-preset-solid");
type LoaderBuild = { onLoad(o: { filter: RegExp }, fn: (a: { path: string }) => { contents: string; loader: "js" }): void };
const { plugin } = (globalThis as unknown as { Bun: { plugin(p: { name: string; setup(build: LoaderBuild): void }): void } }).Bun;
plugin({
  name: "solid-ssr-tsx",
  setup(build) {
    build.onLoad({ filter: /\/src\/.*\.css$/ }, () => ({ contents: "", loader: "js" }));
    build.onLoad({ filter: /\/src\/.*\.tsx$/ }, ({ path }) => {
      const stripped = ts.transpileModule(readFileSync(path, "utf8"), {
        fileName: path,
        compilerOptions: { jsx: ts.JsxEmit.Preserve, target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.ESNext, verbatimModuleSyntax: false },
      }).outputText;
      const out = babel.transformSync(stripped, { filename: path.replace(/\.tsx$/, ".jsx"), babelrc: false, configFile: false, presets: [[solidPreset, { generate: "ssr", hydratable: false }]] });
      return { contents: out!.code!, loader: "js" };
    });
  },
});

const { createComponent } = await import("solid-js");
const { renderToString } = await import("solid-js/web");
const { KEY_DEFAULTS } = await import("../../shared/key-defaults");
const ks = await import("./keyboard-sets");
const { dismissMoved } = await import("./keyboard-edits");
const { KeyboardSettingsSection } = await import("../components/KeyboardSettings");
type KeyboardSetsAnswer = import("../../shared/keyboard-sets").KeyboardSetsAnswer;
type KeyboardSet = import("../../shared/keyboard-sets").KeyboardSet;

let answer: KeyboardSetsAnswer;
const realFetch = globalThis.fetch;
globalThis.fetch = (async () => new Response(JSON.stringify(answer), { status: 200, headers: { "content-type": "application/json" } })) as unknown as typeof fetch;
after(() => void (globalThis.fetch = realFetch));

let revision = 0;
async function page(set: Partial<KeyboardSet>, state: KeyboardSetsAnswer["state"] = "ok"): Promise<string> {
  answer = { state, revision: ++revision, document: { sets: [{ id: "default", name: "Default", defaults: { ...KEY_DEFAULTS }, overrides: {}, ...set }] } };
  await ks.loadKeyboardSets();
  return renderToString(() => createComponent(KeyboardSettingsSection, {}));
}
const text = (html: string) => html.replace(/<!--[^>]*-->/g, "").replace(/<[^>]+>/g, " ").replace(/&#39;|&apos;/g, "'").replace(/\s+/g, " ");
const times = (s: string, what: string) => s.split(what).length - 1;

test("a set on older defaults: the line with its count and two buttons, the note on each row, and Reset naming the new key", async () => {
  const html = await page({ defaults: { ...KEY_DEFAULTS, "session.new": "Alt+J", "chat.focus": "Alt+Z" }, overrides: { "settings.open": "Alt+Y" } });
  const t = text(html);
  assert.match(t, /Sova's defaults have changed for 2 keys since Default was saved\. Your keys haven't moved\. Show Them Dismiss/);
  assert.match(t, /Starts a new session, from anywhere\. Sova's default is now Alt\+N\. Alt\+J Back to Alt\+N/);
  assert.match(t, /Sova's default is now no key\. Alt\+Z Back to No Key/);
  assert.equal(times(t, "Sova's default is now"), 2);
  assert.match(html, /aria-label="Back to Alt\+N: reset the key for New session"/);
  // A key the person chose keeps plain Reset.
  assert.match(html, /aria-label="Reset the key for Settings \(back to Alt\+,\)"/);
  assert.match(t, /Alt\+Y Reset /);
});

test("one key: the singular; none: no line, no note, and Reset All Keys unavailable", async () => {
  assert.match(text(await page({ defaults: { ...KEY_DEFAULTS, "session.new": "Alt+J" } })), /have changed for 1 key since/);
  const html = await page({});
  assert.doesNotMatch(text(html), /have changed for|Sova's default is now|Show Them|Back to/);
  assert.match(html, /<button[^>]*disabled[^>]*title="Every key in Default is Sova's default, on every system\."/);
});

test("dismissed: the line goes and the rows keep their notes", async () => {
  await page({ defaults: { ...KEY_DEFAULTS, "session.new": "Alt+J" } });
  dismissMoved(ks.keyboardSets()!.sets[0]!);
  const t = text(renderToString(() => createComponent(KeyboardSettingsSection, {})));
  assert.doesNotMatch(t, /have changed for/);
  assert.match(t, /Sova's default is now Alt\+N\. Alt\+J Back to Alt\+N/);
});

test("keys saved by a newer Sova: nothing about defaults, and nothing to reset", async () => {
  const html = await page({ defaults: { ...KEY_DEFAULTS, "go.usage": "g u" } }, "newer");
  assert.match(text(html), /saved by a newer Sova/);
  assert.doesNotMatch(text(html), /have changed for|Sova's default is now/);
  const buttons = [...html.matchAll(/<button.*?<\/button>/gs)].map((m) => text(m[0]).trim());
  assert.ok(buttons.includes("Alt+N"), "the check sees the page's buttons");
  assert.deepEqual(buttons.filter((b) => /Show|Dismiss|Back to|Reset|Undo|Set$/.test(b)), []);
});
