/**
 * The conditions' rule: whether a declaration is shown (its `visibleWhen` on another setting's value) and available on
 * this computer (its `available` on a fact of this computer), read against the facts the server answered. A condition
 * whose fact isn't known reads as not holding. Its own module, so the find box's chunk applies it to the generated
 * table's conditions without loading the declarations (find-world.ts applies it to them). Pure, DOM- and Solid-free.
 */
import type { PageCondition } from "../../../shared/settings-kit";
import type { Decl } from "../../../shared/settings/declare";
import { pageConditionHolds, type SectionWorld } from "../settings-kit/section";
import type { VisibilityOf } from "./find-core";

/** The facts the conditions name: a setting's value by its id, and whether a computer's condition holds by its id. */
export interface SettingsFacts {
  readonly values: Readonly<Record<string, unknown>>;
  readonly holds: Readonly<Record<string, boolean>>;
}

/** Kit's section world as Settings gives it: a hidden section always says why, in its declaration's own words. */
export interface FrameWorld extends SectionWorld {
  hiddenBecause(id: string): string | undefined;
  holds(when: PageCondition): boolean;
}

/** A declaration's conditions, by id: the declaration itself, or the generated table's copy of its conditions. */
export type ConditionsOf = (id: string) => Pick<Decl, "visibleWhen" | "available"> | undefined;

/** Each declaration's shown/available state under these facts (search's lookup) and the same as Kit's section world. */
export function worldOf(facts: SettingsFacts, decl: ConditionsOf): { visibility: VisibilityOf; world: FrameWorld } {
  /** Whether a condition holds on the known facts: an unknown fact holds nothing (a probe fact's reader answers it). */
  const holds = (c: PageCondition): boolean => Object.hasOwn(facts.values, c.setting) && pageConditionHolds(c, facts.values[c.setting]);
  // Transitive (item 11): a declaration is shown only while its condition holds and the declaration it names is
  // itself shown. A loop reads as not shown (a rule test refuses one).
  const shown = (id: string, seen: ReadonlySet<string> = new Set()): boolean => {
    if (seen.has(id)) return false;
    const c = decl(id)?.visibleWhen;
    if (!c) return true;
    if (!holds(c)) return false;
    return shown(c.setting, new Set([...seen, id]));
  };
  const unavailable = (id: string): string | null => {
    const a = decl(id)?.available;
    return !a || facts.holds[a.when] === true ? null : a.because;
  };
  // A hidden declaration's own because; if its condition held but the setting it names is itself hidden, the
  // chain's failing link gives the reason (mesh.subscriptions under mesh.on off says Turn on the mesh first).
  const hiddenBecause = (id: string, seen: ReadonlySet<string> = new Set()): string | undefined => {
    if (seen.has(id)) return undefined;
    const c = decl(id)?.visibleWhen;
    if (!c) return undefined;
    if (!holds(c)) return c.because;
    const next = new Set([...seen, id]);
    return shown(c.setting, next) ? undefined : (hiddenBecause(c.setting, next) ?? c.because);
  };
  return {
    visibility: (id) => ({ shown: shown(id), available: unavailable(id) === null }),
    world: { shown: (id) => shown(id), unavailable, hiddenBecause, holds },
  };
}
