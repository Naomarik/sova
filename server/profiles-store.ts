import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { DEFAULT_PROFILE_ID, parseProfile, profileFileError, type Profile, type ProfilesFile } from "../shared/profiles";
import { problemOf } from "../shared/form-rules";
import { PROFILE_LABEL_RULE } from "../shared/profile-limits";
import { stateRoot } from "./state-root";
import type { InForceOf } from "../shared/settings-kit/read-point";

/**
 * Your profiles, `<state root>/session-profiles.json` (§chat.profiles/projects, "Yours"): read on
 * every call. You or an agent edit it; Sova writes it only to add one profile you asked it to save
 * (addProfile: re-read, strict parse, temp + rename). A malformed file lists none of yours, with the
 * reason, and is never overwritten.
 */

export const profilesFile = () => join(stateRoot(), "session-profiles.json");

export type ProfilesRead = { ok: true; file: ProfilesFile } | { ok: false; error: string };

/** Settings → Profiles' read point answer: "Yours" (session-profiles.json) in force, what is stored and why. */
export type SessionProfilesInForce = InForceOf<"profiles.yours">;

/** The file's error sentence, as the profile listings say it. */
const readError = (file: string, err: unknown): string => `${file} can't be read (${err instanceof Error ? err.message : String(err)}), so your profiles aren't listed. Fix or remove it.`;

/**
 * The one read point of Settings → Profiles' own profiles (rule R3): `profiles.yours` in force from
 * <state root>/session-profiles.json, read afresh at every call. A valid version 1 file is stored (an empty list
 * included); a missing file holds none (the default, []); a file that can't be read or parsed answers the default with
 * `from` naming the refusal (readProfiles' sentence). readProfiles and the profile listings answer through it.
 */
export function sessionProfilesInForce(file = profilesFile()): SessionProfilesInForce {
  let raw: string;
  try {
    raw = readFileSync(file, "utf8");
  } catch {
    return { "profiles.yours": { value: [], why: "default", stored: undefined } };
  }
  try {
    const value = parseProfilesFile(JSON.parse(raw));
    return { "profiles.yours": { value: value.profiles, why: "stored", stored: value.profiles } };
  } catch (err) {
    return { "profiles.yours": { value: [], why: "default", stored: undefined, from: readError(file, err) } };
  }
}

export function readProfiles(file = profilesFile()): ProfilesRead {
  const point = sessionProfilesInForce(file)["profiles.yours"];
  if (point.why === "stored") return { ok: true, file: { version: 1, profiles: point.value as Profile[] } };
  if (point.from) return { ok: false, error: point.from };
  return { ok: true, file: { version: 1, profiles: [] } };
}

/** Strict: throws with a sentence on anything that isn't a valid file. */
export function parseProfilesFile(raw: unknown): ProfilesFile {
  const o = raw as Record<string, unknown> | null;
  if (!o || typeof o !== "object" || o.version !== 1 || !Array.isArray(o.profiles)) throw new Error("expected {version: 1, profiles: []}");
  const profiles: Profile[] = [];
  for (const [i, p] of o.profiles.entries()) {
    const error = profileFileError(p);
    if (error) throw new Error(`profiles[${i}]: ${error}`);
    const parsed = parseProfile(p) as Profile;
    if (parsed.id === DEFAULT_PROFILE_ID) throw new Error(`"${DEFAULT_PROFILE_ID}" is Default's id`);
    if (profiles.some((x) => x.id === parsed.id)) throw new Error(`two profiles have the id "${parsed.id}"`);
    if (profiles.some((x) => x.label.toLowerCase() === parsed.label.toLowerCase())) throw new Error(`two profiles are named "${parsed.label}"`);
    profiles.push(parsed);
  }
  return { version: 1, profiles };
}

/** A profile id made from a name, unique among `taken`: "Claude + OpenAI" → "claude-openai", then "-2"… */
export function profileIdFor(label: string, taken: ReadonlySet<string>): string {
  const base = label.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 56) || "profile";
  const stem = base === DEFAULT_PROFILE_ID ? "my-default" : base;
  if (!taken.has(stem)) return stem;
  for (let i = 2; ; i++) if (!taken.has(`${stem}-${i}`)) return `${stem}-${i}`;
}

/** What Save Current As Profile writes: a name and what it sets, nothing else. */
export interface NewProfile {
  label: string;
  icon?: Profile["icon"];
  description?: string;
  model?: string;
  thinking?: Profile["thinking"];
  subagents?: string;
}

/**
 * Add one profile to your file (Save Current As Profile): re-reads the file first, refuses (throws a
 * sentence) when it doesn't parse or the name is already yours, gives the profile an unused id, and
 * replaces the file atomically. The profiles already there are kept exactly as written. Returns the
 * profile as the readers parse it.
 */
export function addProfile(fields: NewProfile, file = profilesFile()): Profile {
  let raw: { version: 1; profiles: unknown[] } & Record<string, unknown>;
  let text: string | null = null;
  try {
    text = readFileSync(file, "utf8");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw new Error(`${file} can't be read (${(err as Error).message}), so nothing was saved.`);
  }
  let current: ProfilesFile;
  try {
    raw = text === null ? { version: 1, profiles: [] } : JSON.parse(text);
    current = parseProfilesFile(raw);
  } catch (err) {
    throw new Error(`${file} can't be read (${err instanceof Error ? err.message : String(err)}), so nothing was saved. Fix or remove it first.`);
  }
  const bad = problemOf(PROFILE_LABEL_RULE, fields.label);
  if (bad) throw new Error(bad);
  const label = fields.label.trim();
  if (current.profiles.some((p) => p.label.toLowerCase() === label.toLowerCase())) throw new Error(`You already have a profile named "${label}". Pick another name.`);
  const id = profileIdFor(label, new Set(current.profiles.map((p) => p.id)));
  const entry: Record<string, unknown> = { id, label, icon: fields.icon ?? "wrench" };
  if (fields.description?.trim()) entry.description = fields.description.trim();
  if (fields.model) entry.model = fields.model;
  if (fields.thinking) entry.thinking = fields.thinking;
  if (fields.subagents) entry.subagents = fields.subagents;
  const error = profileFileError(entry);
  if (error) throw new Error(error);
  const next = { ...raw!, profiles: [...raw!.profiles, entry] };
  const parsed = parseProfilesFile(next); // the file as the readers (and the mesh) will check it
  mkdirSync(dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  try {
    writeFileSync(tmp, `${JSON.stringify(next, null, 2)}\n`);
    renameSync(tmp, file);
  } catch (err) {
    rmSync(tmp, { force: true });
    throw err;
  }
  return parsed.profiles.at(-1)!;
}

/**
 * Change yours as one write (Settings → Profiles' editor: save, rename, add, duplicate, delete):
 * re-reads the file, refuses (throws a sentence) when it doesn't parse, hands `change` the
 * profiles as written (raw objects), checks the result with the readers' strict parse, and replaces
 * the file atomically. A `change` that leaves the list as it was writes nothing, so the file stays
 * byte for byte; `dryRun` checks all of that and writes nothing. Returns the profiles as the readers parse them.
 */
export function changeProfiles(change: (profiles: Record<string, unknown>[]) => Record<string, unknown>[], file = profilesFile(), dryRun = false): Profile[] {
  let text: string | null = null;
  try {
    text = readFileSync(file, "utf8");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw new Error(`${file} can't be read (${(err as Error).message}), so nothing was saved.`);
  }
  let raw: { version: 1; profiles: Record<string, unknown>[] } & Record<string, unknown>;
  try {
    raw = text === null ? { version: 1, profiles: [] } : JSON.parse(text);
    parseProfilesFile(raw);
  } catch (err) {
    throw new Error(`${file} can't be read (${err instanceof Error ? err.message : String(err)}), so nothing was saved. Fix or remove it first.`);
  }
  const before = JSON.stringify(raw.profiles);
  const profiles = change(raw.profiles.map((p) => ({ ...p })));
  for (const p of profiles) {
    const error = profileFileError(p);
    if (error) throw new Error(error);
  }
  const next = { ...raw, profiles };
  const parsed = parseProfilesFile(next);
  if (dryRun || JSON.stringify(profiles) === before) return parsed.profiles;
  mkdirSync(dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  try {
    writeFileSync(tmp, `${JSON.stringify(next, null, 2)}\n`);
    renameSync(tmp, file);
  } catch (err) {
    rmSync(tmp, { force: true });
    throw err;
  }
  return parsed.profiles;
}
