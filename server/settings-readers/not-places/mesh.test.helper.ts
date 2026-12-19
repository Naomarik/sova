// Modules that read a store only to show or save it, or hand it on to a place named elsewhere, for this screen's modules.
// The peers store has one read point: its show-only modules are server/settings-proof/read-point-peers.test.ts's.
export const NOT_PLACES: Record<string, { why: string; only?: readonly string[] }> = {};
