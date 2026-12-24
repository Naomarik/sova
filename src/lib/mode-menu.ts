// The mode menu's footer: the sentence saying what a switch here does,
// and whether this chat's mode is already the one new sessions start from. Pure, so each string can
// be tested against the state it must NOT be said in — a button that offers to save what is already
// saved is the case this exists to rule out.

import { approvedElsewhere } from "../../shared/project-modes";
import { settingsPath } from "../../shared/settings-screen-names";
import type { ModeInfo, ProjectMinorInfo, ProjectMinorTool } from "../../shared/protocol";

/** A mode as the footer reads it: this chat's, or the default's. The same three fields
    `/mode default` writes, so "already the default" compares exactly what a save would change. */
export interface ShownMode {
  mode: string;
  minorModes: string[];
  strict: boolean;
  /** This chat's project minor modes. Never part of the default: no save writes them, so nothing
      here compares or names them. */
  projectModes?: string[];
  /** The mode a save writes, when it isn't `mode`: in Create, this chat's last normal or Delegate
      choice (§chat.create-mode/per-chat-only). */
  saveMode?: string;
}

/** The footer's general sentence, after the `strict:` chip: a switch is this chat's own (nothing else
    follows it), and new sessions start from the default profile. */
export const FOOT_NOTE = "A switch here is this chat's own. New chats start from the default profile.";

/** Its half that holds whatever new chats start from: all there is to say while that isn't known. */
export const SWITCH_NOTE = "A switch here is this chat's own.";

/** The foot's sentence in Create: no default holds it, so the button saves the chat's last other
    mode, and says which. */
export const CREATE_FOOT_NOTE = "Create is chosen in each chat, so no profile starts in it.";

/** What a save writes for this chat: its own mode, except that Create is never a default. A chat
    in Create that has been in no other mode saves normal. */
export function savableMode(m: ShownMode): ShownMode {
  return { ...m, mode: m.saveMode ?? (m.mode === "create" ? "normal" : m.mode) };
}

/** The foot's sentence in a scratch session, in place of what new chats start with: it offers no Update {name}. */
export const SCRATCH_FOOT_NOTE = "Scratch sessions start without Delegate, align and spec.";

/** Where the default is chosen, named when this chat's profile isn't it. */
export const CHOOSE_DEFAULT_NOTE = `Choose the default in ${settingsPath("profiles")}.`;

/** What the foot knows about new chats, from the server's listing (`newChats`). */
export interface FootFacts {
  /** What a new chat started now starts with, and the default it starts on ("" for none); null from an older server. */
  newChats: { name: string; mode: string; minorModes: readonly string[] } | null;
  /** Is this chat's profile the default? null while either isn't known. */
  onDefault: boolean | null;
  /** Is Update {name} offered (this chat differs from what a new chat on its profile starts with)? */
  differs: boolean;
  /** "{model} · {effort}" a new chat starts on, when the model or effort is what differs; else null. */
  modelLine?: string | null;
  /** The profile a press just saved into, while this chat still matches it; else null. */
  saved: string | null;
  /** This chat is a scratch session: the foot says what scratch sessions start without, and nothing else. */
  scratch?: boolean;
  /** The built-in profile a press here just reset, until the next switch; else null. */
  reset?: string | null;
  /** What this chat has on that no profile holds. */
  perChat?: PerChatOn;
}

/** The modes only a chat turns on: memory, this project's own modes, and yours. */
export interface PerChatOn {
  memory: boolean;
  project: boolean;
  yours: boolean;
  /** Modes an extension brings (§chat.mode-menu/extension-modes). */
  extensions?: boolean;
}

/** Why there is no Update {name} when only these are on, or null when none is. */
export function perChatLine(on: PerChatOn): string | null {
  const parts = [...(on.memory ? ["memory"] : []), ...(on.project ? ["project modes"] : []), ...(on.yours ? ["your modes"] : []), ...(on.extensions ? ["extensions' modes"] : [])];
  if (!parts.length) return null;
  const list = parts.length >= 3 ? `${parts.slice(0, -1).join(", ")}, and ${parts.at(-1)}` : parts.join(" and ");
  return `${list[0]!.toUpperCase()}${list.slice(1)} ${list === "memory" ? "is" : "are"} chosen in each chat.`;
}

const startsLine = (n: { mode: string; minorModes: readonly string[] }) => [n.mode, ...n.minorModes].join(" · ");

/**
 * The footer's sentence, after the `strict:` chip (§chat.mode-menu/save-for-new-chats). After a press: what new chats
 * now really start with, from the listing the save answered ("Saved. New chats start in …", or "Saved to {name}. New
 * chats still start from {default}." when this chat's profile isn't the default). In Create: what Update {name} would
 * save. Then the first that applies: this chat's profile isn't the default (it names the default and where it is
 * chosen); this chat differs (what new chats start with now); else the general sentence, naming the default. A scratch
 * session's foot is its own sentence before all of these. After Reset to Defaults: what new chats start in now, which
 * wins over the offer to update (this chat keeps its modes, so it differs again). With nothing to save but memory or a
 * project's modes on: why there is no button. With no default profile (`newChats.name` ""), no line names one: each
 * says the modes new chats start in. With what they start in not known, nothing is said of it, but where there is a default.
 */
export function footNote(m: ShownMode | null, profile: string | null = null, f?: FootFacts): string {
  if (f?.scratch) return f.reset ? `${f.reset} reset. ${SCRATCH_FOOT_NOTE}` : SCRATCH_FOOT_NOTE;
  const n = f?.newChats ?? null;
  const name = n?.name.trim() ?? "";
  const from = !n ? "" : name ? `New chats start from ${name}.` : `New chats start in ${startsLine(n)}.`;
  const offDefault = f?.onDefault === false && !!name;
  const on = f?.modelLine ? `, on ${f.modelLine}` : "";
  if (f?.reset) {
    if (!n) return f.onDefault === null ? `${f.reset} reset.` : `${f.reset} reset. New chats start from the default profile.`;
    return offDefault ? `${f.reset} reset. New chats still start from ${name}.` : `${f.reset} reset. New chats start in ${startsLine(n)}${on}.`;
  }
  if (f?.saved && n) return offDefault ? `Saved to ${f.saved}. New chats still start from ${name}.` : `Saved. New chats start in ${startsLine(n)}.`;
  if (m?.mode === "create") {
    const s = savableMode(m);
    return profile ? `${CREATE_FOOT_NOTE} Update ${profile} saves ${[s.mode, ...s.minorModes].join(" · ")}.` : CREATE_FOOT_NOTE;
  }
  if (!n) return (f?.onDefault ?? null) === null ? SWITCH_NOTE : FOOT_NOTE;
  const perChat = f?.perChat && !f.differs ? perChatLine(f.perChat) : null;
  if (perChat) return `${perChat} ${from}`;
  if (offDefault) return `${from} ${CHOOSE_DEFAULT_NOTE}`;
  if (f?.differs) return `New chats start in ${startsLine(n)}${on}.`;
  return `${SWITCH_NOTE} ${from}`;
}

/** The major modes a chat's menu offers, from the global list: those a default can hold, then those
    only a chat can pick. A host older than Create has neither, so its chats get no row. */
export function menuModes<T>(read: { modes: readonly T[]; chatModes?: readonly T[] }): T[] {
  return [...read.modes, ...(read.chatModes ?? [])];
}

/** The gear a major mode's row carries: Create shares Delegate's settings, so each has one, and the
    normal mode has none. */
export function majorGear(id: string): "configure-delegate" | "configure-create" | null {
  return id === "delegate" ? "configure-delegate" : id === "create" ? "configure-create" : null;
}

/** What a chat that can do less can't do in Create (§chat.create-mode/where-offered), or null when
    it can do everything: one sentence per reason, shown beside the Create row and on the setup card. */
export function createLimits(facts: { sandboxOn: boolean; remote: boolean }): string | null {
  const lines = [
    ...(facts.sandboxOn ? ["With its sandbox On, this chat can't write files on this computer or reach Sova's commands."] : []),
    ...(facts.remote ? ["On a remote machine, this chat can't use project modes or cards."] : []),
  ];
  return lines.length ? lines.join(" ") : null;
}

/** "delegate · strict · align" — a mode the way the removed pi mode extension's "Default mode saved"
    toast wrote it: strict is named only when on. */
export function modeSummary(m: ShownMode): string {
  return [m.mode, ...(m.strict ? ["strict"] : []), ...m.minorModes].join(" · ");
}

/**
 * Whether this chat's mode already IS the default: the same major, the same strict flag, and the
 * same minors in the same order — the three fields a save writes, so a chat with strict on is not
 * "already the default" against a file with strict off. Minors are compared in order: both sides
 * come through the extension's own normalizeState (state.ts), so the order is canonical and two
 * equal sets written in a different order are not the same mode to anyone else either.
 * Unknown on either side (the file not read yet, this chat's mode not arrived yet) is NOT "already
 * the default": the button stays pressable, and the press is what would find out.
 */
export function isDefaultMode(def: Pick<ModeInfo, "mode" | "minorModes" | "strict"> | null, current: ShownMode | null): boolean {
  if (!def || !current) return false;
  return (
    def.mode === current.mode &&
    def.strict === current.strict &&
    def.minorModes.length === current.minorModes.length &&
    def.minorModes.every((m, i) => m === current.minorModes[i])
  );
}

/** The picker's search: a case-insensitive name match, in list order (the server puts Off first). */
export function filterProfiles<T extends { name: string }>(profiles: readonly T[], query: string): T[] {
  const q = query.trim().toLowerCase();
  return q ? profiles.filter((p) => p.name.toLowerCase().includes(q)) : [...profiles];
}

/** The line under an empty search result. A live fact, then the absence — and the way out. */
export function noProfileMatch(query: string): string {
  return `No profile matches \u201c${query.trim()}\u201d.`;
}

// ── The project's own minor modes in the menu ───────────────────────────────

/** The group label: "This project · sova". */
export function projectGroupLabel(name: string | undefined): string {
  return name ? `This project · ${name}` : "This project";
}

/** The group of your personal modes (§chat.mode-menu/personal-modes), after the project's. */
export const PERSONAL_GROUP_LABEL = "Your modes";

/** The row of a mode that isn't offered here, because another of its id is. */
export const shadowedNote = (id: string): string => `Another mode named ${id} is used instead.`;

/** The project rows in the order the menu draws them: this project's, yours, then each extension's by its title. */
export function minorGroups<T extends Pick<ProjectMinorInfo, "id" | "personal" | "extension">>(minors: readonly T[]): { key: string; label: "project" | "personal" | { extension: string }; rows: T[] }[] {
  const byId = (rows: T[]) => rows.sort((a, b) => a.id.localeCompare(b.id, "en"));
  const groups = new Map<string, { key: string; label: "project" | "personal" | { extension: string }; rows: T[] }>();
  for (const m of minors) {
    // An extension's id may hold a dot; the key only tells groups apart, and names a DOM id with a prefix of its own.
    const key = m.extension ? `ext-${m.extension.id}` : m.personal ? "personal" : "project";
    const g = groups.get(key) ?? { key, label: m.extension ? { extension: m.extension.title } : m.personal ? ("personal" as const) : ("project" as const), rows: [] };
    g.rows.push(m);
    groups.set(key, g);
  }
  const at = (g: { label: unknown }) => (g.label === "project" ? 0 : g.label === "personal" ? 1 : 2);
  const title = (g: { label: "project" | "personal" | { extension: string } }) => (typeof g.label === "string" ? "" : g.label.extension);
  return [...groups.values()].sort((a, b) => at(a) - at(b) || title(a).localeCompare(title(b), "en") || (a.key < b.key ? -1 : 1)).map((g) => ({ ...g, rows: byId(g.rows) }));
}

/** What a project mode's row says and allows, besides its description. */
export interface ProjectRowState {
  /** paused: an extension's mode that runs nothing now · broken: can't be turned on · removed: on, its folder gone · changed: on, its files edited since ·
      approval: off, turning it on asks first · tools-changed: on, its tools changed since approval · ok. */
  kind: "paused" | "broken" | "removed" | "changed" | "approval" | "tools-changed" | "hooks" | "ok";
  /** The second line under the description, or null. A word first, so the state never rests on tint. */
  note: string | null;
  /** Whether a press does anything: turning a broken mode on doesn't, turning any mode off always does. */
  canToggle: boolean;
}

const count = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/**
 * A row's state, from the server's facts about it and whether it is on in this chat. A personal mode that took
 * over this project's mode of its id (`replaces`) says so after the state's own note.
 */
export function projectRowState(
  m: Pick<ProjectMinorInfo, "problem" | "removed" | "changed" | "needsApproval" | "tools"> & Partial<Pick<ProjectMinorInfo, "id" | "commands" | "hooks" | "hooksNeedApproval" | "hookNote" | "replaces" | "extension" | "paused" | "wasOn">>,
  on: boolean,
): ProjectRowState {
  const state = projectRowStateOf(m, on);
  if (!m.replaces || !m.id) return state;
  const line = `Replaces this project's ${m.id}.`;
  return { ...state, note: state.note ? `${state.note} ${line}` : line };
}

function projectRowStateOf(
  m: Pick<ProjectMinorInfo, "problem" | "removed" | "changed" | "needsApproval" | "tools"> & Partial<Pick<ProjectMinorInfo, "commands" | "hooks" | "hooksNeedApproval" | "hookNote" | "extension" | "paused" | "wasOn">>,
  on: boolean,
): ProjectRowState {
  // An extension's mode follows its extension, on or off here: only turning it off is left while it is paused.
  if (m.extension && m.paused === "changed") return { kind: "paused", note: `${m.extension.title} changed. Its tools are paused until you approve it in ${settingsPath("extensions")}.`, canToggle: on };
  if (m.extension && m.paused === "gone") return { kind: "paused", note: `${m.extension.title} no longer has this mode. Turn it off to remove it.`, canToggle: on };
  if (on) {
    // On: every state still lets the user turn it off, which is how a change or a removal is taken.
    if (m.removed) return { kind: "removed", note: "Removed from the project. This chat keeps it until you turn it off.", canToggle: true };
    if (m.needsApproval) return { kind: "tools-changed", note: "Its tools changed since you approved them, so they won't run. Turn it off and on to approve them again.", canToggle: true };
    if (m.changed) return { kind: "changed", note: "Changed since you turned it on. Turn it off and on to load the changes.", canToggle: true };
    if (m.problem) return { kind: "changed", note: `Its files have a problem now: ${m.problem}. This chat keeps the version it turned on.`, canToggle: true };
    // An approval that isn't yours turned it on: its tools and commands run, its hooks wait for you (§chat.mode-menu/project-mode-hooks).
    if (m.hooksNeedApproval) return { kind: "hooks", note: HOOKS_NEED_NOTE, canToggle: true };
    if (m.hookNote) return { kind: "ok", note: m.hookNote, canToggle: true };
    return { kind: "ok", note: null, canToggle: true };
  }
  if (m.problem) return { kind: "broken", note: `Can't turn on: ${m.problem}`, canToggle: false };
  if (m.removed) return { kind: "broken", note: "Removed from the project.", canToggle: false };
  // It was on here until its extension was removed and added again.
  if (m.needsApproval && m.wasOn) return { kind: "approval", note: `Waits for your approval: it ${runsNothing(m) ? "gives the model instructions" : `runs ${runsCount(m)}`}. Approving it turns it on again in every chat that had it on.`, canToggle: true };
  if (m.needsApproval && m.extension && runsNothing(m)) return { kind: "approval", note: "Asks before turning on: it gives the model instructions.", canToggle: true };
  if (m.needsApproval) return { kind: "approval", note: `Asks before turning on: it runs ${runsCount(m)}.`, canToggle: true };
  return { kind: "ok", note: null, canToggle: true };
}

/** The whole ON set after a press on one row: the server takes the set, like minorModes. */
export function nextProjectModes(on: readonly string[], id: string): string[] {
  return on.includes(id) ? on.filter((x) => x !== id) : [...on, id];
}

/** A tool's argv as one line, quoting an argument a shell would split. */
export function commandLine(argv: readonly string[]): string {
  return argv.map((a) => (a === "" || /[\s"'\\$`]/.test(a) ? `'${a.replace(/'/g, `'\\''`)}'` : a)).join(" ");
}

/** Whether a mode is only instructions. */
export const runsNothing = (m: Pick<ProjectMinorInfo, "tools"> & Partial<Pick<ProjectMinorInfo, "commands" | "hooks">>): boolean => !m.tools.length && !m.commands?.length && !m.hooks?.length;

/** What a mode runs, counted: "2 tools", or with commands and hooks "1 tool, 1 command and 1 hook". */
export function runsCount(m: Pick<ProjectMinorInfo, "tools"> & Partial<Pick<ProjectMinorInfo, "commands" | "hooks">>): string {
  const parts = [
    ...(m.tools.length || (!m.commands?.length && !m.hooks?.length) ? [count(m.tools.length, "tool")] : []),
    ...(m.commands?.length ? [count(m.commands.length, "command")] : []),
    ...(m.hooks?.length ? [count(m.hooks.length, "hook")] : []),
  ];
  return parts.length === 1 ? parts[0]! : `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
}

/** When a hook runs, as its row in the approval says it. */
export function hookWhen(on: string): string {
  return on === "turn.started" ? "When a reply starts" : "After each reply";
}

/** The approval's sentence above the lists: a mode with only tools reads as it always did. */
export function approvalLeadFor(id: string, project: string | undefined, m: Pick<ProjectMinorInfo, "tools"> & Partial<Pick<ProjectMinorInfo, "commands" | "hooks" | "personal" | "extension">>): string {
  if (m.extension && runsNothing(m)) return `${comesFrom(id, project, m)} Turning it on gives the model its instructions in this chat. It runs nothing.`;
  if (!m.commands?.length && !m.hooks?.length) return approvalLead(id, project, m.tools, m);
  const lets = [
    ...(m.tools.length ? [`the model run ${m.tools.length === 1 ? "1 tool" : `${m.tools.length} tools`}`] : []),
    ...(m.commands?.length ? [`you and scripts run ${count(m.commands.length, "command")}`] : []),
    ...(m.hooks?.length ? [`${count(m.hooks.length, "hook")} run after things happen in this chat`] : []),
  ];
  const list = lets.length === 1 ? lets[0]! : `${lets.slice(0, -1).join(", ")}${lets.length > 2 ? "," : ""} and ${lets[lets.length - 1]}`;
  return `${comesFrom(id, project, m)} Turning it on lets ${list}, in this chat's folder.`;
}

/** The foot line: a mode with commands or hooks says approval covers all it runs. */
export function approvalFootFor(m: Pick<ProjectMinorInfo, "id"> & Partial<Pick<ProjectMinorInfo, "commands" | "hooks" | "extension">>, hooksOnly = false): string {
  // A mode whose hooks alone are asked about is on already, everywhere it was.
  if (m.extension) return `Approval covers this mode's whole folder, its instructions too. Approving an update of ${m.extension.title} covers it too.${hooksOnly ? "" : ` ${approvedElsewhere(m.id)}`}`;
  return m.commands?.length || m.hooks?.length ? "Approval covers what it runs and every file in this folder. We ask again when any of them changes." : APPROVAL_FOOT;
}

/** The row's note while an approval that isn't yours leaves its hooks waiting. */
export const HOOKS_NEED_NOTE = "Hooks need your approval. Its tools and commands run; its hooks wait for you.";
/** The hooks panel's sentence: what you approve, and why it's asked of you. */
export function hooksLead(id: string): string {
  return `${id}'s hooks run these programs after things happen in this chat, without asking. Someone other than you turned it on, and only you can approve its hooks.`;
}
export const APPROVE_HOOKS_LABEL = "Approve Hooks";

/** The approval's sentence above the tool list. */
export function approvalLead(id: string, project: string | undefined, tools: readonly ProjectMinorTool[], from: Partial<Pick<ProjectMinorInfo, "personal" | "extension">> = {}): string {
  return `${comesFrom(id, project, from)} Turning it on lets the model run ${tools.length === 1 ? "this tool" : `these ${tools.length} tools`} in this chat's folder.`;
}

/** Where a mode comes from, the approval's first sentence: an extension, your modes folder, or the project's files. */
function comesFrom(id: string, project: string | undefined, from: Partial<Pick<ProjectMinorInfo, "personal" | "extension">>): string {
  if (from.extension) return `${id} comes from the extension ${from.extension.title}.`;
  return from.personal ? `${id} comes from your modes folder.` : `${id} comes from ${project ?? "this project"}'s files.`;
}
/** What an approval covers: the tools and the whole folder, so any edit there asks again. */
export const APPROVAL_FOOT = "Approval covers its tools and every file in this folder. We ask again when any of them changes.";

/** The programs its tools start by bare name (node, python3, sh): this machine's own, outside the approval. */
export function barePrograms(tools: readonly Pick<ProjectMinorTool, "command">[]): string[] {
  return [...new Set(tools.map((t) => t.command[0] ?? "").filter((c) => c !== "" && !c.includes("/")))];
}

/** The sentence naming those programs, or null when every tool runs a file from the folder. */
export function bareProgramsNote(tools: readonly Pick<ProjectMinorTool, "command">[]): string | null {
  const names = barePrograms(tools);
  if (names.length === 0) return null;
  const list = names.length === 1 ? names[0]! : `${names.slice(0, -1).join(", ")}${names.length > 2 ? "," : ""} and ${names[names.length - 1]}`;
  return names.length === 1
    ? `${list} is this machine's own program, so the approval doesn't cover it.`
    : `${list} are this machine's own programs, so the approval doesn't cover them.`;
}
export const APPROVE_LABEL = "Approve and Turn On";
