// Modules that read a store only to show or save it, or hand it on to a place named elsewhere, for this screen's modules.
export const NOT_PLACES: Record<string, { why: string; only?: readonly string[] }> = {
  "src/lib/typography.ts": { why: "names the fonts' key and parses it; src/lib/theme.ts, its owner, opens it", only: ['export const TYPOGRAPHY_KEY = "sova:typography";'] },
};
