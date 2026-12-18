/**
 * Where Settings' values are kept: every store a declaration names (shared/settings/declare.ts), with its
 * file, the one module that opens it (its owner), and the sync document that carries it to other
 * computers, if one does. Where a setting lives on screen ("This computer", "Project file", …) is its
 * store's `place`, never typed on the setting itself. Today's stores and formats are kept exactly as
 * they are: this list describes them, it opens nothing.
 *
 * `internal` names the keys an owner keeps for itself (a file's `version`), neither a setting nor retired.
 * Pure: the server, the app and the card toolkit all load it.
 */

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

export interface Store {
  /** The file, under the agent dir (`~a/`), Sova's state dir (`~s/`), a project (`<project>/`), or a browser key (`browser:`). */
  file: string;
  place: Place;
  /** The module that reads and writes it: the only code that opens it. */
  owner: string;
  /** The sync document that carries it to other computers when Mesh syncs that category, else none. */
  sync?: string;
  /** Keys the owner keeps for itself, never a setting (a format version). */
  internal?: readonly string[];
}

const s = (store: Store): Store => store;

export const STORES = {
  decisions: s({ file: "~s/decisions.json", place: "host", owner: "server/decide-settings.ts", internal: ["version"] }),
  "decisions-key": s({ file: "~s/secrets/jev-key", place: "host", owner: "server/decide-secret.ts" }),
  baton: s({ file: "~s/baton-settings.json", place: "host", owner: "server/baton-settings.ts" }),
  web: s({ file: "~s/settings.json", place: "host", owner: "server/web-settings.ts", sync: "settings:sova/settings.json", internal: ["version"] }),
  "project-overseer": s({ file: "<workspace>/projects/<project>/overseer/overseer.json", place: "per-project", owner: "server/project-overseer-store.ts" }),
} as const satisfies Record<string, Store>;

export type StoreId = keyof typeof STORES;
export const STORE_IDS = Object.keys(STORES) as readonly StoreId[];
export const storeOf = (id: StoreId): Store => STORES[id];
