// Run: pnpm test server/settings-proof/read-point-extension-edits.test.ts
// Settings → Extensions' "Let {name} refuse edits" (`extension-edits` store, <state root>/extension-edits.json), one
// read point (rule R3): which extensions are switched off comes from server/extension-edits.ts editsInForce alone.
import { scratchAgentDir } from "../testing/scratch-agent-dir";
import assert from "node:assert/strict";
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { isSetting, placesOf, settingsList, STORES, type Setting, type Store } from "../../shared/settings";
import { editsInForce, extensionEditsFile, forgetEditsSwitch, mayRefuseEdits, setMayRefuseEdits } from "../extension-edits";
import { handEdit, importersOf, productSources, reachBeyond } from "./read-point.test.helper";

const SETTINGS = settingsList().filter((d): d is Setting => isSetting(d) && d.store === "extension-edits");
const ID = "extensions.edits";
const OWNER = "server/extension-edits.ts";
delete process.env.SOVA_EXTENSIONS_FILE;
writeFileSync(join(scratchAgentDir, "sova", "extensions.json"), JSON.stringify({ version: 1, extensions: [{ id: "guard", title: "Guard", api: "http://127.0.0.1:1", asks: ["edit"] }] }));

test("the store is the declared one, and its owner the read point's module", () => {
  assert.equal((STORES["extension-edits"] as Store).owner, OWNER);
  assert.deepEqual(SETTINGS.map((d) => d.id), [ID]);
});

test("the switch and a hand edit are read afresh; anything that isn't the list switches none off", () => {
  rmSync(extensionEditsFile(), { force: true });
  assert.deepEqual(editsInForce()[ID], { value: {}, why: "default", stored: undefined });
  assert.equal(mayRefuseEdits("guard"), true);
  setMayRefuseEdits("guard", false);
  assert.equal(mayRefuseEdits("guard"), false);
  assert.equal(mayRefuseEdits("other"), true);
  assert.equal(editsInForce()[ID].why, "stored");
  setMayRefuseEdits("guard", true);
  assert.equal(mayRefuseEdits("guard"), true);
  setMayRefuseEdits("guard", false);
  const edited = handEdit(extensionEditsFile(), (doc) => ({ ...doc, off: { other: (doc as { off: { guard: unknown } }).off.guard } }), () => [mayRefuseEdits("guard"), mayRefuseEdits("other")]);
  assert.deepEqual([edited.before, edited.after], [[false, true], [true, false]], "edited by hand");
  forgetEditsSwitch("other");
  forgetEditsSwitch("guard");
  assert.deepEqual(JSON.parse(readFileSync(extensionEditsFile(), "utf8")), { version: 1, off: {} });
  for (const text of ["not json", "null", "[]", '{"version":2,"off":{"guard":{}}}', '{"version":1,"off":["guard"]}', '{"version":1}']) {
    writeFileSync(extensionEditsFile(), text);
    assert.deepEqual([editsInForce()[ID].value, mayRefuseEdits("guard")], [{}, true], text);
  }
  assert.throws(() => setMayRefuseEdits("nobody", false), /No such extension/);
  rmSync(extensionEditsFile(), { force: true });
});

test("only the owner opens the file, and every reader is a declared place or shows the row", () => {
  const sources = productSources();
  const module = "server/extension-edits";
  const readers = ["editsInForce", "mayRefuseEdits"];
  assert.deepEqual(reachBeyond(sources, OWNER, { readPoint: readers, any: ["EditsInForce"], per: { "server/extension-routes.ts": { names: ["setMayRefuseEdits"] }, "server/extension-loader.ts": { names: ["forgetEditsSwitch"] } } }), []);
  const naming = sources.filter((f) => f.path !== OWNER && /["'`](?:[^"'`\n]*\/)?extension-edits\.json["'`]/.test(f.text)).map((f) => f.path);
  assert.deepEqual(naming, ["shared/settings/stores.ts"]);
  const places = new Set(SETTINGS.flatMap((d) => placesOf(d).flatMap((p) => p.by ?? [])));
  assert.deepEqual(importersOf(sources, module, readers).filter((m) => m !== OWNER && !places.has(m)), ["server/extension-routes.ts"]);
});
