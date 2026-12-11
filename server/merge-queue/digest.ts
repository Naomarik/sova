/**
 * The merge queue's counted summary over a period (pure): merge.history, the Merge Queue tab's weekly readout and the
 * Setup chat's health line all read this one count (shared/merge-digest.ts says what each number is).
 *
 * Its source is the event memory (events.ts: every change to a branch or to the queue, in `seq` order), with the
 * history's rows and the queue's open entries for the files of a conflict recorded before conflicts carried them
 * whole, and the run records for the failures each run named. Nothing before the event memory's first event is
 * counted, and the digest says where that is (`eventsFrom`).
 *
 * A number counts what happened in [since, until): a landing by its landed event, a conflict by its run's end, a
 * send-back, a pick, a pause, a restart by their own events. A landing's Lands are every Land of its branch since the
 * branch's previous landing, wherever they fall; a Land still waiting at the end counts by its last Land.
 */
import type { MergeEntry, MergeEvent, MergeHistoryRow, MergeRun, SentBackFor } from "../../shared/merge-queue";
import { CONFLICT_ENDS, type Capped, type ConflictEnd, DIGEST_CAP, DIGEST_DAYS, type DigestLongest, type DigestRef, type FailureBlame, type MergeDigest, REPEAT_CAUSES, type RepeatCause, WAIT_KINDS, type WaitKind } from "../../shared/merge-digest";
import { median } from "./estimate";

export interface DigestInput {
  /** Events, any order; those before `since` are read too (a landing's earlier Lands, what came before them). */
  events: readonly MergeEvent[];
  /** History rows and open entries: the files of a conflict whose event doesn't carry them. */
  rows?: readonly Pick<MergeHistoryRow, "id" | "entry">[];
  entries?: readonly MergeEntry[];
  /** A run's record (its failures), or null when it is gone. Absent: failures aren't read. */
  run?: (id: string) => MergeRun | null;
  since: string;
  until: string;
  /** When the event memory begins (its first event), when `events` is only its newer part. */
  eventsFrom?: string;
  cap?: number;
}

/** How far before `since` a summary reads, for the earlier Lands of the landings it counts. */
export const DIGEST_LOOKBACK_DAYS = 40;

type Ev = MergeEvent;
type Of<K extends Ev["kind"]> = Extract<Ev, { kind: K }>;

/** A Land by the user: their Land, their typed "land it", or a decision they answered with Land. */
const isLand = (e: Ev): e is Of<"approved"> => e.kind === "approved" && (e.via === "land-button" || e.via === "typed" || e.via === "decision");
const isRelease = (e: Ev): boolean => (e.kind === "approved" && e.via === "release") || (!!e.branch && e.branch.startsWith("release/rl_"));

const capped = <T>(xs: readonly T[], cap: number): Capped<T> => ({ items: xs.slice(0, cap), more: Math.max(0, xs.length - cap) });
const span = (a: string, b: string): number => Math.max(0, Date.parse(b) - Date.parse(a));
const refOf = (e: Ev): DigestRef => ({ branch: e.branch ?? "", entry: e.entry ?? "", ...(e.run ? { run: e.run } : {}), at: e.at });
const longestOf = (xs: readonly DigestLongest[]): DigestLongest | undefined => xs.reduce<DigestLongest | undefined>((m, x) => (!m || x.ms > m.ms ? x : m), undefined);

const DAY = 86_400_000;
/** The longest period one summary reads. */
export const DIGEST_MAX_DAYS = 366;

/** A summary's period from its words: `since` and `until` ISO dates ("2026-12-01", read as UTC midnight) or
 *  date-times; absent `until`: now; absent `since`: DIGEST_DAYS before `until`. A string: what is wrong. */
export function periodOf(since: string | undefined, until: string | undefined, now: number): { since: string; until: string } | string {
  const at = (w: string): number => (/^\d{4}-\d{2}-\d{2}$/.test(w) ? Date.parse(`${w}T00:00:00.000Z`) : /^\d{4}-\d{2}-\d{2}T/.test(w) ? Date.parse(w) : NaN);
  const u = until === undefined ? now : at(until);
  if (!Number.isFinite(u)) return '"until" is an ISO date (2026-12-01) or date-time';
  const s = since === undefined ? u - DIGEST_DAYS * DAY : at(since);
  if (!Number.isFinite(s)) return '"since" is an ISO date (2026-12-01) or date-time';
  if (s >= u) return '"since" comes before "until"';
  if (u - s > DIGEST_MAX_DAYS * DAY) return `a summary reads at most ${DIGEST_MAX_DAYS} days`;
  return { since: new Date(s).toISOString(), until: new Date(u).toISOString() };
}

/** A conflict's files, from its reason when the event doesn't carry them: "conflicts with master in 3 files: a, b, …". */
export function filesFromWhy(why: string): { files: string[]; total: number } | null {
  const m = /conflicts with \S+ in (\d+) files?: (.*)$/.exec(why);
  if (!m) return null;
  const files = m[2]!
    .replace(/\.+$/, "")
    .split(", ")
    .map((f) => f.trim())
    .filter((f) => f && f !== "…");
  return { files, total: Number(m[1]) };
}

/** What came before a repeat Land: the branch's newest telling event before it. */
function causeOf(before: readonly Ev[]): { after: RepeatCause; detail?: string } {
  for (let i = before.length - 1; i >= 0; i--) {
    const e = before[i]!;
    if (e.kind === "decision") return { after: "decision", detail: e.decisionKind };
    if (e.kind === "sent-back") return { after: "sent-back", detail: e.cause };
    if (e.kind === "cancelled") {
      // What the removal followed: the decision it answered, or the run's end.
      for (let j = i - 1; j >= 0; j--) {
        const p = before[j]!;
        if (p.entry !== e.entry) continue;
        if (p.kind === "decision") return { after: "removed", detail: p.decisionKind };
        if (p.kind === "run-ended") return { after: "removed", detail: p.verdict };
        if (p.kind === "sent-back") return { after: "removed", detail: p.cause };
        if (p.kind === "approved") break;
      }
      return { after: "removed" };
    }
    if (e.kind === "approved" || e.kind === "run-ended") return { after: "other", detail: e.kind === "run-ended" ? e.verdict : "approved" };
  }
  return { after: "other" };
}

/** The wait a branch's events put a landing in, after `e`; null: unchanged. */
function waitAfter(e: Ev): WaitKind | null {
  switch (e.kind) {
    case "approved":
    case "waiting":
    case "run-restarted":
      return "line";
    case "run-started":
      return "checks";
    case "run-ended":
      return e.verdict === "passed" ? "checks" : "thread";
    case "sent-back":
      return "chat";
    case "answered":
      return e.answer === "needs-you" ? "you" : "thread";
    case "decision":
      return !e.answered ? "you" : e.answered === "message" ? "chat" : "thread";
    case "ruled":
      return e.act === "resolve" && e.verdict === "no-behaviour-change" ? "line" : e.act === "rule" && e.verdict === "try-again" ? "line" : null;
    case "cancelled":
      return "out";
    default:
      return null;
  }
}

/** How a conflict ended: the entry's events after it, up to its next run. */
function conflictEnd(after: readonly Ev[]): ConflictEnd {
  let sent = false;
  for (const e of after) {
    if (e.kind === "run-started") return sent ? "sent-back" : "thread-resolved";
    if (e.kind === "ruled" && e.act === "resolve") {
      if (e.verdict === "no-behaviour-change") return "thread-resolved";
      sent = true;
    }
    if (e.kind === "sent-back") sent = true;
    if (e.kind === "answered" && e.answer === "fixed" && sent) return "chat-fixed";
    if (e.kind === "decision" && !e.answered && e.decisionKind === "behaviour-differs") return "user-decided";
    if (e.kind === "decision" && !e.answered && e.decisionKind === "out-of-tries") return "out-of-tries";
    if (e.kind === "cancelled" || e.kind === "landed") return e.kind === "cancelled" ? (sent ? "sent-back" : "removed") : "thread-resolved";
  }
  return sent ? "sent-back" : "open";
}

export function mergeDigest(input: DigestInput): MergeDigest {
  const cap = input.cap ?? DIGEST_CAP;
  const { since, until } = input;
  const inside = (at: string): boolean => at >= since && at < until;
  const all = [...input.events].sort((a, b) => a.seq - b.seq);
  const events = all.filter((e) => e.at < until);
  const period = events.filter((e) => inside(e.at));
  const byBranch = new Map<string, Ev[]>();
  const byEntry = new Map<string, Ev[]>();
  for (const e of events) {
    if (e.branch) (byBranch.get(e.branch) ?? byBranch.set(e.branch, []).get(e.branch)!).push(e);
    if (e.entry) (byEntry.get(e.entry) ?? byEntry.set(e.entry, []).get(e.entry)!).push(e);
  }

  // ---- landings, and the Lands each took -------------------------------------------------------------------------
  interface Cycle {
    branch: string;
    lands: Of<"approved">[];
    landed?: Of<"landed">;
    events: Ev[];
  }
  const cycles: Cycle[] = [];
  for (const [branch, list] of byBranch) {
    if (list.some(isRelease)) continue;
    let cur: Cycle = { branch, lands: [], events: [] };
    for (const e of list) {
      if (isLand(e)) cur.lands.push(e);
      if (cur.lands.length) cur.events.push(e);
      if (e.kind === "landed") {
        cur.landed = e;
        cycles.push(cur);
        cur = { branch, lands: [], events: [] };
      }
    }
    if (cur.lands.length) cycles.push(cur);
  }
  const counted = cycles.filter((c) => (c.landed ? inside(c.landed.at) : inside(c.lands.at(-1)!.at)));

  const landedEvents = period.filter((e): e is Of<"landed"> => e.kind === "landed");
  const releaseLandings = landedEvents.filter((e) => (byBranch.get(e.branch ?? "") ?? []).some(isRelease));
  const branchLandings = landedEvents.filter((e) => !releaseLandings.includes(e));

  const byCause = Object.fromEntries(REPEAT_CAUSES.map((c) => [c, 0])) as Record<RepeatCause, number>;
  const repeats = counted
    .filter((c) => c.lands.length > 1)
    .map((c) => {
      const list = byBranch.get(c.branch)!;
      const extra = c.lands.slice(1).map((l) => {
        const cause = causeOf(list.filter((e) => e.seq < l.seq));
        byCause[cause.after]++;
        return { entry: l.entry ?? "", at: l.at, seq: l.seq, ...cause };
      });
      return { branch: c.branch, lands: c.lands.length, landed: !!c.landed, extra, last: (c.landed ?? c.lands.at(-1)!).at };
    })
    .sort((a, b) => b.lands - a.lands || b.last.localeCompare(a.last))
    .map(({ last: _l, ...r }) => r);

  // ---- Land → landed, by what it waited on ----------------------------------------------------------------------
  const per: { branch: string; entry: string; total: number; wait: Record<WaitKind, number> }[] = [];
  for (const c of counted) {
    if (!c.landed) continue;
    const wait = Object.fromEntries(WAIT_KINDS.map((k) => [k, 0])) as Record<WaitKind, number>;
    let state: WaitKind = "line";
    let at = c.lands[0]!.at;
    for (const e of c.events) {
      if (e.seq < c.lands[0]!.seq) continue;
      wait[state] += span(at, e.at);
      at = e.at > at ? e.at : at;
      if (e === c.landed) break;
      state = waitAfter(e) ?? state;
    }
    per.push({ branch: c.branch, entry: c.landed.entry ?? "", total: span(c.lands[0]!.at, c.landed.at), wait });
  }
  const byWait = Object.fromEntries(
    WAIT_KINDS.map((k) => {
      const had = per.filter((p) => p.wait[k] > 0);
      const longest = longestOf(had.map((p) => ({ branch: p.branch, entry: p.entry, ms: p.wait[k] })));
      return [k, { landings: had.length, totalMs: had.reduce((s, p) => s + p.wait[k], 0), typicalMs: median(had.map((p) => p.wait[k])), ...(longest ? { longest } : {}) }];
    }),
  ) as MergeDigest["landTime"]["byWait"];
  const longestLand = longestOf(per.map((p) => ({ branch: p.branch, entry: p.entry, ms: p.total })));

  // ---- conflicts ----------------------------------------------------------------------------------------------
  const entryOf = new Map<string, MergeEntry>();
  for (const r of input.rows ?? []) if (r.entry) entryOf.set(r.id, r.entry);
  for (const e of input.entries ?? []) entryOf.set(e.id, e);
  const conflictRuns = period.filter((e): e is Of<"run-ended"> => e.kind === "run-ended" && e.verdict === "conflict");
  const byEnd = Object.fromEntries(CONFLICT_ENDS.map((k) => [k, 0])) as Record<ConflictEnd, number>;
  const files = new Map<string, (DigestRef & { ended: ConflictEnd })[]>();
  let partial = 0;
  for (const ev of conflictRuns) {
    const later = (byEntry.get(ev.entry ?? "") ?? []).filter((e) => e.seq > ev.seq);
    const ended = conflictEnd(later);
    byEnd[ended]++;
    let names = ev.files;
    if (!names) {
      const entry = entryOf.get(ev.entry ?? "");
      const fromWhy = filesFromWhy(ev.why);
      if (entry && ev.run && entry.run === ev.run && entry.conflictFiles?.length) names = entry.conflictFiles;
      else if (fromWhy) {
        names = fromWhy.files;
        if (fromWhy.files.length < fromWhy.total) partial++;
      } else {
        names = [];
        partial++;
      }
    }
    for (const f of new Set(names)) (files.get(f) ?? files.set(f, []).get(f)!).push({ ...refOf(ev), ended });
  }
  const byFile = [...files]
    .map(([file, runs]) => ({ file, count: runs.length, runs }))
    .sort((a, b) => b.count - a.count || a.file.localeCompare(b.file));

  // ---- failing tests ------------------------------------------------------------------------------------------
  const ends = period.filter((e): e is Of<"run-ended"> => e.kind === "run-ended" && !!e.run);
  const tests = new Map<string, MergeDigest["failures"]["tests"]["items"][number]>();
  const byBlame: Partial<Record<FailureBlame, number>> = {};
  let runsMissing = 0;
  const readRun = input.run;
  if (readRun) {
    for (const ev of ends) {
      const run: MergeRun | null = readRun(ev.run!);
      if (!run) {
        runsMissing++;
        continue;
      }
      const blame: FailureBlame = run.verdict === "passed" ? "flaky" : run.verdict === "waiting" ? "unclear" : (run.blame ?? ev.blame ?? "unclear");
      for (const s of run.steps) {
        if (s.kind !== "check") continue;
        for (const f of s.failures ?? []) {
          const check = s.id.replace(/^check:/, "");
          const key = `${blame}\u0000${check}\u0000${f.file ?? ""}\u0000${f.name ?? ""}`;
          const t = tests.get(key) ?? { check, ...(f.file ? { file: f.file } : {}), ...(f.name ? { name: f.name } : {}), blame, count: 0, firstSeen: ev.at, lastSeen: ev.at, runs: [], branches: [] };
          if (!t.runs.includes(run.id)) {
            t.count++;
            t.runs.push(run.id);
            byBlame[blame] = (byBlame[blame] ?? 0) + 1;
          }
          if (ev.at < t.firstSeen) t.firstSeen = ev.at;
          if (ev.at > t.lastSeen) t.lastSeen = ev.at;
          if (ev.branch && !t.branches.includes(ev.branch)) t.branches.push(ev.branch);
          tests.set(key, t);
        }
      }
    }
  }
  const testList = [...tests.values()].sort((a, b) => b.count - a.count || b.lastSeen.localeCompare(a.lastSeen));

  // ---- the merge thread's picks -------------------------------------------------------------------------------
  const picks = new Map<string, (DigestRef & { why: string })[]>();
  for (const e of period) {
    if (e.kind !== "ruled" || e.act !== "extend") continue;
    for (const check of (e.verdict ?? "").split(",").map((c) => c.trim()).filter(Boolean)) (picks.get(check) ?? picks.set(check, []).get(check)!).push({ ...refOf(e), why: e.why });
  }
  const pickList = [...picks].map(([check, list]) => ({ check, count: list.length, list: list.slice(0, cap) })).sort((a, b) => b.count - a.count || a.check.localeCompare(b.check));

  // ---- send-backs and their answers ---------------------------------------------------------------------------
  const answerOf = new Map<string, "fixed" | "needs-you" | "cant">();
  for (const e of events) if (e.kind === "answered" && !answerOf.has(e.request)) answerOf.set(e.request, e.answer);
  const sends = period.filter((e): e is Of<"sent-back"> => e.kind === "sent-back");
  const sendByCause: MergeDigest["sendBacks"]["byCause"] = {};
  const sendList = sends.map((e) => {
    const answer = e.request ? answerOf.get(e.request) : undefined;
    const c = (sendByCause[e.cause as SentBackFor] ??= { count: 0, fixed: 0, needsYou: 0, cant: 0, unanswered: 0 });
    c.count++;
    if (answer === "fixed") c.fixed++;
    else if (answer === "needs-you") c.needsYou++;
    else if (answer === "cant") c.cant++;
    else c.unanswered++;
    return { ...refOf(e), cause: e.cause, ...(answer ? { answer } : {}) };
  });

  // ---- decisions that waited on the user ----------------------------------------------------------------------
  // A decision waits until the user answers it, or until it no longer stands: its entry moved on (approved again,
  // a run started, removed, landed, another decision raised) or a newer Land of its branch replaced the entry.
  const raisedSeen = new Set<string>();
  const waits: (DigestRef & { kind: Of<"decision">["decisionKind"]; ms: number; open?: true })[] = [];
  for (const e of period) {
    if (e.kind !== "decision" || e.answered || raisedSeen.has(e.decision)) continue;
    raisedSeen.add(e.decision);
    const end = (byBranch.get(e.branch ?? "") ?? []).find(
      (x) =>
        x.seq > e.seq &&
        ((x.kind === "decision" && x.decision === e.decision && !!x.answered) ||
          (x.entry === e.entry && (x.kind === "approved" || x.kind === "run-started" || x.kind === "cancelled" || x.kind === "landed" || (x.kind === "decision" && x.decision !== e.decision))) ||
          (x.entry !== e.entry && isLand(x))),
    );
    waits.push({ ...refOf(e), kind: e.decisionKind, ms: span(e.at, end ? end.at : until), ...(end ? {} : { open: true as const }) });
  }
  waits.sort((a, b) => b.ms - a.ms);

  // ---- pauses and restarts ------------------------------------------------------------------------------------
  const pauseList = period
    .filter((e): e is Of<"paused"> => e.kind === "paused")
    .map((e) => {
      const resumed = events.find((r) => r.kind === "resumed" && r.seq > e.seq);
      return { pause: e.pause, self: e.self, at: e.at, ...(resumed ? { ms: span(e.at, resumed.at) } : {}), ...(e.run ? { run: e.run } : {}), why: e.why };
    });
  const pauseBy: MergeDigest["pauses"]["byCause"] = {};
  for (const p of pauseList) pauseBy[p.pause] = (pauseBy[p.pause] ?? 0) + 1;
  const restartList = period.filter((e): e is Of<"run-restarted"> => e.kind === "run-restarted").map((e) => ({ ...refOf(e), cause: e.cause }));
  const restartBy: MergeDigest["restarts"]["byCause"] = {};
  for (const r of restartList) restartBy[r.cause] = (restartBy[r.cause] ?? 0) + 1;

  // ---- each check's time --------------------------------------------------------------------------------------
  const checkTimes = new Map<string, { ms: number[]; failed: number; slowest?: DigestRef & { ms: number } }>();
  for (const e of period) {
    if (e.kind !== "step-ended" || !e.runStep.startsWith("check:")) continue;
    const id = e.runStep.slice("check:".length);
    const c = checkTimes.get(id) ?? checkTimes.set(id, { ms: [], failed: 0 }).get(id)!;
    if (e.result === "failed") c.failed++;
    if (e.result !== "passed" || !(e.ms > 0)) continue;
    c.ms.push(e.ms);
    if (!c.slowest || e.ms > c.slowest.ms) c.slowest = { ...refOf(e), ms: e.ms };
  }
  const checkList = [...checkTimes]
    .filter(([, c]) => c.slowest)
    .map(([check, c]) => ({ check, runs: c.ms.length, failed: c.failed, typicalMs: median(c.ms)!, slowest: c.slowest! }))
    .sort((a, b) => b.typicalMs - a.typicalMs || a.check.localeCompare(b.check));

  const first = input.eventsFrom ?? all[0]?.at;
  return {
    since,
    until,
    ...(first ? { eventsFrom: first } : {}),
    landed: {
      branches: new Set(branchLandings.map((e) => e.branch)).size,
      landings: branchLandings.length,
      releases: releaseLandings.length,
      list: capped(
        [...branchLandings].reverse().map((e) => ({ ...refOf(e), sha: e.sha })),
        cap,
      ),
    },
    repeatLands: { branches: repeats.length, waiting: repeats.filter((r) => !r.landed).length, extra: repeats.reduce((s, r) => s + r.extra.length, 0), byCause, list: capped(repeats, cap) },
    conflicts: { runs: conflictRuns.length, byEnd, byFile: capped(byFile.map((f) => ({ ...f, runs: f.runs.slice(0, cap) })), cap), partial },
    failures: { byBlame, tests: capped(testList.map((t) => ({ ...t, runs: t.runs.slice(-cap), branches: t.branches.slice(0, cap) })), cap), runsMissing, ...(input.run ? {} : { unread: true as const }) },
    picks: capped(pickList, cap),
    sendBacks: { total: sends.length, byCause: sendByCause, list: capped([...sendList].reverse(), cap) },
    landTime: { count: per.length, typicalMs: median(per.map((p) => p.total)), ...(longestLand ? { longest: longestLand } : {}), byWait },
    waitedOnYou: { totalMs: waits.reduce((s, w) => s + w.ms, 0), decisions: waits.length, list: capped(waits, cap) },
    pauses: { count: pauseList.length, byCause: pauseBy, list: capped([...pauseList].reverse(), cap) },
    restarts: { count: restartList.length, byCause: restartBy, list: capped([...restartList].reverse(), cap) },
    checks: capped(checkList, cap),
  };
}
