import { PAGES } from "./pages";

/** The find box's trigger label: "Find a setting · all 22", counted from the page list. Its own module, so the
    dialog's frame shows it without loading the search index (lib/settings/search.ts re-exports it). */
export const FIND_LABEL = `Find a setting · all ${PAGES.length}`;
