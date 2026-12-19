// Modules that read a store only to show or save it, or hand it on to a place named elsewhere, for this screen's modules.
export const NOT_PLACES: Record<string, { why: string; only?: readonly string[] }> = {
  "server/approvals-routes.ts": { why: "Settings → General's own GET and PUT of New context files and skills start on (its body's field has the switch's name)" },
};
