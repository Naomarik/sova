import { PAGES } from "./pages";

/** The find box's trigger label: "Find a setting · all 22", counted from the page list. Its own module, so the
    dialog's frame shows it without loading the search index (lib/settings/search.ts re-exports it). */
export const FIND_LABEL = `Find a setting · all ${PAGES.length}`;

/** The line under a hit's label: its screen's group for a screen hit; otherwise "In <screen>", and the section's
    heading too when it isn't the hit's own label (a folded hit found by its section's heading shows both names, e.g.
    "Ingress port" with "In Public links · Through another computer"). */
export function hitDesc(
  hit: { readonly kind: string; readonly label: string; readonly sectionTitle?: string },
  screenTitle: string,
  groupLabel: string,
): string {
  if (hit.kind === "screen") return groupLabel;
  const section = hit.sectionTitle && hit.sectionTitle !== hit.label ? hit.sectionTitle : undefined;
  return `In ${screenTitle}${section ? ` · ${section}` : ""}`;
}
