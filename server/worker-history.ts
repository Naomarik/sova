// When a session's workers worked, and how each ended (§chat.timeline/rows: the Timeline's idle lines
// and its finished and stopped rows). Both are read from the workers' durable records, which the
// subagents extension writes to the session's own file as they happen: a start and each new task
// (running), each pause (waiting), the end (done, error, killed). The insight already holds those
// records, folded as the file grows, so no worker's transcript is opened for this.

import type { HEntry } from "../shared/harness";
import type { WorkerEnd, WorkerHistory, WorkerInfo } from "../shared/protocol";
import { decodeManifestRecord, type WorkerManifestRecord } from "../pi-config/extensions/subagents/worker-transcript.ts";

/** Pauses shorter than this are left out of `busy`: far under any idle line, and a busy team has hundreds. */
const JOIN_MS = 60_000;

type Span = [number, number];

/** What the records alone say. */
export interface WorkerRecords {
  ids: string[];
  ends: WorkerEnd[];
  busy: Span[];
  /** Workers whose last record says they were working, and since when: the records can't say until when. */
  open: { id: string; from: number }[];
}

function recordOf(h: HEntry): WorkerManifestRecord | undefined {
  if (h.kind !== "state") return undefined;
  try {
    const r = decodeManifestRecord(h.data);
    return r && Number.isFinite(r.at) && r.at > 0 ? r : undefined;
  } catch {
    return undefined; // a newer writer's record
  }
}

/** [from, to] spans sorted, joined where they overlap or pause for less than JOIN_MS. */
function joined(spans: readonly Span[]): Span[] {
  const out: Span[] = [];
  for (const [a, b] of [...spans].sort((x, y) => x[0] - y[0])) {
    const last = out[out.length - 1];
    if (last && a - last[1] < JOIN_MS) last[1] = Math.max(last[1], b);
    else out.push([a, Math.max(a, b)]);
  }
  return out;
}

/**
 * The records folded. `all` is every branch's, in file order: a worker an abandoned turn started still
 * works, and its name may be there. `active` is the active branch's, whose ends are the session's.
 * Undefined when no record says anything.
 */
export function workerRecords(all: readonly HEntry[], active: readonly HEntry[]): WorkerRecords | undefined {
  const here = new Set(active);
  const ids = new Set<string>();
  const names = new Map<string, string>();
  const since = new Map<string, number>();
  const over = new Set<string>();
  const ends: WorkerEnd[] = [];
  const busy: Span[] = [];
  const pause = (id: string, at: number) => {
    const from = since.get(id);
    if (from !== undefined) busy.push([from, at]);
    since.delete(id);
  };
  for (const h of all) {
    const r = recordOf(h);
    if (!r) continue;
    const id = r.workerId;
    ids.add(id);
    if (r.name) names.set(id, r.name);
    // Brought back after its host went away. Its last turn may have run up to any moment before this:
    // that stretch counts as work, so an idle line is left out rather than claimed.
    if (r.resumedAt !== undefined) over.delete(id);
    switch (r.status) {
      case "running":
        if (!since.has(id)) since.set(id, r.at);
        break;
      case "waiting":
      case "lost":
        pause(id, r.settledAt ?? r.endedAt ?? r.at);
        break;
      case "done":
      case "error":
      case "killed": {
        const at = r.endedAt ?? r.at;
        pause(id, at);
        if (over.has(id)) break;
        over.add(id);
        const failed = r.status !== "done" || r.taskOutcome === "error" || r.taskOutcome === "aborted";
        if (here.has(h)) ends.push({ id, name: names.get(id) ?? "", at, how: failed ? "stopped" : "finished" });
        break;
      }
    }
  }
  if (!ids.size) return undefined;
  return { ids: [...ids], ends, busy: joined(busy), open: [...since].map(([id, from]) => ({ id, from })) };
}

/**
 * The records with what is known of the workers now: one still working has no end yet; one cut off
 * mid-turn worked until its last known moment.
 */
export function workerHistory(records: WorkerRecords, workers: readonly WorkerInfo[], live: boolean): WorkerHistory {
  const byId = new Map(workers.map((w) => [w.id, w]));
  const spans: Span[] = records.busy.map(([a, b]) => [a, b]);
  for (const { id, from } of records.open) {
    const w = byId.get(id);
    // A live session may leave a worker out of its list (it names at most 40): it is taken as working.
    const to = w ? (w.working ? Infinity : Math.max(from, w.interruptedAt ?? w.lastActivity ?? from)) : live ? Infinity : from;
    spans.push([from, to]);
  }
  return { ids: records.ids, ends: records.ends, busy: joined(spans).map(([a, b]) => [a, b === Infinity ? null : b]) };
}
