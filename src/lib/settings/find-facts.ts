/**
 * Read the facts the declarations' and pages' conditions name (find-world.ts `conditionsNamed`), each from the route
 * its own screen reads it from: Team briefing's switch (GET /api/settings), whether the mesh is on (GET /api/mesh, as
 * src/lib/mesh.ts meshOn reads it: peers exist) and whether Logins syncs (GET /api/mesh/settings, its sync.logins),
 * whether this computer can limit the agents' CPU (GET /api/settings/agent-cpu), whether the Jev key can be changed
 * here, i.e. doesn't come from SOVA_JEV_KEY (GET /api/settings/decisions, its key's source), and where links open
 * (Public links' route, GET /api/public-links: a section's visibility). A fact whose read fails stays unknown, so
 * what it guards is left out.
 * No DOM, no Solid.
 */
import { fetchMesh, getAgentCpu, getDecisionSettings, getMeshSettings, getVoiceStatus, getWebSettings } from "../api";
import { getPublicLinks } from "../public-links";
import type { SettingsFacts } from "./find-world";

/** One reader per fact a condition names: a setting's value, or whether a computer's condition holds. */
export const FACT_READERS: {
  readonly values: Readonly<Record<string, () => Promise<unknown>>>;
  readonly holds: Readonly<Record<string, () => Promise<boolean>>>;
} = {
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

/** How long one fact's read may take before it counts as unknown (a hung route must not hold a section link). */
export const FACT_READ_MS = 2000;

/**
 * Every fact, read at once; the ones that fail, or don't answer within `timeoutMs` each, are left out (unknown), so
 * a link to a section and the find box never wait on a read that hangs.
 */
export async function readSettingsFacts(readers = FACT_READERS, timeoutMs = FACT_READ_MS): Promise<SettingsFacts> {
  const inTime = <T,>(read: () => Promise<T>): Promise<T> =>
    new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("timed out")), timeoutMs);
      read().then(
        (v) => (clearTimeout(timer), resolve(v)),
        (e) => (clearTimeout(timer), reject(e)),
      );
    });
  const settle = async <T,>(entries: [string, () => Promise<T>][]): Promise<Record<string, T>> => {
    const got = await Promise.allSettled(entries.map(async ([id, read]) => [id, await inTime(read)] as const));
    return Object.fromEntries(got.flatMap((r) => (r.status === "fulfilled" ? [r.value] : [])));
  };
  const [values, holds] = await Promise.all([settle(Object.entries(readers.values)), settle(Object.entries(readers.holds))]);
  return { values, holds };
}
