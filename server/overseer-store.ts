import { appendFileSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { readJsonByStamp } from "./stamp-memo";
import { dirname, join } from "node:path";
import type {
  OverseerAction,
  OverseerCaps,
  OverseerProactivity,
  OverseerQuickAction,
  OverseerSettings,
  OverseerState,
  WorkerChoice,
} from "../shared/protocol";
import { parseChoice } from "../pi-config/extensions/mode/delegate.ts";
import { canonicalClaudeId, latestClaude, resolveClaude } from "../pi-config/extensions/claude-code/catalog.ts";
import { type Redactor, serverRedactor } from "./overseer-redact";
import { stateRoot } from "./state-root";
import { sessionsChanged } from "./list-generation";
import { check, problemOf } from "../shared/form-rules";
import { CAP_KEYS, CAP_RULES, DEFAULT_CAPS, DEFAULT_PAIR_NOTES, DEFAULT_QUICK_ACTIONS, defaultExplorer, EXTRA_PROMPT_RULE, NOTES_MAX, PAIR_NOTES_RULE, QA_RULES, qaLabel, QUICK_ACTIONS_MAX, TOO_MANY_QUICK_ACTIONS } from "../shared/overseer-limits";
import { inForce } from "../shared/settings/in-force";
import type { InForceOf } from "../shared/settings-kit/read-point";
import { OVERSEER } from "../shared/settings/overseer";

/**
 * The Overseer's Sova-owned files under the state root. Same store rules as web-sessions.ts:
 * atomic tmp+rename, re-read before every write, tolerant on read. Settings and state are split
 * on purpose, so a Settings save and a /clear never race on one file. Every path is read per call
 * (PI_CODING_AGENT_DIR is what the tests move), and every function takes its file as an optional
 * last argument for the same reason.
 */
export const overseerDir = () => join(stateRoot(), "overseer");
export const overseerSettingsFile = () => join(stateRoot(), "overseer.json");
export const overseerStateFile = () => join(stateRoot(), "overseer-state.json");
export const overseerNotesFile = () => join(stateRoot(), "overseer-notes.md");
export const overseerActionsFile = () => join(stateRoot(), "overseer-actions.jsonl");
/** The per-turn cap counters (server/overseer-tools.ts TurnLimits), so a restart keeps them. */
export const overseerTurnFile = () => join(stateRoot(), "overseer-turn.json");

/** How many previous Overseer files are kept (hidden, openable read-only). Older ones are deleted. */
export const HISTORY_MAX = 20;
// The limits a save checks are the form's (shared/overseer-limits.ts), refused in its words.
export { CAP_MAX, DEFAULT_CAPS, DEFAULT_PAIR_NOTES, DEFAULT_QUICK_ACTIONS, defaultExplorer, EXTRA_PROMPT_MAX, NOTES_MAX, QUICK_ACTIONS_MAX } from "../shared/overseer-limits";

const THINKING_LEVELS = ["off", "minimal", "low", "medium", "high", "xhigh", "max"];
const PROACTIVITY: readonly OverseerProactivity[] = ["off", "badge", "brief"];

/** Claude Opus 5 by any spelling (its catalog id, a 1M variant, a pi ref), never Opus 5.5 (`claude-opus-5-5`). */
const isOpus5 = (model: string): boolean => resolveClaude(model)?.id === "claude-opus-5";

/** The settings file's version. 2: the quick actions moved off the old five (OLD_QUICK_ACTIONS). */
export const SETTINGS_VERSION = 2;

/**
 * The five quick actions Sova shipped before version 2, exactly as they shipped. A version 1 file
 * whose list is exactly these, in this order, moves to DEFAULT_QUICK_ACTIONS once
 * (moveOldQuickActions); nothing compares with them after that.
 */
export const OLD_QUICK_ACTIONS: readonly OverseerQuickAction[] = [
  { id: "needs-me", label: "What Needs Me", description: "Sessions waiting on you, with links.", prompt: "What needs my attention? Link each session." },
  { id: "finished", label: "What Finished", description: "Work that finished since you last looked.", prompt: "What finished since I last looked, and what's the result?" },
  { id: "running", label: "What's Running", description: "Sessions, workers and teams running now.", prompt: "Summarise what's running now, including workers and teams." },
  { id: "tidy", label: "Tidy Up", description: "Archive finished and stale sessions, group loose ones.", prompt: "Archive finished and stale web sessions, group loose ones by project, and tell me what you did." },
  { id: "where-was-i", label: "Where Was I", description: "What you were last on, and the next step in each.", prompt: "What was I last working on, and what's the next step in each?" },
];

export function defaultSettings(): OverseerSettings {
  return {
    version: SETTINGS_VERSION,
    model: null,
    thinking: null,
    extraSystemPrompt: "",
    proactivity: "badge",
    quickActions: DEFAULT_QUICK_ACTIONS.map((a) => ({ ...a })),
    caps: { ...DEFAULT_CAPS },
    explorer: { ...defaultExplorer() },
    pairNotesEachWay: DEFAULT_PAIR_NOTES,
  };
}

export function writeAtomic(file: string, text: string): void {
  mkdirSync(dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, text);
  renameSync(tmp, file);
  sessionsChanged(); // overseer and project-overseer state decide rows' special fields
}

/** A small store's JSON, read again only when the file changed (server/stamp-memo.ts): the loop asks every 20 s. */
function readJson(file: string): unknown {
  return readJsonByStamp(file);
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
// ---- settings --------------------------------------------------------------------------------

/** A quick action as stored, or an error sentence. `strict` refuses what `tolerant` would drop. */
function parseQuickAction(raw: unknown, i: number): OverseerQuickAction | string {
  const n = `Quick action ${i + 1}`;
  if (!isObj(raw)) return `${n} must be an object`;
  const text = (k: keyof typeof QA_RULES) => (typeof raw[k] === "string" ? raw[k] : "");
  for (const k of ["label", "description", "prompt"] as const) {
    const why = problemOf(QA_RULES[k], text(k), qaLabel(i + 1, k));
    if (why) return why;
  }
  const [label, description, prompt] = [text("label").trim(), text("description").trim(), text("prompt").trim()];
  const id = typeof raw.id === "string" && /^[\w-]{1,40}$/.test(raw.id) ? raw.id : `qa-${i}`;
  return { id, label, description, prompt };
}

/**
 * Parse settings. `strict` (a PUT): the first problem is the answer, as a sentence. Tolerant (a
 * read): every bad field falls back to its default, so a hand-edited file never breaks the Overseer.
 */
/** A stored model as Settings reads it: "provider/model" trimmed (an old Claude Code id as its catalog model), null for none; undefined unusable. */
function parseStoredModel(raw: unknown): string | null | undefined {
  if (raw === null) return null;
  if (typeof raw !== "string") return undefined;
  const t = raw.trim();
  if (!/^[^/\s]+\/\S+$/.test(t)) return undefined;
  return t.startsWith("claude-code-cli/") ? canonicalClaudeId(t) : t;
}

/** A stored quick-actions list as the read takes it: not a list or past the cap is nothing (the default); each action that parses is kept, the rest dropped. */
function buildQuickActions(list: unknown[], strict: boolean): OverseerQuickAction[] | { error: string } {
  const out: OverseerQuickAction[] = [];
  const ids = new Set<string>();
  for (const [i, a] of list.entries()) {
    const qa = parseQuickAction(a, i);
    if (typeof qa === "string") {
      if (strict) return { error: qa };
      continue;
    }
    while (ids.has(qa.id)) qa.id = `${qa.id}-${i}`;
    ids.add(qa.id);
    out.push(qa);
  }
  return out;
}
function parseStoredQuickActions(raw: unknown): OverseerQuickAction[] | undefined {
  if (!Array.isArray(raw) || raw.length > QUICK_ACTIONS_MAX) return undefined;
  return buildQuickActions(raw, false) as OverseerQuickAction[];
}

/** A stored exploratory agent as the read takes it: a worker choice the policy allows, never Claude Opus 5. */
function parseStoredExplorer(raw: unknown): WorkerChoice | undefined {
  const parsed = parseChoice(raw);
  return "error" in parsed || isOpus5(parsed.model) ? undefined : parsed;
}

/**
 * Parse settings. `strict` (a PUT): the first problem is the answer, as a sentence. Tolerant (a
 * read): every bad field falls back to its default, so a hand-edited file never breaks the Overseer.
 */
export function parseSettings(raw: unknown, strict: boolean): OverseerSettings | { error: string } {
  const d = defaultSettings();
  if (!isObj(raw)) return strict ? { error: "Expected a JSON object" } : d;
  const fail = (error: string) => (strict ? { error } : null);
  const out = d;
  if (raw.model !== undefined && raw.model !== null) {
    // An old Claude Code id reads as its catalog model (§app.claude-code-provider/legacy-ids).
    const m = parseStoredModel(raw.model);
    if (typeof m === "string") out.model = m;
    else {
      const e = fail('model must be "provider/model" or null');
      if (e) return e;
    }
  }
  if (raw.thinking !== undefined && raw.thinking !== null) {
    if (typeof raw.thinking === "string" && THINKING_LEVELS.includes(raw.thinking)) out.thinking = raw.thinking;
    else {
      const e = fail(`thinking must be one of ${THINKING_LEVELS.join(", ")}, or null`);
      if (e) return e;
    }
  }
  if (raw.extraSystemPrompt !== undefined) {
    const why = problemOf(EXTRA_PROMPT_RULE, raw.extraSystemPrompt);
    if (!why) out.extraSystemPrompt = raw.extraSystemPrompt as string;
    else {
      const e = fail(why);
      if (e) return e;
    }
  }
  if (raw.proactivity !== undefined) {
    if (PROACTIVITY.includes(raw.proactivity as OverseerProactivity)) out.proactivity = raw.proactivity as OverseerProactivity;
    else {
      const e = fail('proactivity must be "off", "badge" or "brief"');
      if (e) return e;
    }
  }
  if (raw.quickActions !== undefined) {
    if (!Array.isArray(raw.quickActions) || raw.quickActions.length > QUICK_ACTIONS_MAX) {
      const e = fail(TOO_MANY_QUICK_ACTIONS);
      if (e) return e;
    } else {
      const list = buildQuickActions(raw.quickActions, strict);
      if (!Array.isArray(list)) return list;
      out.quickActions = list;
    }
  }
  if (raw.caps !== undefined) {
    if (!isObj(raw.caps)) {
      const e = fail("caps must be an object");
      if (e) return e;
    } else {
      for (const key of CAP_KEYS) {
        const v = raw.caps[key];
        if (v === undefined) continue;
        const r = check(CAP_RULES[key], typeof v === "number" ? v : null);
        if (r.ok) out.caps[key] = r.value!;
        else if (strict) return { error: r.message };
      }
    }
  }
  if (raw.pairNotesEachWay !== undefined) {
    const v = raw.pairNotesEachWay;
    const r = v === null ? { ok: true as const, value: null } : check(PAIR_NOTES_RULE, typeof v === "number" ? v : null);
    if (r.ok) out.pairNotesEachWay = r.value;
    else if (strict) return { error: r.message };
  }
  if (raw.explorer !== undefined) {
    const parsed = parseChoice(raw.explorer);
    // The user's rule: the explorer never runs Claude Opus 5.
    const opus = latestClaude("opus");
    const choice = "error" in parsed || !isOpus5(parsed.model) ? parsed : { error: `${parsed.model} is not allowed for the exploratory agent; use ${opus.id} (${opus.name})` };
    if (!("error" in choice)) out.explorer = choice;
    else if (strict) return { error: `explorer: ${choice.error}` };
  }
  if (raw.memory !== undefined) {
    const m = raw.memory;
    const ok = isObj(m) && typeof m.on === "boolean" && (m.type === "uniichat" || m.type === "zoomable");
    // A size an older file holds is kept as it is, and read by nothing: the size is Settings → Memory's.
    const size = ok && Number.isInteger(m.size) && (m.size as number) >= 8 && (m.size as number) <= 512 ? (m.size as number) : undefined;
    if (ok) out.memory = { on: m.on as boolean, type: m.type as "uniichat" | "zoomable", ...(size !== undefined ? { size } : {}) };
    else {
      const e = fail("memory must be { on, type }");
      if (e) return e;
    }
  }
  if (raw.autoResume !== undefined) {
    if (typeof raw.autoResume === "boolean") out.autoResume = raw.autoResume;
    else {
      const e = fail("autoResume must be true or false");
      if (e) return e;
    }
  }
  // `extCommands` (a list of switched-on commands, before §app.overseer/extension-commands made every
  // marked command the Overseer's) is ignored, stored or sent: the next save leaves it out.
  return out;
}

/** Whether a stored list is exactly the old five as shipped: same keys and values, same order. */
function isOldFive(list: unknown): boolean {
  if (!Array.isArray(list) || list.length !== OLD_QUICK_ACTIONS.length) return false;
  return list.every((raw, i) => {
    const old = OLD_QUICK_ACTIONS[i]!;
    if (!isObj(raw)) return false;
    const keys = Object.keys(raw).sort();
    return keys.join(",") === "description,id,label,prompt" && raw.id === old.id && raw.label === old.label && raw.description === old.description && raw.prompt === old.prompt;
  });
}

/**
 * The one-time move to version 2 (§app.overseer/quick-actions-move): a stored object older than
 * version 2 gets the new defaults in place of a list that is exactly the old five, any other list
 * kept as it is, and every other field as stored. Null when the file needs no move.
 */
export function moveOldQuickActions(raw: unknown): Record<string, unknown> | null {
  if (!isObj(raw)) return null;
  const v = raw.version;
  if (typeof v === "number" && v >= SETTINGS_VERSION) return null;
  const next: Record<string, unknown> = { ...raw, version: SETTINGS_VERSION };
  if (isOldFive(raw.quickActions)) next.quickActions = DEFAULT_QUICK_ACTIONS.map((a) => ({ ...a }));
  return next;
}

type OverseerSettingId =
  | "overseer.proactivity"
  | "overseer.model"
  | "overseer.thinking"
  | "overseer.running-at-once"
  | "overseer.sessions-created"
  | "overseer.prompts-sent"
  | "overseer.sessions-archived"
  | "overseer.ideas-explored"
  | "overseer.links-made"
  | "overseer.organization-changes"
  | "overseer.gatherings-started"
  | "overseer.extension-commands"
  | "overseer.pair-notes"
  | "overseer.quick-actions"
  | "overseer.explorer"
  | "overseer.extra-instructions"
  | "overseer.auto-resume"
  | "overseer.memory";

/** Settings → Overseer's read point answer: each of overseer.json's settings' value in force, what is stored and why. */
export type OverseerInForce = InForceOf<OverseerSettingId>;
/** The Overseer's standing notes' read point answer. */
export type OverseerNotesInForce = InForceOf<"overseer.notes">;

/** The settings file read afresh (no stamp memo: rule R3), with the one-time version 2 move applied to what is read. */
function settingsRead(file: string): { doc: unknown; moved: Record<string, unknown> | null } {
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(file, "utf8"));
  } catch {
    raw = undefined;
  }
  const moved = moveOldQuickActions(raw);
  return { doc: moved ?? raw, moved };
}

/** Each of overseer.json's settings over one read, by the shared in-force rule over its declaration. */
function inForceOf(doc: unknown): OverseerInForce {
  return {
    "overseer.proactivity": inForce(OVERSEER["overseer.proactivity"], { doc }),
    "overseer.model": inForce(OVERSEER["overseer.model"], { doc, parse: parseStoredModel }),
    "overseer.thinking": inForce(OVERSEER["overseer.thinking"], { doc }),
    "overseer.running-at-once": inForce(OVERSEER["overseer.running-at-once"], { doc }),
    "overseer.sessions-created": inForce(OVERSEER["overseer.sessions-created"], { doc }),
    "overseer.prompts-sent": inForce(OVERSEER["overseer.prompts-sent"], { doc }),
    "overseer.sessions-archived": inForce(OVERSEER["overseer.sessions-archived"], { doc }),
    "overseer.ideas-explored": inForce(OVERSEER["overseer.ideas-explored"], { doc }),
    "overseer.links-made": inForce(OVERSEER["overseer.links-made"], { doc }),
    "overseer.organization-changes": inForce(OVERSEER["overseer.organization-changes"], { doc }),
    "overseer.gatherings-started": inForce(OVERSEER["overseer.gatherings-started"], { doc }),
    "overseer.extension-commands": inForce(OVERSEER["overseer.extension-commands"], { doc }),
    "overseer.pair-notes": inForce(OVERSEER["overseer.pair-notes"], { doc }),
    "overseer.quick-actions": inForce(OVERSEER["overseer.quick-actions"], { doc, parse: parseStoredQuickActions }),
    "overseer.explorer": inForce(OVERSEER["overseer.explorer"], { doc, parse: parseStoredExplorer }),
    "overseer.extra-instructions": inForce(OVERSEER["overseer.extra-instructions"], { doc }),
    "overseer.auto-resume": inForce(OVERSEER["overseer.auto-resume"], { doc }),
    "overseer.memory": inForce(OVERSEER["overseer.memory"], { doc }),
  };
}

/**
 * The one read point of Settings → Overseer (rule R3): each of `overseer.json`'s eighteen settings' value in force,
 * what is stored and why, by the shared in-force rule over its declaration, read afresh at every call. A missing,
 * unreadable or other-shaped file holds nothing (every default); an older file moves off the old five quick actions
 * as it is read, as before. readOverseerSettings (the row's read and every consumer), pairNotesSetting and the
 * Create chat card answer through the same read.
 */
export function overseerInForce(file = overseerSettingsFile()): OverseerInForce {
  return inForceOf(settingsRead(file).doc);
}

/** The settings file's document as stored (the Create chat's whole-settings card): parsed JSON, or null when missing or unreadable. */
export function readOverseerDocument(file = overseerSettingsFile()): unknown {
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}

export function readOverseerSettings(file = overseerSettingsFile()): OverseerSettings {
  const { doc, moved } = settingsRead(file);
  if (moved) {
    try {
      writeAtomic(file, `${JSON.stringify(moved, null, 2)}\n`);
    } catch (err) {
      // The move is read again next time; the settings it read still stand for this one.
      console.warn("[overseer] settings move to version 2 not written:", err instanceof Error ? err.message : String(err));
    }
  }
  const p = inForceOf(doc);
  return {
    version: SETTINGS_VERSION,
    model: p["overseer.model"].value,
    thinking: p["overseer.thinking"].value,
    extraSystemPrompt: p["overseer.extra-instructions"].value,
    proactivity: p["overseer.proactivity"].value,
    quickActions: p["overseer.quick-actions"].value,
    caps: {
      createPerTurn: p["overseer.sessions-created"].value,
      promptsPerTurn: p["overseer.prompts-sent"].value,
      archivesPerTurn: p["overseer.sessions-archived"].value,
      concurrentSessions: p["overseer.running-at-once"].value,
      explorePerTurn: p["overseer.ideas-explored"].value,
      linksPerTurn: p["overseer.links-made"].value,
      orgWritesPerTurn: p["overseer.organization-changes"].value,
      gatherPerTurn: p["overseer.gatherings-started"].value,
      extRunsPerTurn: p["overseer.extension-commands"].value,
    },
    explorer: p["overseer.explorer"].value,
    pairNotesEachWay: p["overseer.pair-notes"].value,
    ...(p["overseer.memory"].why === "stored" ? { memory: p["overseer.memory"].value as NonNullable<OverseerSettings["memory"]> } : {}),
    ...(p["overseer.auto-resume"].why === "stored" ? { autoResume: p["overseer.auto-resume"].value } : {}),
  };
}

export function writeOverseerSettings(settings: OverseerSettings, file = overseerSettingsFile()): OverseerSettings {
  writeAtomic(file, `${JSON.stringify(settings, null, 2)}\n`);
  return settings;
}

/** The notes each way a pairing takes (§app.overseer/pairs): Settings' value, DEFAULT_PAIR_NOTES
    unless changed; null = no limit. Read fresh, never cached, so a save applies to the next push. */
export const pairNotesSetting = (settings: OverseerSettings = readOverseerSettings()): number | null =>
  settings.pairNotesEachWay === undefined ? DEFAULT_PAIR_NOTES : settings.pairNotesEachWay;

/** Merge one or two fields into the stored settings (the composer's model/thinking write-back). */
export function patchOverseerSettings(patch: Partial<Pick<OverseerSettings, "model" | "thinking">>, file = overseerSettingsFile()): OverseerSettings {
  const next = { ...readOverseerSettings(file), ...patch };
  return writeOverseerSettings(next, file);
}

// ---- state (singleton pointer + history) -----------------------------------------------------

export function readOverseerState(file = overseerStateFile()): OverseerState | null {
  const raw = readJson(file);
  if (!isObj(raw) || typeof raw.current !== "string" || !raw.current) return null;
  const history = Array.isArray(raw.history) ? raw.history.filter((x): x is string => typeof x === "string" && x !== raw.current) : [];
  return { version: 1, current: raw.current, history: [...new Set(history)].slice(0, HISTORY_MAX) };
}

/**
 * Whether a session id is one of the Overseer's conversations: the current one or one in its
 * history. The marker alone doesn't make a file the Overseer's: a copy of a marked file (a fork,
 * such as the one /explain makes with `pi --fork`) carries it too, and is an ordinary session.
 */
export function isOverseerId(id: string | undefined, state = readOverseerState()): boolean {
  return !!id && !!state && (state.current === id || state.history.includes(id));
}

/**
 * Point `current` at `id`, pushing the previous current onto the front of history. Returns the new
 * state and the ids that fell off the end (to delete). Pure; the caller writes.
 */
export function rotateState(prev: OverseerState | null, id: string): { state: OverseerState; dropped: string[] } {
  const older = prev ? [prev.current, ...prev.history] : [];
  const history = [...new Set(older.filter((x) => x && x !== id))];
  return { state: { version: 1, current: id, history: history.slice(0, HISTORY_MAX) }, dropped: history.slice(HISTORY_MAX) };
}

export function writeOverseerState(state: OverseerState, file = overseerStateFile()): void {
  writeAtomic(file, `${JSON.stringify(state, null, 2)}\n`);
}

// ---- standing notes --------------------------------------------------------------------------

/**
 * The one read point of the Overseer's standing notes (rule R3): `overseer-notes.md`'s whole text as stored — the
 * owner reads the whole file, whatever its length; NOTES_RULE holds only a save — read afresh at every call. A missing
 * or unreadable file is none (the default, ""). readNotes answers through it.
 */
export function overseerNotesInForce(file = overseerNotesFile()): OverseerNotesInForce {
  let doc: string | undefined;
  try {
    doc = readFileSync(file, "utf8");
  } catch {
    doc = undefined;
  }
  return { "overseer.notes": inForce(OVERSEER["overseer.notes"], { doc }) };
}

export function readNotes(file = overseerNotesFile()): string {
  return overseerNotesInForce(file)["overseer.notes"].value;
}

export function writeNotes(text: string, file = overseerNotesFile()): string {
  const t = text.length > NOTES_MAX ? text.slice(0, NOTES_MAX) : text;
  writeAtomic(file, t);
  return t;
}

// ---- audit log -------------------------------------------------------------------------------

/** Append one action line. Never throws: an audit write failing must not fail the action it records. */
export function logAction(action: OverseerAction, file = overseerActionsFile(), redactor: () => Redactor = serverRedactor): void {
  try {
    mkdirSync(dirname(file), { recursive: true });
    // The tool wrapper already redacted the arguments; this holds for any other caller too.
    const r = redactor();
    action = { ...action, args: r.redactDeep(action.args), ...(action.error !== undefined ? { error: r.redact(action.error) } : {}) };
    let args = action.args;
    const json = JSON.stringify(args);
    if (json && json.length > 4000) args = { truncated: json.slice(0, 4000) };
    appendFileSync(file, `${JSON.stringify({ ...action, args })}\n`);
  } catch (err) {
    console.warn("[overseer] audit log write failed:", err instanceof Error ? err.message : String(err));
  }
}

/** A crash resume's decision, logged as a chat's is (`tool: "auto_resume"`): `why` when it was refused. */
export function logAutoResume(args: Record<string, unknown>, why?: string, file = overseerActionsFile()): void {
  logAction({ at: new Date().toISOString(), overseerId: readOverseerState()?.current ?? "", toolCallId: "", tool: "auto_resume", args, outcome: why ? "refused" : "ok", ...(why ? { error: why } : {}) }, file);
}
