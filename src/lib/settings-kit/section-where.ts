/**
 * A section's or group's derived where tag (item 21): the place every declared item it draws agrees on, read from
 * the declarations (shared/settings/stores.ts PLACES and whereKept; a probe fact's own `where`) as Frame's whereOf
 * and screenScope read them (src/lib/settings/where-when.ts, screen-scope.ts) — never typed on the page. An item
 * with no where (a probe fact without one, an action with no store) is left out; a section with none, or with items
 * that disagree on place or on whether it is synced now, answers nothing. A tag equal to the screen head's own place
 * answers nothing either: it says only where the screen's head says none or another place. Pure, DOM- and
 * Solid-free; never in the find box's chunk. The lookup and the head rule live here rather than importing where-when
 * and screen-scope, so a screen's page chunk does not pull Frame's chunks into the Settings frame's; a rule test
 * compares both with Frame's functions over every declaration and screen.
 */
import type { PageItem } from "../../../shared/settings-kit";
import { isAction, isSetting } from "../../../shared/settings/decl-runtime";
import type { Decl, Screen } from "../../../shared/settings/declare";
import { PLACES, whereKept, type Place, type SyncCategory } from "../../../shared/settings/store-shapes";
import { sectionIds } from "./section";

/** Where a declaration is kept, as Frame's WhereWord reads it: the fixed word, the place, synced now. */
export interface WhereWord {
  readonly word: string;
  readonly place: Place;
  readonly synced: boolean;
}

/** The live sync switch, as Frame's head reads it (`whereKept`); absent, every store reads not synced. */
export type Syncing = (category: SyncCategory) => boolean;
/** A declaration by id, as the page's forms and bindings hand it over. */
export type DeclLookup = (id: string) => Decl | undefined;

/** One declaration's where: a probe fact that declares its own (never synced), else its store's (Frame's whereOf). */
export function whereForDecl(d: Decl, syncing: Syncing): WhereWord | undefined {
  if (!isSetting(d) && !isAction(d) && d.source === "probe" && d.where !== undefined) return { word: PLACES[d.where], place: d.where, synced: false };
  const store = isSetting(d) ? d.store : isAction(d) ? d.store : d.source === "probe" ? undefined : d.source;
  if (store === undefined) return undefined;
  const kept = whereKept(store, syncing);
  return { word: kept.label, place: kept.place, synced: kept.synced };
}

/** The where tag for a list of declaration ids: their one agreeing where, or undefined. */
export function whereOfIds(ids: readonly string[], syncing: Syncing, decls: DeclLookup): WhereWord | undefined {
  const words = ids.flatMap((id) => {
    const d = decls(id);
    const w = d ? whereForDecl(d, syncing) : undefined;
    return w ? [w] : [];
  });
  if (words.length === 0) return undefined;
  const first = words[0]!;
  return words.every((w) => w.place === first.place && w.synced === first.synced) ? first : undefined;
}

/** A section's where tag, over its declared items. */
export function sectionWhere(items: readonly PageItem<Screen>[], syncing: Syncing, decls: DeclLookup): WhereWord | undefined {
  return whereOfIds(sectionIds(items), syncing, decls);
}

/** A group's where tag: its items' declared ids, and the switch head's own id when the group is a `{ switch }`. */
export function groupWhere(switchId: string | undefined, items: readonly PageItem<Screen>[], syncing: Syncing, decls: DeclLookup): WhereWord | undefined {
  return whereOfIds([...(switchId === undefined ? [] : [switchId]), ...sectionIds(items)], syncing, decls);
}

/** The tag as drawn: nothing when it is the screen head's own place (same place and sync state). */
export function visibleWhere(word: WhereWord | undefined, head: WhereWord | undefined): WhereWord | undefined {
  if (!word) return undefined;
  return head && head.place === word.place && head.synced === word.synced ? undefined : word;
}

/** The screen head's where over the declarations a page knows (screenScope's rule: its settings, one word shared). */
export function pageHeadWhere(screen: Screen, syncing: Syncing, decls: readonly Decl[]): WhereWord | undefined {
  const own = decls.filter((d) => d.id.startsWith(`${screen}.`) && isSetting(d));
  const wheres = own.map((d) => whereForDecl(d, syncing)).filter((w): w is WhereWord => !!w);
  const first = wheres[0];
  return first && wheres.length === own.length && wheres.every((w) => w.word === first.word) ? first : undefined;
}
