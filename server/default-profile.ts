import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { OFF_ID, OFF_KEY, profileMinors, startsFrom, type ChatStarts, type DefaultProfileInfo, type JoinedProfile, type Profile } from "../shared/profiles";
import {
  builtinFallback, loadSubagentProfiles, profilesDefaultOf, readProfilesDefault, writeProfilesDefault,
} from "../pi-config/extensions/subagents/subagent-profiles.ts";
import { joinedProfiles, pickJoined } from "./joined-profiles";
import { clearModeFields, readMode, readSavedMode, writeMode, type ModePatch } from "./mode-state";
import { agentRoot, stateRoot } from "./state-root";
import { clearDefaults, loadDefaults, saveDefaults } from "./web-defaults";
import type { InForceOf } from "../shared/settings-kit/read-point";

/**
 * This computer's one default profile (§chat.profiles/default): `<state root>/default-profile.json`,
 * `{"version": 1, "profile": <id>}`, never synced. Choosing one also keeps the three older default files
 * written for what the profile sets (mode.json's default, defaults.json, and subagent-profiles-default.json),
 * so pi-config's extensions and an older Sova read the same default. Before one is chosen, the default is
 * read from the older files, else worked out from the accounts connected here (the built-in Claude, then
 * OpenAI, then DeepSeek), and nothing is written. An older build's "off" reads as not chosen.
 */

export const DEFAULT_PROFILE_FILE_NAME = "default-profile.json";
export const defaultProfileFile = () => join(stateRoot(), DEFAULT_PROFILE_FILE_NAME);

export type DefaultFileState = { state: "absent" } | { state: "ok"; profile: string } | { state: "malformed"; error: string };

export function readDefaultProfileFile(file = defaultProfileFile()): DefaultFileState {
  let raw: string;
  try {
    raw = readFileSync(file, "utf8");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return { state: "absent" };
    return { state: "malformed", error: (err as Error).message };
  }
  try {
    const o = JSON.parse(raw) as { version?: unknown; profile?: unknown };
    if (o?.version === 1 && typeof o.profile === "string" && o.profile.trim()) return { state: "ok", profile: o.profile };
    return { state: "malformed", error: 'expected {"version": 1, "profile": <profile id>}' };
  } catch (err) {
    return { state: "malformed", error: (err as Error).message };
  }
}

/** Settings → Profiles' read point answer for the chosen default profile: its id or null, what is stored and why. */
export type DefaultProfileInForce = InForceOf<"profiles.default">;

/**
 * The one read point of Settings → Profiles' default profile (rule R3): profiles.default in force from
 * <state root>/default-profile.json, read afresh at every call through readDefaultProfileFile. A version 1 file naming a
 * profile is stored (an older build's "off" is not a choice); a missing, unreadable or malformed file holds no choice
 * (the default, null). The resolution of what a new chat starts on when nothing is chosen (resolveDefaultProfile,
 * defaultAmong) reads the file through readDefaultProfileFile, the same read.
 */
export function defaultProfileInForce(file = defaultProfileFile()): DefaultProfileInForce {
  const read = readDefaultProfileFile(file);
  if (read.state === "ok" && read.profile !== OFF_ID) return { "profiles.default": { value: read.profile, why: "stored", stored: read.profile } };
  return { "profiles.default": { value: null, why: "default", stored: undefined } };
}

export function writeDefaultProfileFile(profile: string, file = defaultProfileFile()): void {
  const text = `${JSON.stringify({ version: 1, profile }, null, 2)}\n`;
  try {
    if (readFileSync(file, "utf8") === text) return;
  } catch { /* absent: written below */ }
  mkdirSync(dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${Date.now().toString(36)}.tmp`;
  try {
    writeFileSync(tmp, text);
    renameSync(tmp, file);
  } catch (err) {
    rmSync(tmp, { force: true });
    throw err;
  }
}

/**
 * No default: none chosen, no saved default helpers, and no account connected, so no built-in profile (decision
 * q3). A chat on it has no helper profile and keeps the model new chats open on; nothing names it (an empty name,
 * never "Off"). Its key and id are an older build's Off, which every reader already takes for "no profile".
 */
export const NO_DEFAULT_ROW: JoinedProfile = Object.freeze({ key: OFF_KEY, id: OFF_ID, kind: "builtin", group: "builtin", name: "", footprint: "", providers: [], helperRoles: 0 }) as JoinedProfile;
export const isNoDefault = (row: Pick<JoinedProfile, "key">): boolean => row.key === OFF_KEY;

/**
 * The default among `rows` (pure). `file`: default-profile.json as read; `libraryDefault`: the id
 * subagent-profiles-default.json names (null: none, "off", or one that names nothing here), used while no
 * default was chosen; `fallback`: the built-in profile the connected accounts give, used after that (null: none
 * connected). `fromAccounts`: the default is that fallback, which nobody chose. With neither, NO_DEFAULT_ROW.
 */
export function defaultAmong(rows: readonly JoinedProfile[], file: DefaultFileState, libraryDefault: string | null, fallback: string | null = "claude"): { row: JoinedProfile; info: DefaultProfileInfo; fromAccounts: boolean } {
  let fromAccounts = false;
  const info = (row: JoinedProfile, chosen: boolean, note?: string) => ({ row, fromAccounts, info: { key: row.key, id: row.id, name: row.name, chosen, ...(note ? { note } : {}), ...(fromAccounts ? { fromAccounts: true as const } : {}) } });
  // Not chosen: the pair linking the saved default helpers (yours first, by name), else that helper profile's
  // own row (a library-only one, or a built-in one or the row that takes its place), else the fallback's.
  const derived = (): JoinedProfile => {
    for (const [id, accounts] of [...(libraryDefault === null ? [] : [[libraryDefault, false] as const]), ...(fallback === null ? [] : [[fallback, true] as const])]) {
      const linking = rows.filter((r) => r.libraryId === id && r.kind !== "library");
      const row = linking.find((r) => r.group === "yours") ?? rows.find((r) => r.kind === "library" && r.id === id) ?? pickJoined(rows, id) ?? linking[0];
      fromAccounts = accounts;
      if (row) return row;
    }
    fromAccounts = false;
    return NO_DEFAULT_ROW;
  };
  const startsOn = (row: JoinedProfile) => (isNoDefault(row) ? "no profile" : row.name);
  if (file.state === "ok" && file.profile !== OFF_ID) {
    const row = pickJoined(rows, file.profile);
    if (row) return info(row, true);
    const instead = derived();
    return info(instead, false, `The default, "${file.profile}", isn't a profile here, so new chats start on ${startsOn(instead)}.`);
  }
  if (file.state === "malformed") {
    const instead = derived();
    return info(instead, false, `${DEFAULT_PROFILE_FILE_NAME} can't be read (${file.error}), so new chats start on ${startsOn(instead)}.`);
  }
  return info(derived(), false);
}

/** The default a session in `cwd` starts on now, and how the listing shows it. */
export async function resolveDefaultProfile(cwd?: string | null, rows?: readonly JoinedProfile[], dir = agentRoot()): Promise<{ row: JoinedProfile; info: DefaultProfileInfo; fromAccounts: boolean }> {
  const list = rows ?? (await joinedProfiles(cwd, {}, dir));
  const fallback = builtinFallback(dir);
  return defaultAmong(list, readDefaultProfileFile(), profilesDefaultOf(loadSubagentProfiles(dir), readProfilesDefault(dir), null).id, fallback);
}

/** What choosing `row` writes to each older default file (pure): absent = that file is left as it is. */
export function olderDefaultsOf(row: JoinedProfile): { mode?: ModePatch; model?: string; thinking?: string; subagents?: string } {
  const s = row.session;
  const mode: ModePatch = {};
  if (s?.mode) mode.mode = s.mode as ModePatch["mode"];
  if (s?.minorModes) mode.minorModes = [...s.minorModes];
  return {
    ...(mode.mode || mode.minorModes ? { mode } : {}),
    ...(s?.model ? { model: s.model } : {}),
    ...(s?.thinking ? { thinking: s.thinking } : {}),
    // Its helpers' id where it has them (a built-in one's too, which an older reader takes for a default naming
    // nothing); a profile with no helpers here (none linked, or a link whose half isn't on this device) follows
    // the default helpers as they stand. "off" is never written.
    ...(row.library ? { subagents: row.library.id } : {}),
  };
}

/**
 * What a field a profile leaves unset starts as on a new chat: mode.json's mode and add-on modes (only those a
 * profile can hold; Create is never a default, so normal), and defaults.json's model and effort, else none.
 */
export function startsBase(): ChatStarts {
  const m = readMode();
  const d = loadDefaults();
  return {
    mode: m.mode === "delegate" ? "delegate" : "normal",
    minorModes: profileMinors(m.minorModes),
    ...(d.model ? { model: d.model } : {}),
    ...(d.thinking ? { thinking: d.thinking } : {}),
  };
}

/** What a new chat started now starts with: the default's session half over `base` (startOnDefault pins the
    modes it sets; the chat follows mode.json for the rest). No default, or one with no session half: `base`. */
export function newChatStarts(def: { row: JoinedProfile }, base = startsBase()): ChatStarts & { key: string; name: string } {
  return { key: def.row.key, name: def.row.name, ...startsFrom(def.row.session, base) };
}

export class DefaultRefusal extends Error {}

/**
 * The three older default files written for what `row` sets, each only where it differs from what it holds (so an
 * untouched file stays byte for byte). Choosing a default does it, and so does saving into the chosen default.
 */
export function writeOlderDefaults(row: JoinedProfile, extraMode: Pick<ModePatch, "strict"> = {}, dir = agentRoot()): void {
  const older = olderDefaultsOf(row);
  const mode: ModePatch = { ...(older.mode ?? {}), ...extraMode };
  if (mode.mode || mode.minorModes || mode.strict !== undefined) {
    const same = (now: ReturnType<typeof readMode>) =>
      (mode.mode === undefined || mode.mode === now.mode) &&
      (mode.strict === undefined || mode.strict === now.strict) &&
      (mode.minorModes === undefined || (mode.minorModes.length === now.minorModes.length && mode.minorModes.every((m) => now.minorModes.includes(m))));
    // Both: a choice that only equals a new user's starting modes is still a choice, so it is saved.
    if (!same(readMode()) || !same(readSavedMode())) writeMode(mode);
  }
  const was = loadDefaults();
  const patch = { ...(older.model && older.model !== was.model ? { model: older.model } : {}), ...(older.thinking && older.thinking !== was.thinking ? { thinking: older.thinking } : {}) };
  if (Object.keys(patch).length) saveDefaults(patch);
  const lib = readProfilesDefault(dir);
  if (older.subagents && !(lib.state === "ok" && lib.value.default === older.subagents)) writeProfilesDefault(dir, { version: 1, default: older.subagents });
}

/**
 * The chosen default no longer sets the modes `was` did (a save took them off, it was reset, or another profile is the
 * default now): each of the two
 * fields mode.json saved that still holds what `was` wrote there is given up, so new sessions start again in what they
 * would without it. A field that says something else was changed since: the user's own, it stays.
 */
export function giveUpModes(was: Pick<Profile, "mode" | "minorModes"> | undefined, now: Pick<Profile, "mode" | "minorModes"> = {}): void {
  const saved = readSavedMode();
  const sameMinors = !!was?.minorModes && was.minorModes.length === saved.minorModes.length && was.minorModes.every((m) => saved.minorModes.includes(m));
  clearModeFields([
    ...(was?.mode && !now.mode && was.mode === saved.mode ? (["mode"] as const) : []),
    ...(sameMinors && !now.minorModes ? (["minorModes"] as const) : []),
  ]);
}

/**
 * The same for the new-session model and effort in defaults.json: a field that still holds what `was` wrote takes
 * what `now` sets, or leaves the file when it sets none, so new sessions open on what they would without it.
 */
export function giveUpModel(was: Pick<Profile, "model" | "thinking"> | undefined, now: Pick<Profile, "model" | "thinking"> = {}): void {
  const saved = loadDefaults();
  const left = (["model", "thinking"] as const).filter((f) => was?.[f] && was[f] === saved[f] && now[f] !== saved[f]);
  const set = Object.fromEntries(left.flatMap((f) => (now[f] ? [[f, now[f]]] : [])));
  if (Object.keys(set).length) saveDefaults(set);
  clearDefaults(left.filter((f) => !now[f]));
}

/**
 * A reset of the chosen default `was`: the built-in profile `id` is the default in its place. Only what still holds
 * what `was` wrote moves, the saved default helpers included; nothing changed since is rewritten.
 */
export function resetDefaultTo(id: string, was: JoinedProfile, shipped: Profile, dir = agentRoot()): void {
  writeDefaultProfileFile(id);
  giveUpModes(was.session, shipped);
  giveUpModel(was.session, shipped);
  const helpers = readProfilesDefault(dir);
  if (was.library && helpers.state === "ok" && helpers.value.default === was.library.id && was.library.id !== id) writeProfilesDefault(dir, { version: 1, default: id });
}

/**
 * Make `row` this computer's default: the modes, model and effort the chosen default before it had saved, where `row`
 * sets none, are given up (giveUpModes, giveUpModel); then the older files (writeOlderDefaults), then default-profile.json. A default nobody chose saved none.
 * `extraMode`: what else to save into mode.json (a chat's strict flag).
 */
export function chooseDefaultProfile(row: JoinedProfile, rows: readonly JoinedProfile[], extraMode: Pick<ModePatch, "strict"> = {}, dir = agentRoot()): DefaultProfileInfo {
  if (row.kind === "project" && rows.some((r) => r.group === "yours" && r.kind !== "library" && r.id === row.id))
    throw new DefaultRefusal(`One of your profiles has the id "${row.id}" too, so this project's profile can't be the default.`);
  if (row.approval === "needed") throw new DefaultRefusal(`${row.name} needs your approval first (Settings → Profiles).`);
  const before = defaultAmong(rows, readDefaultProfileFile(), null, null);
  if (before.info.chosen && before.row.key !== row.key) {
    giveUpModes(before.row.session, row.session);
    giveUpModel(before.row.session, row.session);
  }
  writeOlderDefaults(row, extraMode, dir);
  writeDefaultProfileFile(row.id);
  return { key: row.key, id: row.id, name: row.name, chosen: true };
}

