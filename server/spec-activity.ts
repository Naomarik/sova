// A project's local Spec activity: read in place from the project's own session files through the
// neutral history reader and the session index, and keep no copy. One provider answers the activity
// rows, the sessions that mapped no promise, the per-actor grouping, the recorded alignment decisions
// and the sessions that could not be read.
//
// The evidence is never a tool call's name, a file-overlap match, a shell `read` or an `agreed` stamp:
// a row exists only when an executed edit result (edit/write) touches a file the promise's record
// maps, and its classification is decided from the session's own spec tool results, in the order the
// session recorded them.
import { readFile, stat } from "node:fs/promises";
import { isAbsolute, posix, relative, resolve as resolvePath } from "node:path";
import { ALIGN_TOOL, normalizeAlignDetails, type AlignDecision } from "../pi-config/extensions/mode/align.ts";
import { normalizeActive, type ModeActive } from "../pi-config/extensions/mode/state.ts";
import { simpleCommands, SPEC_TOOL_NAME } from "../pi-config/extensions/mode/spec-guard.ts";
import type {
  SpecActivity,
  SpecActivityActor,
  SpecActivityAnswer,
  SpecActivityClass,
  SpecActivityGroup,
  SpecActivityMappingGap,
  SpecActivityQuery,
  SpecActivityRow,
  SpecActivityUnread,
  SpecActivityUse,
  SpecAdoption,
  SpecFirstTurn,
  SpecLocalDecisions,
  SpecLookedFirst,
  SpecLookedFirstWhy,
  SpecRecordedDecision,
  SpecUseAnswer,
  SpecUseExcluded,
  SpecUseTotals,
} from "../shared/spec-activity";
import type { HBlock, HEntry, HHeader } from "../shared/harness";
import type { SessionSummary } from "../shared/protocol";
import { parsePiBranchYielding } from "./harness/pi/reader";
import { mapLimit } from "./map-limit";
import { canonicalPath } from "./paths";
import { NO_SPEC_HERE } from "./spec-coding-tool";
import { entryFacts } from "./worker-marks";

/** The harness tools that edit a named file. A shell command's own file changes are not this evidence. */
export const EDIT_TOOLS = new Set(["edit", "write"]);

/** How many session files one answer reads at once. */
export const SESSION_READ_LIMIT = 8;

/** The classes, in the page's order: incomplete is shown before unknown, and neither hides a delivery. */
export const ACTIVITY_CLASSES: readonly SpecActivityClass[] = [
  "before",
  "after",
  "partial",
  "title-only",
  "none-full-capture",
  "incomplete-record",
  "unknown",
];

export type DeliveryKind = "whole" | "clipped" | "title-only";

/** The spec tool's reading commands: a shell invocation of one is a command attempt, never an answer. */
export const SPEC_READ_OPS = ["where", "map", "toc", "read", "impact"] as const;
export type SpecReadOp = (typeof SPEC_READ_OPS)[number];
const SPEC_READ_OP_SET = new Set<string>(SPEC_READ_OPS);

/** One `spec` tool call or one identifiable shell invocation of a reading command. */
export interface SpecCall {
  /** Internal order: the result entry's index, or the call's when it holds no result. */
  order: number;
  /** When the event was recorded (result time when held, else call time), ISO 8601 UTC. */
  at?: string;
  source: "tool" | "command";
  /** The reading command the call or invocation named, when it named one. */
  op?: SpecReadOp;
  /** `unconfirmed` is a pure single command that ran; a tool answer is never unconfirmed, a command is never answered. */
  outcome: "answer" | "failure" | "unknown" | "unconfirmed";
  /** For session history only. Both are still unknown in Project Spec. */
  commandUnknown?: "missing" | "mixed";
  /** A tool answer only: what that one result delivered. Never filled from a command. */
  delivered?: readonly { id: string; kind: DeliveryKind }[];
}

/** A confirmed edit or write of a file under the spec's drafts folder: an attempt, never an update. */
export const isDraftPath = (path: string): boolean => path.startsWith(".sova/spec/drafts/");

/** One passage a spec tool result delivered for a promise. */
export interface SpecDelivery {
  /** The tool result entry's index on the branch: the session's recorded order decides before/after. */
  order: number;
  kind: DeliveryKind;
  /** When the session recorded the result, ISO 8601 UTC, when it had a time. */
  at?: string;
  /** The record's version as the result carried it (its `agreed.at`), when it carried one. */
  version?: string;
}

/** What one spec tool result delivered, and whether the whole answer was captured. */
export interface SpecAnswerScan {
  /** The read's requested id: only a complete read of that record can be a full capture for it. */
  requestedId?: string;
  deliveries: Map<string, DeliveryKind>;
  versions: Map<string, string>;
  /** A successful, complete read: parsed whole, not paged or refused, with every delivered item complete. */
  fullCapture: boolean;
  /** The result held a finished spec answer; false for a refusal, error, cut or unreadable answer. */
  answered: boolean;
  /** A cut, paged-off, unreadable or malformed capture: unknown, never an explicit failure. */
  incomplete: boolean;
}

/** A read is evidence when it finished a page: a complete answer, or a next-page answer with its token.
    A refusal, an error or any other non-zero exit is a failed read, never evidence. */
export const successfulRead = (status: unknown, exit: unknown, next?: unknown): boolean =>
  (status === "done" && exit === 0) || (status === "more" && exit === 1 && typeof next === "string" && next.length > 0);

/** One confirmed edit result: the project-relative file it names and the order the session recorded it. */
export interface SessionEdit {
  /** The edit result's entry index: an edit happened when its result arrived, never when its call was written. */
  order: number;
  at: number;
  iso: string;
  tool: string;
  path: string;
}

/** A confirmed edit result that cannot be charged to a promise: no path, no time, or outside the project. */
export interface UnresolvedEdit {
  order: number;
  at?: number;
  why: "no-path" | "no-time" | "outside-project";
}

/** An edit call whose result the saved record does not hold: it may or may not have happened. */
export interface UnconfirmedEdit {
  order: number;
  at: number | null;
  path: string | null;
  tool: string;
}

/** A session file's record as this reader needs it: the header, the active branch, and whether the file is malformed. */
export interface SessionRecord {
  header: HHeader | null;
  branch: HEntry[];
  /** A line that is not JSON: the saved record is cut short or corrupt, so an absent result proves nothing. */
  torn: boolean;
}

export interface SpecActivityDeps {
  listSessions(): Promise<readonly SessionSummary[]>;
  readSession(path: string): Promise<SessionRecord>;
}

/** The live sources: the server's session index and the neutral pi reader, loaded only when called. */
export const liveSources: SpecActivityDeps = {
  listSessions: async () => (await import("./sessions-index")).listSessions(),
  readSession: readSessionRecord,
};

/** Read one session file whole, through the neutral reader, and say whether a line is malformed. */
export async function readSessionRecord(path: string): Promise<SessionRecord> {
  const text = await readFile(path, "utf8");
  const parsed = await parsePiBranchYielding(text);
  return { header: parsed.header, branch: parsed.branch, torn: malformedLine(text) };
}

/** Whether any non-blank line is not JSON: the saved record is cut short or corrupt. */
export function malformedLine(text: string): boolean {
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    try {
      JSON.parse(line);
    } catch {
      return true;
    }
  }
  return false;
}

/** The selected half-open UTC interval. A bare date is midnight UTC. */
export function intervalOf(since: string, until: string): { sinceMs: number; untilMs: number } | null {
  const parse = (s: string): number | null => {
    const t = /^\d{4}-\d{2}-\d{2}$/.test(s) ? Date.parse(`${s}T00:00:00.000Z`) : Date.parse(s);
    return Number.isFinite(t) ? t : null;
  };
  const a = parse(since), b = parse(until);
  return a === null || b === null || a >= b ? null : { sinceMs: a, untilMs: b };
}

/** A project-relative path with `/` separators and no leading `./`. */
export function specPath(path: string): string {
  let p = posix.normalize(path.replace(/\\/g, "/"));
  while (p.startsWith("./")) p = p.slice(2);
  return p;
}

const outward = (p: string): boolean => p === "" || p === ".." || p.startsWith("../");

/**
 * One project-relative path for an edit, or null. Resolve the path against the session's actual
 * worktree/cwd, then keep it only when it lands inside the project root; when the session runs in a
 * project worktree, the same relative layout inside its cwd is the project's path. The path as
 * written is never a candidate by itself, so `/A/sub` plus `x` is `sub/x`, not also `x`.
 */
export function editPath(path: string, cwd: string | undefined, root: string, worktree: boolean): string | null {
  const abs = isAbsolute(path) ? resolvePath(path) : cwd ? resolvePath(cwd, path) : null;
  if (!abs) return null;
  const under = (base: string): string | null => {
    const rel = specPath(relative(base, abs));
    return outward(rel) ? null : rel;
  };
  return under(root) ?? (worktree && cwd ? under(cwd) : null);
}

/** A result's answer text: its text blocks joined as the tool wrote them. */
export function answerText(h: HEntry): string {
  if (h.kind !== "tool-result") return "";
  return h.blocks
    .filter((b): b is Extract<HBlock, { type: "text" }> => b.type === "text")
    .map((b) => b.text)
    .join("\n");
}

const agreedAt = (v: unknown): string | undefined => {
  const a = (v as { agreed?: unknown } | null)?.agreed;
  const at = (a as { at?: unknown } | null)?.at;
  return typeof at === "string" && at.trim() ? at : undefined;
};

const STRENGTH: Record<DeliveryKind, number> = { "title-only": 1, clipped: 2, whole: 3 };

function offer(map: Map<string, DeliveryKind>, versions: Map<string, string>, id: unknown, kind: DeliveryKind, version?: string): void {
  if (typeof id !== "string" || !id) return;
  const old = map.get(id);
  if (!old || STRENGTH[kind] > STRENGTH[old]) {
    map.set(id, kind);
    if (version) versions.set(id, version);
  } else if (version && !versions.has(id)) versions.set(id, version);
}

const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

/** The spec reading command named by a tool argument or shell word, or undefined. */
const readOpOf = (v: unknown): SpecReadOp | undefined => typeof v === "string" && SPEC_READ_OP_SET.has(v) ? (v as SpecReadOp) : undefined;

/** Node options that take the next word as their value. */
const RUNNER_VALUE_OPTIONS = new Set(["--import", "--require", "-r", "--loader", "--experimental-loader", "--env-file", "--conditions", "-C"]);
const SHELL_PREFIX = new Set(["exec", "command", "time", "env", "nohup", "sudo", "do", "then", "else", "elif", "if", "while", "until", "for", "in", "!"]);
const PACKAGE_RUNNERS = new Set(["pnpm", "yarn", "npm", "npx", "bunx"]);
const JS_RUNNERS = new Set(["node", "bun", "deno", "tsx", "ts-node"]);

/**
 * Where a simple command actually runs `sova-spec.mjs`, or -1. Assignments and shell prefixes are
 * skipped; a script handed to echo, printf or cat is data, not a run.
 */
function specScriptAt(words: readonly string[]): number {
  let i = 0;
  for (;;) {
    const w = words[i];
    if (w === undefined) return -1;
    if (/^[A-Za-z_]\w*=/.test(w) || SHELL_PREFIX.has(w)) {
      i++;
      continue;
    }
    if (PACKAGE_RUNNERS.has(w)) {
      i++;
      while (i < words.length && (["exec", "dlx", "run"].includes(words[i]!) || words[i]!.startsWith("-"))) i++;
      continue;
    }
    break;
  }
  if (i >= words.length) return -1;
  if (JS_RUNNERS.has(words[i]!)) {
    i++;
    while (i < words.length && words[i]!.startsWith("-")) i += RUNNER_VALUE_OPTIONS.has(words[i]!) ? 2 : 1;
  }
  return words[i] && /(?:^|\/)sova-spec\.mjs$/.test(words[i]!) ? i : -1;
}

interface CommandReads {
  ops: SpecReadOp[];
  /** The same bash call also ran something that is not a reading invocation; its result cannot be charged to the read. */
  other: boolean;
}

/** The identifiable reading invocations in one shell call, and whether other simple commands shared it. */
function commandReads(command: unknown): CommandReads {
  const out: CommandReads = { ops: [], other: false };
  if (typeof command !== "string" || !command) return out;
  for (const words of simpleCommands(command)) {
    if (!words.length) continue;
    const at = specScriptAt(words);
    if (at < 0) {
      out.other = true;
      continue;
    }
    const op = readOpOf(words[at + 1]);
    if (op) out.ops.push(op);
    else out.other = true;
  }
  return out;
}

/** Every identifiable reading invocation in one shell command, in the order the command spells them. */
export function commandReadOps(command: unknown): SpecReadOp[] {
  return commandReads(command).ops;
}

/**
 * The shell result a command attempt left. One bash result is one output stream: a single invocation
 * that is the only command can be failed (error/non-zero) or unconfirmed (returned); when several
 * invocations or an unrelated command share the call, none can be charged the result, so each is
 * unknown, never all failed. An invocation with no result is unknown. The output is never split or
 * read as an answer.
 */
function commandOutcome(h: HEntry | undefined, reads: CommandReads): Pick<SpecCall, "outcome" | "commandUnknown"> {
  if (h?.kind !== "tool-result") return { outcome: "unknown", commandUnknown: "missing" };
  if (reads.ops.length !== 1 || reads.other) return { outcome: "unknown", commandUnknown: "mixed" };
  if (h.isError === true) return { outcome: "failure" };
  const details = h.details as { exitCode?: unknown; code?: unknown } | null | undefined;
  const code = typeof details?.exitCode === "number" ? details.exitCode : typeof details?.code === "number" ? details.code : undefined;
  return { outcome: code !== undefined && code !== 0 ? "failure" : "unconfirmed" };
}

/** Pair results before calling: Session requires a later matching bash result, whereas
 * Project keeps its original call-id association and counts. */
export function specCommandCalls(command: unknown, result: HEntry | undefined, order: number, at?: string): SpecCall[] {
  const reads = commandReads(command);
  const outcome = commandOutcome(result, reads);
  return reads.ops.map(op => ({ order, ...(at ? { at } : {}), source: "command", op, ...outcome }));
}

/** A tool result's frequency state: answer, explicit failure, or an unknown capture/missing result. */
function toolCallOutcome(result: { h: HEntry; order: number } | undefined): { outcome: "answer" | "failure" | "unknown"; scan?: SpecAnswerScan } {
  if (!result || result.h.kind !== "tool-result") return { outcome: "unknown" };
  if (result.h.isError === true) return { outcome: "failure" };
  const scan = scanSpecAnswer(answerText(result.h));
  if (scan.answered) return { outcome: "answer", scan };
  return { outcome: scan.incomplete ? "unknown" : "failure" };
}

/** The first-look reading over one session's calls; a confirmed answer wins over an earlier missing attempt. */
export function lookedFirstOf(calls: readonly SpecCall[], firstEditOrder: number | undefined, torn: boolean): SpecLookedFirst {
  if (torn) return "unknown";
  if (firstEditOrder === undefined) return "no-edit";
  const firstAnswer = calls
    .filter((c) => c.source === "tool" && c.outcome === "answer")
    .reduce<SpecCall | undefined>((best, c) => (!best || c.order < best.order ? c : best), undefined);
  if (firstAnswer) return firstAnswer.order < firstEditOrder ? "before" : "after";
  if (calls.some((c) => c.source === "tool" && c.outcome === "unknown")) return "unknown";
  if (calls.some((c) => c.source === "command" && (c.outcome === "unconfirmed" || c.outcome === "unknown"))) return "unknown";
  return "no";
}

/** A safe reason for an unknown first look; never conversation text or a guessed event. */
export function lookedFirstWhyOf(calls: readonly SpecCall[], firstEditOrder: number | undefined, torn: boolean): SpecLookedFirstWhy | undefined {
  if (lookedFirstOf(calls, firstEditOrder, torn) !== "unknown") return undefined;
  if (torn) return "record-cut";
  if (calls.some((c) => c.source === "tool" && c.outcome === "unknown")) return "answer-missing";
  return "command-unconfirmed";
}

/** Where a first user turn falls, relative to the selected interval. */
export function firstTurnOf(firstUserAt: string | undefined, sinceMs: number, untilMs: number): SpecFirstTurn {
  if (!firstUserAt) return "unknown";
  const at = Date.parse(firstUserAt);
  if (!Number.isFinite(at)) return "unknown";
  if (at < sinceMs) return "before";
  return at < untilMs ? "in-period" : "unknown";
}

/** Totals over editing sessions: calls stay apart by kind, and no rate is invented from zero. */
export function useTotalsOf(sessions: readonly SpecActivityUse[]): SpecUseTotals {
  const sum = (of: (u: SpecActivityUse) => number): number => sessions.reduce((n, u) => n + of(u), 0);
  const toolCalls = sum((u) => u.toolCalls);
  return {
    editingSessions: sessions.length,
    resumedSessions: sessions.filter((u) => u.resumed).length,
    zeroCallSessions: sessions.filter((u) => u.zeroCalls).length,
    answeredSessions: sessions.filter((u) => u.looked === true).length,
    lookedFirstSessions: sessions.filter((u) => u.lookedFirst === "before").length,
    lookedFirstUnknown: sessions.filter((u) => u.lookedFirst === "unknown").length,
    draftSessions: sessions.filter((u) => u.draftEdits > 0).length,
    toolCalls,
    toolAnswered: sum((u) => u.toolAnswered),
    toolFailed: sum((u) => u.toolFailed),
    toolUnknown: sum((u) => u.toolUnknown),
    commandAttempts: sum((u) => u.commandAttempts),
    commandFailed: sum((u) => u.commandFailed),
    commandUnknown: sum((u) => u.commandUnknown),
    commandUnconfirmed: sum((u) => u.commandUnconfirmed),
    draftEdits: sum((u) => u.draftEdits),
    answersBeforeFirstEdit: sum((u) => u.answersBeforeFirstEdit),
    mappedPromises: sum((u) => u.mappedPromises),
    rulesBeforeEditing: sum((u) => u.rulesBeforeEditing),
    ruleSessions: sessions.filter((u) => u.rulesBeforeEditing > 0).length,
    averageToolCalls: sessions.length ? toolCalls / sessions.length : null,
  };
}

/**
 * One `spec` tool result's answer, read as deliveries: a read's passages (whole or clipped, with the
 * parts it names), a read's frame passages, and the ids and titles a contents or lookup result lists.
 * An explicit refusal or error is a failure; a cut, paged-off, unreadable or malformed answer is
 * unknown, proving neither a delivery nor its absence. Only a successful, complete read of a record
 * can be that record's full capture.
 */
export function scanSpecAnswer(text: string): SpecAnswerScan {
  const deliveries = new Map<string, DeliveryKind>();
  const versions = new Map<string, string>();
  const empty = (incomplete: boolean, answered = false): SpecAnswerScan => ({ deliveries, versions, fullCapture: false, answered, incomplete });
  if (/\[cut at \d+ bytes:/.test(text)) return empty(true);
  if (text.trim() === NO_SPEC_HERE) return empty(false, true); // a plain answer, not a failed read
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return empty(true);
  }
  if (!json || typeof json !== "object" || Array.isArray(json)) return empty(true);
  const o = json as Record<string, unknown>;
  const command = typeof o.command === "string" ? o.command : "";
  // An explicit refusal or error is a failure, never an unknown capture, whatever its command.
  if (typeof o.status === "string" && (o.status === "refused" || o.status === "error")) return empty(false);
  if (command === "read") {
    if (!successfulRead(o.status, o.exit, o.next)) return empty(true);
    if (!Array.isArray(o.items)) return empty(true);
    const paged = o.next !== undefined && o.next !== null;
    let complete = true;
    for (const item of o.items) {
      if (!item || typeof item !== "object") continue;
      const it = item as Record<string, unknown>;
      const fragment = it.fragment as Record<string, unknown> | undefined;
      const whole = fragment?.complete === true;
      if (!whole) complete = false;
      offer(deliveries, versions, it.id, whole ? "whole" : "clipped", agreedAt(it));
      for (const part of arr(it.parts)) {
        if (part && typeof part === "object") offer(deliveries, versions, (part as Record<string, unknown>).id, "title-only", agreedAt(part));
      }
    }
    const frame = o.frame as Record<string, unknown> | undefined;
    for (const item of arr(frame?.items)) {
      if (item && typeof item === "object") offer(deliveries, versions, (item as Record<string, unknown>).id, "whole", agreedAt(item));
    }
    const requestedId = typeof o.id === "string" && o.id ? o.id : undefined;
    return { ...empty(false, true), fullCapture: complete && !paged && requestedId !== undefined, requestedId };
  }
  if (typeof o.exit === "number" && o.exit !== 0 && o.status !== "more") return empty(false);
  if (command === "toc") {
    const seed = o.seed as Record<string, unknown> | undefined;
    if (seed) offer(deliveries, versions, seed.id, "title-only", agreedAt(seed));
    for (const line of arr(o.lines)) if (line && typeof line === "object") offer(deliveries, versions, (line as Record<string, unknown>).id, "title-only", agreedAt(line));
    return empty(false, true);
  }
  if (command === "where") {
    for (const line of arr(o.lines)) {
      if (!line || typeof line !== "object") continue;
      const l = line as Record<string, unknown>;
      offer(deliveries, versions, l.id, "title-only", agreedAt(l));
      if (l.part && typeof l.part === "object") offer(deliveries, versions, (l.part as Record<string, unknown>).id, "title-only");
    }
    return empty(false, true);
  }
  if (command === "impact") {
    const seed = o.seed as Record<string, unknown> | undefined;
    if (seed) offer(deliveries, versions, seed.id, "title-only", agreedAt(seed));
    for (const line of arr(o.lines)) if (line && typeof line === "object") offer(deliveries, versions, (line as Record<string, unknown>).id, "title-only", agreedAt(line));
    return empty(false, true);
  }
  if (command === "map") {
    const area = o.area as Record<string, unknown> | undefined;
    if (area) offer(deliveries, versions, area.id, "title-only", agreedAt(area));
    for (const line of arr(o.lines)) if (line && typeof line === "object") offer(deliveries, versions, (line as Record<string, unknown>).id, "title-only", agreedAt(line));
    return empty(false, true);
  }
  return empty(false);
}

/**
 * The one classification a row reads. A torn record outranks everything: its saved sequence is cut,
 * so a passage before the edit is still incomplete, never before. Otherwise what the session had
 * before the edit decides, then a delivery that came after it, then a complete read of the promise
 * that held no passage, then unknown. A failed or clipped read is never before.
 */
export function classifyActivity(input: {
  editOrder: number;
  deliveries: readonly Pick<SpecDelivery, "order" | "kind">[];
  fullCaptures: readonly number[];
  recordCutHides: boolean;
}): SpecActivityClass {
  if (input.recordCutHides) return "incomplete-record";
  const before = input.deliveries.filter((d) => d.order < input.editOrder);
  if (before.some((d) => d.kind === "whole")) return "before";
  if (before.some((d) => d.kind === "clipped")) return "partial";
  if (before.some((d) => d.kind === "title-only")) return "title-only";
  if (input.deliveries.some((d) => d.order > input.editOrder)) return "after";
  if (input.fullCaptures.some((o) => o < input.editOrder)) return "none-full-capture";
  return "unknown";
}

const timeOf = (h: HEntry): number | null => {
  if (typeof h.at === "string") {
    const t = Date.parse(h.at);
    if (Number.isFinite(t)) return t;
  }
  const sent = (h as { sentAt?: unknown }).sentAt;
  return typeof sent === "number" && Number.isFinite(sent) ? sent : null;
};

const isoOf = (h: HEntry): string | undefined => {
  const t = timeOf(h);
  return t === null ? undefined : new Date(t).toISOString();
};

const callPath = (args: unknown): string | null => {
  if (!args || typeof args !== "object") return null;
  const path = (args as { path?: unknown }).path;
  return typeof path === "string" && path.trim() ? path : null;
};

/** The mode at a first turn, without the spec minor: major, strict, the other minors, project modes. */
export function modeRest(active: Pick<ModeActive, "mode" | "strict" | "minorModes" | "projectModes">): string {
  return [active.mode, ...(active.strict ? ["strict"] : []), ...active.minorModes.filter((m) => m !== "spec"), ...(active.projectModes ?? []).map((p) => p.id)].join(" · ");
}

/** A character an id token continues through: `promise-10` is not `promise-1` plus `0`. */
const ID_CHAR = /[A-Za-z0-9_./-]/;

/**
 * Whether a text names `id` as its own token. `promise-10` never names `promise-1`, and a sentence
 * period after the id (`promise-b.`) is punctuation, not a longer token.
 */
export function namesToken(text: string, id: string): boolean {
  if (!text || !id) return false;
  for (let i = text.indexOf(id); i >= 0; i = text.indexOf(id, i + 1)) {
    const before = i > 0 ? text[i - 1]! : "";
    const after = text[i + id.length] ?? "";
    if (before && ID_CHAR.test(before)) continue;
    if (!after || !ID_CHAR.test(after)) return true;
    if (after === ".") {
      const next = text[i + id.length + 1] ?? "";
      if (!next || !ID_CHAR.test(next)) return true;
    }
  }
  return false;
}

/**
 * Whether a promise existed at an edit, from the per-file first mapping the landed history recorded:
 * true when that file already mapped the promise at the edit; false when the promise is known earlier
 * but the edited file only mapped later; unknown (null) when no landed mapping covers the edit's time.
 */
export function preExistingAt(
  mappedSince: readonly { file: string; revision: string; at: string }[] | undefined,
  path: string,
  editAt: number,
): boolean | null {
  if (!mappedSince) return null;
  const entries = mappedSince.flatMap((e) => {
    const at = Date.parse(e.at);
    return typeof e.file === "string" && e.file && Number.isFinite(at) ? [{ file: specPath(e.file), at }] : [];
  });
  const edited = specPath(path);
  if (entries.some((e) => e.file === edited && e.at <= editAt)) return true;
  return entries.some((e) => e.at <= editAt) ? false : null;
}

/** The parent chat or the worker as its own actor; labels and keys are assigned by the answer, never here. */
export function actorKind(s: SessionSummary): "parent" | "worker" {
  return s.workerSession === true || s.workerOf !== undefined ? "worker" : "parent";
}

/**
 * The project's own sessions: only those whose own record places them in this project. A worker is
 * never inherited from its parent's project; a worker whose own ownership is unknown is returned
 * apart, never borrowed, and a session of another project is not returned at all.
 */
export function projectSessions(all: readonly SessionSummary[], projectId: string): { included: SessionSummary[]; ownershipUnknown: SessionSummary[] } {
  const included = all.filter((s) => s.project?.projectId === projectId);
  const ids = new Set(included.map((s) => s.id));
  const ownershipUnknown = all.filter((s) => s.project === undefined && s.workerOf?.id !== undefined && ids.has(s.workerOf.id) && actorKind(s) === "worker");
  return { included, ownershipUnknown };
}

interface ScannedSession {
  torn: boolean;
  edits: SessionEdit[];
  unresolvedEdits: UnresolvedEdit[];
  unconfirmedEdits: UnconfirmedEdit[];
  unconfirmedSpec: number[];
  /** Every spec tool call and identifiable reading command invocation, in recorded order. */
  specCalls: SpecCall[];
  workerRefs: { ref: string; at: number | null }[];
  /** The first user turn and the mode recorded before it; absent when not recorded. */
  firstUserAt?: string;
  modeAtFirstUser?: { spec: boolean; rest: string };
  /** Promise ids the first user turn names exactly; ids only, never the brief's words. */
  briefNames: string[];
  deliveries: Map<string, SpecDelivery[]>;
  /** The orders of complete reads: any one before an edit, with no passage for the promise, is its none. */
  fullCaptures: number[];
  decisions: ExtractedDecision[];
}

/** Read one session's branch into the projections the rows need. The branch does not leave this call. */
export function scanSession(s: SessionSummary, record: SessionRecord, root: string, promiseIds: readonly string[] = []): ScannedSession {
  const cwd = record.header?.cwd ?? s.cwd;
  const worktree = s.project?.kind === "coding" || s.project?.kind === "folder";
  const calls = new Map<string, { name: string; args: unknown; order: number; at: number | null }>();
  const results = new Map<string, { h: HEntry; order: number }>();
  const branch = record.branch;
  for (let i = 0; i < branch.length; i++) {
    const h = branch[i]!;
    if (h.kind === "assistant") {
      for (const b of h.blocks) {
        if (b.type !== "toolCall" || typeof b.id !== "string" || calls.has(b.id)) continue;
        calls.set(b.id, { name: b.name, args: b.arguments, order: i, at: timeOf(h) });
      }
    } else if (h.kind === "tool-result" && typeof h.callId === "string" && !results.has(h.callId)) {
      results.set(h.callId, { h, order: i });
    }
  }

  const firstUserIndex = branch.findIndex((h) => h.kind === "user");
  const specCalls: SpecCall[] = [];
  for (const [callId, call] of calls) {
    const result = results.get(callId);
    const at = result ? isoOf(result.h) : call.at === null ? undefined : new Date(call.at).toISOString();
    if (call.name === SPEC_TOOL_NAME) {
      const { outcome, scan } = toolCallOutcome(result);
      const op = readOpOf((call.args as { op?: unknown } | null)?.op);
      specCalls.push({
        order: result?.order ?? call.order,
        ...(at ? { at } : {}),
        source: "tool",
        ...(op ? { op } : {}),
        outcome,
        ...(outcome === "answer" && scan ? { delivered: [...scan.deliveries].map(([id, kind]) => ({ id, kind })) } : {}),
      });
    } else if (call.name === "bash") {
      const command = (call.args as { command?: unknown } | null)?.command;
      for (const c of specCommandCalls(command, result?.h, result?.order ?? call.order, at)) specCalls.push(c);
    }
  }
  specCalls.sort((a, b) => a.order - b.order);
  const firstUser = firstUserIndex >= 0 ? branch[firstUserIndex]! : null;
  const firstUserAt = firstUser ? isoOf(firstUser) : undefined;
  const firstUserText =
    firstUser && firstUser.kind === "user"
      ? firstUser.blocks
          .filter((b): b is Extract<HBlock, { type: "text" }> => b.type === "text")
          .map((b) => b.text)
          .join("\n")
      : "";
  const briefNames = firstUserText ? promiseIds.filter((id) => namesToken(firstUserText, id)) : [];
  let modeAtFirstUser: { spec: boolean; rest: string } | undefined;
  for (let i = firstUserIndex - 1; i >= 0 && !modeAtFirstUser; i--) {
    const h = branch[i]!;
    if (h.kind !== "state" || h.key !== "mode") continue;
    const active = normalizeActive((h.data as { active?: unknown } | null)?.active);
    if (active) modeAtFirstUser = { spec: active.minorModes.includes("spec"), rest: modeRest(active) };
  }

  const edits: SessionEdit[] = [];
  const unresolvedEdits: UnresolvedEdit[] = [];
  const unconfirmedEdits: UnconfirmedEdit[] = [];
  const workerRefs: { ref: string; at: number | null }[] = [];
  for (let i = 0; i < branch.length; i++) {
    const h = branch[i]!;
    for (const ref of entryFacts(h).refs) workerRefs.push({ ref, at: timeOf(h) });
    if (h.kind !== "tool-result" || !EDIT_TOOLS.has(h.tool ?? "") || h.isError === true) continue;
    const call = h.callId ? calls.get(h.callId) : undefined;
    const written = call ? callPath(call.args) : null;
    const at = timeOf(h);
    if (at === null) {
      unresolvedEdits.push({ order: i, why: "no-time" });
      continue;
    }
    if (!written) {
      unresolvedEdits.push({ order: i, at, why: "no-path" });
      continue;
    }
    const path = editPath(written, cwd, root, worktree);
    if (!path) {
      unresolvedEdits.push({ order: i, at, why: "outside-project" });
      continue;
    }
    edits.push({ order: i, at, iso: new Date(at).toISOString(), tool: h.tool ?? "edit", path });
  }
  for (const [callId, call] of calls) {
    if (!EDIT_TOOLS.has(call.name) || results.has(callId)) continue;
    const written = callPath(call.args);
    unconfirmedEdits.push({ order: call.order, at: call.at, path: written ? editPath(written, cwd, root, worktree) : null, tool: call.name });
  }

  const deliveries = new Map<string, SpecDelivery[]>();
  const fullCaptures: number[] = [];
  const decisions: ExtractedDecision[] = [];
  const unconfirmedSpec: number[] = [];
  for (const [callId, call] of calls) if (call.name === SPEC_TOOL_NAME && !results.has(callId)) unconfirmedSpec.push(call.order);

  for (let i = 0; i < branch.length; i++) {
    const h = branch[i]!;
    if (h.kind !== "tool-result") continue;
    if (h.tool === SPEC_TOOL_NAME) {
      if (h.isError === true) continue; // a failed read never reads as before
      const scan = scanSpecAnswer(answerText(h));
      if (!scan.answered) continue; // a refused, failed, paged-off, cut or unreadable call delivers nothing
      const at = isoOf(h);
      for (const [id, kind] of scan.deliveries) {
        const version = scan.versions.get(id);
        const list = deliveries.get(id) ?? [];
        list.push({ order: i, kind, ...(at ? { at } : {}), ...(version ? { version } : {}) });
        deliveries.set(id, list);
      }
      if (scan.fullCapture) fullCaptures.push(i);
    } else if (h.tool === ALIGN_TOOL) {
      if (h.isError === true) continue;
      decisions.push(...decisionsFromDetails(h.details, s.id));
    }
  }

  return { torn: record.torn, edits, unresolvedEdits, unconfirmedEdits, unconfirmedSpec, specCalls, workerRefs, firstUserAt, modeAtFirstUser, briefNames, deliveries, fullCaptures, decisions };
}

/** The promises one session maps at its first lifetime edit of each, and those with a relevant rule before it. */
function sessionMappedRules(scan: ScannedSession, promises: SpecActivityQuery["promises"]): { mapped: number; before: number } {
  let mapped = 0;
  let before = 0;
  for (const promise of promises) {
    const edit = scan.edits.find((e) => promise.code.includes(e.path));
    if (!edit) continue;
    mapped++;
    const deliveries = scan.deliveries.get(promise.id) ?? [];
    const recordCutHides = scan.torn || scan.unconfirmedSpec.some((o) => o < edit.order);
    const classification = classifyActivity({ editOrder: edit.order, deliveries, fullCaptures: scan.fullCaptures, recordCutHides });
    if (preExistingAt(promise.mappedSince, edit.path, edit.at) === true && classification === "before") before++;
  }
  return { mapped, before };
}

/** An internal decision projection: the durable id and the session stay here, never on the wire. */
export interface ExtractedDecision {
  /** Internal identity: a durable decision id, or a session-scoped legacy key. Never returned. */
  key: string;
  durableId?: string;
  statement?: string;
  statementGap?: "legacy";
  ask?: string;
  chosenOption?: string;
  basis: SpecRecordedDecision["basis"];
  rule?: string;
  by?: string;
  recordedBy?: string;
  at: string;
  reason?: string;
  reasonBy?: string;
  recommendation?: string;
  rationale?: string;
  recommendedBy?: string;
  decidedByModel?: string;
  recordedByModel?: string;
  supersedesDurable?: string;
  promise: string | null;
}

/** Local ids, home paths and newlines are never project-safe: a stored value carrying one is withheld. */
const LOCAL_TOKEN = /(?:^|[^A-Za-z0-9_])(?:ag|al|sess)[_-][A-Za-z0-9_-]{1,}/i;
const UUID_TOKEN = /\b[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}\b/i;
const SESSION_REF = /(?:^|[^A-Za-z0-9_])(?:pi-)?session:/i;
const WHO_START = /^(?:dec_|ag_|al_|session[_-])/i;
// A private home path however Markdown, quotes or a label wrap it (the core fields.mjs HOME_PATH). A path inside
// a project or a route is none. The server's wider local folders keep their original start/whitespace boundary,
// so `/var/log` or `/users/{id}` in backticks stays ordinary project text, as in the core.
const HOME_PATH = /(?<![A-Za-z0-9./~\]})@#-])(?:~\/|\/(?:home|Users)\/)|(?<![A-Za-z0-9])[A-Za-z]:[\\/]+Users[\\/]|\bfile:\/\/[^/\s]*\/(?:home|Users)\//;
const LOCAL_PATH = /(?:^|\s)(?:~\/|\/(?:home|Users|tmp|var|private|opt|mnt|Volumes)\/)/;
const privatePath = (s: string): boolean => HOME_PATH.test(s) || LOCAL_PATH.test(s);
const CONTROL = /[\0-\x08\x0b-\x1f\x7f\r\n]/;

/** Free project-safe text, or undefined when it carries a newline, control, local id, session ref or home path. */
export function safeDecisionText(v: unknown): string | undefined {
  if (typeof v !== "string") return undefined;
  const s = v.trim();
  if (!s || CONTROL.test(s) || SESSION_REF.test(s) || UUID_TOKEN.test(s) || privatePath(s) || LOCAL_TOKEN.test(s)) return undefined;
  return s;
}

/** A person's or recorder's name: free text, never a local id or a path. */
export function safeDecisionName(v: unknown): string | undefined {
  const s = safeDecisionText(v);
  return s && !/[/~]/.test(s) && !WHO_START.test(s) ? s : undefined;
}

const MODEL_ID = /^[A-Za-z0-9][A-Za-z0-9._:/@-]{0,127}$/;
/** A recorded model id: one project-safe token, never guessed from a session or settings. */
export function safeDecisionModel(v: unknown): string | undefined {
  const s = safeDecisionText(v);
  return s && MODEL_ID.test(s) && !WHO_START.test(s) ? s : undefined;
}

/** Who recommended or supplied a reason: a recorded person's name or a model id. */
function safeDecisionAttribution(v: unknown): string | undefined {
  return safeDecisionModel(v) ?? safeDecisionName(v);
}

/** The v2 tradeoff fields on a recorded alignment decision (all optional, all project-safe). */
type DecisionTradeoffs = {
  reasonBy?: unknown;
  recommendation?: unknown;
  rationale?: unknown;
  recommendedBy?: unknown;
  decidedByModel?: unknown;
  recordedByModel?: unknown;
};

/** A record id or a target: one word, no space or control, no local id or home path. */
export function safeDecisionId(v: unknown): string | undefined {
  if (typeof v !== "string") return undefined;
  const s = v.trim();
  if (!s || s.length > 200 || /[\s\0-\x1f\x7f]/.test(s) || /pi-session:/i.test(s) || privatePath(s) || LOCAL_TOKEN.test(s)) return undefined;
  return s;
}

const safeDecisionAt = (v: unknown): string | undefined => {
  if (typeof v !== "string") return undefined;
  const t = Date.parse(v);
  return Number.isFinite(t) ? new Date(t).toISOString() : undefined;
};

/**
 * The recorded decisions one `align` tool result carries, from its newest document snapshot: the
 * current decision and its replacement history (oldest first). Only the fields the spec may keep:
 * no quote, transcript, title, summary, topic, context, session id or entry id. A legacy decision
 * (no durable id) is kept apart with no statement: its text may literally be a private message. Every
 * other value is mapped at this boundary through the safe projection; an unsafe stored value is
 * withheld, never copied to the page.
 */
export function decisionsFromDetails(details: unknown, sessionKey: string): ExtractedDecision[] {
  const normalized = normalizeAlignDetails(details);
  if (!normalized?.doc) return [];
  const out = new Map<string, ExtractedDecision>();
  const add = (d: AlignDecision, questionId: string, named: unknown): void => {
    if (d.id === undefined) {
      const at = safeDecisionAt(d.at);
      if (!at) return;
      const basis = d.by === "user" ? "stated" : "accepted-recommendation";
      const key = `legacy\0${sessionKey}\0${questionId}\0${at}\0${basis}`;
      if (!out.has(key)) out.set(key, { key, statementGap: "legacy", basis, at, promise: safeDecisionId(named) ?? null });
      return;
    }
    const id = safeDecisionId(d.id);
    const at = safeDecisionAt(d.at);
    if (!id || !at || out.has(id)) return;
    const statement = safeDecisionText(d.text);
    const ask = safeDecisionText(d.ask);
    const chosenOption = safeDecisionText(d.chosenOption);
    const rule = safeDecisionText(d.rule);
    const by = safeDecisionName(d.by);
    const recordedBy = safeDecisionName(d.recordedBy);
    const reason = safeDecisionText(d.reason);
    const dv = d as AlignDecision & DecisionTradeoffs;
    const reasonBy = reason ? safeDecisionAttribution(dv.reasonBy) : undefined;
    const recommendation = safeDecisionText(dv.recommendation);
    const rationale = recommendation ? safeDecisionText(dv.rationale) : undefined;
    const recommendedBy = recommendation ? safeDecisionModel(dv.recommendedBy) : undefined;
    const basis = d.basis ?? "unknown";
    const decidedByModel = basis === "delegated" || basis === "automatic" ? safeDecisionModel(dv.decidedByModel) : undefined;
    const recordedByModel = safeDecisionModel(dv.recordedByModel);
    const supersedes = safeDecisionId(d.supersedes);
    const target = safeDecisionId(d.target);
    out.set(id, {
      key: id,
      durableId: id,
      ...(statement ? { statement } : {}),
      ...(ask ? { ask } : {}),
      ...(chosenOption ? { chosenOption } : {}),
      basis,
      ...(rule ? { rule } : {}),
      ...(by ? { by } : {}),
      ...(recordedBy ? { recordedBy } : {}),
      at,
      ...(reason ? { reason } : {}),
      ...(reasonBy ? { reasonBy } : {}),
      ...(recommendation ? { recommendation } : {}),
      ...(rationale ? { rationale } : {}),
      ...(recommendedBy ? { recommendedBy } : {}),
      ...(decidedByModel ? { decidedByModel } : {}),
      ...(recordedByModel ? { recordedByModel } : {}),
      ...(supersedes ? { supersedesDurable: supersedes } : {}),
      promise: target ?? null,
    });
  };
  for (const q of normalized.doc.questions) {
    for (const d of q.decisionHistory ?? []) add(d, q.id, q.spec);
    if (q.decision) add(q.decision, q.id, q.spec);
  }
  return [...out.values()];
}

const countClasses = (): Record<SpecActivityClass, number> => Object.fromEntries(ACTIVITY_CLASSES.map((c) => [c, 0])) as Record<SpecActivityClass, number>;

const notReadAnswer = (since: string, until: string, why: string): SpecActivityAnswer => ({
  activity: { read: "not-read", why, interval: { since, until, bounds: "[)" }, adoption: [], rows: [], mappingGaps: [], actors: [], unread: [], unknownFirstTurn: [], use: { read: "not-read", why } },
  decisions: { read: "not-read", why },
});

interface State {
  /** Internal identity: a session id or a parent's worker reference. Never returned. */
  key: string;
  kind: "parent" | "worker";
  parentId?: string;
  firstEdit: number;
  scan?: ScannedSession;
  why?: SpecActivityUnread["why"];
  needed: boolean;
  /** Its first user turn is in the interval: it is in the Spec adoption and rule-use denominator. */
  adoption: boolean;
}

/** Resolve a parent's worker reference against the listed sessions: a path first, then a bare id. */
function resolveWorkerRef(ref: string, all: readonly SessionSummary[], byId: ReadonlyMap<string, SessionSummary>): SessionSummary | undefined {
  const clean = ref.trim();
  if (!clean) return undefined;
  if (clean.includes("/")) {
    let canonical = clean;
    try {
      canonical = canonicalPath(clean);
    } catch {
      canonical = clean;
    }
    return all.find((s) => s.path === canonical || s.path === clean);
  }
  return byId.get(clean);
}

/**
 * One project's local activity for the selected UTC interval. The caller supplies the project and its
 * current promises; the reader resolves the project's own sessions from the session index, reads each
 * saved record in place, and answers typed rows, mapping gaps, the groups and the recorded decisions.
 * It never throws for one unreadable session: that session is `unread`.
 */
export async function readSpecActivity(query: SpecActivityQuery, deps: SpecActivityDeps = liveSources): Promise<SpecActivityAnswer> {
  const bounds = intervalOf(query.since, query.until);
  if (!bounds) return notReadAnswer(query.since, query.until, "The interval's start must be before its end, as UTC dates or times.");
  const root = resolvePath(query.projectRoot);
  try {
    if (!(await stat(root)).isDirectory()) return notReadAnswer(query.since, query.until, "This project's folder is not a folder on this host.");
  } catch {
    return notReadAnswer(query.since, query.until, "This project's folder is not on this host.");
  }

  let sessions: readonly SessionSummary[];
  try {
    sessions = await deps.listSessions();
  } catch {
    return notReadAnswer(query.since, query.until, "This project's session list could not be read on this host.");
  }

  const own = projectSessions(sessions, query.projectId);
  if (own.included.length === 0 && own.ownershipUnknown.length === 0) {
    return notReadAnswer(query.since, query.until, "This project has no local sessions on this host, so its activity was not read.");
  }
  const active = (s: SessionSummary): boolean => {
    const last = Date.parse(s.lastActiveAt);
    const born = Date.parse(s.createdAt);
    return (Number.isNaN(last) || last >= bounds.sinceMs) && (Number.isNaN(born) || born < bounds.untilMs);
  };
  const candidates = own.included.filter(active);
  const unknownOwnership = own.ownershipUnknown.filter(active);
  const promises = query.promises.map((p) => ({ ...p, code: p.code.map(specPath).filter((c) => !outward(c)) })).filter((p) => p.id);

  // Each record is read and projected inside this callback. Only the projection leaves it: no branch,
  // no history entry and no whole session file outlives the callback.
  const projections = await mapLimit(candidates, SESSION_READ_LIMIT, async (session) => {
    try {
      const record = await deps.readSession(session.path);
      return { session, scan: scanSession(session, record, root, promises.map((p) => p.id)) } as const;
    } catch (err) {
      const why: SpecActivityUnread["why"] = (err as NodeJS.ErrnoException)?.code === "ENOENT" ? "session-missing" : "session-unreadable";
      return { session, why } as const;
    }
  });

  const readable = projections.filter((p) => "scan" in p).length;
  // When every candidate's record is unreadable the whole read is not-read, but its actors and
  // reasons still leave: the page discloses who could not be placed, never an empty zero.
  const unreadOnlyWhy = candidates.length > 0 && readable === 0
    ? (() => {
        const missing = projections.filter((p) => "why" in p && p.why === "session-missing").length;
        return missing === projections.length
          ? `None of this project's ${projections.length} sessions could be read on this host: the session files are gone.`
          : `None of this project's ${projections.length} sessions could be read on this host: the session files are gone or unreadable.`;
      })()
    : null;

  const states = new Map<string, State>();
  for (const p of projections) {
    if ("why" in p) {
      states.set(p.session.id, { key: p.session.id, kind: actorKind(p.session), parentId: p.session.workerOf?.id, firstEdit: Infinity, why: p.why, needed: true, adoption: false });
      continue;
    }
    const scan = p.scan;
    const confirmed = scan.edits.filter((e) => e.at >= bounds.sinceMs && e.at < bounds.untilMs);
    const unresolved = scan.unresolvedEdits.filter((e) => e.at === undefined || (e.at >= bounds.sinceMs && e.at < bounds.untilMs));
    const unconfirmed = scan.unconfirmedEdits.filter((e) => e.at === null || (e.at >= bounds.sinceMs && e.at < bounds.untilMs));
    const times = [...confirmed.map((e) => e.at), ...unresolved.flatMap((e) => (e.at === undefined ? [] : [e.at])), ...unconfirmed.flatMap((e) => (e.at === null ? [] : [e.at]))];
    const firstUserMs = scan.firstUserAt ? Date.parse(scan.firstUserAt) : NaN;
    const adoption = Number.isFinite(firstUserMs) && firstUserMs >= bounds.sinceMs && firstUserMs < bounds.untilMs;
    states.set(p.session.id, {
      key: p.session.id,
      kind: actorKind(p.session),
      parentId: p.session.workerOf?.id,
      firstEdit: times.length ? Math.min(...times) : Infinity,
      scan,
      needed: adoption || scan.firstUserAt === undefined || confirmed.length > 0 || unresolved.length > 0 || unconfirmed.length > 0,
      adoption,
    });
  }
  for (const session of unknownOwnership) {
    states.set(session.id, { key: session.id, kind: "worker", parentId: session.workerOf?.id, firstEdit: Infinity, why: "session-ownership-unknown", needed: true, adoption: false });
  }

  // A worker named by its parent's own record is a candidate even when its file is gone. Resolve the
  // reference against the listing; an unresolved one is unread, never a zero and never the parent's edit.
  const byId = new Map(sessions.map((s) => [s.id, s]));
  const refs = new Set<string>();
  for (const p of projections) {
    const scan = "scan" in p ? p.scan : undefined;
    if (!scan) continue;
    for (const { ref, at } of scan.workerRefs) {
      if (at !== null && at < bounds.sinceMs) continue;
      if (refs.has(ref)) continue;
      refs.add(ref);
      const resolved = resolveWorkerRef(ref, sessions, byId);
      if (resolved) {
        if (states.has(resolved.id)) continue;
        if (resolved.project?.projectId !== undefined) continue; // another project's own session
        states.set(resolved.id, { key: resolved.id, kind: "worker", parentId: resolved.workerOf?.id ?? p.session.id, firstEdit: Infinity, why: "session-ownership-unknown", needed: true, adoption: false });
      } else {
        states.set(`ref:${ref}`, { key: `ref:${ref}`, kind: "worker", parentId: p.session.id, firstEdit: Infinity, why: "session-missing", needed: true, adoption: false });
      }
    }
  }

  // Every needed worker's parent is an actor of this answer when it is the same project's own session:
  // a parent with no edits is still an actor so the relationship has a key to point at.
  for (let grew = true; grew; ) {
    grew = false;
    for (const state of states.values()) {
      if (!state.needed || !state.parentId) continue;
      const parent = states.get(state.parentId);
      if (parent && !parent.needed) {
        parent.needed = true;
        grew = true;
      }
    }
  }

  const order = [...states.values()].filter((s) => s.needed).sort((a, b) => a.firstEdit - b.firstEdit || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  const actorByKey = new Map<string, SpecActivityActor>();
  let workerNumber = 0;
  for (let i = 0; i < order.length; i++) {
    const s = order[i]!;
    actorByKey.set(s.key, { key: `a${i + 1}`, kind: s.kind, label: s.kind === "worker" ? `Worker ${++workerNumber}` : "Chat" });
  }
  for (const s of order) {
    const actor = actorByKey.get(s.key)!;
    const parent = s.parentId ? actorByKey.get(s.parentId) : undefined;
    if (s.kind === "worker" && parent) actor.parent = parent.key;
  }

  // No record could be read: keep every unread actor and its reason, listed apart, and still answer not-read.
  if (unreadOnlyWhy) {
    const unread: SpecActivityUnread[] = order.flatMap((s) => (s.why ? [{ actor: actorByKey.get(s.key)!, why: s.why }] : []));
    return {
      activity: { read: "not-read", why: unreadOnlyWhy, interval: { since: query.since, until: query.until, bounds: "[)" }, adoption: [], rows: [], mappingGaps: [], actors: [], unread, unknownFirstTurn: [], use: { read: "not-read", why: unreadOnlyWhy } },
      decisions: { read: "not-read", why: unreadOnlyWhy },
    };
  }

  const pendingAdoption: Omit<SpecAdoption, "id">[] = [];
  const pendingRows: Omit<SpecActivityRow, "id">[] = [];
  const pendingGaps: Omit<SpecActivityMappingGap, "id">[] = [];
  const unread: SpecActivityUnread[] = [];
  const actorIndex = new Map(order.map((s, i) => [s.key, i]));
  const actorKeyIndex = new Map(order.map((s, i) => [actorByKey.get(s.key)!.key, i]));

  // A planning-only chat may record a decision and no edit: decisions are collected from every
  // readable session of the project, never only from the actors an edit made.
  // Baton sessions are never a source of project decisions: a feature request chat records the
  // owner's own answers under the same `align` tool name, and those words are theirs, not project
  // evidence. Excluded by the session's own organizational/baton identity, failing closed when the
  // feature-chat store cannot say.
  const carriesProjectDecisions = (s: SessionSummary): boolean =>
    s.baton === undefined && s.org?.kind !== "gathering" && s.org?.kind !== "offer";
  const rawDecisions = new Map<string, ExtractedDecision>();
  for (const p of projections) {
    if (!carriesProjectDecisions(p.session)) continue;
    const scan = "scan" in p ? p.scan : undefined;
    if (!scan) continue;
    for (const d of scan.decisions) if (!rawDecisions.has(d.key)) rawDecisions.set(d.key, d);
  }

  for (const s of order) {
    const actor = actorByKey.get(s.key)!;
    if (s.why) {
      unread.push({ actor, why: s.why });
      continue;
    }
    const scan = s.scan!;
    if (s.adoption && scan.firstUserAt) {
      pendingAdoption.push({
        actor,
        firstTurnAt: scan.firstUserAt,
        ...(scan.modeAtFirstUser ? { mode: scan.modeAtFirstUser } : {}),
      });
    }

    const inInterval = scan.edits.filter((e) => e.at >= bounds.sinceMs && e.at < bounds.untilMs);
    const mapped = new Set<string>();
    for (const p of promises) {
      const edit = inInterval.find((e) => p.code.includes(e.path));
      if (edit) {
        mapped.add(p.id);
        const deliveries = scan.deliveries.get(p.id) ?? [];
        const recordCutHides = scan.torn || scan.unconfirmedSpec.some((o) => o < edit.order);
        const captures = scan.fullCaptures;
        const classification = classifyActivity({ editOrder: edit.order, deliveries, fullCaptures: captures, recordCutHides });
        const beforeDeliveries = deliveries.filter((d) => d.order < edit.order).sort((a, b) => a.order - b.order);
        const shown = beforeDeliveries.find((d) => d.kind === "whole") ?? beforeDeliveries[0] ?? deliveries.filter((d) => d.order > edit.order).sort((a, b) => a.order - b.order)[0];
        const preExisting = preExistingAt(p.mappedSince, edit.path, edit.at);
        const handoff = actor.kind === "worker" ? (scan.briefNames.includes(p.id) ? "attached" as const : deliveries.some((d) => d.kind !== "title-only") ? "independent" as const : "unknown" as const) : undefined;
        pendingRows.push({
          promise: p.id,
          promiseTitle: p.title,
          actor,
          edit: { at: edit.iso, path: edit.path, tool: edit.tool },
          ...(shown ? { passage: { id: p.id, version: shown.version ? { kind: "agreed" as const, at: shown.version } : null, delivery: shown.kind, ...(shown.at ? { at: shown.at } : {}) } } : {}),
          classification,
          preExisting,
          ...(handoff ? { handoff } : {}),
          ...(classification === "incomplete-record" ? { why: "The session's saved record is cut short before its evidence." } : classification === "unknown" ? { why: "No earlier read can be observed in the session's saved record." } : {}),
        });
        continue;
      }
    }
    if (mapped.size === 0) {
      const first = inInterval[0];
      if (first) {
        pendingGaps.push({ actor, at: first.iso });
      } else {
        const unresolved = scan.unresolvedEdits.find((e) => e.at === undefined || (e.at >= bounds.sinceMs && e.at < bounds.untilMs));
        if (unresolved) pendingGaps.push({ actor, ...(unresolved.at !== undefined ? { at: new Date(unresolved.at).toISOString() } : {}), why: unresolved.why });
        else {
          const unconfirmed = scan.unconfirmedEdits.find((e) => e.at === null || (e.at >= bounds.sinceMs && e.at < bounds.untilMs));
          if (unconfirmed) pendingGaps.push({ actor, ...(unconfirmed.at !== null ? { at: new Date(unconfirmed.at).toISOString() } : {}), why: "edit-unconfirmed" });
          else if (s.adoption) pendingGaps.push({ actor });
        }
      }
    }
  }

  pendingRows.sort((a, b) => {
    const ai = actorIndex.get(order.find((s) => actorByKey.get(s.key) === a.actor)!.key)!;
    const bi = actorIndex.get(order.find((s) => actorByKey.get(s.key) === b.actor)!.key)!;
    return ai - bi || (a.promise < b.promise ? -1 : a.promise > b.promise ? 1 : 0);
  });
  const rows: SpecActivityRow[] = pendingRows.map((r, i) => ({ id: `r${i + 1}`, ...r }));
  const adoption: SpecAdoption[] = pendingAdoption
    .sort((a, b) => (a.firstTurnAt < b.firstTurnAt ? -1 : a.firstTurnAt > b.firstTurnAt ? 1 : actorKeyIndex.get(a.actor.key)! - actorKeyIndex.get(b.actor.key)!))
    .map((a, i) => ({ id: `ad${i + 1}`, ...a }));

  // Spec use is read once here, independently of delivery: the period selects which editing sessions
  // are members, and each row is then the session's own lifetime view (its first edit, calls, command
  // attempts, draft edits and first answer). The parent and each worker stay apart; no command output
  // becomes a delivery.
  const useSessions: SpecActivityUse[] = [];
  const useExcluded: SpecUseExcluded[] = [];
  for (const s of order) {
    const actor = actorByKey.get(s.key)!;
    if (s.why) {
      useExcluded.push({ actor, why: s.why });
      continue;
    }
    const scan = s.scan!;
    const editedInPeriod = scan.edits.some((e) => e.at >= bounds.sinceMs && e.at < bounds.untilMs);
    const unconfirmedIn = scan.unconfirmedEdits.some((e) => e.at === null || (e.at >= bounds.sinceMs && e.at < bounds.untilMs));
    if (!editedInPeriod) {
      // A session with no edit at all is simply not in this denominator; one whose edit calls were
      // all unconfirmed is disclosed outside it, never counted as zero. A confirmed edit outside
      // the project is not an editing session here; the rule-use mapping gap still names it.
      if (unconfirmedIn) useExcluded.push({ actor, why: "edit-unconfirmed" });
      continue;
    }
    const first = scan.edits[0]!;
    const calls = scan.specCalls;
    const tools = calls.filter((c) => c.source === "tool");
    const commands = calls.filter((c) => c.source === "command");
    const firstAnswer = calls
      .filter((c) => c.source === "tool" && c.outcome === "answer")
      .sort((a, b) => a.order - b.order)[0];
    const mapped = sessionMappedRules(scan, promises);
    const firstTurn = firstTurnOf(scan.firstUserAt, bounds.sinceMs, bounds.untilMs);
    const lookedFirst = lookedFirstOf(calls, first.order, scan.torn);
    const lookedFirstWhy = lookedFirstWhyOf(calls, first.order, scan.torn);
    useSessions.push({
      actor,
      editing: true,
      firstEditAt: first.iso,
      firstTurn,
      startedNew: s.adoption,
      resumed: firstTurn === "before",
      ...(scan.modeAtFirstUser ? { mode: scan.modeAtFirstUser } : {}),
      looked: firstAnswer !== undefined,
      zeroCalls: calls.length === 0,
      toolCalls: tools.length,
      toolAnswered: tools.filter((c) => c.outcome === "answer").length,
      toolFailed: tools.filter((c) => c.outcome === "failure").length,
      toolUnknown: tools.filter((c) => c.outcome === "unknown").length,
      commandAttempts: commands.length,
      commandFailed: commands.filter((c) => c.outcome === "failure").length,
      commandUnknown: commands.filter((c) => c.outcome === "unknown").length,
      commandUnconfirmed: commands.filter((c) => c.outcome === "unconfirmed").length,
      draftEdits: scan.edits.filter((e) => isDraftPath(e.path)).length,
      ...(firstAnswer?.at ? { firstAnswerAt: firstAnswer.at } : {}),
      lookedFirst,
      ...(lookedFirstWhy ? { lookedFirstWhy } : {}),
      answersBeforeFirstEdit: calls.filter((c) => c.source === "tool" && c.outcome === "answer" && c.order < first.order).length,
      mappedPromises: mapped.mapped,
      rulesBeforeEditing: mapped.before,
    });
  }
  const use: SpecUseAnswer = { read: "ok", sessions: useSessions, excluded: useExcluded, totals: useTotalsOf(useSessions) };

  // Groups are for actors that were read: a row's actor, and a readable parent named by a relation.
  // An unread actor stays in `unread` with its own why; it never gets an all-zero group that reads as
  // "nothing happened".
  const groups = new Map<string, SpecActivityGroup>();
  const groupOf = (key: string | undefined): SpecActivityGroup | null => {
    if (!key) return null;
    const state = states.get(key);
    if (!state || state.why) return null;
    let g = groups.get(key);
    if (!g) {
      g = { actor: actorByKey.get(key)!, rows: [], counts: countClasses() };
      groups.set(key, g);
    }
    return g;
  };
  const stateKeyOfActor = (key: string): string | undefined => order.find((s) => actorByKey.get(s.key)!.key === key)?.key;
  for (const row of rows) {
    const owner = stateKeyOfActor(row.actor.key)!;
    const g = groupOf(owner)!;
    g.rows.push(row.id);
    g.counts[row.classification]++;
    if (row.actor.parent) groupOf(stateKeyOfActor(row.actor.parent));
  }
  for (const u of unread) if (u.actor.parent) groupOf(stateKeyOfActor(u.actor.parent));
  const gaps: SpecActivityMappingGap[] = pendingGaps
    .sort((a, b) => actorIndex.get(order.find((s) => actorByKey.get(s.key) === a.actor)!.key)! - actorIndex.get(order.find((s) => actorByKey.get(s.key) === b.actor)!.key)!)
    .map((g, i) => ({ id: `g${i + 1}`, ...g }));

  const allDecisions = [...rawDecisions.values()];
  allDecisions.sort((a, b) => Date.parse(a.at) - Date.parse(b.at) || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  const decisionKey = new Map(allDecisions.map((d, i) => [d.key, `d${i + 1}`]));
  const decisions: SpecRecordedDecision[] = allDecisions.map((d) => ({
    id: decisionKey.get(d.key)!,
    ...(d.durableId ? { durableId: d.durableId } : {}),
    ...(d.statement ? { statement: d.statement } : {}),
    ...(d.statementGap ? { statementGap: d.statementGap } : {}),
    ...(d.ask ? { ask: d.ask } : {}),
    ...(d.chosenOption ? { chosenOption: d.chosenOption } : {}),
    basis: d.basis,
    ...(d.rule ? { rule: d.rule } : {}),
    ...(d.by ? { by: d.by } : {}),
    ...(d.recordedBy ? { recordedBy: d.recordedBy } : {}),
    at: d.at,
    ...(d.reason ? { reason: d.reason } : {}),
    ...(d.reasonBy ? { reasonBy: d.reasonBy } : {}),
    ...(d.recommendation ? { recommendation: d.recommendation } : {}),
    ...(d.rationale ? { rationale: d.rationale } : {}),
    ...(d.recommendedBy ? { recommendedBy: d.recommendedBy } : {}),
    ...(d.decidedByModel ? { decidedByModel: d.decidedByModel } : {}),
    ...(d.recordedByModel ? { recordedByModel: d.recordedByModel } : {}),
    ...(d.supersedesDurable && decisionKey.has(d.supersedesDurable) ? { supersedes: decisionKey.get(d.supersedesDurable)! } : {}),
    promise: d.promise,
  }));

  const unknownFirstTurn: SpecActivityActor[] = order
    .filter((s) => !s.why && s.scan && s.scan.firstUserAt === undefined)
    .map((s) => actorByKey.get(s.key)!);
  const activity: SpecActivity = {
    read: "ok",
    interval: { since: query.since, until: query.until, bounds: "[)" },
    adoption,
    rows,
    mappingGaps: gaps,
    actors: order.filter((s) => groups.has(s.key)).map((s) => groups.get(s.key)!),
    unread,
    unknownFirstTurn,
    use,
  };
  const local: SpecLocalDecisions = { read: "ok", decisions };
  return { activity, decisions: local };
}
