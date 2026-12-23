// The rule (AGENTS.md "Commands and extensibility", agents/server/commands/overview.md): extension content
// is data Sova draws or a walled-off frame; the one exception is the extension's own page, which its page
// view and New Session's tab show. Read from the source, for both: each draws one frame, the extension's own
// `/ext/<id>/`, hears messages only through its parser (origin and source checked: parseTabMessage,
// parseExtMessage) and posts only to Sova's own origin, at every place that posts (a start's answer among them).
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

const read = (f: string) => readFileSync(join(import.meta.dirname, "..", "components", f), "utf8");
const count = (src: string, re: RegExp) => src.match(re)?.length ?? 0;

/** Each call of `name(…)` in `src`, its argument text with nested parentheses kept whole. */
function callsOf(src: string, name: string): string[] {
  const out: string[] = [];
  for (let at = src.indexOf(`${name}(`); at >= 0; at = src.indexOf(`${name}(`, at + 1)) {
    let depth = 0;
    for (let i = at + name.length; i < src.length; i++) {
      if (src[i] === "(") depth++;
      else if (src[i] === ")" && --depth === 0) {
        out.push(src.slice(at + name.length + 1, i));
        break;
      }
    }
  }
  return out;
}
/** The places that post to a window and name another origin than Sova's own (or none). */
const postsElsewhere = (src: string) => callsOf(src, "postMessage").filter((args) => !/,\s*location\.origin\s*$/.test(args));

const views = [
  { file: "NewSessionDialog.tsx", parser: /parseTabMessage\(event, \{ origin: location\.origin, frames \}\)/, src: /src=\{extFrameSrc\(t\.extension, t\.route\)\}/ },
  { file: "ExtensionView.tsx", parser: /parseExtMessage\(event, \{ origin: location\.origin, frame: frame\?\.contentWindow \}\)/, src: /src=\{untrack\(place\.src\)\}/ },
];

test("the rule's check catches a post to any origin", () => {
  assert.deepEqual(postsElsewhere(`a.postMessage(m, location.origin); b?.postMessage(f(x, y), "*"); c.postMessage(m)`), [`f(x, y), "*"`, "m"]);
});

test("the page view's frame src is the extension's own page", () => {
  assert.match(read("ExtensionView.tsx"), /const place = createExtFrame\(untrack\(\(\) => props\.id\), untrack\(\(\) => props\.sub\)\)/);
  assert.match(read("../lib/ext-frame.ts"), /const src = \(\) => extFrameSrc\(id, sub\(\)\);/);
});

for (const v of views) {
  test(`${v.file}: one frame, the extension's own page, and nothing else draws its markup`, () => {
    const src = read(v.file);
    assert.equal(count(src, /<iframe[\s>]/g), 1, "one frame");
    assert.match(src, v.src);
    assert.doesNotMatch(src, /innerHTML|outerHTML|insertAdjacentHTML|srcdoc/);
  });

  test(`${v.file}: its frame is heard only through the checked parser, and every post goes to Sova's own origin`, () => {
    const src = read(v.file);
    assert.match(src, v.parser);
    assert.equal(count(src, /addEventListener\("message"/g), 1, "one listener for the frame's messages");
    assert.ok(callsOf(src, "postMessage").length > 0);
    assert.deepEqual(postsElsewhere(src), []);
  });
}

// One session start at a time in the whole page (src/lib/start-session-sova.ts startLock): an extension's start takes
// it through sovaStart, and every scratch start in the page's code runs inside the lock too, so neither can begin
// while the other runs. Read from the source: a new scratch start that skips the lock fails here.
const srcRoot = join(import.meta.dirname, "..");
const sources = (dir: string): string[] =>
  readdirSync(join(srcRoot, dir), { withFileTypes: true }).flatMap((d) =>
    d.isDirectory() ? sources(join(dir, d.name)) : /\.tsx?$/.test(d.name) && !d.name.includes(".test.") ? [join(dir, d.name)] : [],
  );
/** The [start, end) of each call's arguments of `name(…)`. */
function argSpans(src: string, name: string): [number, number][] {
  const out: [number, number][] = [];
  for (let at = src.indexOf(`${name}(`); at >= 0; at = src.indexOf(`${name}(`, at + 1)) {
    let depth = 0;
    for (let i = at + name.length; i < src.length; i++) {
      if (src[i] === "(") depth++;
      else if (src[i] === ")" && --depth === 0) {
        out.push([at + name.length + 1, i]);
        break;
      }
    }
  }
  return out;
}
/** Each use of `name` in a file outside every lock's arguments (imports and its definition left out). */
function unlocked(src: string, name: string): number[] {
  const spans = [...argSpans(src, "lockedStart"), ...argSpans(src, "startLock.run")];
  const out: number[] = [];
  for (let at = src.search(new RegExp(`\\b${name}\\b`)); at >= 0; ) {
    const line = src.slice(src.lastIndexOf("\n", at) + 1, src.indexOf("\n", at));
    // An import (one line, or a name alone on a line of a long one) or the definition itself.
    const declared = /^\s*(import\b|export const \w+ =)/.test(line) || /^\s*\w+,?\s*$/.test(line);
    if (!declared && !spans.some(([a, b]) => at >= a && at < b)) out.push(at);
    const next = src.slice(at + name.length).search(new RegExp(`\\b${name}\\b`));
    at = next < 0 ? -1 : at + name.length + next;
  }
  return out;
}

test("the rule's check catches a scratch start outside the lock", () => {
  assert.equal(unlocked(`await lockedStart(() => createScratchSession(h)); startLock.run(async () => { await createScratchSession(); });`, "createScratchSession").length, 0);
  assert.equal(unlocked(`const s = await createScratchSession(); lockedStart(f);`, "createScratchSession").length, 1);
});

test("every scratch start in the page runs inside the page's one start lock, and extension starts take it through sovaStart", () => {
  const found: string[] = [];
  for (const f of sources(".")) {
    const src = readFileSync(join(srcRoot, f), "utf8");
    if (src.includes("createScratchSession") && unlocked(src, "createScratchSession").length > 0) found.push(f);
  }
  assert.deepEqual(found, []);
  assert.match(readFileSync(join(srcRoot, "lib", "start-session-sova.ts"), "utf8"), /export const sovaStart = createStartGuard\(sovaStartApi, startLock\)/);
});
