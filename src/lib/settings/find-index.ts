/**
 * The find box's index: search (search.ts) over every declaration, with each one's shown/available state and Kit's
 * sections, both read against the facts the server answered when the box opened (find-facts.ts, find-world.ts).
 * Pure, DOM- and Solid-free.
 */
import type { Pages } from "../../../shared/settings-kit";
import type { Screen } from "../../../shared/settings/declare";
import { PAGES } from "../settings-pages";
import { settingsWorld, type SettingsFacts } from "./find-world";
import { kitDraws } from "./kit-drawn";
import { searchSectionsOfPages } from "./page-sections";
import { searchSettings, type SearchEntry } from "./search";

/** What search looks each declaration and section up in, under these facts. */
export function findLookups(facts: SettingsFacts, pages: Pages = PAGES, drawn: (screen: Screen) => boolean = kitDraws) {
  const { visibility, world } = settingsWorld(facts);
  return { visibility, sections: searchSectionsOfPages(pages, world, drawn) };
}

/** The find box's matches for a query, best first, under these facts. */
export const findSettings = (query: string, facts: SettingsFacts, pages: Pages = PAGES): SearchEntry[] => searchSettings(query, findLookups(facts, pages));
