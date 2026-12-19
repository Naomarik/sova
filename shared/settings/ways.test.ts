// The ways into Settings (shared/settings/ways.ts) held to the code both ways: every module that calls the page's opener
// or carries a `#/settings` address is a way listed there, and each way listed opens the screens it says, from modules
// that exist. The screens are today's tabs, in their order, so a way naming a tab names a declared screen.
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { test } from "node:test";
import { SETTINGS_TABS } from "../../src/lib/settings-nav";
import { SCREENS } from "./declare";
import { WAYS, WAY_KINDS, WAY_PARTS } from "./ways";

const ROOT = join(import.meta.dirname, "..", "..");
function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (name === "node_modules" || name.startsWith(".")) return [];
    return statSync(p).isDirectory() ? files(p) : /\.tsx?$/.test(name) && !/\.test\.|test\.helper|test-fixtures/.test(name) ? [p] : [];
  });
}
/** A module's code without its comments (a comment naming an address or the opener opens nothing). */
const code = (t: string) => t.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`\\])\/\/.*$/gm, "$1");
const sources = ["src", "server", "shared", "pi-config/extensions"].flatMap((d) => files(join(ROOT, d))).map((p) => ({ path: relative(ROOT, p), text: code(readFileSync(p, "utf8")) }));
const text = (path: string) => sources.find((s) => s.path === path)?.text ?? "";
/** Where the opener is defined (and openProfiles opens Profiles through it): not a way of its own. */
const OPENER_HOME = "src/lib/settings-nav.ts";
/** The modules that read any address (the page's hash and its parsers): an address way to one screen is written elsewhere. */
const READS_ANY = ["src/lib/settings-nav.ts", "src/lib/settings/address.ts", "src/App.tsx"];
const CALL = /\bopen(?:Settings|Profiles)\(/;
const ADDRESS = /["'`]#\/settings(?:[/"'`])/;
const listed = new Set(WAYS.flatMap((w) => w.by));

test("the screens are today's tabs, in their order", () => {
  assert.deepEqual([...SCREENS], [...SETTINGS_TABS]);
});

test("each way is well formed: its id, kind, parts and screens known, its modules there", () => {
  const ids = WAYS.map((w) => w.id);
  assert.deepEqual(ids.filter((id, i) => ids.indexOf(id) !== i), [], "ids repeat");
  for (const w of WAYS) {
    assert.match(w.id, /^[a-z][a-z0-9-]*(?:\.[a-z0-9-]+)*$/, w.id);
    assert.ok((WAY_KINDS as readonly string[]).includes(w.kind), `${w.id}: kind ${w.kind}`);
    assert.ok(w.label.trim(), `${w.id}: no label`);
    assert.ok(w.opens.length > 0 && w.opens.every((s) => s === "any" || (SCREENS as readonly string[]).includes(s)), `${w.id}: opens ${w.opens.join(", ")}`);
    assert.ok((w.at ?? []).every((p) => (WAY_PARTS as readonly string[]).includes(p)), `${w.id}: at ${w.at?.join(", ")}`);
    assert.ok(w.by.length > 0, `${w.id}: no module`);
    for (const m of w.by) assert.ok(existsSync(join(ROOT, m)), `${w.id}: ${m} isn't there`);
  }
});

test("every module that opens Settings is a way listed", () => {
  const openers = sources.filter((s) => s.path !== OPENER_HOME && CALL.test(s.text)).map((s) => s.path);
  assert.ok(openers.length > 20, "the scan finds today's openers");
  assert.deepEqual(openers.filter((p) => !listed.has(p)), [], "opens Settings and no way lists it: add it to shared/settings/ways.ts");
});

test("every module that carries a #/settings address is an address way", () => {
  const addressed = new Set(WAYS.filter((w) => w.kind === "address").flatMap((w) => w.by));
  const carriers = sources.filter((s) => s.path !== "shared/settings/ways.ts" && ADDRESS.test(s.text)).map((s) => s.path);
  assert.ok(carriers.includes("server/outreach/health.ts"), "the scan finds today's addresses");
  assert.deepEqual(carriers.filter((p) => !addressed.has(p)), [], "carries a #/settings address and no address way lists it");
});

test("each opener opens the screens it names, from its own modules", () => {
  const opensHere = (screen: string, t: string) =>
    t.includes(`openSettings("${screen}"`) || (screen === "profiles" && t.includes("openProfiles(")) || (screen === "general" && t.includes("openSettings()"));
  const bad = WAYS.filter((w) => w.kind === "opener").flatMap((w) => {
    const texts = w.by.map(text);
    const noCall = w.by.filter((m) => !CALL.test(text(m)));
    const missing = w.opens.filter((s) => s === "any" || !texts.some((t) => opensHere(s, t)));
    return [...noCall.map((m) => `${w.id}: ${m} opens nothing`), ...missing.map((s) => `${w.id}: nothing opens ${s}`)];
  });
  assert.deepEqual(bad, []);
});

test("each address to one screen is written where the way says", () => {
  const bad = WAYS.filter((w) => w.kind === "address").flatMap((w) => {
    const carriers = w.by.filter((m) => !READS_ANY.includes(m) && ADDRESS.test(text(m)));
    return w.opens.filter((s) => s !== "any" && carriers.length > 0 && !carriers.some((m) => text(m).includes(`#/settings/${s}`))).map((s) => `${w.id}: no #/settings/${s} in ${carriers.join(", ")}`);
  });
  assert.deepEqual(bad, []);
});
