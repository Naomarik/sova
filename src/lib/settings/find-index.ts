/**
 * The find box's index: search (find-core.ts) over the generated table (find-table.generated.ts: each listable
 * declaration's words, the conditions, each screen's sections), with each declaration's shown/available state and
 * each section's state read against the facts the server answered when the box opened (read-settings-facts.ts). No
 * declaration module, no page copy and no form rides in its chunk (find-index-path.test.ts). Pure, DOM- and Solid-free.
 */
import type { Decl, Screen } from "../../../shared/settings/declare";
import { worldOf, type SettingsFacts } from "./find-conditions";
import { indexOver, searchIndex, searchSectionOf, type FindRow, type FindSectionRow, type SearchEntry } from "./find-core";
import { FIND_CONDITIONS, FIND_ROWS, FIND_SECTIONS } from "./find-table.generated";
import { PAGES } from "./pages";

/** The table search reads: the generated one, or (in a test) one made from other sources by find-table-source.ts. */
export interface FindTableIn {
  readonly rows: readonly FindRow[];
  readonly conditions: Readonly<Record<string, Pick<Decl, "visibleWhen" | "available">>>;
  readonly sections: Readonly<Partial<Record<Screen, readonly FindSectionRow[]>>>;
}

/** The find box's matches for a query over a table, best first, under these facts. */
export const findIn =
  (table: FindTableIn) =>
  (query: string, facts: SettingsFacts): SearchEntry[] => {
    const { visibility, world } = worldOf(facts, (id) => table.conditions[id]);
    const sections = (screen: Screen) => (table.sections[screen] ?? []).map((row) => searchSectionOf(row, world));
    return searchIndex(query, () => indexOver(PAGES, table.rows, { sections, visibility }));
  };

/** The find box's matches for a query, best first, under these facts. */
export const findSettings = findIn({ rows: FIND_ROWS, conditions: FIND_CONDITIONS, sections: FIND_SECTIONS });
