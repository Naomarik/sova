// One session's own Spec use, read in place from its saved record: the spec tool's calls and, apart,
// the shell runs of the tool's reading commands; the first answered call and the first confirmed edit;
// draft edits as attempts; and the landed wording the queue links to this exact session.
//
// It reads that one session file and nothing else. A parent's answer never carries a worker's figures,
// and a worker's never its parent's: each opens its own tab. No message text, tool output, command
// text, draft name/prose, path, session/entry/call id or hash leaves this module.
import { lstatSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { DEFAULT_SPEC, readRecords } from "../pi-config/extensions/spec/core/layout.mjs";
import type { HEntry } from "../shared/harness";
import type { SessionSummary } from "../shared/protocol";
import type {
  SessionSpecActor,
  SessionSpecDelivered,
  SessionSpecEvent,
  SessionSpecLanded,
  SessionSpecWhy,
  SessionSpecView,
} from "../shared/session-spec";
import {
  actorKind,
  EDIT_TOOLS,
  editPath,
  isDraftPath,
  lookedFirstOf,
  readSessionRecord,
  scanSession,
  specPath,
  type SessionRecord,
  type SpecCall,
} from "./spec-activity";
import { readProject } from "./projects/spaces";
import { readSessionLandings } from "./projects/spec-updates";

/** Current promise mapping: how many promises there are, and how many map each project-relative file. */
export interface SpecMapping {
  promises: number;
  byFile: ReadonlyMap<string, number>;
}

/** Landed-updates' per-session read, reduced here to the counts the tab draws. */
type LandedRead =
  | { state: "linked"; denominator: number; counts: { updated: number; neutral: number; unknown: number }; landings: readonly { at: string; updated: boolean | null; promises?: readonly { changed: boolean | null }[] }[]; why?: string }
  | { state: "unknown"; why: string }
  | { state: "not-read"; why: string };

type SessionSpecLandingEvent = Extract<SessionSpecEvent, { kind: "landing" }>;

/** One confirmed edit result, in the session's recorded order; `at` is absent when the entry had no time. */
interface ConfirmedEdit {
  order: number;
  at?: string;
  path?: string;
  /** A confirmed edit whose file can't be named: no written path, or one outside this session's folder. */
  why?: "no-path" | "outside-project";
}

export interface SessionSpecDeps {
  listSessions(): Promise<readonly SessionSummary[]>;
  readSession(path: string): Promise<SessionRecord>;
  /** The project's root on this host, or null when its engine can't say. */
  projectRoot(projectId: string): string | null;
  /** The project's current records, or null when they weren't read. */
  promisesOf(root: string): SpecMapping | null;
  landingsOf(root: string, session: string, local: boolean): Promise<LandedRead>;
}

/** The live sources; loaded only when called, so a unit test pays for none of them. */
export const liveSessionSpec: SessionSpecDeps = {
  listSessions: async () => (await import("./sessions-index")).listSessions(),
  readSession: readSessionRecord,
  projectRoot: (projectId) => {
    try {
      return readProject(projectId, { icons: false }).root;
    } catch {
      return null;
    }
  },
  promisesOf: (root) => mappingOf(root),
  landingsOf: (root, session, local) => readSessionLandings(root, session, local),
};

/** The `.sova/spec` components must not be links: a project's spec is never read through another's. */
function specRootSafe(root: string): boolean {
  let path = root;
  for (const part of DEFAULT_SPEC.split("/")) {
    path = join(path, part);
    if (lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink()) return false;
  }
  return true;
}

function mappingOf(root: string): SpecMapping | null {
  try {
    if (!specRootSafe(root)) return null;
    const read = readRecords(root);
    if (!read) return { promises: 0, byFile: new Map() };
    const byFile = new Map<string, number>();
    let promises = 0;
    for (const record of Object.values(read.records)) {
      if (record?.kind !== "behavior" && record?.kind !== "surface") continue;
      promises++;
      const code = Array.isArray(record.code) ? record.code : [];
      for (const file of code) {
        if (typeof file !== "string" || !file) continue;
        const path = specPath(file);
        byFile.set(path, (byFile.get(path) ?? 0) + 1);
      }
    }
    return { promises, byFile };
  } catch {
    return null;
  }
}

const isoOf = (h: HEntry): string | undefined => {
  const at = typeof h.at === "string" ? Date.parse(h.at) : NaN;
  if (Number.isFinite(at)) return new Date(at).toISOString();
  const sent = (h as { sentAt?: unknown }).sentAt;
  return typeof sent === "number" && Number.isFinite(sent) ? new Date(sent).toISOString() : undefined;
};

const writtenPath = (args: unknown): string | null => {
  if (!args || typeof args !== "object") return null;
  const path = (args as { path?: unknown }).path;
  return typeof path === "string" && path.trim() ? path : null;
};

/** The session's confirmed edit results in recorded order, including one whose entry has no time. */
function confirmedEdits(record: SessionRecord, cwd: string, root: string, worktree: boolean): ConfirmedEdit[] {
  const calls = new Map<string, unknown>();
  for (const h of record.branch) {
    if (h.kind !== "assistant") continue;
    for (const block of h.blocks) if (block.type === "toolCall" && typeof block.id === "string" && !calls.has(block.id)) calls.set(block.id, block.arguments);
  }
  const edits: ConfirmedEdit[] = [];
  for (let i = 0; i < record.branch.length; i++) {
    const h = record.branch[i]!;
    if (h.kind !== "tool-result" || !EDIT_TOOLS.has(h.tool ?? "") || h.isError === true) continue;
    const at = isoOf(h);
    const written = writtenPath(h.callId ? calls.get(h.callId) : undefined);
    if (!written) {
      edits.push({ order: i, ...(at ? { at } : {}), why: "no-path" });
      continue;
    }
    const path = editPath(written, cwd, root, worktree);
    if (!path) {
      edits.push({ order: i, ...(at ? { at } : {}), why: "outside-project" });
      continue;
    }
    edits.push({ order: i, ...(at ? { at } : {}), path });
  }
  return edits;
}

const emptyDelivered = (): SessionSpecDelivered => ({ whole: 0, clipped: 0, titleOnly: 0 });

function deliveredOf(list: readonly { kind: "whole" | "clipped" | "title-only" }[] | undefined): SessionSpecDelivered {
  const out = emptyDelivered();
  for (const item of list ?? []) {
    if (item.kind === "whole") out.whole++;
    else if (item.kind === "clipped") out.clipped++;
    else out.titleOnly++;
  }
  return out;
}

function countsOf(calls: readonly SpecCall[]): SessionSpecActor["calls"] {
  const tool = { attempted: 0, answered: 0, failed: 0, unknown: 0 };
  const command = { attempted: 0, failed: 0, unknown: 0, unconfirmed: 0 };
  for (const call of calls) {
    if (call.source === "tool") {
      tool.attempted++;
      if (call.outcome === "answer") tool.answered++;
      else if (call.outcome === "failure") tool.failed++;
      else tool.unknown++;
    } else {
      command.attempted++;
      if (call.outcome === "failure") command.failed++;
      else if (call.outcome === "unknown") command.unknown++;
      else command.unconfirmed++;
    }
  }
  return { tool, command };
}

/** The reason beside an unknown or no-edit look, in a fixed code the page turns into words. */
function whyOf(calls: readonly SpecCall[], lookedFirst: SessionSpecActor["lookedFirst"], torn: boolean, cwd: string | undefined): SessionSpecWhy | undefined {
  if (!cwd) return "edit-not-read";
  if (torn) return "record-cut";
  if (lookedFirst === "no-edit") return "no-confirmed-edit";
  if (lookedFirst !== "unknown") return undefined;
  if (calls.some((c) => c.source === "tool" && c.outcome === "unknown")) return "answer-missing";
  if (calls.some((c) => c.source === "command" && (c.outcome === "unknown" || c.outcome === "unconfirmed"))) return "command-unconfirmed";
  return "answer-missing";
}

const notRead = (why: string): SessionSpecView => ({ read: "not-read", why });

/**
 * One local session's own Spec use. `path` is already a resolved local session path (the route checks
 * it); a missing or unreadable file answers `not-read` with its reason, never zeros.
 */
export async function readSessionSpec(path: string, deps: SessionSpecDeps = liveSessionSpec): Promise<SessionSpecView> {
  let record: SessionRecord;
  try {
    record = await deps.readSession(path);
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code;
    return notRead(code === "ENOENT"
      ? "This session's file is gone, so its spec use wasn't read."
      : "This session's saved record couldn't be read.");
  }

  let summaries: readonly SessionSummary[] = [];
  try {
    summaries = await deps.listSessions();
  } catch {
    // The index didn't answer: the file itself still gives the calls; an unindexed session is not a blank.
  }
  const listed = summaries.find((s) => s.path === path);
  const cwd = record.header?.cwd ?? listed?.cwd;
  const id = listed?.id ?? record.header?.id ?? basename(path, ".jsonl").split("_").pop() ?? "";
  const summary = listed ?? ({
    id,
    path,
    cwd: cwd ?? dirname(path),
    title: "",
    createdAt: record.header?.at ?? new Date(0).toISOString(),
    lastActiveAt: new Date(0).toISOString(),
    model: null,
    origin: "external",
    archived: false,
    busy: false,
  } as SessionSummary);

  const projectId = listed?.project?.projectId;
  const projectRoot = projectId ? deps.projectRoot(projectId) : null;
  const worktree = listed?.project?.kind === "coding" || listed?.project?.kind === "folder";
  const root = projectRoot ?? cwd ?? dirname(path);
  const scan = scanSession(summary, record, root);
  const calls = scan.specCalls;
  const edits = cwd ? confirmedEdits(record, cwd, root, worktree) : [];
  const firstEdit = edits[0];
  const lookedFirst = cwd ? lookedFirstOf(calls, firstEdit?.order, record.torn) : "unknown";
  const why = whyOf(calls, lookedFirst, record.torn, cwd);
  const firstAnswer = calls.find((c) => c.source === "tool" && c.outcome === "answer");

  const mapping = projectRoot ? deps.promisesOf(projectRoot) : null;
  const rows: { order: number; event: SessionSpecEvent }[] = [];
  for (const call of calls) {
    if (call.source === "tool") {
      rows.push({
        order: call.order,
        event: {
          kind: "read", source: "tool", ...(call.at ? { at: call.at } : {}),
          outcome: call.outcome === "answer" ? "answer" : call.outcome === "failure" ? "failure" : "unknown",
          delivered: call.outcome === "answer" ? deliveredOf(call.delivered) : emptyDelivered(),
        },
      });
    } else {
      rows.push({
        order: call.order,
        event: {
          kind: "read", source: "command", ...(call.at ? { at: call.at } : {}),
          outcome: call.outcome === "failure" ? "failure" : call.outcome === "unknown" ? "unknown" : "unconfirmed",
        },
      });
    }
  }
  const firstIsDraft = firstEdit?.path ? isDraftPath(firstEdit.path) : false;
  if (firstEdit && !firstIsDraft) {
    const editWhy = firstEdit.why ?? (mapping ? undefined : "mapping-not-read");
    rows.push({
      order: firstEdit.order,
      event: {
        kind: "edit", ...(firstEdit.at ? { at: firstEdit.at } : {}), first: true,
        ...(firstEdit.path && mapping ? { mapped: mapping.byFile.get(specPath(firstEdit.path)) ?? 0, promises: mapping.promises } : {}),
        ...(editWhy ? { why: editWhy } : {}),
      },
    });
  }
  for (const edit of edits) {
    if (!edit.path || !isDraftPath(edit.path)) continue;
    rows.push({ order: edit.order, event: { kind: "draft", ...(edit.at ? { at: edit.at } : {}), ...(edit === firstEdit ? { first: true } : {}) } });
  }
  for (const edit of scan.unconfirmedEdits) {
    if (!edit.path || !isDraftPath(edit.path)) continue;
    rows.push({
      order: edit.order,
      event: {
        kind: "edit-unconfirmed", ...(edit.at !== null ? { at: new Date(edit.at).toISOString() } : {}),
        draft: true, why: edit.at === null ? "no-time" : "no-result",
      },
    });
  }
  rows.sort((a, b) => a.order - b.order);
  let events = rows.map((r) => r.event);

  let landed: SessionSpecLanded;
  if (!projectRoot) {
    landed = listed?.project
      ? { read: "not-read", why: "This session's project isn't on this host, so its landed history wasn't read." }
      : { read: "unknown", why: "This session isn't in a project, so no landing is linked to it." };
  } else {
    try {
      const answer = await deps.landingsOf(projectRoot, id, true);
      if (answer.state === "linked") {
        landed = { read: "ok", landings: answer.denominator, counts: answer.counts, ...(answer.why ? { why: answer.why } : {}) };
        const landings: SessionSpecLandingEvent[] = answer.landings.map((row): SessionSpecLandingEvent => ({
          kind: "landing",
          at: row.at,
          wording: row.updated === true ? "updated" : row.updated === false ? "neutral" : "unknown",
          updated: (row.promises ?? []).filter((p) => p.changed === true).length,
        })).sort((a, b) => a.at.localeCompare(b.at));
        // The session's own events keep their recorded order; a landing sits where its time falls.
        for (const landing of landings) {
          const at = landing.at;
          const index = events.findIndex((event) => {
            const other = (event as { at?: string }).at;
            return typeof other === "string" && other > at;
          });
          const slot = index < 0 ? events.length : index;
          events = [...events.slice(0, slot), landing, ...events.slice(slot)];
        }
      } else {
        landed = { read: answer.state, why: answer.why };
      }
    } catch {
      landed = { read: "not-read", why: "This project's landed history couldn't be read." };
    }
  }

  const session: SessionSpecActor = {
    actor: actorKind(summary),
    record: record.torn ? "incomplete" : "ok",
    calls: countsOf(calls),
    ...(firstAnswer?.at ? { firstAnswerAt: firstAnswer.at } : {}),
    ...(firstEdit?.at ? { firstEditAt: firstEdit.at } : {}),
    lookedFirst,
    ...(why ? { why } : {}),
    draftEdits: edits.filter((edit) => edit.path !== undefined && isDraftPath(edit.path)).length,
    events,
    landed,
  };
  return { read: "ok", session, project: listed?.project ? { spec: mapping ? "read" : "not-read" } : null };
}
