/**
 * The settings reader scan's two registries, gathered by folder and checked against STORE_IDS and SCREENS by
 * server/settings-proof/registry-totals.test.ts, so a missing file fails:
 * - READERS: one file per store (readers/<store>.ts), each store's owner readers;
 * - NOT_PLACES: one file per screen plus shared.ts (not-places/<screen|shared>.ts), the modules that only show or
 *   save a store, each with why.
 */
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { SCREENS, STORE_IDS, type StoreId } from "../../shared/settings";
import type { Reader } from "./reader.test.helper";

export type { Reader } from "./reader.test.helper";

export const readersDir = (): string => join(import.meta.dirname, "readers");
/** The per-store reader files, sorted, checked against STORE_IDS by registry-totals.test.ts. */
export const readerFiles = (): string[] => readdirSync(readersDir()).filter((f) => f.endsWith(".ts")).sort();

const readerModules = await Promise.all(
  STORE_IDS.map(async (store) => {
    const mod = (await import(pathToFileURL(join(readersDir(), `${store}.test.helper.ts`)).href)) as { READER?: Reader[] };
    if (!("READER" in mod)) throw new Error(`server/settings-readers/readers/${store}.ts: no READER export`);
    return [store, mod.READER] as const;
  }),
);
/** Each store's owner readers, gathered from one file per store. */
export const READERS: Partial<Record<StoreId, Reader[]>> = Object.fromEntries(
  readerModules.flatMap(([store, reader]) => (reader ? [[store, reader]] : [])),
) as Partial<Record<StoreId, Reader[]>>;

export const NOT_PLACES_SCREENS = [...SCREENS, "shared"] as const;
export const notPlacesDir = (): string => join(import.meta.dirname, "not-places");
/** The per-screen (and shared) not-place files, sorted, checked by registry-totals.test.ts. */
export const notPlacesFiles = (): string[] => readdirSync(notPlacesDir()).filter((f) => f.endsWith(".ts")).sort();

const notPlaceModules = await Promise.all(
  NOT_PLACES_SCREENS.map(async (screen) => {
    const mod = (await import(pathToFileURL(join(notPlacesDir(), `${screen}.test.helper.ts`)).href)) as { NOT_PLACES?: Record<string, { why: string; only?: readonly string[] }> };
    if (!mod.NOT_PLACES) throw new Error(`server/settings-readers/not-places/${screen}.ts: no NOT_PLACES export`);
    return mod.NOT_PLACES;
  }),
);
/** Modules that only show or save a store, or hand it on, with why, gathered from one file per screen and shared. */
export const NOT_PLACES: Record<string, { why: string; only?: readonly string[] }> = Object.assign({}, ...notPlaceModules);
