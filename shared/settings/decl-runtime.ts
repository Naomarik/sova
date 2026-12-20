/**
 * The tiny runtime helpers over declarations that the Settings frame reads (item 174): they touch only a declaration's
 * fields, so the frame imports this module instead of declare.ts (whose validation and constants — CONTEXTS, MOMENTS,
 * setting/action/fact constructors — stay off the frame path). Types come from declare.ts type-only (erased).
 * declare.ts keeps its own copies of these helpers (re-exporting them from here puts this module in a chunk shared
 * with declare.ts, which drops the frame chunk's named facade and fails the frame size check);
 * shared/settings/decl-runtime.test.ts pins the two equal over every declaration and on samples.
 */
import type { Action, Condition, Decl, Fact, Follower, Setting } from "./declare";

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
