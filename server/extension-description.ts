// An extension's folder and its description file, as this Sova reads them: the folder's own rules (extension-folder.ts)
// and what its installed list adds, an id already taken and a mode another one is offered instead of. One bad command,
// screen, card or drawing leaves out only itself, by the same rules a list entry is read with, and the review says so.
import { resolve } from "node:path";
import type { ExtensionAsks } from "../shared/extension-loader";
import * as folderRules from "./extension-folder";
import { declaredMode, modeFoldersOf, type Described } from "./extension-folder";
import { listedExtensions } from "./extensions";
import { personalModeNames } from "./modes/personal";

export { MODES_NEED, type Described } from "./extension-folder";

/** Whose mode a chat gets for an id: yours, a project's, then the first extension on the list (§chat.mode-menu/extension-modes). */
function shadowing(id: string): Set<string> {
  const before = new Set(personalModeNames());
  const listed = listedExtensions() ?? [];
  const at = listed.findIndex((l) => l.valid?.entry.id === id);
  for (const l of at < 0 ? listed : listed.slice(0, at)) {
    if (!l.valid || !l.active || typeof l.raw.folder !== "string") continue;
    for (const rel of modeFoldersOf(l.raw)) {
      const read = declaredMode(l.raw.folder, rel);
      if (!("kind" in read)) before.add(read.id);
    }
  }
  return before;
}

/** What the review states: what an entry validly offers, and what was left out of it. */
export const asksOf = (raw: Record<string, unknown>, id: string, title: string): { asks: ExtensionAsks; leftOut: string[] } => folderRules.asksOf(raw, id, title, shadowing);

/** One folder → what it describes, or the one reason it can't be used. `self`: the id the choosing row has already. */
export function readDescription(folder: string, self?: string): { ok: true; described: Described } | { ok: false; reason: string } {
  const taken = (id: string, at: string): string | null => {
    if (id === self) return null;
    const other = (listedExtensions() ?? []).find((l) => l.valid?.entry.id === id && (l.raw.folder === undefined || resolve(l.raw.folder as string) !== at));
    return other ? (typeof other.raw.folder === "string" ? other.raw.folder : "the list") : null;
  };
  return folderRules.describeFolder(folder, { taken, shadowing });
}
