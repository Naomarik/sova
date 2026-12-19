/**
 * The settings references snapshot (shared/settings/references/; see shared/sova-settings-reference.ts and
 * shared/settings-reference.ts), split by reference section into shared/settings/references/:
 * - sova/entries/<prefix>.json: one file per Sova reference section, each entry in its order;
 * - sova/screen-only/<key>.json: one file per screen-only entry;
 * - project/entries/<prefix>.json: one file per project reference section, each entry in its order;
 * - project/claude-login.json: the project's Claude login reference text.
 * Gathered by folder and checked against the reference ids by server/settings-proof/registry-totals.test.ts, so
 * a missing section file fails. Test code only.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

export const referencesDir = (): string => join(import.meta.dirname, "references");
const sovaEntriesDir = () => join(referencesDir(), "sova", "entries");
const screenOnlyDir = () => join(referencesDir(), "sova", "screen-only");
const projectEntriesDir = () => join(referencesDir(), "project", "entries");
const filesIn = (dir: string, suffix: string): string[] => readdirSync(dir).filter((f) => f.endsWith(suffix)).sort();
const readJson = <T>(path: string): T => JSON.parse(readFileSync(path, "utf8")) as T;

export const sovaEntryFiles = (): string[] => filesIn(sovaEntriesDir(), ".json");
export const screenOnlyFiles = (): string[] => filesIn(screenOnlyDir(), ".json");
export const projectEntryFiles = (): string[] => filesIn(projectEntriesDir(), ".json");

interface SovaEntryFile {
  entries: { order: number; id: string; index: string; reference: string; entry: unknown }[];
}
interface ScreenOnlyFile {
  order: number;
  key: string;
  text: string;
}
interface ProjectEntryFile {
  entries: { order: number; id: string; index: { placed: string | null; standalone: string | null }; reference: string; create: string; entry: unknown }[];
}

export function readReferencesSnapshot(): { sova: unknown; project: unknown } {
  const sovaEntries = sovaEntryFiles().flatMap((f) => readJson<SovaEntryFile>(join(sovaEntriesDir(), f)).entries).sort((a, b) => a.order - b.order);
  const screenOnly = screenOnlyFiles().map((f) => readJson<ScreenOnlyFile>(join(screenOnlyDir(), f))).sort((a, b) => a.order - b.order);
  const projectEntries = projectEntryFiles().flatMap((f) => readJson<ProjectEntryFile>(join(projectEntriesDir(), f)).entries).sort((a, b) => a.order - b.order);
  const claudeLogin = readJson<{ text: string }>(join(referencesDir(), "project", "claude-login.json")).text;
  return {
    sova: {
      index: sovaEntries.map((e) => e.index).join("\n"),
      reference: Object.fromEntries(sovaEntries.map((e) => [e.id, e.reference])),
      screenOnly: Object.fromEntries(screenOnly.map((e) => [e.key, e.text])),
      entries: Object.fromEntries(sovaEntries.map((e) => [e.id, e.entry])),
    },
    project: {
      index: {
        placed: projectEntries.filter((e) => e.index.placed !== null).map((e) => e.index.placed).join("\n"),
        standalone: projectEntries.filter((e) => e.index.standalone !== null).map((e) => e.index.standalone).join("\n"),
      },
      reference: Object.fromEntries(projectEntries.map((e) => [e.id, e.reference])),
      create: Object.fromEntries(projectEntries.map((e) => [e.id, e.create])),
      claudeLogin,
      entries: Object.fromEntries(projectEntries.map((e) => [e.id, e.entry])),
    },
  };
}
