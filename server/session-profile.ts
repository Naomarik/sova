import type { SessionProfileField, SessionSummary } from "../shared/protocol";
import {
  DEFAULT_LIMITS,
  DEFAULT_PROFILE,
  DEFAULT_PROFILE_ID,
  isCapabilityNeutral,
  keyOf,
  normalizeCaps,
  singletonRunningText,
  sourceOf,
  type ListedProfile,
  type Profile,
  type ProfileEntryData,
  type ProfileSource,
  type SnapshotProfile,
} from "../shared/profiles";
import { stateViewOf } from "./harness/pi/state-view-of";
import { PROFILE } from "./harness/state-kinds";
import { findProfile, profileRefusedWhy, type ProfilePick } from "./profile-sources";
import { approvalRefusal } from "./profile-trust";
import { helperProfileOf, loadSubagentProfiles } from "../pi-config/extensions/subagents/subagent-profiles.ts";
import { agentRoot } from "./state-root";

/**
 * A session's profile (§chat.profiles/model, /applying, /singleton): the `sova-profile` entry's fold,
 * resolving a pick against the session's project into the snapshot the entry keeps (§chat.profiles/projects,
 * /trust), and the One at a time check by profile identity. The route and the
 * create paths that write it are in server/session-profile-routes.ts, which may import chat-manager;
 * this module must not (chat-manager imports it).
 */

/** The newest well-formed `sova-profile` entry on a branch (null: none, i.e. Default). The entries are pi's
    or the reader's (any mix), read through the state view. */
export function profileOnBranch(branch: readonly unknown[]): ProfileEntryData | null {
  return stateViewOf(branch).latest(PROFILE)?.data ?? null;
}

/** `SessionSummary.profile` for an entry, or undefined for Default. */
export function profileField(d: ProfileEntryData | null | undefined): SessionProfileField | undefined {
  const p = d?.profile;
  if (!p || p.id === DEFAULT_PROFILE_ID) return undefined;
  return {
    id: p.id,
    label: p.label,
    icon: p.icon,
    ...(p.singleton ? { singleton: true as const } : {}),
    ...(p.custom ? {} : { source: sourceOf(p) }),
    ...(p.project ? { project: p.project } : {}),
    ...(p.projectName ? { projectName: p.projectName } : {}),
    ...(p.extension ? { extension: p.extension } : {}),
    ...(p.custom ? { custom: true as const } : {}),
    ...(!p.custom && isCapabilityNeutral(p) ? { neutral: true as const } : {}),
    ...(d?.by ? { by: d.by } : {}),
  };
}

/** The key of a snapshot given whole by the server itself (an automation's session, §chat.schedules/automation-file):
    a symbol, so no request body can carry one. */
const INLINE = Symbol("sova:inline-profile");
export type InlineChoice = { readonly [INLINE]: SnapshotProfile };
/** An automation's settings and permissions as its session's profile: approved with the automation, not as a profile. */
export const inlineChoice = (snapshot: SnapshotProfile): InlineChoice => ({ [INLINE]: snapshot });

/** A pick as the route receives it: an id or `{source, id}`, a custom board `{remove, grant, from?}`, or null
    (and, from the server only, an inline snapshot). */
export type ProfileChoice = ProfilePick | { remove: string[]; grant: string[]; from?: ProfilePick | { source: "library"; id: string } } | InlineChoice | null;

const isPick = (v: unknown): v is ProfilePick =>
  typeof v === "string" ||
  (!!v && typeof v === "object" && typeof (v as { id?: unknown }).id === "string" && ["sova", "user", "project"].includes((v as { source?: unknown }).source as string));

/** The snapshot a listed profile writes: the profile's fields and where it came from. */
export function snapshotOf(p: ListedProfile): SnapshotProfile {
  const { key: _k, file: _f, approval: _a, ...rest } = p;
  return { ...rest, ...normalizeCaps(p.remove, p.grant) };
}

/** The Custom profile a board edit of the one named `name` writes: `caps` as the board has them, nothing it starts with. */
export function customOf(name: string, caps: Pick<Profile, "remove" | "grant">, limits: Profile["limits"] | undefined): SnapshotProfile {
  return {
    id: "custom",
    label: `${name}, edited`,
    icon: "wrench",
    description: "",
    ...caps,
    singleton: false,
    limits: limits ?? DEFAULT_LIMITS,
    custom: true,
  };
}

export type Resolved = { ok: true; profile: SnapshotProfile | null; listed?: ListedProfile } | { ok: false; error: string; approval?: true };

/**
 * The snapshot a pick writes for a session in `cwd`, or an error sentence. An unapproved project profile is refused.
 * A custom board is named after the card it was made from ("Claude, edited"): its `from`, a session profile or a
 * library one; with none, `inEffect`, the name of the profile the chat is on.
 */
export async function resolveChoice(choice: ProfileChoice, cwd?: string | null, inEffect?: string): Promise<Resolved> {
  if (choice === null || choice === DEFAULT_PROFILE_ID) return { ok: true, profile: null };
  if (typeof choice === "object" && INLINE in choice) return { ok: true, profile: choice[INLINE] };
  if (isPick(choice)) {
    const id = typeof choice === "string" ? choice : choice.id;
    if (id === DEFAULT_PROFILE_ID && (typeof choice === "string" || choice.source === "sova")) return { ok: true, profile: null };
    const p = await findProfile(choice, cwd);
    if (!p) return { ok: false, error: (await profileRefusedWhy(id, cwd)) ?? `No profile "${id}" for this folder. It may have been deleted, or it belongs to another project.` };
    if (p.approval === "needed") return { ok: false, error: approvalRefusal(p), approval: true };
    return { ok: true, profile: snapshotOf(p), listed: p };
  }
  if (typeof choice !== "object" || !Array.isArray((choice as { remove?: unknown }).remove) || !Array.isArray((choice as { grant?: unknown }).grant))
    return { ok: false, error: "profile must be an id, {source, id}, null, or {remove, grant}." };
  const board = choice as { remove: string[]; grant: string[]; from?: ProfilePick | { source: "library"; id: string } };
  const caps = normalizeCaps(board.remove, board.grant);
  if (!caps.remove.length && !caps.grant.length) return { ok: true, profile: null };
  const from: Profile = (isPick(board.from) ? await findProfile(board.from, cwd) : null) ?? DEFAULT_PROFILE;
  const libraryFrom = board.from && typeof board.from === "object" && board.from.source === "library" && typeof board.from.id === "string"
    ? (() => {
        const lib = loadSubagentProfiles(agentRoot());
        return helperProfileOf((board.from as { id: string }).id, lib.state === "ok" ? lib.value.profiles : [])?.name;
      })()
    : undefined;
  const named = from.id !== DEFAULT_PROFILE_ID ? from.label : (libraryFrom ?? inEffect ?? "This chat's profile");
  return { ok: true, profile: customOf(named, caps, from.limits) };
}

/**
 * The live (non-archived) session other than `except` that holds the One at a time profile with
 * identity `key` (§chat.profiles/singleton): the one check every path uses.
 */
export function singletonHolder(key: string, sessions: readonly SessionSummary[], except?: string): SessionSummary | null {
  return sessions.find((s) => !!s.profile && !s.profile.custom && s.profile.singleton && keyOf(s.profile) === key && !s.archived && s.path !== except) ?? null;
}

/** The identity of a snapshot, for the One at a time check. */
export const snapshotKey = (p: { id: string; source?: ProfileSource; builtin?: boolean; project?: string }) => keyOf(p);

export class SingletonRefusal extends Error {
  constructor(
    readonly label: string,
    readonly running: { id: string; path: string; title: string },
    message = singletonRunningText(label),
  ) {
    super(message);
  }
}
