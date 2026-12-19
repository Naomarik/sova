/**
 * Whether a page's section is shown now and can be had on this computer, from its items' declarations: a section
 * is hidden when every declared item in it is (each by its `visibleWhen`), and unavailable when every one is (each
 * by its `available`, which the server answers). The reason is the first item's own. The frame's section addresses
 * and the screen draw from this, never from a flag written on the page. No DOM, no Solid.
 */
import type { PageItem, Section } from "../../../shared/settings-kit";
import type { Screen } from "../../../shared/settings/declare";

export interface SectionWorld {
  /** Whether a declaration's item is shown now (a field binding's `shown()`; a fact's or a button's condition). */
  shown(id: string): boolean;
  /** Why this computer can't have it now (its `available` doesn't hold), or null. */
  unavailable(id: string): string | null;
  /** Why it isn't shown now (its declaration's `visibleWhen.because`), when it says. */
  hiddenBecause?(id: string): string | undefined;
}

export interface SectionState {
  hidden?: { because: string };
  unavailable?: { because: string };
}

/**
 * The declaration ids a section's items draw, in order: a group's, an editor's settings and the actions and facts it
 * draws (`actions`, `facts`), a view's facts (`facts`) and the actions it draws (`actions`), and a reset's declared
 * action when its `part` is that action's own id (Alignment's Reset Alignment to Defaults: `alignment.reset`). Each is
 * placed in its section, so a find hit on it lands there.
 */
export function sectionIds<S extends Screen>(items: readonly PageItem<S>[]): string[] {
  return items.flatMap((i): string[] => {
    if ("row" in i) return [i.row];
    if ("fact" in i) return [i.fact];
    if ("button" in i) return [i.button];
    if ("editor" in i) return [...i.settings, ...(i.actions ?? []), ...(i.facts ?? [])];
    if ("group" in i) return sectionIds(i.items);
    if ("view" in i) return [...(i.facts ?? []), ...(i.actions ?? [])];
    if ("reset" in i && i.part && !i.part.includes("#")) return [i.part];
    return [];
  });
}

export function sectionState<S extends Screen>(section: Section<S>, world: SectionWorld): SectionState {
  const ids = sectionIds(section.items);
  // A section of views alone (no declared item) is always shown.
  if (ids.length === 0) return {};
  if (ids.every((id) => !world.shown(id))) return { hidden: { because: world.hiddenBecause?.(ids[0]!) ?? "Not shown now." } };
  const why = ids.map((id) => world.unavailable(id));
  if (why.every((w) => w !== null)) return { unavailable: { because: why[0]! } };
  return {};
}
