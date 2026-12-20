/**
 * Every declared setting, button and fact of Settings, joined from one module per screen
 * (shared/settings/<screen>.ts, made with shared/settings/declare.ts). `SettingId` is their ids as one
 * literal union, so a table over every setting (a proof's bindings) is a `Record<SettingId, …>` and a
 * missing row fails the type check. Pure.
 */
import { SCREENS, type Decl, type Screen } from "./declare";
import { ACCOUNTS } from "./accounts";
import { ALIGNMENT } from "./alignment";
import { DECISIONS } from "./decisions";
import { EXPERIMENTAL } from "./experimental";
import { EXTENSIONS } from "./extensions";
import { GENERAL } from "./general";
import { KEYBOARD } from "./keyboard";
import { MCP_SERVERS } from "./mcp-servers";
import { MEMORY } from "./memory";
import { MESH } from "./mesh";
import { MERGE_QUEUE } from "./merge-queue";
import { MODELS } from "./models";
import { NOTIFICATIONS } from "./notifications";
import { ORGANIZATIONS } from "./organizations";
import { OUTREACH } from "./outreach";
import { OVERSEER } from "./overseer";
import { PROFILES } from "./profiles";
import { PUBLIC_LINKS } from "./public-links";
import { SEARCH } from "./search";
import { SUMMARIES } from "./summaries";
import { THEMES } from "./themes";
import { VOICE } from "./voice";

export * from "./declare";
export { PLACES, STORES, STORE_IDS, storeOf, whereKept, type Place, type Store, type StoreId, type SyncCategory } from "./stores";
export { RETIRED, isRetired, retiredIn, type Retired } from "./retired";
export { inForce, storedValue, valueAt, hasKey, byKind, type InForce, type InForceWhy, type Situation } from "./in-force";

/** Each screen's declarations, keyed by screen; a screen not yet declared is absent (shared/settings/undeclared.json counts them). */
const BY_SCREEN = {
  general: GENERAL,
  models: MODELS,
  accounts: ACCOUNTS,
  "mcp-servers": MCP_SERVERS,
  search: SEARCH,
  extensions: EXTENSIONS,
  mesh: MESH,
  "public-links": PUBLIC_LINKS,
  outreach: OUTREACH,
  voice: VOICE,
  alignment: ALIGNMENT,
  profiles: PROFILES,
  overseer: OVERSEER,
  notifications: NOTIFICATIONS,
  decisions: DECISIONS,
  summaries: SUMMARIES,
  memory: MEMORY,
  "merge-queue": MERGE_QUEUE,
  themes: THEMES,
  keyboard: KEYBOARD,
  organizations: ORGANIZATIONS,
  experimental: EXPERIMENTAL,
} as const satisfies Partial<Record<Screen, Record<string, Decl>>>;

type Joined = (typeof BY_SCREEN)[keyof typeof BY_SCREEN];
type UnionToIntersection<U> = (U extends unknown ? (x: U) => void : never) extends (x: infer I) => void ? I : never;

/** Every declaration, by id. */
export const SETTINGS = Object.assign({}, ...Object.values(BY_SCREEN)) as UnionToIntersection<Joined>;
export type SettingId = keyof typeof SETTINGS & string;

/** The screens that have their declarations. */
export const DECLARED_SCREENS = SCREENS.filter((s) => s in BY_SCREEN);

/** Every declaration, in screen order, then in the order each screen declares them. */
export function settingsList(): readonly Decl[] {
  return SCREENS.flatMap((s) => Object.values((BY_SCREEN as Partial<Record<Screen, Record<string, Decl>>>)[s] ?? {}));
}

export const declOf = (id: string): Decl | undefined => (Object.hasOwn(SETTINGS, id) ? (SETTINGS as Record<string, Decl>)[id] : undefined);
export const screenOf = (id: string): Screen => id.slice(0, id.indexOf(".")) as Screen;
