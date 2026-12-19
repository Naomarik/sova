// Modules that read a store only to show or save it, or hand it on to a place named elsewhere, for this screen's modules.
// The search-settings store has one read point: its routes are listed in server/settings-proof/read-point-search.test.ts (SHOW_ONLY).
export const NOT_PLACES: Record<string, { why: string; only?: readonly string[] }> = {};
