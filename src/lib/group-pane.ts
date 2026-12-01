import { createSignal } from "solid-js";

/**
 * A pane's id, issued once per session path and kept for as long as the tab lives: it suffixes
 * every DOM id inside the pane, so Move Left must not renumber the view, and a member that leaves
 * and comes back finds its own ids again. The path itself can't
 * be the id — it is long and full of characters an id shouldn't carry.
 */
const paneIds = new Map<string, string>();
let paneSeq = 0;

export function paneIdFor(path: string): string {
  let id = paneIds.get(path);
  if (!id) {
    id = `p${++paneSeq}`;
    paneIds.set(path, id);
  }
  return id;
}

/**
 * The pane the workspace has focused, for the app shell outside it — the skip link's target, and
 * which session the shell treats as "the one on screen". It can't be read off the route: moving
 * between panes only REPLACES the URL (focus is not history), and replaceState fires no
 * hashchange, so a route-derived answer would name the pane you left.
 */
const [workspaceFocus, setWorkspaceFocus] = createSignal<string | null>(null);
export { workspaceFocus, setWorkspaceFocus };
