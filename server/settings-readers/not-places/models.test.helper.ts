// Modules that read a store only to show or save it, or hand it on to a place named elsewhere, for this screen's modules.
export const NOT_PLACES: Record<string, { why: string; only?: readonly string[] }> = {
  "server/provider-limits.ts": { why: "Settings → Models' At once GET and PUT", only: ["const stored = readProviderLimits(agentDir);"] },
};
