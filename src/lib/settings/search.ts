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
import { SCREENS, isSetting, type Decl, type DeclKind, type Screen } from "../../../shared/settings/declare";
import { settingsList } from "../../../shared/settings/index";
import { PAGES, PAGES_BY_ID, type PageGroupId, type SettingsPage } from "./pages";

/** The find box's trigger label: "Find a setting · all 22", counted from the page list. */
export const FIND_LABEL = `Find a setting · all ${PAGES.length}`;

/** One section of a screen, as its screen page declares it (Kit's pages, injected). */
export interface SearchSection {
  /** The section's address id: `#/settings/<screen>/section/<id>`. */
  readonly id: string;
  /** Its heading on the screen; a screen's opening section has none, and is no destination of its own. */
  readonly title?: string;
  /** The declaration ids it shows, in order. */
  readonly items: readonly string[];
  /** Hidden now (every item in it is), as Kit's sectionState says: not a destination while so. */
  readonly hidden?: boolean;
  /** Not on this computer (every item in it isn't), as Kit's sectionState says: not a destination while so. */
  readonly unavailable?: boolean;
}

/** One screen's sections, in page order: the screen pages' lookup, injected. Default: none. */
export type SectionsOf = (screen: Screen) => readonly SearchSection[];

/** One declaration's live state on its screen: shown (`visibleWhen` holds) and available on this computer (`available`). */
export interface DeclVisibility {
  readonly shown: boolean;
  readonly available: boolean;
}

/** Each declaration's live shown/available state, injected. Without it, a conditional declaration (visibleWhen or available) is left out. */
export type VisibilityOf = (id: string) => DeclVisibility;

export interface SearchOptions {
  readonly sections?: SectionsOf;
  readonly visibility?: VisibilityOf;
  /** The declarations to index; default `settingsList()`. Only a rule test passes a fixture here. */
  readonly declarations?: readonly Decl[];
}

const noSections: SectionsOf = () => [];

/** One row the find box can show: a screen, a section, or one of a screen's declarations. */
export interface SearchEntry {
  /** "screen" for a screen destination, "section" for a section, else the declaration's kind (switch, choice, …, action, fact). */
  readonly kind: "screen" | "section" | DeclKind;
  readonly screen: Screen;
  readonly screenTitle: string;
  readonly group: PageGroupId;
  /** The declaration's id; absent on a screen or section destination. */
  readonly id?: string;
  /** What the row reads: the screen's title, the section's title, or the declaration's search label (`searchLabel`, else its `label`). */
  readonly label: string;
  /** The section's address id, when the hit is a section or a declaration a section places. */
  readonly section?: string;
  /** The section's heading, so a hit can show which part of the screen it opens. */
  readonly sectionTitle?: string;
  /** Lowercase words, punctuation as spaces: the declaration's label and searchLabel, words and aliases; the screen's title and aliases; the section's title and id. */
  readonly text: string;
  /** The entry's own names, normalized: the screen's title and old names, the section's title, or the declaration's label, searchLabel and old names. */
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
const namesOf = (parts: readonly (string | undefined)[]): readonly string[] =>
  parts.filter((p): p is string => !!p && !!normalizeWords(p)).map((p) => normalizeWords(p));

/**
 * A declaration's search label: `searchLabel` when declared (the words a hit shows and is found by), else
 * its `label`. The plain `label` stays findable beside it.
 * TODO: drop the cast once the foundation merge adds `searchLabel` to declare.ts.
 */
const searchLabelOf = (d: Decl): string => (d as { searchLabel?: string }).searchLabel ?? d.label;

/** The labels a declaration is found by: its plain label and its search label, once each. */
const declaredLabelsOf = (d: Decl): readonly string[] => [...new Set([d.label, searchLabelOf(d)])];

/** A declaration's static search words, normalized once (declarations never change). */
const staticWords = new Map<string, { text: string; names: readonly string[] }>();
function wordsOfDecl(d: Decl): { text: string; names: readonly string[] } {
  const cached = staticWords.get(d.id);
  if (cached) return cached;
  const labels = declaredLabelsOf(d);
  const words = { text: tokensOf([...labels, ...(d.words ?? []), ...(d.aliases ?? [])]), names: namesOf([...labels, ...(d.aliases ?? [])]) };
  staticWords.set(d.id, words);
  return words;
}

/**
 * The whole index over a page list, in page order: each screen's destination, its sections (from the
 * injected lookup), then its listed declarations in the order the screen declares them.
 */
export function buildIndex(pages: readonly SettingsPage[], opts: SearchOptions = {}): readonly SearchEntry[] {
  const sectionsOf = opts.sections ?? noSections;
  const visibilityOf = opts.visibility;
  const all = opts.declarations ?? settingsList();
  return pages.flatMap((page) => {
    const sections = sectionsOf(page.id);
    const screenEntry: SearchEntry = {
      kind: "screen",
      screen: page.id,
      screenTitle: page.title,
      group: page.group,
      label: page.title,
      text: tokensOf([page.title, ...(page.aliases ?? [])]),
      names: namesOf([page.title, ...(page.aliases ?? [])]),
    };
    // A section is a destination while it has a heading and is shown and available here.
    const sectionEntries: SearchEntry[] = sections.flatMap((section): SearchEntry[] =>
      section.title && !section.hidden && !section.unavailable
        ? [
            {
              kind: "section",
              screen: page.id,
              screenTitle: page.title,
              group: page.group,
              label: section.title,
              section: section.id,
              sectionTitle: section.title,
              text: tokensOf([section.title, section.id.replace(/-/g, " ")]),
              names: namesOf([section.title]),
            },
          ]
        : [],
    );
    const own = all.filter((d) => d.id.startsWith(`${page.id}.`)).flatMap((d): SearchEntry[] => {
      if (d.secret) return [];
      // Without a live lookup, only an unconditional declaration is listed: a hidden (visibleWhen) or
      // unavailable (available) one waits for the caller to say it is shown and available now.
      const state = visibilityOf ? visibilityOf(d.id) : { shown: !d.visibleWhen, available: !d.available };
      if (!state.shown || !state.available) return [];
      const section = sections.find((s) => s.items.includes(d.id));
      // Set elsewhere (a chat's menu): no control of the screen holds it until a section places it.
      if (isSetting(d) && d.setElsewhere && !section) return [];
      const words = wordsOfDecl(d);
      return [
        {
          kind: d.kind,
          screen: page.id,
          screenTitle: page.title,
          group: page.group,
          id: d.id,
          label: searchLabelOf(d),
          ...(section ? { section: section.id, ...(section.title ? { sectionTitle: section.title } : {}) } : {}),
          text: words.text,
          names: words.names,
        },
      ];
    });
    return [screenEntry, ...sectionEntries, ...own];
  });
}

/** Screen entry for a page id (the same with any lookup: a destination names no declaration). */
export const screenEntry = (screen: Screen): SearchEntry | undefined => {
  const page = PAGES_BY_ID[screen];
  if (!page) return undefined;
  return {
    kind: "screen",
    screen: page.id,
    screenTitle: page.title,
    group: page.group,
    label: page.title,
    text: tokensOf([page.title, ...(page.aliases ?? [])]),
    names: namesOf([page.title, ...(page.aliases ?? [])]),
  };
};

/** A listed declaration's entry, by id; undefined when search leaves it out under these options. */
export const entryOf = (id: string, opts: SearchOptions = {}): SearchEntry | undefined => buildIndex(PAGES, opts).find((e) => e.id === id);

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
export function searchSettings(query: string, opts: SearchOptions = {}): SearchEntry[] {
  const words = normalizeWords(query).split(" ").filter(Boolean);
  if (words.length === 0) return [];
  const q = words.join(" ");
  const hits = buildIndex(PAGES, opts).filter((e) => words.every((w) => e.text.includes(w)));
  return hits
    .map((entry, i) => ({ entry, i }))
    .sort((a, b) => rank(a.entry, q) - rank(b.entry, q) || a.i - b.i)
    .map(({ entry }) => entry);
}

/** The page a hit opens (a screen id is its own page). */
export const pageForHit = (hit: SearchEntry): SettingsPage => PAGES_BY_ID[hit.screen];

/** Whether a string is one of Settings' screens. */
export const isScreen = (s: string): s is Screen => (SCREENS as readonly string[]).includes(s);
