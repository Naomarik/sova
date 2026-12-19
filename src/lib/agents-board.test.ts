// Run: pnpm test src/lib/agents-board.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import type { AgentsInsight, LiveAgentSession, SessionSummary, TeamInfo, WorktreeStatus } from "../../shared/protocol";
import {
  type BoardState,
  boardBranches,
  boardGroups,
  boardRows,
  boardState,
  boardTotals,
  drawnGroupKeys,
  filterCounts,
  hasUnmerged,
  inDefaultScope,
  matchesSearch,
  latestLanded,
  money,
  pageGroups,
  passesFilter,
  rowStateWord,
  rateCell,
  rateReader,
  rowRates,
  sameRateCell,
  sortRows,
  teamForLink,
  totalsLine,
  sessionSpends,
  spendLine,
  treeMerge,
  visibleRows,
  whereLine,
  worktreePathsKey,
  hereRows,
  spendIdsKey,
} from "./agents-board";
import type { BranchStage, BranchState } from "./project-sessions";
import { teamKey } from "./insights";
import { cwdLabel } from "./remote-session";
import { encodeSessionTokens } from "../../shared/session-tokens-wire";

const NOW = Date.parse("2026-09-27T15:00:00.000Z");
const ago = (min: number) => new Date(NOW - min * 60_000).toISOString();

const sess = (name: string, extra: Partial<SessionSummary> = {}): SessionSummary => ({
  id: name,
  path: `/s/${name}.jsonl`,
  cwd: `/w/${name}`,
  title: `Title ${name}`,
  createdAt: ago(600),
  lastActiveAt: ago(60),
  model: "anthropic/claude-opus-5-5",
  live: null,
  busy: false,
  origin: "external",
  archived: false,
  ...extra,
});

const agent = (path: string, extra: Partial<LiveAgentSession> = {}): LiveAgentSession => ({
  path,
  sessionId: null,
  name: null,
  cwd: "/w",
  pid: 1,
  mode: "rpc",
  embedded: true,
  fresh: true,
  state: "idle",
  workerCounts: { total: 0, working: 0, waiting: 0, done: 0, error: 0, killed: 0 },
  workers: [],
  teams: [],
  ...extra,
});

const tree = (path: string, extra: Partial<WorktreeStatus> = {}): WorktreeStatus => ({ path, source: "session", exists: true, branch: "feat/x", base: "master", ...extra });
const team = (id: string, parentPath: string, createdAt = 0): TeamInfo => ({ id, name: id, objective: "", createdAt, parentPath, live: true, members: [], working: 0 });
const insight = (sessions: LiveAgentSession[]): AgentsInsight => ({ at: NOW, totals: { sessions: 0, working: 0, total: 0, teams: 0, teamWorking: 0, soloWorking: 0 }, sessions });
const noBusy = () => false;
const none = () => undefined;

test("state: a question outranks work, work outranks what the last turn left, then idle or archived", () => {
  assert.equal(boardState(sess("a", { activity: { state: "needs-input" }, busy: true }), null, true).state, "needs-you");
  assert.equal(boardState(sess("a", { pendingDialogs: 2 }), null, false).reason, "2 dialogs are waiting on you.");
  assert.equal(boardState(sess("a", { turnError: {} }), null, true).state, "working", "busy wins over a failed last turn");
  assert.equal(boardState(sess("a"), agent("/s/a.jsonl", { workerCounts: { total: 2, working: 1, waiting: 1, done: 0, error: 0, killed: 0 } }), false).state, "working");
  assert.equal(boardState(sess("a", { workers: { working: 1, total: 1 } }), null, false).state, "working", "no live record: the list's counts");
  const failed = boardState(sess("a", { turnError: { message: "429" } }), null, false);
  assert.deepEqual(failed, { state: "needs-you", reason: "Last turn failed: 429", word: "Broken" });
  assert.equal(boardState(sess("a", { signals: { kinds: ["looping"], at: 5 } } as Partial<SessionSummary>), null, false).state, "idle", "a looping mark (retired) is nothing");
  assert.deepEqual(boardState(sess("a", { signals: { kinds: ["asks-you"], at: 5, provider: "jev" } } as Partial<SessionSummary>), null, false), {
    state: "needs-you",
    reason: "The last reply asks you something. Guessed by Jev.",
    word: "Waiting on you",
  });
  const asking = { align: { openDocs: 1, openQuestions: 2, questionDocs: 1, lead: { id: "al_1", title: "Export" } } };
  assert.deepEqual(
    boardState(sess("a", { ...asking, seenAt: 99 }), null, false),
    { state: "needs-you", reason: "2 open questions in al_1 Export. From code.", word: "Waiting on you: decision" },
    "open questions need you until answered",
  );
  assert.equal(boardState(sess("a", { archived: true }), null, false).state, "archived");
  assert.equal(boardState(sess("a", { archived: true }), agent("/s/a.jsonl"), false).state, "archived", "an archived session with an idle process is Archived, not Idle");
});

test("archived: only Working (while its turn or workers run) or Archived, never Needs you (§app.insights/team-cards)", () => {
  const arch = (extra: Partial<SessionSummary> = {}) => sess("a", { origin: "web", archived: true, ...extra });
  // Idle.
  assert.deepEqual(boardState(arch(), null, false), { state: "archived", reason: null, word: "Archived" });
  // Working: its turn (the tab's busy, the list's activity) or its workers.
  assert.deepEqual(boardState(arch(), null, true), { state: "working", reason: null, word: "Working" });
  assert.equal(boardState(arch({ activity: { state: "working" } }), null, false).state, "working");
  assert.deepEqual(boardState(arch({ workers: { working: 2, total: 2 } }), null, false), { state: "working", reason: null, word: "Working (team)" });
  assert.equal(boardState(arch(), agent("/s/a.jsonl", { workerCounts: { total: 1, working: 1, waiting: 0, done: 0, error: 0, killed: 0 } }), false).state, "working");
  // Waiting on you, in every way a live one would: still Archived.
  for (const extra of [
    { activity: { state: "needs-input" as const } },
    { pendingDialogs: 1 },
    { turnError: { message: "429" } },
    { activity: { state: "error" as const, error: "boom" } },
    { signals: { kinds: ["asks-you"], at: 5, provider: "jev" } },
    { align: { openDocs: 1, openQuestions: 2, questionDocs: 1, lead: { id: "al_1", title: "Export" } } },
  ] as Partial<SessionSummary>[])
    assert.deepEqual(boardState(arch(extra), null, false), { state: "archived", reason: null, word: "Archived" }, JSON.stringify(extra));
});

test("archived rows: in the default view only while working or open in a TUI; under Archived always; never under Needs you", () => {
  const rows = boardRows(
    [
      sess("idle", { origin: "web", archived: true }),
      sess("asks", { origin: "web", archived: true, pendingDialogs: 1 }),
      sess("works", { origin: "web", archived: true, workers: { working: 1, total: 1 } }),
      sess("turn", { origin: "web", archived: true }),
      sess("ran", { origin: "web", archived: true, activity: { state: "idle" } }),
      sess("tui", { origin: "web", archived: true, live: { pid: 1, status: "idle" } }),
    ],
    undefined,
    (s) => s.id === "turn",
  );
  assert.deepEqual(rows.filter(inDefaultScope).map((r) => r.session.id), ["works", "turn", "tui"], "an idle or waiting archived session, its process still up or not, stays out");
  assert.deepEqual(rows.filter((r) => passesFilter(r, "archived", undefined)).map((r) => r.session.id), ["idle", "asks", "works", "turn", "ran", "tui"]);
  assert.deepEqual(rows.filter((r) => passesFilter(r, "needs-you", undefined)).map((r) => r.session.id), []);
});

test("the state's one word: code-derived Broken / Working (team), the card's waiting kind and done words", () => {
  const card = (c: object, kinds: string[] = []) => ({ signals: { kinds, at: 5, provider: "jev", model: "jev-1.14.0", card: c } }) as Partial<SessionSummary>;
  assert.equal(boardState(sess("a", { workers: { working: 1, total: 1 } }), null, false).word, "Working (team)");
  assert.equal(boardState(sess("a"), null, true).word, "Working");
  assert.equal(boardState(sess("a", { activity: { state: "error", error: "boom" } }), null, false).word, "Broken");
  assert.equal(boardState(sess("a", card({ askKind: "approve-risky-action" }, ["asks-you"])), null, false).word, "Waiting on you: approval");
  assert.equal(boardState(sess("a", card({ askKind: "needs-info" }, ["asks-you"])), null, false).word, "Waiting on you: info");
  assert.equal(boardState(sess("a", card({ askKind: "choose-between-options" }, ["asks-you"])), null, false).reason, "The last reply waits on your decision. Guessed by Jev.");
  const unverified = boardState(sess("a", card({ outcome: "did-what-was-asked", claimsUnverified: 0.9 }, ["unverified"])), null, false);
  assert.deepEqual([unverified.state, unverified.word], ["needs-you", "Done, unverified"]);
  assert.deepEqual(boardState(sess("a", card({ outcome: "did-what-was-asked" })), null, false), { state: "idle", reason: null, word: "Done" });
  assert.equal(boardState(sess("a", card({ outcome: "progress-report" })), null, false).word, "Idle");
  assert.equal(boardState(sess("a", { archived: true }), null, false).word, "Archived");
});

test("rows: main threads only, matched to their host record by path; headless workers don't match", () => {
  const list = [sess("a"), sess("w", { workerSession: true }), sess("o", { overseer: true }), sess("b")];
  const rows = boardRows(list, insight([agent("/s/a.jsonl"), agent("/s/b.jsonl", { embedded: false })]), noBusy);
  assert.deepEqual(rows.map((r) => r.session.id), ["a", "b"]);
  assert.equal(rows[0]!.live, true);
  assert.equal(rows[1]!.agent, null, "an rpc record that isn't embedded is a worker pi, not the session's");
  assert.equal(rows[1]!.live, false);
});

test("default scope: live, or started in Sova and not archived", () => {
  const rows = boardRows(
    [sess("live", { live: { pid: 1, status: "idle" } }), sess("web", { origin: "web" }), sess("arch", { origin: "web", archived: true }), sess("old"), sess("hosted", { activity: { state: "idle" } })],
    undefined,
    noBusy,
  );
  assert.deepEqual(rows.filter(inDefaultScope).map((r) => r.session.id), ["live", "web", "hosted"]);
});

test("filters: each chip says what it means; Unmerged needs a reading; Archived is only what you archived", () => {
  const rows = boardRows(
    [
      sess("live", { live: { pid: 1, status: "idle" }, workers: { working: 0, total: 3 } }),
      sess("web", { origin: "web", turnError: {} }),
      sess("arch", { origin: "web", archived: true }),
      sess("old", { turnError: {} }),
    ],
    undefined,
    noBusy,
  );
  const ids = (f: Parameters<typeof passesFilter>[1], treesOf: (p: string) => WorktreeStatus[] | undefined = none) => rows.filter((r) => passesFilter(r, f, treesOf(r.session.path))).map((r) => r.session.id);
  assert.deepEqual(ids("live"), ["live"]);
  assert.deepEqual(ids("needs-you"), ["web", "old"], "a session that asks is on the board wherever it is");
  assert.deepEqual(ids("has-workers"), ["live"]);
  assert.deepEqual(ids("archived"), ["arch"]);
  assert.deepEqual(ids("unmerged"), [], "nothing read yet: nothing is unmerged");
  const trees = (p: string) => (p === "/s/web.jsonl" || p === "/s/old.jsonl" ? [tree("/t/1", { merged: "no" })] : [tree("/t/2", { merged: "ancestor" })]);
  assert.deepEqual(ids("unmerged", trees), ["web"], "unmerged narrows the default scope");
  assert.equal(hasUnmerged([tree("/t", { exists: false, merged: "no" })]), false, "a tree that's gone isn't counted");
  const counts = filterCounts(rows, trees);
  assert.deepEqual(counts, { live: 1, "needs-you": 2, "has-workers": 1, unmerged: 1, archived: 1 });
});

test("Needs you: an archived session is never in it, whatever it waits on, a search or a linked-team pin; it reads Archived", () => {
  const cases: { name: string; extra: Partial<SessionSummary>; host?: Partial<LiveAgentSession> }[] = [
    { name: "turn-error", extra: { turnError: { message: "429" } } },
    { name: "activity-error", extra: { activity: { state: "error", error: "failed" } } },
    { name: "input", extra: { activity: { state: "needs-input" } } },
    { name: "dialog", extra: { pendingDialogs: 2 } },
    { name: "questions", extra: { align: { openDocs: 1, openQuestions: 1, questionDocs: 1 } } },
    { name: "asks", extra: { signals: { kinds: ["asks-you"], at: 5, turnId: "t1", provider: "jev" } } },
    { name: "unverified", extra: { signals: { kinds: ["unverified"], at: 5, turnId: "t1", provider: "jev" } } },
    { name: "tui", extra: { live: { pid: 1, status: "idle" }, turnError: {} } },
    { name: "host-input", extra: {}, host: { state: "needs-input" } },
    { name: "host-error", extra: {}, host: { state: "error" } },
  ];
  for (const { name, extra, host } of cases) {
    const active = sess(`${name}-active`, extra);
    const archived = sess(`${name}-archived`, { ...extra, archived: true, lastActiveAt: ago(0) });
    const legacy = sess(`${name}-legacy`, { ...extra, archived: undefined });
    const sessions = [active, archived, legacy];
    const data = host ? insight(sessions.map((s) => agent(s.path, { ...host, teams: [team("linked", s.path)] }))) : undefined;
    const rows = boardRows(sessions, data, noBusy);
    assert.ok(rows[0]!.state === "needs-you" && rows[2]!.state === "needs-you", `${name}: an unarchived session's attention state stays intact`);
    assert.deepEqual([rows[1]!.state, rows[1]!.word, rows[1]!.reason], ["archived", "Archived", null], `${name}: archived, never Needs you (§app.insights/team-cards)`);
    const expected = [active.id, legacy.id];
    assert.deepEqual(rows.filter((r) => passesFilter(r, "needs-you", undefined)).map((r) => r.session.id), expected, name);
    for (const query of ["", "TITLE", "no-match"]) {
      for (const pinned of [undefined, archived.path]) {
        const visible = visibleRows(rows, { filter: "needs-you", query, treesOf: none, pinned });
        assert.deepEqual(visible.map((r) => r.session.id), query === "no-match" ? [] : expected, `${name}: query=${query}, pin=${pinned}`);
      }
    }
    assert.equal(filterCounts(rows, none)["needs-you"], expected.length, `${name}: chip agrees with unsearched rows`);
    assert.deepEqual(visibleRows(rows, { filter: "archived", query: "TITLE", treesOf: none }).map((r) => r.session.id), [archived.id], `${name}: archive browsing`);
    assert.deepEqual(visibleRows(rows, { filter: null, query: archived.id, treesOf: none }).map((r) => r.session.id), [archived.id], `${name}: unfiltered search`);
    const restored = boardRows([{ ...archived, archived: false }], data, noBusy);
    assert.equal(passesFilter(restored[0]!, "needs-you", undefined), true, `${name}: unarchive restores eligibility`);
  }
});

test("an archived session that works stays Working in every scope and pin; idle or waiting, it is Archived", () => {
  const s = sess("archived-live", { archived: true, origin: "web", activity: { state: "working" }, turnError: {}, workers: { total: 1, working: 1 } });
  const rows = boardRows([s], undefined, noBusy);
  const r = rows[0]!;
  const trees = () => [tree("/t/unmerged", { merged: "no" })];
  assert.equal(r.state, "working", "work still outranks an old error on an archived session");
  assert.deepEqual(filterCounts(rows, trees), { live: 1, "needs-you": 0, "has-workers": 1, unmerged: 1, archived: 1 });
  for (const filter of [null, "live", "has-workers", "unmerged", "archived"] as const) {
    assert.deepEqual(visibleRows(rows, { filter, query: "", treesOf: trees }), rows, `unchanged ${filter} scope`);
    assert.deepEqual(visibleRows(rows, { filter, query: "no-match", treesOf: none, pinned: s.path }), rows, `unchanged ${filter} pin bypass`);
  }
  const idle = boardRows([sess("idle", { archived: true })], insight([agent("/s/idle.jsonl")]), noBusy)[0]!;
  assert.equal(idle.state, "archived", "an archived session with an idle host record is Archived");
  const blocked = boardRows([{ ...s, pendingDialogs: 1 }], undefined, () => true)[0]!;
  assert.equal(blocked.state, "working", "archived: running work shows, a dialog never makes it Needs you");
  assert.equal(passesFilter(blocked, "needs-you", undefined), false);
});

test("sort: needs-you, then working, then last active, newest first", () => {
  const rows = [
    { id: "idle-new", state: "idle", lastActive: 50 },
    { id: "needs-old", state: "needs-you", lastActive: 1 },
    { id: "work-old", state: "working", lastActive: 2 },
    { id: "arch-newest", state: "archived", lastActive: 99 },
    { id: "work-new", state: "working", lastActive: 9 },
  ] as const;
  assert.deepEqual(sortRows(rows).map((r) => r.id), ["needs-old", "work-new", "work-old", "arch-newest", "idle-new"]);
});

test("search: every word, across title, gist, path and branch; a search with no chip looks everywhere", () => {
  const rows = boardRows([sess("a", { origin: "web", outlineGist: "Theme tokens" }), sess("b", { title: "Fix login" })], undefined, noBusy);
  const trees = (p: string) => (p === "/s/b.jsonl" ? [tree("/t/b", { branch: "feat/auth-fix" })] : undefined);
  assert.equal(matchesSearch(rows[0]!, "theme TOKENS", undefined), true);
  assert.equal(matchesSearch(rows[0]!, "theme login", undefined), false, "every word must match");
  assert.equal(matchesSearch(rows[1]!, "auth-fix", trees("/s/b.jsonl")), true);
  assert.equal(matchesSearch(rows[1]!, "/w/b", undefined), true, "cwd");
  assert.deepEqual(visibleRows(rows, { filter: null, query: "", treesOf: trees }).map((r) => r.session.id), ["a"], "b is outside the default scope");
  assert.deepEqual(visibleRows(rows, { filter: null, query: "auth", treesOf: trees }).map((r) => r.session.id), ["b"], "searching reaches it");
  assert.deepEqual(visibleRows(rows, { filter: "archived", query: "auth", treesOf: trees }), [], "a chip still narrows a search");
  assert.deepEqual(visibleRows(rows, { filter: null, query: "", treesOf: trees, pinned: "/s/b.jsonl" }).map((r) => r.session.id), ["a", "b"], "a team link's session is pinned in");
});

test("totals: sessions working and live, the ledger's spend today, unmerged trees counted once", () => {
  const rows = boardRows(
    [sess("a", { lastActiveAt: ago(30) }), sess("b", { lastActiveAt: ago(60 * 24 * 3) }), sess("c", { live: { pid: 2, status: "x" } })],
    insight([agent("/s/a.jsonl", { state: "working" }), agent("/s/b.jsonl")]),
    noBusy,
  );
  const shared = tree("/t/shared", { merged: "no" });
  // Today's figure is the ledger's, whatever the rows are: no row's spend is summed into it.
  const t = boardTotals(rows, [[shared, tree("/t/m", { merged: "content" })], [shared], [tree("/t/own", { merged: "no" })]], { usd: 7.25 });
  assert.deepEqual(t, { working: 1, live: 3, spendToday: 7.25, unmerged: 2 });
  assert.equal(totalsLine(t), "1 working · 3 live · $7.25 today · 2 unmerged");
  const blank = boardTotals(boardRows([sess("x")], undefined, noBusy), [], undefined);
  assert.deepEqual(blank, { working: 0, live: 0, spendToday: null, unmerged: null });
  assert.equal(totalsLine(blank), "0 working · 0 live", "no answer yet and no reading: nothing claimed");
  // Other hosts' rows on the board: working and live count them; the spend and unmerged stay this host's, said so.
  assert.equal(totalsLine(t, "flow"), "1 working · 3 live · on flow: $7.25 today · 2 unmerged", "All hosts: this host's part named");
  assert.equal(totalsLine({ ...t, spendToday: null }, "flow"), "1 working · 3 live · on flow: 2 unmerged", "the name leads whichever part is there");
  assert.equal(totalsLine(blank, "flow"), "0 working · 0 live", "nothing of this host's: no name either");
  assert.equal(totalsLine(t, false), "1 working · 3 live", "narrowed to another host: this host's part left out");
  assert.equal(boardTotals([], [], { usd: 0 }).spendToday, null, "nothing spent today: left out");
});

test("board row spend: each session's total dollars from the ledger's answer, none at zero or with no record", () => {
  const spend = (usd: number) => ({ usd, tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cacheWrite1h: 0 }, usdBy: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cacheWrite1h: 0 }, calls: 1, unpricedTokens: 0 });
  const spends = sessionSpends({ sessions: { a: { total: spend(9), workers: spend(4.5) }, b: { total: spend(3), workers: spend(0) }, d: { total: spend(0), workers: spend(0) } } });
  assert.equal(spends.get("a"), 9, "the session's total, its workers' part included");
  assert.equal(spends.get("b"), 3, "spent by the session alone: still its spend");
  assert.equal(spends.has("d"), false, "nothing spent: none");
  assert.equal(spends.has("c"), false, "no record: none");
});

test("money: symbol first, two decimals, a sub-cent spend is not $0.00", () => {
  assert.equal(money(1240), "$1,240.00");
  assert.equal(money(0.001), "<$0.01");
  assert.equal(money(0), "$0.00");
});

test("worktrees: merged either way, unmerged in words when not, and plain words for what's unknown", () => {
  assert.deepEqual(treeMerge(tree("/t", { merged: "ancestor" })).kind, "merged");
  const content = treeMerge(tree("/t", { merged: "content" }));
  assert.equal(content.kind === "merged" && content.text, "merged");
  assert.deepEqual(treeMerge(tree("/t", { merged: "no", ahead: 3, behind: 1 })), { kind: "unmerged", text: "unmerged", title: "Not merged into master." });
  assert.deepEqual(treeMerge(tree("/t", { base: undefined })), { kind: "unknown", text: "no base" });
  assert.deepEqual(treeMerge({ path: "/t", source: "worker", exists: false }), { kind: "unknown", text: "gone" });
  assert.deepEqual(treeMerge(tree("/t", { error: "fatal" })), { kind: "unknown", text: "unreadable" });
  assert.equal(hasUnmerged([tree("/t", { merged: "no", exists: false })]), false, "a gone tree is not unmerged");
});

test("the worktrees and spend requests name only this host's rows; another host's are never asked about", () => {
  const rows = boardRows([sess("a"), sess("lap1", { path: "/lap/1.jsonl" }), sess("b"), sess("lap2", { path: "/lap/2.jsonl" })], undefined, noBusy);
  const remote = (p: string) => p.startsWith("/lap/");
  assert.equal(worktreePathsKey(rows, remote), "/s/a.jsonl,/s/b.jsonl", "this host's, in order");
  assert.equal(spendIdsKey(rows, remote), "a,b");
  assert.deepEqual(hereRows(rows, remote).map((r) => r.session.id), ["a", "b"]);
  assert.equal(worktreePathsKey(rows, () => false), "/s/a.jsonl,/lap/1.jsonl,/s/b.jsonl,/lap/2.jsonl", "no other host: every row, as before");
  // Only other hosts' rows: nothing to ask, so the unmerged figure stays unread rather than turning 0.
  const theirs = rows.filter((r) => remote(r.session.path));
  assert.equal(worktreePathsKey(theirs, remote), "");
  assert.equal(spendIdsKey(theirs, remote), "");
  // Never read, another host's row counts under no Unmerged chip.
  assert.equal(filterCounts(theirs, none).unmerged, 0);
});

test("a team link finds its team by key or bare id", () => {
  const a = agent("/s/a.jsonl", { teams: [team("team_01", "/s/a.jsonl", 10)] });
  const b = agent("/s/b.jsonl", { teams: [team("team_01", "/s/b.jsonl", 20)] });
  const data = insight([a, b]);
  assert.equal(teamForLink(data, teamKey(a.teams[0]!))?.parentPath, "/s/a.jsonl", "the exact key");
  assert.equal(teamForLink(data, "team_01")?.parentPath, "/s/b.jsonl", "a bare id: the newest");
  assert.equal(teamForLink(data, "team_01.zzz"), null, "a key that names no live team");
});

// ---- groups, the where line, the facts ------------------------------------------------------------

const DAY = 86_400_000;
const br = (stage: BranchStage, extra: Partial<BranchState> = {}): BranchState => ({ branch: `b-${stage}`, stage, word: stage, tone: "muted", ...extra });

test("groups: the board's own Needs you and Working, then the project page's rule over its branches; Archived before the folded Landed", () => {
  const STATES = ["needs-you", "working", "idle", "archived"] as const;
  const STAGES: (BranchStage | null)[] = [null, "ready", "in-line", "checking", "stuck", "landed", "done", "other"];
  for (const state of STATES)
    for (const stage of STAGES)
      for (const days of [0, 8]) {
        const row = { id: "x", state, lastActive: NOW - days * DAY, branches: stage ? [br(stage)] : [] };
        const [g] = boardGroups([row], NOW);
        // The expected group, first rule that holds.
        const want =
          state === "archived"
            ? "archived"
            : state === "needs-you"
              ? "needs-you"
              : state === "working"
                ? "working"
                : stage && ["ready", "in-line", "checking", "stuck"].includes(stage)
                  ? "ready"
                  : stage === "landed" || stage === "done"
                    ? "landed"
                    : days >= 7
                      ? "old"
                      : "idle";
        assert.equal(g?.key, want, `${state} ${stage} ${days}d`);
      }
  // Order and names: the project page's six, then Archived; each row once; counts in the project page's words.
  const rows: { id: string; state: BoardState; lastActive: number; branches: BranchState[] }[] = [
    { id: "arch", state: "archived", lastActive: NOW, branches: [] },
    { id: "idle", state: "idle", lastActive: NOW, branches: [br("other")] },
    { id: "landed", state: "idle", lastActive: NOW, branches: [br("landed")] },
    { id: "old", state: "idle", lastActive: NOW - 9 * DAY, branches: [] },
    { id: "ready", state: "idle", lastActive: NOW, branches: [br("ready")] },
    { id: "line", state: "idle", lastActive: NOW - 1, branches: [br("in-line", { position: 2 })] },
    { id: "work", state: "working", lastActive: NOW, branches: [br("ready")] },
    { id: "need", state: "needs-you", lastActive: NOW, branches: [br("landed")] },
  ];
  const groups = boardGroups(rows, NOW);
  assert.deepEqual(
    groups.map((g) => [g.key, g.name, g.count, g.items.map((r) => r.id)]),
    [
      ["needs-you", "Needs you", "1 waiting on you", ["need"]],
      ["working", "Working", "1 session", ["work"]],
      ["ready", "Ready to land", "1 ready · 1 in line", ["ready", "line"]],
      ["idle", "Idle", "1 session", ["idle"]],
      ["old", "Old", "1 idle for 7 days or more", ["old"]],
      ["archived", "Archived", "1 session", ["arch"]],
      ["landed", "Landed", "1 session", ["landed"]],
    ],
  );
  assert.equal(groups.reduce((n, g) => n + g.items.length, 0), rows.length);
  assert.deepEqual(boardGroups([], NOW), []);
  assert.deepEqual(boardGroups([rows[0]!], NOW).map((g) => g.key), ["archived"], "Archived alone");
  // A screen reader hears the group where it says more than the row's own state.
  assert.deepEqual(
    groups.map((g) => rowStateWord({ word: "Idle" }, g.key)),
    ["Idle", "Idle", "Ready to land", "Idle", "Old", "Idle", "Landed"],
  );
});

test("a board row's branches come from the session list alone: a ready one carries Land", () => {
  const s = sess("a", {
    branches: [{ path: "/w/x", branch: "feat/x", status: "active", exists: true, mergeServed: true, mergeProject: { target: "master", checks: "declared" } }],
    readiness: { badge: "ready", since: 0, trees: [{ path: "/w/x", branch: "feat/x", state: "ready", reason: "Ready to land", landing: { state: "ready", commit: "abc" } }] },
  } as never);
  const [b] = boardBranches(s);
  assert.deepEqual([b!.branch, b!.stage, b!.word, b!.land], ["feat/x", "ready", "Ready to land", { worktree: "/w/x", commit: "abc", target: "master" }]);
  assert.deepEqual(boardRows([s], undefined, noBusy)[0]!.branches, [b]);
  assert.deepEqual(boardBranches(sess("none")), [], "no branches tracked: none");
});

test("paging: the open groups share one page in order, Landed has its own, a pinned row always draws", () => {
  const row = (id: string) => ({ session: { path: id } });
  const g = (key: "needs-you" | "idle" | "landed", ids: string[]) => ({ key, name: key, count: "", items: ids.map(row) });
  const groups = [g("needs-you", ["n1", "n2", "n3"]), g("idle", ["i1", "i2"]), g("landed", ["l1", "l2", "l3", "l4"])];
  const ids = (p: ReturnType<typeof pageGroups<{ session: { path: string } }>>) => p.groups.map((x) => x.shown.map((r) => r.session.path));
  const page = pageGroups(groups, { limit: 4, landed: 0 });
  assert.deepEqual(ids(page), [["n1", "n2", "n3"], ["i1"], []]);
  assert.equal(page.more, 1);
  assert.deepEqual(page.groups.map((x) => x.items.length), [3, 2, 4], "each group keeps all its rows for its count");
  assert.deepEqual(ids(pageGroups(groups, { limit: 50, landed: 2 })), [["n1", "n2", "n3"], ["i1", "i2"], ["l1", "l2"]]);
  assert.equal(pageGroups(groups, { limit: 50, landed: 2 }).more, 0);
  assert.deepEqual(ids(pageGroups(groups, { limit: 2, landed: 0, pinned: "i2" })), [["n1", "n2"], ["i2"], []]);
  assert.deepEqual(ids(pageGroups(groups, { limit: 2, landed: 0, pinned: "l3" }))[2], ["l3"]);
  // A group the page cuts off entirely doesn't draw; Landed always does (its fold line).
  assert.deepEqual(drawnGroupKeys(pageGroups(groups, { limit: 2, landed: 0 }).groups), ["needs-you", "landed"]);
  assert.deepEqual(drawnGroupKeys(pageGroups(groups, { limit: 2, landed: 0, pinned: "i2" }).groups), ["needs-you", "idle", "landed"]);
  assert.deepEqual(drawnGroupKeys(pageGroups(groups, { limit: 50, landed: 0 }).groups), ["needs-you", "idle", "landed"]);
});

test("the folded Landed line names the newest finished session, and when it landed if it did", () => {
  const r = (title: string, branches: BranchState[]) => ({ session: sess(title, { title }), branches });
  assert.deepEqual(latestLanded({ items: [r("A", [br("done"), br("landed", { landedAt: "2026-09-20T00:00:00Z" })])] }), { title: "A", landedAt: "2026-09-20T00:00:00Z" });
  assert.deepEqual(latestLanded({ items: [r("B", [br("done")])] }), { title: "B" });
  assert.equal(latestLanded({ items: [] }), undefined);
  assert.equal(latestLanded(undefined), undefined);
});

test("where line: project, org · project, who started it, or the folder; \"No project\" only on a row with no labels", () => {
  const folder = (s: Pick<SessionSummary, "cwd" | "target" | "remoteCwd">) => cwdLabel(s, "/home/me");
  const project = (kind: "overseer" | "coding" | "folder", extra = {}) => ({ projectId: "p", projectName: "Sova", kind, ...extra });
  const NONE = Symbol("the folder alone");
  // Each session's line on a row with no labels line; on a row that shows an extension's labels the line is the same,
  // except that a session with neither project nor org says its folder alone (NONE: the part after "No project · ").
  const cases: [Partial<SessionSummary>, string, typeof NONE | null][] = [
    [{}, "No project · ~/notes", NONE],
    // A remote session's folder as the head says it: its target and the folder there, never Sova's storage path.
    [{ cwd: "/home/me/.pi/agent/sova/targets/kim--fix-rounding/home/dev/repo" }, "No project · kim--fix-rounding:/home/dev/repo", NONE],
    [{ target: "kim--fix-rounding", remoteCwd: "/home/dev/repo" }, "No project · kim--fix-rounding:/home/dev/repo", NONE],
    [{ project: project("folder") }, "Sova", null],
    [{ project: project("coding", { operator: true }) }, "Sova", null],
    [{ project: project("coding") }, "Sova · started by the overseer", null],
    [{ project: project("coding", { onboard: true }) }, "Sova · Project verbs playbook run", null],
    [{ project: project("overseer") }, "Sova · overseer", null],
    [{ project: project("folder"), folderOrg: { orgId: "o", orgName: "Acme", projectId: "p", projectName: "Sova" } }, "Acme · Sova", null],
    [{ org: { orgId: "o", orgName: "Acme", projectName: "Site", kind: "gathering" } }, "Acme · Site", null],
    [{ org: { orgId: "o", orgName: "Acme", kind: "other" } }, "Acme", null], // a workspace file no project claims: its org
    [{ org: { orgId: "o", orgName: "Acme", projectName: "Site", kind: "coding" } }, "Acme · Site · started by the overseer", null],
    [{ org: { orgId: "o", orgName: "Acme", projectName: "Site", kind: "overseer" } }, "Acme · Site · overseer", null],
  ];
  for (const [extra, plain, labelled] of cases) {
    const s = { cwd: "/home/me/notes", ...extra };
    assert.equal(whereLine(s, folder), plain, JSON.stringify(extra));
    assert.equal(whereLine(s, folder, false), plain, "no labels line: today's words");
    assert.equal(whereLine(s, folder, true), labelled === NONE ? plain.replace(/^No project · /, "") : plain, `with labels: ${JSON.stringify(extra)}`);
    assert.doesNotMatch(whereLine(s, folder, true), /No project/);
  }
});

test("search also finds a session by its project's or org's name and the session list's branches", () => {
  const [a] = boardRows(
    [sess("a", { project: { projectId: "p", projectName: "Website", kind: "folder" }, folderOrg: { orgId: "o", orgName: "Acme" }, branches: [{ path: "/w/x", branch: "feat/hero", status: "active", exists: true }] })],
    undefined,
    noBusy,
  );
  assert.equal(matchesSearch(a!, "website", undefined), true);
  assert.equal(matchesSearch(a!, "acme hero", undefined), true);
  assert.equal(matchesSearch(a!, "acme login", undefined), false);
});

test("spend line: the figure then \"spent\", nothing when nothing is spent or known", () => {
  assert.equal(spendLine(0.29), "$0.29 spent");
  assert.equal(spendLine(1240), "$1,240.00 spent");
  assert.equal(spendLine(0.001), "<$0.01 spent", "a sub-cent spend is not $0.00");
  assert.equal(spendLine(0), null);
  assert.equal(spendLine(null), null);
  assert.equal(spendLine(undefined), null);
});

// ---- tokens a minute (§app.insights/session-token-rate) ------------------------------------------

const SLOT_MS = 30_000;
/** A list ending at the slot `now` falls in, `perSlot` in each of its last `slots` slots. */
const slots = (perSlot: number, n: number) => new Array<number>(n).fill(perSlot);
const at = Math.floor(NOW / SLOT_MS);

test("rates: the sidebar's 5-minute mean, own and workers apart, and the 30-minute total over 30", () => {
  // 10 slots (5 min) of 600 own + 300 workers: 1,200 + 600 a minute; 30 minutes: a sixth of that.
  const r = rowRates({ a: encodeSessionTokens({ end: at, own: slots(600, 10), own30: 6000, workers: slots(300, 10), workers30: 3000 }) }, NOW).get("a")!;
  assert.equal(r.own5, 1200);
  assert.equal(r.workers5, 600);
  assert.equal(r.five, 1800);
  assert.equal(r.thirty, 300);
  assert.equal(r.partial, false);
  // The 5-minute window slides with the browser's clock alone; the 30-minute figure is the answer's.
  const later = rowRates({ a: encodeSessionTokens({ end: at, own: slots(600, 10), own30: 6000 }) }, NOW + 5 * 60_000).get("a")!;
  assert.equal(later.five, 0, "5 minutes later the window is past every slot");
  assert.equal(later.thirty, 200);
  assert.equal(rowRates({ a: encodeSessionTokens({ end: at, own: slots(600, 10), own30: 6000 }) }, NOW + 60_000).get("a")!.five, 960, "a minute on, two slots fewer");
  // Workers idle over the last 5 minutes but not over 30: their tokens stay in the 30-minute figure.
  const idleWorkers = rowRates({ a: encodeSessionTokens({ end: at, own: slots(600, 10), own30: 6000, workers30: 3000 }) }, NOW).get("a")!;
  assert.equal(idleWorkers.workers5, 0);
  assert.equal(idleWorkers.thirty, 300);
  assert.equal(rowRates(undefined, NOW).size, 0);
  assert.equal(rowRates({ a: "not a row" }, NOW).size, 0, "a malformed row reads as no tokens");
});

test("rates are worked out once per answer content and 30 s step: two identical polls compute once", () => {
  let computed = 0;
  const read = rateReader((t, now) => (computed++, rowRates(t, now)));
  const row = encodeSessionTokens({ end: at, own: slots(600, 10), own30: 6000 });
  // Two polls, each a fresh object with the same tokens (as two 5 s answers in one step are).
  const first = read({ a: row, b: row }, 0, NOW);
  const second = read({ a: row, b: row }, 0, NOW + 5_000);
  assert.equal(computed, 1, "the identical second poll reuses the first's work");
  assert.equal(second, first, "the same Map, so nothing downstream redraws");
  // A changed answer, or the next 30 s step, works them out again; then the cache holds again.
  read({ a: row }, 0, NOW + 10_000);
  assert.equal(computed, 2, "different content: computed");
  read({ a: row }, 1, NOW + 30_000);
  assert.equal(computed, 3, "the next step: computed");
  read({ a: row }, 1, NOW + 35_000);
  assert.equal(computed, 3, "same content, same step: reused");
  // No tokens (an answer that didn't ask) is a content too: computed once, then reused.
  read(undefined, 1, NOW);
  read(undefined, 1, NOW);
  assert.equal(computed, 4);
});

test("the cell: the sidebar's format, a sentence with both windows and the split; a dash that says why", () => {
  const live = sess("a");
  const rate = { five: 48_000, thirty: 12_000, own5: 8_000, workers5: 40_000, partial: false };
  const c = rateCell(live, rate, { reported: true, remote: false });
  assert.equal(c.figure, "48k tok/min");
  assert.equal(c.title, "Output tokens a minute: 48k over the last 5 minutes, 12k over 30 (this session 8.0k, its workers 40k). Replies still being written aren't counted yet.");
  const partial = rateCell(live, { ...rate, partial: true }, { reported: true, remote: false });
  assert.equal(partial.figure, "48k tok/min", "the figure stays bare");
  assert.match(partial.title, /^Output tokens a minute: at least 48k .* Some calls' tokens can't be seen\. Replies still/);
  // A terminal pi's own calls are unseen: its workers' figure is a floor.
  const tui = sess("t", { live: { pid: 1, status: "idle" } });
  assert.match(rateCell(tui, rate, { reported: true, remote: false }).title, /at least/);
  assert.deepEqual(rateCell(tui, undefined, { reported: true, remote: false }), { figure: null, title: "Open in a terminal pi: Sova can't see its tokens." });
  assert.deepEqual(rateCell(live, undefined, { reported: true, remote: true }), { figure: null, title: "On another host: its tokens and spend aren't counted here." });
  assert.equal(rateCell(live, rate, { reported: true, remote: true }).figure, null, "another host's row never shows this host's figure");
  assert.deepEqual(rateCell(live, undefined, { reported: true, remote: false }), { figure: null, title: "No output in the last 5 minutes." });
  assert.deepEqual(rateCell(live, { ...rate, five: 0 }, { reported: true, remote: false }).figure, null, "nothing in 5 minutes is idle");
  assert.equal(rateCell(live, undefined, { reported: false, remote: false }).figure, null, "an older server: a dash");
  assert.equal(sameRateCell(c, rateCell(live, { ...rate }, { reported: true, remote: false })), true);
  assert.equal(sameRateCell(c, partial), false);
});

test("a branch with only catch-up merges past its base reads merged", () => {
  const t = { path: "/w", source: "session", exists: true, base: "master", merged: "catch-up" } as const;
  assert.deepEqual(treeMerge(t), { kind: "merged", text: "merged", title: "Nothing of its own left to land: every commit past master is a merge or already landed." });
});
