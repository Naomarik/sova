// Modules that read a store only to show or save it, or hand it on to a place named elsewhere, for this screen's modules.
// Experimental's three stores (web, team-briefing, align-worker-card) each have one read point: their show-only modules
// are listed in server/settings-proof/read-point-{web,team-briefing,align-worker-card}.test.ts (SHOW_ONLY).
export const NOT_PLACES: Record<string, { why: string; only?: readonly string[] }> = {};
