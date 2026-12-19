/**
 * Read the facts the declarations' and pages' conditions name (find-world.ts `conditionsNamed`), with one timeout
 * per reader. The readers live in find-facts.ts and load lazily, only when the find box or a section link actually
 * needs a fact, so the Settings frame chunk does not grow with each screen that adds a probe-fact condition.
 * No DOM, no Solid.
 */
import type { SettingsFacts } from "./find-world";

/** One reader per fact a condition names: a setting's value, or whether a computer's condition holds. */
export interface FactReaders {
  readonly values: Readonly<Record<string, () => Promise<unknown>>>;
  readonly holds: Readonly<Record<string, () => Promise<boolean>>>;
}

/** How long one fact's read may take before it counts as unknown (a hung route must not hold a section link). */
export const FACT_READ_MS = 2000;

/**
 * Every fact, read at once; the ones that fail, or don't answer within `timeoutMs` each, are left out (unknown), so
 * a link to a section and the find box never wait on a read that hangs. Without explicit readers, the lazy
 * find-facts module is imported now.
 */
export async function readSettingsFacts(readers?: FactReaders, timeoutMs = FACT_READ_MS): Promise<SettingsFacts> {
  const chosen = readers ?? (await import("./find-facts")).FACT_READERS;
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
  const [values, holds] = await Promise.all([settle(Object.entries(chosen.values)), settle(Object.entries(chosen.holds))]);
  return { values, holds };
}
