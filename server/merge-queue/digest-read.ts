import type { MergeHealth } from "../../shared/merge-digest";

/**
 * The one line of landing health over the last 30 days, for the Setup chat's opening (§app.merge-queue/history-summary):
 * the same count merge.history and the Merge Queue tab's readout read. Null when the merge queue doesn't serve the
 * project (or isn't started); a served project with nothing landed answers its "No branches landed" line. Cheap to
 * poll: the queue counts again only when an event was recorded or a minute passed.
 */
export async function mergeHealth(root: string): Promise<MergeHealth | null> {
  const { mergeQueues, queueGlanceState } = await import("./wire");
  const qs = mergeQueues();
  if (!qs || !root) return null;
  if (queueGlanceState(root).state === "unserved") return null;
  try {
    const q = await qs.get(root);
    return q.landingHealth();
  } catch {
    return null;
  }
}
