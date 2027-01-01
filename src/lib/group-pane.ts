import { createSignal } from "solid-js";
import type { SessionSummary } from "../../shared/protocol";
import { scratchDeleteBlock } from "./scratch";
import { sessionWorking } from "./workers";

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

/** Whether a member is mid-turn: what the tab's live dot and Archive's refusal both read. */
export const running = (s: Pick<SessionSummary, "busy" | "live" | "workers"> | undefined): boolean => !!s && (s.busy || sessionWorking(s) > 0);

/**
 * The pane menu's last row, and why it can't run now ("" when it can): Delete for a scratch member, which is never
 * archived; Archive for any other session started in Sova; null, no row, for one that wasn't. `localBusy`: this tab's own
 * run of it, newer than the list, as every Delete reads it.
 */
export function endRow(
  s: Pick<SessionSummary, "origin" | "live" | "busy" | "scratch" | "workers">,
  localBusy?: boolean,
): { act: "archive" | "delete"; blocked: string } | null {
  if (s.scratch) return { act: "delete", blocked: scratchDeleteBlock({ ...s, busy: localBusy ?? s.busy }) ?? "" };
  if (s.origin !== "web") return null;
  return { act: "archive", blocked: s.live ? "This session is open in a terminal." : running(s) ? "It's mid-turn. Stop it or wait, then archive it." : "" };
}

/**
 * The group's members whose file is gone: no row in the whole session list. A scratch session's file only goes by a
 * Delete, here or in another window, so one last `seen` as scratch was deleted and is not among them, nor is an id
 * deleted here: the list can lose its row before the delete has answered and before the group's copy forgets it.
 */
export const goneMembers = <M extends { id: string }>(
  members: readonly M[],
  listed: ReadonlySet<string>,
  seen: ReadonlyMap<string, Pick<SessionSummary, "scratch">>,
  deletedHere: (id: string) => boolean,
): M[] => members.filter((m) => !listed.has(m.id) && !seen.get(m.id)?.scratch && !deletedHere(m.id));
