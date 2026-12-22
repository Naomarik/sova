/**
 * Whether a page's section is shown now and can be had on this computer, from its own page condition (`when`, item
 * 115) and its items: an item with its own page condition (a view) counts only while that holds; a section is hidden
 * when every item is hidden (each by its condition or its declaration's `visibleWhen`), and unavailable when every
 * one is (each by its `available`, which the server answers). The reason is the first item's own. The frame's section
 * addresses and the screen draw from this, never from a flag written on the page. No DOM, no Solid; type-only imports
 * (the find box's index reaches this module).
 */
import type { Page, PageCondition, PageItem, Section } from "../../../shared/settings-kit";
import type { Screen } from "../../../shared/settings/declare";

export interface SectionWorld {
  /** Whether a declaration's item is shown now (a field binding's `shown()`; a fact's or a button's condition). */
  shown(id: string): boolean;
  /** Why this computer can't have it now (its `available` doesn't hold), or null. */
  unavailable(id: string): string | null;
  /** Why it isn't shown now (its declaration's `visibleWhen.because`), when it says. */
  hiddenBecause?(id: string): string | undefined;
  /** Whether a page-level condition holds now (item 115); absent, every condition holds. */
  holds?(when: PageCondition): boolean;
}

export interface SectionState {
  hidden?: { because: string };
  unavailable?: { because: string };
}

/** A value's variant: an object of exactly one key is that key ({ via: {…} } is "via"); any other value is its own. */
const variantOfValue = (v: unknown): unknown => {
  if (!v || typeof v !== "object" || Array.isArray(v)) return v;
  const keys = Object.keys(v);
  return keys.length === 1 ? keys[0] : v;
};

/** Structural equality of two JSON-shaped values. */
const sameValue = (a: unknown, b: unknown): boolean => {
  if (Object.is(a, b)) return true;
  if (!a || !b || typeof a !== "object" || typeof b !== "object") return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  return Object.keys(a).length === Object.keys(b).length && Object.keys(a).every((k) => Object.hasOwn(b, k) && sameValue((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
};

/**
 * Whether a page condition holds for this value (item 115): the value (or its variant with `variant`) equals
 * `equals` or is one of `in`. An undefined value (not read, no probe answer) holds no condition.
 */
export function pageConditionHolds(c: PageCondition, value: unknown): boolean {
  if (value === undefined) return false;
  const mine = c.variant ? variantOfValue(value) : value;
  return c.in !== undefined ? c.in.some((v) => sameValue(mine, v)) : sameValue(mine, c.equals);
}

/** One item of a section, flattened (groups opened): the declaration ids it places and its own page condition. */
export interface SectionItemShape {
  ids: readonly string[];
  when?: PageCondition;
}

/** A section's conditions as its state reads them: its own `when`, and each item's ids and own `when`. */
export interface SectionShape {
  when?: PageCondition;
  items: readonly SectionItemShape[];
}

/**
 * One page item's declared ids, in order (item 172: the one shared reading of a PageItem's ids, used by sectionIds,
 * find-table-source's placedFacts and R2's drawnRows). Every PageItem kind names its ids: a row its setting and the
 * facts its after slot declares (`facts`); a modelThinking picker its model and thinking settings; a fact its own
 * id; a button its own id; an editor its settings, actions and facts; a view its facts and actions; a reset its
 * declared action when its part is that action's own id. A group is a container: leafEntries names its switch head.
 */
export function itemIdsOf<S extends Screen>(i: PageItem<S>): string[] {
  if ("row" in i) return [i.row, ...(i.facts ?? [])];
  if ("modelThinking" in i) return [i.modelThinking.model, i.modelThinking.thinking];
  if ("fact" in i) return [i.fact];
  if ("button" in i) return [i.button];
  if ("editor" in i) return [...i.settings, ...(i.actions ?? []), ...(i.facts ?? [])];
  if ("view" in i) return [...(i.facts ?? []), ...(i.actions ?? [])];
  if (!("group" in i) && "reset" in i && i.part && !i.part.includes("#")) return [i.part];
  return [];
}

/**
 * A page's items as leaves, groups opened: a `{ switch }` group head is a leaf of its own (the switch row in the
 * legend, item 21), then its body's items in order. Each leaf carries the declaration ids it draws and its own page
 * condition (`when`), when it has one.
 */
function leafEntries<S extends Screen>(items: readonly PageItem<S>[]): SectionItemShape[] {
  return items.flatMap((i) =>
    "group" in i
      ? [...(typeof i.group === "object" && i.group ? [{ ids: [(i.group as { switch: string }).switch] }] : []), ...leafEntries(i.items)]
      : [{ ids: itemIdsOf(i as PageItem<S>), ...("when" in i && i.when ? { when: i.when } : {}) }],
  );
}

/** A section's shape as its state reads it: its `when` and each leaf item's ids and own `when`. */
export function sectionShape<S extends Screen>(section: Section<S>): SectionShape {
  return {
    ...(section.when ? { when: section.when } : {}),
    items: leafEntries(section.items),
  };
}

/**
 * The declaration ids a section's items draw, in order: a group's, a row's setting and after facts (`facts`), a
 * modelThinking picker's model and thinking settings, an editor's settings and the actions and facts it draws
 * (`actions`, `facts`), a view's facts (`facts`) and the actions it draws (`actions`), and a reset's declared action
 * when its `part` is that action's own id (Alignment's Reset Alignment to Defaults: `alignment.reset`). Each is placed
 * in its section, so a find hit on it lands there.
 */
export function sectionIds<S extends Screen>(items: readonly PageItem<S>[]): string[] {
  return leafEntries(items).flatMap((e) => e.ids);
}

/** A section's state from its shape (real page or generated find row) in a world. */
export function sectionStateOf(shape: SectionShape, world: SectionWorld): SectionState {
  const holds = (c?: PageCondition): boolean => c === undefined || (world.holds?.(c) ?? true);
  if (!holds(shape.when)) return { hidden: { because: "Not shown now." } };
  const visible = shape.items.filter((it) => holds(it.when));
  // Every item is hidden by its own page condition (a view's `when`): the section draws nothing.
  if (shape.items.length > 0 && visible.length === 0) return { hidden: { because: "Not shown now." } };
  const ids = visible.flatMap((it) => it.ids);
  // A section of views alone (no declared item) is shown while it has a shown view.
  if (ids.length === 0) return {};
  if (ids.every((id) => !world.shown(id))) return { hidden: { because: world.hiddenBecause?.(ids[0]!) ?? "Not shown now." } };
  const why = ids.map((id) => world.unavailable(id));
  if (why.every((w) => w !== null)) return { unavailable: { because: why[0]! } };
  return {};
}

export function sectionState<S extends Screen>(section: Section<S>, world: SectionWorld): SectionState {
  return sectionStateOf(sectionShape(section), world);
}

/** Every page-level condition in a screen's page (sections and view items), for the find box's facts to read. */
export function pageConditions<S extends Screen>(page: Page<S>): PageCondition[] {
  return page.sections.flatMap((s) => [...(s.when ? [s.when] : []), ...leafEntries(s.items).flatMap((it) => (it.when ? [it.when] : []))]);
}
