// The two settings references a chat reads (shared/sova-settings-reference.ts for a Create chat's Sova-wide cards,
// shared/settings-reference.ts for a project's overseer and Create chat) as views of Settings' declarations: what they
// carry is declared, of one store, never secret and never a screen-only setting; a Sova-wide entry's file and sync are
// its store's; a whole store's entry carries every setting of it; and every word a chat reads is today's
// (references.snapshot.json, written from the references before they became views: no new setting, secret or command
// reaches a chat by the rebuild).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { SETTINGS_TAB_LABEL, type SettingsTab } from "../../src/lib/settings-nav";
import { CLAUDE_LOGIN_REFERENCE, SETTING_IDS, SETTINGS_REFERENCE, referenceText, settingsIndex } from "../settings-reference";
import { SCREEN_ONLY_SETTINGS, SOVA_SETTING_IDS, SOVA_SETTINGS, sovaReferenceText, sovaSettingsIndex } from "../sova-settings-reference";
import { STORES, declOf, isSetting, screenOf, settingsList, type Setting, type StoreId } from "./index";

const snapshot = JSON.parse(readFileSync(join(import.meta.dirname, "references.snapshot.json"), "utf8"));
const setting = (id: string): Setting => {
  const d = declOf(id);
  assert.ok(d && isSetting(d), `${id} isn't a declared setting`);
  return d;
};
const settingsOn = (store: StoreId) => settingsList().filter((d): d is Setting => isSetting(d) && d.store === store);

test("what a chat reads in both references is today's, word for word", () => {
  const sova = {
    index: sovaSettingsIndex(),
    reference: Object.fromEntries(SOVA_SETTING_IDS.map((id) => [id, sovaReferenceText(id)])),
    screenOnly: SCREEN_ONLY_SETTINGS,
    entries: Object.fromEntries(
      SOVA_SETTING_IDS.map((id) => {
        const { label, file, summary, value, grant, sync, live, screen } = SOVA_SETTINGS[id];
        return [id, { label, file, summary, value, grant, sync, live, screen }];
      }),
    ),
  };
  const project = {
    index: { placed: settingsIndex(true), standalone: settingsIndex(false) },
    reference: Object.fromEntries(SETTING_IDS.map((id) => [id, referenceText(id)])),
    create: Object.fromEntries(SETTING_IDS.map((id) => [id, referenceText(id, { create: true })])),
    claudeLogin: CLAUDE_LOGIN_REFERENCE,
    entries: Object.fromEntries(
      SETTING_IDS.map((id) => {
        const { label, where, file, summary, edit, grant, keys, changedAt } = SETTINGS_REFERENCE[id];
        return [id, { label, where, file, summary, edit, grant, keys, changedAt }];
      }),
    ),
  };
  assert.deepEqual(JSON.parse(JSON.stringify({ sova, project })), snapshot);
});

test("a Sova-wide entry carries declared settings of one store, none secret, the whole store unless it says it's a part", () => {
  const bad: string[] = [];
  for (const id of SOVA_SETTING_IDS) {
    const entry = SOVA_SETTINGS[id];
    if (!entry.settings) continue;
    const carried = entry.settings.map(setting);
    const store = carried[0]!.store;
    if (carried.some((d) => d.store !== store) || entry.store !== store) bad.push(`${id}: not one store`);
    if (carried.some((d) => d.secret)) bad.push(`${id}: carries a secret`);
    const all = settingsOn(store).filter((d) => !d.secret).map((d) => d.id);
    const missing = all.filter((s) => !entry.settings!.includes(s));
    if (!entry.part && missing.length) bad.push(`${id}: the whole of ${store} but not ${missing.join(", ")}`);
    if (entry.part && !missing.length) bad.push(`${id}: says it's a part, and carries all of ${store}`);
  }
  assert.deepEqual(bad, []);
});

test("a Sova-wide entry is kept where its store is, and synced as its store is", () => {
  const bad = SOVA_SETTING_IDS.flatMap((id) => {
    const entry = SOVA_SETTINGS[id];
    if (!entry.store) return [];
    const store = STORES[entry.store];
    return entry.file.startsWith(store.file) && entry.sync === (store.sync?.doc ?? null) ? [] : [`${id}: ${entry.file} / ${entry.sync}`];
  });
  assert.deepEqual(bad, []);
});

test("no entry carries a store of a screen that stays on its own screen, or a secret's store", () => {
  // SCREEN_ONLY_SETTINGS: each a screen whose settings no card holds, or the store it names.
  const screenOnlyStores = new Set<StoreId>([
    ...settingsList().filter((d): d is Setting => isSetting(d) && (screenOf(d.id) === "public-links" || screenOf(d.id) === "voice")).map((d) => d.store),
    "updates",
  ]);
  for (const key of ["public-links", "voice", "updates"]) assert.ok(SCREEN_ONLY_SETTINGS[key], `${key} is still screen-only`);
  const secretStores = new Set(settingsList().filter((d): d is Setting => isSetting(d) && !!d.secret).map((d) => d.store));
  const bad = SOVA_SETTING_IDS.filter((id) => {
    const s = SOVA_SETTINGS[id].store;
    return s !== undefined && (screenOnlyStores.has(s) || secretStores.has(s));
  });
  assert.deepEqual(bad, []);
});

/**
 * Merge Queue's settings a project's reference doesn't yet say Settings → Merge Queue saves (its words name only push,
 * review and the checks' limits; the rest it says change in a branch). Only shrinks: once the reference says so, the
 * setting leaves this list. Changing those words is a change of what a chat is told, decided with the spec, not here.
 */
const NOT_YET_SAID: readonly string[] = ["merge-queue.land", "merge-queue.squash", "merge-queue.delete-branches", "merge-queue.scan", "merge-queue.reuse", "merge-queue.review-model", "merge-queue.thread-model"];

test("a project's entry carries Settings' settings by their keys, the screen that changes them named", () => {
  const bad: string[] = [];
  const said: string[] = [];
  for (const id of SETTING_IDS) {
    const entry = SETTINGS_REFERENCE[id];
    for (const sid of entry.settings ?? []) {
      const d = setting(sid);
      const screenName = SETTINGS_TAB_LABEL[screenOf(sid) as SettingsTab];
      if (!entry.changedAt.includes(`Settings → ${screenName}`)) bad.push(`${id}: ${sid} is changed in Settings → ${screenName}, and the entry doesn't say so`);
      // A project file's key as it is; a value kept on this computer for the project under the entry's models.
      const key = STORES[d.store].place === "project-file" ? d.key : d.store === "merge-queue-models" ? `models.${d.key}` : null;
      if (key === null) continue;
      const words = Object.entries(entry.keys).filter(([k]) => k === key || k.startsWith(`${key}[]`)).map(([, w]) => w);
      if (!words.length) bad.push(`${id}: ${sid}'s key ${key} isn't among its keys`);
      else if (words.some((w) => w.includes(`Settings → ${screenName}`))) said.push(sid);
    }
  }
  assert.deepEqual(bad, []);
  // Every Merge Queue setting kept in the project's file or for the project is carried by the merge queue's entry.
  const queue = SETTINGS_REFERENCE["merge-queue"].settings ?? [];
  const queueStores: StoreId[] = ["merge-def", "merge-queue-models"];
  assert.deepEqual(settingsList().filter((d) => isSetting(d) && queueStores.includes(d.store) && !queue.includes(d.id)).map((d) => d.id), []);
  const notSaid = queue.filter((s) => !said.includes(s));
  assert.deepEqual(notSaid, [...NOT_YET_SAID], "the reference's words and NOT_YET_SAID disagree: drop a setting from it once its words say Settings → Merge Queue");
});
