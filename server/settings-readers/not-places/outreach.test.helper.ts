// Modules that read a store only to show or save it, or hand it on to a place named elsewhere, for this screen's modules.
// The outreach store itself has one read point (server/settings-proof/read-point-outreach.test.ts scans its callers).
export const NOT_PLACES: Record<string, { why: string; only?: readonly string[] }> = {};
