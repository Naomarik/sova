// Modules that read a store only to show or save it, or hand it on to a place named elsewhere, for this screen's modules.
export const NOT_PLACES: Record<string, { why: string; only?: readonly string[] }> = {
  "server/testing/overseer-memory.ts": { why: "a test server's seam that turns the Overseer's memory off, writing the file as its switch does" },
};
