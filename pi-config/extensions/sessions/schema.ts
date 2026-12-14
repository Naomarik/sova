/**
 * Live-record data contract (v1 envelope + additive schemaVersion 2).
 *
 * Authoritative definition of ~/.pi/agent/sessions/live/<id>.json, shared by the
 * pi extension, the overlay and the standalone `pi-sessions` CLI. This file is
 * executed directly by `node` (type stripping, no jiti, no pi packages): import
 * ONLY node builtins and relative `.ts` files, use ONLY erasable TypeScript.
 *
 * PRIVACY BAR — records NEVER contain user prompts, thinking blocks, full tool
 * output, bash commands, or session file contents (sessionFile is a path only).
 * Assistant text is bounded (preview ≤2000 chars, activity.error ≤200).
 * activity.toolDetail is a tool name plus a file BASENAME only, never commands
 * or arguments. Outline text is an LLM paraphrase (lastHeading may be a
 * user-typed `#` heading) gated by topic-outline's own sharing settings.
 * The live directory is created with mode 0700.
 *
 * Compatibility: `v: 1` is frozen forever; `schemaVersion: 2` marks v2 writers
 * (absent ⇒ legacy v1). Every v1 field keeps its exact v1 meaning; v2 fields are
 * optional. Readers ignore unknown keys and coerce unknown enum values to safe
 * defaults ("idle" for session state, "running" for worker state).
 */
import { isFocusTarget, type FocusTarget } from "./focus.ts";

export type { FocusTarget };

export const SCHEMA_VERSION = 2;
export type SessionState = "working" | "idle" | "needs-input" | "error";
/** "restored": a worker known only from its durable record after a restart (no process; resumable on demand). */
export type WorkerState = "starting" | "running" | "waiting" | "stopping" | "done" | "error" | "killed" | "restored";
export type OutlineState = "none" | "drafting" | "fresh" | "updating" | "stale" | "failed-keeping-last";

export const SESSION_STATES: readonly SessionState[] = ["working", "idle", "needs-input", "error"];
export const WORKER_STATES: readonly WorkerState[] = ["starting", "running", "waiting", "stopping", "done", "error", "killed", "restored"];
/** Where a restored worker's usage came from; "none" = unavailable, never 0. */
export const WORKER_USAGE_SOURCES: readonly NonNullable<WorkerEntry["usageSource"]>[] = ["transcript", "snapshot", "none"];
export const OUTLINE_STATES: readonly OutlineState[] = ["none", "drafting", "fresh", "updating", "stale", "failed-keeping-last"];
export const SESSION_MODES: readonly NonNullable<SessionMeta["mode"]>[] = ["tui", "rpc", "json", "print"];
export const WORKER_OUTCOMES: readonly NonNullable<WorkerEntry["outcome"]>[] = ["success", "error", "aborted"];

/** Total serialized UTF-8 budget enforced by fit(). */
export const RECORD_BUDGET = 16_384;
export const MAX_WORKERS = 40;
/** WorkerEntry.sessionFile/sessionId caps (same as session.sessionFile/sessionId). */
export const WORKER_SESSION_FILE_MAX = 1024;
export const WORKER_SESSION_ID_MAX = 64;
/** WorkerEntry.effort cap: level names are short ("off", "medium", "xhigh", "max"). */
export const WORKER_EFFORT_MAX = 32;
/** WorkerEntry.teamId cap: ids are short ("team_01"); over-limit is dropped, never truncated. */
export const WORKER_TEAM_ID_MAX = 64;
/** WorkerEntry.modes caps: at most this many names, each at most WORKER_MODE_MAX chars ("spec"). */
export const WORKER_MODES_MAX = 8;
export const WORKER_MODE_MAX = 32;
/** WorkerEntry.plan's title cap, in characters (the mode events' own bound, mode/events.ts). */
export const WORKER_PLAN_TITLE_MAX = 120;

/** The plan a worker started from (§chat.alignment/worker-handoff): the alignment's id and its title. */
export interface WorkerPlanEntry {
  id: string;
  title: string;
}

/** WorkerEntry.plan as a reader may trust it: an alignment id and a short title, else undefined (dropped whole, like a
    truncated path: a title cut short names a different plan). */
export function workerPlan(value: unknown): WorkerPlanEntry | undefined {
  if (!isObj(value)) return;
  const { id, title } = value;
  if (typeof id !== "string" || !/^al_[1-9][0-9]*$/.test(id)) return;
  if (typeof title !== "string" || title.trim() === "" || title.length > WORKER_PLAN_TITLE_MAX) return;
  return { id: clean(id), title: clean(title) };
}

/** WorkerEntry.modes as a reader may trust it: a short list of short lower-case names ("spec"), else undefined (dropped whole). */
export function workerModes(value: unknown): string[] | undefined {
  if (!Array.isArray(value) || value.length === 0 || value.length > WORKER_MODES_MAX) return;
  return value.every((m) => typeof m === "string" && m.length <= WORKER_MODE_MAX && /^[a-z][a-z0-9-]*$/.test(m)) ? [...value] : undefined;
}
/** Records dated further in the future than this are treated as garbage. */
const FUTURE_SKEW_MS = 5 * 60_000;

export interface SessionMeta {
  /** "p<pid>-<8hex>", equals the file stem. */
  id: string;
  endpointEpoch?: string;
  name?: string;
  cwd: string;
  model: string;
  pid: number;
  startedAt: number;
  /** ms epoch of the last write. */
  lastActivity: number;
  /** v1 free-text label, frozen semantics ("Idle", "Running: bash", …). */
  status?: string;
  /** pi session uuid. */
  sessionId?: string;
  /** Absolute JSONL transcript path (path only, never contents). */
  sessionFile?: string;
  mode?: "tui" | "rpc" | "json" | "print";
  host?: string;
  piVersion?: string;
}

/** Superset of v1 WorkerSummary. `status` stays free text; see workerState(). */
export interface WorkerEntry {
  id: string;
  name: string;
  status: string;
  model?: string;
  preview?: string;
  backend?: string;
  /** Absolute path of the worker's own transcript JSONL; never its contents. Read-only for consumers. */
  sessionFile?: string;
  /** Backend session id (Claude's session id for claude-code workers). */
  sessionId?: string;
  /** Thinking/effort level the worker was spawned with; absent when the writer didn't publish one. */
  effort?: string;
  /** The mode extension's minor modes the worker was given at its start (e.g. ["spec"]); absent when none, or unpublished. */
  modes?: string[];
  /** The plan it started from, when its chat handed it one (§chat.alignment/worker-handoff); absent when none, or
      unpublished (an older writer). Never a mode: `modes` and the modes a worker was given are untouched by it. */
  plan?: WorkerPlanEntry;
  /** The team the worker is a member of (its session team, or a restored member's saved one); absent = none, or unpublished. */
  teamId?: string;
  startedAt?: number;
  lastActivity?: number;
  endedAt?: number;
  outcome?: "success" | "error" | "aborted";
  /** Token counts this worker has used so far. Counts only, never text; cost in USD when the backend reports one. */
  usage?: WorkerUsage;
  /** Model replies this worker has had so far, across resumes. Top-level (not in `usage`) so the
   *  size trimmer's usage drop keeps it. Absent = unknown, never 0 for unknown. */
  turns?: number;
  /** Rebuilt from the owner session's durable record after a restart; no process runs for it. */
  restored?: true;
  /** For a restored worker: where `usage` came from ("none" = unavailable, never 0). */
  usageSource?: "transcript" | "snapshot" | "none";
  /** For usageSource "snapshot" (or a snapshot cost): when the snapshot was taken, ms epoch. */
  usageAsOf?: number;
  /** A restored worker that died mid-turn: its last known activity, ms epoch. */
  interruptedAt?: number;
  /** A restored worker its owner can bring back (agent_resume). */
  resumable?: boolean;
}

/** Cumulative token counts. Non-negative integers; `cost` is USD and may be fractional. */
export interface WorkerUsage { input: number; output: number; cacheRead: number; cacheWrite: number; cost?: number }

/** Σ across every worker the session ever spawned, including ones retention dropped.
 *  `workers` is that lifetime count, so it can exceed `workers.length` and workerCounts.total. */
export interface WorkerUsageTotal extends WorkerUsage {
  workers: number;
  /** Oldest snapshot time among the parts of the Σ that came from a snapshot (its stalest part), ms epoch. */
  asOf?: number;
  /** How many workers in the Σ are restored ones (rebuilt after a restart). */
  restored?: number;
}

/** working = starting|running|stopping (and unknown statuses). A restored worker counts in total only. */
export interface WorkerCounts { total: number; working: number; waiting: number; done: number; error: number; killed: number }

export interface Outline {
  now?: string;
  overall?: string;
  topics?: string[];
  lastHeading?: string;
  state?: OutlineState;
  generatedAt?: number;
  detail?: { heading: string; bullets: string[] }[];
}

export interface Activity {
  state: SessionState;
  since: number;
  /** ≤6 currently-executing tool names. */
  tools?: string[];
  /** e.g. "edit · auth.ts" — basename only, NEVER commands/args. */
  toolDetail?: string;
  /** Only when state === "error". */
  error?: string;
  lastAssistantAt?: number;
  lastToolAt?: number;
  lastPromptAt?: number;
  /** Settled agent runs in this process. */
  turns?: number;
  /** ≤16 tool-execution counts per bucket, oldest first. */
  buckets?: number[];
  bucketMs?: number;
}

export interface Presence {
  type: "presence";
  version: 1;
  status: string;
  since: number;
  completed: number;
  preview: string;
  workers: WorkerEntry[];
  target?: FocusTarget;
  outline?: Outline;
  activity?: Activity;
  workerCounts?: WorkerCounts;
  /** (v2) lifetime token Σ across all workers, surviving the workers[] cap. */
  workerUsage?: WorkerUsageTotal;
  focusable?: boolean;
  focusReason?: string;
  previewAt?: number;
  /** (v2) this PROCESS's logical LLM calls in flight (llm-inflight/tracker.ts): the same in
   *  every record the process writes; absent when the process doesn't count them. */
  llm?: LlmPresence;
}

/** presence.llm: one process's counts, rewritten only when they change. */
export interface LlmPresence {
  v: 1;
  /** One per process lifetime; readers count a producer once, however many records carry it. */
  producer: string;
  pid: number;
  /** Calls in flight now (its pi workers' included). */
  active: number;
  /** How many of `active` have approximate bounds. */
  approximate: number;
  /** Claude Code turns running now, whose internal calls can't be seen. */
  claudeTurns: number;
  /** Some calls of this process can't be seen. */
  degraded: boolean;
  /** Producers whose counts `active` already includes (its pi workers', transitively): count
   *  none of them again, whatever record carries them. Sorted; at most 64 written (tracker.ts
   *  MAX_FOLDED), up to 256 accepted. */
  folded: string[];
  /** Output tokens of its ended calls (its summed workers' too), per 30 s slot; absent from an
   *  older counter (its tokens are unknown). */
  tokens?: LlmTokenRing;
}

/** presence.llm.tokens: 60 epoch-aligned slots of 30 s, oldest first; `out[59]` is slot `end`
 *  (floor(ms / 30000)). Each slot ≤ 10,000,000. */
export interface LlmTokenRing {
  bucketMs: 30000;
  end: number;
  out: number[];
  /** Some of the process's calls' tokens are known missing (a worker that reported no ring). */
  partial?: true;
}

export interface LiveRecord {
  v: 1;
  schemaVersion?: 2;
  session: SessionMeta;
  presence?: Presence;
  /** pi-internal transient control traffic; consumers must ignore. */
  note?: { payload: unknown; at: number };
  heartbeat: number;
}

export function clean(value: string, limit = 2000): string {
  // Do not let model output or peer metadata inject terminal controls.
  return value.replace(/\x1b\][^\x07]*(?:\x07|\x1b\\)/g, "")
    .replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, "")
    .replace(/[\x00-\x08\x0b-\x1f\x7f-\x9f]/g, "").slice(0, limit);
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const num = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const count = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) >= 0;
const str = (v: unknown, limit: number): string | undefined => typeof v === "string" ? clean(v, limit) : undefined;
const whole = (v: unknown, limit: number): string | undefined =>
  typeof v === "string" && v.length <= limit ? clean(v, limit) || undefined : undefined;
const oneOf = <T extends string>(v: unknown, values: readonly T[]): T | undefined =>
  typeof v === "string" && (values as readonly string[]).includes(v) ? v as T : undefined;

/** Copy only defined keys so parsed records round-trip through JSON unchanged. */
function compact<T extends object>(value: T): T {
  for (const key of Object.keys(value) as (keyof T)[]) if (value[key] === undefined) delete value[key];
  return value;
}

/** Token counts are advisory: a malformed field is 0, a wholly malformed object is dropped.
 *  Non-finite, negative and non-integer counts never reach a consumer. */
function parseUsage(value: unknown): WorkerUsage | undefined {
  if (!isObj(value)) return;
  const tokens = (v: unknown) => (num(v) && v >= 0 ? Math.floor(v) : 0);
  const cost = num(value.cost) && value.cost > 0 ? value.cost : undefined;
  const usage: WorkerUsage = {
    input: tokens(value.input), output: tokens(value.output),
    cacheRead: tokens(value.cacheRead), cacheWrite: tokens(value.cacheWrite),
  };
  return compact({ ...usage, cost });
}

function parseUsageTotal(value: unknown): WorkerUsageTotal | undefined {
  const usage = parseUsage(value);
  if (!usage || !isObj(value)) return;
  return compact({ ...usage, workers: count(value.workers) ? value.workers : 0,
    asOf: num(value.asOf) ? value.asOf : undefined, restored: count(value.restored) && value.restored > 0 ? value.restored : undefined });
}

function parseWorker(value: unknown): WorkerEntry | undefined {
  if (!isObj(value) || typeof value.id !== "string" || typeof value.name !== "string" || typeof value.status !== "string") return;
  return compact({
    id: clean(value.id, 150), name: clean(value.name, 120), status: clean(value.status, 80),
    model: str(value.model, 100), preview: str(value.preview, 180), backend: str(value.backend, 32),
    // Truncating a path/id would point elsewhere: empty or over-limit ⇒ dropped.
    sessionFile: whole(value.sessionFile, WORKER_SESSION_FILE_MAX),
    sessionId: whole(value.sessionId, WORKER_SESSION_ID_MAX),
    // A truncated level would name a different one: same drop-don't-truncate rule.
    effort: whole(value.effort, WORKER_EFFORT_MAX),
    modes: workerModes(value.modes),
    plan: workerPlan(value.plan),
    teamId: whole(value.teamId, WORKER_TEAM_ID_MAX),
    startedAt: num(value.startedAt) ? value.startedAt : undefined,
    lastActivity: num(value.lastActivity) ? value.lastActivity : undefined,
    endedAt: num(value.endedAt) ? value.endedAt : undefined,
    outcome: oneOf(value.outcome, WORKER_OUTCOMES),
    usage: parseUsage(value.usage),
    turns: count(value.turns) ? value.turns : undefined,
    restored: value.restored === true ? (true as const) : undefined,
    usageSource: oneOf(value.usageSource, WORKER_USAGE_SOURCES),
    usageAsOf: num(value.usageAsOf) ? value.usageAsOf : undefined,
    interruptedAt: num(value.interruptedAt) ? value.interruptedAt : undefined,
    resumable: typeof value.resumable === "boolean" ? value.resumable : undefined,
  });
}

/** Tolerant outline parser. v1 fields keep v1 strictness (malformed ⇒ no outline);
 *  v2 fields (state enum, detail) are dropped individually when invalid. */
export function parseOutline(value: unknown): Outline | undefined {
  if (!isObj(value)) return;
  const out: Outline = {};
  if (value.now !== undefined) {
    if (typeof value.now !== "string") return;
    out.now = clean(value.now, 160);
  }
  if (value.overall !== undefined) {
    if (typeof value.overall !== "string") return;
    out.overall = clean(value.overall, 300);
  }
  if (value.topics !== undefined) {
    if (!Array.isArray(value.topics) || value.topics.some(t => typeof t !== "string")) return;
    out.topics = value.topics.slice(0, 12).map(t => clean(t as string, 60));
  }
  if (value.generatedAt !== undefined) {
    if (!num(value.generatedAt)) return;
    out.generatedAt = value.generatedAt;
  }
  if (value.lastHeading !== undefined) {
    if (typeof value.lastHeading !== "string") return;
    const heading = clean(value.lastHeading, 80).trim();
    if (heading) out.lastHeading = heading;
  }
  const state = oneOf(value.state, OUTLINE_STATES);
  if (state) out.state = state;
  if (Array.isArray(value.detail)) {
    const detail = value.detail.filter(isObj).filter(d => typeof d.heading === "string" && Array.isArray(d.bullets))
      .slice(0, 6).map(d => ({ heading: clean(d.heading as string, 80),
        bullets: (d.bullets as unknown[]).filter(b => typeof b === "string").slice(0, 3).map(b => clean(b as string, 120)) }));
    if (detail.length) out.detail = detail;
  }
  return Object.keys(out).length ? out : undefined;
}

function parseActivity(value: unknown): Activity | undefined {
  if (!isObj(value) || !num(value.since)) return;
  const state = oneOf(value.state, SESSION_STATES) ?? "idle";
  const tools = Array.isArray(value.tools)
    ? value.tools.filter(t => typeof t === "string").slice(0, 6).map(t => clean(t as string, 40)) : undefined;
  const buckets = Array.isArray(value.buckets) && value.buckets.every(count)
    ? (value.buckets as number[]).slice(-16) : undefined;
  return compact({
    state, since: value.since, tools, toolDetail: str(value.toolDetail, 60),
    error: state === "error" ? str(value.error, 200) : undefined,
    lastAssistantAt: num(value.lastAssistantAt) ? value.lastAssistantAt : undefined,
    lastToolAt: num(value.lastToolAt) ? value.lastToolAt : undefined,
    lastPromptAt: num(value.lastPromptAt) ? value.lastPromptAt : undefined,
    turns: count(value.turns) ? value.turns : undefined,
    buckets, bucketMs: num(value.bucketMs) && value.bucketMs > 0 ? value.bucketMs : undefined,
  });
}

function parseLlm(value: unknown): LlmPresence | undefined {
  if (!isObj(value) || value.v !== 1) return;
  const { producer, pid, active, approximate, claudeTurns, degraded, folded } = value;
  if (typeof producer !== "string" || !producer || producer.length > 64 || !Number.isSafeInteger(pid) || (pid as number) <= 0
    || ![active, approximate, claudeTurns].every(count) || typeof degraded !== "boolean") return;
  if (folded !== undefined && (!Array.isArray(folded) || folded.length > 256
    || !folded.every(f => typeof f === "string" && f.length > 0 && f.length <= 64))) return;
  const tokens = parseTokenRing(value.tokens);
  return { v: 1, producer, pid, active, approximate: Math.min(approximate as number, active as number), claudeTurns, degraded,
    folded: [...new Set((folded ?? []) as string[])].sort(), ...(tokens ? { tokens } : {}) } as LlmPresence;
}

/** presence.llm.tokens, or undefined (dropped alone: the counts stay) when it isn't one. */
function parseTokenRing(value: unknown): LlmTokenRing | undefined {
  if (!isObj(value) || value.bucketMs !== 30000 || !Number.isSafeInteger(value.end) || (value.end as number) < 0) return;
  const out = value.out;
  if (!Array.isArray(out) || out.length !== 60 || !out.every(n => count(n) && (n as number) <= 10_000_000)) return;
  return { bucketMs: 30000, end: value.end as number, out: [...out] as number[], ...(value.partial === true ? { partial: true as const } : {}) };
}

function parseCounts(value: unknown): WorkerCounts | undefined {
  if (!isObj(value)) return;
  const { total, working, waiting, done, error, killed } = value;
  if (![total, working, waiting, done, error, killed].every(count)) return;
  return { total, working, waiting, done, error, killed } as WorkerCounts;
}

/** Tolerant superset of the v1 parser: v1 required fields stay mandatory, new
 *  optional fields are validated when present, unknown keys are ignored, and an
 *  invalid optional field never drops the presence. */
export function parsePresence(value: unknown): Presence | undefined {
  if (!isObj(value)) return;
  const p = value;
  if (p.type !== "presence" || p.version !== 1 || typeof p.status !== "string" || !num(p.since)
    || !num(p.completed) || typeof p.preview !== "string" || !Array.isArray(p.workers)) return;
  const workers: WorkerEntry[] = [];
  for (const w of p.workers.slice(0, MAX_WORKERS)) {
    const worker = parseWorker(w);
    if (!worker) return; // v1 semantics: a malformed worker invalidates the snapshot
    workers.push(worker);
  }
  return compact({
    type: "presence", version: 1, status: clean(p.status, 100), since: p.since, completed: p.completed,
    preview: clean(p.preview), workers,
    target: isFocusTarget(p.target) ? p.target : undefined,
    outline: parseOutline(p.outline),
    activity: parseActivity(p.activity),
    workerCounts: parseCounts(p.workerCounts),
    workerUsage: parseUsageTotal(p.workerUsage),
    focusable: typeof p.focusable === "boolean" ? p.focusable : undefined,
    focusReason: str(p.focusReason, 120),
    previewAt: num(p.previewAt) ? p.previewAt : undefined,
    llm: parseLlm(p.llm),
  } as Presence);
}

function validId(v: unknown): v is string {
  return typeof v === "string" && v.length > 0 && v.length <= 128 && clean(v) === v && !/[\/\\]/.test(v);
}

function parseSession(value: unknown): SessionMeta | undefined {
  if (!isObj(value)) return;
  const s = value;
  if (!validId(s.id) || !Number.isSafeInteger(s.pid) || (s.pid as number) <= 0
    || typeof s.cwd !== "string" || typeof s.model !== "string" || !num(s.startedAt) || !num(s.lastActivity)
    || (s.name !== undefined && typeof s.name !== "string")) return;
  return compact({
    id: s.id, endpointEpoch: str(s.endpointEpoch, 64), name: str(s.name, 80),
    cwd: clean(s.cwd, 300), model: clean(s.model, 160), pid: s.pid as number,
    startedAt: s.startedAt, lastActivity: s.lastActivity, status: str(s.status, 100),
    sessionId: str(s.sessionId, 64), sessionFile: str(s.sessionFile, 1024),
    mode: oneOf(s.mode, SESSION_MODES), host: str(s.host, 64), piVersion: str(s.piVersion, 32),
  });
}

/** Full validation of one live file. Malformed ⇒ undefined; never throws.
 *  A present-but-invalid presence block is omitted (the session stays listed as
 *  basic metadata, exactly as v1 readers treat it). schemaVersion > 2 means a
 *  breaking change this reader cannot interpret ⇒ undefined. */
export function parseLiveRecord(value: unknown, now = Date.now()): LiveRecord | undefined {
  try {
    if (!isObj(value) || value.v !== 1 || !num(value.heartbeat) || value.heartbeat > now + FUTURE_SKEW_MS) return;
    if (typeof value.schemaVersion === "number" && value.schemaVersion > SCHEMA_VERSION) return;
    const session = parseSession(value.session);
    if (!session) return;
    const note = value.note;
    return compact<LiveRecord>({
      v: 1, schemaVersion: value.schemaVersion === SCHEMA_VERSION ? 2 : undefined, session,
      presence: value.presence === undefined ? undefined : parsePresence(value.presence),
      note: isObj(note) && num(note.at) ? { payload: note.payload, at: note.at } : undefined,
      heartbeat: value.heartbeat,
    });
  } catch {
    return;
  }
}

/** Activity state, falling back to the legacy free-text status mapping. */
export function deriveState(p: Presence | undefined, session: SessionMeta): SessionState {
  if (p?.activity) return p.activity.state;
  const status = p?.status ?? session.status ?? "";
  if (/^Running/.test(status)) return "working";
  if (status === "Needs input") return "needs-input";
  if (/^Error|error/.test(status)) return "error";
  return "idle";
}

const WORKER_ALIASES: Record<string, WorkerState> = {
  busy: "running", working: "running", active: "running", idle: "waiting",
  completed: "done", complete: "done", finished: "done", success: "done", succeeded: "done",
  failed: "error", failure: "error", errored: "error",
  aborted: "killed", cancelled: "killed", canceled: "killed", stopped: "killed",
};

/** Normalise a free-text worker status; unknown ⇒ "running" (safe default). */
export function workerState(status: string): WorkerState {
  const s = status.trim().toLowerCase();
  return oneOf(s, WORKER_STATES) ?? WORKER_ALIASES[s] ?? "running";
}

/** Rebuilt after a restart with no process: never working, not finished either. */
export function isRestoredWorker(worker: WorkerEntry): boolean {
  return workerState(worker.status) === "restored";
}

export function isFinishedWorker(worker: WorkerEntry): boolean {
  const s = workerState(worker.status);
  return s === "done" || s === "error" || s === "killed";
}

/** Settled for the record's purposes: finished, or known only from its durable record. */
function settledWorker(worker: WorkerEntry): boolean {
  return isFinishedWorker(worker) || isRestoredWorker(worker) || worker.restored === true;
}

/** The rows the record carries, in the order it carries them: live workers first (starting,
 *  running, stopping, waiting), then the rest, each newest first (startedAt, then later spawn),
 *  capped at MAX_WORKERS. So the cap and fit() drop old settled workers, never a working one. */
export function presenceWorkers(workers: readonly WorkerEntry[]): WorkerEntry[] {
  return workers
    .map((w, i) => ({ w, i, live: !settledWorker(w) }))
    .sort((a, b) => Number(b.live) - Number(a.live) || (b.w.startedAt ?? 0) - (a.w.startedAt ?? 0) || b.i - a.i)
    .slice(0, MAX_WORKERS)
    .map(x => x.w);
}

export function countWorkers(workers: WorkerEntry[]): WorkerCounts {
  const counts: WorkerCounts = { total: 0, working: 0, waiting: 0, done: 0, error: 0, killed: 0 };
  for (const w of workers) {
    counts.total++;
    const s = workerState(w.status);
    if (s === "restored") continue;
    if (s === "waiting" || s === "done" || s === "error" || s === "killed") counts[s]++;
    else counts.working++;
  }
  return counts;
}

const bytes = (record: LiveRecord) => Buffer.byteLength(JSON.stringify(record));

/** Enforce the TOTAL serialized UTF-8 budget. Drop order: outline.detail,
 *  activity.buckets, preview → 600 chars, outline.overall+topics, settled
 *  workers' usage, settled workers (from the end), live workers' usage, then
 *  live workers from the end. A live worker keeps its counts while any settled
 *  row is left to drop.
 *  workerCounts and workerUsage are kept so the tallies stay truthful after
 *  truncation. Mutates and returns; never throws. */
export function fit(record: LiveRecord, budget = RECORD_BUDGET): LiveRecord {
  try {
    const p = record.presence;
    if (!p || bytes(record) <= budget) return record;
    if (p.outline?.detail) { delete p.outline.detail; if (bytes(record) <= budget) return record; }
    if (p.activity?.buckets) { delete p.activity.buckets; if (bytes(record) <= budget) return record; }
    const chars = Array.from(p.preview);
    if (chars.length > 600) { p.preview = chars.slice(0, 600).join(""); if (bytes(record) <= budget) return record; }
    if (p.outline && (p.outline.overall !== undefined || p.outline.topics)) {
      delete p.outline.overall; delete p.outline.topics;
      if (bytes(record) <= budget) return record;
    }
    // A row's own counts go before the row itself, and every settled row goes before a live
    // row's counts; the Σ in workerUsage survives either way.
    const stripUsage = (settled: boolean) => {
      if (!p.workers.some(w => w.usage && settledWorker(w) === settled)) return false;
      for (const w of p.workers) if (settledWorker(w) === settled) delete w.usage;
      return bytes(record) <= budget;
    };
    if (stripUsage(true)) return record;
    for (let i = p.workers.length - 1; i >= 0 && bytes(record) > budget; i--) {
      const w = p.workers[i];
      if (w && settledWorker(w)) p.workers.splice(i, 1);
    }
    if (bytes(record) <= budget || stripUsage(false)) return record;
    while (p.workers.length && bytes(record) > budget) p.workers.pop();
  } catch { /* never throw from a writer path */ }
  return record;
}
