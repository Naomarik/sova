/**
 * Settings kit contract (c): the read point (rule R3) and the hand-off record (rule R5, layer 1). Types only:
 * no runtime code, no DOM, no Solid. The server's owners, the page and the proof all import them.
 *
 * The read point: each store's owner exports one function that answers every setting it keeps with its value in
 * force, what is stored and why (shared/settings/in-force.ts `InForce`, built by that file's `inForce` rule). The
 * row's read (the store's GET) and every consumer call that one function; nothing else opens the store's file.
 * It reads afresh on every call: a cached answer is a second copy.
 *
 * The hand-off record: what Sova gives a separate process at its start (a chat, a worker, a team member, a Claude
 * Code launch, the Overseer), built by one function per kind. A generated test changes each declared setting in
 * turn and compares the record: a declared follower that leaves it unchanged is dead, and an undeclared setting
 * that changes it is a consumer nobody declared.
 */
import type { Context, Setting } from "../settings/declare";
import type { InForce, InForceWhy } from "../settings/in-force";
import type { SETTINGS, SettingId } from "../settings/index";

export type { InForce, InForceWhy };

type Decls = typeof SETTINGS;

/** The ids of the declarations that are settings (a value kept in a store), not buttons or facts. */
export type SettingOnlyId = { [I in SettingId]: Decls[I] extends { readonly kind: "action" | "fact" } ? never : I }[SettingId];

/** A declared setting's value, as its declaration types it (`setting<T>`). */
export type ValueOf<I extends SettingOnlyId> = Decls[I] extends Setting<infer T> ? T : never;

/** The declared settings of one screen. */
export type SettingIdsOf<S extends string> = Extract<SettingOnlyId, `${S}.${string}`>;

/**
 * What a store's read point answers: each of its settings by id, its value in force, what is stored and why.
 * A setting with no override or inheritance answers through the same shape (`why` is then `stored` or `default`).
 */
export type InForceOf<Ids extends SettingOnlyId> = { readonly [I in Ids]: InForce<ValueOf<I>> };

/**
 * A store's read point: the one exported function of its owner (`STORES[store].owner`). Its arguments are the
 * owner's own (a chat's profile, a scratch directory for a test); its answer is every setting it keeps.
 */
export type ReadPoint<Ids extends SettingOnlyId, A extends readonly unknown[] = []> = (...args: A) => InForceOf<Ids>;

/** The kinds of separate process Sova hands settings to at start. Append only. */
export const HANDOFF_KINDS = ["chat", "worker", "team-member", "claude-code", "overseer"] as const;
export type HandOffKind = (typeof HANDOFF_KINDS)[number];

/** A value a record may hold: plain JSON, so two records compare by their bytes. */
export type Json = null | boolean | number | string | readonly Json[] | { readonly [key: string]: Json };

/** The world a hand-off is built in: a scratch agent dir and state dir, and a project when the kind has one. */
export interface HandOffWorld {
  agentDir: string;
  stateDir: string;
  project?: string;
}

/**
 * One kind of hand-off: the product function Sova calls at that start (`by`, "path#export"), the declared places
 * and product modules whose followers it carries, and the record it builds. `build` calls `by` itself, never a copy.
 *
 * A follower is carried by this record, so changing its setting must change the record, when its context is one of
 * `contexts` and it names one of `carries` in its `by` (or names no module at all).
 *
 * Stable: the record holds no time, process id, random id or path outside the world, so two builds over an unchanged
 * world are equal byte for byte. Only a setting's change can change it.
 */
export interface HandOff<R extends Json = Json> {
  kind: HandOffKind;
  by: `${string}.ts#${string}`;
  contexts: readonly Context[];
  /** The product modules (paths from the repo root) through which this record carries a follower. At least one. */
  carries: readonly [string, ...string[]];
  /** A fixture made once, before any setting is written (a project, a profile). */
  prepare?(world: HandOffWorld): Promise<void>;
  /** Values written before the variations, so a setting shown only while another holds a value is reached. */
  base?: Partial<Record<SettingId, Json>>;
  build(world: HandOffWorld): Promise<R>;
}
