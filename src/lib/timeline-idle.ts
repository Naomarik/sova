// The Timeline's idle lines (§chat.timeline/rows, "Idle means nobody worked"): the stretches in which
// neither the chat's agent nor any of its workers did anything. The agent's work is read from the
// transcript, the workers' from the insight's record of when they worked. Where the workers' time isn't
// known, the stretch counts as work: an idle line is left out, never claimed. DOM-free, tested in
// timeline-idle.test.ts.

import type { TranscriptItem, WorkerHistory } from "../../shared/protocol";
import { entryOfRow } from "../../shared/row-counts";
import { duration } from "./format";
import { SPAWN_TOOLS } from "./message";
import { neverRan, resultsByCall } from "./timeline-workers";
import type { TimelineRow } from "./timeline";

/** [from, to] in ms; `to` is Infinity for what is still going on. */
export type Span = [number, number];

const stamp = (it: TranscriptItem): number => (it.at ? Date.parse(it.at) : NaN);
const isReply = (it: TranscriptItem): boolean => it.kind === "assistant-text" || it.kind === "thinking" || it.kind === "tool-call";

/** When the chat's agent worked: every row's own moment, a tool call until its result (cut off with none, it may
    have run up to the next row), and a reply from what it answers (rows are stamped when written, so a reply's
    long thinking has no row of its own). */
function agentSpans(items: readonly TranscriptItem[]): Span[] {
  const results = resultsByCall(items);
  const dead = neverRan(items, results);
  const out: Span[] = [];
  /** The last row a reply could be answering, or undefined after a reply's own words. */
  let asked: number | undefined;
  let entry = "";
  let cut: number | undefined;
  for (const it of items) {
    const t = stamp(it);
    if (Number.isNaN(t)) continue;
    out.push([cut ?? t, t]);
    cut = undefined;
    if (isReply(it)) {
      if (asked !== undefined && entryOfRow(it.id) !== entry) out.push([asked, t]);
      entry = entryOfRow(it.id);
      asked = undefined;
      if (it.kind !== "tool-call") continue;
      if (dead.has(it.id)) {
        cut = t;
        continue;
      }
      const result = it.toolCallId ? results.get(it.toolCallId) : undefined;
      const end = result ? stamp(result) : Infinity;
      if (end > t) out.push([t, end]);
    } else if (it.kind !== "info") asked = t;
  }
  return out;
}

/** For the workers no record speaks of: all the time each may have worked, from its start, or its last report, to its
    next report; and with no record at all, from a start no report followed, all the rest. */
function possibleWork(items: readonly TranscriptItem[], workers: WorkerHistory | undefined): Span[] {
  const recorded = new Set(workers?.ids);
  const out: Span[] = [];
  const last = new Map<string, number>();
  let first = NaN;
  let unheard = NaN;
  for (const it of items) {
    const t = stamp(it);
    if (Number.isNaN(t)) continue;
    if (it.kind === "tool-call" && (SPAWN_TOOLS.has(it.text ?? "") || it.tool?.spawnOf)) {
      if (Number.isNaN(first)) first = t;
      if (Number.isNaN(unheard)) unheard = t;
    } else if (it.kind === "report" && it.report?.agent) {
      const { id } = it.report.agent;
      if (recorded.has(id)) continue;
      out.push([last.get(id) ?? (Number.isNaN(first) ? -Infinity : first), t]);
      last.set(id, t);
      unheard = NaN;
    }
  }
  if (!workers && !Number.isNaN(unheard)) out.push([unheard, Infinity]);
  return out;
}

/** The stretches longer than `thresholdMs` in which nobody worked, oldest first. `events`: the axis's own rows; a
    rewind's stands for work from the moment before it. */
export function silences(items: readonly TranscriptItem[], events: readonly { span: Span; rewind: boolean }[], workers: WorkerHistory | undefined, thresholdMs: number): Span[] {
  const spans: Span[] = [
    ...agentSpans(items),
    ...events.map((e) => e.span),
    ...(workers?.busy ?? []).map(([a, b]): Span => [a, b ?? Infinity]),
    ...possibleWork(items, workers),
  ].sort((a, b) => a[0] - b[0]);
  const rewinds = new Set(events.filter((e) => e.rewind).map((e) => e.span[0]));
  const out: Span[] = [];
  let end = spans[0]?.[1] ?? 0;
  for (const [a, b] of spans) {
    if (a - end > thresholdMs && !rewinds.has(a)) out.push([end, a]);
    end = Math.max(end, b);
  }
  return out;
}

/** The rows with an idle line wherever a silence falls between two of them: one at most per pair, for the longest.
    A silence a summary's row stands in goes where most of it is. */
export function withIdle(rows: readonly TimelineRow[], quiet: readonly Span[]): TimelineRow[] {
  const times = rows.map((r) => (r.at ? Date.parse(r.at) : 0));
  const before = new Map<number, number>();
  for (const [a, b] of quiet) {
    let at = 0;
    let most = 0;
    for (let i = 1; i < rows.length; i++) {
      const inside = Math.min(b, times[i]!) - Math.max(a, times[i - 1]!);
      if (inside > most) [most, at] = [inside, i];
    }
    if (at > 0) before.set(at, Math.max(before.get(at) ?? 0, b - a));
  }
  return rows.flatMap((row, i) => (before.has(i) ? [{ key: `gap:${i}`, kind: "gap" as const, title: `idle ${duration(before.get(i)!)}` }, row] : [row]));
}
