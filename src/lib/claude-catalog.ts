import { createEffect, createResource, createRoot, createSignal, getOwner, on, onCleanup, type ResourceReturn } from "solid-js";
import type { DelegateOptions } from "../../shared/protocol";
import { mergeClaudeCatalog } from "../../pi-config/extensions/claude-code/catalog.ts";
import { getClaudeCatalog, getDelegateOptions } from "./api";
import { loadModels, modelList } from "./models";

/**
 * The Claude models this page knows beyond the built-in list (GET /api/claude/catalog), merged into
 * the same catalog the server reads, so lookups stay synchronous. Loaded when the session feed opens
 * and each time the server says the list changed (session-feed.ts).
 */
const [changes, setChanges] = createSignal(0);
const [lastKnown, setLastKnown] = createSignal(false);

/** Whether Claude Code's table couldn't be read, so the list is the last one known. */
export const claudeListIsLastKnown = lastKnown;
export const LAST_KNOWN_LIST_LINE = "Showing the last known Claude models: Sova couldn't read Claude Code's model table.";

/**
 * What a Settings tab's model rows are built from (GET /api/settings/delegate/options), kept current
 * while the tab is open: when the Claude list changes it's read again and the rows take it in place,
 * never reading "Checking…" meanwhile, and a read that fails leaves the rows as they are. Call it in
 * a component's setup.
 *
 * One live read per mounted reader: every caller under a live owner (the kit's model rows, and a screen
 * whose couldn't-check banner follows the same list) takes the same resource and makes one request;
 * the last owner to go disposes of it, and the next screen reads afresh.
 */
let sharedOptions: { resource: ResourceReturn<DelegateOptions>; holders: number; dispose: () => void } | null = null;
export function liveDelegateOptions(): ResourceReturn<DelegateOptions> {
  if (!sharedOptions) {
    let resource!: ResourceReturn<DelegateOptions>;
    let dispose!: () => void;
    createRoot((d) => {
      dispose = d;
      resource = createResource(getDelegateOptions);
      const { mutate } = resource[1];
      createEffect(on(changes, () => void getDelegateOptions().then((next) => mutate(() => next), () => undefined), { defer: true }));
    });
    sharedOptions = { resource, holders: 0, dispose };
  }
  const held = sharedOptions;
  held.holders++;
  if (getOwner()) {
    onCleanup(() => {
      if (sharedOptions !== held) return;
      held.holders--;
      if (held.holders === 0) {
        sharedOptions = null;
        held.dispose();
      }
    });
  }
  return held.resource;
}
/** Read the shared list again, while something holds it (a screen's own Check Again, for the rows on it). */
export const refetchDelegateOptions = (): void => void sharedOptions?.resource[1].refetch();

/**
 * Best-effort: without an answer the page keeps the list it has. `serverChanged`: the server said its list
 * changed (`claude_models_changed`), so the rows it builds (model options, the model list) are read again
 * even when this read brings the page nothing new. The catalog is read from the file, which can be ahead of
 * the server's own list: an earlier change's notice can arrive after a later write, and the page then holds
 * the new list while the rows it just read were built from the old one. The server's notice of that later
 * write is the moment its rows have it.
 */
export async function loadClaudeCatalog(opts: { serverChanged?: boolean } = {}): Promise<void> {
  const info = await getClaudeCatalog().catch(() => null);
  if (!info) return;
  setLastKnown(info.lastKnown);
  if (!mergeClaudeCatalog(info.data) && !opts.serverChanged) return;
  setChanges((n) => n + 1);
  if (modelList()) void loadModels().catch(() => undefined);
}
