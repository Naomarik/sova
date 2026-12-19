// Modules that read a store only to show or save it, or hand it on to a place named elsewhere, for this screen's modules.
export const NOT_PLACES: Record<string, { why: string; only?: readonly string[] }> = {
  "server/extension-routes.ts": { why: "Settings → Extensions' own routes: the rows it shows (each extension's state and link trust) and its buttons" },
};
