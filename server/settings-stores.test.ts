// The stores Settings declares (shared/settings/stores.ts), checked against their real owners, both ways:
// - every key an owner keeps is a declared setting's (or inside one, for a model pick or an editor's value), an
//   old name a setting still reads, the store's own (`internal`), the person's own in a shared file (`foreign`), or retired (shared/settings/retired.ts);
// - every declared key survives its owner's read: a setting on a key its owner neither reads nor keeps would be
//   dead by construction.
// The document each owner reads is built from the declarations (each declared key at a value that isn't its
// default, beside every retired and internal key), so a key the owner adds only for some values is reached.
import "./testing/scratch-agent-dir.ts";
import assert from "node:assert/strict";
import { after, describe, test } from "node:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { RETIRED, STORES, STORE_IDS, hasKey, isSetting, oldKeyPath, settingsList, type Setting, type Store, type StoreId } from "../shared/settings";
import { OWNERS, STORE_OWNERS, cleanupOwners, otherValue, setAt } from "./settings-owners.test.helper";
import { settingsDocs } from "./sync/docs";

after(cleanupOwners);

const isRecord = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);

/** Every leaf's dotted path in a document (an array or a scalar is a leaf). */
function leaves(doc: unknown, at = ""): string[] {
  if (!isRecord(doc) || Object.keys(doc).length === 0) return at ? [at] : [];
  return Object.entries(doc).flatMap(([k, v]) => leaves(v, at ? `${at}.${k}` : k));
}

const settingsOf = (store: StoreId) => settingsList().filter((d): d is Setting => isSetting(d) && d.store === store);

/** Why a stored key is there, or null when nothing explains it. */
function explained(store: StoreId, key: string): string | null {
  const within = (owned: string) => key === owned || key.startsWith(`${owned}.`);
  for (const d of settingsOf(store)) if ([d.key, ...(d.oldKeys ?? []).map(oldKeyPath)].some(within)) return d.id;
  if ((STORES[store] as Store).internal?.some(within)) return "internal";
  if ((STORES[store] as Store).foreign?.some(within)) return "foreign";
  if (RETIRED.some((r) => r.store === store && within(r.key))) return "retired";
  return null;
}

/** The store's whole valid document, every declared key at a value that isn't its default, every retired and internal key set. */
function fullDoc(store: StoreId): Record<string, unknown> {
  let doc = structuredClone(STORE_OWNERS[store]!.base);
  for (const r of RETIRED.filter((r) => r.store === store)) doc = setAt(doc, r.key, true);
  for (const d of settingsOf(store)) doc = setAt(doc, d.key, otherValue(d, OWNERS[d.id as keyof typeof OWNERS]!));
  return doc;
}

const jsonStores = STORE_IDS.filter((s) => !(STORES[s] as Store).single && settingsOf(s).length > 0);

test("every store with declared settings has its owner here", () => {
  assert.deepEqual(jsonStores.filter((s) => !STORE_OWNERS[s]), []);
});

describe("each owner keeps only declared, internal or retired keys", () => {
  for (const store of jsonStores.filter((s) => STORE_OWNERS[s]))
    test(store, () => {
      const read = STORE_OWNERS[store]!.read(fullDoc(store));
      assert.deepEqual(leaves(read).filter((k) => explained(store, k) === null), [], "kept by the owner, explained by nothing");
    });
});

describe("every declared key survives its owner's read", () => {
  for (const store of jsonStores.filter((s) => STORE_OWNERS[s]))
    test(store, () => {
      const read = STORE_OWNERS[store]!.read(fullDoc(store));
      assert.deepEqual(settingsOf(store).filter((d) => !hasKey(read, d.key)).map((d) => d.id), [], "declared on a key the owner neither reads nor keeps");
    });
});

describe("a mirror keeps only the keys it mirrors, and the module named writes it", () => {
  for (const store of STORE_IDS.filter((s) => (STORES[s] as Store).mirror))
    test(store, () => {
      const { mirror, internal = [], foreign = [] } = STORES[store] as Store;
      const read = STORE_OWNERS[store]!.read(STORE_OWNERS[store]!.base);
      const within = (k: string) => [...mirror!.keys, ...internal, ...foreign].some((o) => k === o || k.startsWith(`${o}.`));
      assert.deepEqual(leaves(read).filter((k) => !within(k)), [], "kept by the owner, and neither mirrored, internal nor foreign");
      assert.deepEqual(mirror!.keys.filter((k) => !hasKey(read, k)), [], "mirrored on a key the owner neither reads nor keeps");
      assert.ok(settingsList().some((d) => d.id === mirror!.of && isSetting(d)), `${mirror!.of} isn't a declared setting`);
      assert.match(readFileSync(join(import.meta.dirname, "..", mirror!.by), "utf8"), new RegExp(`\\b${mirror!.write}\\(`), `${mirror!.by} no longer writes it (${mirror!.write})`);
    });
});

test("the check itself: a key nothing declares is caught, a retired or internal one isn't", () => {
  const caught = (doc: unknown) => leaves(doc).filter((k) => explained("decisions", k) === null);
  assert.deepEqual(caught({ version: 1, features: { tags: true, somethingNew: true } }), ["features.somethingNew"]);
});

// Where a value is kept says whether Mesh shares it (shared/settings/stores.ts whereKept): a store says it syncs, and by
// which document, exactly when Mesh's sync of Settings carries its file (server/sync/docs.ts settingsDocs).
test("a store syncs, by its document, exactly when Mesh's sync carries its file", () => {
  const agent = "/agent-dir";
  const state = "/state-dir";
  const docs = settingsDocs(agent, state);
  const pathOf = (file: string) => (file.startsWith("~a/") ? join(agent, file.slice(3)) : file.startsWith("~s/") ? join(state, file.slice(3)) : null);
  const wrong = STORE_IDS.flatMap((id) => {
    const store = STORES[id] as Store;
    const at = pathOf(store.file);
    if (!at) return [];
    const doc = docs.find((d) => d.path === at);
    if (!doc && store.sync?.category !== "settings") return [];
    return store.sync?.doc === doc?.key && store.sync?.category === doc?.category ? [] : [`${id}: declared ${store.sync?.doc ?? "not synced"}, synced as ${doc?.key ?? "nothing"}`];
  });
  assert.deepEqual(wrong, []);
});
