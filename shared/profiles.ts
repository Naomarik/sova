/**
 * Session profiles (§chat/profiles): what one session can do. Capabilities, Default (the only
 * profile in code; the others are files, §chat.profiles/projects), a profile's identity, the
 * snapshot a session keeps in its `sova-profile` entry, and the words both sides print. Shared by the
 * server and the client; imports only the pure form rules.
 */
import { check } from "./form-rules";
import { PROFILE_READ_RULE } from "./profile-limits";
import type { SubagentProfile } from "./subagent-profiles";

/** Removable capabilities, in the order every list shows them. */
export const REMOVABLE = ["shell", "edit", "workers", "web", "worktrees", "timers", "mcp"] as const;
export type Removable = (typeof REMOVABLE)[number];
/** Removal names an older build had, still accepted in a profile file and a session's copy and read
    as if absent: `links` (the link tools are no capability now; only a link member session has them,
    §mesh.links/tools). */
export const RETIRED_REMOVABLE: readonly string[] = ["links"];

/** Grantable session powers, in order. */
export const GRANTABLE = ["sessions.read", "sessions.message", "sessions.all"] as const;
export type Grantable = (typeof GRANTABLE)[number];

/** The tools each removable capability takes away. Exact names, except the `*` prefixes. */
export const CAPABILITY_TOOLS: Record<Removable, readonly string[]> = {
  shell: ["bash", "background_job"],
  edit: ["edit", "write"],
  workers: ["agent_*", "team_*"],
  // Sova's own Search and Read (server/web/tools.ts WEB_TOOL_NAMES), then the retired pi-web-access add-on's,
  // so a chat from before it went keeps Web off when its profile says so.
  web: ["search_web", "read_link", "web_search", "fetch_content", "get_search_content", "source_check"],
  worktrees: ["worktree"],
  timers: ["wake_nudge"],
  // No fixed names: it applies where a chat's list is made, so a chat on the profile lists no server (§chat.profiles/capabilities).
  mcp: [],
};

/** Every tool the `*` groups hold today (pi-config's subagents extension), so a runtime
    excludes them by exact name even when an extension registers one after load. */
export const KNOWN_REMOVABLE_TOOLS = [
  "agent_spawn", "agent_resume", "agent_models", "agent_list", "agent_transcript", "agent_steer", "agent_kill", "agent_wait",
  "team_create", "team_add", "team_eject", "team_succeed", "team_list",
  // A main chat's folded tools (pi-config/extensions/subagents/slim.ts SLIM_ADDED_TOOLS): fold's two tools,
  // registered at session_start, so never in the registry a runtime's removals are computed from.
  "agent_ops", "team_ops",
] as const;

/** The tools each grant adds (registered by the server's `sova-session-powers` extension). */
export const GRANT_TOOLS: Record<Grantable, readonly string[]> = {
  "sessions.read": ["session_list", "session_detail", "session_read"],
  "sessions.message": ["session_send", "queue_open"],
  "sessions.all": [],
};
export const SESSION_TOOL_NAMES = ["session_list", "session_detail", "session_read", "session_send", "queue_open"] as const;

export const CAPABILITY_LABEL: Record<Removable | Grantable, string> = {
  shell: "Shell",
  edit: "Edit files",
  workers: "Workers & teams",
  web: "Web",
  worktrees: "Worktrees",
  timers: "Timers",
  mcp: "MCP Servers",
  "sessions.read": "Read other sessions",
  "sessions.message": "Message other sessions",
  "sessions.all": "See all Sova sessions",
};

/** pi's thinking ladder: the levels a profile's `thinking` may name. */
export const THINKING_LEVELS = ["off", "minimal", "low", "medium", "high", "xhigh", "max"] as const;
export type ThinkingLevel = (typeof THINKING_LEVELS)[number];
/** A subagent profile id as its library spells it (lowercase letters, digits, dashes, at most 48), or "off". */
const SUBAGENTS_RE = /^[a-z0-9](?:[a-z0-9-]{0,47})$/;
export const isSubagentsRef = (v: unknown): v is string => typeof v === "string" && (v === "off" || SUBAGENTS_RE.test(v));
/** The minor modes a profile's `minorModes` may name, in the mode extension's order: a copy of
    pi-config's MINOR_MODES less its web-only ones (memory, which only a chat's own mode menu turns on;
    this file imports nothing), pinned equal by session-profiles.test.ts. */
export const PROFILE_MINOR_MODES = ["align", "spec", "vis"] as const;

/** Who is told Create can't be named (§design.copy-deck/create-mode). */
export type CreateNamer = "a profile" | "an automation" | "the Overseer" | "a project overseer";
/** The refusal when a starter names Create, which only a chat picks for itself (§chat.create-mode/per-chat-only). */
export const createNotNamed = (who: CreateNamer): string => `Create is chosen in a chat's own mode menu, so ${who} can't name it. Nothing was changed.`;
/** The refusal when a message sent to a chat by anything but its own composer is `/mode create`. */
export const CREATE_NOT_SENT = "Create is chosen in the chat itself, so a message sent to it can't switch it. Nothing was sent.";
/** The refusal when a default names Create. */
export const CREATE_NO_DEFAULT = "Create is chosen in each chat, so no default holds it.";
export type ProfileMinorMode = (typeof PROFILE_MINOR_MODES)[number];

export const PROFILE_ICONS = ["grid", "eye", "network", "branch", "wrench", "shield", "search", "terminal", "bulb", "building"] as const;
export type ProfileIcon = (typeof PROFILE_ICONS)[number];

/** §chat.profiles/limits. */
export interface ProfileLimits {
  /** Highest hop a send may carry. */
  hops: number;
  /** Sends per message the user sends. */
  perMessage: number;
  /** Sends a day in runs the user didn't start. */
  perDay: number;
  /** Distinct targets per run. */
  targetsPerRun: number;
  /** Sends to one target in any 10 minutes. */
  perPair: number;
}
export const DEFAULT_LIMITS: ProfileLimits = { hops: 3, perMessage: 10, perDay: 40, targetsPerRun: 5, perPair: 6 };
export const LIMIT_KEYS = ["hops", "perMessage", "perDay", "targetsPerRun", "perPair"] as const;
export const LIMIT_LABEL: Record<keyof ProfileLimits, string> = {
  hops: "Hops",
  perMessage: "Sends per message you send",
  perDay: "Sends a day on its own",
  targetsPerRun: "Sessions per run",
  perPair: "Sends to one session per 10 min",
};

export interface Profile {
  id: string;
  label: string;
  icon: ProfileIcon;
  description: string;
  remove: Removable[];
  grant: Grantable[];
  /** "One at a time" in the UI (§chat.profiles/singleton). */
  singleton: boolean;
  limits: ProfileLimits;
  /** Starts with this mode ("normal" | "delegate"); absent = the session default. */
  mode?: string;
  /** Starts with exactly these minor modes (PROFILE_MINOR_MODES order); [] = none; absent = the session default. */
  minorModes?: ProfileMinorMode[];
  /** Starts with this model ref "provider/id"; absent = the session default. */
  model?: string;
  /** Starts with this thinking level (THINKING_LEVELS); absent = the session default. */
  thinking?: ThinkingLevel;
  /** The subagent profile id the session picks, or "off"; absent = this device's default. */
  subagents?: string;
  firstMessage?: string;
  overseerMayStart: boolean;
}

/** Where a profile comes from (§chat.profiles/projects): Sova's code or shipped files, yours, a project's. */
export type ProfileSource = "sova" | "user" | "project";

/** What names one profile: `project` is the project root, for a project profile only. */
export interface ProfileRef {
  source: ProfileSource;
  id: string;
  project?: string;
}

/** A profile's identity: `sova:<id>`, `user:<id>` or `project:<root>#<id>`. */
export const profileKey = (r: ProfileRef): string => (r.source === "project" ? `project:${r.project ?? ""}#${r.id}` : `${r.source}:${r.id}`);

/** `<state root>/session-profiles.json` (Yours). */
export interface ProfilesFile {
  version: 1;
  profiles: Profile[];
}

/** One profile as the listing shows it. */
export interface ListedProfile extends Profile {
  source: ProfileSource;
  key: string;
  /** Project profiles: the project root and name. */
  project?: string;
  projectName?: string;
  /** The file it was read from (absent for Default). */
  file?: string;
  /** Project profiles that grant powers or allow Overseer starts (§chat.profiles/trust). */
  approval?: "needed" | "approved";
}

/** A profile file that couldn't be read, with the exact reason. */
export interface ProfileProblem {
  source: ProfileSource;
  file: string;
  error: string;
}

/** GET /api/profiles?cwd=. */
export interface ProfilesListing {
  /** Default, then the shipped profiles (those yours don't replace). */
  builtins: ListedProfile[];
  /** Yours; empty when the file is malformed (`error` says so). */
  yours: ListedProfile[];
  /** Your file's path. */
  yoursFile: string;
  /** The cwd's project: `ok` lists its profiles (none: an empty list). */
  project: { state: "ok" | "none" | "remote" | "missing"; message?: string; root?: string; name?: string; dir?: string; profiles: ListedProfile[] };
  /** Files skipped because they couldn't be read (your file's own error is `error`). */
  problems: ProfileProblem[];
  /** Keys hidden from the pickers. */
  hidden: string[];
  /** Keys of One at a time profiles with a live session, each with that session. */
  running: Record<string, { id: string; path: string; title: string }>;
  /** Keys of profiles that can't be used on this host now, each with the sentence why (a model the
      policy turns off or with no credentials here, a subagent profile not in this device's library). */
  unusable?: Record<string, string>;
  /** This device's helper profiles (the library's, then the built-in ones listed here), for the cards'
      captions. `models`: how many distinct primary models it names; absent from an older server. */
  subagents?: { id: string; name: string; footprint: string; models?: number }[];
  /** The one list (§chat.profiles/joined): Yours by name, Built in, This project (an older server put Off
      first). Absent from an older server. */
  joined?: JoinedProfile[];
  /** This computer's default profile (§chat.profiles/default). */
  defaultProfile?: DefaultProfileInfo;
  /** With `?path=<session>`: the joined key of the profile that chat is on (its chat_profile's current key);
      absent with no path, or for a chat that shows no picker. */
  thisChat?: string;
  /** The helper library's file, and why it can't be read. */
  library?: { file: string; error?: string };
  /** What a New Profile's helpers start from: this computer's default profile's helpers. */
  template?: Omit<SubagentProfile, "id" | "name">;
  /** What a field a profile leaves unset starts as (`startsFrom`): this computer's starting modes (mode.json, else
      normal and none) and the new-chat model and effort (defaults.json). Absent from an older server. */
  startsBase?: ChatStarts;
  /** What a new chat started now really starts with: the default profile (`key`, `name`; "" for none) over
      `startsBase`, as the server opens one (§chat.profiles/default). Absent from an older server. */
  newChats?: ChatStarts & { key: string; name: string };
  error?: string;
}

/** What a chat starts with: its mode, the add-on modes a profile can hold (PROFILE_MINOR_MODES order), and its
    model and effort when known. */
export interface ChatStarts {
  mode: string;
  minorModes: ProfileMinorMode[];
  model?: string;
  thinking?: string;
}

/** The add-on modes a profile can hold, of `list`, in PROFILE_MINOR_MODES order (memory and project modes left out). */
export const profileMinors = (list: readonly string[]): ProfileMinorMode[] => PROFILE_MINOR_MODES.filter((m) => list.includes(m));

/**
 * What a new chat on a profile starts with, field by field, as the server opens one (§chat.profiles/default): each
 * field the profile's session half sets, else `base`'s (a profile with no session half: `base` whole). The mode and
 * the add-on modes are separate fields: a profile may set one and not the other.
 */
export function startsFrom(half: Pick<Profile, "mode" | "minorModes" | "model" | "thinking"> | undefined, base: ChatStarts): ChatStarts {
  const model = half?.model ?? base.model;
  const thinking = half?.thinking ?? base.thinking;
  return {
    mode: half?.mode ?? base.mode,
    minorModes: profileMinors(half?.minorModes ?? base.minorModes),
    ...(model ? { model } : {}),
    ...(thinking ? { thinking } : {}),
  };
}

/** The row kinds of the joined list (§chat.profiles/joined). */
export type JoinedKind = "off" | "pair" | "session" | "library" | "builtin" | "project";
/* "off": only an older server's Off row; this one lists none. */

/** One profile of the joined list: a session profile and the library profile it links, as one. */
export interface JoinedProfile {
  /** Unique in the list: "user:<id>" (pair or unlinked session profile), "library:<id>" (a library profile no
      session profile links), "project:<root>#<id>", "sova:<id>" (a built-in profile). */
  key: string;
  /** What the Overseer and the default file take: the session profile's id, or the library id. */
  id: string;
  kind: JoinedKind;
  group: "yours" | "project" | "builtin";
  name: string;
  /** The When a Chat Starts half and the chat's own model and effort; absent for library-only. */
  session?: ListedProfile;
  /** The library id this profile's Models part is: the session half's link, or the row's own. */
  libraryId?: string;
  /** The helper half; absent when unlinked, or when the link names a profile this device lacks. */
  library?: SubagentProfile;
  /** Why the helper rows are empty though the session half links some (the library half isn't here). */
  linkMissing?: string;
  /** The names of the other profiles that link the same library half. */
  alsoUsedBy?: string[];
  /** The distinct models of the Models part, the chat's own first: "Opus 5.5 + gpt-6.1-sol". */
  footprint: string;
  /** Every provider its models spend, both parts, fallbacks included ("claude" for Claude Code). */
  providers: string[];
  /** A row of yours that takes a built-in profile's place, which is then not listed: that profile's key ("sova:claude"). */
  replaces?: string;
  /** How many helper roles its library half sets (the {n} in "its {n} helpers"). */
  helperRoles: number;
  isDefault?: true;
  hidden?: true;
  unusable?: string;
  approval?: "needed" | "approved";
  running?: { id: string; path: string; title: string };
}

/** This computer's default profile, as the listing shows it (§chat.profiles/default). */
export interface DefaultProfileInfo {
  /** The joined row's key. */
  key: string;
  /** The row's id. */
  id: string;
  name: string;
  /** false: no default-profile.json yet, so it is read from the older default files, else worked out from the
      accounts connected here (Claude, then OpenAI, then DeepSeek). */
  chosen: boolean;
  /** Why it isn't the one chosen (a default naming no profile here, or a file that can't be read). */
  note?: string;
  /** Not chosen, and worked out from the accounts connected here (a built-in profile, or the row of yours taking its
      place), never from a file: deleting that row is allowed, and the built-in one comes back. */
  fromAccounts?: true;
}

/** A library-only profile's This chat row (§chat.profiles/joined). */
export const KEEPS_OWN_MODEL = "Keeps the chat's own model";
/** An older build's Off: its key and id, still read wherever they were written, as this computer's default. */
export const OFF_KEY = "sova:default";
export const OFF_ID = "off";

/** The When a Chat Starts part as the editor saves it (POST /api/profiles/mine). */
export interface ProfileStarts {
  icon?: ProfileIcon;
  description?: string;
  remove: Removable[];
  grant: Grantable[];
  singleton: boolean;
  limits: ProfileLimits;
  mode?: "normal" | "delegate";
  minorModes?: ProfileMinorMode[];
  firstMessage?: string;
  overseerMayStart: boolean;
}

/** POST /api/profiles/mine: save one of yours, both halves (a field left out stays as it is). */
export interface ProfileSaveRequest {
  cwd?: string;
  /** The joined row's key; absent: a new profile. */
  key?: string;
  name: string;
  starts?: ProfileStarts;
  /** The chat's own model and effort; null clears it. */
  model?: string | null;
  thinking?: ThinkingLevel | null;
  /** The helper half: a library profile without its id and name. */
  helpers?: Omit<SubagentProfile, "id" | "name">;
}

/** What every /api/profiles/mine* and /api/profiles/default write answers. */
export type ProfileWriteAnswer = ProfilesListing & { savedKey?: string };

/** The profile a session keeps: the whole profile plus where it came from. */
export type SnapshotProfile = Profile & { source?: ProfileSource; project?: string; projectName?: string; builtin?: boolean; custom?: boolean };

/** `customType` of the session's own profile entry (whole snapshot, newest on the branch wins). */
export const PROFILE_ENTRY = "sova-profile";
export interface ProfileEntryData {
  v: 1;
  /** null: Default. `custom`: made on the board, not saved. An older entry's `builtin` reads as source `sova`. */
  profile: SnapshotProfile | null;
  /** Who picked it, when not the user on the empty screen. */
  by?: "overseer" | "start";
  /** With a profile: what the session had before its first profile pick, which picking My settings puts back. */
  mine?: ProfileMine;
  /** With a `custom` profile: the one the chat was on before its first board edit, whole as its entry held it (null: none
   *  of its own), which the board returns to once it changes nothing any more. Absent on an older build's entry. */
  base?: SnapshotProfile | null;
  /** How the person last switched Workers & teams on the board (nextBoard), also back on the profile's own board; absent:
   *  they never did. A card pick writes an entry without it. */
  workers?: WorkersSwitch;
}

/** What a session had by hand before its first profile pick (§chat.profiles/applying): its mode and
    minor modes, model ref, effort and its own subagent pick (absent: it followed the device default). */
export interface ProfileMine {
  mode: string;
  minorModes: string[];
  model?: string;
  thinking?: string;
  subagents?: string;
}

/** A `mine` from untrusted entry data, or undefined when it isn't one. */
export function parseMine(v: unknown): ProfileMine | undefined {
  if (!v || typeof v !== "object" || Array.isArray(v)) return undefined;
  const o = v as Record<string, unknown>;
  if (typeof o.mode !== "string" || !Array.isArray(o.minorModes) || o.minorModes.some((m) => typeof m !== "string")) return undefined;
  const opt = (k: "model" | "thinking" | "subagents") => (typeof o[k] === "string" && o[k] ? { [k]: o[k] as string } : {});
  return { mode: o.mode, minorModes: [...(o.minorModes as string[])], ...opt("model"), ...opt("thinking"), ...opt("subagents") };
}

/** A snapshot's or summary field's source (an older entry has only `builtin`). */
export const sourceOf = (p: { id: string; source?: ProfileSource; builtin?: boolean }): ProfileSource =>
  p.source ?? (p.builtin || p.id === DEFAULT_PROFILE_ID ? "sova" : "user");

/** A snapshot's or summary field's identity. */
export const keyOf = (p: { id: string; source?: ProfileSource; builtin?: boolean; project?: string }): string =>
  profileKey({ source: sourceOf(p), id: p.id, ...(p.project ? { project: p.project } : {}) });

/** `customType` of the invisible marker beside a message another session sent (§chat.profiles/delivery). */
export const SESSION_SENT_ENTRY = "sova-session-sent";
export interface SessionSentData {
  v: 1;
  targetId: string;
  from: { sessionId: string; title: string };
  hop: number;
}

/** The one line a session message starts with, as the target's model reads it. */
export function sessionSentHeader(from: { sessionId: string; title: string }, hop: number): string {
  const title = from.title.replace(/["\n\r]/g, "'").slice(0, 80);
  return `[from session "${title}" (${from.sessionId}), hop ${hop}]`;
}
/** The same line for a sender that is no session (§app.extensions/name-badge): the same form, so older landing code refuses it and
    older pages strip it, its quoted name saying plainly that this is someone else and not this chat's name. */
export function outsideSentHeader(from: { sessionId: string; title: string }, hop: number): string {
  const title = from.title.replace(/["\n\r]/g, "'").slice(0, 80);
  const who = from.sessionId.startsWith("card:") ? `a card's button, ${title},` : `the extension ${title},`;
  return sessionSentHeader({ sessionId: from.sessionId, title: "" }, hop).replace('""', () => `"${who} not this chat or its name"`);
}
const HEADER_RE = /^\[from session "[^"\n]*" \([^)\s]+\), hop \d+\]\n?/;
/** The text without its header line, when it has one. */
export function stripSessionHeader(text: string): string {
  return text.replace(HEADER_RE, "");
}

export const DEFAULT_PROFILE_ID = "default";

/** Default: no profile, nothing changed (an older build's Off). Listed first among the built-in profiles for an
    older page, whose picker shows it as its no-profile card, under a neutral label; this build's lists leave it out.
    The one profile in code besides the built-in ones; every other is a file (§chat.profiles/projects). */
export const DEFAULT_PROFILE: Profile = {
  id: DEFAULT_PROFILE_ID,
  label: "No profile",
  icon: "grid",
  description: "The settings you chose for this session.",
  remove: [],
  grant: [],
  singleton: false,
  limits: DEFAULT_LIMITS,
  overseerMayStart: false,
};

/**
 * The rules every profile is brought to, whatever made it: grants imply reading, and a profile that
 * removes a tool removes Workers & teams too (§chat.profiles/enforcement: a worker would start with
 * every default tool). MCP Servers is no such removal: a worker's servers are capped to its chat's,
 * so one on a chat with none has none. Returns sorted, deduplicated lists.
 */
const takesWorkers = (cap: Removable): boolean => cap !== "mcp";

export function normalizeCaps(remove: readonly string[], grant: readonly string[]): { remove: Removable[]; grant: Grantable[] } {
  const r = new Set(remove.filter((x): x is Removable => (REMOVABLE as readonly string[]).includes(x)));
  const g = new Set(grant.filter((x): x is Grantable => (GRANTABLE as readonly string[]).includes(x)));
  if (g.has("sessions.message") || g.has("sessions.all")) g.add("sessions.read");
  if ([...r].some(takesWorkers)) r.add("workers");
  return { remove: REMOVABLE.filter((x) => r.has(x)), grant: GRANTABLE.filter((x) => g.has(x)) };
}

/** Any of the five tools that take Workers & teams with them (all but MCP Servers) is off. */
const takesWorkersOff = (remove: readonly string[]): boolean => remove.some((r) => r !== "workers" && takesWorkers(r as Removable));

/** How the person last switched Workers & teams on the Custom… board. */
export type WorkersSwitch = "on" | "off";

/**
 * The Custom… board after one switch moved: the one rule for Workers & teams, for the page that shows it and the server
 * that writes it. They are off while any of the five tools is off, which is never a choice; with all five on they are as
 * the person last switched them in this chat (`workers`), else as `profile`, the one the chat was on before its first
 * edit, has them: off only where it has all five on and them off. Their switch is locked while one of the five is off,
 * so a board with none off before and after that moved them is the person's own switch.
 */
export function nextBoard(
  was: { remove: readonly string[]; workers?: WorkersSwitch },
  asked: { remove: readonly string[]; grant: readonly string[] },
  profile: { remove: readonly string[] } | null | undefined,
): { remove: Removable[]; grant: Grantable[]; workers?: WorkersSwitch } {
  const free = !takesWorkersOff(was.remove) && !takesWorkersOff(asked.remove);
  const off = asked.remove.includes("workers");
  const workers = free && off !== was.remove.includes("workers") ? (off ? "off" : "on") : was.workers;
  const own = profile && !takesWorkersOff(profile.remove) && profile.remove.includes("workers") ? "off" : "on";
  const rest = asked.remove.filter((r) => r !== "workers");
  // (With one of the five off, normalizeCaps takes them off whatever this says.)
  return { ...normalizeCaps([...rest, ...((free ? off : (workers ?? own) === "off") ? ["workers"] : [])], asked.grant), ...(workers ? { workers } : {}) };
}

/** Why a toggle on the board can't change now, or null. */
export function lockedReason(cap: Removable | Grantable, remove: readonly Removable[]): string | null {
  if (cap === "workers" && takesWorkersOff(remove)) return "Workers would get every tool back, so removing anything removes them too.";
  return null;
}

function num(v: unknown, fallback: number): number {
  return typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= 10_000 ? v : fallback;
}

/** Every field a profile file may hold (profileFileError refuses any other; the settings reference covers each). */
export const PROFILE_FIELDS: readonly string[] = ["id", "label", "icon", "description", "remove", "grant", "singleton", "limits", "mode", "minorModes", "model", "thinking", "subagents", "firstMessage", "overseerMayStart"];
/** Keys an older Sova wrote that this one accepts and ignores (§chat.profiles/playbook): profiles sync
    between devices, so a file still naming its playbook must keep parsing. */
export const RETIRED_PROFILE_FIELDS: readonly string[] = ["playbook"];

/**
 * What is wrong with a profile FILE, or null (§chat.profiles/projects): stricter than parseProfile,
 * since a hand or agent edit should hear about a typo rather than lose a field to it. Unknown
 * fields, capability names, icons, modes, limits or types are each an error sentence.
 */
export function profileFileError(raw: unknown): string | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return "A profile must be a JSON object.";
  const o = raw as Record<string, unknown>;
  const unknown = Object.keys(o).filter((k) => !PROFILE_FIELDS.includes(k) && !RETIRED_PROFILE_FIELDS.includes(k));
  if (unknown.length) return `Unknown field${unknown.length > 1 ? "s" : ""} ${unknown.map((k) => `"${k}"`).join(", ")}. Known: ${PROFILE_FIELDS.join(", ")}.`;
  const list = (k: "remove" | "grant" | "minorModes", known: readonly string[], retired: readonly string[] = []) => {
    const v = o[k];
    if (v === undefined) return null;
    if (!Array.isArray(v) || v.some((x) => typeof x !== "string")) return `"${k}" must be a list of names.`;
    const bad = (v as string[]).filter((x) => !known.includes(x) && !retired.includes(x));
    return bad.length ? `"${k}" has unknown name${bad.length > 1 ? "s" : ""} ${bad.map((x) => `"${x}"`).join(", ")}. Known: ${known.join(", ")}.` : null;
  };
  // memory is turned on from a chat's own mode menu only (§chat.memory/where): a profile naming it is refused.
  if (Array.isArray(o.minorModes) && o.minorModes.includes("memory"))
    return `"minorModes": memory is for chats only: turn it on from a chat's mode menu.`;
  const listError = list("remove", REMOVABLE, RETIRED_REMOVABLE) ?? list("grant", GRANTABLE) ?? list("minorModes", PROFILE_MINOR_MODES);
  if (listError) return listError;
  for (const k of ["label", "description", "model", "firstMessage"] as const)
    if (o[k] !== undefined && typeof o[k] !== "string") return `"${k}" must be text.`;
  for (const k of ["singleton", "overseerMayStart"] as const) if (o[k] !== undefined && typeof o[k] !== "boolean") return `"${k}" must be true or false.`;
  if (o.icon !== undefined && !(PROFILE_ICONS as readonly string[]).includes(o.icon as string)) return `"icon" must be one of ${PROFILE_ICONS.join(", ")}.`;
  if (o.mode === "create") return `"mode": ${createNotNamed("a profile")}`;
  if (o.mode !== undefined && o.mode !== "normal" && o.mode !== "delegate") return `"mode" must be "normal" or "delegate".`;
  if (o.thinking !== undefined && !(THINKING_LEVELS as readonly unknown[]).includes(o.thinking)) return `"thinking" must be one of ${THINKING_LEVELS.join(", ")}.`;
  if (o.subagents !== undefined && !isSubagentsRef(o.subagents)) return `"subagents" must be "off" or a subagent profile's id (lowercase letters, digits and dashes).`;
  if (o.limits !== undefined) {
    if (!o.limits || typeof o.limits !== "object" || Array.isArray(o.limits)) return `"limits" must be an object.`;
    for (const [k, v] of Object.entries(o.limits as Record<string, unknown>)) {
      if (!(LIMIT_KEYS as readonly string[]).includes(k)) return `"limits" has an unknown key "${k}". Known: ${LIMIT_KEYS.join(", ")}.`;
      if (typeof v !== "number" || !Number.isInteger(v) || v < 1 || v > 10_000) return `"limits.${k}" must be a whole number from 1 to 10000.`;
    }
  }
  const parsed = parseProfile(raw);
  return "error" in parsed ? parsed.error : null;
}

/** A profile from untrusted JSON, or an error sentence. Unknown fields are dropped. */
export function parseProfile(raw: unknown): Profile | { error: string } {
  const o = raw as Record<string, unknown> | null;
  if (!o || typeof o !== "object") return { error: "A profile must be an object." };
  const id = typeof o.id === "string" ? o.id.trim() : "";
  if (!/^[a-z0-9][a-z0-9-]{0,62}$/.test(id)) return { error: `Profile id "${id}" is not valid (lowercase letters, digits and dashes).` };
  const named = check(PROFILE_READ_RULE, typeof o.label === "string" ? o.label : "");
  if (!named.ok) return { error: named.message };
  const label = named.value as string;
  const caps = normalizeCaps(Array.isArray(o.remove) ? (o.remove as string[]) : [], Array.isArray(o.grant) ? (o.grant as string[]) : []);
  const l = (o.limits ?? {}) as Record<string, unknown>;
  const limits: ProfileLimits = {
    hops: num(l.hops, DEFAULT_LIMITS.hops),
    perMessage: num(l.perMessage, DEFAULT_LIMITS.perMessage),
    perDay: num(l.perDay, DEFAULT_LIMITS.perDay),
    targetsPerRun: num(l.targetsPerRun, DEFAULT_LIMITS.targetsPerRun),
    perPair: num(l.perPair, DEFAULT_LIMITS.perPair),
  };
  const icon = (PROFILE_ICONS as readonly string[]).includes(o.icon as string) ? (o.icon as ProfileIcon) : "wrench";
  const str = (v: unknown, max: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : undefined);
  const mode = o.mode === "normal" || o.mode === "delegate" ? o.mode : undefined;
  // The whole set, known names only, in the mode extension's order; [] is kept (it starts with none).
  const minorModes = Array.isArray(o.minorModes) ? PROFILE_MINOR_MODES.filter((m) => (o.minorModes as unknown[]).includes(m)) : undefined;
  const model = str(o.model, 200);
  const thinking = (THINKING_LEVELS as readonly unknown[]).includes(o.thinking) ? (o.thinking as ThinkingLevel) : undefined;
  const subagents = isSubagentsRef(o.subagents) ? o.subagents : undefined;
  const firstMessage = str(o.firstMessage, 20_000);
  return {
    id,
    label,
    icon,
    description: str(o.description, 200) ?? "",
    ...caps,
    singleton: o.singleton === true,
    limits,
    ...(mode ? { mode } : {}),
    ...(minorModes ? { minorModes } : {}),
    ...(model ? { model } : {}),
    ...(thinking ? { thinking } : {}),
    ...(subagents ? { subagents } : {}),
    ...(firstMessage ? { firstMessage } : {}),
    overseerMayStart: o.overseerMayStart === true,
  };
}

/** The powers a project profile needs approved for (§chat.profiles/trust), or null when it needs none. */
export function powersToApprove(p: Pick<Profile, "grant" | "overseerMayStart">): { grant: Grantable[]; overseerMayStart: boolean } | null {
  return p.grant.length || p.overseerMayStart ? { grant: [...p.grant], overseerMayStart: p.overseerMayStart } : null;
}

/** "read other sessions, message other sessions and be started by the Overseer". */
export function powersText(p: { grant: readonly Grantable[]; overseerMayStart: boolean }): string {
  const verb: Record<Grantable, string> = { "sessions.read": "read other sessions", "sessions.message": "message other sessions", "sessions.all": "see all Sova sessions" };
  const parts = [...p.grant.map((g) => verb[g]), ...(p.overseerMayStart ? ["be started by the Overseer"] : [])];
  return parts.length <= 1 ? (parts[0] ?? "") : `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`;
}

/** Whether the profile changes nothing (Default's shape). */
export const isDefaultShape = (p: Pick<Profile, "remove" | "grant">) => p.remove.length === 0 && p.grant.length === 0;

/**
 * Capability-neutral: changes no capability or grant, isn't One at a time and
 * has no first message, so it sets only model, effort, subagents, mode or minor modes.
 * A stored snapshot missing a list reads as not changing it.
 */
export const isCapabilityNeutral = (p: Partial<Pick<Profile, "remove" | "grant" | "singleton" | "firstMessage">>) =>
  !p.remove?.length && !p.grant?.length && !p.singleton && !p.firstMessage;

/** Whether a tool name is taken by these removals. */
export function toolRemoved(name: string, remove: readonly Removable[]): boolean {
  return remove.some((cap) => CAPABILITY_TOOLS[cap].some((t) => (t.endsWith("*") ? name.startsWith(t.slice(0, -1)) : name === t)));
}

/** The exact tool names to exclude from a runtime whose registry holds `present`. */
export function excludedTools(remove: readonly Removable[], present: readonly string[]): string[] {
  const exact = remove.flatMap((cap) => CAPABILITY_TOOLS[cap].filter((t) => !t.endsWith("*")));
  return [...new Set([...exact, ...[...KNOWN_REMOVABLE_TOOLS, ...present].filter((n) => toolRemoved(n, remove))])];
}

/** pi's read-only search tools: a session whose profile removes the shell has them on, so it can still search. */
export const SEARCH_TOOLS: readonly string[] = ["grep", "find", "ls"];

/** The search tools a runtime with these removals turns on: SEARCH_TOOLS without the shell, else none (pi's own default set). */
export function searchToolsFor(remove: readonly Removable[]): string[] {
  return remove.includes("shell") ? SEARCH_TOOLS.filter((t) => !toolRemoved(t, remove)) : [];
}

/** "Up to 3 hops · 10 sends per message you send · 40 a day on its own · 6 to one session per 10 min". */
export function limitsLine(l: ProfileLimits): string {
  return `Up to ${l.hops} hops · ${l.perMessage} sends per message you send · ${l.perDay} a day on its own · ${l.perPair} to one session per 10 min`;
}

/** The popover's and the start sheet's one sentence. `kept`/`total`: tool counts, when known. */
export function profileSentence(p: Pick<Profile, "label" | "remove" | "grant">, kept?: number, total?: number): string {
  const g = new Set(p.grant);
  const powers = g.has("sessions.message")
    ? g.has("sessions.all")
      ? "sees and messages all Sova sessions"
      : "reads and messages sessions in its project"
    : g.has("sessions.read")
      ? g.has("sessions.all")
        ? "reads all Sova sessions"
        : "reads sessions in its project"
      : "";
  // Workers go unsaid only where another removal took them: MCP Servers doesn't, so they were switched off by hand.
  const took = takesWorkersOff(p.remove);
  const off = p.remove.filter((r) => r !== "workers" || !took).map((r) => CAPABILITY_LABEL[r]);
  const tools = kept !== undefined && total !== undefined ? `keeps ${kept} of ${total} tools` : "";
  const withOff = off.length ? ` with ${off.join(", ")} off` : "";
  const parts = [powers, tools ? `${tools}${withOff}` : off.length ? `has ${off.join(", ")} off` : ""].filter(Boolean);
  return `A ${p.label} session.${parts.length ? ` It ${parts.join(" and ")}.` : ""}`;
}

/** The alert for a One at a time profile that is live elsewhere (§chat.profiles/singleton). */
export const singletonRunningText = (label: string) => `${label} is already running. It's set to One at a time, so only 1 session can use it.`;
export const singletonRaceText = (label: string) => `${label} started in another session. Nothing was sent. Open it or pick another profile.`;
/** "Release checker" → "Release Checker", for buttons (Title Case). */
export const titleCase = (s: string) => s.replace(/\b[a-z]/g, (c) => c.toUpperCase());
