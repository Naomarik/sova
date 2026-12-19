// Modules that read a store only to show or save it, or hand it on to a place named elsewhere, for this screen's modules.
// The public-links store itself has one read point (server/settings-proof/read-point-public-links.test.ts scans its callers).
export const NOT_PLACES: Record<string, { why: string; only?: readonly string[] }> = {
  "server/public-links-routes.ts": { why: "Settings → Public links' visitor switches: their own GET and PUT" },
  "server/share/share-state.ts": { why: "reads the linked computers' list for a via gateway's name, never this host's settings", only: ["const r = readPeers();"] },
};
