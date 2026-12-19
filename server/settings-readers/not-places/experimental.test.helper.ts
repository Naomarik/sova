// Modules that read a store only to show or save it, or hand it on to a place named elsewhere, for this screen's modules.
export const NOT_PLACES: Record<string, { why: string; only?: readonly string[] }> = {
  "server/web-settings.ts": {
    why: "Settings → Experimental's GET and PUT: reads the team briefing's and the plan hand-off's own files for the screen",
    only: ["const read = readTeamBriefing(agentDir);", "alignWorkerCardOn(agentRoot())"],
  },
};
