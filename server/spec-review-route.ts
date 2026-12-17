import { resolveSubagents, type ReviewerRoute } from "../pi-config/extensions/subagents/subagent-profiles.ts";
import { SUBAGENT_PROFILE } from "./harness/state-kinds";
import { stateView } from "./harness/state-view";
import { listedSession } from "./sessions-index";
import { liveSources } from "./spec-activity";
import { agentRoot } from "./state-root";

/** Resolve anew for each request, never from an author-supplied model or from the writer route. */
export async function specReviewRoute(sessionId?: string): Promise<ReviewerRoute> {
  let pick: string | undefined;
  if (sessionId) {
    const session = await listedSession(sessionId);
    const saved = session && await liveSources.readSession(session.path);
    if (!saved?.header || saved.header.id !== sessionId) throw new Error("The chat’s reviewer profile could not be read. Reopen the chat and retry.");
    pick = stateView(saved.branch).latest(SUBAGENT_PROFILE)?.data.profile;
  }
  const helpers = resolveSubagents(agentRoot(), pick);
  const route = helpers.specReviewer ?? helpers.delegate?.profiles.complex;
  if (!route || helpers.source === "legacy") throw new Error("No Spec reviewer available. Choose a profile in Settings and retry.");
  return route;
}
