import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { join } from "node:path";
import { isScanLevel, type ScanLevel, type ScanSetting } from "../../shared/merge-queue-settings";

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

/** This computer's choice for the project whose queue records are in `dir`; null: none (or unreadable). */
export function readScanOverride(dir: string): ScanOverride | null {
  try {
    const raw = JSON.parse(readFileSync(join(dir, SCAN_FILE), "utf8")) as Partial<ScanOverride> & { v?: unknown };
    return raw?.v === 1 && isScanLevel(raw.level) ? { level: raw.level, at: typeof raw.at === "string" ? raw.at : "" } : null;
  } catch {
    return null;
  }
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
  const o = readScanOverride(dir);
  const project = isScanLevel(projectScan) ? projectScan : undefined;
  const effective: ScanLevel = o?.level ?? project ?? "names-and-secrets";
  return {
    effective,
    from: o ? "computer" : project ? "project" : "default",
    ...(project ? { project } : {}),
    ...(o ? { computer: o.level, ...(o.at ? { computerAt: o.at } : {}) } : {}),
  };
}

/** The level in effect. */
export const scanLevelOf = (projectScan: unknown, dir: string): ScanLevel => scanSetting(projectScan, dir).effective;

/** The scan runs at all (secrets at least). */
export const scans = (level: ScanLevel): boolean => level !== "off";
/** Private names are matched, and a push waits for the names interview. */
export const scansNames = (level: ScanLevel): boolean => level === "names-and-secrets";

/** The words for a level, as Settings and the landing note say them. */
export const SCAN_WORDS: Record<ScanLevel, string> = { "names-and-secrets": "names and secrets", "secrets-only": "secrets only", off: "off" };
