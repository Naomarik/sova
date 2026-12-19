/**
 * One reader per fact the declarations' and pages' conditions name (find-world.ts `conditionsNamed`), each from the
 * route its own screen reads it from: Team briefing's switch (GET /api/settings), whether the mesh is on (GET /api/mesh,
 * as src/lib/mesh.ts meshOn reads it: peers exist) and whether Logins syncs (GET /api/mesh/settings, its sync.logins),
 * whether this computer can limit the agents' CPU (GET /api/settings/agent-cpu), whether the Jev key can be changed
 * here, i.e. doesn't come from SOVA_JEV_KEY (GET /api/settings/decisions, its key's source), where links open
 * (Public links' route, GET /api/public-links: a section's visibility), and a screen's own probe fact.
 * This module is loaded lazily by read-settings-facts.ts when the find box or a section link needs a fact, so each
 * screen's new reader stays out of the frame chunk. A fact whose read fails stays unknown, so what it guards is left
 * out. No DOM, no Solid.
 */
import { fetchMesh, getAgentCpu, getDecisionSettings, getMeshSettings, getVoiceStatus, getWebSettings } from "../api";
import { getPublicLinks } from "../public-links";
import type { FactReaders } from "./read-settings-facts";

export const FACT_READERS: FactReaders = {
  values: {
    "experimental.team-briefing": async () => (await getWebSettings()).teamBriefing.on,
    "mesh.on": async () => (await fetchMesh()).peers.length > 0,
    "mesh.sync-logins": async () => (await getMeshSettings()).sync.logins,
    "public-links.route": async () => (await getPublicLinks()).file.route,
    // Voice's two faces: the page's sections (Setup vs the ready tools) show on the live status's state.
    "voice.status": async () => (await getVoiceStatus()).state,
  },
  holds: {
    "agent-cpu": async () => (await getAgentCpu()).available,
    "jev-key-not-from-env": async () => (await getDecisionSettings()).key.source !== "env",
  },
};
