// Run: pnpm test -- server/settings-proof/registry-totals.test.ts
// The settings registries: the proof's reviewed lists are one category file per kind (settings-proof/<registry>.json)
// keyed by SCREENS in order, and every per-screen folder holds exactly one file per screen or store (a missing file
// and a stray one both fail; the loaders skip a missing file quietly). Each registry holds what it must, by content:
// what pending, none and restart hold is checked by bindings.test.ts both ways, and parity.test.ts checks the
// inventory.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { SCREENS, STORE_IDS, type Screen } from "../../shared/settings";
import { PARITY_FILE_SCREENS, parityFiles } from "../../shared/settings/parity-files.test.helper";
import { localPartsFiles } from "../../shared/settings/action-parts.test.helper";
import { buildScreenProofs, SCREEN_PROOFS, type ScreenProof } from "./parts.test.helper";
import { ownerFiles, storeOwnerFiles } from "../settings-owners.test.helper";
import { NOT_PLACES_SCREENS, notPlacesFiles, readerFiles } from "../settings-readers/registry.test.helper";
import { projectEntryFiles, readReferencesSnapshot, screenOnlyFiles, sovaEntryFiles } from "../../shared/settings/references-files.test.helper";
import { SOVA_SETTING_IDS, SCREEN_ONLY_SETTINGS } from "../../shared/sova-settings-reference";
import { SETTING_IDS } from "../../shared/settings-reference";
import { parseRegistry, readRegistry, topLevelKeys } from "./registry.test.helper";

const read = <T>(path: string): T => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8")) as T;

test("shared/settings/parity has one file per screen and shell/ways", () => {
  assert.deepEqual(parityFiles(), [...PARITY_FILE_SCREENS].map((s) => `${s}.json`).sort());
});

test("shared/settings/action-parts/local has one file per screen", () => {
  assert.deepEqual(localPartsFiles(), [...SCREENS].map((s) => `${s}.test.helper.ts`).sort());
});

test("server/settings-proof's screen metadata covers its split parts and required worlds, and the folders hold exactly those files", () => {
  assert.deepEqual(Object.keys(SCREEN_PROOFS), [...SCREENS]);
  const split = SCREENS.filter((s) => SCREEN_PROOFS[s]!.parts !== "single").sort();
  assert.deepEqual(readdirSync(join(import.meta.dirname, "parts")).sort(), split.map((s) => `${s}.test.helper.ts`));
  const worlds = SCREENS.filter((s) => SCREEN_PROOFS[s]!.world === "required").sort();
  assert.deepEqual(readdirSync(join(import.meta.dirname, "worlds")).sort(), worlds.map((s) => `${s}.test.helper.ts`));
});

test("the screen proof metadata fails closed on a missing, unknown or duplicate screen and on an unknown or duplicate part or marker", () => {
  const base: ScreenProof = { parts: "single", world: "none", setup: "none" };
  const entries = (overrides: Partial<Record<Screen, ScreenProof>>): [Screen, ScreenProof][] => SCREENS.map((screen) => [screen, overrides[screen] ?? base]);
  assert.throws(() => buildScreenProofs([]), /has no metadata/);
  assert.throws(() => buildScreenProofs([["bogus" as Screen, base]]), /unknown screen/);
  assert.throws(() => buildScreenProofs([["general", base], ["general", base]]), /listed twice/);
  assert.throws(() => buildScreenProofs(entries({ general: { parts: {}, world: "none", setup: "none" } })), /no PARTS entries/);
  assert.throws(() => buildScreenProofs(entries({ general: { parts: { "accounts.add-login": [[]] }, world: "none", setup: "none" } })), /does not name one of its settings/);
  assert.throws(() => buildScreenProofs(entries({ general: { parts: "single", world: "bogus" as never, setup: "none" } })), /unknown world marker/);
  assert.throws(() => buildScreenProofs(entries({ general: { parts: "single", world: "none", setup: "bogus" as never } })), /unknown setup/);
});

test("server/settings-owners has one owner file per screen and one store file per store", () => {
  assert.deepEqual(ownerFiles(), [...SCREENS].map((s) => `${s}.test.helper.ts`).sort());
  assert.deepEqual(storeOwnerFiles(), [...STORE_IDS].map((s) => `${s}.test.helper.ts`).sort());
});

test("server/settings-readers has one reader file per store and one not-places file per screen plus shared", () => {
  assert.deepEqual(readerFiles(), [...STORE_IDS].map((s) => `${s}.test.helper.ts`).sort());
  assert.deepEqual(notPlacesFiles(), [...NOT_PLACES_SCREENS].map((s) => `${s}.test.helper.ts`).sort());
});

test("shared/settings/references has one file per reference section", () => {
  const prefixes = (ids: readonly string[]) => [...new Set(ids.map((id) => id.split(".")[0]))].map((p) => `${p}.json`).sort();
  assert.deepEqual(sovaEntryFiles(), prefixes(SOVA_SETTING_IDS));
  assert.deepEqual(projectEntryFiles(), prefixes(SETTING_IDS));
  assert.deepEqual(screenOnlyFiles(), Object.keys(SCREEN_ONLY_SETTINGS).map((k) => `${k}.json`).sort());
});

test("shared/settings/references snapshots hold every reference entry", () => {
  const snapshot = readReferencesSnapshot() as { sova: { entries: Record<string, unknown> }; project: { entries: Record<string, unknown> } };
  assert.deepEqual(Object.keys(snapshot.sova.entries).sort(), [...SOVA_SETTING_IDS].sort(), "Sova reference entries");
  assert.deepEqual(Object.keys(snapshot.project.entries).sort(), [...SETTING_IDS].sort(), "project reference entries");
});

test("settings-proof's reviewed registries hold one entry list per screen, keyed in SCREENS order, and every entry names that screen's setting", () => {
  for (const name of ["pending", "none", "restart"] as const) {
    const { keys, body } = parseRegistry(name);
    assert.deepEqual(keys, [...SCREENS], `settings-proof/${name}.json: top-level keys are every screen once, in SCREENS order (missing, stray, duplicate or reordered)`);
    assert.deepEqual(Object.keys(body), [...SCREENS], `settings-proof/${name}.json: parsed keys are the same every screen once, in SCREENS order`);
    for (const screen of SCREENS) {
      const entries = body[screen];
      assert.ok(Array.isArray(entries) && entries.every((e) => typeof e === "string" && e.length > 0), `settings-proof/${name}.json: ${screen} holds a list of non-empty strings`);
      for (const entry of entries as string[])
        assert.ok(entry.startsWith(`${screen}.`), `settings-proof/${name}.json: ${JSON.stringify(entry)} is filed under ${screen}, but does not name one of its settings`);
    }
  }
});

test("the registry key reader keeps a repeated screen key, so JSON.parse's overwrite can't hide it", () => {
  assert.deepEqual(topLevelKeys('{"general": [], "general": ["general.summary-line × page"]}'), ["general", "general"]);
});

test("no reviewed registry lists a line twice, across its screens", () => {
  for (const name of ["pending", "none", "restart"] as const) {
    const lines = readRegistry(name);
    assert.deepEqual(lines.filter((l, i) => lines.indexOf(l) !== i), [], `settings-proof/${name}.json: a line in two screens, or twice in one`);
  }
});
