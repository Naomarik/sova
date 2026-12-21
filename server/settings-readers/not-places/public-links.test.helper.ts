// Modules that read a store only to show or save it, or hand it on to a place named elsewhere, for this screen's modules.
// The public-links and visitor-logging stores each have one read point (read-point-public-links.test.ts and
// read-point-visitor-logging.test.ts scan their callers).
export const NOT_PLACES: Record<string, { why: string; only?: readonly string[] }> = {
  "server/share/share-state.ts": { why: "reads the linked computers' list for a via gateway's name, never this host's settings", only: ["const r = readPeers();"] },
};
