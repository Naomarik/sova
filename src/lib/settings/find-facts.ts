/**
 * Read the facts the declarations' conditions name (find-world.ts `conditionsNamed`), each from the route its own
 * screen reads it from: Team briefing's switch (GET /api/settings) and whether this computer can limit the agents'
 * CPU (GET /api/settings/agent-cpu). A fact whose read fails stays unknown, so what it guards is left out.
 * No DOM, no Solid.
 */
import { getAgentCpu, getWebSettings } from "../api";
import type { SettingsFacts } from "./find-world";

/** One reader per fact a condition names: a setting's value, or whether a computer's condition holds. */
export const FACT_READERS: {
  readonly values: Readonly<Record<string, () => Promise<unknown>>>;
  readonly holds: Readonly<Record<string, () => Promise<boolean>>>;
} = {
  values: { "experimental.team-briefing": async () => (await getWebSettings()).teamBriefing.on },
  holds: { "agent-cpu": async () => (await getAgentCpu()).available },
};

/** Every fact, read at once; the ones that fail are left out. */
export async function readSettingsFacts(readers = FACT_READERS): Promise<SettingsFacts> {
  const settle = async <T,>(entries: [string, () => Promise<T>][]): Promise<Record<string, T>> => {
    const got = await Promise.allSettled(entries.map(async ([id, read]) => [id, await read()] as const));
    return Object.fromEntries(got.flatMap((r) => (r.status === "fulfilled" ? [r.value] : [])));
  };
  const [values, holds] = await Promise.all([settle(Object.entries(readers.values)), settle(Object.entries(readers.holds))]);
  return { values, holds };
}
