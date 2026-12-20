/**
 * "Find a setting": the search index, built only from the page list (screen titles and screen aliases),
 * the declarations' static words (`label`, `searchLabel`, `words`, `aliases`; settings, buttons and facts) and the
 * screens' sections (from Kit's screen pages, injected). No runtime value is ever indexed, so no named
 * server, login, model, profile or project can appear in a hit.
 *
 * What is left out: a `secret` declaration always; a declaration set outside Settings (`setElsewhere`)
 * until a screen's section places it; and any conditional declaration (`visibleWhen` or `available`) unless
 * the caller's injected live lookup says it is shown and available now — with no lookup, every
 * conditional declaration is left out, because only the screen knows the current values and this computer. A hit names its screen, its section (the section's
 * address id and name) when placed in one, and the declaration; a section is a destination of its own.
 * Pure and DOM-free.
 */
import { SCREENS, isSetting, searchLabelOf, type Decl, type Screen } from "../../../shared/settings/declare";
import { settingsList } from "../../../shared/settings/index";
import { indexOver, searchIndex, screenEntryOf, namesOf, tokensOf, type FindRow, type SearchEntry, type SectionsOf, type VisibilityOf } from "./find-core";
import { PAGES, PAGES_BY_ID, type SettingsPage } from "./pages";

export { FIND_LABEL } from "./find-label";
export { normalizeWords, type DeclVisibility, type FindRow, type SearchEntry, type SearchSection, type SectionsOf, type VisibilityOf } from "./find-core";

export interface SearchOptions {
  readonly sections?: SectionsOf;
  readonly visibility?: VisibilityOf;
  /** The declarations to index; default `settingsList()`. Only a rule test passes a fixture here. */
  readonly declarations?: readonly Decl[];
}

/** The labels a declaration is found by: its plain label and its search label, once each. */
const declaredLabelsOf = (d: Decl): readonly string[] => [...new Set([d.label, searchLabelOf(d)])];

/** A declaration's row, made once per declaration object (an injected declaration reusing a real id gets its own). */
const rows = new WeakMap<Decl, FindRow>();

/**
 * A listable declaration as search reads it (find-core's FindRow): its words and names normalized from its label,
 * searchLabel, words and aliases. The generated table (find-table.generated.ts) holds exactly these rows.
 */
export function rowOf(d: Decl): FindRow {
  const cached = rows.get(d);
  if (cached) return cached;
  const labels = declaredLabelsOf(d);
  const row: FindRow = [
    d.id,
    d.kind,
    searchLabelOf(d),
    tokensOf([...labels, ...(d.words ?? []), ...(d.aliases ?? [])]),
    namesOf([...labels, ...(d.aliases ?? [])]),
    isSetting(d) && d.setElsewhere ? 1 : 0,
    d.visibleWhen ? 1 : 0,
    d.available ? 1 : 0,
  ];
  rows.set(d, row);
  return row;
}

/** The rows of the declarations search may list: every one but a secret, in the declarations' order. */
/**
 * A declared part's row (item 52: a button declared in a base setting's or action's `parts`): its own label, with
 * its base declaration's kind and flags, its id `<base id>#<key>`; the find box places it in its base's section and
 * hides it with its base.
 */
const partRowsOf = (d: Decl): FindRow[] => {
  const parts = (d as { parts?: readonly { key: string; label: string; find?: false }[] }).parts;
  if (!parts || parts.length === 0) return [];
  // A part marked find: false (shown only in a passing state or as a variant) has no row.
  return parts.filter((p) => p.find !== false).map((p): FindRow => [`${d.id}#${p.key}`, d.kind, p.label, tokensOf([p.label]), namesOf([p.label]), isSetting(d) && d.setElsewhere ? 1 : 0, d.visibleWhen ? 1 : 0, d.available ? 1 : 0]);
};

/**
 * The find rows of a declaration list. A secret is never listed; neither is a fact some visibleWhen names (a
 * condition-only fact, item 134: held under the parity allowance like MSH-012's mesh.on): it has no drawn row to
 * jump to, and needs no page section. A declaration with `parts` (item 52) is followed by one row per part.
 */
export const rowsOf = (decls: readonly Decl[], drawnFacts: ReadonlySet<string> = new Set()): FindRow[] => {
  const conditionFacts = new Set(decls.flatMap((d) => (d.visibleWhen ? [d.visibleWhen.setting] : [])));
  // Only a fact that is condition-only (named by a visibleWhen and drawn nowhere) has no row: a fact both drawn and
  // used as a condition keeps its find entry. A declaration with `parts` (item 52) is followed by one row per part.
  return decls
    .filter((d) => !d.secret && !(d.kind === "fact" && conditionFacts.has(d.id) && !drawnFacts.has(d.id)))
    .flatMap((d) => [rowOf(d), ...partRowsOf(d)]);
};

/**
 * The whole index over a page list, in page order: each screen's destination, its sections (from the
 * injected lookup), then its listed declarations in the order the screen declares them.
 */
export function buildIndex(pages: readonly SettingsPage[], opts: SearchOptions = {}): readonly SearchEntry[] {
  return indexOver(pages, rowsOf(opts.declarations ?? settingsList()), opts);
}

/** Screen entry for a page id (the same with any lookup: a destination names no declaration). */
export const screenEntry = (screen: Screen): SearchEntry | undefined => {
  const page = PAGES_BY_ID[screen];
  return page ? screenEntryOf(page) : undefined;
};

/** A listed declaration's entry, by id (a setting folded into its section is that section's hit): undefined when search leaves it out under these options. */
export const entryOf = (id: string, opts: SearchOptions = {}): SearchEntry | undefined => buildIndex(PAGES, opts).find((e) => e.id === id || e.item === id);

/**
 * Every entry matching all of the query's words, best first (ties keep the page list's order). An empty
 * or wordless query matches nothing: the find box lists the 22 destinations itself when it is empty.
 */
export function searchSettings(query: string, opts: SearchOptions = {}): SearchEntry[] {
  return searchIndex(query, () => buildIndex(PAGES, opts));
}

/** The page a hit opens (a screen id is its own page). */
export const pageForHit = (hit: SearchEntry): SettingsPage => PAGES_BY_ID[hit.screen];

/** Whether a string is one of Settings' screens. */
export const isScreen = (s: string): s is Screen => (SCREENS as readonly string[]).includes(s);
