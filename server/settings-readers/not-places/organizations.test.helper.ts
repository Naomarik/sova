// Modules that read a store only to show or save it, or hand it on to a place named elsewhere, for this screen's modules.
export const NOT_PLACES: Record<string, { why: string; only?: readonly string[] }> = {
  "server/project-assistant-routes.ts": { why: "Settings → Organizations' own GET and the assistant default's route" },
};
