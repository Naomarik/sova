/**
 * What Sova says about the filter at the top of the session list (src/components/ListTop.tsx and the notes Sidebar.tsx
 * stands in its regions). The sentences and when each is true, pure: an extension's filter never hides a session without one
 * of these on screen. Numbers come from the page's engine (src/lib/list-top-filter.ts), over the rows the pane lists.
 */

/** What the place's filter is doing to the list right now. */
export interface TopFacts {
  /** It hides something, or might: the one condition every line, the folded dot and the actions on all rows go by
      (lib/list-top-filter `TopRead.hides`). */
  hides: boolean;
  /** Rows it hides: not archived, and the archived ones among those read. */
  hidden: { open: number; archived: number };
  /** Archived rows the page hasn't read, so nobody knows whether the filter hides them. */
  archivedUnread: boolean;
  /** A search is on: matches of it the filter hides. */
  searching: boolean;
  outside: number;
}

const sessions = (n: number): string => (n === 1 ? "1 session" : `${n} sessions`);
const matches = (n: number): string => (n === 1 ? "1 match" : `${n} matches`);

/** The line under the controls, or null when the filter hides nothing and could hide nothing. */
export function hiddenLine(f: TopFacts): string | null {
  if (!f.hides) return null;
  if (f.searching) {
    // A search reads the archived rows too: until they are there, "0" would only be a guess.
    return f.outside === 0 && f.archivedUnread ? "Reading archived sessions…" : `${matches(f.outside)} outside this filter`;
  }
  const { open, archived } = f.hidden;
  if (open > 0) return archived > 0 ? `${open} hidden, and ${archived} archived` : `${open} hidden by this filter`;
  return archived > 0 ? `${archived} archived hidden by this filter` : "This filter applies to archived sessions too";
}

/** Whether Show All brings anything back: not for a search that matches nothing outside. */
export const offersAll = (f: TopFacts): boolean => f.hides && (!f.searching || f.outside > 0);

/** The spoken count of the list while the filter is on: how many it shows, then the line's own words, once. */
export function spokenCount(shown: number, f: TopFacts): string {
  const line = hiddenLine(f);
  return `${f.searching ? matches(shown) : sessions(shown)}.${line ? ` ${line.replace(/…$/, "")}.` : ""}`;
}

/** Needs you's line: the waiting sessions the filter left out. `atLeast`: the digest was cut, so there may be more.
    Null with none left out, unless it was cut: then nobody can say there are none. */
export function outsideLine(leftOut: number, listed: number, atLeast = false): string | null {
  if (leftOut === 0) return atLeast ? "More may be outside this filter" : null;
  return `${atLeast ? "At least " : ""}${leftOut} ${listed > 0 ? "more " : ""}outside this filter`;
}

/** A list with no row left: its title, its sentence, and what the button does. */
export interface EmptyWords {
  title: string;
  body?: string;
  action: "clear-search" | "show-all" | null;
}

/** `total`: every session of the pane; `query`: the search as typed (trimmed). */
export function emptyWords(query: string, total: number, f: Pick<TopFacts, "hides" | "outside">): EmptyWords {
  // No search: the line above the list has Show All when the place's filter did it.
  if (!query) return { title: `0 of ${sessions(total)} ${total === 1 ? "matches" : "match"} this filter.`, action: null };
  if (f.hides && f.outside > 0)
    return { title: `0 matches for “${query}” in this filter.`, body: `${matches(f.outside)} outside it.`, action: "show-all" };
  return { title: `0 of ${total} match “${query}”.`, body: "We search titles, folders, models, and tags.", action: "clear-search" };
}

/** A user group's end while the filter hides some of its sessions; `listed`: the ones it still shows. */
export const groupOutsideNote = (n: number, listed: number): string => `${listed > 0 ? `${n} more` : sessions(n)} outside this filter.`;
/** Folders, emptied by the filter. */
export const FOLDERS_FILTERED_NOTE = "No folder sessions match this filter.";
/** The Archive, once read, emptied by the filter. */
export const ARCHIVE_FILTERED_NOTE = "No archived sessions match this filter.";
/** The folded list's dot, in its button's name and tooltip. */
export const FILTER_ON = "A filter is on";

/** Why an option can't be chosen: beside it, and in a sentence once someone tries. */
export const refusedWords = "Too many labels in use";
export const refusedSentence = (label: string): string => `${label} can't be used: too many labels in use.`;
export const staleWords = (title: string): string => `${title} isn't answering. This may be old.`;
export const waitingWords = (title: string): string => `Waiting for ${title}…`;
/** A button run says it is still waiting after this long. */
export const RUN_WAIT_MS = 2000;
/** A run that ended well is said for this long. */
export const RUN_DONE_MS = 6000;

/** The tab an arrow key moves to, skipping the ones that can't be chosen; null: the key isn't the strip's, or nowhere to go. */
export function tabAfter(key: string, at: number, usable: readonly boolean[]): number | null {
  const n = usable.length;
  const step = key === "ArrowRight" ? 1 : key === "ArrowLeft" ? -1 : 0;
  if (step) {
    for (let k = 1; k < n; k++) {
      const i = (((at + step * k) % n) + n) % n;
      if (usable[i]) return i;
    }
    return null;
  }
  const i = key === "Home" ? usable.indexOf(true) : key === "End" ? usable.lastIndexOf(true) : -1;
  return i >= 0 && i !== at ? i : null;
}
