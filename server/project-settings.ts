import { createHash } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { CONTRACT_FILE, mergeDefInForce, parseDefinition } from "../shared/project-contract";
import { PO_CAP_LABEL, type ProjectOverseerCaps, type ProjectOverseerPatch, type ProjectOverseerSettings } from "../shared/project-overseer";
import type { FileChangeView, KeptChange, ProjectSettingsInfo, SettingsBy, SettingsCardView, SettingsGrant, SettingsHistoryRow, SettingsRow } from "../shared/project-settings";
import { namedModel } from "../shared/fireworks";
import { DEFAULT_PROFILE_ID, parseProfile, powersText, powersToApprove, profileFileError, profileKey, type Profile } from "../shared/profiles";
import { isPowerId, POWER_INFO, POWERS, type PowerColumn } from "../shared/powers";
import { isProjectModeId, ModeFileError, parseModeFile, PROJECT_MODE_ENTRY, PROJECT_MODES_DIR } from "../shared/project-modes";
import { scheduleOf, scheduleText } from "../shared/schedules";
import { OFFERS_FILE, parseOffersFile, runButtonsOf } from "../shared/session-offers";
import { SETTINGS_REFERENCE, type ReferenceEntry, type SettingId } from "../shared/settings-reference";
import { CONTEXT_EDIT_KEYS, CONTEXT_FIELD_PREFIX, COPIES_EDIT_KEYS, COPIES_FIELD, PROJECT_EDIT_KEYS, SKILL_FIELD_PREFIX, SKILLS_EDIT_KEYS } from "../shared/project-settings";
import type { ContextFilesView } from "../shared/approvals";
import type { ProjectSkillsView } from "../shared/project-skills";
import { folderDecisions, projectFolderKey } from "./project-skills-store";
import { copyLimitOf } from "../shared/project-slots";
import { copyLimitProblem, machineCopyLimit, setMachineCopyLimit } from "./project-services/copy-limit";
import type { MergeQueueSettings, MergeSettingsChange, ModelChoice } from "../shared/merge-queue-settings";
import { settingsWaitingWords } from "../shared/merge-queue-settings";
import { queueCardPort, setQueueQuietWork } from "./merge-queue/card-port";
import { listProjects } from "./projects/spaces";
import { parseChoice } from "./merge-queue/models";
import { parseChange, SCAN_NOT_HERE, SettingsEditError } from "./merge-queue/settings-edit";
import { credentialProblem, credentialRefusal } from "./card-refusals";
import { knownLogin, loginOptions, reservedLoginRefusal, UNKNOWN_LOGIN } from "./claude-login-known";
import { projectLoginView, setProjectLogin } from "./projects/claude-login";
import { checkoutRootOf, discoverProjectModes, readProjectMode } from "../pi-config/extensions/mode/project-discovery.ts";
import { OrgError } from "./org-error";
import { isPlaybookId, listProjectPlaybooks, parseFrontmatter, PROJECT_CONFIG_DIR, PROJECT_PLAYBOOK_DIRS, readProjectPlaybook } from "./playbooks";
import { approvalOf, approve as approveProfile, readTrust } from "./profile-trust";
import { findProfile, profileSources } from "./profile-sources";
import { isApproved as modeApproved, recordApproval as recordModeApproval } from "./project-mode-approvals";
import { mergePoPatch, projectOf, projectOverseerPaths, readPoSettings } from "./project-overseer-store";
import { advanceBranch, blobAt, busyWith, commitOnto, deleteRef, diffOf, dirtyPaths, git, readBlob, type Repo, repoOf, repoPath, SettingsGitError, setRef, worktreeDiff, writeBlob } from "./project-settings-git";
import { scheduleKeeper } from "./schedules";
import { approveRuns, runFingerprint, runsApproved } from "./session-offers-trust";
import { stateRoot } from "./state-root";

/**
 * A project's settings (§app.project-overseer/settings): every setting, Sova-kept and in the
 * project's files; the project overseer's Settings change cards (a propose writes its file changes
 * on a Sova-owned ref, never in the project folder); Apply, the operator's click, which applies and
 * records the approvals of exactly the card's grants; the uncommitted settings edits in the folder
 * as one card; the history and Undo.
 *
 * Files: `<state root>/project-settings/<pid>.json` (the cards, host-local) and
 * `<overseer dir>/settings-history.jsonl` (beside overseer.json).
 */

// ---- the overseer's own settings, as fields ----------------------------------------------------------

/** What applying a Sova-kept patch needs from the overseer (project-overseer.ts sets it: no import cycle). */
export interface SettingsDeps {
  /** PATCH …/overseer as the route does it, recording history as `by`; resolves with the rows it wrote. */
  patch(projectId: string, body: ProjectOverseerPatch, by: SettingsBy, meta?: { card?: string; revertOf?: string }): Promise<SettingsHistoryRow[]>;
  /** PUT …/overseer/memory; resolves with the rows it wrote, or throws its refusal. */
  memory(projectId: string, body: { on?: boolean; type?: string; size?: number }, by: SettingsBy, meta?: { card?: string; revertOf?: string }): Promise<SettingsHistoryRow[]>;
  /** The project's own PATCH (its name). */
  rename(projectId: string, name: string, by: SettingsBy, meta?: { card?: string; revertOf?: string }): Promise<SettingsHistoryRow[]>;
}
let deps: SettingsDeps | null = null;
export const setSettingsDeps = (d: SettingsDeps | null): void => void (deps = d);
const depsOrThrow = (): SettingsDeps => {
  if (!deps) throw new Error("project settings: the overseer's settings aren't wired (setSettingsDeps)");
  return deps;
};

/**
 * An organization's part of a project's settings: its main stakeholder, whether the owner's page shows it, and
 * whether its spec is frozen (the org layer sets it, server/overseer-org-part.ts: this module imports nothing of orgs).
 * Each write goes through the route's own store write (the placement PATCH, the spec PATCH), as the operator.
 */
export interface PlacementDeps {
  /** The project's placement settings, or null: no organization places it. */
  read(projectId: string): Record<PlacementField, unknown> | null;
  /** Why `personId` can't be the main stakeholder, or null. */
  stakeholderRefusal(projectId: string, personId: string): string | null;
  /** A roster person's name, for the history in words, or null. */
  nameOf(personId: string): string | null;
  write(projectId: string, field: PlacementField, to: unknown): Promise<void>;
}
export const PLACEMENT_FIELDS = ["project.stakeholder", "project.ownerHidden", "project.frozen"] as const;
export type PlacementField = (typeof PLACEMENT_FIELDS)[number];
const isPlacementField = (f: string): f is PlacementField => (PLACEMENT_FIELDS as readonly string[]).includes(f);
let placementDeps: PlacementDeps | null = null;
export const setPlacementDeps = (d: PlacementDeps | null): void => void (placementDeps = d);
const placementOf = (projectId: string): Record<PlacementField, unknown> | null => {
  try {
    return placementDeps?.read(projectId) ?? null;
  } catch {
    return null;
  }
};

type Fields = Record<string, unknown>;

/** The overseer's settings as one flat record of fields ("powers.overseer.gather", "caps.createPerDay", "watch"…). Pure. */
export function flatten(s: ProjectOverseerSettings): Fields {
  const out: Fields = {};
  for (const k of ["watch", "model", "thinking", "codingModel", "codingThinking", "gatheringModel", "gatheringThinking", "gatheringAbilities", "watchGapMin", "soonLookSec", "holdMin", "extraSystemPrompt"] as const) out[k] = s[k] ?? null;
  for (const k of Object.keys(s.caps) as (keyof ProjectOverseerCaps)[]) out[`caps.${k}`] = s.caps[k];
  for (const p of POWERS) {
    out[`powers.overseer.${p}`] = s.powers.overseer[p];
    if (POWER_INFO[p].assistant) out[`powers.assistant.${p}`] = s.powers.assistant[p];
  }
  out.assistantModels = s.powers.assistantModels ?? null;
  out.memory = s.memory ?? null;
  return out;
}

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** The project's Claude login: a Create card's alone (§chat.create-mode/settings-cards), kept on this host. */
const LOGIN_FIELD = "claude-login";

const LABEL: Record<string, string> = {
  watch: "Watch",
  model: "Its model",
  thinking: "Its thinking",
  codingModel: "Coding sessions' model",
  codingThinking: "Coding sessions' thinking",
  gatheringModel: "Gathering sessions' model",
  gatheringThinking: "Gathering sessions' thinking",
  gatheringAbilities: "Gathering sessions' abilities",
  watchGapMin: "Looks at most every (minutes)",
  soonLookSec: "The soon look (seconds)",
  holdMin: "The hold (minutes)",
  extraSystemPrompt: "Extra instructions",
  assistantModels: "The Project Assistant's models",
  memory: "Its memory",
  resume: "The brake",
  "project.name": "The project's name",
  "project.stakeholder": "The main stakeholder",
  "project.ownerHidden": "Shown on the owner's page",
  "project.frozen": "Frozen spec",
  [COPIES_FIELD]: "Copy limit",
  [LOGIN_FIELD]: "Claude login",
};

export function fieldLabel(field: string): string {
  if (field.startsWith("caps.")) return PO_CAP_LABEL[field.slice(5) as keyof ProjectOverseerCaps] ?? field;
  const m = /^powers\.(overseer|assistant)\.(.+)$/.exec(field);
  if (m && isPowerId(m[2])) return `${m[1] === "assistant" ? POWER_INFO[m[2]].assistantLabel ?? POWER_INFO[m[2]].label : POWER_INFO[m[2]].label} (${m[1] === "assistant" ? "the Project Assistant from a client" : "the overseer on its own"})`;
  if (field.startsWith("file:")) return field.slice(5);
  if (isSkillsField(field)) return `Skill ${skillLabel(skillOfField(field))}`;
  if (isContextField(field)) return `Context file ${contextOfField(field)}`;
  return LABEL[field] ?? field;
}

/** A field's value in words. Pure. */
export function valueText(field: string, v: unknown): string {
  if (field.startsWith("powers.") || field === "watch") return v === true ? "On" : "Off";
  if (field.startsWith("caps.")) return v === null ? "Unlimited" : String(v);
  if (field === "soonLookSec") return v === null ? "Off" : `${v} s`;
  if (field === "holdMin") return v === 0 ? "no hold" : `${v} min`;
  if (field === "watchGapMin") return `${v} min`;
  if (field === "extraSystemPrompt") return typeof v === "string" && v.trim() ? `${v.trim().length} characters` : "none";
  if (field === "gatheringAbilities") return v === null ? "Automatic" : JSON.stringify(v);
  if (field === "assistantModels") return v === null ? "the organization's" : JSON.stringify(v);
  if (field === "memory") return v === null ? "on (as it starts)" : `${(v as { on: boolean }).on ? "on" : "off"}`;
  if (field.endsWith("Model") || field === "model") return v === null ? "the default" : namedModel(String(v));
  if (field.endsWith("Thinking") || field === "thinking") return v === null ? "the default" : String(v);
  if (field.startsWith("file:")) return v === null ? "absent" : String(v).slice(0, 10);
  if (field === "resume") return String(v);
  if (field === "project.frozen") return v === true ? "Frozen" : "Not frozen";
  if (field === COPIES_FIELD) return v === null || v === undefined ? "the project's file's value" : `${String(v)} at once`;
  if (field === "project.ownerHidden") return v === true ? "Hidden" : "Shown";
  if (isSkillsField(field) || isContextField(field)) return v === "approved" ? "Approved" : v === "disallowed" ? "Disallowed" : "Waiting (no decision yet)";
  if (field === "project.stakeholder") return typeof v === "string" && v ? (placementDeps?.nameOf(v) ?? v) : "None";
  return v === null || v === undefined ? "not set" : String(v);
}

/** Why a change of `field` from `from` to `to` is a grant (what it allows), or undefined: it narrows or is neutral. Pure. */
export function grantOf(field: string, from: unknown, to: unknown): string | undefined {
  const m = /^powers\.(overseer|assistant)\.(.+)$/.exec(field);
  if (m) return from !== true && to === true ? `lets ${m[1] === "assistant" ? "a client's message to the Project Assistant" : "the overseer on its own"} ${lower(fieldLabel(field).replace(/ \(.*\)$/, ""))}` : undefined;
  if (field.startsWith("caps.")) {
    const raised = to === null ? from !== null : typeof from === "number" && typeof to === "number" && to > from;
    return raised ? `raises the limit ${fieldLabel(field)} to ${valueText(field, to)}` : undefined;
  }
  if (field === "watch") return from !== true && to === true ? "lets the overseer look at the project on its own" : undefined;
  if (field === "watchGapMin") return typeof from === "number" && typeof to === "number" && to < from ? `lets it look on its own as often as every ${to} min` : undefined;
  if (field === "soonLookSec") return to !== null && (from === null || (typeof from === "number" && typeof to === "number" && to < from)) ? `starts a look ${to} s after something to see soon` : undefined;
  if (field === "holdMin") return typeof from === "number" && typeof to === "number" && to < from ? (to === 0 ? "lifts the hold: its acts go ahead at once" : `shortens the hold to ${to} min`) : undefined;
  if (field === "extraSystemPrompt") return !same(from, to) ? "changes what the overseer is told (its extra instructions)" : undefined;
  if (field === "gatheringAbilities") return !same(from, to) ? "changes what its gathering sessions can do" : undefined;
  if (field === "resume") return "lifts the brake, so its switches act again";
  if (field === "project.frozen") return from === true && to !== true ? "unfreezes the project's spec: its claims may be written outside the reconciler's promotion again" : undefined;
  if (field === "project.ownerHidden") return from === true && to !== true ? "shows the project on the organization owner's page again" : undefined;
  if (isSkillsField(field) || isContextField(field)) {
    const what = isSkillsField(field) ? `the skill ${skillLabel(skillOfField(field))}` : `the context file ${contextOfField(field)}`;
    if (from === "disallowed" && to !== "disallowed") return `lets the project's new chats use ${what} again`;
    return to === "approved" && from !== "approved" ? `approves ${what} for the project's new chats` : undefined;
  }
  return undefined;
}
const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

/** Each field `after` changes, in words, with its grant. Pure. */
export function keptChanges(before: Fields, after: Fields): KeptChange[] {
  const out: KeptChange[] = [];
  for (const field of Object.keys(after)) {
    const from = before[field] ?? null;
    const to = after[field] ?? null;
    if (same(from, to)) continue;
    const grant = grantOf(field, from, to);
    out.push({ field, label: fieldLabel(field), from, to, fromText: valueText(field, from), toText: valueText(field, to), ...(grant ? { grant } : {}) });
  }
  return out;
}

/** The PATCH body that sets exactly `changes` (each field to its `to`). */
export function patchOf(changes: Pick<KeptChange, "field" | "to">[]): ProjectOverseerPatch {
  const body: Record<string, any> = {};
  for (const { field, to } of changes) {
    const m = /^powers\.(overseer|assistant)\.(.+)$/.exec(field);
    if (m) ((body.powers ??= {})[m[1]!] ??= {})[m[2]!] = to;
    else if (field.startsWith("caps.")) (body.caps ??= {})[field.slice(5)] = to;
    else if (field === "resume") body.resume = true;
    else if (field === "assistantModels") body.assistantModels = to;
    else body[field] = to;
  }
  return body as ProjectOverseerPatch;
}

// ---- this machine's copy limit (§app.project-services/instances) ------------------------------------------

const isCopiesField = (f: string): boolean => f === COPIES_FIELD;
const isLoginField = (f: string): boolean => f === LOGIN_FIELD;
const isOwnField = (f: string): boolean => !isPlacementField(f) && !isCopiesField(f) && !isLoginField(f) && !isSkillsField(f) && !isContextField(f);
const loginWords = (v: unknown): string => (v === "none" ? "this computer's order" : v === "org" ? "same as its organization" : (loginOptions().find((o) => o.id === v)?.name ?? String(v)));

/** Which existing login a project's new chats start on. No login is added or signed in to here. */
function loginChange(projectId: string, to: unknown): KeptChange | null {
  const p = projectOf(projectId);
  if (to === "org" && p.space.kind === "standalone") refuse("Only a project an organization places can follow it.");
  if (to !== "org" && to !== "none" && !knownLogin(to)) refuse(`${UNKNOWN_LOGIN} Choose one of: ${loginOptions().map((o) => `${o.id} (${o.name})`).join(", ")}, org or none. Adding one or signing in stays on Settings → Accounts.`);
  const reserved = reservedLoginRefusal(to);
  if (reserved) refuse(reserved);
  const from = projectLoginView(projectId).setting;
  return from === to ? null : { field: LOGIN_FIELD, label: LABEL[LOGIN_FIELD]!, from, to, fromText: loginWords(from), toText: loginWords(to) };
}

/** The project's file's limit (its `slots` cap, or the default): what a null machine value means. */
const fileCopyLimit = (projectId: string): number => copyLimitOf(projectOf(projectId).root).cap;

/** Whether this machine's copy limit going from `from` to `to` (null: the file's) raises it: a grant, in words. */
function copiesGrant(projectId: string, from: unknown, to: unknown): string | undefined {
  const file = fileCopyLimit(projectId);
  const eff = (v: unknown) => (typeof v === "number" ? v : file);
  return eff(to) > eff(from) ? `raises the copy limit on this machine to ${eff(to)} running copies at once (from ${eff(from)})` : undefined;
}

/** The change of this machine's copy limit to `to`, in words with its grant, or null when it is already that. */
function copiesChange(projectId: string, to: number | null): KeptChange | null {
  const from = machineCopyLimit(projectOf(projectId).root);
  if (same(from, to)) return null;
  const grant = copiesGrant(projectId, from, to);
  // Null is the project's file's value: the card says what that is.
  const words = (v: number | null) => (v === null ? `${fileCopyLimit(projectId)} at once, the project's file's value` : valueText(COPIES_FIELD, v));
  return { field: COPIES_FIELD, label: fieldLabel(COPIES_FIELD), from, to, fromText: words(from), toText: words(to), ...(grant ? { grant } : {}) };
}

/**
 * Set this machine's copy limit for the project (null: back to the project's file's) and write its history
 * line. The Running Copies tab's Change (the route checks the request is the operator's own page) and the settings'
 * apply and undo come here. A value outside 1 to 16 is refused in words (400).
 */
export function setCopyLimit(projectId: string, to: unknown, by: SettingsBy, meta: { card?: string; revertOf?: string } = {}): SettingsHistoryRow[] {
  const why = copyLimitProblem(to);
  if (why) throw new OrgError(why, 400);
  const root = projectOf(projectId).root;
  const from = machineCopyLimit(root);
  if (same(from, to)) return [];
  setMachineCopyLimit(root, to as number | null);
  return appendHistory(projectId, [{ field: COPIES_FIELD, from, to: to ?? null, by, ...(meta.card ? { card: meta.card } : {}), ...(meta.revertOf ? { revertOf: meta.revertOf } : {}) }]);
}

// ---- the project's context files and skills (server/approvals.ts, server/projects/skills.ts) -------------

function isSkillsField(f: string): boolean {
  return f.startsWith(SKILL_FIELD_PREFIX) && f.length > SKILL_FIELD_PREFIX.length;
}
function skillOfField(f: string): string {
  return f.slice(SKILL_FIELD_PREFIX.length);
}
function isContextField(f: string): boolean {
  return f.startsWith(CONTEXT_FIELD_PREFIX) && f.length > CONTEXT_FIELD_PREFIX.length;
}
function contextOfField(f: string): string {
  return f.slice(CONTEXT_FIELD_PREFIX.length);
}
/** A skill's words from its key: its folder's name (`.agents/skills/pdf/SKILL.md` is pdf); a version 1 field is a name already. */
const skillLabel = (key: string): string => (key.endsWith("/SKILL.md") ? (key.slice(0, -"/SKILL.md".length).split("/").pop() ?? key) : key);
type SkillState = "approved" | "disallowed" | "waiting";
type ApprovalKind = "context" | "skills";
const fieldOfApproval = (kind: ApprovalKind, key: string) => `${kind === "skills" ? SKILL_FIELD_PREFIX : CONTEXT_FIELD_PREFIX}${key}`;
const approvalOfField = (f: string): { kind: ApprovalKind; key: string } | null => (isSkillsField(f) ? { kind: "skills", key: skillOfField(f) } : isContextField(f) ? { kind: "context", key: contextOfField(f) } : null);
const approvalStateNow = (projectId: string, kind: ApprovalKind, key: string): SkillState => {
  const d = folderDecisions(projectFolderKey(projectId));
  return d[kind][key]?.state ?? (kind === "skills" ? d.legacySkills?.[key] : undefined) ?? "waiting";
};

/** The change of one item's state to `to`, in words with its grant, or null when it is already that. */
function approvalChange(projectId: string, kind: ApprovalKind, key: string, to: SkillState): KeptChange | null {
  const field = fieldOfApproval(kind, key);
  const from = approvalStateNow(projectId, kind, key);
  if (from === to) return null;
  const grant = grantOf(field, from, to);
  return { field, label: fieldLabel(field), from, to, fromText: valueText(field, from), toText: valueText(field, to), ...(grant ? { grant } : {}) };
}

/**
 * Set context files' and skills' states for the project's new chats and write a history line for each that
 * changed: the cards' saves (PUT /api/projects/:pid/skills and …/context-files), the setup card's, and the
 * settings' apply and undo all come here. The list's own checks apply (an item no chat in the project could
 * load is a 404), then every chat of the project not yet started is rebuilt; a started chat keeps its list.
 * Who may make them is the caller's check.
 */
export async function setProjectApprovalStates(
  projectId: string,
  changes: { context?: Record<string, SkillState>; skills?: Record<string, SkillState> },
  by: SettingsBy,
  meta: { card?: string; revertOf?: string } = {},
  opts: import("./approvals").WriteOptions = {},
): Promise<{ skills: ProjectSkillsView; context: ContextFilesView; rows: SettingsHistoryRow[]; undo?: string }> {
  const { projectFolder, writeFolderApprovals } = await import("./approvals");
  const { contextViewOfScan, skillsViewOfScan } = await import("./projects/skills");
  const w = await writeFolderApprovals(projectFolder(projectId), { context: changes.context ?? {}, skills: changes.skills ?? {} }, {}, opts);
  // Recorded as soon as it is saved. A Re-approve (approved again over changed content) is no change of state.
  const rows = appendHistory(
    projectId,
    w.changed.flatMap((c) => (c.from === c.to ? [] : [{ field: fieldOfApproval(c.kind, c.key), from: c.from, to: c.to, by, ...(meta.card ? { card: meta.card } : {}), ...(meta.revertOf ? { revertOf: meta.revertOf } : {}) }])),
  );
  return { skills: skillsViewOfScan(w.scan), context: contextViewOfScan(w.scan), rows, ...(w.undo ? { undo: w.undo } : {}) };
}

/**
 * Undo the project's latest group save (server/approvals.ts undoFolderApprovals): each record it wrote that is
 * still as written goes back exactly as it was, with a history line for each state that changes. Who may is the
 * caller's check (undoPlan, changesNeedPage).
 */
export async function undoProjectApprovals(projectId: string, token: string, by: SettingsBy, judged?: import("./approvals").UndoPlan): Promise<{ skills: ProjectSkillsView; context: ContextFilesView; rows: SettingsHistoryRow[]; undone: number; kept: number }> {
  const { projectFolder, undoFolderApprovals, keptScanFor } = await import("./approvals");
  const { contextViewOfScan, skillsViewOfScan } = await import("./projects/skills");
  const folder = projectFolder(projectId);
  const u = await undoFolderApprovals(folder, token, judged);
  const rows = appendHistory(
    projectId,
    u.changed.flatMap((c) => (c.from === c.to ? [] : [{ field: fieldOfApproval(c.kind, c.key), from: c.from, to: c.to, by }])),
  );
  const scan = await keptScanFor(folder);
  return { skills: skillsViewOfScan(scan), context: contextViewOfScan(scan), rows, undone: u.undone, kept: u.kept };
}

/** The skills' part alone (al_1's callers). */
export async function setProjectSkillStates(projectId: string, changes: Record<string, SkillState>, by: SettingsBy, meta: { card?: string; revertOf?: string } = {}): Promise<{ view: ProjectSkillsView; rows: SettingsHistoryRow[] }> {
  const r = await setProjectApprovalStates(projectId, { skills: changes }, by, meta);
  return { view: r.skills, rows: r.rows };
}

// ---- history ----------------------------------------------------------------------------------------

export const historyFile = (projectId: string): string => join(projectOverseerPaths(projectId).dir, "settings-history.jsonl");

export function readHistory(projectId: string): SettingsHistoryRow[] {
  let text = "";
  try {
    text = readFileSync(historyFile(projectId), "utf8");
  } catch {
    return [];
  }
  const out: SettingsHistoryRow[] = [];
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    try {
      const r = JSON.parse(line) as SettingsHistoryRow;
      if (r && typeof r.id === "string" && typeof r.field === "string") out.push(r);
    } catch {
      // a torn line: skipped
    }
  }
  return out;
}

export function appendHistory(projectId: string, rows: Omit<SettingsHistoryRow, "id" | "at">[], at = new Date().toISOString()): SettingsHistoryRow[] {
  if (!rows.length) return [];
  const file = historyFile(projectId);
  mkdirSync(dirname(file), { recursive: true });
  const n = readHistory(projectId).length;
  const out = rows.map((r, i) => ({ id: `h${n + i + 1}`, at, ...r }));
  appendFileSync(file, out.map((r) => `${JSON.stringify(r)}\n`).join(""));
  return out;
}

/** The rows a change of the overseer's settings from `before` to `after` writes. */
export function recordKept(projectId: string, before: ProjectOverseerSettings, after: ProjectOverseerSettings, by: SettingsBy, meta: { card?: string; revertOf?: string; resumed?: boolean } = {}): SettingsHistoryRow[] {
  const changes = keptChanges(flatten(before), flatten(after));
  const rows = changes.map((c) => ({ field: c.field, from: c.from, to: c.to, by, ...(meta.card ? { card: meta.card } : {}), ...(meta.revertOf ? { revertOf: meta.revertOf } : {}) }));
  if (meta.resumed) rows.push({ field: "resume", from: "braked", to: "resumed", by, ...(meta.card ? { card: meta.card } : {}) });
  return appendHistory(projectId, rows);
}

// ---- the cards' store ---------------------------------------------------------------------------------

interface StoredFile {
  setting: SettingId;
  id?: string;
  rel: string;
  before: string | null;
  after: string | null;
  summary: string;
}

interface StoredGrant extends SettingsGrant {
  /** What its approval is pinned to (a profile's powers, a schedule's lines, the run-button fingerprint). */
  pin?: unknown;
}

interface Held {
  at: string;
  fingerprint: string;
  failed?: string;
}

interface StoredCard {
  id: string;
  n: number;
  state: "waiting" | "applied" | "dismissed";
  createdAt: string;
  why: string;
  by: SettingsBy;
  /** The Sova-kept changes it holds (field → to), as they read when it was made. */
  kept: KeptChange[];
  memory?: { on?: boolean; type?: string; size?: number };
  name?: string;
  /** The name as it read when the card was made: its before, after Apply too. */
  nameFrom?: string;
  files: StoredFile[];
  parent: string | null;
  commit: string | null;
  ref: string | null;
  grants: StoredGrant[];
  fingerprint: string;
  /**
   * The person's Apply, held while a branch checks (§app.project-overseer/settings): set only by that click, which the
   * route proved was the page's, for this fingerprint. Spent when the card settles; a failure stays here with why.
   */
  held?: Held;
  /** A merge queue card: what it saves, in Save's terms, the models kept on this computer, and its rows in words. */
  queue?: QueueCardPart;
  appliedNow?: SettingsHistoryRow[];
  appliedAt?: string;
  appliedCommit?: string;
  dismissedAt?: string;
  /** Applied, but what this says wasn't approved: the card must not read as approved. */
  stillNeeds?: string[];
}

interface QueueCardPart {
  changes: MergeSettingsChange;
  models?: { review?: ModelChoice | null; thread?: ModelChoice | null };
  rows: KeptChange[];
  /** Applied while a branch checks: the save waits with the queue. */
  waiting?: boolean;
  /** It failed when its turn came (the queue keeps it, not retried). */
  failed?: string;
  /** The branch Save commits to. */
  target?: string;
}

interface Store {
  version: 1;
  next: number;
  cards: StoredCard[];
  /** Land on the folder's uncommitted edits, held while a branch checks: for exactly the edits that click saw. */
  localHold?: Held;
}

export const MAX_WAITING = 10;
const KEEP_DONE = 20;

const storeFile = (projectId: string) => join(stateRoot(), "project-settings", `${projectId}.json`);

function readStore(projectId: string): Store {
  try {
    const raw = JSON.parse(readFileSync(storeFile(projectId), "utf8")) as Store;
    if (raw?.version === 1 && Array.isArray(raw.cards) && typeof raw.next === "number") return raw;
  } catch {
    // missing or unreadable: none
  }
  return { version: 1, next: 1, cards: [] };
}

function writeStore(projectId: string, s: Store): void {
  const waiting = s.cards.filter((c) => c.state === "waiting");
  const done = s.cards.filter((c) => c.state !== "waiting").slice(-KEEP_DONE);
  const file = storeFile(projectId);
  mkdirSync(dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, `${JSON.stringify({ ...s, cards: [...done, ...waiting].sort((a, b) => a.n - b.n) }, null, 2)}\n`);
  renameSync(tmp, file);
}

const fingerprintOf = (c: { kept: KeptChange[]; memory?: unknown; name?: string; files: { rel: string; after: string | null }[]; grants: SettingsGrant[]; queue?: QueueCardPart }): string =>
  createHash("sha256")
    .update(JSON.stringify({ kept: c.kept.map((k) => [k.field, k.to]), memory: c.memory ?? null, name: c.name ?? null, files: c.files.map((f) => [f.rel, f.after]), grants: c.grants.map((g) => [g.key, g.what]), ...(c.queue ? { queue: [c.queue.changes, c.queue.models ?? null] } : {}) }))
    .digest("hex")
    .slice(0, 32);

// ---- edits --------------------------------------------------------------------------------------------

export class SettingsRefusal extends Error {}

const refuse = (m: string): never => {
  throw new SettingsRefusal(m);
};

const FILE_MAX = 64 * 1024;
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/** The settings files' places, relative to the project root (local edits are looked for under these). */
export const SETTINGS_PLACES = [CONTRACT_FILE, OFFERS_FILE, ".sova/profiles", ...PROJECT_PLAYBOOK_DIRS.map((d) => d.split("\\").join("/")), PROJECT_CONFIG_DIR, PROJECT_MODES_DIR];

/** Whether `rel` is a settings file (a commit of Apply touches nothing else). */
export const isSettingsPath = (rel: string): boolean =>
  !rel.includes("..") && SETTINGS_PLACES.some((p) => rel === p || (rel.startsWith(`${p}/`) && p !== CONTRACT_FILE && p !== OFFERS_FILE));

/** The setting a settings file belongs to (local edits name it so). */
export function settingOfPath(rel: string): { setting: SettingId; id?: string } {
  if (rel === CONTRACT_FILE) return { setting: "services" };
  if (rel === OFFERS_FILE) return { setting: "offers" };
  let m = /^\.sova\/profiles\/([^/]+)\.json$/.exec(rel);
  if (m) return { setting: "profile", id: m[1]! };
  // A project's config for Sova's own chats (.sova/playbook-config/<id>/) reads as it did in .sova/playbooks/<id>/.
  m = /^\.sova\/(?:(?:marketing\/)?playbooks|playbook-config)\/([^/]+)\//.exec(rel);
  if (m) return { setting: "playbook", id: m[1]! };
  m = new RegExp(`^${PROJECT_MODES_DIR.replace(/[.]/g, "\\.")}/([^/]+)/`).exec(rel);
  if (m) return { setting: "mode", id: m[1]! };
  return { setting: "services" };
}

/** One edit as sova_settings propose takes it. */
export type SettingsEdit =
  | { setting: "overseer"; patch: Record<string, unknown> }
  | { setting: "memory"; on?: boolean; type?: string; size?: number }
  | { setting: "project"; name?: string; root?: unknown; archived?: unknown; stakeholder?: unknown; ownerHidden?: unknown; frozen?: unknown }
  | { setting: "profile"; id: string; profile: Record<string, unknown> | null }
  | { setting: "playbook"; id: string; text: string | null }
  | { setting: "mode"; id: string; text: string | null }
  | { setting: "offers"; file: Record<string, unknown> | null }
  | { setting: "services"; file: Record<string, unknown> | null }
  | { setting: "copies"; limit: number | null }
  | { setting: "skills"; skills: Record<string, unknown> }
  | { setting: "context-files"; files: Record<string, unknown> }
  | { setting: "merge-queue"; changes?: unknown; models?: unknown }
  | { setting: "claude-login"; login?: unknown };

const PATCH_REFUSED: Record<string, string> = {
  autonomy: "Levels are gone: set the powers (patch.powers) instead.",
  confirmKinds: "confirmKinds is gone: the hold is what waits now.",
  powersNoteSeen: "The one-time note is the operator's to dismiss on the page.",
  codingMode: "Projects have no coding mode: coding sessions start on this computer's default profile.",
};
const PATCH_KNOWN = new Set(["model", "thinking", "codingModel", "codingThinking", "gatheringModel", "gatheringThinking", "gatheringAbilities", "watchGapMin", "soonLookSec", "watch", "holdMin", "extraSystemPrompt", "powers", "resume", "assistantModels", "caps"]);

/** A file edit: its path, setting and new text (null: removed). Throws the parser's refusal. */
async function fileEdit(root: string, e: Exclude<SettingsEdit, { setting: "overseer" | "memory" | "project" | "copies" | "skills" | "context-files" | "merge-queue" | "claude-login" }>): Promise<{ rel: string; setting: SettingId; id?: string; text: string | null }> {
  const json = (v: Record<string, unknown>) => `${JSON.stringify(v, null, 2)}\n`;
  const sized = (t: string) => (Buffer.byteLength(t) > FILE_MAX ? refuse(`That file would be over ${FILE_MAX / 1024} KB.`) : t);
  switch (e.setting) {
    case "profile": {
      if (typeof e.id !== "string" || !/^[a-z0-9][a-z0-9-]{0,62}$/.test(e.id)) return refuse("A profile's id is lowercase letters, digits and dashes.");
      if (e.id === DEFAULT_PROFILE_ID) return refuse(`"${DEFAULT_PROFILE_ID}" is Default's id; Default can't be replaced.`);
      const rel = `.sova/profiles/${e.id}.json`;
      if (e.profile === null) return { rel, setting: "profile", id: e.id, text: null };
      if (!isObj(e.profile)) return refuse("profile must be the whole profile as a JSON object, or null to remove it.");
      const raw = { ...e.profile, id: e.profile.id ?? e.id };
      if (raw.id !== e.id) return refuse(`The profile's id is "${String(raw.id)}", but the edit names ${e.id}. They must match.`);
      const why = profileFileError(raw);
      if (why) return refuse(`Profile ${e.id}: ${why}`);
      return { rel, setting: "profile", id: e.id, text: sized(json(raw)) };
    }
    case "playbook": {
      if (typeof e.id !== "string" || !isPlaybookId(e.id)) return refuse("A playbook's id is lowercase letters, digits and dashes.");
      const found = await readProjectPlaybook(root, e.id);
      const rel = found ? relOf(root, join(found.info.dir, found.info.entry)) : `.sova/playbooks/${e.id}/PLAYBOOK.md`;
      if (e.text === null) return found ? { rel, setting: "playbook", id: e.id, text: null } : refuse(`The project has no playbook ${e.id}.`);
      if (typeof e.text !== "string" || !e.text.trim()) return refuse("text must be the whole PLAYBOOK.md, or null to remove it.");
      const { fields } = parseFrontmatter(e.text);
      const h = scheduleOf(fields);
      if (h?.error) return refuse(`Playbook ${e.id}'s schedule: ${h.error}.`);
      return { rel, setting: "playbook", id: e.id, text: sized(e.text.endsWith("\n") ? e.text : `${e.text}\n`) };
    }
    case "mode": {
      if (!isProjectModeId(e.id)) return refuse("A mode's id is lowercase letters, digits and hyphens, starting with a letter.");
      const rel = `${PROJECT_MODES_DIR}/${e.id}/${PROJECT_MODE_ENTRY}`;
      if (e.text === null) return { rel, setting: "mode", id: e.id, text: null };
      if (typeof e.text !== "string") return refuse("text must be the whole MODE.md, or null to remove it.");
      try {
        parseModeFile(e.text);
      } catch (err) {
        if (err instanceof ModeFileError) refuse(`Mode ${e.id}: ${err.message}`);
        throw err;
      }
      return { rel, setting: "mode", id: e.id, text: sized(e.text.endsWith("\n") ? e.text : `${e.text}\n`) };
    }
    case "offers": {
      if (e.file === null) return { rel: OFFERS_FILE, setting: "offers", text: null };
      if (!isObj(e.file)) return refuse("file must be the whole offers file as a JSON object, or null to remove it.");
      const text = sized(json(e.file));
      const parsed = parseOffersFile(text);
      if (parsed.state === "broken") return refuse(`The offers file: ${parsed.error}`);
      const bad = parsed.state === "ok" ? parsed.offers.find((o) => !o.ok) : undefined;
      if (bad && !bad.ok) return refuse(`The offer "${bad.name}": ${bad.error}`);
      return { rel: OFFERS_FILE, setting: "offers", text };
    }
    case "services": {
      if (e.file === null) return { rel: CONTRACT_FILE, setting: "services", text: null };
      if (!isObj(e.file)) return refuse("file must be the whole .sova/project.json as a JSON object, or null to remove it.");
      const text = sized(json(e.file));
      try {
        parseDefinition(text);
      } catch (err) {
        refuse(`The services file: ${err instanceof Error ? err.message : String(err)}`);
      }
      return { rel: CONTRACT_FILE, setting: "services", text };
    }
  }
}

/** A project file's `merge.scan` as it reads (absent, or a file that doesn't parse: names and secrets). */
function scanOfFile(text: string | null): string {
  try {
    const scan = (JSON.parse(text ?? "null") as { merge?: { scan?: unknown } } | null)?.merge?.scan;
    return typeof scan === "string" ? scan : "names-and-secrets";
  } catch {
    return "names-and-secrets";
  }
}

const relOf = (root: string, abs: string): string => abs.slice(root.length + (root.endsWith("/") ? 0 : 1)).split("\\").join("/");

// ---- grants of file changes ---------------------------------------------------------------------------

/** The grant a file change holds (what it allows, keyed like its approval), or null. */
export async function fileGrant(root: string, f: { setting: SettingId; id?: string; rel: string }, before: string | null, after: string | null): Promise<StoredGrant | null> {
  if (f.setting === "offers") return offersGrant(root, after);
  if (after === null) return null;
  if (f.setting === "services") return { key: `services:${root}`, setting: "services", what: "changes what runs on this computer (the project's services file)" };
  if (f.setting === "profile" && f.id) {
    let p: Profile | { error: string };
    try {
      p = parseProfile(JSON.parse(after));
    } catch {
      return null;
    }
    if ("error" in p) return null;
    const powers = powersToApprove(p);
    if (!powers) return null;
    const key = profileKey({ source: "project", id: f.id, project: root });
    if (approvalOf({ source: "project", key, ...powers }, readTrust()) === "approved") return null;
    return { key, setting: "profile", what: `the profile ${p.label} can ${powersText(powers)}`, pin: powers };
  }
  if (f.setting === "playbook" && f.id && /\/(PLAYBOOK|SKILL)\.md$/.test(f.rel)) {
    const h = scheduleOf(parseFrontmatter(after).fields);
    if (!h?.triggers) return null;
    const b = before === null ? null : scheduleOf(parseFrontmatter(before).fields);
    if (b && b.when === h.when && (b.tz ?? "") === (h.tz ?? "") && (b.profile ?? "") === (h.profile ?? "")) return null;
    return { key: `schedule:${root}#${f.id}`, setting: "schedule", what: `the playbook ${f.id} runs on its own: ${scheduleText(h.triggers)}${h.tz ? ` (${h.tz})` : ""} with the profile ${h.profile}`, pin: { when: h.when, tz: h.tz ?? null, profile: h.profile ?? null } };
  }
  if (f.setting === "mode" && f.id) {
    if (!f.rel.endsWith(`/${PROJECT_MODE_ENTRY}`)) return { key: `mode:${root}#${f.id}`, setting: "mode", what: `changes a program of the mode ${f.id}` };
    try {
      const m = parseModeFile(after);
      const parts = [m.tools.length ? `${m.tools.length} tool${m.tools.length === 1 ? "" : "s"}` : "", m.commands?.length ? `${m.commands.length} command${m.commands.length === 1 ? "" : "s"}` : "", m.hooks?.length ? `${m.hooks.length} hook${m.hooks.length === 1 ? "" : "s"} that run after turns` : ""].filter(Boolean);
      return parts.length ? { key: `mode:${root}#${f.id}`, setting: "mode", what: `the mode ${f.id} adds ${parts.join(", ")}` } : null;
    } catch {
      return null;
    }
  }
  return null;
}

/** An offers file change's grant: its run buttons, when they aren't approved as they are (§chat.offers/approval). */
function offersGrant(root: string, after: string | null): StoredGrant | null {
  if (after === null) return null;
  const parsed = parseOffersFile(after);
  const fp = runFingerprint(parsed);
  if (!fp || runsApproved(root, parsed)) return null;
  const runs = runButtonsOf(parsed);
  return { key: `offers:${root}`, setting: "offers", what: `run buttons: ${runs.map((r) => `${r.label} (${r.offer}) runs ${r.run}`).join("; ")}`, pin: fp };
}

/** A file change in words. */
function fileSummary(f: { setting: SettingId; id?: string; rel: string }, after: string | null, before: string | null): string {
  const what = f.setting === "profile" ? `Profile ${f.id}` : f.setting === "playbook" ? `Playbook ${f.id}` : f.setting === "mode" ? `Mode ${f.id}` : SETTINGS_REFERENCE[f.setting].label;
  return `${what}: ${after === null ? "removed" : before === null ? "added" : "changed"} (${f.rel})`;
}

// ---- views --------------------------------------------------------------------------------------------

/** What a held save waits for, in the Merge Queue tab's words. */
const waitWords = async (projectId: string): Promise<string> => `${settingsWaitingWords(await queueCardPort()?.heldByRelease?.(projectId).catch(() => undefined))}.`;

async function cardView(projectId: string, c: StoredCard, repo: Repo | null): Promise<SettingsCardView> {
  const project = projectOf(projectId);
  const files: FileChangeView[] = c.files.map((f) => ({ setting: f.setting, ...(f.id ? { id: f.id } : {}), path: f.rel, change: f.after === null ? "removed" : f.before === null ? "added" : "changed", summary: f.summary }));
  const diff = repo && c.commit ? await diffOf(repo, c.parent, c.commit).catch(() => "") : "";
  const extra: KeptChange[] = [
    ...(c.memory ? [{ field: "memory", label: fieldLabel("memory"), from: null, to: c.memory, fromText: "", toText: `${c.memory.on === false ? "off" : "on"}${c.memory.type ? `, ${c.memory.type}` : ""}${c.memory.size ? `, ${c.memory.size} bytes` : ""}` }] : []),
    ...(c.name ? [{ field: "project.name", label: fieldLabel("project.name"), from: c.nameFrom ?? project.name, to: c.name, fromText: c.nameFrom ?? project.name, toText: c.name }] : []),
  ];
  return {
    id: c.id,
    ...(c.held && c.state === "waiting" ? { saveWaits: true, ...(c.held.failed ? { saveFailed: c.held.failed } : {}) } : {}),
    ...(c.state === "waiting" && (c.held || c.queue?.waiting) ? { saveWords: await waitWords(projectId) } : {}),
    ...(c.queue ? { kind: "queue" as const, place: queuePlace(c.queue), ...(c.queue.waiting && c.state === "waiting" ? { saveWaits: true } : {}), ...(c.queue.failed && c.state === "waiting" ? { saveFailed: c.queue.failed } : {}) } : {}),
    state: c.state,
    title: titleOf(c),
    why: c.why,
    by: c.by,
    createdAt: c.createdAt,
    kept: [...c.kept, ...extra, ...(c.queue?.rows ?? [])],
    files,
    grants: c.grants.map(({ key, setting, what }) => ({ key, setting, what })),
    lands: c.files.length ? `${repo?.branch ?? "the branch"} in ${project.root}` : null,
    diff,
    fingerprint: c.fingerprint,
    ...(c.appliedNow?.length ? { appliedNow: c.appliedNow } : {}),
    ...(c.appliedAt ? { appliedAt: c.appliedAt } : {}),
    ...(c.appliedCommit ? { commit: c.appliedCommit } : {}),
    ...(c.stillNeeds?.length ? { stillNeeds: c.stillNeeds } : {}),
    ...(c.dismissedAt ? { dismissedAt: c.dismissedAt } : {}),
  };
}

const titleOf = (c: Pick<StoredCard, "kept" | "files" | "memory" | "name"> & { queue?: QueueCardPart }): string => {
  const parts = [...c.kept.map((k) => k.label), ...(c.memory ? ["Its memory"] : []), ...(c.name ? ["The project's name"] : []), ...(c.queue?.rows.map((k) => k.label) ?? []), ...c.files.map((f) => f.summary.split(":")[0]!)];
  const head = parts.slice(0, 3).join(", ");
  return parts.length > 3 ? `${head} and ${parts.length - 3} more` : head || "No change";
};

/** One card's view (the chat's card reads it live). */
export async function settingsCard(projectId: string, cardId: string): Promise<SettingsCardView | null> {
  if (cardId === "local") return localCard(projectId);
  await settleQueueCards(projectId);
  const c = readStore(projectId).cards.find((x) => x.id === cardId);
  if (!c) return null;
  return cardView(projectId, c, await repoOf(projectOf(projectId).root).catch(() => null));
}

// ---- local edits (a10) ----------------------------------------------------------------------------------

async function hashText(repo: Repo, text: string): Promise<string> {
  const r = await git(["hash-object", "--stdin"], repo.top, { input: text });
  return r.stdout.trim();
}

interface LocalFile extends StoredFile {
  text: string | null;
}

async function localFiles(root: string, repo: Repo): Promise<LocalFile[]> {
  const rels = (await dirtyPaths(repo, SETTINGS_PLACES)).filter(isSettingsPath);
  const out: LocalFile[] = [];
  for (const rel of rels) {
    const abs = join(root, rel);
    const text = existsSync(abs) ? readFileSync(abs, "utf8") : null;
    const before = await blobAt(repo, repo.head, rel);
    const after = text === null ? null : await hashText(repo, text);
    if (before === after) continue;
    const s = settingOfPath(rel);
    out.push({ ...s, rel, before, after, text, summary: fileSummary({ ...s, rel }, after, before) });
  }
  return out;
}

/** The uncommitted settings edits in the project folder as one card, or null when there are none (or no Git). */
export async function localCard(projectId: string): Promise<SettingsCardView | null> {
  const project = projectOf(projectId);
  const repo = await repoOf(project.root).catch(() => null);
  if (!repo) return null;
  const files = await localFiles(project.root, repo);
  if (!files.length) return null;
  const grants: StoredGrant[] = [];
  for (const f of files) {
    const beforeText = f.before ? await readBlob(repo, f.before).catch(() => null) : null;
    const g = await fileGrant(project.root, f, beforeText, f.text);
    if (g && !grants.some((x) => x.key === g.key)) grants.push(g);
  }
  const d = await worktreeDiff(repo, files.filter((f) => f.before).map((f) => f.rel));
  const untracked = files.filter((f) => !f.before && f.text !== null).map((f) => `--- /dev/null\n+++ b/${f.rel}\n${f.text!.split("\n").map((l) => `+${l}`).join("\n")}`);
  const diff = [d, ...untracked].join("\n").slice(0, 64 * 1024);
  const card = { kept: [], files, grants };
  return {
    id: "local",
    state: "waiting",
    title: "Uncommitted settings edits in the project folder",
    why: "These settings files were edited in the project folder and not committed.",
    by: { kind: "operator" },
    createdAt: new Date().toISOString(),
    kept: [],
    files: files.map((f) => ({ setting: f.setting, ...(f.id ? { id: f.id } : {}), path: f.rel, change: f.after === null ? "removed" : f.before === null ? "added" : "changed", summary: f.summary })),
    grants: grants.map(({ key, setting, what }) => ({ key, setting, what })),
    lands: `${repo.branch ?? "the branch"} in ${project.root}`,
    diff,
    fingerprint: fingerprintOf(card),
    ...(() => {
      const hold = readStore(projectId).localHold;
      return hold ? { saveWaits: true, ...(hold.failed ? { saveFailed: hold.failed } : {}) } : {};
    })(),
    ...(readStore(projectId).localHold ? { saveWords: await waitWords(projectId) } : {}),
  };
}

// ---- propose --------------------------------------------------------------------------------------------

export interface ProposeResult {
  card: SettingsCardView | null;
  appliedNow: SettingsHistoryRow[];
}

/**
 * sova_settings propose (§app.project-overseer/settings): every edit checked by its parser first (a refusal
 * writes nothing); in the operator's turn (`attended`) each Sova-kept change that is no grant applies at once;
 * the rest becomes one card, its file changes a commit on `refs/sova/settings/<pid>/<n>`.
 */
export async function proposeSettings(projectId: string, input: { edits: unknown; why?: unknown }, ctx: { attended: boolean; by: SettingsBy }): Promise<ProposeResult> {
  const project = projectOf(projectId);
  if (project.archived) refuse("The project is archived: unarchive it on the project page first.");
  const why = typeof input.why === "string" ? input.why.trim().slice(0, 500) : "";
  if (!why) refuse("Say why (why): one or two sentences for the operator.");
  if (!Array.isArray(input.edits) || input.edits.length === 0) refuse("edits must list at least one change.");
  const edits = input.edits as unknown[];
  if (edits.length > 20) refuse("At most 20 edits at once.");

  // Sova-kept: one merged patch, checked as PATCH checks it.
  const current = readPoSettings(projectOverseerPaths(projectId));
  let body: Record<string, any> = {};
  let memory: { on?: boolean; type?: string; size?: number } | undefined;
  let name: string | undefined;
  const placementTo: Partial<Record<PlacementField, unknown>> = {};
  let copiesTo: { to: number | null } | undefined;
  let queue: QueueCardPart | undefined;
  let loginTo: { to: string } | undefined;
  const skillsTo: Record<string, SkillState> = {};
  const contextTo: Record<string, SkillState> = {};
  const create = ctx.by.kind === "create";
  const fileEdits: { rel: string; setting: SettingId; id?: string; text: string | null }[] = [];
  for (const raw of edits) {
    if (!isObj(raw) || typeof raw.setting !== "string") refuse('Each edit is an object naming its setting: {setting: "overseer" | "memory" | "project" | "copies" | "skills" | "context-files" | "profile" | "playbook" | "mode" | "offers" | "services", …}.');
    // Credentials never pass through Create (§chat.create-mode/settings-cards), in any setting it can name.
    if (create && credentialProblem(raw)) refuse(credentialRefusal(editPlace((raw as { setting: string }).setting)));
    const e = raw as SettingsEdit;
    if (e.setting === "overseer") {
      if (!isObj(e.patch)) refuse("An overseer edit carries patch: the fields to change.");
      for (const k of Object.keys(e.patch)) {
        if (PATCH_REFUSED[k]) refuse(PATCH_REFUSED[k]!);
        if (!PATCH_KNOWN.has(k)) refuse(`Unknown overseer setting "${k}" (sova_settings reference overseer.<setting> lists them).`);
      }
      body = mergeBodies(body, e.patch);
    } else if (e.setting === "memory") {
      const m: { on?: boolean; type?: string; size?: number } = {};
      if (e.on !== undefined) typeof e.on === "boolean" ? (m.on = e.on) : refuse("memory on must be true or false.");
      if (e.type !== undefined) e.type === "uniichat" || e.type === "zoomable" ? (m.type = e.type) : refuse('memory type must be "uniichat" or "zoomable".');
      // A size is ignored: every chat's size, an overseer's too, is Settings → Memory's for its type (§chat.memory/overseer).
      if (!Object.keys(m).length) refuse("A memory edit names on or type (its size is Settings → Memory's, for every chat).");
      memory = { ...(memory ?? {}), ...m };
    } else if (e.setting === "project") {
      for (const k of Object.keys(e)) if (k !== "setting" && !(PROJECT_EDIT_KEYS as readonly string[]).includes(k)) refuse(`Unknown project setting "${k}" (sova_settings reference project.<setting> lists them).`);
      if (e.root !== undefined) refuse("Moving the project's folder is the operator's own, on the project page.");
      if (e.archived !== undefined) refuse("Archiving is the operator's own: Archive Project… on the project page, with its own confirm.");
      const asked = PLACEMENT_FIELDS.filter((f) => (e as Record<string, unknown>)[f.slice(8)] !== undefined);
      if (e.name === undefined && !asked.length) refuse("A project edit names what to change: name, stakeholder, ownerHidden or frozen.");
      if (e.name !== undefined) {
        if (typeof e.name !== "string" || !e.name.trim() || e.name.trim().length > 80) refuse("A project edit names the new name (1–80 characters).");
        name = e.name!.trim();
      }
      if (asked.length) {
        const now = placementOf(projectId);
        if (!now) refuse("Only an organization's project has a main stakeholder, an owner's page and a frozen spec: this project is standalone.");
        if (e.frozen !== undefined && typeof e.frozen !== "boolean") refuse("frozen must be true or false.");
        if (e.ownerHidden !== undefined && typeof e.ownerHidden !== "boolean") refuse("ownerHidden must be true or false.");
        if (e.stakeholder !== undefined && e.stakeholder !== null) {
          const why = typeof e.stakeholder === "string" ? placementDeps!.stakeholderRefusal(projectId, e.stakeholder) : "Only an active person on the roster can be a project's main stakeholder.";
          if (why) refuse(why);
        }
        for (const f of asked) placementTo[f] = (e as Record<string, unknown>)[f.slice(8)] ?? null;
      }
    } else if (e.setting === "copies") {
      for (const k of Object.keys(e)) if (k !== "setting" && !(COPIES_EDIT_KEYS as readonly string[]).includes(k)) refuse(`Unknown copies setting "${k}" (sova_settings reference copies lists them).`);
      if (!("limit" in e)) refuse("A copies edit names limit: 1 to 16, or null for the project's file's value.");
      const why = copyLimitProblem(e.limit);
      if (why) refuse(why);
      copiesTo = { to: e.limit };
    } else if (e.setting === "skills") {
      for (const k of Object.keys(e)) if (k !== "setting" && !(SKILLS_EDIT_KEYS as readonly string[]).includes(k)) refuse(`Unknown skills setting "${k}" (sova_settings reference skills lists them).`);
      const { parseSkillChanges } = await import("./projects/skills");
      let asked: Record<string, SkillState>;
      try {
        asked = parseSkillChanges({ skills: e.skills });
      } catch (err) {
        refuse('A skills edit names skills: {<skill key or name>: "approved" | "disallowed" | "waiting"}.');
        throw err;
      }
      Object.assign(skillsTo, asked);
    } else if (e.setting === "context-files") {
      for (const k of Object.keys(e)) if (k !== "setting" && !(CONTEXT_EDIT_KEYS as readonly string[]).includes(k)) refuse(`Unknown context-files setting "${k}" (sova_settings reference context-files lists them).`);
      const { parseContextChanges } = await import("./projects/skills");
      let asked: Record<string, SkillState>;
      try {
        asked = parseContextChanges({ files: e.files });
      } catch (err) {
        refuse('A context-files edit names files: {<context file key>: "approved" | "disallowed" | "waiting"}.');
        throw err;
      }
      Object.assign(contextTo, asked);
    } else if (["profile", "playbook", "mode", "offers", "services"].includes(e.setting)) {
      const f = await fileEdit(project.root, e as never);
      if (fileEdits.some((x) => x.rel === f.rel)) refuse(`Two edits change ${f.rel}: make it one.`);
      fileEdits.push(f);
    } else if (e.setting === "merge-queue") {
      // Only Create's card path; the project overseer's stays refused by name (§chat.create-mode/settings-cards).
      if (!create) refuse("The merge queue's settings aren't proposed here: the operator changes push, review and the checks' limits in Settings → Merge Queue; anything else changes in a branch that lands through the queue.");
      queue = await queuePart(projectId, e);
    } else if (e.setting === "claude-login") {
      if (!create) refuse(`Unknown setting "claude-login".`);
      if (typeof e.login !== "string") refuse('A claude-login edit names login: a login\'s id, "org" or "none".');
      loginTo = { to: e.login as string };
    } else refuse(`Unknown setting "${String((raw as { setting: unknown }).setting)}".`);
  }
  let next: ProjectOverseerSettings = current;
  try {
    next = mergePoPatch(current, body);
  } catch (err) {
    if (err instanceof OrgError) refuse(err.message);
    throw err;
  }
  const kept = keptChanges(flatten(current), flatten(next));
  const placementNow = placementOf(projectId);
  if (placementNow) kept.push(...keptChanges(placementNow, placementTo));
  if (copiesTo) {
    const c = copiesChange(projectId, copiesTo.to);
    if (c) kept.push(c);
  }
  if (loginTo) {
    const c = loginChange(projectId, loginTo.to);
    if (c) kept.push(c);
  }
  if (Object.keys(skillsTo).length || Object.keys(contextTo).length) {
    // The list's own check, made now so the overseer hears it before any card: an item no chat in the
    // project could load is refused (a scan that couldn't see every checkout refuses none), and a skill
    // named by name becomes its key. An approval is a grant, so it waits for the operator on a card. Read fresh, as
    // every save's scan is (server/folder-walk.ts).
    const { projectScan } = await import("./projects/skills");
    const { resolveChanges } = await import("./approvals");
    let resolved;
    try {
      resolved = resolveChanges(await projectScan(projectId, { fresh: true }), { context: contextTo, skills: skillsTo });
    } catch (err) {
      if (err instanceof OrgError) refuse(`${err.message} (sova_settings get lists them).`);
      throw err;
    }
    for (const kind of ["context", "skills"] as const) {
      for (const [key, to] of Object.entries(resolved[kind])) {
        const c = approvalChange(projectId, kind, key, to);
        if (c) kept.push(c);
      }
    }
  }
  if (body.resume === true) kept.push({ field: "resume", label: fieldLabel("resume"), from: "braked", to: "resumed", fromText: "on", toText: "lifted", grant: grantOf("resume", null, null)! });
  if (name === project.name) name = undefined;

  // A merge queue card is a Save and nothing else: what else it held couldn't wait with it.
  if (queue && (kept.length || memory || name || fileEdits.length)) refuse("A merge queue change goes on a card of its own: propose it alone.");

  // Files: blobs, then one commit on a Sova-owned ref, cut from the folder's HEAD.
  const repo = fileEdits.length ? await repoOf(project.root) : null;
  if (fileEdits.length && !repo) refuse("The project folder isn't a Git repository, so its settings files change by hand.");
  const files: StoredFile[] = [];
  const grants: StoredGrant[] = [];
  for (const f of fileEdits) {
    const before = await blobAt(repo!, repo!.head, f.rel);
    const after = f.text === null ? null : await writeBlob(repo!, f.text);
    if (before === after) continue;
    if (f.text === null && before === null) refuse(`${f.rel} isn't on the branch: nothing to remove.`);
    files.push({ setting: f.setting, ...(f.id ? { id: f.id } : {}), rel: f.rel, before, after, summary: fileSummary(f, after, before) });
    const beforeText = before ? await readBlob(repo!, before) : null;
    // The private names and secrets scan is the user's own, in Settings → Merge Queue: a card carrying the whole
    // project file never changes it (a branch that edits the file still may, with the user's Land).
    if (f.setting === "services" && scanOfFile(beforeText) !== scanOfFile(f.text)) refuse(SCAN_NOT_HERE);
    const g = await fileGrant(project.root, f, beforeText, f.text);
    if (g && !grants.some((x) => x.key === g.key)) grants.push(g);
  }

  // What applies at once: in the operator's turn, a Sova-kept change that is no grant.
  const atOnce = ctx.attended ? kept.filter((k) => !k.grant) : [];
  const onCard = kept.filter((k) => !atOnce.includes(k));
  const memoryNow = ctx.attended && memory ? memory : undefined;
  const nameNow = ctx.attended && name ? name : undefined;
  const cardMemory = memoryNow ? undefined : memory;
  const cardName = nameNow ? undefined : name;
  for (const k of onCard) if (k.grant) grants.unshift({ key: `overseer:${project.root}#${k.field}`, setting: settingOfField(k.field), what: k.grant });

  const store = readStore(projectId);
  if ((onCard.length || files.length || cardMemory || cardName || queue) && store.cards.filter((c) => c.state === "waiting").length >= MAX_WAITING)
    refuse(`${MAX_WAITING} settings cards already wait: withdraw one (sova_settings withdraw) or ask the operator to apply or dismiss them.`);

  const d = depsOrThrow();
  const appliedNow: SettingsHistoryRow[] = [];
  if (atOnce.length) appliedNow.push(...(await applyKept(projectId, atOnce, ctx.by)));
  if (memoryNow) appliedNow.push(...(await d.memory(projectId, memoryNow, ctx.by)));
  if (nameNow) appliedNow.push(...(await d.rename(projectId, nameNow, ctx.by)));

  if (!onCard.length && !files.length && !cardMemory && !cardName && !queue) return { card: null, appliedNow };

  const n = store.next;
  const id = `sc_${n}`;
  let commit: string | null = null;
  let ref: string | null = null;
  if (files.length && repo) {
    commit = await commitOnto(repo, repo.head, files.map((f) => ({ rel: f.rel, blob: f.after })), `Settings: ${titleOf({ kept: [], files, ...(cardMemory ? { memory: cardMemory } : {}), ...(cardName ? { name: cardName } : {}) })}\n\n${why}\n\nProposed by ${byWords(ctx.by)} as ${id}.`);
    ref = `refs/sova/settings/${projectId}/${n}`;
    await setRef(repo, ref, commit);
  }
  const card: StoredCard = {
    id,
    n,
    state: "waiting",
    createdAt: new Date().toISOString(),
    why,
    by: ctx.by,
    kept: onCard,
    ...(cardMemory ? { memory: cardMemory } : {}),
    ...(cardName ? { name: cardName, nameFrom: project.name } : {}),
    files,
    parent: repo?.head ?? null,
    commit,
    ref,
    grants,
    fingerprint: "",
    ...(queue ? { queue } : {}),
    ...(appliedNow.length ? { appliedNow } : {}),
  };
  card.fingerprint = fingerprintOf(card);
  store.cards.push(card);
  store.next = n + 1;
  writeStore(projectId, store);
  return { card: await cardView(projectId, card, repo), appliedNow };
}

/** A card's proposer in a commit's words. */
/** Where the person makes an edit's change themselves, in words. */
function editPlace(setting: string): string {
  const ref = (SETTINGS_REFERENCE as Record<string, ReferenceEntry | undefined>)[setting] ?? SETTINGS_REFERENCE[setting === "memory" ? "overseer.memory" : setting === "project" ? "project.name" : "overseer.watch"];
  return setting === "claude-login" ? "the project page's Claude login" : `${ref.changedAt}${ref.file ? ` (${ref.file})` : ""}`;
}

const byWords = (by: SettingsBy): string => (by.kind === "create" ? "a Create chat" : "the project overseer");

/** A merge queue card's rows, from what the queue uses now. Each change is one line, its label Save's own words. */
function queueRow(field: string, label: string, from: unknown, to: unknown, words: (v: unknown) => string): KeptChange {
  return { field, label, from, to, fromText: words(from), toText: words(to) };
}
const onOff = (v: unknown): string => (v === true ? "on" : v === false ? "off" : "not set");
const secs = (v: unknown): string => `${Math.round(Number(v) / 60)} min`;
/** A merge queue card's model row, in words. */
export const choiceText = (v: unknown): string => (v && typeof v === "object" ? namedModel(String((v as ModelChoice).model)) : "Same as new chats");

/** One `{setting: "merge-queue"}` edit, checked as Save checks it; First setup stays the person's own. */
async function queuePart(projectId: string, e: Extract<SettingsEdit, { setting: "merge-queue" }>): Promise<QueueCardPart> {
  const port = queueCardPort();
  const now = port ? await port.settings(projectId) : null;
  if (!now) return refuse("This project has no merge queue yet: setting it up is the person's own, on the Merge Queue tab.");
  let changes: MergeSettingsChange = {};
  try {
    if (e.changes !== undefined) changes = parseChange(e.changes);
  } catch (err) {
    if (err instanceof SettingsEditError) refuse(err.message);
    throw err;
  }
  if (changes.land !== undefined) refuse("How a branch lands, the target, check commands, the install step and the kits go by Land, not on a card.");
  const rows: KeptChange[] = [];
  if (changes.push !== undefined && changes.push !== now.landing.push) rows.push(queueRow("merge.push", "Push after landing", now.landing.push, changes.push, onOff));
  if (changes.review !== undefined && changes.review !== now.review.on) {
    if (changes.review && !now.review.canTurnOn) refuse("Review can't turn on: its kit's folder isn't on the target. The kit goes by Land.");
    rows.push(queueRow("merge.review", "Review", now.review.on, changes.review, onOff));
  }
  if (changes.reuse !== undefined && changes.reuse !== (now.reuse !== false)) rows.push(queueRow("merge.reuse", "Reuse passes from identical code", now.reuse !== false, changes.reuse, onOff));
  for (const [id, c] of Object.entries(changes.checks ?? {})) {
    const check = now.checks.list.find((x) => x.id === id);
    if (!check) refuse(`The queue has no check "${id}": ${now.checks.list.map((x) => x.id).join(", ") || "none declared"}.`);
    if (c.timeoutSec !== undefined && c.timeoutSec !== check!.timeoutSec) rows.push(queueRow(`merge.checks.${id}.timeoutSec`, `${check!.label}: time limit`, check!.timeoutSec, c.timeoutSec, secs));
    if (c.rerun !== undefined && c.rerun !== check!.rerun) rows.push(queueRow(`merge.checks.${id}.rerun`, `${check!.label}: rerun`, check!.rerun, c.rerun, onOff));
    if (c.optional !== undefined && c.optional !== check!.optional) rows.push(queueRow(`merge.checks.${id}.optional`, `${check!.label}: only when picked`, check!.optional, c.optional, onOff));
  }
  const models: NonNullable<QueueCardPart["models"]> = {};
  if (e.models !== undefined) {
    if (!isObj(e.models)) refuse("models is {review?: {model, thinking?} | null, thread?: …}.");
    const given = e.models as Record<string, unknown>;
    for (const k of Object.keys(given)) if (k !== "review" && k !== "thread") refuse(`models has no "${k}": review or thread.`);
    for (const role of ["review", "thread"] as const) {
      if (!(role in given)) continue;
      let pick: ModelChoice | null = null;
      try {
        pick = parseChoice(given[role], role);
      } catch (err) {
        refuse(err instanceof Error ? err.message : String(err));
      }
      const why = pick ? await port!.modelDenial(pick.model) : null;
      if (why && /turned off/.test(why)) refuse(why);
      models[role] = pick;
      const from = role === "review" ? now.review.model.picked : now.thread.model.picked;
      rows.push(queueRow(`merge.models.${role}`, role === "review" ? "Review's model" : "Merge thread's model", from, pick, choiceText));
    }
  }
  if (!rows.length) return refuse("Nothing changed: every edit is already as asked.");
  return { changes, ...(Object.keys(models).length ? { models } : {}), rows, target: now.landing.target };
}

/** Where a merge queue card lands, in words: the project's file on the target, and this computer for the models. */
function queuePlace(q: QueueCardPart): string {
  const inFile = Object.keys(q.changes).length > 0;
  const file = `${CONTRACT_FILE} on ${q.target ?? "the target"}`;
  return inFile && q.models ? `${file}, and this computer` : inFile ? file : "This computer";
}

/** Whether the queue's file values now read as this save asked. */
function queueSaved(now: MergeQueueSettings, c: MergeSettingsChange): boolean {
  if (c.push !== undefined && now.landing.push !== c.push) return false;
  if (c.review !== undefined && now.review.on !== c.review) return false;
  if (c.reuse !== undefined && (now.reuse !== false) !== c.reuse) return false;
  for (const [id, x] of Object.entries(c.checks ?? {})) {
    const check = now.checks.list.find((k) => k.id === id);
    if (!check) return false;
    if ((x.timeoutSec !== undefined && x.timeoutSec !== check.timeoutSec) || (x.rerun !== undefined && x.rerun !== check.rerun) || (x.optional !== undefined && x.optional !== check.optional)) return false;
  }
  return true;
}

/**
 * Settle the merge queue cards whose save was waiting: the queue has made it (applied), or the person cancelled it
 * (dismissed, wherever they did). A failed save stays, as the queue keeps it, saying why. Each read's first step.
 */
async function settleQueueCards(projectId: string): Promise<void> {
  await settleHeldCards(projectId);
  const store = readStore(projectId);
  const waiting = store.cards.filter((c) => c.state === "waiting" && c.queue?.waiting);
  if (!waiting.length) return;
  const now = await queueCardPort()?.settings(projectId).catch(() => null);
  if (!now) return;
  for (const c of waiting) {
    const part = c.queue!;
    if (now.pendingSave) {
      part.failed = now.pendingSave.failed;
      if (!part.failed) delete part.failed;
      continue;
    }
    delete part.failed;
    const at = new Date().toISOString();
    if (queueSaved(now, part.changes)) {
      c.state = "applied";
      c.appliedAt = at;
      if (part.models) await queueCardPort()?.models(projectId, part.models);
      appendHistory(projectId, part.rows.map((r) => ({ field: r.field, from: r.from, to: r.to, by: { ...c.by, via: "card" as const }, card: c.id })));
    } else {
      c.state = "dismissed";
      c.dismissedAt = at;
    }
  }
  writeStore(projectId, store);
}

const heldCards = (projectId: string): StoredCard[] => readStore(projectId).cards.filter((c) => c.state === "waiting" && c.held && !c.held.failed);

/** Mark a held card failed: it stays, saying why, until the person cancels it. Never retried. */
function holdFailed(projectId: string, cardId: string, why: string): void {
  const store = readStore(projectId);
  const held = cardId === "local" ? store.localHold : store.cards.find((x) => x.id === cardId)?.held;
  if (!held) return;
  held.failed = `${why} Nothing was saved.`;
  writeStore(projectId, store);
}

/** The folder's edits, held by a Land: landed only as that click saw them. Gone: nothing is left to land. */
async function landHeldLocal(projectId: string): Promise<void> {
  const hold = readStore(projectId).localHold;
  if (!hold || hold.failed) return;
  const view = await localCard(projectId);
  const clear = () => {
    const s = readStore(projectId);
    delete s.localHold;
    writeStore(projectId, s);
  };
  if (!view) return clear();
  if (view.fingerprint !== hold.fingerprint) return holdFailed(projectId, "local", "The folder's edits changed since you pressed Land.");
  try {
    await landLocal(projectId, view);
    clear();
  } catch (err) {
    holdFailed(projectId, "local", err instanceof Error ? err.message : String(err));
  }
}

/** Apply each held card, at a quiet point. Only what a click held, for what that click saw; each once. */
async function applyHeldCards(projectId: string): Promise<void> {
  await landHeldLocal(projectId);
  for (const c of heldCards(projectId)) {
    try {
      if (c.held!.fingerprint !== c.fingerprint) throw new OrgError(`${c.id} changed since you pressed Apply.`, 409);
      await applyNow(projectId, c);
    } catch (err) {
      holdFailed(projectId, c.id, err instanceof Error ? err.message : String(err));
    }
  }
}

/**
 * Held cards at a read (a restart lands here): applied if the queue is quiet, failing with a reason if nothing serves
 * the project any more, and otherwise left waiting. The queue's own quiet point does the same.
 */
async function settleHeldCards(projectId: string): Promise<void> {
  const held = heldCards(projectId);
  const local = readStore(projectId).localHold;
  const localWaits = !!local && !local.failed;
  const port = queueCardPort();
  if ((!held.length && !localWaits) || !port?.whenQuiet) return;
  const repo = await repoOf(projectOf(projectId).root).catch(() => null);
  const ran = repo?.branch ? await port.whenQuiet(projectId, repo.branch, () => applyHeldCards(projectId)) : null;
  if (ran === null) for (const id of [...held.map((c) => c.id), ...(localWaits ? ["local"] : [])]) holdFailed(projectId, id, "The merge queue no longer serves this project, so this wasn't applied.");
}

setQueueQuietWork(async (root) => {
  const project = listProjects({ icons: false }).find((p) => p.root === root);
  if (project) await applyHeldCards(project.id);
});

/** Apply Sova-kept changes: the overseer's own as one PATCH, then the placement's one by one; their history rows. */
async function applyKept(projectId: string, changes: Pick<KeptChange, "field" | "to">[], by: SettingsBy, meta: { card?: string; revertOf?: string } = {}): Promise<SettingsHistoryRow[]> {
  const own = changes.filter((k) => isOwnField(k.field));
  const rows: SettingsHistoryRow[] = own.length ? await depsOrThrow().patch(projectId, patchOf(own), by, meta) : [];
  for (const k of changes) if (isCopiesField(k.field)) rows.push(...setCopyLimit(projectId, k.to ?? null, by, meta));
  const skills = Object.fromEntries(changes.filter((k) => isSkillsField(k.field)).map((k) => [skillOfField(k.field), k.to as SkillState]));
  const context = Object.fromEntries(changes.filter((k) => isContextField(k.field)).map((k) => [contextOfField(k.field), k.to as SkillState]));
  if (Object.keys(skills).length || Object.keys(context).length) rows.push(...(await setProjectApprovalStates(projectId, { skills, context }, by, meta)).rows);
  for (const k of changes) {
    if (!isLoginField(k.field)) continue;
    const from = projectLoginView(projectId).setting;
    setProjectLogin(projectId, String(k.to));
    rows.push(...appendHistory(projectId, [{ field: k.field, from, to: k.to, by, ...(meta.card ? { card: meta.card } : {}), ...(meta.revertOf ? { revertOf: meta.revertOf } : {}) }]));
  }
  for (const k of changes) {
    if (!isPlacementField(k.field)) continue;
    const from = placementOf(projectId)?.[k.field] ?? null;
    if (same(from, k.to)) continue;
    if (!placementDeps) throw new OrgError("No organization places this project any more.", 409);
    await placementDeps.write(projectId, k.field, k.to);
    rows.push(...appendHistory(projectId, [{ field: k.field, from, to: k.to ?? null, by, ...(meta.card ? { card: meta.card } : {}), ...(meta.revertOf ? { revertOf: meta.revertOf } : {}) }]));
  }
  return rows;
}

const settingOfField = (field: string): SettingId =>
  isPlacementField(field) ? field : isCopiesField(field) ? "copies" : isSkillsField(field) ? "skills" : isContextField(field) ? "context-files" : field.startsWith("powers.") ? "overseer.powers" : field.startsWith("caps.") ? "overseer.limits" : field === "watch" ? "overseer.watch" : field === "holdMin" ? "overseer.hold" : field === "extraSystemPrompt" ? "overseer.extra" : field === "gatheringAbilities" ? "overseer.abilities" : field === "resume" ? "overseer.brake" : field === "watchGapMin" || field === "soonLookSec" ? "overseer.pace" : "overseer.models";

function mergeBodies(a: Record<string, any>, b: Record<string, any>): Record<string, any> {
  const out: Record<string, any> = { ...a };
  for (const [k, v] of Object.entries(b)) {
    if (k === "powers" && isObj(v)) out.powers = { overseer: { ...(out.powers?.overseer ?? {}), ...((v.overseer as object) ?? {}) }, assistant: { ...(out.powers?.assistant ?? {}), ...((v.assistant as object) ?? {}) } };
    else if (k === "caps" && isObj(v)) out.caps = { ...(out.caps ?? {}), ...v };
    else out[k] = v;
  }
  return out;
}

// ---- withdraw ---------------------------------------------------------------------------------------------

/** Withdraw a waiting card (the overseer's withdraw, the operator's Dismiss). `local` is Discard: the operator's only. */
export async function withdrawCard(projectId: string, cardId: string, opts: { operator: boolean; fingerprint?: unknown; chat?: string; cancelSave?: boolean }): Promise<void> {
  if (cardId === "local") {
    // Cancel Save leaves the edits in the folder: only Discard takes them away.
    if (opts.cancelSave) {
      if (!opts.operator) refuse("Cancel Save is the person's own, on the card.");
      const store = readStore(projectId);
      delete store.localHold;
      return writeStore(projectId, store);
    }
    if (readStore(projectId).localHold && !opts.operator) refuse("These edits are waiting with the queue.");
    if (!opts.operator) refuse("Discarding the folder's uncommitted edits is the operator's own, on the waiting card.");
    return discardLocal(projectId, opts.fingerprint);
  }
  const store = readStore(projectId);
  const c = store.cards.find((x) => x.id === cardId);
  if (!c) throw new OrgError(`No settings card ${cardId} in this project.`, 404);
  if (c.state !== "waiting") throw new OrgError(`${cardId} is already ${c.state}.`, 409);
  // A Create chat drops only what it prepared, and a save already with the queue is cancelled as a save.
  if (opts.chat !== undefined && c.by.chat !== opts.chat) refuse(`${cardId} isn't this chat's: only the person dismisses it.`);
  if (c.queue?.waiting || (c.held && !opts.operator)) throw new OrgError(`${cardId} is waiting with the queue: use Cancel Save on the card.`, 409);
  c.state = "dismissed";
  c.dismissedAt = new Date().toISOString();
  delete c.held;
  writeStore(projectId, store);
  if (c.ref) {
    const repo = await repoOf(projectOf(projectId).root).catch(() => null);
    if (repo) await deleteRef(repo, c.ref);
  }
}

async function discardLocal(projectId: string, fingerprint: unknown): Promise<void> {
  const project = projectOf(projectId);
  const view = await localCard(projectId);
  if (!view) throw new OrgError("The project folder has no uncommitted settings edits.", 404);
  if (fingerprint !== view.fingerprint) throw new OrgError("The folder's uncommitted edits changed since you looked: look at them again.", 409);
  const repo = (await repoOf(project.root))!;
  for (const f of await localFiles(project.root, repo)) {
    const abs = join(project.root, f.rel);
    if (f.before) {
      mkdirSync(dirname(abs), { recursive: true });
      writeFileSync(abs, await readBlob(repo, f.before));
      await git(["update-index", "--add", "--cacheinfo", `100644,${f.before},${repoPath(repo, f.rel)}`], repo.top);
    } else {
      rmSync(abs, { force: true });
      await git(["update-index", "--force-remove", "--", repoPath(repo, f.rel)], repo.top);
    }
  }
}

// ---- apply ---------------------------------------------------------------------------------------------

/** Apply a card (the operator's click, §app.project-overseer/settings), or `local`: Land the folder's uncommitted edits. */
export async function applyCard(projectId: string, cardId: string, fingerprint: unknown): Promise<{ card: SettingsCardView; approved: string[]; commit?: string }> {
  const project = projectOf(projectId);
  const root = project.root;
  const by: SettingsBy = { kind: "operator", via: "card" };
  if (cardId === "local") {
    const view = await localCard(projectId);
    if (!view) throw new OrgError("The project folder has no uncommitted settings edits.", 404);
    if (fingerprint !== view.fingerprint) throw new OrgError("The folder's uncommitted edits changed since you looked: look at them again.", 409);
    const held = readStore(projectId).localHold;
    if (held && !held.failed) throw new OrgError("These edits are already waiting with the queue.", 409);
    const repo = (await repoOf(root))!;
    let out: Awaited<ReturnType<typeof landLocal>> | undefined;
    const ran = repo.branch ? await queueCardPort()?.whenQuiet?.(projectId, repo.branch, async () => void (out = await landLocal(projectId, view))) : null;
    if (ran && out) return out;
    if (ran === false) {
      const after = readStore(projectId);
      after.localHold = { at: new Date().toISOString(), fingerprint: view.fingerprint };
      writeStore(projectId, after);
      return { card: { ...view, saveWaits: true }, approved: [] };
    }
    return landLocal(projectId, view);
  }

  const store = readStore(projectId);
  const c = store.cards.find((x) => x.id === cardId);
  if (!c) throw new OrgError(`No settings card ${cardId} in this project.`, 404);
  if (c.state !== "waiting") throw new OrgError(`${cardId} is already ${c.state}.`, 409);
  if (fingerprint !== c.fingerprint) throw new OrgError(`${cardId} changed since you looked: look at it again.`, 409);
  if (project.archived) throw new OrgError("The project is archived: unarchive it first.", 409);
  if (c.queue) return applyQueueCard(projectId, store, c);
  if (c.held) throw new OrgError(`${cardId} is already waiting with the queue.`, 409);
  if (c.files.length) {
    // A commit on the target never cuts into a run: the click holds, and the queue applies it when it finishes.
    const port = queueCardPort();
    const repo = await repoOf(root);
    if (port?.whenQuiet && repo?.branch) {
      await checkCard(projectId, c);
      await landRefusal(repo, c.files, {});
      let out: Awaited<ReturnType<typeof applyNow>> | undefined;
      const ran = await port.whenQuiet(projectId, repo.branch, async () => void (out = await applyNow(projectId, c)));
      if (ran && out) return out;
      if (ran === false) {
        const after = readStore(projectId);
        const mine = after.cards.find((x) => x.id === cardId)!;
        mine.held = { at: new Date().toISOString(), fingerprint: c.fingerprint };
        writeStore(projectId, after);
        return { card: await cardView(projectId, mine, repo), approved: [] };
      }
    }
  }
  return applyNow(projectId, c);
}

/** Land the folder's uncommitted edits as `view` showed them. */
async function landLocal(projectId: string, view: SettingsCardView): Promise<{ card: SettingsCardView; approved: string[]; commit?: string }> {
  const root = projectOf(projectId).root;
  const by: SettingsBy = { kind: "operator", via: "card" };
  const repo = (await repoOf(root))!;
  const files = await localFiles(root, repo);
  const grants: StoredGrant[] = [];
  for (const f of files) {
    const g = await fileGrant(root, f, f.before ? await readBlob(repo, f.before) : null, f.text);
    if (g && !grants.some((x) => x.key === g.key)) grants.push(g);
  }
  for (const f of files) if (f.text !== null) f.after = await writeBlob(repo, f.text);
  const commit = await landFiles(projectId, repo, files, `Settings: ${titleOf({ kept: [], files })}\n\nLanded from the project folder's uncommitted edits.`, { fromLocal: true });
  const { done: approved, missed } = await recordApprovals(root, grants);
  appendHistory(projectId, files.map((f) => ({ field: `file:${f.rel}`, from: f.before, to: f.after, by, commit, card: "local" })));
  return { card: { ...view, state: "applied", appliedAt: new Date().toISOString(), commit, ...(missed.length ? { stillNeeds: missed } : {}) }, approved, commit };
}

/** What a card would change now, or the refusal: the grant set must be the card's, and its files as the card knew them. */
async function checkCard(projectId: string, c: StoredCard): Promise<{ now: KeptChange[]; repo: Repo | null }> {
  const root = projectOf(projectId).root;
  const cardId = c.id;
  // The kept part as it reads now: the grant set must be the card's.
  const current = readPoSettings(projectOverseerPaths(projectId));
  const body = patchOf(c.kept.filter((k) => isOwnField(k.field)));
  let now: KeptChange[] = [];
  try {
    now = keptChanges(flatten(current), flatten(mergePoPatch(current, body)));
  } catch (err) {
    throw new OrgError(err instanceof Error ? err.message : String(err), 409);
  }
  const placed = c.kept.filter((k) => isPlacementField(k.field));
  if (placed.length) {
    const p = placementOf(projectId);
    if (!p) throw new OrgError("No organization places this project any more: dismiss the card.", 409);
    now.push(...keptChanges(p, Object.fromEntries(placed.map((k) => [k.field, k.to]))));
  }
  const copiesKept = c.kept.find((k) => isCopiesField(k.field));
  if (copiesKept) {
    const ch = copiesChange(projectId, (copiesKept.to as number | null) ?? null);
    if (ch) now.push(ch);
  }
  for (const k of c.kept) {
    const a = approvalOfField(k.field);
    const ch = a ? approvalChange(projectId, a.kind, a.key, k.to as SkillState) : null;
    if (ch) now.push(ch);
  }
  const loginKept = c.kept.find((k) => isLoginField(k.field));
  if (loginKept) {
    const ch = loginChange(projectId, loginKept.to);
    if (ch) now.push(ch);
  }
  if (c.kept.some((k) => k.field === "resume")) now.push({ ...c.kept.find((k) => k.field === "resume")! });
  const grantsNow = now.filter((k) => k.grant).map((k) => `${k.field}:${k.grant}`).sort().join("|");
  const grantsShown = c.kept.filter((k) => k.grant).map((k) => `${k.field}:${k.grant}`).sort().join("|");
  if (grantsNow !== grantsShown) throw new OrgError("The project's settings changed since the card was made, so it no longer grants what it showed. Dismiss it and ask for a new one.", 409);

  const repo = c.files.length ? await repoOf(root) : null;
  if (c.files.length) {
    if (!repo) throw new OrgError("The project folder isn't a Git repository any more.", 409);
    const fileGrants: string[] = [];
    for (const f of c.files) {
      const head = await blobAt(repo, repo.head, f.rel);
      if (head !== f.before) throw new OrgError(`${f.rel} changed on ${repo.branch ?? "the branch"} since ${cardId} was made: dismiss it and ask for a new card.`, 409);
      const g = await fileGrant(root, f, f.before ? await readBlob(repo, f.before) : null, f.after ? await readBlob(repo, f.after) : null);
      if (g && !fileGrants.includes(`${g.key}:${g.what}`)) fileGrants.push(`${g.key}:${g.what}`);
    }
    // Wider or narrower, what the person saw is what they approve (§app.project-overseer/settings).
    const shown = c.grants.filter((g) => !g.key.startsWith("overseer:")).map((g) => `${g.key}:${g.what}`).sort().join("|");
    if (fileGrants.sort().join("|") !== shown) throw new OrgError(`What ${cardId} would approve changed since it was made, so it no longer grants what it showed. Dismiss it and ask for a new one.`, 409);
  }
  return { now, repo };
}

/** Apply a checked card: the person's click, at once or at the queue's quiet point. */
async function applyNow(projectId: string, c: StoredCard): Promise<{ card: SettingsCardView; approved: string[]; commit?: string }> {
  const root = projectOf(projectId).root;
  const cardId = c.id;
  const { now, repo } = await checkCard(projectId, c);
  // Who changed it (§chat.create-mode/settings-cards): a Create card's rows name the chat, as their own kind.
  const cardBy: SettingsBy = c.by.kind === "create" ? { ...c.by, via: "card" } : { kind: "operator", via: "card" };
  let commit: string | undefined;
  if (c.files.length && repo) {
    commit = await landFiles(projectId, repo, c.files, `Settings: ${titleOf({ kept: [], files: c.files })}\n\n${c.why}\n\nApplied from ${c.by.kind === "create" ? "a Create chat's" : "the project overseer's"} ${cardId}.`, { prepared: c.parent === repo.head ? c.commit : null });
  }
  const d = depsOrThrow();
  const meta = { card: cardId };
  const rows: SettingsHistoryRow[] = [];
  if (now.length) rows.push(...(await applyKept(projectId, now, cardBy, meta)));
  if (c.memory) rows.push(...(await d.memory(projectId, c.memory, cardBy, meta)));
  if (c.name) rows.push(...(await d.rename(projectId, c.name, cardBy, meta)));
  const recorded = await recordApprovals(root, c.grants.filter((g) => !g.key.startsWith("overseer:")));
  const approved = [...c.grants.filter((g) => g.key.startsWith("overseer:")).map((g) => g.key), ...recorded.done];
  if (c.files.length) appendHistory(projectId, c.files.map((f) => ({ field: `file:${f.rel}`, from: f.before, to: f.after, by: cardBy, commit, card: cardId })));

  const after = readStore(projectId);
  const mine = after.cards.find((x) => x.id === cardId)!;
  mine.state = "applied";
  mine.appliedAt = new Date().toISOString();
  delete mine.held;
  if (recorded.missed.length) mine.stillNeeds = recorded.missed;
  if (commit) mine.appliedCommit = commit;
  writeStore(projectId, after);
  return { card: await cardView(projectId, mine, repo), approved, ...(commit ? { commit } : {}) };
}

/**
 * A merge queue card's Apply: the Settings tab's Save with its commit, refusals and waits (§app.merge-queue/settings-save).
 * A refusal leaves the card waiting. While a branch checks the save waits with the queue and so does the card, read
 * until the queue has made it (settleQueueCards). Models are kept on this computer: they apply with the save.
 */
async function applyQueueCard(projectId: string, store: Store, c: StoredCard): Promise<{ card: SettingsCardView; approved: string[]; commit?: string }> {
  const part = c.queue!;
  if (part.waiting) throw new OrgError(`${c.id} is already waiting with the queue.`, 409);
  const port = queueCardPort();
  if (!port) throw new OrgError("The merge queue isn't running here.", 409);
  const saving = Object.keys(part.changes).length > 0;
  const saved = saving ? await port.save(projectId, part.changes) : null;
  if (saved?.state === "waiting") {
    part.waiting = true;
    writeStore(projectId, store);
    return { card: await cardView(projectId, c, null), approved: [] };
  }
  if (part.models) await port.models(projectId, part.models);
  const commit = saved && "commit" in saved ? saved.commit : undefined;
  c.state = "applied";
  c.appliedAt = new Date().toISOString();
  if (commit) c.appliedCommit = commit;
  writeStore(projectId, store);
  appendHistory(projectId, part.rows.map((r) => ({ field: r.field, from: r.from, to: r.to, by: { ...c.by, via: "card" as const }, ...(commit ? { commit } : {}), card: c.id })));
  return { card: await cardView(projectId, c, null), approved: [], ...(commit ? { commit } : {}) };
}

/** Why these files can't land on the folder's branch now; a held Apply is told at once, as a plain one is. */
async function landRefusal(repo: Repo, files: StoredFile[], opts: { fromLocal?: boolean }): Promise<void> {
  const outside = files.find((f) => !isSettingsPath(f.rel));
  if (outside) throw new OrgError(`${outside.rel} isn't a settings file: Apply commits settings files only.`, 409);
  const busy = await busyWith(repo);
  if (busy) throw new OrgError(`The project folder is in the middle of a ${busy}: finish it first.`, 409);
  if (!repo.branch || !repo.head) throw new OrgError("The project folder isn't on a branch: check one out first.", 409);
  if (!opts.fromLocal) {
    const dirty = await dirtyPaths(repo, files.map((f) => f.rel));
    if (dirty.length) throw new OrgError(`${dirty[0]} has uncommitted edits in the project folder: land or discard them on the waiting card first.`, 409);
  }
}

/**
 * Land settings files on the project folder's branch as one commit: only settings files, never in the
 * middle of a merge or on a detached HEAD, never over uncommitted edits (unless they are what lands, `fromLocal`);
 * then the folder's files and index, so profiles, playbooks, modes and offers read them at once.
 */
async function landFiles(projectId: string, repo: Repo, files: StoredFile[], message: string, opts: { fromLocal?: boolean; prepared?: string | null }): Promise<string> {
  const root = projectOf(projectId).root;
  await landRefusal(repo, files, opts);
  const changes = files.map((f) => ({ rel: f.rel, blob: f.after }));
  try {
    const commit = opts.prepared ?? (await commitOnto(repo, repo.head!, changes, message));
    await advanceBranch(repo, repo.head!, commit, changes);
    for (const f of files) {
      const abs = join(root, f.rel);
      if (f.after === null) rmSync(abs, { force: true });
      else {
        mkdirSync(dirname(abs), { recursive: true });
        writeFileSync(abs, await readBlob(repo, f.after));
      }
    }
    // The index's stat data for the files just written.
    await git(["update-index", "-q", "--refresh"], repo.top);
    return commit;
  } catch (err) {
    if (err instanceof SettingsGitError) throw new OrgError(`The commit didn't land: ${err.message}`, 409);
    throw err;
  }
}

/** Record the approvals of exactly `grants`, from the files as they now are (profiles first: a schedule's approval needs its profile's). */
/**
 * Record exactly the card's grants. The commit has landed by now, so what can't be approved doesn't undo it: it goes
 * in `missed`, in words, and the card says so. Nothing counts as approved unless its approval was written.
 */
async function recordApprovals(root: string, grants: StoredGrant[]): Promise<{ done: string[]; missed: string[] }> {
  const done: string[] = [];
  const missed: string[] = [];
  const order = (g: StoredGrant) => (g.setting === "profile" ? 0 : g.setting === "schedule" ? 2 : 1);
  for (const g of [...grants].sort((a, b) => order(a) - order(b))) {
    const id = g.key.includes("#") ? g.key.slice(g.key.lastIndexOf("#") + 1) : "";
    if (g.setting === "profile") {
      const p = await findProfile({ source: "project", id }, root);
      if (!p) throw new OrgError(`The profile ${id} isn't in the project's files any more.`, 409);
      approveProfile(p, (g.pin as Pick<Profile, "grant" | "overseerMayStart">) ?? p);
      done.push(p.key);
    } else if (g.setting === "schedule") {
      const keeper = scheduleKeeper();
      const stillNeeds = `The schedule of ${id} still needs approving, in the Playbooks dialog.`;
      if (!keeper) {
        missed.push(stillNeeds);
        continue;
      }
      // Just committed, so the keeper's own discovery hasn't seen it yet.
      await keeper.discover([root], listProjectPlaybooks);
      const pin = (await keeper.list()).find((s) => s.root === root && s.playbook === id)?.pin;
      const shown = g.pin as { when: string; tz: string | null; profile: string | null } | undefined;
      const read = await readProjectPlaybook(root, id);
      const h = read ? scheduleOf(read.fields) : null;
      if (!h || !shown || h.when !== shown.when || (h.tz ?? null) !== shown.tz || (h.profile ?? null) !== shown.profile) throw new OrgError(`The playbook ${id}'s schedule isn't what the card showed any more.`, 409);
      if (!pin) {
        missed.push(stillNeeds);
        continue;
      }
      const r = await keeper.approve(root, { playbook: id }, pin);
      if (!r.ok) throw new OrgError(r.error, 409);
      done.push(g.key);
    } else if (g.setting === "mode") {
      const top = checkoutRootOf(root) ?? root;
      const snap = readProjectMode(join(top, PROJECT_MODES_DIR), id);
      if ("toolsHash" in snap && snap.toolsHash) {
        recordModeApproval(top, id, snap.toolsHash, "user");
        done.push(g.key);
      } else missed.push(`The mode ${id} still needs approving, in a chat's mode menu.`);
    } else if (g.setting === "offers") {
      if (g.pin === undefined) {
        missed.push("The project's run buttons still need approving, on the Offers list.");
        continue;
      }
      approveRuns(root, parseOffersFile(readText(join(root, OFFERS_FILE))), g.pin);
      done.push(g.key);
    } else done.push(g.key);
  }
  return { done, missed };
}

const readText = (file: string): string | null => {
  try {
    return readFileSync(file, "utf8");
  } catch {
    return null;
  }
};

// ---- undo ---------------------------------------------------------------------------------------------

/**
 * Undo a history row: a Sova-kept field back (409 when it changed since), or a file change as a new card.
 * A revert that is a grant (it widens) needs the operator's own page: `notPage` is why this request isn't (403).
 */
export async function undoRow(projectId: string, rowId: unknown, opts: { notPage: string | null }): Promise<{ undone?: SettingsHistoryRow[]; card?: SettingsCardView }> {
  const row = readHistory(projectId).find((r) => r.id === rowId);
  if (!row) throw new OrgError(`No settings history line ${String(rowId)}.`, 404);
  const by: SettingsBy = { kind: "operator", via: "undo" };
  const meta = { revertOf: row.id };
  if (row.field.startsWith("merge.")) throw new OrgError("Change it back in Settings → Merge Queue: a save there is its own commit.", 409);
  if (row.field.startsWith("file:")) {
    const rel = row.field.slice(5);
    const project = projectOf(projectId);
    const repo = await repoOf(project.root);
    if (!repo) throw new OrgError("The project folder isn't a Git repository any more.", 409);
    const head = await blobAt(repo, repo.head, rel);
    if (head !== row.to) throw new OrgError(`${rel} changed since: undo the newer change first.`, 409);
    const s = settingOfPath(rel);
    const text = row.from === null ? null : await readBlob(repo, String(row.from));
    const files: StoredFile[] = [{ ...s, rel, before: head, after: row.from === null ? null : String(row.from), summary: fileSummary({ ...s, rel }, row.from === null ? null : String(row.from), head) }];
    const grants: StoredGrant[] = [];
    const g = await fileGrant(project.root, { ...s, rel }, head ? await readBlob(repo, head) : null, text);
    if (g) grants.push(g);
    const store = readStore(projectId);
    if (store.cards.filter((c) => c.state === "waiting").length >= MAX_WAITING) throw new OrgError(`${MAX_WAITING} settings cards already wait: apply or dismiss one first.`, 409);
    const n = store.next;
    const id = `sc_${n}`;
    const commit = await commitOnto(repo, repo.head, files.map((f) => ({ rel: f.rel, blob: f.after })), `Settings: undo ${rel}\n\nPuts ${rel} back as it was before ${row.id}.`);
    const ref = `refs/sova/settings/${projectId}/${n}`;
    await setRef(repo, ref, commit);
    const card: StoredCard = { id, n, state: "waiting", createdAt: new Date().toISOString(), why: `Undo ${row.id}: put ${rel} back as it was.`, by, kept: [], files, parent: repo.head, commit, ref, grants, fingerprint: "" };
    card.fingerprint = fingerprintOf(card);
    store.cards.push(card);
    store.next = n + 1;
    writeStore(projectId, store);
    return { card: await cardView(projectId, card, repo) };
  }
  if (row.field === "resume") throw new OrgError("Resume can't be undone: turn the powers you don't want Off instead.", 409);
  const d = depsOrThrow();
  if (row.field === "project.name") {
    const nowName = projectOf(projectId).name;
    if (nowName !== row.to) throw new OrgError("The project's name changed since: undo the newer change first.", 409);
    return { undone: await d.rename(projectId, String(row.from), by, meta) };
  }
  if (isCopiesField(row.field)) {
    const nowVal = machineCopyLimit(projectOf(projectId).root);
    if (!same(nowVal, row.to)) throw new OrgError(`${fieldLabel(row.field)} changed since: undo the newer change first.`, 409);
    if (opts.notPage && copiesGrant(projectId, row.to, row.from)) throw new OrgError(opts.notPage, 403);
    return { undone: setCopyLimit(projectId, row.from ?? null, by, meta) };
  }
  const approval = approvalOfField(row.field);
  if (approval) {
    if (approvalStateNow(projectId, approval.kind, approval.key) !== row.to) throw new OrgError(`${fieldLabel(row.field)} changed since: undo the newer change first.`, 409);
    if (opts.notPage && grantOf(row.field, row.to, row.from)) throw new OrgError(opts.notPage, 403);
    return { undone: (await setProjectApprovalStates(projectId, { [approval.kind]: { [approval.key]: row.from as SkillState } }, by, meta)).rows };
  }
  if (isPlacementField(row.field)) {
    const p = placementOf(projectId);
    if (!p) throw new OrgError("No organization places this project any more.", 409);
    if (!same(p[row.field], row.to)) throw new OrgError(`${fieldLabel(row.field)} changed since: undo the newer change first.`, 409);
    if (opts.notPage && grantOf(row.field, row.to, row.from)) throw new OrgError(opts.notPage, 403);
    if (row.field === "project.stakeholder" && typeof row.from === "string") {
      const why = placementDeps!.stakeholderRefusal(projectId, row.from);
      if (why) throw new OrgError(why, 409);
    }
    return { undone: await applyKept(projectId, [{ field: row.field, to: row.from }], by, meta) };
  }
  const nowVal = flatten(readPoSettings(projectOverseerPaths(projectId)))[row.field];
  if (!same(nowVal, row.to)) throw new OrgError(`${fieldLabel(row.field)} changed since: undo the newer change first.`, 409);
  if (opts.notPage && grantOf(row.field, row.to, row.from)) throw new OrgError(opts.notPage, 403);
  if (row.field === "memory") {
    const m = row.from as { on?: boolean; type?: string; size?: number } | null;
    return { undone: await d.memory(projectId, m ?? { on: true }, by, meta) };
  }
  return { undone: await d.patch(projectId, patchOf([{ field: row.field, to: row.from }]), by, meta) };
}

// ---- the listing ----------------------------------------------------------------------------------------

/** Every setting of the project with its state and where it is changed (the Settings tab's All Settings; sova_settings get). */
export async function settingsInfo(projectId: string): Promise<ProjectSettingsInfo> {
  await settleQueueCards(projectId);
  const project = projectOf(projectId);
  const root = project.root;
  const s = readPoSettings(projectOverseerPaths(projectId));
  const tab = `#/projects/${projectId}/settings`;
  const rows: SettingsRow[] = [];
  const ANCHOR: Record<string, string> = { overseer: "project-settings-overseer", powers: "project-settings-powers", sessions: "project-settings-sessions", extra: "project-extra-label", limits: "project-limits-legend", offers: "project-offers" };
  const sova = (setting: SettingId, state: string, anchor: string, detail?: string) =>
    rows.push({ setting, label: SETTINGS_REFERENCE[setting].label, state, where: "sova", href: tab, ...(ANCHOR[anchor] ? { anchor: ANCHOR[anchor] } : {}), hrefLabel: SETTINGS_REFERENCE[setting].changedAt, ...(detail ? { detail } : {}) });
  const count = (col: PowerColumn) => POWERS.filter((p) => s.powers[col][p]).length;
  sova("overseer.watch", s.watch ? "On" : "Off", "overseer");
  sova("overseer.powers", `${count("overseer")} of ${POWERS.length} on for the overseer on its own`, "powers", `${count("assistant")} on for the Project Assistant`);
  const modelOr = (model: string | null, none: string) => (model ? namedModel(model) : none);
  sova("overseer.models", modelOr(s.model, "the default model"), "sessions", `coding: ${modelOr(s.codingModel, "its own")} · gathering: ${modelOr(s.gatheringModel, "its own")}`);
  sova("overseer.abilities", s.gatheringAbilities ? "Set" : "Automatic", "sessions");
  sova("overseer.extra", s.extraSystemPrompt.trim() ? `Set (${s.extraSystemPrompt.trim().length} characters)` : "Not set", "extra");
  sova("overseer.limits", "As set", "limits", `coding sessions: ${s.caps.createPerTurn ?? "no limit"} per message, ${s.caps.createPerDay ?? "no limit"} a day`);
  sova("overseer.pace", `Every ${s.watchGapMin} min`, "limits", s.soonLookSec === null ? "soon look off" : `soon look after ${s.soonLookSec} s`);
  sova("overseer.hold", s.holdMin === 0 ? "No hold" : `${s.holdMin} min`, "limits");
  sova("overseer.memory", s.memory ? (s.memory.on ? "On" : "Off") : "On", "overseer");
  sova("project.name", project.name, "head");
  const placement = placementOf(projectId);
  if (placement) {
    sova("project.stakeholder", valueText("project.stakeholder", placement["project.stakeholder"]), "head");
    sova("project.ownerHidden", valueText("project.ownerHidden", placement["project.ownerHidden"]), "head");
    sova("project.frozen", valueText("project.frozen", placement["project.frozen"]), "head");
  }
  sova("project.archive", project.archived ? "Archived" : "Not archived", "head");
  {
    const machine = machineCopyLimit(root);
    const limit = copyLimitOf(root, { machine });
    rows.push({ setting: "copies", label: SETTINGS_REFERENCE.copies.label, state: `${limit.cap} at once`, where: "sova", href: `#/projects/${projectId}/running-copies`, hrefLabel: "the Running Copies tab", detail: machine !== null ? "set on this machine" : "from the project's file" });
  }

  // Context files and skills: the project's list for new chats, kept on this computer (server/approvals.ts),
  // and the Sova-wide setting they follow, read-only here.
  try {
    const { projectScan, contextViewOfScan, skillsViewOfScan, skillsRowState } = await import("./projects/skills");
    const { askingFirst } = await import("./context-approval-setting");
    const asking = askingFirst();
    const scan = await projectScan(projectId);
    const ctx = contextViewOfScan(scan);
    const view = skillsViewOfScan(scan);
    rows.push({ setting: "context-approval", label: SETTINGS_REFERENCE["context-approval"].label, state: asking ? "New ones start off (Sova-wide)" : "New ones start on (Sova-wide)", where: "sova", href: "#/settings/general", hrefLabel: "Settings → General", detail: "kept on this computer" });
    rows.push({ setting: "context-files", label: SETTINGS_REFERENCE["context-files"].label, state: skillsRowState(ctx.counts, asking), where: "sova", href: tab, anchor: "project-context", hrefLabel: "Show Context Files", detail: "kept on this computer; new chats start with these" });
    rows.push({ setting: "skills", label: SETTINGS_REFERENCE.skills.label, state: skillsRowState(view.counts, asking), where: "sova", href: tab, anchor: "project-skills", hrefLabel: "Show Skills", detail: "kept on this computer; new chats start with these" });
  } catch {
    // unreadable: none listed
  }

  const file = (setting: SettingId, state: string, href: string, hrefLabel: string, extra: Partial<SettingsRow> = {}) =>
    rows.push({ setting, label: SETTINGS_REFERENCE[setting].label, state, where: "file", href, hrefLabel, ...extra });
  // Services, and whether the project file reads at all (the merge queue row below says Broken for the same file).
  const svc = readText(join(root, CONTRACT_FILE));
  let def: ReturnType<typeof parseDefinition> | null = null;
  let defProblem: string | null = null;
  if (svc !== null) {
    try {
      def = parseDefinition(svc);
    } catch (err) {
      defProblem = err instanceof Error ? err.message : String(err);
    }
  }
  if (svc === null) file("services", "Not set", `#/projects/${projectId}/running-copies`, "the Running Copies tab", { detail: CONTRACT_FILE });
  else if (def === null) file("services", "Broken", `#/projects/${projectId}/running-copies`, "the Running Copies tab", { detail: defProblem ?? CONTRACT_FILE });
  else {
    const names = def.services.map((x) => x.name);
    file("services", `${names.length} service${names.length === 1 ? "" : "s"}`, `#/projects/${projectId}/running-copies`, "the Running Copies tab", { detail: names.join(", ") || CONTRACT_FILE });
  }
  // The merge queue (its settings live in Settings → Merge Queue): its values come from their read point.
  {
    const href = `#/settings/merge-queue/${projectId}`;
    const where = "Settings → Merge Queue";
    let state = "Not set up";
    let detail: string | undefined;
    if (svc !== null) {
      if (def === null) {
        state = "Broken";
        detail = CONTRACT_FILE;
      } else {
        const { "merge-queue.checks": checksSetting, "merge-queue.review": reviewSetting, "merge-queue.push": push } = mergeDefInForce(root, undefined, svc);
        const checks = checksSetting.stored === "none" ? "no automated tests" : Array.isArray(checksSetting.stored) ? `${checksSetting.stored.length} check${checksSetting.stored.length === 1 ? "" : "s"}` : null;
        const review = reviewSetting.value;
        if (checks || review || push.stored !== undefined) {
          state = [checks ?? "checks from the test command", review ? "review on" : "review off", push.value === false ? "doesn't push" : "pushes to origin"].join(" · ");
          detail = "as the project folder has it; the queue uses the target's";
        }
      }
    }
    file("merge-queue", state, href, where, detail ? { detail } : {});
  }
  // Profiles.
  try {
    const src = await profileSources(root);
    for (const p of src.project.profiles)
      file("profile", p.approval === "needed" ? "Needs approval" : p.approval === "approved" ? "Approved" : "No approval needed", "#/settings/profiles", "Settings → Profiles", { name: p.id, detail: p.label });
    for (const pr of src.problems.filter((x) => x.source === "project")) file("profile", "Broken", "#/settings/profiles", "Settings → Profiles", { name: pr.file.split("/").pop()?.replace(/\.json$/, ""), detail: pr.error });
  } catch {
    // unreadable: none listed
  }
  // Playbooks and schedules.
  try {
    const schedules = (await scheduleKeeper()?.list().catch(() => [])) ?? [];
    for (const pb of await listProjectPlaybooks(root)) {
      file("playbook", "Set", tab, "the Playbooks dialog, in a chat of the project", { name: pb.id, detail: pb.title });
      if (pb.schedule) {
        const known = schedules.find((x) => x.root === root && x.playbook === pb.id);
        const st = known?.state ?? pb.schedule.state;
        const words: Record<string, string> = { "needs-approval": "Needs approval", active: "Approved", paused: "Paused", invalid: "Broken", "not-project": "Not run" };
        file("schedule", words[st] ?? st, tab, "the Playbooks dialog, in a chat of the project", { name: pb.id, detail: [pb.schedule.text ?? pb.schedule.when, known?.reason ?? pb.schedule.reason].filter(Boolean).join(" · ") });
      }
    }
  } catch {
    // unreadable: none listed
  }
  // Modes.
  try {
    const listing = discoverProjectModes(root);
    for (const m of listing.modes) {
      const needs = m.toolsHash !== "" && !(listing.root && modeApproved(listing.root, m.id, m.toolsHash));
      file("mode", m.toolsHash === "" ? "No approval needed" : needs ? "Needs approval" : "Approved", tab, "the mode menu, in a chat of the project", { name: m.id, detail: m.description });
    }
    for (const pr of listing.problems) file("mode", "Broken", tab, "the mode menu, in a chat of the project", { name: pr.id, detail: pr.error });
  } catch {
    // unreadable: none listed
  }
  // Offers.
  const offers = parseOffersFile(readText(join(root, OFFERS_FILE)));
  if (offers.state === "missing") file("offers", "Not set", tab, "the Offers list", { anchor: "project-offers", detail: OFFERS_FILE });
  else if (offers.state === "broken") file("offers", "Broken", tab, "the Offers list", { anchor: "project-offers", detail: offers.error });
  else {
    const runs = runButtonsOf(offers).length;
    file("offers", `${offers.offers.length} offer${offers.offers.length === 1 ? "" : "s"}`, tab, "the Offers list", {
      anchor: "project-offers",
      detail: runs ? (runsApproved(root, offers) ? "run buttons approved" : "run buttons need approval") : "send buttons only",
    });
  }

  const repo = await repoOf(root).catch(() => null);
  const store = readStore(projectId);
  const cards: SettingsCardView[] = [];
  for (const c of store.cards.filter((x) => x.state === "waiting")) cards.push(await cardView(projectId, c, repo));
  const recent: SettingsCardView[] = [];
  for (const c of store.cards.filter((x) => x.state !== "waiting").slice(-5)) recent.push(await cardView(projectId, c, repo));
  return { rows, cards, local: repo ? await localCard(projectId).catch(() => null) : null, git: !!repo, recent };
}
