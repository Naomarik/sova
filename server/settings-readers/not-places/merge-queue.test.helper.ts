// Modules that read a store only to show or save it, or hand it on to a place named elsewhere, for this screen's modules.
export const NOT_PLACES: Record<string, { why: string; only?: readonly string[] }> = {
  "server/merge-queue/settings.ts": { why: "Settings → Merge Queue's view: builds the values the screen shows, and where each comes from" },
  "server/merge-queue/settings-routes.ts": { why: "Settings → Merge Queue's own save routes: the project file's confirm and this computer's models" },
  "server/merge-queue/queue.ts": {
    why: "the queue's view hands the review's and merge thread's models to Settings → Merge Queue",
    only: ["const picks = readModels(this.store.dir);", "models: { review: await effectiveModel(picks.review, check), thread: await effectiveModel(picks.thread, check) },"],
  },
  "server/project-settings.ts": {
    why: "a project's settings page (the project overseer's) shows the queue's scan from the project file, and proposes changes as cards the user applies",
    only: ['const scan = (JSON.parse(text ?? "null") as { merge?: { scan?: unknown } } | null)?.merge?.scan;'],
  },
};
