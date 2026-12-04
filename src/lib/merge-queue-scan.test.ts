// The Private names and secrets scan's setting, as words: the Settings row's three positions, what's in effect and
// where it comes from, what a save and a clear say, and the Private names row beside it.
import assert from "node:assert/strict";
import { test } from "node:test";
import { namesRowWords, SCAN_HINT, SCAN_LABEL, SCAN_LEVELS, scanClearedWords, scanInEffectWords, scanOf, scanSavedWords, type ScanLevel } from "./merge-queue-scan";

test("three positions, the default first, each with its own label and hint", () => {
  assert.deepEqual(SCAN_LEVELS.map((m) => SCAN_LABEL[m]), ["Names and secrets", "Secrets only", "Off"]);
  assert.equal(new Set(SCAN_LEVELS.map((m) => SCAN_HINT[m])).size, 3);
});

test("a view with no scan setting reads names and secrets, from Sova's default", () => {
  for (const v of [undefined, null, {}, { landing: {} }]) assert.deepEqual(scanOf(v as never), { effective: "names-and-secrets", from: "default" });
  assert.equal(scanInEffectWords(scanOf(undefined)), "Names and secrets · Sova's default");
});

test("the in-effect line names its source, and an override names the project file's position it overrides", () => {
  assert.equal(scanInEffectWords({ effective: "off", from: "project", project: "off" }), "Off · project file");
  assert.equal(scanInEffectWords({ effective: "secrets-only", from: "computer", project: "off" }), "Secrets only · this computer, overrides project: Off");
  // The project file sets nothing: the override names the default it overrides.
  assert.equal(scanInEffectWords({ effective: "off", from: "computer" }), "Off · this computer, overrides Sova's default");
});

test("a save names the position and where it went; every answer says when it applies", () => {
  const target = "main";
  const lines = [
    scanSavedWords("off", { where: "computer" }),
    scanSavedWords("secrets-only", { where: "project", state: "saved", commit: "0123456789abcdef", target }),
    scanSavedWords("secrets-only", { where: "project", state: "waiting", target }),
    scanSavedWords("secrets-only", { where: "project", state: "waiting", release: "release v0.20.0", target }),
    scanSavedWords("names-and-secrets", { where: "project", state: "requested", target }),
  ];
  assert.equal(lines[0], "Scan: Off on this computer, from the next run and the next push.");
  assert.equal(lines[1], "Scan: Secrets only saved to main as 0123456; it applies from the next run.");
  assert.match(lines[2]!, /when the current branch finishes/);
  assert.match(lines[3]!, /once release v0\.20\.0 is published or cancelled/);
  assert.match(lines[4]!, /once it's merged into main/);
  for (const l of lines) assert.match(l, /next run|finishes|cancelled|merged/);
});

test("clearing the override names what applies again", () => {
  assert.equal(scanClearedWords({ project: "secrets-only" }), "Cleared this computer's choice. Secrets only applies from the next run and the next push.");
  assert.equal(scanClearedWords({}), "Cleared this computer's choice. Names and secrets applies from the next run and the next push.");
});

test("the Private names row says the list isn't matched exactly when the scan doesn't match names", () => {
  const set = { setUp: true, count: 1 };
  const cases: [ScanLevel, boolean][] = [["names-and-secrets", false], ["secrets-only", true], ["off", true]];
  for (const [mode, notMatched] of cases) assert.equal(/not matched/.test(namesRowWords(set, mode)), notMatched, mode);
  assert.equal(namesRowWords(set, "names-and-secrets"), "Set up · 1 name");
  assert.equal(namesRowWords({ setUp: true, count: 3 }, "secrets-only"), "Set up · 3 names · not matched while the scan is secrets only");
  assert.equal(namesRowWords({ setUp: false, count: 0 }, "off"), "Not set up · not matched while the scan is off");
});
