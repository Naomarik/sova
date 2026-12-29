import assert from "node:assert/strict";
import { test } from "node:test";
import type { QueueRow } from "./merge-queue";
import {
  branchLines,
  branchStateOf,
  type BranchState,
  GROUP_ORDER,
  groupCount,
  groupName,
  groupSessions,
  OLD_DAYS,
  recordedBranchState,
  rowLand,
  opensSummary,
  sessionBranches,
  sessionGroup,
  sessionMarks,
  startedWords,
  shownBranches,
  waitsOnYou,
  type BranchStage,
  type SessionFacts,
  type SessionGroupKey,
} from "./project-sessions";

const DAY = 86_400_000;
const NOW = Date.parse("2026-11-16T12:00:00Z");
const ON_ITS_WAY: BranchStage[] = ["ready", "in-line", "checking", "stuck"];

/** Each group's condition as the Sessions tab promises it; a session lists in the first one that holds. */
const HOLDS: Record<SessionGroupKey, (f: SessionFacts) => boolean> = {
  "needs-you": (f) => f.needsYou,
  working: (f) => f.working,
  ready: (f) => f.stages.some((s) => ON_ITS_WAY.includes(s)),
  // Finished: it has a branch and none is still live (each landed, or done: removed, missing, already in its target).
  landed: (f) => f.stages.length > 0 && f.stages.every((s) => s === "landed" || s === "done"),
  old: (f) => f.lastActive > 0 && NOW - f.lastActive >= OLD_DAYS * DAY,
  idle: () => true,
};

// Every combination of the facts at their edges: the stage lists cover none, all landed, landed beside not landed,
// each stage on its way alone and beside a landed or done one, done alone and beside landed or a live branch; the times
// cover unknown, just under and exactly OLD_DAYS.
const STAGE_LISTS: BranchStage[][] = [
  [], ["landed"], ["landed", "landed"], ["landed", "other"], ["other"], ["done"], ["done", "landed"], ["done", "other"],
  ...ON_ITS_WAY.map((s) => [s]), ...ON_ITS_WAY.map((s) => ["landed", s] as BranchStage[]), ...ON_ITS_WAY.map((s) => ["done", s] as BranchStage[]),
];
const TIMES = [0, NOW, NOW - OLD_DAYS * DAY + 1, NOW - OLD_DAYS * DAY, NOW - 30 * DAY];
const ALL: SessionFacts[] = [];
for (const needsYou of [false, true]) for (const working of [false, true]) for (const stages of STAGE_LISTS) for (const lastActive of TIMES) for (const archived of [false, true]) ALL.push({ needsYou, working, stages, lastActive, archived });

test("a session lists in the first group, in the list's order, whose condition holds; an archived one only where it needs you or works", () => {
  assert.deepEqual(GROUP_ORDER, ["needs-you", "working", "ready", "idle", "old", "landed"]);
  // The precedence differs from the display order: Landed beats Old and Idle, Old beats Idle.
  const order: SessionGroupKey[] = ["needs-you", "working", "ready", "landed", "old", "idle"];
  const expected = (f: SessionFacts) => (f.archived ? order.slice(0, 2) : order).find((k) => HOLDS[k](f)) ?? null;
  assert.equal(ALL.filter((f) => sessionGroup(f, NOW) !== expected(f)).length, 0);
  // The check catches a grouping that lets working beat Needs you.
  const broken = (f: SessionFacts, now: number) => (f.working ? "working" : sessionGroup(f, now));
  assert.ok(ALL.filter((f) => broken(f, NOW) !== expected(f)).length > 0);
  // And one that hides an archived session from Ready to land alone, or from every group but Landed.
  const unarchived = (f: SessionFacts) => sessionGroup({ ...f, archived: false }, NOW);
  const hides: ((k: SessionGroupKey | null) => boolean)[] = [(k) => k === "ready", (k) => k === "ready" || k === "idle" || k === "old"];
  for (const hidden of hides) assert.ok(ALL.some((f) => (f.archived && hidden(unarchived(f)) ? null : unarchived(f)) !== expected(f)));
});

test("Old starts at exactly OLD_DAYS without activity; an unknown time is never old", () => {
  const f = (lastActive: number): SessionFacts => ({ needsYou: false, working: false, stages: [], lastActive });
  assert.equal(sessionGroup(f(NOW - OLD_DAYS * DAY), NOW), "old");
  assert.equal(sessionGroup(f(NOW - OLD_DAYS * DAY + 1), NOW), "idle");
  assert.equal(sessionGroup(f(0), NOW), "idle");
});

test("groups come in the list's order, empty ones left out; Ready to land by stage then place, the rest newest first", () => {
  type S = { id: string } & SessionFacts & { position?: number };
  const s = (id: string, over: Partial<S>): S => ({ id, needsYou: false, working: false, stages: [], lastActive: NOW, ...over });
  const items = [
    s("stuck", { stages: ["stuck"], lastActive: NOW }),
    s("line2", { stages: ["in-line"], position: 2, lastActive: NOW }),
    s("line1", { stages: ["in-line"], position: 1, lastActive: NOW - DAY }),
    s("ready", { stages: ["ready"], lastActive: NOW - 2 * DAY }),
    s("checking", { stages: ["checking"], lastActive: NOW - 3 * DAY }),
    s("idle-old", { lastActive: NOW - 3 * DAY }),
    s("idle-new", { lastActive: NOW - DAY }),
    s("work", { working: true }),
  ];
  const g = groupSessions(items, (x) => x, NOW);
  assert.deepEqual(
    g.map((x) => [x.key, x.items.map((i) => i.id)]),
    [
      ["working", ["work"]],
      ["ready", ["ready", "checking", "line1", "line2", "stuck"]],
      ["idle", ["idle-new", "idle-old"]],
    ],
  );
});

test("archived sessions leave the groups and their counts; a group of archived ones alone is left out", () => {
  type S = { id: string } & SessionFacts;
  const s = (id: string, over: Partial<S>): S => ({ id, needsYou: false, working: false, stages: [], lastActive: NOW, ...over });
  const items = [
    s("ready", { stages: ["ready"] }),
    s("ready-archived", { stages: ["ready"], archived: true }),
    s("stuck-archived", { stages: ["stuck"], archived: true }),
    s("idle-archived", { archived: true }),
    s("landed", { stages: ["landed"] }),
    s("landed-archived", { stages: ["landed"], archived: true }),
    s("blocked-archived", { stages: ["ready"], needsYou: true, archived: true }),
    s("working-archived", { stages: ["landed"], working: true, archived: true }),
  ];
  assert.deepEqual(
    groupSessions(items, (x) => x, NOW).map((g) => [g.key, g.items.map((i) => i.id), groupCount(g.key, g.items.map((i) => i.stages))]),
    [
      ["needs-you", ["blocked-archived"], "1 waiting on you"],
      ["working", ["working-archived"], "1 session"],
      ["ready", ["ready"], "1 ready"],
      ["landed", ["landed"], "1 session"],
    ],
  );
  assert.deepEqual(groupSessions(items.filter((i) => i.archived && !i.needsYou && !i.working), (x) => x, NOW), []);
});

test("whether a session is archived is the session list's word where it holds it, else the project's reading", () => {
  const row = (archived?: true, over = {}) => ({ running: false, workers: 0, ...(archived ? { archived } : {}), ...over });
  const s = (archived: boolean, over = {}) => ({ archived, busy: false, live: null, ...over });
  // Archived a moment ago, or unarchived: the project's reading is still the old one.
  assert.equal(sessionMarks(row(), s(true)).archived, true);
  assert.equal(sessionMarks(row(true), s(false)).archived, false);
  assert.equal(sessionMarks(row(true), undefined).archived, true);
  assert.equal(sessionMarks(row(), undefined).archived, false);
  // An archived session still works while its turn or a worker of its runs, from whichever read places it.
  for (const works of [s(true, { busy: true }), s(true, { workers: { working: 1, total: 1 } })]) assert.equal(sessionMarks(row(true), works).working, true);
  for (const works of [{ running: true }, { workers: 1 }]) assert.equal(sessionMarks(row(true, works), undefined).working, true);
  assert.equal(sessionMarks(row(true, { running: true }), s(true)).working, false, "the list says it stopped");
});

test("with no digest, an archived session never waits on you", () => {
  const asks = { busy: false, align: { openQuestions: 2 } } as Parameters<typeof waitsOnYou>[0];
  assert.equal(waitsOnYou(asks), true);
  assert.equal(waitsOnYou({ ...asks, archived: true }), false);
});

test("Ready to land's count names each session once, by its best stage", () => {
  assert.equal(groupCount("ready", [["ready"], ["in-line"], ["in-line", "stuck"], ["stuck"], ["stuck", "other"]]), "1 ready · 2 in line · 2 stuck");
  assert.equal(groupCount("idle", [[]]), "1 session");
  assert.equal(groupCount("ready", [["ready"], ["held"], ["held", "other"]]), "1 ready · 2 can't land yet");
});

test("a marked branch something holds lists with the ready ones, in its own words, never In progress", () => {
  const held = branchStateOf("b", qrow("marked-held", { label: "Marked done · can't land yet", tone: "warn", reason: "2 uncommitted files." }));
  assert.deepEqual([held.stage, held.word, held.tone, held.why], ["held", "Marked done · can't land yet", "warn", "2 uncommitted files."]);
  const docs = branchStateOf("b", qrow("checking-docs", { label: "Marked done · checking its docs", tone: "info" }));
  assert.deepEqual([docs.stage, docs.word, docs.why], ["held", "Marked done · checking its docs", undefined]);
  assert.equal(sessionGroup({ needsYou: false, working: false, lastActive: 0, stages: ["held"] }, 0), "ready");
  // Ready by its best stage: a ready branch first, a held one after the queue's.
  assert.equal(rowLand([held]), undefined, "no row Land for a held branch");
});

test("a ready branch carries its chat's failing check reading as a caution, for its line and Land's confirm", () => {
  const cautions = [{ state: "caution" as const, text: "Chat's last test run failed at c0ffee1: 1 failing file." }, { from: { id: "g", title: "Guard" }, state: "fail" as const, text: "2 broken" }];
  const b = branchStateOf("b", qrow("ready", { action: "land", label: "Ready to land", mark: { chat: "Chat: marked done at c0ffee1", code: "Code: …", cautions } }), { worktree: "/w" });
  assert.deepEqual([b.stage, b.word, b.tone, b.cautions, b.why], ["ready", "Ready to land", "success", cautions, undefined]);
  assert.equal(branchStateOf("b", qrow("ready", { action: "land" }), { worktree: "/w" }).cautions, undefined);
});

const qrow = (key: QueueRow["key"], over: Partial<QueueRow> = {}): QueueRow => ({ key, label: `label of ${key}`, tone: "neutral", notes: [], action: "none", ...over });
const KEYS: QueueRow["key"][] = [
  "uncommitted", "no-commits", "ready", "done", "not-marked", "marked-held", "checking-docs", "landing-specs", "conflicting", "in-progress", "blocked", "stale",
  "no-reading", "drafts-to-land", "queued", "checking", "conflict", "behaviour-differs", "review-flagged", "unattributed", "needs-fix",
  "with-chat", "needs-you", "drafts-changed", "landed", "request-review", "requested", "pushed", "closed", "merged", "cleaned-up", "dropped", "removed",
];

test("every branch state says itself in words: never empty, never a bare Not ready", () => {
  for (const k of KEYS) {
    const b = branchStateOf("feat/x", qrow(k));
    assert.ok(b.word && b.word !== "Not ready", k);
    if (b.stage === "stuck") assert.ok(b.why, `${k}: stuck says why`);
  }
  assert.equal(branchStateOf("b", qrow("queued"), { position: 2 }).word, "In line · 2nd");
  assert.equal(branchStateOf("b", qrow("uncommitted", { detail: "2 files not committed" })).word, "2 files not committed");
  assert.equal(branchStateOf("b", qrow("needs-fix", { label: "Needs a fix", reason: "The last check failed.\nmore" })).why, "Needs a fix: The last check failed.");
});

test("a ready branch carries Land only when the queue offers it and its folder is known", () => {
  assert.deepEqual(branchStateOf("b", qrow("ready", { action: "land" }), { worktree: "/w", commit: "abc" }).land, { worktree: "/w", commit: "abc" });
  assert.equal(branchStateOf("b", qrow("ready", { action: "none" }), { worktree: "/w" }).land, undefined);
  assert.equal(branchStateOf("b", qrow("ready", { action: "land" })).land, undefined);
});

test("a recorded branch falls back to git's facts; a queue stage wins over them", () => {
  // Git finding the tip in the target isn't a landing: a branch with no commit of its own that took master's newest reads so.
  assert.deepEqual(recordedBranchState({ branch: "b", state: "merged", merged: true, target: "master" }, null), { branch: "b", stage: "done", word: "Already in master", tone: "muted" });
  assert.equal(recordedBranchState({ branch: "b", state: "merged", merged: true, mergedAt: "2026-11-10T00:00:00Z" }, null).stage, "landed");
  assert.equal(recordedBranchState({ branch: "b", state: "open", dirty: true }, null).word, "Uncommitted changes");
  assert.equal(recordedBranchState({ branch: "b", state: "open", ahead: 1 }, null).word, "1 commit ahead");
  assert.equal(recordedBranchState({ branch: "b", state: "open", ahead: 3 }, null).word, "3 commits ahead");
  assert.equal(recordedBranchState({ branch: "b", state: "open", ahead: 0 }, null).word, "No commits yet");
  // Git failed: its 0 is no count.
  assert.equal(recordedBranchState({ branch: "b", state: "open", ahead: 0, uncounted: true }, null).word, "Git can't read its branch");
  const line = branchStateOf("b", qrow("queued"), { position: 1 });
  assert.equal(recordedBranchState({ branch: "b", state: "open", dirty: true }, line), line);
});

test("a branch reads from its chat's own worktree row where the chat tracks it; the recorded branch only stands in where it doesn't", () => {
  const recorded = { branch: "sova/own", state: "open" as const, ahead: 2, target: "master", worktree: "/w/own" };
  const none = () => undefined;
  // What the session list carries for a chat's worktree that is Ready to land where the queue serves the repo.
  const tracks = (branch: string, path: string) => ({
    branches: [{ path, branch, status: "active" as const, exists: true, mergeServed: true as const, mergeProject: { target: "master", checks: "declared" as const } }],
    readiness: { badge: "ready", since: 0, trees: [{ path, branch, state: "ready", reason: "Ready to land", landing: { state: "ready", commit: "abc" } }] },
  });
  // No row from the session list (another host, before its first read, a session with no `worktrees` entry): recorded.
  for (const s of [undefined, {}, { branches: [] }]) assert.deepEqual(sessionBranches(recorded, s as never, none).map((b) => [b.branch, b.word]), [["sova/own", "2 commits ahead"]]);
  // The chat tracks the branch: its own reading, once, with the queue's Land; the recorded "2 commits ahead" is gone.
  const own = sessionBranches(recorded, tracks("sova/own", "/w/own") as never, none);
  assert.deepEqual(own.map((b) => [b.branch, b.stage, b.word]), [["sova/own", "ready", "Ready to land"]]);
  assert.deepEqual(own[0]!.land, { worktree: "/w/own", commit: "abc", target: "master" });
  // The chat tracks only another branch: the session's own recorded branch still lists, first.
  assert.deepEqual(sessionBranches(recorded, tracks("feat/other", "/w/other") as never, none).map((b) => [b.branch, b.word]), [["sova/own", "2 commits ahead"], ["feat/other", "Ready to land"]]);
  // A session in the project root with nothing tracked has no branch.
  assert.deepEqual(sessionBranches({ branch: null }, undefined, none), []);
});

test("a marked branch where the queue doesn't serve (not set up, switched off): Done, no Land", () => {
  const none = () => undefined;
  const tracks = (mergeProject: Record<string, unknown>) => ({
    branches: [{ path: "/w/x", branch: "feat/x", status: "active" as const, exists: true, mergeProject }],
    readiness: { badge: "ready", since: 0, trees: [{ path: "/w/x", branch: "feat/x", state: "ready", landing: { state: "ready", commit: "abc" } }] },
  });
  for (const p of [{ target: "master", checks: "unset" }, { target: "master", checks: "declared", off: true }]) {
    const [b] = sessionBranches({ branch: null }, tracks(p) as never, none);
    assert.deepEqual([b!.stage, b!.word, b!.land], ["ready", "Done", undefined], JSON.stringify(p));
  }
});

test("a branch's name opens its summary only when Ready to land and tracked; an open summary keeps its button whatever the branch becomes", () => {
  const STAGES: BranchStage[] = ["ready", "in-line", "checking", "stuck", "landed", "done", "other"];
  for (const stage of STAGES)
    for (const tracked of [false, true]) {
      // Closed: only a ready branch its chat tracks. Every other state's name does nothing new.
      assert.equal(opensSummary({ stage }, { tracked, open: false }), stage === "ready" && tracked, `${stage} tracked=${tracked}`);
      // Open: it stays, so a Land or Try Again pressed inside it (which moves the branch on) never closes it.
      assert.equal(opensSummary({ stage }, { tracked, open: true }), true, `${stage} tracked=${tracked} open`);
    }
});

test("a finished session's age cell says its start date once", () => {
  const date = () => "Nov 5";
  // The two lines never repeat a date or the word "started": the first names the day, the second only the age.
  assert.deepEqual(startedWords("2026-11-05T09:00:00Z", NOW, date), { started: "started Nov 5", age: "11d old" });
  assert.deepEqual(startedWords("2026-11-15T11:00:00Z", NOW, date), { started: "started Nov 5", age: "1d old" });
  assert.deepEqual(startedWords("2026-11-16T09:00:00Z", NOW, date), { started: "started today", age: "" });
  assert.deepEqual(startedWords("not a date", NOW, date), { started: "", age: "" });
});

test("up to 3 branches show, then +N more; opened, all", () => {
  assert.deepEqual(shownBranches([1, 2, 3], false), { shown: [1, 2, 3], more: 0 });
  assert.deepEqual(shownBranches([1, 2, 3, 4], false), { shown: [1, 2, 3], more: 1 });
  assert.deepEqual(shownBranches([1, 2, 3, 4], true), { shown: [1, 2, 3, 4], more: 0 });
});

const bs = (branch: string, stage: BranchState["stage"], land = false): BranchState => ({ branch, stage, word: stage, tone: "muted", ...(land ? { land: { worktree: `/w/${branch}` } } : {}) });

test("the branch column names each branch once: words first for those on their way, then names, 3 while closed", () => {
  const all = [bs("a", "other"), bs("b", "ready"), bs("c", "other"), bs("d", "in-line"), bs("e", "other")];
  const closed = branchLines(all, false);
  assert.deepEqual(closed.lines.map((l) => [l.b.branch, l.said]), [["b", true], ["d", true], ["a", false]]);
  assert.equal(closed.more, 2);
  const open = branchLines(all, true);
  assert.deepEqual(open.lines.map((l) => l.b.branch).sort(), ["a", "b", "c", "d", "e"]);
  // None on its way: the first still says its state, so the row always has words.
  assert.deepEqual(branchLines([bs("a", "other"), bs("b", "other")], false).lines.map((l) => l.said), [true, false]);
  assert.deepEqual(branchLines([bs("a", "other")], false).lines.map((l) => l.said), [true]);
});

test("the row carries Land only when exactly one branch is ready to land", () => {
  assert.equal(rowLand([bs("a", "ready", true), bs("b", "other")])?.branch, "a");
  assert.equal(rowLand([bs("a", "ready", true), bs("b", "ready", true)]), undefined);
  assert.equal(rowLand([bs("a", "ready")]), undefined);
});

test("a session with a branch and none still live is finished: Landed, whether its branches landed, were removed, went missing or are already in their target", () => {
  const idle = (stages: BranchStage[], lastActive = NOW): SessionFacts => ({ needsYou: false, working: false, stages, lastActive });
  const removed = recordedBranchState({ branch: "b", state: "removed", ahead: 2 }, null);
  const missing = recordedBranchState({ branch: "b", state: "missing", ahead: 2 }, null);
  const inTarget = recordedBranchState({ branch: "b", state: "merged", merged: true, ahead: 2, target: "master" }, null);
  const live = recordedBranchState({ branch: "c", state: "open", ahead: 2 }, null);
  for (const done of [removed, missing, inTarget]) {
    assert.equal(sessionGroup(idle([done.stage]), NOW), "landed", done.word);
    assert.equal(sessionGroup(idle([done.stage], NOW - 30 * DAY), NOW), "landed", `${done.word}: never Old`);
    // Its own words, never "Landed {time}".
    assert.notEqual(done.word, "Landed");
    assert.equal(done.landedAt, undefined);
    // One live branch beside it keeps the session in its live group.
    assert.equal(sessionGroup(idle([done.stage, live.stage]), NOW), "idle");
    assert.equal(sessionGroup(idle([done.stage, live.stage], NOW - 30 * DAY), NOW), "old");
  }
  assert.equal(removed.word, "Removed");
  assert.equal(inTarget.word, "Already in master");
  assert.equal(branchStateOf("b", qrow("removed", { label: "Removed" })).stage, "done");
  // Git's word that it never had a commit of its own: nothing landed, so it is listed with the other idle sessions, its own words kept.
  for (const [state, word] of [["missing", "Worktree folder missing"], ["removed", "Removed"]] as const) {
    const empty = { branch: "b", state, merged: false, ahead: 0, noCommits: true as const };
    const b = recordedBranchState(empty, null);
    assert.equal(b.word, word);
    assert.equal(sessionGroup(idle([b.stage]), NOW), "idle", state);
    assert.equal(sessionGroup(idle([b.stage], NOW - 30 * DAY), NOW), "old", state);
    // As the chat tracks it, whose own reading says only Removed; and beside another branch that did land.
    const tracked = { branches: [{ path: "/w", branch: "b", status: "active", exists: false }] };
    const none = () => undefined;
    assert.equal(sessionGroup(idle(sessionBranches(empty, tracked as never, none).map((x) => x.stage)), NOW), "idle", state);
    // Not said: it may have had work, and stays as it was. Nor is another of its branches vouched for.
    assert.equal(sessionGroup(idle(sessionBranches({ ...empty, noCommits: undefined }, tracked as never, none).map((x) => x.stage)), NOW), "landed", state);
    assert.deepEqual(sessionBranches({ ...empty, branch: "other" }, tracked as never, none).map((x) => [x.branch, x.stage]), [["other", "other"], ["b", "done"]]);
  }
  // Landed, whatever became of its folder.
  assert.equal(recordedBranchState({ branch: "b", state: "missing", merged: true, ahead: 2, target: "master" }, null).stage, "done");
  // No branch at all is not finished.
  assert.equal(sessionGroup(idle([]), NOW), "idle");
  assert.equal(sessionGroup(idle([], NOW - 30 * DAY), NOW), "old");
});

test("the Ready group's heading: Ready to land where the queue serves the project, Done elsewhere", () => {
  assert.equal(groupName("ready", true), "Ready to land");
  assert.equal(groupName("ready", false), "Done");
  assert.equal(groupName("working", false), "Working");
});
