/**
 * A screen's head words (design J): beside its title, where its settings are kept and how a change to them is
 * saved, said once for the whole screen, and only when it is true of every setting the screen draws. A screen whose
 * settings live in two places, or save two ways, says neither at its head: its sections and rows say it where they
 * differ. Only the settings the screen draws count: a button acts, a fact is read, and neither is a setting a change
 * is saved to. What a screen draws is not a declaration's `setElsewhere` (the Summaries' line model is set elsewhere
 * only for its limits and is drawn on its screen): it is what the screen's page places (a screen the kit draws hands
 * its page's placed set) and the world says is shown (`find-conditions.ts` `shown`); a setting its page doesn't place
 * or that is hidden now never decides the head. Hidden is read with the world Find and the page use: the head reads
 * no values, so with no world an unknown condition reads as not holding, as it does for Find with no facts: only an
 * unconditional declaration is known shown. A screen the kit doesn't draw yet keeps its declared settings, less the
 * hidden ones (its page is placeholders only and tells nothing). Pure and DOM-free. It reads the declarations it is
 * handed (a screen's chunk brings its own), never the whole index, so the frame that draws the head stays small.
 */
import { isSetting } from "../../../shared/settings/decl-runtime";
import type { Decl, Screen } from "../../../shared/settings/declare";
import type { SyncCategory } from "../../../shared/settings/store-shapes";
import type { Page, PageItem } from "../../../shared/settings-kit";
import { saveWord, whereOf, type SaveWord, type WhereWord } from "./where-when";

export interface ScreenScope {
  /** The one place every setting on the screen is kept, else absent. */
  readonly where?: WhereWord;
  /** The one way every setting on the screen saves, else absent. */
  readonly save?: SaveWord;
}

/** What the frame knows of the screen as drawn, beyond its declarations: what its page places and the world's shown. */
export interface DrawnScope {
  /** The setting ids the screen's page places: handed over for a screen the kit draws, never for one still drawn by
      hand (its page is placeholders only), whose declared settings count. */
  readonly placed?: ReadonlySet<string>;
  /** Whether a declaration is shown now: the world Find and the page read (`worldOf(...).world.shown`). Absent, an
      unknown condition reads as not holding (Find's rule with no facts), so only a declaration with no `visibleWhen`
      is known shown. */
  readonly shown?: (id: string) => boolean;
}

/** The settings a screen's head speaks for: the screen's own declarations that are settings the screen draws. */
export const headSettings = (screen: Screen, decls: readonly Decl[], drawn: DrawnScope = {}): readonly Decl[] =>
  decls.filter((d) => {
    if (!d.id.startsWith(`${screen}.`) || !isSetting(d)) return false;
    if (drawn.placed && !drawn.placed.has(d.id)) return false;
    return drawn.shown ? drawn.shown(d.id) : d.visibleWhen === undefined;
  });

/** The setting ids a screen's page places: its rows, a `{ switch }` group's switch head, its editors' settings, and a
    model-and-thinking picker's two settings (Kit's item 172 `modelThinking`, read structurally so this module keeps
    building before and after that page item reaches the trunk). A reset only stages defaults of settings drawn
    elsewhere; facts, buttons and views place no setting. Kit's `sectionIds` read over the page gives the same
    settings (a rule test holds the two together over every page). */
export function placedSettings<S extends Screen>(page: Page<S>): ReadonlySet<string> {
  const ids = new Set<string>();
  const walk = (items: readonly PageItem<S>[]): void => {
    for (const it of items) {
      if ("row" in it) ids.add(it.row);
      else if ("group" in it) {
        if (typeof it.group === "object" && it.group !== null) ids.add(it.group.switch);
        walk(it.items);
      } else if ("editor" in it) for (const id of it.settings) ids.add(id);
      else if ("modelThinking" in it) {
        const picker = (it as { modelThinking: { model: string; thinking: string } }).modelThinking;
        ids.add(picker.model);
        ids.add(picker.thinking);
      }
    }
  };
  for (const section of page.sections) walk(section.items);
  return ids;
}

/** One value shared by every item, else undefined (an empty list shares nothing). */
function shared<T>(items: readonly T[], key: (t: T) => string): T | undefined {
  if (items.length === 0) return undefined;
  const first = key(items[0]!);
  return items.every((t) => key(t) === first) ? items[0] : undefined;
}

/** A screen's head words, over the settings it draws; `syncing` is the live sync switch whereKept reads. */
export function screenScope(screen: Screen, syncing: (category: SyncCategory) => boolean, decls: readonly Decl[], drawn?: DrawnScope): ScreenScope {
  const own = headSettings(screen, decls, drawn);
  const wheres = own.map((d) => whereOf(d, syncing)).filter((w): w is WhereWord => !!w);
  const where = wheres.length === own.length ? shared(wheres, (w) => w.word) : undefined;
  const save = shared(own.map(saveWord), (w) => w);
  return { ...(where ? { where } : {}), ...(save ? { save } : {}) };
}
