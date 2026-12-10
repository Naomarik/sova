// The rule (AGENTS.md "Commands and extensibility", agents/server/commands/overview.md): extension content
// is data Sova draws or a walled-off frame; the one exception is the extension's own page, which New
// Session's tab also shows. Read from the source: the dialog's only frame loads the extension's own
// `/ext/<id>/` (extFrameSrc), takes messages only through parseTabMessage (origin and source checked) and
// posts only to Sova's own origin.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

const src = readFileSync(join(import.meta.dirname, "..", "components", "NewSessionDialog.tsx"), "utf8");
const count = (re: RegExp) => src.match(re)?.length ?? 0;

test("New Session's one frame is the extension's own page, and nothing else draws its markup", () => {
  assert.equal(count(/<iframe[\s>]/g), 1, "one frame");
  assert.match(src, /src=\{extFrameSrc\(t\.extension, t\.route\)\}/, "it loads /ext/<id>/ only");
  assert.doesNotMatch(src, /innerHTML|outerHTML|insertAdjacentHTML|srcdoc/);
});

test("its messages are checked, and Sova never posts to any origin but its own", () => {
  assert.match(src, /parseTabMessage\(event, \{ origin: location\.origin, frames \}\)/);
  assert.equal(count(/postMessage\(/g), 1, "one place posts");
  assert.match(src, /postMessage\(message, location\.origin\)/);
  assert.doesNotMatch(src, /postMessage\([^)]*"\*"/);
});
