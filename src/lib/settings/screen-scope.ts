/**
 * A screen's head words (design J): beside its title, where its settings are kept and how a change to
 * them is saved, said once for the whole screen, and only when it is true of every setting on it. A
 * screen whose settings live in two places, or save two ways, says neither at its head: its sections
 * and rows say it where they differ. Buttons and facts are left out: a button acts, a fact is read,
 * and neither is a setting a change is saved to. Pure and DOM-free. It reads the declarations it is handed (a
 * screen's chunk brings its own), never the whole index, so the frame that draws the head stays small.
 */
import { isSetting } from "../../../shared/settings/decl-runtime";
import type { Decl, Screen } from "../../../shared/settings/declare";
import type { SyncCategory } from "../../../shared/settings/stores";
import { saveWord, whereOf, type SaveWord, type WhereWord } from "./where-when";

export interface ScreenScope {
  /** The one place every setting on the screen is kept, else absent. */
  readonly where?: WhereWord;
  /** The one way every setting on the screen saves, else absent. */
  readonly save?: SaveWord;
}

/** The settings a screen's head speaks for: the screen's own declarations that are settings. */
export const headSettings = (screen: Screen, decls: readonly Decl[]): readonly Decl[] =>
  decls.filter((d) => d.id.startsWith(`${screen}.`) && isSetting(d));

/** One value shared by every item, else undefined (an empty list shares nothing). */
function shared<T>(items: readonly T[], key: (t: T) => string): T | undefined {
  if (items.length === 0) return undefined;
  const first = key(items[0]!);
  return items.every((t) => key(t) === first) ? items[0] : undefined;
}

/** A screen's head words, over its settings; `syncing` is the live sync switch whereKept reads. */
export function screenScope(screen: Screen, syncing: (category: SyncCategory) => boolean, decls: readonly Decl[]): ScreenScope {
  const own = headSettings(screen, decls);
  const wheres = own.map((d) => whereOf(d, syncing)).filter((w): w is WhereWord => !!w);
  const where = wheres.length === own.length ? shared(wheres, (w) => w.word) : undefined;
  const save = shared(own.map(saveWord), (w) => w);
  return { ...(where ? { where } : {}), ...(save ? { save } : {}) };
}
