import { agentRoot } from "./state-root";
import { briefingModeInForce, briefingModePath, writeTeamBriefingMode } from "../pi-config/extensions/subagents/briefing.ts";
import type { TeamBriefingModeInfo } from "../shared/protocol";
import { GENERAL } from "../shared/settings/general";
import type { InForceOf } from "../shared/settings-kit/read-point";

/**
 * Settings → General's **How the coordinator briefs** (§app/team-briefing/mode): the normal setting for how a
 * team's coordinator briefs the members it starts. The file (`<agent dir>/team-briefing-mode.json`) and its rules
 * are the subagents extension's (pi-config/extensions/subagents/briefing.ts), so that module has the one parse and
 * the one write; every session's team tools read it there when a team is created. This module is only the server's
 * row read and save over that same module. The old Experimental file `<agent dir>/team-briefing.json` is read
 * there for the mode carry-over and never written.
 */

/** The normal setting's read point, as the settings kit reads it. */
export type BriefingModeInForce = InForceOf<"general.briefing-mode">;

/** Each value in force over one read of the setting's file (and the old file's carry-over): for the row's GET. */
export const briefingModeInForceAt = (dir = agentRoot()): BriefingModeInForce => briefingModeInForce(dir);

/** GET /api/settings/team-briefing-mode: the mode in force and the file's path for the screen's footnote. */
export function teamBriefingModeInfo(dir = agentRoot()): TeamBriefingModeInfo {
  return { mode: briefingModeInForceAt(dir)["general.briefing-mode"].value, file: briefingModePath(dir) };
}

/** PUT /api/settings/team-briefing-mode: `{ mode: "all" | "one" }`; anything else is refused in the declaration's words. */
export function saveTeamBriefingMode(body: unknown, dir = agentRoot()): TeamBriefingModeInfo | { error: string } {
  const mode = body !== null && typeof body === "object" && !Array.isArray(body) ? (body as Record<string, unknown>).mode : undefined;
  if (mode !== "all" && mode !== "one") return { error: `Expected mode to be ${GENERAL["general.briefing-mode"].choices!.map((m) => `"${m}"`).join(" or ")}.` };
  const refused = writeTeamBriefingMode(dir, mode);
  if (refused) return refused;
  return teamBriefingModeInfo(dir);
}
