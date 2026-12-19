/**
 * The sections a Settings link may name, read from Kit's pages (`src/lib/settings-pages/`), the one registry of a
 * screen's sections: each section by its id, then each address an item inside it answers to ("spec": Profiles'
 * editor). Whether one is hidden or unavailable, and why, is Kit's `sectionState` over its items' declarations, in
 * the world the caller passes. Pure, DOM- and Solid-free.
 */
import type { Page, PageItem, Pages } from "../../../shared/settings-kit";
import type { Screen } from "../../../shared/settings/declare";
import { sectionIds, sectionState, type SectionState, type SectionWorld } from "../settings-kit/section";
import type { SectionEntry, SectionsOf } from "./address";
import type { SearchSection, SectionsOf as SearchSectionsOf } from "./search";

/** Every item shown and every item available: the world before any value is read. */
export const EVERY_ITEM_SHOWN: SectionWorld = { shown: () => true, unavailable: () => null };

const entryOf = (id: string, state: SectionState): SectionEntry => {
  if (state.hidden) return { id, hidden: true, reason: state.hidden.because };
  if (state.unavailable) return { id, unavailable: true, reason: state.unavailable.because };
  return { id };
};

/** The addresses inside these items, each with the items it brings into view. */
function itemAddresses<S extends Screen>(items: readonly PageItem<S>[]): { id: string; items: readonly PageItem<S>[] }[] {
  return items.flatMap((item) => {
    const own = "addresses" in item && item.addresses ? item.addresses.map((id) => ({ id, items: [item] as readonly PageItem<S>[] })) : [];
    return "group" in item ? [...own, ...itemAddresses(item.items)] : own;
  });
}

/** One page's sections and the addresses inside them, in page order. */
export function pageSections<S extends Screen>(page: Page<S>, world: SectionWorld = EVERY_ITEM_SHOWN): SectionEntry[] {
  return page.sections.flatMap((section) => [
    entryOf(section.id, sectionState(section, world)),
    ...itemAddresses(section.items).map((a) => entryOf(a.id, sectionState({ id: a.id, items: a.items }, world))),
  ]);
}

/** The find box's sections over every page: each section's heading, the declarations it shows, and its state now. */
export const searchSectionsOfPages =
  (pages: Pages, world: SectionWorld = EVERY_ITEM_SHOWN): SearchSectionsOf =>
  (screen) =>
    (pages[screen] as Page<Screen>).sections.map((section): SearchSection => {
      const state = sectionState(section, world);
      return { id: section.id, ...(section.title ? { title: section.title } : {}), items: sectionIds(section.items), ...(state.hidden ? { hidden: true } : {}), ...(state.unavailable ? { unavailable: true } : {}) };
    });

/** The sections lookup the address resolver takes, over every page. */
export const sectionsOfPages = (pages: Pages, world: () => SectionWorld = () => EVERY_ITEM_SHOWN): SectionsOf => (screen) => pageSections(pages[screen] as Page<Screen>, world());
