/**
 * "Find a setting": the search index, built only from the page list (screen titles, screen aliases and
 * the sections a brief fills) and the declarations' static words (`label`, `words`, `aliases`; settings,
 * buttons and facts). Left out: anything `secret`, anything hidden by `visibleWhen`, and anything that
 * depends on this computer (`available`). No runtime value is ever indexed, so no named server, login,
 * model, profile or project can appear in a hit; and a hit names its screen, its section when the page
 * list places the declaration in one, and the declaration itself. Pure and DOM-free.
 */
import { SCREENS, type Decl, type DeclKind, type Screen } from "../../../shared/settings/declare";
import { settingsList } from "../../../shared/settings/index";
import { PAGES, PAGES_BY_ID, type PageGroupId, type SettingsPage } from "./pages";

/** The find box's trigger label: "Find a setting · all 22", counted from the page list. */
export const FIND_LABEL = `Find a setting · all ${PAGES.length}`;

/** One row the find box can show: a screen, or one of its declarations. */
export interface SearchEntry {
  /** "screen" for a destination, else the declaration's kind (switch, choice, …, action, fact). */
  readonly kind: "screen" | DeclKind;
  readonly screen: Screen;
  readonly screenTitle: string;
  readonly group: PageGroupId;
  /** The declaration's id; absent on a screen destination. */
  readonly id?: string;
  /** What the row reads: the screen's title, or the declaration's label. */
  readonly label: string;
  /** The section's address id inside the screen, when the page list places the declaration in one. */
  readonly section?: string;
  /** Lowercase words, punctuation as spaces: the declaration's label, words and aliases, or the screen's title and aliases. */
  readonly text: string;
  /** The entry's own names, normalized: the screen's title and old names, or the declaration's label and old names. */
  readonly names: readonly string[];
}

/** Search's words: lowercase, every run of punctuation and space folded to one space. */
export function normalizeWords(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

const tokensOf = (parts: readonly (string | undefined)[]): string => normalizeWords(parts.filter((p): p is string => !!p && !!p.trim()).join(" "));
const namesOf = (parts: readonly (string | undefined)[]): readonly string[] => parts.filter((p): p is string => !!p && !!normalizeWords(p)).map((p) => normalizeWords(p));

/** A declaration is listed by search only when nothing hides it and nothing on this computer can take it away. */
export const listedBySearch = (d: Decl): boolean => !d.secret && !d.visibleWhen && !d.available;

/** The page list carries no sections now (they come from Kit's pages); a page a caller passes with sections still places its declarations. */
const sectionOf = (page: SettingsPage, id: string): string | undefined =>
  (page as { sections?: readonly { id: string; items: readonly string[] }[] }).sections?.find((s) => s.items.includes(id))?.id;

/**
 * The whole index over a page list, in page order: each screen's destination, then its listed declarations
 * in the order the screen declares them. `buildIndex` takes the pages so a caller (and the rule tests) can
 * build one over a page list with sections filled.
 */
export function buildIndex(pages: readonly SettingsPage[]): readonly SearchEntry[] {
  return pages.flatMap((page) => {
    const screenEntry: SearchEntry = {
      kind: "screen",
      screen: page.id,
      screenTitle: page.title,
      group: page.group,
      label: page.title,
      text: tokensOf([page.title, ...(page.aliases ?? [])]),
      names: namesOf([page.title, ...(page.aliases ?? [])]),
    };
    const own = settingsList().filter((d) => d.id.startsWith(`${page.id}.`) && listedBySearch(d));
    return [
      screenEntry,
      ...own.map((d): SearchEntry => {
        const section = sectionOf(page, d.id);
        return {
          kind: d.kind,
          screen: page.id,
          screenTitle: page.title,
          group: page.group,
          id: d.id,
          label: d.label,
          ...(section ? { section } : {}),
          text: tokensOf([d.label, ...(d.words ?? []), ...(d.aliases ?? [])]),
          names: namesOf([d.label, ...(d.aliases ?? [])]),
        };
      }),
    ];
  });
}

/** The whole index over the page list. */
export const SEARCH_ENTRIES: readonly SearchEntry[] = buildIndex(PAGES);

/** Screen entry for a page id. */
export const screenEntry = (screen: Screen): SearchEntry | undefined => SEARCH_ENTRIES.find((e) => e.kind === "screen" && e.screen === screen);

/** A listed declaration's entry, by id; undefined when search leaves it out. */
export const entryOf = (id: string): SearchEntry | undefined => SEARCH_ENTRIES.find((e) => e.id === id);

/** Where a query sits against an entry: exact name first, then starts-with, then in the label, then in the words. */
function rank(entry: SearchEntry, q: string): number {
  if (entry.names.includes(q)) return 0;
  if (entry.names.some((n) => n.startsWith(q))) return 1;
  const label = normalizeWords(entry.label);
  if (label.includes(q)) return 2;
  if (entry.text.startsWith(q)) return 3;
  return 4;
}

/**
 * Every entry matching all of the query's words, best first (ties keep the page list's order). An empty
 * or wordless query matches nothing: the find box lists the 22 destinations itself when it is empty.
 */
export function searchSettings(query: string): SearchEntry[] {
  const words = normalizeWords(query).split(" ").filter(Boolean);
  if (words.length === 0) return [];
  const q = words.join(" ");
  const hits = SEARCH_ENTRIES.filter((e) => words.every((w) => e.text.includes(w)));
  return hits
    .map((entry, i) => ({ entry, i }))
    .sort((a, b) => rank(a.entry, q) - rank(b.entry, q) || a.i - b.i)
    .map(({ entry }) => entry);
}

/** The page a hit opens (a screen id is its own page). */
export const pageForHit = (hit: SearchEntry): SettingsPage => PAGES_BY_ID[hit.screen];

/** The screens `SCREENS` names, in the page list's order (for callers holding raw screen ids). */
export const screenIds = (): readonly Screen[] => PAGES.map((p) => p.id);

/** Whether a string is one of Settings' screens. */
export const isScreen = (s: string): s is Screen => (SCREENS as readonly string[]).includes(s);
