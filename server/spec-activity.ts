// A project's local Spec activity: read in place from the
// project's own session files through the neutral history reader and the session index, and keep no
// copy. One provider answers the activity rows, the sessions that mapped no promise, the per-actor
// grouping, the recorded alignment decisions and the sessions that could not be read.
//
// The evidence is never a tool call's name, a file-overlap match, a shell `read` or an `agreed` stamp:
// a row exists only when an executed edit call (edit/write) touches a file the promise's record maps,
// and its classification is decided from the session's own spec tool results, in the order the
// session recorded them.
import { readFile } from "node:fs/promises";
import { isAbsolute, posix, relative, resolve as resolvePath } from "node:path";
import { ALIGN_TOOL, normalizeAlignDetails, type RecordedDecision } from "../pi-config/extensions/mode/align.ts";
import { SPEC_TOOL_NAME } from "../pi-config/extensions/mode/spec-guard.ts";
import type {
  SpecActivity,
  SpecActivityActor,
  SpecActivityClass,
  SpecActivityGroup,
  SpecActivityMappingGap,
  SpecActivityPromise,
  SpecActivityQuery,
  SpecActivityRow,
  SpecActivityUnread,
  SpecRecordedDecision,
} from "../shared/spec-activity";
import type { HBlock, HEntry, HHeader } from "../shared/harness";
import type { SessionSummary } from "../shared/protocol";
import { parsePiBranchYielding } from "./harness/pi/reader";
import { mapLimit } from "./map-limit";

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
  deliveries: Map<string, DeliveryKind>;
  versions: Map<string, string>;
  /** A complete `read`: parsed whole, not paged and not cut, with every delivered item complete. */
  fullCapture: boolean;
  /** The tool cut its own answer at its output limit, or its JSON is malformed: no evidence either way. */
  incomplete: boolean;
}

/** One confirmed edit call: the file candidates it names and the order the session recorded it. */
export interface SessionEdit {
  order: number;
  at: number;
  iso: string;
  tool: string;
  candidates: string[];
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
 * The project-relative forms an edit's path can mean: the path as written (when relative), and its
 * path below the session's own folder and below the project root. Only one may match a record's code
 * file; a basename alone never does. A worktree session's cwd makes its own relative path right.
 */
export function editCandidates(path: string, cwd: string | undefined, root: string): string[] {
  const out = new Set<string>();
  const written = specPath(path);
  if (!isAbsolute(path) && !outward(written)) out.add(written);
  const abs = isAbsolute(path) ? resolvePath(path) : cwd ? resolvePath(cwd, path) : null;
  if (abs) {
    for (const base of [cwd, root]) {
      if (!base) continue;
      const rel = specPath(relative(base, abs));
      if (!outward(rel)) out.add(rel);
    }
  }
  return [...out];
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

/**
 * One `spec` tool result's answer, read as deliveries: a read's passages (whole or clipped, with the
 * parts it names), a read's frame passages, and the ids and titles a contents or lookup result lists.
 * An answer the tool cut at its own limit, or a JSON that does not parse, is incomplete: it proves
 * neither a delivery nor its absence. A failed call never reaches here: the caller checks `isError`.
 */
export function scanSpecAnswer(text: string): SpecAnswerScan {
  const deliveries = new Map<string, DeliveryKind>();
  const versions = new Map<string, string>();
  const out = (): SpecAnswerScan => ({ deliveries, versions, fullCapture: false, incomplete: false });
  if (/\[cut at \d+ bytes:/.test(text)) return { deliveries, versions, fullCapture: false, incomplete: true };
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return { deliveries, versions, fullCapture: false, incomplete: true };
  }
  if (!json || typeof json !== "object" || Array.isArray(json)) return out();
  const o = json as Record<string, unknown>;
  const command = typeof o.command === "string" ? o.command : "";
  let complete = true;
  if (command === "read") {
    const items = arr(o.items);
    for (const item of items) {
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
    const paged = o.next !== undefined && o.next !== null;
    return { deliveries, versions, fullCapture: complete && !paged && o.status !== "more", incomplete: false };
  }
  if (command === "toc") {
    const seed = o.seed as Record<string, unknown> | undefined;
    if (seed) offer(deliveries, versions, seed.id, "title-only", agreedAt(seed));
    for (const line of arr(o.lines)) if (line && typeof line === "object") offer(deliveries, versions, (line as Record<string, unknown>).id, "title-only", agreedAt(line));
    return out();
  }
  if (command === "where") {
    for (const line of arr(o.lines)) {
      if (!line || typeof line !== "object") continue;
      const l = line as Record<string, unknown>;
      offer(deliveries, versions, l.id, "title-only", agreedAt(l));
      if (l.part && typeof l.part === "object") offer(deliveries, versions, (l.part as Record<string, unknown>).id, "title-only");
    }
    return out();
  }
  if (command === "impact") {
    const seed = o.seed as Record<string, unknown> | undefined;
    if (seed) offer(deliveries, versions, seed.id, "title-only", agreedAt(seed));
    for (const line of arr(o.lines)) if (line && typeof line === "object") offer(deliveries, versions, (line as Record<string, unknown>).id, "title-only", agreedAt(line));
    return out();
  }
  if (command === "map") {
    const area = o.area as Record<string, unknown> | undefined;
    if (area) offer(deliveries, versions, area.id, "title-only", agreedAt(area));
    for (const line of arr(o.lines)) if (line && typeof line === "object") offer(deliveries, versions, (line as Record<string, unknown>).id, "title-only", agreedAt(line));
    return out();
  }
  return out();
}

/**
 * The one classification a row reads. A record cut short before the evidence (or before the first
 * edit) is incomplete; otherwise what the session had before the edit decides, then a complete read
 * that held no passage, then a delivery that came after the edit, then unknown. A failed or clipped
 * read is never before.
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
  if (input.fullCaptures.some((o) => o < input.editOrder)) return "none-full-capture";
  if (input.deliveries.some((d) => d.order > input.editOrder)) return "after";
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

const shortId = (id: string): string => id.slice(0, 8);

/** The parent chat or the worker as its own actor; a worker's relationship is named by parentKey and name. */
export function actorOf(s: SessionSummary): SpecActivityActor {
  const isWorker = s.workerSession === true || s.workerOf !== undefined;
  if (isWorker) {
    const name = s.workerOf?.name?.trim() || undefined;
    return {
      key: s.id,
      kind: "worker",
      label: name ? `Worker ${name}` : `Worker ${shortId(s.id)}`,
      ...(s.workerOf?.id ? { parentKey: s.workerOf.id } : {}),
      ...(name ? { name } : {}),
    };
  }
  return { key: s.id, kind: "parent", label: `Chat ${shortId(s.id)}` };
}

/** The project's own sessions: its rows, then every worker whose parent is one of them, transitively. */
export function projectSessions(all: readonly SessionSummary[], projectId: string): SessionSummary[] {
  const chosen = new Map<string, SessionSummary>();
  for (const s of all) if (s.project?.projectId === projectId) chosen.set(s.id, s);
  for (let grew = true; grew; ) {
    grew = false;
    for (const s of all) {
      if (chosen.has(s.id)) continue;
      const parent = s.workerOf?.id;
      if (parent && chosen.has(parent)) {
        chosen.set(s.id, s);
        grew = true;
      }
    }
  }
  return [...chosen.values()];
}

interface SpecCall {
  order: number;
  hasResult: boolean;
}

interface ScannedSession {
  actor: SpecActivityActor;
  cwd: string | undefined;
  torn: boolean;
  edits: SessionEdit[];
  unconfirmedEdits: SessionEdit[];
  unconfirmedSpec: number[];
  deliveries: Map<string, SpecDelivery[]>;
  fullCaptures: number[];
  decisions: SpecRecordedDecision[];
}

/** Read one session's branch into the facts the activity rows need. Pure over the record. */
export function scanSession(s: SessionSummary, record: SessionRecord, root: string): ScannedSession {
  const actor = actorOf(s);
  const cwd = record.header?.cwd ?? s.cwd;
  const calls = new Map<string, { name: string; args: unknown; order: number; at: number | null }>();
  const results = new Map<string, HEntry>();
  const branch = record.branch;
  for (let i = 0; i < branch.length; i++) {
    const h = branch[i]!;
    if (h.kind === "assistant") {
      for (const b of h.blocks) {
        if (b.type !== "toolCall" || typeof b.id !== "string" || calls.has(b.id)) continue;
        calls.set(b.id, { name: b.name, args: b.arguments, order: i, at: timeOf(h) });
      }
    } else if (h.kind === "tool-result" && typeof h.callId === "string" && !results.has(h.callId)) {
      results.set(h.callId, h);
    }
  }

  const edits: SessionEdit[] = [];
  const unconfirmedEdits: SessionEdit[] = [];
  for (const [callId, call] of calls) {
    if (!EDIT_TOOLS.has(call.name)) continue;
    const path = callPath(call.args);
    if (!path) continue;
    const candidates = editCandidates(path, cwd, root);
    if (!candidates.length) continue;
    const result = results.get(callId);
    const at = call.at ?? (result ? timeOf(result) : null);
    if (at === null) continue;
    const edit: SessionEdit = { order: call.order, at, iso: new Date(at).toISOString(), tool: call.name, candidates };
    if (result && result.isError === true) continue; // the edit failed: it is not an edit
    if (!result) {
      unconfirmedEdits.push(edit); // the saved record has no outcome: it may or may not have happened
      continue;
    }
    edits.push(edit);
  }
  edits.sort((a, b) => a.order - b.order);

  const deliveries = new Map<string, SpecDelivery[]>();
  const fullCaptures: number[] = [];
  const decisions = new Map<string, SpecRecordedDecision>();
  const specCalls: SpecCall[] = [];
  for (const [callId, call] of calls) if (call.name === SPEC_TOOL_NAME) specCalls.push({ order: call.order, hasResult: results.has(callId) });
  const unconfirmedSpec = specCalls.filter((c) => !c.hasResult).map((c) => c.order);

  for (let i = 0; i < branch.length; i++) {
    const h = branch[i]!;
    if (h.kind !== "tool-result") continue;
    if (h.tool === SPEC_TOOL_NAME) {
      if (h.isError === true) continue; // a failed read never reads as before
      const scan = scanSpecAnswer(answerText(h));
      if (scan.incomplete) continue; // a cut or malformed answer proves nothing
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
      for (const d of decisionsFromDetails(h.details)) if (!decisions.has(d.id)) decisions.set(d.id, d);
    }
  }

  return {
    actor,
    cwd,
    torn: record.torn,
    edits,
    unconfirmedEdits,
    unconfirmedSpec,
    deliveries,
    fullCaptures,
    decisions: [...decisions.values()],
  };
}

const basisOf = (d: RecordedDecision): SpecRecordedDecision["basis"] => d.basis ?? "unknown";

/**
 * The recorded decisions one `align` tool result carries, from its newest document snapshot: the
 * current decision and its replacement history (oldest first). Only the fields the spec may keep:
 * no quote, transcript, title, summary, topic, context, session id or entry id. A legacy decision
 * without a durable id is withheld: its words are not project-safe.
 */
export function decisionsFromDetails(details: unknown): SpecRecordedDecision[] {
  const normalized = normalizeAlignDetails(details);
  if (!normalized?.doc) return [];
  const out = new Map<string, SpecRecordedDecision>();
  for (const q of normalized.doc.questions) {
    const all: RecordedDecision[] = [...(q.decisionHistory ?? []), ...(q.decision && q.decision.id !== undefined ? [q.decision] : [])];
    for (const d of all) {
      if (out.has(d.id)) continue;
      out.set(d.id, {
        id: d.id,
        statement: d.text,
        ...(d.ask ? { ask: d.ask } : {}),
        ...(d.chosenOption ? { chosenOption: d.chosenOption } : {}),
        basis: basisOf(d),
        ...(d.rule ? { rule: d.rule } : {}),
        ...(d.by ? { by: d.by } : {}),
        recordedBy: d.recordedBy,
        at: d.at,
        ...(d.reason ? { reason: d.reason } : {}),
        ...(d.supersedes ? { supersedes: d.supersedes } : {}),
        promise: d.target ?? null,
      });
    }
  }
  return [...out.values()];
}

const notRead = (since: string, until: string, why: string): SpecActivity => ({
  read: "not-read",
  why,
  interval: { since, until, bounds: "[)" },
  rows: [],
  mappingGaps: [],
  actors: [],
  decisions: [],
  unread: [],
});

const countClasses = (rows: readonly SpecActivityRow[]): Record<SpecActivityClass, number> => {
  const counts = Object.fromEntries(ACTIVITY_CLASSES.map((c) => [c, 0])) as Record<SpecActivityClass, number>;
  for (const row of rows) counts[row.classification]++;
  return counts;
};

/**
 * One project's local activity for the selected UTC interval. The caller supplies the project and its
 * current promises; the reader resolves the project's own parent chat and each of its workers from the
 * session index, reads their saved records in place, and answers typed rows, mapping gaps, the groups
 * and the recorded decisions. It never throws for one unreadable session: that session is `unread`.
 */
export async function readSpecActivity(query: SpecActivityQuery, deps: SpecActivityDeps = liveSources): Promise<SpecActivity> {
  const bounds = intervalOf(query.since, query.until);
  if (!bounds) return notRead(query.since, query.until, "The interval's start must be before its end, as UTC dates or times.");
  const root = resolvePath(query.projectRoot);
  let rows: SpecActivityRow[] = [];
  const gaps: SpecActivityMappingGap[] = [];
  const unread: SpecActivityUnread[] = [];
  const decisions: SpecRecordedDecision[] = [];

  let sessions: readonly SessionSummary[];
  try {
    sessions = await deps.listSessions();
  } catch {
    return notRead(query.since, query.until, "This project's session list could not be read on this host.");
  }

  const candidates = projectSessions(sessions, query.projectId).filter((s) => {
    const last = Date.parse(s.lastActiveAt);
    const born = Date.parse(s.createdAt);
    return !(Number.isFinite(last) && last < bounds.sinceMs) && !(Number.isFinite(born) && born >= bounds.untilMs);
  });

  const records = await mapLimit(candidates, SESSION_READ_LIMIT, async (s) => {
    try {
      return { session: s, record: await deps.readSession(s.path) } as const;
    } catch (err) {
      const why = (err as NodeJS.ErrnoException)?.code === "ENOENT" ? "session-missing" : "session-unreadable";
      return { session: s, why } as const;
    }
  });

  const promises = query.promises
    .map((p) => ({ ...p, code: p.code.map(specPath).filter((c) => !outward(c)) }))
    .filter((p) => p.id);

  for (const item of records) {
    if ("why" in item) {
      unread.push({ actor: actorOf(item.session), why: item.why });
      continue;
    }
    const scan = scanSession(item.session, item.record, root);
    for (const d of scan.decisions) decisions.push(d);

    const mapped = new Set<string>();
    let firstEditAt: string | undefined;
    for (const p of promises) {
      const edit = scan.edits.find((e) => e.at >= bounds.sinceMs && e.at < bounds.untilMs && e.candidates.some((c) => p.code.includes(c)));
      if (!edit) continue;
      mapped.add(p.id);
      if (!firstEditAt) firstEditAt = edit.iso;
      const deliveries = scan.deliveries.get(p.id) ?? [];
      const before = deliveries.some((d) => d.order < edit.order);
      const unconfirmedBefore = scan.unconfirmedSpec.some((o) => o < edit.order) || scan.unconfirmedEdits.some((e) => e.order < edit.order && e.candidates.some((c) => p.code.includes(c)));
      const recordCutHides = unconfirmedBefore || (scan.torn && !before);
      const classification = classifyActivity({ editOrder: edit.order, deliveries, fullCaptures: scan.fullCaptures, recordCutHides });
      const passageDelivery = deliveries
        .filter((d) => d.order < edit.order)
        .sort((a, b) => (a.kind === "whole" ? -1 : b.kind === "whole" ? 1 : a.order - b.order))[0];
      const shown = passageDelivery ?? deliveries.filter((d) => d.order > edit.order).sort((a, b) => a.order - b.order)[0];
      rows.push({
        id: `${scan.actor.key}:${p.id}`,
        promise: p.id,
        promiseTitle: p.title,
        actor: scan.actor,
        edit: { at: edit.iso, path: edit.candidates.find((c) => p.code.includes(c))!, tool: edit.tool },
        ...(shown ? { passage: { id: p.id, ...(shown.version ? { version: shown.version } : {}), delivery: shown.kind, ...(shown.at ? { at: shown.at } : {}) } } : {}),
        classification,
        ...(classification === "incomplete-record" ? { why: "The session's saved record is cut short before its evidence." } : classification === "unknown" ? { why: "No earlier read can be observed in the session's saved record." } : {}),
      });
    }
    // A session with edits in the interval that map no promise is a gap, charged to no promise.
    if (!mapped.size) {
      const edit = scan.edits.find((e) => e.at >= bounds.sinceMs && e.at < bounds.untilMs);
      if (edit) gaps.push({ id: scan.actor.key, actor: scan.actor, at: edit.iso });
    }
  }

  rows = rows.sort((a, b) => (a.actor.key < b.actor.key ? -1 : a.actor.key > b.actor.key ? 1 : a.promise < b.promise ? -1 : 1));
  gaps.sort((a, b) => (a.actor.key < b.actor.key ? -1 : 1));
  unread.sort((a, b) => (a.actor.key < b.actor.key ? -1 : 1));
  const seen = new Set<string>();
  const uniqueDecisions = decisions
    .filter((d) => (seen.has(d.id) ? false : (seen.add(d.id), true)))
    .sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : a.id < b.id ? -1 : 1));

  const groups = new Map<string, SpecActivityGroup>();
  for (const row of rows) {
    const g = groups.get(row.actor.key) ?? { actor: row.actor, rows: [], counts: countClasses([]) };
    g.rows.push(row.id);
    g.counts[row.classification]++;
    groups.set(row.actor.key, g);
  }

  return {
    read: "ok",
    interval: { since: query.since, until: query.until, bounds: "[)" },
    rows,
    mappingGaps: gaps,
    actors: [...groups.values()],
    decisions: uniqueDecisions,
    unread,
  };
}
