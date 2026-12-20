// Settings → Merge Queue's project-file diff: the eight editable project-file settings' ids and the changes a save
// sends (only the fields the person moved; an untouched absent push stays absent). Shared by the proposed-changes
// panel and the form's write, both loaded on demand.
import type { LandHow } from "../../shared/merge-queue";
import type { MergeSettingsChange, ScanLevel } from "../../shared/merge-queue-settings";
import type { Values } from "../../shared/settings-kit";
import type { CheckRow } from "./merge-queue-form";

export type ProjectIds =
  | "merge-queue.land"
  | "merge-queue.squash"
  | "merge-queue.push"
  | "merge-queue.delete-branches"
  | "merge-queue.scan"
  | "merge-queue.checks"
  | "merge-queue.reuse"
  | "merge-queue.review";
export const PROJECT_IDS: readonly ProjectIds[] = [
  "merge-queue.land", "merge-queue.squash", "merge-queue.push", "merge-queue.delete-branches",
  "merge-queue.scan", "merge-queue.checks", "merge-queue.reuse", "merge-queue.review",
];

/** Only the project-file changes the person made: an untouched field is never sent (absent push stays absent). */
export function projectChangesOf(next: Values<ProjectIds>, fresh: Values<ProjectIds>): MergeSettingsChange | null {
  const out: MergeSettingsChange = {};
  if (next["merge-queue.land"] !== fresh["merge-queue.land"]) out.land = next["merge-queue.land"] as LandHow;
  if (next["merge-queue.squash"] !== fresh["merge-queue.squash"]) out.squash = next["merge-queue.squash"];
  if (typeof next["merge-queue.push"] === "boolean" && next["merge-queue.push"] !== fresh["merge-queue.push"]) out.push = next["merge-queue.push"];
  if (next["merge-queue.delete-branches"] !== fresh["merge-queue.delete-branches"]) out.deleteBranches = next["merge-queue.delete-branches"];
  if (next["merge-queue.scan"] !== fresh["merge-queue.scan"]) out.scan = next["merge-queue.scan"] as ScanLevel;
  if (next["merge-queue.reuse"] !== fresh["merge-queue.reuse"]) out.reuse = next["merge-queue.reuse"];
  if (next["merge-queue.review"] !== fresh["merge-queue.review"]) out.review = next["merge-queue.review"];
  const a = next["merge-queue.checks"];
  const b = fresh["merge-queue.checks"];
  if (Array.isArray(a) && Array.isArray(b)) {
    const base = new Map((b as readonly CheckRow[]).map((c) => [c.id, c]));
    const checks: NonNullable<MergeSettingsChange["checks"]> = {};
    for (const c of a as readonly CheckRow[]) {
      const was = base.get(c.id);
      if (!was) continue;
      const one: { timeoutSec?: number; rerun?: boolean; optional?: boolean } = {};
      if (c.timeoutSec !== was.timeoutSec) one.timeoutSec = c.timeoutSec;
      if (c.rerun !== was.rerun) one.rerun = c.rerun;
      if (c.optional !== was.optional) one.optional = c.optional;
      if (Object.keys(one).length) checks[c.id] = one;
    }
    if (Object.keys(checks).length) out.checks = checks;
  }
  return Object.keys(out).length ? out : null;
}

