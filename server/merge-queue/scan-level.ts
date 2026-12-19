import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { join } from "node:path";
import { isScanLevel, type ScanLevel, type ScanSetting } from "../../shared/merge-queue-settings";
import { inForce } from "../../shared/settings/in-force";
import { MERGE_QUEUE } from "../../shared/settings/merge-queue";
import type { InForceOf } from "../../shared/settings-kit/read-point";

/**
 * How much the queue's "Private names and secrets" scan looks at, per project (§app.merge-queue/names-step): names and
 * secrets (the default), secrets only, or off. Kept in two places, as How it lands is: the project's file
 * (`merge.scan`, shared with everyone running Sova on the repo, changed by a settings save or a branch that edits the
 * file) and this computer (`scan.json` beside the queue's records, the user's own click on the page only). This
 * computer's choice wins; neither set reads names and secrets, so nothing changes for a project nobody set.
 *
 * Read when a run plans, before each push and before each publication: a change applies to new runs and pushes only.
 */

export const SCAN_FILE = "scan.json";

export interface ScanOverride {
  level: ScanLevel;
  at: string;
}

/** Settings → Merge Queue's read point answer for this computer's scan choice: its value, what is stored and why. */
export type MergeQueueScanInForce = InForceOf<"merge-queue.scan-here">;

/** One read of this computer's scan file: the document parsed once, its override (with at) and the read point's answer. */
function scanRead(dir: string): { override: ScanOverride | null; point: MergeQueueScanInForce } {
  let doc: unknown;
  try {
    doc = JSON.parse(readFileSync(join(dir, SCAN_FILE), "utf8"));
  } catch {
    doc = undefined;
  }
  const raw = doc as (Partial<ScanOverride> & { v?: unknown }) | undefined;
  const override = raw?.v === 1 && isScanLevel(raw.level) ? { level: raw.level, at: typeof raw.at === "string" ? raw.at : "" } : null;
  return { override, point: { "merge-queue.scan-here": inForce(MERGE_QUEUE["merge-queue.scan-here"], { doc }) } };
}

/** This computer's choice for the project whose queue records are in `dir`; null: none (or unreadable). */
export function readScanOverride(dir: string): ScanOverride | null {
  return scanRead(dir).override;
}

/**
 * The one read point of Settings → Merge Queue's scan choice (rule R3): merge-queue.scan-here from this computer's scan
 * file (scan.json beside the queue's records), read afresh at every call through the shared in-force rule. A version 1
 * file naming a scan level is stored; no file, an unreadable or refused one, or no level is the default null.
 * scanSetting and scanLevelOf answer through the same read.
 */
export function scanLevelInForce(dir: string): MergeQueueScanInForce {
  return scanRead(dir).point;
}

/** Set (or with null, clear) this computer's choice. Atomic, 0600. */
export function writeScanOverride(dir: string, level: ScanLevel | null, at = new Date().toISOString()): void {
  const file = join(dir, SCAN_FILE);
  if (level === null) {
    rmSync(file, { force: true });
    return;
  }
  if (!isScanLevel(level)) throw new Error(`not a scan setting: ${String(level)}`);
  mkdirSync(dir, { recursive: true });
  const tmp = `${file}.${process.pid}.${randomBytes(4).toString("hex")}.tmp`;
  writeFileSync(tmp, `${JSON.stringify({ v: 1, level, at })}\n`, { mode: 0o600 });
  renameSync(tmp, file);
}

/** Effective = this computer ?? the project's file ?? names and secrets. `projectScan`: the target's `merge.scan`. */
export function scanSetting(projectScan: unknown, dir: string): ScanSetting {
  const { override: o, point } = scanRead(dir);
  const project = isScanLevel(projectScan) ? projectScan : undefined;
  const mine = point["merge-queue.scan-here"];
  const effective: ScanLevel = ((mine.value ?? project) ?? "names-and-secrets") as ScanLevel;
  return {
    effective,
    from: mine.why === "stored" ? "computer" : project ? "project" : "default",
    ...(project ? { project } : {}),
    ...(mine.why === "stored" ? { computer: mine.value as ScanLevel, ...(o?.at ? { computerAt: o.at } : {}) } : {}),
  };
}

/** The level in effect. */
export const scanLevelOf = (projectScan: unknown, dir: string): ScanLevel =>
  (scanLevelInForce(dir)["merge-queue.scan-here"].value ?? (isScanLevel(projectScan) ? projectScan : "names-and-secrets")) as ScanLevel;

/** The scan runs at all (secrets at least). */
export const scans = (level: ScanLevel): boolean => level !== "off";
/** Private names are matched, and a push waits for the names interview. */
export const scansNames = (level: ScanLevel): boolean => level === "names-and-secrets";

/** The words for a level, as Settings and the landing note say them. */
export const SCAN_WORDS: Record<ScanLevel, string> = { "names-and-secrets": "names and secrets", "secrets-only": "secrets only", off: "off" };
