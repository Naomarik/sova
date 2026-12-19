/**
 * The sections a Settings link may name, read from Kit's pages (`src/lib/settings-pages/`), the one registry of a
 * screen's sections: each section by its id, then each address an item inside it answers to ("spec": Profiles'
 * editor). Whether one is hidden or unavailable, and why, is Kit's `sectionState` over its items' declarations, in
 * the world the caller passes. A screen the kit doesn't draw yet (kit-drawn.ts) gives only its placeholders: the
 * sections and addresses whose items draw nothing, which its hand-drawn panel answers itself. Pure, DOM- and Solid-free.
 */
import type { Page, PageItem, Pages } from "../../../shared/settings-kit";
import type { Screen } from "../../../shared/settings/declare";
import { sectionIds, sectionShape, sectionState, type SectionShape, type SectionState, type SectionWorld } from "../settings-kit/section";
import type { SectionEntry, SectionsOf } from "./address";
import { searchSectionOf, type FindSectionRow, type SectionsOf as SearchSectionsOf } from "./find-core";
import { FORM_TO_COME } from "./form-to-come";
import { kitDraws } from "./kit-drawn";
import { settingsWorld, type SettingsFacts } from "./find-world";

/** Every item shown and every item available: the world before any value is read. */
export const EVERY_ITEM_SHOWN: SectionWorld = { shown: () => true, unavailable: () => null };

const entryOf = (id: string, state: SectionState): SectionEntry => {
  if (state.hidden) return { id, hidden: true, reason: state.hidden.because };
  if (state.unavailable) return { id, unavailable: true, reason: state.unavailable.because };
  return { id };
};

/** Whether these items draw nothing: no row, fact, button, view or reset, and no editor but one whose settings'
    forms are still to come (FORM_TO_COME), the same count as Kit's rebuilt-screen rule (settings-kit-r1.test.ts). */
export function drawsNothing<S extends Screen>(items: readonly PageItem<S>[]): boolean {
  return items.every((i) => {
    if ("group" in i) return typeof i.group === "string" ? i.items.length > 0 && drawsNothing(i.items) : false;
    if ("editor" in i) return i.settings.every((id) => Object.hasOwn(FORM_TO_COME, id));
    return false;
  });
}

/** The addresses inside these items, each with the items it brings into view. */
function itemAddresses<S extends Screen>(items: readonly PageItem<S>[]): { id: string; items: readonly PageItem<S>[] }[] {
  return items.flatMap((item) => {
    const own = "addresses" in item && item.addresses ? item.addresses.map((id) => ({ id, items: [item] as readonly PageItem<S>[] })) : [];
    return "group" in item ? [...own, ...itemAddresses(item.items)] : own;
  });
}

/** One page's sections and the addresses inside them, in page order. */
export function pageSections<S extends Screen>(page: Page<S>, world: SectionWorld = EVERY_ITEM_SHOWN, drawn: (screen: Screen) => boolean = kitDraws): SectionEntry[] {
  const counts = drawn(page.screen) ? () => true : drawsNothing;
  return page.sections.flatMap((section) => [
    ...(counts(section.items) ? [entryOf(section.id, sectionState(section, world))] : []),
    ...itemAddresses(section.items)
      .filter((a) => counts(a.items))
      .map((a) => entryOf(a.id, sectionState({ id: a.id, ...(section.when ? { when: section.when } : {}), items: a.items }, world))),
  ]);
}

/** A section's shape only when its own or a view's page condition (item 115) needs it; otherwise none is stored. */
function guardShape<S extends Screen>(section: Page<S>["sections"][number]): SectionShape | undefined {
  const shape = sectionShape(section);
  return shape.when !== undefined || shape.items.some((it) => it.when !== undefined) ? shape : undefined;
}

/** A page's sections as search reads them (find-core's FindSectionRow): on a screen the kit doesn't draw yet, only its
    placeholders, which place no setting. The generated find table holds exactly these rows. */
export function findSectionRows<S extends Screen>(page: Page<S>, drawn: (screen: Screen) => boolean = kitDraws): FindSectionRow[] {
  const kit = drawn(page.screen);
  return page.sections.filter((section) => kit || drawsNothing(section.items)).map((section): FindSectionRow => {
    const shape = guardShape(section);
    return shape
      ? [section.id, section.title ?? "", kit ? 1 : 0, sectionIds(section.items), shape]
      : [section.id, section.title ?? "", kit ? 1 : 0, sectionIds(section.items)];
  });
}

/** The find box's sections over every page: each section's heading, the declarations it shows, and its state now. */
export const searchSectionsOfPages =
  (pages: Pages, world: SectionWorld = EVERY_ITEM_SHOWN, drawn: (screen: Screen) => boolean = kitDraws): SearchSectionsOf =>
  (screen) =>
    findSectionRows(pages[screen] as Page<Screen>, drawn).map((row) => searchSectionOf(row, world));

/** The sections lookup the address resolver takes, over every page. */
export const sectionsOfPages =
  (pages: Pages, world: () => SectionWorld = () => EVERY_ITEM_SHOWN, drawn: (screen: Screen) => boolean = kitDraws): SectionsOf =>
  (screen) =>
    pageSections(pages[screen] as Page<Screen>, world(), drawn);

/** The sections a link may name under the facts the server answered (read-settings-facts.ts): a link to a section hidden or
    unavailable now opens its screen and says why. */
export const linkSectionsOf = (pages: Pages, facts: SettingsFacts, drawn: (screen: Screen) => boolean = kitDraws): SectionsOf => {
  const { world } = settingsWorld(facts);
  return sectionsOfPages(pages, () => world, drawn);
};
