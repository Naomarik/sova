/**
 * The Settings kit's contracts (types only): (a) the page and its sections, (b) the field binding and the row,
 * (c) the read point and the hand-off record. The page, the kit's rows and the proof import them from here.
 * Frozen once reviewed: a change is announced to every team. Note: shared/settings-parallel/kit-g0-contracts.md.
 */
export type * from "./page";
export type * from "./field";
export type * from "./read-point";
export { HANDOFF_KINDS } from "./read-point";
export { ROW_KINDS } from "./page";
