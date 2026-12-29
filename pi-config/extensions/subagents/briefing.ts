/**
 * How a team starts (§app/team-briefing): team briefing is Sova's standard way every new team starts.
 *
 * One normal setting decides how a team's coordinator briefs, **How the coordinator briefs**: all at once
 * (the default) or one at a time. It is saved per computer in a file of its own at the agent dir's root,
 * `team-briefing-mode.json`, read by the subagents extension where a team is created and by Sova's server
 * for its Settings screen, following team-defaults.json's precedent: Sova's own settings file holds
 * nothing of it, and no pi-config module reads Sova's settings file. The two words are `all` and `one`.
 *
 * The old Experimental switch's file, `team-briefing.json`, is never written, rewritten or deleted. It is
 * read only for the mode carry-over: a computer whose old file had `on: true` and `mode: "one"` starts the
 * normal setting at One at a time; every other old file (missing, `on: false`, `mode: "all"`, unreadable)
 * starts it at the default All at once. Once the normal setting has its own saved value, that value is what
 * new teams use. A team keeps the mode it started with: a team recorded before, including one recorded
 * without briefing (the old off default, internal `"off"`), keeps its recorded behavior.
 *
 * Node built-ins only: no pi import, no Sova import (the server imports this module too, and a plain
 * pi-config copy keeps working).
 */
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

/** The old Experimental switch's file in the agent dir. Read only for the mode carry-over; never written. */
export const BRIEFING_FILE_NAME = "team-briefing.json";

/** The normal setting's file in the agent dir. */
export const BRIEFING_MODE_FILE_NAME = "team-briefing-mode.json";

/** The two briefing modes, the default first: the same words on the wire and in the file, so nothing maps them. */
export const BRIEFING_MODES = ["all", "one"] as const;
export type BriefingMode = (typeof BRIEFING_MODES)[number];

/** The file's shape. */
export interface TeamBriefingModeFile {
  version: 1;
  mode: BriefingMode;
}

/** How a team started as the team tools read it: a mode, or internal `"off"` for a legacy team recorded with no briefing. */
export type TeamBriefingNow = "off" | BriefingMode;

/** The pi agent dir, as pi reads it, for a caller that names none. */
export const defaultAgentDir = (): string => process.env.PI_CODING_AGENT_DIR ?? join(homedir(), ".pi", "agent");

/** The old file's path for an agent dir. */
export const briefingPath = (agentDir: string = defaultAgentDir()): string => join(agentDir, BRIEFING_FILE_NAME);

/** The normal setting's path for an agent dir. */
export const briefingModePath = (agentDir: string = defaultAgentDir()): string => join(agentDir, BRIEFING_MODE_FILE_NAME);

/** What a missing, unreadable or foreign-shaped normal-setting file reads as: all at once. */
export const defaultTeamBriefingMode = (): TeamBriefingModeFile => ({ version: 1, mode: BRIEFING_MODES[0] });

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isMode = (v: unknown): v is BriefingMode => typeof v === "string" && (BRIEFING_MODES as readonly string[]).includes(v);
const KEYS = new Set(["version", "mode"]);

/**
 * A file's contents as the setting, strictly: `version: 1`, `mode` one of BRIEFING_MODES (left out, all at once),
 * and no other key. Anything else is a sentence saying what is wrong, never a guessed setting.
 */
export function parseTeamBriefingMode(value: unknown): TeamBriefingModeFile | { error: string } {
  if (!isRecord(value)) return { error: "Expected an object { version: 1, mode: \"all\" | \"one\" }." };
  const unknown = Object.keys(value).find((key) => !KEYS.has(key));
  if (unknown !== undefined) return { error: `Expected no unknown field "${unknown}".` };
  if (value.version !== 1) return { error: "Expected version 1." };
  if (value.mode !== undefined && !isMode(value.mode)) return { error: `Expected mode to be ${BRIEFING_MODES.map((m) => `"${m}"`).join(" or ")}.` };
  return { version: 1, mode: isMode(value.mode) ? value.mode : BRIEFING_MODES[0] };
}

/** The normal setting's own text: the one shape the reader parses. */
export const briefingModeText = (mode: BriefingMode): string =>
  `${JSON.stringify({ version: 1, mode: isMode(mode) ? mode : BRIEFING_MODES[0] }, null, 2)}\n`;

/**
 * One setting of the file as Sova's settings kit reads it (its read point's shape, written here so this module imports
 * nothing of Sova's): the value in force, what is stored (undefined: nothing, or a file without a valid stored mode) and
 * why, with `from` for a carried-over value.
 */
export interface FileSettingInForce<T> {
  value: T;
  why: "stored" | "default" | "inherited";
  stored: T | undefined;
  from?: string;
}

/** Settings → General's normal setting this file keeps, by its id in Sova's declarations. */
export type TeamBriefingModeInForce = {
  "general.briefing-mode": FileSettingInForce<BriefingMode>;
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

/** The stored mode of the normal setting's document: a version 1 object with a mode key and a known mode; anything else holds none. */
const storedModeOf = (doc: unknown): BriefingMode | undefined => {
  if (!isRecord(doc) || !Object.hasOwn(doc, "mode")) return undefined;
  const parsed = parseTeamBriefingMode(doc);
  return "error" in parsed ? undefined : parsed.mode;
};

/**
 * Whether the old Experimental file carries a deliberate One at a time choice: `version: 1`, `on: true` and
 * `mode: "one"`. Every other old file carries nothing (§app.team-briefing/switch).
 */
const legacyOne = (agentDir: string): boolean => {
  const read = readJson(briefingPath(agentDir));
  if (read.state !== "ok") return false;
  const doc = read.doc;
  return isRecord(doc) && doc.version === 1 && doc.on === true && doc.mode === "one";
};

/**
 * The normal setting's one read point (Sova's settings kit, rule R3): its value in force, what is stored and why, read
 * afresh at every call. The normal setting's own saved mode wins; while its file is absent, an old
 * `team-briefing.json` that was on with One at a time carries that choice over (`inherited`); otherwise all at once.
 * Never throws, and never writes.
 */
export function briefingModeInForce(agentDir: string = defaultAgentDir()): TeamBriefingModeInForce {
  const read = readJson(briefingModePath(agentDir));
  if (read.state === "ok") {
    const mode = storedModeOf(read.doc);
    return { "general.briefing-mode": mode === undefined ? { value: "all", why: "default", stored: undefined } : { value: mode, why: "stored", stored: mode } };
  }
  if (read.state === "absent" && legacyOne(agentDir)) {
    return { "general.briefing-mode": { value: "one", why: "inherited", stored: undefined, from: BRIEFING_FILE_NAME } };
  }
  return { "general.briefing-mode": { value: "all", why: "default", stored: undefined } };
}

/** The mode in force as the team tools read it: the normal setting, carried over from the old file when it was on. */
export const teamBriefingMode = (agentDir: string = defaultAgentDir()): BriefingMode => briefingModeInForce(agentDir)["general.briefing-mode"].value;

/**
 * Write the mode whole, atomically (tmp + rename in the same folder). A value outside the two words is refused, and
 * the old `team-briefing.json` is never touched. `null` on success.
 */
export function writeTeamBriefingMode(agentDir: string, mode: unknown): { error: string } | null {
  if (!isMode(mode)) return { error: `Expected mode to be ${BRIEFING_MODES.map((m) => `"${m}"`).join(" or ")}.` };
  const path = briefingModePath(agentDir);
  try {
    mkdirSync(agentDir, { recursive: true });
    const tmp = `${path}.${process.pid}.${Date.now()}.tmp`;
    writeFileSync(tmp, briefingModeText(mode), { mode: 0o600 });
    renameSync(tmp, path);
    return null;
  } catch (error) {
    return { error: `Could not write ${path}: ${error instanceof Error ? error.message : String(error)}` };
  }
}
