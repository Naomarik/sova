// Modules that read a store only to show or save it, or hand it on to a place named elsewhere, for this cross-screen's modules.
export const NOT_PLACES: Record<string, { why: string; only?: readonly string[] }> = {
  "server/sova-settings.ts": { why: "a Create chat's settings card reads and writes the file as the screen does" },
  "server/app.ts": {
    why: "composition root: hands decisionSettings to alignment triage and worker checks, and the title settings to the title sweep and the versions' summaries, all declared; Settings → Summaries' and Alignment's own GETs, Profiles' helper library GET (a chat's pick, read for the page) and its Restore Previous Library route; the mode menu's GET shows the memory choice new chats start on, and its Save as Default answers with the modes new chats then start in",
    only: [
      "{ settings: decisionSettings,",
      "modeInfo(readMode(), defaultMemoryChoice())",
      "settings: () => readSessionTitleSettings(),",
      "summaryFromChain(readSessionTitleSettings(), prompt, titleDeps())",
      "sessionTitleSettingsInfo(titleModelProblem)",
      'app.get("/api/settings/summarizer", (c) => c.json(readSummarizerSettings()));',
      'app.get("/api/settings/align", (c) => c.json(alignSettingsInfo()));',
      "return c.json(subagentProfilesInfo(restorePick((await deps.extensionEntriesOf(path)) as Parameters<typeof restorePick>[0])));",
      "return c.json(subagentProfilesInfo());",
      "const result = restoreReplacedProfiles(file);",
      "return c.json({ ...modeInfo(readMode()), defaultProfile });",
    ],
  },
};
