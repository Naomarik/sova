/**
 * The find box's search over rows already reduced to their words: each listable declaration's kind, search label,
 * normalized words and names, whether it is set elsewhere and whether a condition guards it. search.ts makes the rows
 * from the declarations; the find box's own chunk reads them from the generated table (find-table.generated.ts), so
 * neither the declarations nor Kit's page copy ride in it. Pure, DOM- and Solid-free, and imports no declaration
 * (Kit's section rule, settings-kit/section.ts, is pure and imports only types).
 */
import type { Section } from "../../../shared/settings-kit";
import type { DeclKind, Screen } from "../../../shared/settings/declare";
import { sectionStateOf, type SectionShape, type SectionWorld } from "../settings-kit/section";
import type { PageGroupId, SettingsPage } from "./pages";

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

/** One row the find box can show: a screen, a section, or one of a screen's declarations. */
export interface SearchEntry {
  /** "screen" for a screen destination, "section" for a section, else the declaration's kind (switch, choice, …, action, fact). */
  readonly kind: "screen" | "section" | DeclKind;
  readonly screen: Screen;
  readonly screenTitle: string;
  readonly group: PageGroupId;
  /** The declaration's id; absent on a screen or section destination. */
  readonly id?: string;
  /** The declaration's row a section hit opens at (a setting hit folded into its section), scrolled to and focused. */
  readonly item?: string;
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

/**
 * A listable (not secret) declaration as search reads it: [id, kind, search label, words, names, set elsewhere,
 * guarded by visibleWhen, guarded by available]. Words and names are already normalized.
 */
export type FindRow = readonly [id: string, kind: DeclKind, label: string, text: string, names: readonly string[], setElsewhere: 0 | 1, visibleWhen: 0 | 1, available: 0 | 1];

/**
 * A section of a screen's page as search reads it: [its address id, its heading ("" for none), whether it places its
 * settings (1 on a kit-drawn screen; a hand-drawn screen's placeholder places none), the declaration ids it holds,
 * and, when the section or one of its views carries a page condition (item 115), the section's shape for its state].
 */
export type FindSectionRow = readonly [id: string, title: string, placed: 0 | 1, ids: readonly string[], shape?: SectionShape];

/** A section row in this world: hidden or unavailable now by Kit's sectionState over the ids and page conditions it holds. */
export function searchSectionOf([id, title, placed, ids, shape]: FindSectionRow, world: SectionWorld): SearchSection {
  const state = sectionStateOf(shape ?? { items: ids.map((row) => ({ ids: [row] })) }, world);
  return { id, ...(title ? { title } : {}), items: placed ? ids : [], ...(state.hidden ? { hidden: true } : {}), ...(state.unavailable ? { unavailable: true } : {}) };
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

export const tokensOf = (parts: readonly (string | undefined)[]): string => normalizeWords(parts.filter((p): p is string => !!p && !!p.trim()).join(" "));
export const namesOf = (parts: readonly (string | undefined)[]): readonly string[] =>
  parts.filter((p): p is string => !!p && !!normalizeWords(p)).map((p) => normalizeWords(p));

/** A screen's own destination. */
export const screenEntryOf = (page: SettingsPage): SearchEntry => ({
  kind: "screen",
  screen: page.id,
  screenTitle: page.title,
  group: page.group,
  label: page.title,
  text: tokensOf([page.title, ...(page.aliases ?? [])]),
  names: namesOf([page.title, ...(page.aliases ?? [])]),
});

const noSections: SectionsOf = () => [];

/**
 * The whole index over a page list and its rows, in page order: each screen's destination, its sections (from the
 * injected lookup), then its listed declarations in the order the rows hold them. A setting hit folds into the
 * section's hit when the setting is the section's only item, or its label equals the section's heading: the section
 * keeps the setting's words and names, and opens at that row (`item`). Otherwise both stay.
 */
export function indexOver(pages: readonly SettingsPage[], rows: readonly FindRow[], opts: { sections?: SectionsOf; visibility?: VisibilityOf } = {}): readonly SearchEntry[] {
  const sectionsOf = opts.sections ?? noSections;
  const visibilityOf = opts.visibility;
  return pages.flatMap((page) => {
    const sections = sectionsOf(page.id);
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
    // The setting rows folded into each section: their words, names and ids, in the page's row order.
    const folded = new Map<string, { text: string[]; names: string[]; items: string[] }>();
    const own = rows.filter((r) => r[0].startsWith(`${page.id}.`)).flatMap(([id, kind, label, text, names, setElsewhere, visibleWhen, available]): SearchEntry[] => {
      // Item 52: a declared part's row is `<base id>#<key>`: it follows its base's shown/available state and sits in
      // the base's section, as a hit of its own (never folded into the section: its words are its own).
      const hash = id.indexOf("#");
      const baseId = hash > 0 ? id.slice(0, hash) : id;
      const part = hash > 0;
      // Without a live lookup, only an unconditional declaration is listed: a hidden (visibleWhen) or
      // unavailable (available) one waits for the caller to say it is shown and available now.
      const state = visibilityOf ? visibilityOf(baseId) : { shown: !visibleWhen, available: !available };
      if (!state.shown || !state.available) return [];
      const section = sections.find((s) => s.items.includes(id) || (part && s.items.includes(baseId)));
      // A row placed only in a section hidden or unavailable now (a page condition, item 115: its unconditioned
      // actions too) is not listed while that section is.
      if (section && (section.hidden || section.unavailable)) return [];
      // Set elsewhere (a chat's menu): no control of the screen holds it until a section places it.
      if (setElsewhere && !section) return [];
      const sectionEntry = section && sectionEntries.find((e) => e.section === section.id);
      const sameTitle = !!(section?.title && normalizeWords(label) === normalizeWords(section.title));
      if (!part && sectionEntry && section && (section.items.length === 1 || sameTitle)) {
        const f = folded.get(section.id) ?? { text: [], names: [], items: [] };
        f.text.push(text);
        f.names.push(...names);
        f.items.push(id);
        folded.set(section.id, f);
        return [];
      }
      return [
        {
          kind,
          screen: page.id,
          screenTitle: page.title,
          group: page.group,
          id,
          label,
          ...(section ? { section: section.id, ...(section.title ? { sectionTitle: section.title } : {}) } : {}),
          text,
          names,
        },
      ];
    });
    for (const [sectionId, f] of folded) {
      const at = sectionEntries.findIndex((e) => e.section === sectionId);
      if (at < 0) continue;
      const entry = sectionEntries[at]!;
      const labelOf = (id: string) => rows.find((r) => r[0] === id)?.[2];
      const titled = f.items.find((id) => {
        const label = labelOf(id);
        return !!label && normalizeWords(label) === normalizeWords(entry.label);
      });
      const item = titled ?? f.items[0]!;
      const own = labelOf(item);
      // The fold keeps one hit, but it reads the setting's own name when that differs from the section's heading
      // (main chat's ruling F2: "Ingress port", not "Through another computer"); otherwise it reads the heading.
      const label = own && normalizeWords(own) !== normalizeWords(entry.label) ? own : entry.label;
      sectionEntries[at] = { ...entry, label, text: tokensOf([entry.text, ...f.text]), names: namesOf([...entry.names, ...f.names]), item };
    }
    return [screenEntryOf(page), ...sectionEntries, ...own];
  });
}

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
 * Every entry of an index matching all of the query's words, best first (ties keep the index's order). An empty or
 * wordless query matches nothing: the find box lists the 22 destinations itself when it is empty.
 */
export function searchIndex(query: string, index: () => readonly SearchEntry[]): SearchEntry[] {
  const words = normalizeWords(query).split(" ").filter(Boolean);
  if (words.length === 0) return [];
  const q = words.join(" ");
  const hits = index().filter((e) => words.every((w) => e.text.includes(w)));
  return hits
    .map((entry, i) => ({ entry, i }))
    .sort((a, b) => rank(a.entry, q) - rank(b.entry, q) || a.i - b.i)
    .map(({ entry }) => entry);
}
