// Modules that read a store only to show or save it, or hand it on to a place named elsewhere, for this screen's modules.
export const NOT_PLACES: Record<string, { why: string; only?: readonly string[] }> = {
  "server/outreach/routes.ts": { why: "Settings → Outreach's own GET and PUT, an organization's sender pick, and the sender's buttons" },
};
