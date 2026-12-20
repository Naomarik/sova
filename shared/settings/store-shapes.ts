/**
 * The lightweight store metadata the Settings frame and shared page read (PLACES, where each store lives, whether it
 * is synced and whether it holds one value), kept in step with the full STORES table in stores.ts by
 * store-shapes.test.ts. The definitions live in decl-runtime.ts (item 176) so the frame and shared page share one
 * runtime module with the screens' declaration builders; this module re-exports them for every existing importer.
 * Pure, DOM- and Solid-free.
 */
export { PLACES, STORE_SHAPES, whereKept, placeOf } from "./decl-runtime";
export type { Place, StoreShape, StoreId, SyncCategory } from "./decl-runtime";
