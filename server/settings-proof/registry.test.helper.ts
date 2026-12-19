/**
 * The settings proof's reviewed registries, split one file per screen (settings-proof/<registry>/<screen>.json):
 * gathered by folder and checked against SCREENS by registry-totals.test.ts, so a missing screen file fails.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { SCREENS } from "../../shared/settings";

export type ProofRegistry = "pending" | "none" | "restart";

export const registryDir = (name: ProofRegistry): string => join(import.meta.dirname, name);

/** The registry's JSON files, sorted. */
export const registryFiles = (name: ProofRegistry): string[] => readdirSync(registryDir(name)).filter((f) => f.endsWith(".json")).sort();

/** All entries of one registry, in SCREENS order, then any file outside SCREENS' list so a stray file can't hide. */
export function readRegistry(name: ProofRegistry, key: ProofRegistry): string[] {
  const dir = registryDir(name);
  const files = readdirSync(dir).filter((f) => f.endsWith(".json"));
  const expected = SCREENS.map((s) => `${s}.json`);
  const ordered = [...expected.filter((f) => files.includes(f)), ...files.filter((f) => !expected.includes(f)).sort()];
  return ordered.flatMap((f) => {
    const body = JSON.parse(readFileSync(join(dir, f), "utf8")) as Record<string, unknown>;
    const entries = body[key];
    if (!Array.isArray(entries) || entries.some((e) => typeof e !== "string")) throw new Error(`settings-proof/${name}/${f}: expected a string array under "${key}"`);
    return entries as string[];
  });
}
