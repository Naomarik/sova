// Run: pnpm test -- server/settings-proof/registry-totals.test.ts
// The settings registries split into one file per screen or store: each folder holds exactly one file per screen or
// store (a missing file and a stray one both fail; the loaders skip a missing file quietly), and each registry holds
// what it must, by content. The split itself was checked with today's totals pinned (6714f557f); those fixed numbers
// are gone since, so that closing a pending line or changing a follower edits only its own screen's file. What each
// registry holds is checked by its own test (bindings.test.ts both ways for pending, none and restart; parity.test.ts
// for the inventory).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { SCREENS, STORE_IDS } from "../../shared/settings";
import { PARITY_FILE_SCREENS, parityFiles } from "../../shared/settings/parity-files.test.helper";
import { localPartsFiles } from "../../shared/settings/action-parts.test.helper";
import { partsFiles } from "./parts.test.helper";
import { ownerFiles, storeOwnerFiles } from "../settings-owners.test.helper";
import { NOT_PLACES_SCREENS, notPlacesFiles, readerFiles } from "../settings-readers/registry.test.helper";
import { projectEntryFiles, readReferencesSnapshot, screenOnlyFiles, sovaEntryFiles } from "../../shared/settings/references-files.test.helper";
import { SOVA_SETTING_IDS, SCREEN_ONLY_SETTINGS } from "../../shared/sova-settings-reference";
import { SETTING_IDS } from "../../shared/settings-reference";
import { readRegistry, registryFiles } from "./registry.test.helper";

const read = <T>(path: string): T => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8")) as T;

test("shared/settings/parity has one file per screen and shell/ways", () => {
  assert.deepEqual(parityFiles(), [...PARITY_FILE_SCREENS].map((s) => `${s}.json`).sort());
});

test("shared/settings/action-parts/local has one file per screen", () => {
  assert.deepEqual(localPartsFiles(), [...SCREENS].map((s) => `${s}.test.helper.ts`).sort());
});

test("server/settings-proof/parts has one file per screen", () => {
  assert.deepEqual(partsFiles(), [...SCREENS].map((s) => `${s}.test.helper.ts`).sort());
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

for (const name of ["pending", "none", "restart"] as const)
  test(`settings-proof/${name} has one file per screen`, () => {
    assert.deepEqual(registryFiles(name), [...SCREENS].map((s) => `${s}.json`).sort());
  });

test("no reviewed registry lists a line twice, across its screens' files", () => {
  for (const name of ["pending", "none", "restart"] as const) {
    const lines = readRegistry(name, name);
    assert.deepEqual(lines.filter((l, i) => lines.indexOf(l) !== i), [], `settings-proof/${name}: a line in two files, or twice in one`);
  }
});
