// The session pane's tab strip, and which tab it opens on. Pure (no DOM, no Solid), so it tests under tsx.
// One list: Sova's eight tabs and the ones extensions add (lib/session-ext-tab) are entries of the same type, Sova's
// first. What each entry draws is SessionPane's.
import { type ExtTabId, isExtTabId } from "./ext-tab-id";

export type BuiltInTabId = "session" | "timeline" | "agents" | "usage" | "time" | "context" | "spec" | "gallery";
export type TabId = BuiltInTabId | ExtTabId;

/** One tab of the strip. */
export interface PaneTab<Id extends TabId = TabId> {
  id: Id;
  label: string;
  /** The title of the extension that adds it; absent, it is Sova's own. */
  from?: string;
}

/** Sova's own tabs, always in the strip, each with its keyboard shortcut (commands/keys). */
export const TABS: readonly PaneTab<BuiltInTabId>[] = [
  { id: "session", label: "Session" },
  { id: "timeline", label: "Timeline" },
  { id: "agents", label: "Agents" },
  { id: "usage", label: "Usage" },
  { id: "time", label: "Time Spent" },
  { id: "context", label: "Context" },
  { id: "spec", label: "Spec" },
  { id: "gallery", label: "Gallery" },
];

/** A tab's name in full, for its hover text and for a screen reader: an extension's says whose it is. */
export const tabName = (t: PaneTab): string => (t.from === undefined ? t.label : `${t.label} · From ${t.from}`);

/** The tab kept for a session, by the name it has now: one of Sova's, or an extension's (whether the strip has that one
    is the pane's to say, once the extension has answered); null for none, or a tab there no longer is. */
export const keptTab = (kept: string | null): TabId | null => {
  // A pane kept on the tab's old name, Explain, opens on Gallery. A kept Sharing is a tab the
  // strip no longer has: it opens as if none were kept, as the draft says.
  const id = kept === "explain" ? "gallery" : kept;
  if (id === null) return null;
  return isExtTabId(id) ? id : (TABS.find((t) => t.id === id)?.id ?? null);
};

/** The tab showing: the one kept for this session while the strip has it, else the pane's fallback. Pure. */
export const openingTab = (kept: string | null, fallback: BuiltInTabId, strip: readonly PaneTab[] = TABS): TabId => {
  const id = keptTab(kept);
  return id !== null && strip.some((t) => t.id === id) ? id : fallback;
};
