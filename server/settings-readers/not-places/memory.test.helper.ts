// Modules that read a store only to show or save it, or hand it on to a place named elsewhere, for this screen's modules.
// The memory store has one read point: its show-only modules are listed in server/settings-proof/read-point-memory.test.ts (SHOW_ONLY).
export const NOT_PLACES: Record<string, { why: string; only?: readonly string[] }> = {};
