import { describe, test } from "node:test";
import { expect } from "./testing/expect";
import type { MergeEvent, MergeEventInput, MergeRun } from "../../shared/merge-queue";
import { CONFLICT_ENDS, type ConflictEnd, digestHealth, type MergeDigest, type RepeatCause, WAIT_KINDS, type WaitKind } from "../../shared/merge-digest";
import { filesFromWhy, mergeDigest, periodOf } from "./digest";
import { median } from "./estimate";

/**
 * The history summary as a rule over synthetic event logs: each story below is one branch's way through the queue,
 * with what it must add to the summary written by hand. Any set of stories, run side by side in any order of their
 * starts, must give exactly the sum of what each adds. (Broken in a scratch copy to see it fail: a cycle that doesn't
 * close at its landing, and a decision's wait that runs to the period's end after its entry moved on, each turn it red.)
 */

const T0 = Date.UTC(2026, 11, 1, 0, 0);
const MIN = 60_000;
const SINCE = new Date(T0 - 60 * MIN).toISOString();
const UNTIL = new Date(T0 + 24 * 60 * MIN).toISOString();

/** An event of a story: its branch, actor and words are filled in. */
type StoryEvent = MergeEventInput extends infer U ? (U extends unknown ? Omit<U, "branch" | "by" | "why" | "at"> & { why?: string } : never) : never;
type Step = [min: number, ev: StoryEvent];
interface Expect {
  landed: number;
  release?: true;
  lands: number;
  causes: { after: RepeatCause; detail?: string }[];
  conflicts: { files: string[]; ended: ConflictEnd; partial?: true }[];
  sendBacks: { cause: string; answer?: string }[];
  /** Each landing's Land → landed, by wait, minutes. */
  landings: Partial<Record<WaitKind, number>>[];
  /** Decisions raised, the minutes they waited on the user, and the minute one still waits from (to the period's end). */
  decisions: number;
  youMin: number;
  youOpenFrom?: number;
  picks: string[];
  restarts: string[];
  checkMs: number[];
}
interface Story {
  name: string;
  steps: Step[];
  want: Expect;
}

const base: Omit<Expect, "landed" | "lands"> = { causes: [], conflicts: [], sendBacks: [], landings: [], decisions: 0, youMin: 0, picks: [], restarts: [], checkMs: [] };
const STORIES: Story[] = [
  {
    name: "clean",
    steps: [
      [0, { kind: "approved", entry: "e1", commit: "c", via: "land-button" }],
      [1, { kind: "run-started", entry: "e1", run: "r1", fingerprint: "f", base: "b", commit: "c" }],
      [2, { kind: "step-ended", entry: "e1", run: "r1", runStep: "check:unit", result: "passed", ms: 60_000 }],
      [3, { kind: "run-ended", entry: "e1", run: "r1", verdict: "passed" }],
      [3, { kind: "landed", entry: "e1", run: "r1", sha: "s", from: "f" }],
    ],
    want: { ...base, landed: 1, lands: 1, landings: [{ line: 1, checks: 2 }], checkMs: [60_000] },
  },
  {
    name: "conflict the thread resolves",
    steps: [
      [0, { kind: "approved", entry: "e1", commit: "c", via: "typed" }],
      [1, { kind: "run-started", entry: "e1", run: "r1", fingerprint: "f", base: "b", commit: "c" }],
      [2, { kind: "run-ended", entry: "e1", run: "r1", verdict: "conflict", files: ["docs/a.md", "src/b.ts"] }],
      [3, { kind: "ruled", entry: "e1", act: "extend", verdict: "e2e, unit", read: [] }],
      [5, { kind: "ruled", entry: "e1", act: "resolve", verdict: "no-behaviour-change", read: [] }],
      [6, { kind: "run-started", entry: "e1", run: "r2", fingerprint: "f", base: "b", commit: "c" }],
      [8, { kind: "step-ended", entry: "e1", run: "r2", runStep: "check:unit", result: "passed", ms: 120_000 }],
      [10, { kind: "run-ended", entry: "e1", run: "r2", verdict: "passed" }],
      [10, { kind: "landed", entry: "e1", run: "r2", sha: "s", from: "f" }],
    ],
    want: { ...base, landed: 1, lands: 1, conflicts: [{ files: ["docs/a.md", "src/b.ts"], ended: "thread-resolved" }], landings: [{ line: 2, checks: 5, thread: 3 }], picks: ["e2e", "unit"], checkMs: [120_000] },
  },
  {
    name: "conflict its chat fixes (files from its words only)",
    steps: [
      [0, { kind: "approved", entry: "e1", commit: "c", via: "land-button" }],
      [1, { kind: "run-started", entry: "e1", run: "r1", fingerprint: "f", base: "b", commit: "c" }],
      [2, { kind: "run-ended", entry: "e1", run: "r1", verdict: "conflict", why: "Run conflicted: conflicts with master in 3 files: docs/a.md, x.ts, …" }],
      [3, { kind: "sent-back", entry: "e1", run: "r1", cause: "conflict", request: "rq1" }],
      [13, { kind: "answered", entry: "e1", request: "rq1", answer: "fixed" }],
      [14, { kind: "approved", entry: "e1", commit: "c2", via: "fix" }],
      [15, { kind: "run-started", entry: "e1", run: "r2", fingerprint: "f", base: "b", commit: "c2" }],
      [20, { kind: "run-ended", entry: "e1", run: "r2", verdict: "passed" }],
      [20, { kind: "landed", entry: "e1", run: "r2", sha: "s", from: "f" }],
    ],
    want: { ...base, landed: 1, lands: 1, conflicts: [{ files: ["docs/a.md", "x.ts"], ended: "chat-fixed", partial: true }], sendBacks: [{ cause: "conflict", answer: "fixed" }], landings: [{ line: 2, checks: 6, thread: 2, chat: 10 }] },
  },
  {
    name: "drafts changed after the fix: Land again on its decision",
    steps: [
      [0, { kind: "approved", entry: "e1", commit: "c", via: "land-button" }],
      [1, { kind: "run-started", entry: "e1", run: "r1", fingerprint: "f", base: "b", commit: "c" }],
      [2, { kind: "run-ended", entry: "e1", run: "r1", verdict: "conflict", files: ["docs/a.md"] }],
      [3, { kind: "sent-back", entry: "e1", run: "r1", cause: "conflict", request: "rq1" }],
      [4, { kind: "answered", entry: "e1", request: "rq1", answer: "fixed" }],
      [5, { kind: "decision", entry: "e1", decision: "dc1", decisionKind: "drafts-changed" }],
      [65, { kind: "decision", entry: "e1", decision: "dc1", decisionKind: "drafts-changed", answered: "land" }],
      [65, { kind: "approved", entry: "e1", commit: "c2", via: "land-button" }],
      [66, { kind: "run-started", entry: "e1", run: "r2", fingerprint: "f", base: "b", commit: "c2" }],
      [67, { kind: "run-restarted", entry: "e1", run: "r2", cause: "machine-retry", count: 1 }],
      [68, { kind: "run-started", entry: "e1", run: "r3", fingerprint: "f", base: "b", commit: "c2" }],
      [70, { kind: "run-ended", entry: "e1", run: "r3", verdict: "passed" }],
      [70, { kind: "landed", entry: "e1", run: "r3", sha: "s", from: "f" }],
    ],
    want: { ...base, landed: 1, lands: 2, causes: [{ after: "decision", detail: "drafts-changed" }], conflicts: [{ files: ["docs/a.md"], ended: "chat-fixed" }], sendBacks: [{ cause: "conflict", answer: "fixed" }], landings: [{ line: 3, checks: 4, thread: 2, chat: 1, you: 60 }], decisions: 1, youMin: 60, restarts: ["machine-retry"] },
  },
  {
    name: "removed after a conflict, then Land again",
    steps: [
      [0, { kind: "approved", entry: "e1", commit: "c", via: "land-button" }],
      [1, { kind: "run-started", entry: "e1", run: "r1", fingerprint: "f", base: "b", commit: "c" }],
      [2, { kind: "run-ended", entry: "e1", run: "r1", verdict: "conflict", files: ["docs/a.md"] }],
      [3, { kind: "cancelled", entry: "e1" }],
      [30, { kind: "approved", entry: "e2", commit: "c2", via: "land-button" }],
      [31, { kind: "run-started", entry: "e2", run: "r2", fingerprint: "f", base: "b", commit: "c2" }],
      [35, { kind: "run-ended", entry: "e2", run: "r2", verdict: "passed" }],
      [35, { kind: "landed", entry: "e2", run: "r2", sha: "s", from: "f" }],
    ],
    want: { ...base, landed: 1, lands: 2, causes: [{ after: "removed", detail: "conflict" }], conflicts: [{ files: ["docs/a.md"], ended: "removed" }], landings: [{ line: 2, checks: 5, thread: 1, out: 27 }] },
  },
  {
    name: "a decision left behind by a newer Land",
    steps: [
      [0, { kind: "approved", entry: "e1", commit: "c", via: "land-button" }],
      [1, { kind: "run-started", entry: "e1", run: "r1", fingerprint: "f", base: "b", commit: "c" }],
      [2, { kind: "run-ended", entry: "e1", run: "r1", verdict: "passed" }],
      [2, { kind: "decision", entry: "e1", decision: "dc1", decisionKind: "private-names" }],
      [12, { kind: "approved", entry: "e2", commit: "c2", via: "land-button" }],
      [13, { kind: "run-started", entry: "e2", run: "r2", fingerprint: "f", base: "b", commit: "c2" }],
      [15, { kind: "run-ended", entry: "e2", run: "r2", verdict: "passed" }],
      [15, { kind: "landed", entry: "e2", run: "r2", sha: "s", from: "f" }],
    ],
    want: { ...base, landed: 1, lands: 2, causes: [{ after: "decision", detail: "private-names" }], landings: [{ line: 2, checks: 3, you: 10 }], decisions: 1, youMin: 10 },
  },
  {
    name: "a release commit",
    steps: [
      [0, { kind: "approved", entry: "e1", commit: "c", via: "release" }],
      [1, { kind: "run-started", entry: "e1", run: "r1", fingerprint: "f", base: "b", commit: "c" }],
      [4, { kind: "run-ended", entry: "e1", run: "r1", verdict: "passed" }],
      [4, { kind: "landed", entry: "e1", run: "r1", sha: "s", from: "f" }],
    ],
    want: { ...base, landed: 0, release: true, lands: 0 },
  },
  {
    name: "landed, then newer work landed with Land Again",
    steps: [
      [0, { kind: "approved", entry: "e1", commit: "c", via: "land-button" }],
      [1, { kind: "run-started", entry: "e1", run: "r1", fingerprint: "f", base: "b", commit: "c" }],
      [2, { kind: "landed", entry: "e1", run: "r1", sha: "s", from: "f" }],
      [50, { kind: "approved", entry: "e2", commit: "c2", via: "land-button" }],
      [51, { kind: "run-started", entry: "e2", run: "r2", fingerprint: "f", base: "b", commit: "c2" }],
      [54, { kind: "landed", entry: "e2", run: "r2", sha: "s2", from: "f" }],
    ],
    // Two landings of one branch, each with its one Land: one branch, no repeat.
    want: { ...base, landed: 2, lands: 1, landings: [{ line: 1, checks: 1 }, { line: 1, checks: 3 }] },
  },
  {
    name: "out of tries, still waiting at the end",
    steps: [
      [0, { kind: "approved", entry: "e1", commit: "c", via: "land-button" }],
      [1, { kind: "run-started", entry: "e1", run: "r1", fingerprint: "f", base: "b", commit: "c" }],
      [2, { kind: "run-ended", entry: "e1", run: "r1", verdict: "failed", blame: "branch" }],
      [3, { kind: "sent-back", entry: "e1", run: "r1", cause: "checks", request: "rq1" }],
      [4, { kind: "answered", entry: "e1", request: "rq1", answer: "cant" }],
      [5, { kind: "decision", entry: "e1", decision: "dc1", decisionKind: "out-of-tries" }],
    ],
    want: { ...base, landed: 0, lands: 1, sendBacks: [{ cause: "checks", answer: "cant" }], decisions: 1, youOpenFrom: 5 },
  },
];

/** The events of these stories, story i on branch b<i> (release/rl_<i> for a release) starting `starts[i]` minutes
 *  after T0, in time order (ties: story order), numbered from 1. */
function logOf(stories: readonly Story[], starts: readonly number[]): MergeEvent[] {
  const all: { at: number; i: number; k: number; ev: MergeEventInput }[] = [];
  stories.forEach((s, i) => {
    const branch = s.want.release ? `release/rl_${i}` : `feat/b${i}`;
    s.steps.forEach(([min, ev], k) => {
      const at = T0 + (starts[i]! + min) * MIN;
      const entry = (ev as { entry?: string }).entry ? `${(ev as { entry: string }).entry}-${i}` : undefined;
      const run = (ev as { run?: string }).run ? `${(ev as { run: string }).run}-${i}` : undefined;
      const request = (ev as { request?: string }).request ? `${(ev as { request: string }).request}-${i}` : undefined;
      const decision = (ev as { decision?: string }).decision ? `${(ev as { decision: string }).decision}-${i}` : undefined;
      all.push({ at, i, k, ev: { by: "queue", why: "", ...ev, branch, ...(entry ? { entry } : {}), ...(run ? { run } : {}), ...(request ? { request } : {}), ...(decision ? { decision } : {}) } as MergeEventInput });
    });
  });
  all.sort((a, b) => a.at - b.at || a.i - b.i || a.k - b.k);
  return all.map((x, n) => ({ ...x.ev, seq: n + 1, at: new Date(x.at).toISOString() }) as MergeEvent);
}

const sum = (xs: readonly number[]): number => xs.reduce((a, b) => a + b, 0);

/** What the summary must say for these stories, from each story's own expectations. */
function expected(stories: readonly Story[], starts: readonly number[]) {
  const w = stories.map((s) => s.want);
  const branches = stories.map((s, i) => ({ s, i })).filter(({ s }) => s.want.landed > 0 && !s.want.release);
  const landed = w.flatMap((x) => x.landings.map((l) => sum(Object.values(l))));
  const end = Date.parse(UNTIL);
  const youMs = stories.map((s, i) => s.want.youMin * MIN + (s.want.youOpenFrom !== undefined ? end - (T0 + (starts[i]! + s.want.youOpenFrom) * MIN) : 0));
  const files = new Map<string, number>();
  for (const c of w.flatMap((x) => x.conflicts)) for (const f of c.files) files.set(f, (files.get(f) ?? 0) + 1);
  return {
    branches: branches.length,
    landings: sum(w.filter((x) => !x.release).map((x) => x.landed)),
    releases: w.filter((x) => x.release).length,
    repeat: w.filter((x) => x.lands > 1).length,
    extra: sum(w.map((x) => Math.max(0, x.lands - 1))),
    causes: w.flatMap((x) => x.causes).map((c) => `${c.after}:${c.detail ?? ""}`).sort(),
    conflicts: w.flatMap((x) => x.conflicts),
    files,
    sendBacks: w.flatMap((x) => x.sendBacks),
    landTypical: median(landed.map((m) => m * MIN)),
    byWait: Object.fromEntries(WAIT_KINDS.map((k) => [k, sum(w.flatMap((x) => x.landings.map((l) => l[k] ?? 0))) * MIN])),
    you: sum(youMs),
    decisions: sum(w.map((x) => x.decisions)),
    picks: w.flatMap((x) => x.picks).sort(),
    restarts: w.flatMap((x) => x.restarts),
    checkMs: w.flatMap((x) => x.checkMs),
  };
}

function check(d: MergeDigest, stories: readonly Story[], starts: readonly number[], label: string): void {
  const x = expected(stories, starts);
  const got = (what: string, a: unknown, b: unknown) => expect({ label, what, value: a }).toEqual({ label, what, value: b });
  got("branches landed", d.landed.branches, x.branches);
  got("landings", d.landed.landings, x.landings);
  got("releases", d.landed.releases, x.releases);
  got("landed list names each landing", d.landed.list.items.length + d.landed.list.more, x.landings);
  got("repeat branches", d.repeatLands.branches, x.repeat);
  got("extra Lands", d.repeatLands.extra, x.extra);
  got("repeats still waiting", d.repeatLands.waiting, 0); // every story with two Lands lands inside the period
  got("what came before each extra Land", d.repeatLands.list.items.flatMap((r) => r.extra.map((e) => `${e.after}:${e.detail ?? ""}`)).sort(), x.causes);
  got("byCause adds up", sum(Object.values(d.repeatLands.byCause)), x.extra);
  got("conflict runs", d.conflicts.runs, x.conflicts.length);
  got("how conflicts ended", CONFLICT_ENDS.map((k) => d.conflicts.byEnd[k]), CONFLICT_ENDS.map((k) => x.conflicts.filter((c) => c.ended === k).length));
  got("conflicts by file", Object.fromEntries(d.conflicts.byFile.items.map((f) => [f.file, f.count])), Object.fromEntries(x.files));
  got("partial conflicts", d.conflicts.partial, x.conflicts.filter((c) => c.partial).length);
  got("send-backs", d.sendBacks.total, x.sendBacks.length);
  got("send-back answers", d.sendBacks.list.items.map((s) => `${s.cause}:${s.answer ?? ""}`).sort(), x.sendBacks.map((s) => `${s.cause}:${s.answer ?? ""}`).sort());
  got("typical Land to landed", d.landTime.typicalMs, x.landTypical);
  got("waits", Object.fromEntries(WAIT_KINDS.map((k) => [k, d.landTime.byWait[k].totalMs])), x.byWait);
  got("waited on you", d.waitedOnYou.totalMs, x.you);
  got("decisions", d.waitedOnYou.decisions, x.decisions);
  got("picks", d.picks.items.flatMap((p) => Array(p.count).fill(p.check)).sort(), x.picks);
  got("restarts", d.restarts.list.items.map((r) => r.cause), x.restarts);
  got("check times", d.checks.items.flatMap((c) => (c.check === "unit" ? [c.runs] : [])), x.checkMs.length ? [x.checkMs.length] : []);
}

describe("the history summary", () => {
  test("any set of stories, started in any order, sums to what each adds", () => {
    let n = 0;
    for (let mask = 1; mask < 1 << STORIES.length; mask++) {
      const set = STORIES.filter((_, i) => mask & (1 << i));
      // Three orders of their starts: side by side, reversed, and staggered past each other's ends.
      for (const starts of [set.map(() => 0), set.map((_, i) => (set.length - i) * 7), set.map((_, i) => i * 90)]) {
        const d = mergeDigest({ events: logOf(set, starts), since: SINCE, until: UNTIL });
        check(d, set, starts, `${set.map((s) => s.name).join(" + ")} @ ${starts.join(",")}`);
        n++;
      }
    }
    expect(n).toBe(3 * ((1 << STORIES.length) - 1));
  });

  test("a landing counts by when it landed: at `since` it counts, at `until` it doesn't (its Lands still wait then)", () => {
    const story = STORIES[3]!; // two Lands, at +0 and +65 min; lands at +70
    for (const [landAt, landed, repeat] of [
      [Date.parse(SINCE) - 1, 0, 0],
      [Date.parse(SINCE), 1, 1],
      [Date.parse(UNTIL) - 1, 1, 1],
      [Date.parse(UNTIL), 0, 1],
    ] as const) {
      const start = (landAt - T0) / MIN - 70;
      const d = mergeDigest({ events: logOf([story], [start]), since: SINCE, until: UNTIL });
      expect({ landAt, landed: d.landed.branches, repeat: d.repeatLands.branches, waiting: d.repeatLands.waiting, open: d.repeatLands.list.items.map((r) => r.landed) }).toEqual({ landAt, landed, repeat, waiting: repeat && !landed ? 1 : 0, open: repeat ? [!!landed] : [] });
    }
  });

  test("lists keep 20 rows and count the rest; the counts stay whole", () => {
    const many = Array.from({ length: 25 }, () => STORIES[0]!);
    const d = mergeDigest({ events: logOf(many, many.map((_, i) => i * 5)), since: SINCE, until: UNTIL });
    expect([d.landed.branches, d.landed.list.items.length, d.landed.list.more]).toEqual([25, 20, 5]);
    expect(d.landed.list.items[0]!.branch).toBe("feat/b24"); // newest first
  });

  test("a conflict's files: the event's own, else its entry's when that run was its last, else its words", () => {
    const events = logOf([STORIES[2]!], [0]);
    const entry = { id: "e1-0", run: "r1-0", conflictFiles: ["docs/a.md", "x.ts", "y.ts"] } as never;
    const whole = mergeDigest({ events, entries: [entry], since: SINCE, until: UNTIL });
    expect([whole.conflicts.byFile.items.map((f) => f.file), whole.conflicts.partial]).toEqual([["docs/a.md", "x.ts", "y.ts"], 0]);
    expect(filesFromWhy("Run conflicted: conflicts with main in 1 file: a b.md.")).toEqual({ files: ["a b.md"], total: 1 });
    expect(filesFromWhy("Run failed: unit failed")).toBeNull();
  });

  test("failing tests by blame, from each run's record: a passed run's failures are flaky, a gone run is counted missing", () => {
    const set = [STORIES[0]!, STORIES[8]!];
    const events = logOf(set, [0, 0]);
    const fail = (file: string): MergeRun["steps"][number] => ({ id: "check:unit", kind: "check", label: "Unit", result: "failed", ms: 1, log: "x", failures: [{ file }] });
    const runs: Record<string, MergeRun> = {
      "r1-0": { id: "r1-0", verdict: "passed", steps: [fail("a.test.ts")] } as MergeRun,
    };
    const d = mergeDigest({ events, run: (id) => runs[id] ?? null, since: SINCE, until: UNTIL });
    expect([d.failures.byBlame, d.failures.runsMissing, d.failures.tests.items.map((t) => [t.file, t.blame, t.count, t.runs])]).toEqual([{ flaky: 1 }, 1, [["a.test.ts", "flaky", 1, ["r1-0"]]]]);
    expect(mergeDigest({ events, since: SINCE, until: UNTIL }).failures.unread).toBe(true);
  });

  test("the health line", () => {
    const d = mergeDigest({ events: logOf([STORIES[0]!, STORIES[3]!], [0, 0]), since: SINCE, until: UNTIL, eventsFrom: SINCE });
    expect(digestHealth(d, 30).line).toBe("Last 30 days: 2 branches landed · 1 needed more than one Land · typical Land to landed 37 min · cards waited on you 1 h");
    expect(digestHealth(mergeDigest({ events: [], since: SINCE, until: UNTIL, eventsFrom: new Date(T0).toISOString() }), 30).line).toBe("Since Dec 1: nothing landed.");
    expect(digestHealth(mergeDigest({ events: [], since: SINCE, until: UNTIL }), 7).line).toBe("Last 7 days: nothing landed.");
    // The event memory starts inside the period: the line says from when it counts.
    const late = mergeDigest({ events: logOf([STORIES[0]!], [0]), since: SINCE, until: UNTIL, eventsFrom: new Date(T0).toISOString() });
    expect(digestHealth(late, 30).line.startsWith("Since Dec 1: 1 branch landed")).toBe(true);
  });

  test("the period's words", () => {
    const now = Date.parse("2026-12-09T12:00:00.000Z");
    expect(periodOf(undefined, undefined, now)).toEqual({ since: "2026-11-09T12:00:00.000Z", until: "2026-12-09T12:00:00.000Z" });
    expect(periodOf("2026-12-01", "2026-12-08", now)).toEqual({ since: "2026-12-01T00:00:00.000Z", until: "2026-12-08T00:00:00.000Z" });
    for (const [s, u] of [["2026-12-08", "2026-12-01"], ["yesterday", undefined], [undefined, "12/08/2026"], ["2024-01-01", "2026-01-01"]] as const) expect(typeof periodOf(s, u, now)).toBe("string");
  });
});
