/**
 * The lightweight store metadata the Settings frame and shared page read (PLACES, where each store lives, whether
 * it is synced and whether it holds one value), kept in step with the full STORES table in stores.ts (its owner
 * modules, files and keys) by store-shapes.test.ts. Frame reads this module, never stores.ts's full table, so the
 * frame chunk carries no store files or owners. Pure, DOM- and Solid-free.
 */
import type { SyncCategory } from "../protocol";

/**
 * Where a store lives. `browser`: this browser only; `computer`: this computer, shared by every browser
 * that opens Sova here; `host`: this Sova host (a computer that may be one of several in a mesh);
 * `project-file`: a project's own committed file; `per-project`: kept by Sova for one project.
 */
export const PLACES = {
  browser: "This browser",
  computer: "This computer",
  host: "This host",
  "project-file": "Project file",
  "per-project": "Per project",
} as const;
export type Place = keyof typeof PLACES;
export type { SyncCategory };

/** The fields of a store the frame, the shared page and declaration validation read. */
export interface StoreShape {
  place: Place;
  sync?: { category: SyncCategory };
  single?: true;
  pagesOnly?: string;
}

export const STORE_SHAPES = {
  decisions: { place: "host" },
  "decisions-key": { place: "host", single: true },
  baton: { place: "host" },
  web: { place: "host", sync: { category: "settings" } },
  overseer: { place: "host" },
  "overseer-notes": { place: "host", single: true },
  "topic-outline": { place: "computer" },
  "session-titles": { place: "host" },
  align: { place: "computer", sync: { category: "settings" } },
  "team-briefing": { place: "computer" },
  "align-worker-card": { place: "computer" },
  push: { place: "host" },
  "push-devices": { place: "host" },
  "model-policy": { place: "computer", sync: { category: "settings" } },
  "provider-limits": { place: "computer", sync: { category: "settings" } },
  memory: { place: "computer" },
  "project-overseer": { place: "per-project" },
  "session-profiles": { place: "host", sync: { category: "settings" } },
  "subagent-profiles": { place: "computer", sync: { category: "settings" } },
  "default-profile": { place: "host" },
  "profile-hidden": { place: "host" },
  "merge-def": { place: "project-file" },
  "merge-queue-switch": { place: "host" },
  "merge-queue-strategy": { place: "host" },
  "merge-queue-scan": { place: "host" },
  "merge-queue-models": { place: "host" },
  "browser-recent-count": { place: "browser", single: true },
  "browser-compress-work": { place: "browser", single: true },
  "browser-show-summaries": { place: "browser", single: true },
  "browser-row-hover-card": { place: "browser", single: true },
  "context-approval": { place: "host" },
  "agent-cpu": { place: "host" },
  updates: { place: "host" },
  "claude-accounts": { place: "computer" },
  "claude-pool": { place: "host" },
  auth: { place: "computer", sync: { category: "logins" }, single: true },
  "browser-accounts-tab": { place: "browser", single: true },
  "mcp-list": { place: "computer" },
  "mcp-rows": { place: "host" },
  "mcp-secrets": { place: "host", single: true },
  "mcp-auth": { place: "computer", single: true },
  "mcp-trust": { place: "host" },
  "search-settings": { place: "host" },
  extensions: { place: "host" },
  "extension-link-trust": { place: "host" },
  "mode-default": { place: "computer", sync: { category: "settings" } },
  "web-defaults": { place: "host", sync: { category: "settings" } },
  "subagent-profiles-default": { place: "computer" },
  peers: { place: "host" },
  "public-links": { place: "host" },
  "share-account-token": { place: "host", single: true },
  "visitor-logging": { place: "host" },
  outreach: { place: "host" },
  "profile-trust": { place: "host" },
  "browser-theme": { place: "browser" },
  "browser-typography": { place: "browser" },
  "browser-text-size": { place: "browser", single: true },
  "keyboard-sets": { place: "host", pagesOnly: "the keys are the page's own: each open page puts its set's keys in force, and nothing on the server acts on a key" },
  "browser-keyboard-set": { place: "browser", single: true },
  "browser-keyboard-keys": { place: "browser", single: true },
  "browser-keyboard-dismissed": { place: "browser", single: true },
  "voice-settings": { place: "host" },
} as const satisfies Record<string, StoreShape>;

export type StoreId = keyof typeof STORE_SHAPES;

/**
 * Where a store's values live, as a setting's row says it: the store's place, and whether it is shared with
 * other computers right now, which is Mesh's live sync switch for its category, never the store's
 * declaration alone ("This host" when sync of Settings is off, though the store can be synced).
 */
export function whereKept(id: StoreId, syncing: (category: SyncCategory) => boolean): { place: Place; label: string; synced: boolean } {
  const store: StoreShape = STORE_SHAPES[id];
  const synced = !!store.sync && syncing(store.sync.category);
  return { place: store.place, label: PLACES[store.place], synced };
}

/** A store id's place, or undefined for an id that names no store. */
export const placeOf = (id: string | undefined): Place | undefined => (id !== undefined && Object.hasOwn(STORE_SHAPES, id) ? STORE_SHAPES[id as StoreId].place : undefined);
