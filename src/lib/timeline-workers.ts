// The Timeline's worker rows: who started, who reported, who is gone.
// A report is a pause, however often it comes; "finished" and "stopped" are said once, of a worker that
// is gone. DOM-free, tested in timeline-workers.test.ts.
//
// A worker's end is known from up to three places, each with what the others lack: the insight's record
// (every end, with its time), what stopped it (a kill, which says who went together, or a handover: a row
// to jump to), and its own last report (its last words). They are joined by the worker's id.

import type { TranscriptItem, WorkerHistory } from "../../shared/protocol";
import { entryOfRow } from "../../shared/row-counts";
import { rowFacts } from "../../shared/wire-v1";
import { SPAWN_TOOLS } from "./message";
import { firstLine } from "./spend";
import { MARKER_TITLE, type MarkerKind, type TimelineRow } from "./timeline";
import { isTurnStart } from "./turn";

/** One moment as the session file and the worker's record stamp it can differ by this much. */
const SLACK_MS = 5000;
/** How long after it was asked for a stop may be recorded. */
const STOPPING_MS = 60_000;
/** Workers stopped with nothing in the transcript to say so (the pane's own buttons) within this of each
    other were stopped together. */
const TOGETHER_MS = 3000;
/** What the extension writes when a task ended with no words of its own. */
const NO_WORDS = "(no output for this task)";

type ReportItem = TranscriptItem & { at: string; report: NonNullable<TranscriptItem["report"]> & { agent: NonNullable<NonNullable<TranscriptItem["report"]>["agent"]> } };

interface End {
  id: string;
  name: string;
  at: number;
  stopped: boolean;
  /** What stopped it, when the transcript has it: a kill's call, or a handover's retire note. */
  cause?: TranscriptItem;
  report?: ReportItem;
}

const ms = (iso: string): number => Date.parse(iso);
const isAgentReport = (it: TranscriptItem): it is ReportItem => it.kind === "report" && !!it.at && !!it.report?.agent;
const failed = (outcome: string | undefined): boolean => outcome === "error" || outcome === "aborted";

/** The report says its worker is gone. An older build's "finished its task" is read as done with no
    outcome: it told of a task, not of an end. */
function isEnd(it: ReportItem): boolean {
  const { status, outcome } = it.report.agent;
  return status === "killed" || status === "error" || (status === "done" && outcome !== undefined);
}

/** The line under a report: its first line, or the error's when that is what it has to say. "" for none. */
function updateLine(it: ReportItem): string {
  const { preview, error, agent } = it.report;
  if (error && (failed(agent.outcome) || agent.status === "error" || agent.status === "killed")) return firstLine(error, 240);
  return preview === NO_WORDS ? "" : preview;
}

/** The calls whose reply went on without a result: they never ran. A call still running has nothing of the
    agent's or the user's after its own reply. */
export function neverRan(items: readonly TranscriptItem[], results: ReadonlyMap<string, TranscriptItem>): Set<string> {
  const out = new Set<string>();
  let later = "";
  for (let i = items.length - 1; i >= 0; i--) {
    const it = items[i]!;
    const entry = entryOfRow(it.id);
    if (it.kind === "tool-call" && later && later !== entry && !(it.toolCallId && results.has(it.toolCallId))) out.add(it.id);
    if (isTurnStart(it) || it.kind === "assistant-text" || it.kind === "thinking" || it.kind === "tool-call") later = entry;
  }
  return out;
}

export const resultsByCall = (items: readonly TranscriptItem[]): Map<string, TranscriptItem> =>
  new Map(items.flatMap((it) => (it.kind === "tool-result" && it.toolCallId ? [[it.toolCallId, it] as const] : [])));

/** The calls that started a worker or a team, or may be doing so now: every spawn but one refused before it
    started anyone, and one that never ran. */
export function startCalls(items: readonly TranscriptItem[], results: ReadonlyMap<string, TranscriptItem>): (TranscriptItem & { at: string })[] {
  const dead = neverRan(items, results);
  return items.flatMap((it) => {
    if (it.kind !== "tool-call" || !it.at || !(SPAWN_TOOLS.has(it.text ?? "") || it.tool?.spawnOf) || dead.has(it.id)) return [];
    const result = it.toolCallId ? results.get(it.toolCallId) : undefined;
    const refused = result && rowFacts(result)?.tool?.isError === true && !result.tool?.spawned?.length;
    return refused ? [] : [{ ...it, at: it.at }];
  });
}

/** A row for several workers at once: the count, and their names under it (all of them in the tooltip). */
function severalRow(row: Omit<TimelineRow, "kind" | "title">, names: readonly string[], verb: string): TimelineRow {
  const known = names.filter(Boolean).join(", ");
  return { ...row, kind: "marker", title: `${names.length} workers ${verb}`, several: true, ...(known ? { meta: known, full: known } : {}) };
}

function startRows(items: readonly TranscriptItem[], results: ReadonlyMap<string, TranscriptItem>): TimelineRow[] {
  return startCalls(items, results).map((it): TimelineRow => {
    const base = { key: `marker:spawn:${it.id}`, marker: "spawn" as const, at: it.at, entryId: it.id };
    if (it.text === "team_create" || it.tool?.spawnOf === "team")
      return { ...base, kind: "marker", title: it.tool?.spawn ? `Team ${it.tool.spawn} started` : "A team started" };
    const started = it.toolCallId ? results.get(it.toolCallId)?.tool?.spawned : undefined;
    const names = started?.length ? started : (it.tool?.spawns ?? [it.tool?.spawn ?? ""]);
    if (names.length > 1) return severalRow(base, names, "started");
    return { ...base, kind: "marker", title: names[0] ? `${names[0]} started` : MARKER_TITLE.spawn };
  });
}

/** What the transcript says stopped workers, oldest first: each row, when it was done, and whom it stopped. */
function causesOf(items: readonly TranscriptItem[], results: ReadonlyMap<string, TranscriptItem>): { it: TranscriptItem & { at: string }; done: number; stopped: { id: string; name: string }[] }[] {
  return items.flatMap((item) => {
    if (!item.at) return [];
    const it = { ...item, at: item.at };
    if (it.teamEvent?.kind === "retire") return [{ it, done: ms(it.at), stopped: [{ id: it.teamEvent.workerId, name: it.teamEvent.role }] }];
    const result = it.kind === "tool-call" && it.toolCallId ? results.get(it.toolCallId) : undefined;
    return result?.tool?.stopped?.length ? [{ it, done: ms(result.at ?? it.at), stopped: result.tool.stopped }] : [];
  });
}

/** Every worker's end, once each, and the reports that were only pauses. One cause's ends follow each other as it
    named them. */
function endsOf(items: readonly TranscriptItem[], results: ReadonlyMap<string, TranscriptItem>, history: WorkerHistory | undefined): { ends: End[]; pauses: ReportItem[] } {
  const ends: End[] = (history?.ends ?? []).map((e) => ({ id: e.id, name: e.name, at: e.at, stopped: e.how === "stopped" }));
  for (const { it, done, stopped } of causesOf(items, results)) {
    for (const w of stopped) {
      const known = ends.filter((e) => e.id === w.id);
      const end = known.find((e) => !e.cause && e.at >= ms(it.at) - SLACK_MS && e.at <= done + STOPPING_MS);
      if (end) {
        end.cause = it;
        end.name ||= w.name;
        end.stopped = true;
        ends.push(...ends.splice(ends.indexOf(end), 1));
        // A worker already over when its whole run was stopped is named too: it ended before, and has its row.
      } else if (!known.length) ends.push({ id: w.id, name: w.name, at: ms(it.at), stopped: true, cause: it });
    }
  }
  const pauses: ReportItem[] = [];
  const reports = items.filter(isAgentReport);
  const recorded = new Set(history?.ends.map((e) => e.id));
  const newest = new Map(reports.map((it) => [it.report.agent.id, it]));
  for (const it of reports) {
    const { id, name, status, outcome } = it.report.agent;
    // Done, with no record of its end and more from it later: it was a pause.
    if (!isEnd(it) || (status === "done" && !recorded.has(id) && newest.get(id) !== it)) {
      pauses.push(it);
      continue;
    }
    const end = ends.filter((e) => e.id === id && e.at <= ms(it.at) + SLACK_MS).sort((a, b) => b.at - a.at)[0];
    if (end && (recorded.has(id) || !end.report)) {
      end.report ??= it;
      end.name ||= name;
    } else ends.push({ id, name, at: ms(it.at), stopped: status !== "done" || failed(outcome), report: it });
  }
  return { ends, pauses };
}

/** A row made from one worker's report: a pause, or its last words. */
function reportRow(it: ReportItem, marker: MarkerKind, title: string): TimelineRow {
  const line = updateLine(it);
  return { key: `marker:${marker}:${it.id}`, kind: "marker", marker, at: it.at, entryId: it.id, title, ...(line ? { meta: line, full: line } : {}) };
}

function endRows(ends: readonly End[]): TimelineRow[] {
  // Who went together: one cause's workers, else those stopped in the same moment with none in sight. A worker
  // that finished on its own, or failed and said so, is alone.
  const groups: End[][] = [];
  let last: End | undefined;
  for (const e of [...ends.filter((x) => x.cause), ...ends.filter((x) => !x.cause).sort((a, b) => a.at - b.at)]) {
    const alone = !e.cause && (!e.stopped || e.report?.report.agent.status === "error");
    const together = last && !alone && last.cause === e.cause && (e.cause || e.at - last.at <= TOGETHER_MS);
    if (together) groups[groups.length - 1]!.push(e);
    else groups.push([e]);
    last = alone ? undefined : e;
  }
  return groups.map((g): TimelineRow => {
    const { id, name, at, stopped, cause, report } = g[0]!;
    const row = cause
      ? { key: `marker:retire:${cause.id}`, marker: "retire" as const, at: cause.at!, entryId: cause.id }
      : { key: `marker:retire:${id}:${at}`, marker: "retire" as const, at: new Date(at).toISOString() };
    if (g.length > 1) return severalRow(row, g.map((e) => e.name), "stopped");
    const title = name ? `${name} ${stopped ? "stopped" : "finished"}` : stopped ? "A subagent stopped" : MARKER_TITLE.retire;
    return report ? reportRow(report, "retire", title) : { ...row, kind: "marker", title };
  });
}

/** The workers' rows, not yet in time order: starts, reports and ends. */
export function workerRows(items: readonly TranscriptItem[], history?: WorkerHistory): TimelineRow[] {
  const results = resultsByCall(items);
  const { ends, pauses } = endsOf(items, results, history);
  return [
    ...startRows(items, results),
    ...pauses.map((it) => reportRow(it, "report", it.report.agent.name ? `${it.report.agent.name} reported` : MARKER_TITLE.report)),
    ...endRows(ends),
  ];
}
