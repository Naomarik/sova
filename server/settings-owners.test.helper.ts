/**
 * Each store's and screen's owner as the settings checks read it (server/settings-in-force.test.ts,
 * server/settings-stores.test.ts): how the owner reads a whole document of its store, how one setting's
 * value is picked out of what it read, and sample values for the kinds no edge list can generate. Split
 * one file per screen (owners/<screen>.ts) and per store (stores/<store>.ts), gathered by folder and
 * checked against SCREENS and STORE_IDS by server/settings-proof/registry-totals.test.ts, so a missing file
 * fails. The owners are today's (server/*-settings.ts, pi-config's parsers): nothing here reads a file the
 * owner doesn't, and nothing changes one.
 */
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { SCREENS, STORE_IDS, type SettingId, type StoreId } from "../shared/settings";
import type { Owner, StoreOwner } from "./settings-owners/helpers.test.helper";

export { cleanupOwners, otherValue, setAt, without, type Owner, type StoreOwner } from "./settings-owners/helpers.test.helper";

export const ownersDir = (): string => join(import.meta.dirname, "settings-owners", "owners");
export const storesDir = (): string => join(import.meta.dirname, "settings-owners", "stores");
/** The per-screen owner files, sorted, checked against SCREENS by registry-totals.test.ts. */
export const ownerFiles = (): string[] => readdirSync(ownersDir()).filter((f) => f.endsWith(".ts")).sort();
/** The per-store owner files, sorted, checked against STORE_IDS by registry-totals.test.ts. */
export const storeOwnerFiles = (): string[] => readdirSync(storesDir()).filter((f) => f.endsWith(".ts")).sort();

const ownerModules = await Promise.all(
  SCREENS.map(async (screen) => {
    const mod = (await import(pathToFileURL(join(ownersDir(), `${screen}.test.helper.ts`)).href)) as { OWNERS?: Partial<Record<SettingId, Owner>> };
    if (!mod.OWNERS) throw new Error(`server/settings-owners/owners/${screen}.ts: no OWNERS export`);
    return mod.OWNERS;
  }),
);
/** Every declared setting's owner, gathered from one file per screen. */
export const OWNERS: Partial<Record<SettingId, Owner>> = Object.assign({}, ...ownerModules);

const storeModules = await Promise.all(
  STORE_IDS.map(async (store) => {
    const mod = (await import(pathToFileURL(join(storesDir(), `${store}.test.helper.ts`)).href)) as { STORE_OWNER?: StoreOwner };
    if (!("STORE_OWNER" in mod)) throw new Error(`server/settings-owners/stores/${store}.ts: no STORE_OWNER export`);
    return [store, mod.STORE_OWNER] as const;
  }),
);
/** Every store with an owner reader, gathered from one file per store. */
export const STORE_OWNERS: Partial<Record<StoreId, StoreOwner>> = Object.fromEntries(
  storeModules.flatMap(([store, owner]) => (owner ? [[store, owner]] : [])),
) as Partial<Record<StoreId, StoreOwner>>;
