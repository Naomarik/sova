/**
 * End review (§app.settings-dialog/end-review): a normal per-computer switch, on by default, covering only the end
 * check and its differences card. The setting lives in a file of its own at the agent dir's root,
 * `end-review.json` (`{version: 1, on: boolean}`), read by Sova's mode engine, its prompt and hand-over and the done
 * mark, and by Sova's server for its Settings screen. A missing, old, unreadable or unknown-version file reads as on;
 * only a stored off turns it off. Node built-ins only: no pi import, no Sova import.
 */
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export const END_REVIEW_FILE_NAME = "end-review.json";

export interface EndReviewFile {
  version: 1;
  on: boolean;
}

export const defaultAgentDir = (): string => process.env.PI_CODING_AGENT_DIR ?? join(homedir(), ".pi", "agent");
export const endReviewPath = (agentDir: string = defaultAgentDir()): string => join(agentDir, END_REVIEW_FILE_NAME);
export const defaultEndReview = (): EndReviewFile => ({ version: 1, on: true });

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const KEYS = new Set(["version", "on"]);

/** A file's contents as the setting, strictly: `version: 1`, `on` a boolean (left out reads as on), and no other key. */
export function parseEndReview(value: unknown): EndReviewFile | { error: string } {
  if (!isRecord(value)) return { error: "Expected an object { version: 1, on: true | false }." };
  const unknown = Object.keys(value).find((key) => !KEYS.has(key));
  if (unknown !== undefined) return { error: `Expected no unknown field "${unknown}".` };
  if (value.version !== 1) return { error: "Expected version 1." };
  if (value.on !== undefined && typeof value.on !== "boolean") return { error: "Expected on to be true or false." };
  return { version: 1, on: value.on !== false };
}

export const endReviewText = (on: boolean): string => `${JSON.stringify({ version: 1, on: on === true }, null, 2)}\n`;

/** One setting of the file as Sova's settings kit reads it (the read point's shape, written here so this module imports nothing of Sova's). */
export interface FileSettingInForce<T> {
  value: T;
  why: "stored" | "default";
  stored: T | undefined;
}

export type EndReviewInForce = {
  "general.end-review": FileSettingInForce<boolean>;
};

const readJson = (file: string): { state: "absent" | "ok" | "malformed"; doc?: unknown } => {
  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch {
    return { state: "absent" };
  }
  try {
    return { state: "ok", doc: JSON.parse(text) as unknown };
  } catch {
    return { state: "malformed" };
  }
};

/** The normal setting's one read point: its value in force, what is stored and why, read afresh at every call. Never throws, never writes. */
export function endReviewInForce(agentDir: string = defaultAgentDir()): EndReviewInForce {
  const read = readJson(endReviewPath(agentDir));
  if (read.state !== "ok") return { "general.end-review": { value: true, why: "default", stored: undefined } };
  const parsed = parseEndReview(read.doc);
  if ("error" in parsed || !Object.hasOwn(read.doc as object, "on")) return { "general.end-review": { value: true, why: "default", stored: undefined } };
  return { "general.end-review": { value: parsed.on, why: "stored", stored: parsed.on } };
}

/** Whether End review is on for this computer (a missing, old, unreadable or unknown-version file reads as on). */
export const endReviewOn = (agentDir: string = defaultAgentDir()): boolean => endReviewInForce(agentDir)["general.end-review"].value;

/** Write the switch whole, atomically (tmp + rename in the same folder). Anything but a boolean is refused. */
export function writeEndReview(agentDir: string, on: unknown): { error: string } | null {
  if (typeof on !== "boolean") return { error: "Expected on to be true or false." };
  const path = endReviewPath(agentDir);
  try {
    mkdirSync(agentDir, { recursive: true });
    const tmp = `${path}.${process.pid}.${Date.now()}.tmp`;
    writeFileSync(tmp, endReviewText(on), { mode: 0o600 });
    renameSync(tmp, path);
    return null;
  } catch (error) {
    return { error: `Could not write ${path}: ${error instanceof Error ? error.message : String(error)}` };
  }
}
