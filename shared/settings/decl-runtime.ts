/**
 * Runtime-only declaration code (items 174, 176): the tiny helpers over declarations and the builders
 * (`setting`, `action`, `fact`, `screen`, `gating`) that shared/settings/<screen>.ts, the shared page and the Settings
 * frame call, with NO validation and none of declare.ts's tables (CONTEXTS, MOMENTS, SCREENS, constructors). So
 * declare.ts — validation and constants — ships with NO screen's chunk closure and NOT the frame. Every builder
 * returns the same frozen objects declare.ts's validating factories build today (declare.ts's validation runs in
 * tests over every declaration: shared/settings/declarations-all.test.ts); the runtime helpers agree with declare.ts's
 * copies, pinned over every declaration by shared/settings/decl-runtime.test.ts. Types come from declare.ts type-only
 * (erased). Keeping declare.ts's copies out of any runtime import of this module keeps the chunk graph free of
 * declare.ts (re-exporting from declare.ts puts this module in a chunk shared with it, which drops the frame chunk's
 * named facade and fails the frame size guard — tried in item 174).
 */
import type { Action, ActionSpec, Condition, Decl, Fact, FactSpec, Follower, Followers, Screen, Setting, SettingSpec } from "./declare";
import type { SyncCategory } from "../protocol";

export const variantOf = (v: unknown): unknown => {
  if (v === null || typeof v !== "object" || Array.isArray(v)) return v;
  const keys = Object.keys(v);
  return keys.length === 1 ? keys[0] : v;
};

export const conditionValue = (c: Condition, v: unknown): unknown => (c.variant ? variantOf(v) : v);

export const searchLabelOf = (d: { label: string; searchLabel?: string }): string => d.searchLabel ?? d.label;

export const isSetting = (d: Decl): d is Setting<any> => d.kind !== "action" && d.kind !== "fact";
export const isAction = (d: Decl): d is Action => d.kind === "action";
export const isFact = (d: Decl): d is Fact => d.kind === "fact";

export const placesOf = (d: Decl): readonly Follower[] => (isSetting(d) ? d.followers : isAction(d) ? d.effects : []);

/** Item 176: one line shared by several gates of a declaration's followers (same as declare.ts's `gating`). */
export const gating = (list: Followers, what: string): Followers =>
  list.map((f) => ({ ...f, note: f.note ? `${f.note}: ${what}` : what })) as unknown as Followers;

/** An old key's path (same as declare.ts's `oldKeyPath`). */
export const oldKeyPath = (k: string | { key: string }): string => (typeof k === "string" ? k : k.key);

/** Declare a setting (runtime-only, no validation; declare.ts's `setting` validates the same spec and builds the same
 * frozen object). */
export function setting<T>(spec: SettingSpec<T>): Setting<T> {
  return Object.freeze({ ...spec }) as unknown as Setting<T>;
}

/** Declare a button (runtime-only, no validation; declare.ts's `action` validates the same spec and builds the same
 * frozen object). */
export function action(spec: ActionSpec): Action {
  return Object.freeze({ ...spec, kind: "action", save: "action" }) as unknown as Action;
}

/** Declare a read-only fact (runtime-only, no validation; declare.ts's `fact` validates the same spec and builds the
 * same frozen object). */
export function fact(spec: FactSpec): Fact {
  return Object.freeze({ ...spec, kind: "fact", save: "read-only" }) as unknown as Fact;
}

/** One screen's declarations, keyed by id (runtime-only, no validation; declare.ts's `screen` validates the keys and
 * returns the same object). */
export function screen<const S extends Screen, const D extends Record<string, Decl>>(
  _name: S,
  decls: D & { [K in keyof D]: K extends `${S}.${string}` ? D[K] : never },
): D {
  return decls;
}


/**
 * The lightweight store metadata the Settings frame and shared page read (PLACES, where each store lives, whether it
 * is synced and whether it holds one value), kept in step with the full STORES table in stores.ts (its owner modules,
 * files and keys) by store-shapes.test.ts. It lives here (item 176) so store-shapes.ts is a thin re-export and the
 * frame and shared page share one runtime module that screens also load (Rollup keeps it a shared chunk, never folding
 * it into the frame's chunk); Frame reads this, never stores.ts's full table.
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
  "model-instructions": { place: "host", sync: { category: "settings" } },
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
  "extension-edits": { place: "host" },
  "extension-dev": { place: "host" },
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
