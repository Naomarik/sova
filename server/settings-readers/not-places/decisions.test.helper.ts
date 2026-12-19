// Modules that read a store only to show or save it, or hand it on to a place named elsewhere, for this screen's modules.
// The decisions store has one read point: its show-only and hand-on modules are listed in
// server/settings-proof/read-point-decisions.test.ts (SHOW_ONLY, HAND_ON).
export const NOT_PLACES: Record<string, { why: string; only?: readonly string[] }> = {};
