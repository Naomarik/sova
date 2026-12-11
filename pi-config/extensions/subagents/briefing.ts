/**
 * How a team starts (§app.team-briefing): Settings → Experimental's Team briefing switch and its mode.
 *
 * One file of its own at the agent dir's root, `team-briefing.json`, so a pi-config copy stays
 * self-contained: Sova's settings screen writes and reads it (server/web-settings.ts) and the team
 * tools read it here, at each `team_create`/`team_add`, with no server flag or session handshake. A
 * missing, unreadable or foreign-shaped file reads as off, all at once — today's way.
 *
 * - off: `team_create` and `team_add` require a task per member, the team header is the member's
 *   first message, every member's process starts at creation, and a teammate's message can wake a
 *   new member.
 * - on, `all`: a member is created with its role and no task, and its coordinator briefs every
 *   member in its first turn (the default mode).
 * - on, `one`: the same role-only start; the coordinator briefs members one at a time, as the work
 *   needs them.
 *
 * Node built-ins only: no pi import, no Sova import (the server imports this module too, and a plain
 * pi-config copy keeps working).
 */
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

/** The file's name in the agent dir. */
export const BRIEFING_FILE_NAME = "team-briefing.json";

/** The two briefing modes, the default first: the same words on the wire and in the file, so nothing maps them. */
export const BRIEFING_MODES = ["all", "one"] as const;
export type BriefingMode = (typeof BRIEFING_MODES)[number];

/** The file's shape. */
export interface TeamBriefing {
  version: 1;
  on: boolean;
  mode: BriefingMode;
}

/** How a team starts as the team tools read it: the switch off, or one of the modes. */
export type TeamBriefingNow = "off" | BriefingMode;

/** The pi agent dir, as pi reads it, for a caller that names none. */
export const defaultAgentDir = (): string => process.env.PI_CODING_AGENT_DIR ?? join(homedir(), ".pi", "agent");

/** The file's path for an agent dir. */
export const briefingPath = (agentDir: string = defaultAgentDir()): string => join(agentDir, BRIEFING_FILE_NAME);

/** What a missing, unreadable or foreign-shaped file reads as: off, all at once. */
export const defaultTeamBriefing = (): TeamBriefing => ({ version: 1, on: false, mode: BRIEFING_MODES[0] });

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isMode = (v: unknown): v is BriefingMode => typeof v === "string" && (BRIEFING_MODES as readonly string[]).includes(v);
const KEYS = new Set(["version", "on", "mode"]);

/**
 * A file's contents as the setting, strictly: `version: 1`, `on` a boolean, `mode` one of BRIEFING_MODES,
 * and no other key. A mode the file leaves out is all at once; anything else is a sentence saying what
 * is wrong, never a guessed setting.
 */
export function parseTeamBriefing(value: unknown): TeamBriefing | { error: string } {
  if (!isRecord(value)) return { error: "Expected an object { version: 1, on: boolean, mode: \"all\" | \"one\" }." };
  const unknown = Object.keys(value).find((key) => !KEYS.has(key));
  if (unknown !== undefined) return { error: `Expected no unknown field "${unknown}".` };
  if (value.version !== 1) return { error: "Expected version 1." };
  if (value.on !== undefined && typeof value.on !== "boolean") return { error: "Expected on to be a boolean." };
  if (value.mode !== undefined && !isMode(value.mode)) return { error: `Expected mode to be ${BRIEFING_MODES.map((m) => `"${m}"`).join(" or ")}.` };
  if (value.on === undefined) return defaultTeamBriefing();
  return { version: 1, on: value.on, mode: isMode(value.mode) ? value.mode : BRIEFING_MODES[0] };
}

/** The file's own text for a setting: the one shape the reader parses, line for line. */
export const briefingText = (setting: Pick<TeamBriefing, "on" | "mode">): string =>
  `${JSON.stringify({ version: 1, on: setting.on === true, mode: isMode(setting.mode) ? setting.mode : BRIEFING_MODES[0] }, null, 2)}\n`;

/**
 * The setting as the file holds it: `state` says whether it is absent, fine or malformed (with the
 * reasons), and `value` is always a whole setting (the default when it is not ok). Never throws, and
 * never writes.
 */
export function readTeamBriefing(agentDir: string = defaultAgentDir()): { state: "absent" | "ok" | "malformed"; file: string; value: TeamBriefing; errors?: string[] } {
  const file = briefingPath(agentDir);
  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch {
    return { state: "absent", file, value: defaultTeamBriefing() };
  }
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return { state: "malformed", file, value: defaultTeamBriefing(), errors: ["The file is not valid JSON."] };
  }
  const parsed = parseTeamBriefing(data);
  if ("error" in parsed) return { state: "malformed", file, value: defaultTeamBriefing(), errors: [parsed.error] };
  return { state: "ok", file, value: parsed };
}

/** The switch as a team's tools read it: off, or the mode the file names. THE one read at a team. */
export function teamBriefingOf(agentDir: string = defaultAgentDir()): TeamBriefingNow {
  const { value } = readTeamBriefing(agentDir);
  return value.on ? value.mode : "off";
}

/** Whether the switch is on. */
export const teamBriefingOn = (agentDir: string = defaultAgentDir()): boolean => teamBriefingOf(agentDir) !== "off";

/**
 * The mode the file stores, whatever `on` says (`all` when the file says nothing): the screen's question
 * ("which mode will it use when it is turned back on"). For "what do I do now" call `teamBriefingOf()`,
 * so a stored "one" can never read as "all".
 */
export function briefingMode(agentDir: string = defaultAgentDir()): BriefingMode {
  return readTeamBriefing(agentDir).value.mode;
}

/**
 * Write the setting whole, atomically (tmp + rename in the same folder), or refuse with the reason:
 * a file that exists and can't be read as a setting is the user's and is never overwritten.
 * `null` on success.
 */
export function writeTeamBriefing(agentDir: string, setting: Pick<TeamBriefing, "on" | "mode">): { error: string } | null {
  const existing = readTeamBriefing(agentDir);
  if (existing.state === "malformed") return { error: `The file ${existing.file} can't be read (${existing.errors?.[0] ?? "unknown reason"}), so it is left as it is. Fix or remove it, then save again.` };
  const path = briefingPath(agentDir);
  try {
    mkdirSync(agentDir, { recursive: true });
    const tmp = `${path}.${process.pid}.${Date.now()}.tmp`;
    writeFileSync(tmp, briefingText(setting), { mode: 0o600 });
    renameSync(tmp, path);
    return null;
  } catch (error) {
    return { error: `Could not write ${path}: ${error instanceof Error ? error.message : String(error)}` };
  }
}
