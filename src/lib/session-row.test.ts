// Run: pnpm test -- src/lib/session-row.test.ts
// A row in the sessions pane (design G, §app.session-list/anatomy, §app.extensions/row-chips): line 1 one lead mark
// and the title, line 2 the summary, line 3 only when it has something on it, and on the right a fixed column with
// the time and the sigil. Drawn with Solid's SSR build (src/lib/align-card-ssr.mjs) and compared with
// session-row.snapshot.json, retaken when the row became design G (feat/session-row-design-g). Hydration keys and
// marker comments are left out: they say how Solid drew it, not what the page holds. Regenerate only for a change
// you mean:
// WRITE_ROW_SNAPSHOT=1 pnpm test -- src/lib/session-row.test.ts
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { test } from "node:test";

// @ts-expect-error untyped .mjs import
const { importSsr } = await import("./align-card-ssr.mjs");
const solid = await import("solid-js");
const { renderToString } = await import("solid-js/web");
const { SessionRow } = await importSsr(new URL("../components/Sidebar.tsx", import.meta.url), (s: string) => import.meta.resolve(s));
const mesh = await import("./mesh");
const { RowPlaceContext } = await import("./row-place");
const { setShowSummaries } = await import("./summary-line");
type RowChip = import("./row-place").RowChip;
type SessionSummary = import("../../shared/protocol").SessionSummary;
type SessionReadiness = import("../../shared/protocol").SessionReadiness;

const SNAPSHOT = new URL("./session-row.snapshot.json", import.meta.url);
const NOW = Date.parse("2026-02-01T02:00:00.000Z");

const session = (over: Partial<SessionSummary> = {}): SessionSummary =>
  ({
    id: "s-1",
    path: "/state/sessions/a.jsonl",
    cwd: "/work/a",
    title: "Fix the build",
    createdAt: "2026-02-01T00:00:00.000Z",
    lastActiveAt: "2026-02-01T00:00:00.000Z",
    model: "anthropic/claude-opus-5",
    ...over,
  }) as SessionSummary;

const tree = (branch: string, state: SessionReadiness["trees"][number]["state"], merged = false) => ({ path: `/work/${branch}`, branch, state, ...(merged ? { merged: true as const } : {}) });

type SessionBranchRow = import("../../shared/protocol").SessionBranchRow;
/** A branch as the list carries it, in a repo the queue serves. */
const branch = (name: string, over: Partial<SessionBranchRow> = {}): SessionBranchRow => ({ path: `/work/${name}`, branch: name, status: "active", exists: true, mergeServed: true, mergeProject: { target: "main", checks: "declared" }, ...over });
const SHA = "a".repeat(40);
const GIST = { outlineGist: "Fixing the CI build", outlineTopics: 3 };
const LIVE = { pid: 4242, status: "idle" } as SessionSummary["live"];
const SIG = { at: 100, turnId: "t1", provider: "jev", kinds: ["asks-you"] } as SessionSummary["signals"];

/** Every line-3 shape a row has, every lead mark, the sigil's looks. */
const ROWS: Record<string, SessionSummary> = {
  plain: session(),
  "no model": session({ model: null }),
  "summary, nothing else": session(GIST),
  "topics, no summary": session({ outlineTopics: 2 }),
  "ready, beside one in progress": session({
    readiness: { trees: [{ ...tree("feat/a", "ready"), landing: { state: "ready", commit: SHA } }, { ...tree("feat/b", "in-progress"), dirtyCount: 2 }], since: 0 },
    branches: [branch("feat/a"), branch("feat/b")],
  }),
  "needs a fix": session({ ...GIST, branches: [branch("feat/login", { queue: { state: "needs-fix", commit: SHA, reason: "Unit tests failed on the merge" } })] }),
  "needs you": session({ branches: [branch("feat/a", { queue: { state: "unattributed", commit: SHA } }), branch("feat/b", { queue: { state: "needs-fix", commit: SHA } })] }),
  checking: session({ branches: [branch("feat/a", { queue: { state: "checking", commit: SHA } })] }),
  queued: session({ branches: [branch("feat/a", { queue: { state: "queued", commit: SHA, position: 2 } }), branch("feat/b", { queue: { state: "queued", commit: SHA, position: 3 } })] }),
  "inherited, no reading": session({ branches: [branch("feat/parent", { sharedWith: "s-0" })] }),
  "restart pending": session({
    readiness: { trees: [tree("feat/a", "merged", true)], badge: "restart", since: 0, restartPending: true },
    branches: [branch("feat/a", { queue: { state: "landed", commit: SHA } })],
  }),
  "2 follow-ups": session({
    readiness: { trees: [tree("feat/a", "merged", true), tree("feat/c", "stale", true)], badge: "merged", since: 0, followUps: 2, followUp: { weight: "small", cue: "tidy the docs" } },
    branches: [branch("feat/a"), branch("feat/c")],
  }),
  "merged, no follow-up": session({ readiness: { trees: [tree("feat/a", "merged", true)], badge: "merged", since: 0 }, branches: [branch("feat/a", { status: "merged" })] }),
  "archived, sent back": session({ archived: true, branches: [branch("feat/old", { queue: { state: "needs-fix", commit: SHA } })] }),
  remote: session({ id: "s-r", path: "/peer/sessions/r.jsonl", readiness: { trees: [tree("feat/r", "merged", true)], badge: "restart", since: 0 }, branches: [branch("feat/r", { status: "merged" })] }),
  "failed turn": session({ ...GIST, turnError: { message: "overloaded" }, unread: true }),
  tui: session({ ...GIST, live: LIVE, unread: true }),
  replying: session({ ...GIST, busy: true, unread: true }),
  "subagents working": session({ ...GIST, workers: { working: 2, total: 3 }, unread: true }),
  "asks you, with open questions": session({ ...GIST, signals: SIG, unread: true, align: { openDocs: 1, openQuestions: 3, questionDocs: 1 }, alignOpen: { questions: 3, alignments: 1 } }),
  unread: session({ ...GIST, unread: true }),
  "sigil: context and questions": session({ ...GIST, context: { tokens: 170_000, window: 200_000 }, alignOpen: { questions: 3, alignments: 2 } }),
  "sigil: questions, no reading": session({ ...GIST, alignOpen: { questions: 12, alignments: 1 } }),
  "sigil: all decided": session({ ...GIST, context: { tokens: 48_000, window: 200_000 }, alignOpen: { questions: 0, alignments: 1 } }),
  draft: session({ draftPreview: "Also check the lint step", branches: [branch("feat/a", { queue: { state: "queued", commit: SHA, position: 1 } })] }),
};
mesh.noteHost("/peer/sessions/r.jsonl", "peer-1");

/** The row's markup, without Solid's hydration keys and marker comments. */
const drawRow = (s: SessionSummary, wrap?: (children: () => unknown) => unknown, selected: string | null = null): string =>
  renderToString(() => {
    const row = () => solid.createComponent(SessionRow as never, { session: s, selected, now: NOW, targets: [] } as never);
    return (wrap ? wrap(row) : row()) as never;
  })
    .replace(/ data-hk="[^"]*"/g, "")
    .replace(/<!--[^>]*-->/g, "");

/** Every row drawn, the summary line on and then off. */
const drawAll = (): Record<string, string> => {
  setShowSummaries(true);
  const on = Object.entries(ROWS).map(([name, s]) => [name, drawRow(s)]);
  setShowSummaries(false);
  const off = Object.entries(ROWS).map(([name, s]) => [`summary off: ${name}`, drawRow(s)]);
  setShowSummaries(true);
  return Object.fromEntries([...on, ...off]);
};
const snapshot = (): Record<string, string> => JSON.parse(readFileSync(SNAPSHOT, "utf8")) as Record<string, string>;

/** The row's lines, in order: the title, then each line under it. */
const lines = (html: string) => [...html.matchAll(/<p class="list-title[^"]*"|<div class="list-line (list-summary-row|list-meta-row)">/g)].map((m) => (m[0].startsWith("<p") ? "title" : m[1] === "list-summary-row" ? "summary" : "meta"));
const leads = (html: string) => [...html.matchAll(/<span class="session-lead( [a-z-]+)*"/g)].map((m) => m[0]);

test("every row is exactly the snapshot's, the summary line on and off", () => {
  const drawn = drawAll();
  if (process.env.WRITE_ROW_SNAPSHOT) writeFileSync(SNAPSHOT, JSON.stringify(drawn, null, 2) + "\n");
  const snap = snapshot();
  assert.deepEqual(Object.keys(drawn), Object.keys(snap));
  for (const name of Object.keys(snap)) assert.equal(drawn[name], snap[name], name);
});

test("never on the row: the model, the profile, the rail, the old question number, the 12px ring, a topic figure", () => {
  for (const [name, html] of Object.entries(snapshot())) {
    assert.doesNotMatch(html, /text-mono|Opus|claude-opus/, `${name}: no model`);
    assert.doesNotMatch(html, /session-rail"|session-rail-item|session-profile-badge|session-signal-count|context-ring|session-branch-status/, name);
    assert.doesNotMatch(html, /<button|tabindex/, `${name}: the link is the row's one keyboard stop`);
    assert.equal(html.match(/<a /g)?.length, 1, `${name}: one link`);
  }
  assert.equal(snapshot().plain, snapshot()["no model"], "a model or none: the same row");
});

test("at most 3 lines: the summary on line 2, line 3 only with something on it; summary off, line 3's facts move up", () => {
  const snap = snapshot();
  for (const [name, html] of Object.entries(snap)) {
    const l = lines(html);
    assert.ok(l.length >= 2 && l.length <= 3, `${name}: ${l.join(", ")}`);
    assert.doesNotMatch(html, /<div class="list-line list-meta-row"><p class="list-meta"><\/p><\/div>/, `${name}: no empty meta line`);
  }
  assert.deepEqual(lines(snap["summary, nothing else"]!), ["title", "summary"], "nothing for line 3: no line 3");
  assert.deepEqual(lines(snap["needs a fix"]!), ["title", "summary", "meta"]);
  assert.deepEqual(lines(snap["summary off: needs a fix"]!), ["title", "meta"], "summary off: the facts take line 2");
  assert.deepEqual(lines(snap["summary off: summary, nothing else"]!), ["title", "meta"]);
  assert.match(snap["summary off: summary, nothing else"]!, /<p class="list-meta"><span class="session-topics">3 topics<\/span><\/p>/, "nothing else: its topic count");
  assert.match(snap["topics, no summary"]!, /<span class="session-topics">2 topics<\/span>/, "no summary to show: the same");
  assert.doesNotMatch(snap["summary, nothing else"]!, /topics/, "with the summary on line 2, no topic count anywhere");
  // A draft keeps line 2 in both states, its facts under it.
  for (const k of ["draft", "summary off: draft"]) {
    assert.deepEqual(lines(snap[k]!), ["title", "summary", "meta"], k);
    assert.match(snap[k]!, /Draft: <\/span>Also check the lint step/);
  }
});

test("line 3: worktrees, a muted mark per branch state (its count past one worktree), the badge, then chips", () => {
  const snap = snapshot();
  const worktrees = (name: string) => {
    const html = snap[name]!;
    const count = /<span class="session-worktrees" title="([^"]*)"><span class="session-worktrees-count" aria-hidden="true"><span class="icon icon-sm" style="--icon:url\(\/icons\/branch\.svg\)" aria-hidden="true"><\/span><span class="text-num">(\d+)<\/span><\/span>/.exec(html);
    const marks = [...html.matchAll(/<span class="session-branch-mark session-branch-mark-([a-z]+)" title="([^"]*)" aria-hidden="true"><span class="icon icon-sm" style="--icon:url\(\/icons\/([a-z-]+)\.svg\)" aria-hidden="true"><\/span>(?:<span class="text-num">(\d+)<\/span>)?<\/span>/g)].map((m) => [m[1], m[3], m[4] ?? null, m[2]]);
    const name_ = /<span class="visually-hidden">([^<]*)<\/span><\/span>/.exec(html.slice(html.indexOf("session-worktrees")))?.[1];
    return { n: count?.[2], title: count?.[1], marks, said: name_ };
  };
  assert.doesNotMatch(snap.plain!, /session-worktrees/, "no branches: nothing");
  const expect: Record<string, [n: string, marks: (string | null)[][], said: string]> = {
    "ready, beside one in progress": ["2", [["ready", "check-circle", "1", "1 branch ready"]], "2 worktrees: 1 branch ready. "],
    "needs a fix": ["1", [["fix", "alert-triangle", null, "1 branch needs a fix"]], "1 worktree: 1 branch needs a fix. "],
    "needs you": ["2", [["you", "alert-circle", "1", "1 branch needs you"], ["fix", "alert-triangle", "1", "1 branch needs a fix"]], "2 worktrees: 1 branch needs you, 1 branch needs a fix. "],
    checking: ["1", [["checking", "progress", null, "1 branch checking"]], "1 worktree: 1 branch checking. "],
    queued: ["2", [["queued", "clock", "2", "2 branches queued"]], "2 worktrees: 2 branches queued. "],
    "inherited, no reading": ["1", [], "1 worktree. "],
    "restart pending": ["1", [], "1 worktree. "],
    "2 follow-ups": ["2", [], "2 worktrees. "],
    "archived, sent back": ["1", [["fix", "alert-triangle", null, "1 branch needs a fix"]], "1 worktree: 1 branch needs a fix. "],
  };
  for (const [name, [n, marks, said]] of Object.entries(expect)) {
    const w = worktrees(name);
    assert.equal(w.n, n, name);
    assert.deepEqual(w.marks, marks, name);
    assert.equal(w.said, said, `${name}: the row's name says them`);
  }
  assert.match(worktrees("needs a fix").title!, /^feat\/login: Needs a fix · Unit tests failed on the merge$/, "the count's title: each branch in the Worktrees window's words");
  assert.match(worktrees("restart pending").title!, /\nA merge changed the server since it started: restart it to run the new code\.$/, "then what follows a merge");
  // The facts' order: worktrees, then the badge.
  assert.match(snap["restart pending"]!, /<\/span><\/span> · <span class="session-readiness" title="[^"]*">restart pending<\/span><\/p>/);
  assert.match(snap["2 follow-ups"]!, /<\/span><\/span> · <span class="session-readiness"[^>]*>2 follow-ups<\/span><\/p>/);
});

test("line 1: ONE lead mark, failed > TUI > replying > working > needs you > unread; the title bolder when unread", () => {
  const snap = snapshot();
  const expect: Record<string, string> = {
    "failed turn": '<span class="session-lead"',
    tui: '<span class="session-lead session-lead-tui"',
    replying: '<span class="session-lead session-lead-busy"',
    "subagents working": '<span class="session-lead session-lead-working"',
    "asks you, with open questions": '<span class="session-lead session-signal-wrap"',
    unread: '<span class="session-lead session-unread"',
  };
  for (const [name, mark] of Object.entries(expect)) {
    assert.deepEqual(leads(snap[name]!), [mark], name);
    assert.match(snap[name]!, /class="list-row list-row-interactive session-row session-row-unread"/, `${name}: unread, so bolder`);
  }
  assert.match(snap["failed turn"]!, /alert-circle\.svg[^]*Turn failed\. <\/span>Fix the build/);
  assert.match(snap["asks you, with open questions"]!, /chat\.svg[^]*Asks you something\. <\/span><span class="visually-hidden">New activity\. <\/span>Fix the build/, "the ask, not the questions: the sigil counts those");
  // Unread under another lead mark: the bolder title says it, and so does the name (a failed turn says it already).
  for (const name of ["tui", "replying", "subagents working", "asks you, with open questions", "unread"]) assert.equal(snap[name]!.match(/New activity\. /g)?.length, 1, name);
  assert.doesNotMatch(snap["failed turn"]!, /New activity/);
  assert.match(snap["subagents working"]!, /title="2 subagents working now"[^]*, 2 subagents working now<\/span>/);
  assert.match(snap.tui!, /title="Open in a TUI · pid 4242 · idle" aria-hidden="true"><\/span><span class="visually-hidden">New activity\. <\/span>Fix the build<\/p>[^]*, open in a TUI<\/span>/, "the word is the stylesheet's: the title's text stays the title");
  assert.deepEqual(leads(snap.plain!), []);
  assert.doesNotMatch(snap.plain!, /session-row-unread/);
  // The open row: no failed, no needs you, no unread mark (you are looking at it).
  assert.deepEqual(leads(drawRow(ROWS["failed turn"]!, undefined, ROWS["failed turn"]!.path)), []);
  assert.deepEqual(leads(drawRow(ROWS["asks you, with open questions"]!, undefined, ROWS.unread!.path)), []);
});

test("the time column: the time, \"replying\" while it replies, and the sigil under it on every row", () => {
  const snap = snapshot();
  for (const [name, html] of Object.entries(snap)) assert.match(html, /<div class="session-aside"><span class="visually-hidden">, <\/span><span class="session-time[ a-z-]*"[^>]*>[^<]+<\/span><span class="row-glyph[^"]*session-sigil"/, name);
  assert.match(snap.plain!, /<span class="session-time ">2h ago<\/span>/);
  assert.match(snap.replying!, /<span class="session-time session-time-replying" title="pi is replying in this session">replying<\/span>/);
});

test("the sigil: the composer's count on every row, open and replying too; dots per alignment; no ring without a reading", () => {
  const snap = snapshot();
  const sigil = (html: string) => /<span class="row-glyph session-sigil" aria-hidden="true" title="([^"]*)"><svg viewBox="-11 -11 22 22" aria-hidden="true">([^]*?)<\/svg><\/span>/.exec(html);
  const both = sigil(snap["sigil: context and questions"]!)!;
  assert.equal(both[1], "Context: 85% used, as of the last reply · 3 open questions");
  assert.match(both[2]!, /class="row-glyph-track"/);
  assert.match(both[2]!, /class="row-glyph-arc context-warn"/);
  assert.match(both[2]!, />3<\/text>/);
  assert.equal(both[2]!.match(/row-glyph-dot/g)?.length, 2, "a dot per open alignment");
  assert.match(snap["sigil: context and questions"]!, /, 3 open questions<\/span>/, "the row's name says the questions");
  const bare = sigil(snap["sigil: questions, no reading"]!)!;
  assert.equal(bare[1], "12 open questions");
  assert.doesNotMatch(bare[2]!, /row-glyph-track|row-glyph-arc/, "no reading: no ring, only the number");
  assert.match(bare[2]!, />12<\/text>/);
  const decided = sigil(snap["sigil: all decided"]!)!;
  assert.equal(decided[1], "Context: 24% used, as of the last reply · 1 alignment open, all decided");
  assert.doesNotMatch(decided[2]!, /<text/);
  assert.equal(decided[2]!.match(/row-glyph-dot/g)?.length, 1);
  assert.match(snap.plain!, /<span class="row-glyph row-glyph-empty session-sigil" aria-hidden="true"><\/span>/, "nothing to draw: its empty box");
  // On the open row and while it replies: still the count.
  for (const html of [drawRow(ROWS["sigil: context and questions"]!, undefined, ROWS.plain!.path), drawRow({ ...ROWS["sigil: context and questions"]!, busy: true })]) assert.match(sigil(html)![2]!, />3<\/text>/);
  // The sigil's count is `alignOpen`'s, never the gated `align`.
  assert.match(sigil(snap["asks you, with open questions"]!)![2]!, />3<\/text>/);
  assert.equal(sigil(drawRow(session({ align: { openDocs: 1, openQuestions: 4, questionDocs: 1 } }))), null);
});

test("what extensions add stands after the readiness badge, as plain text; first on the line when nothing precedes it", () => {
  const chips: RowChip[] = [
    { extension: "ci", extensionTitle: "CI", label: "CI green", tone: "ok", title: "All 12 checks passed" },
    { extension: "pr", extensionTitle: "Reviews", label: "PR 12", tone: "muted" },
  ];
  const withChips = (children: () => unknown) =>
    solid.createComponent(RowPlaceContext.Provider, {
      value: (s: SessionSummary) => (s.id === "s-1" ? chips : undefined),
      get children() {
        return children() as never;
      },
    });
  const html = drawRow(ROWS["restart pending"]!, withChips);
  const chipsHtml =
    '<span class="session-row-chip session-row-chip-ok" title="All 12 checks passed · From CI"><span class="chip-dot" aria-hidden="true"></span>CI green<span class="visually-hidden">, from CI</span></span> · <span class="session-row-chip" title="PR 12 · From Reviews"><span class="chip-dot" aria-hidden="true"></span>PR 12<span class="visually-hidden">, from Reviews</span></span>';
  assert.ok(html.includes(`restart pending</span> · ${chipsHtml}</p>`), html);
  // Everything else on the row is exactly the snapshot's.
  assert.equal(html.replace(` · ${chipsHtml}`, ""), snapshot()["restart pending"]);
  // Chips alone make line 3 (here line 2: no summary), with no separator before the first.
  const alone = drawRow(ROWS.plain!, withChips);
  assert.ok(alone.includes(`<p class="list-meta">${chipsHtml}</p>`), alone);
  // Another session in the same pane shows none.
  assert.equal(drawRow({ ...ROWS.plain!, id: "s-2" }, withChips), snapshot().plain);
});

test("a shut-down chat with a background job running shows `job running` on line 3; a running chat shows none", () => {
  const html = drawRow(session({ ...GIST, jobsRunning: 2 }));
  assert.match(html, /<p class="list-meta"><span class="session-job-running">job running<\/span><\/p>/);
  assert.equal(drawRow(session({ ...GIST, jobsRunning: 2, branches: [branch("feat/a")] })).match(/<\/span><\/span> · <span class="session-job-running">/)?.length, 1, "after the worktrees");
  // A chat with a process (its `chat` field) shows none, whatever the count says; so does an older server's row.
  const held = { model: "anthropic/claude-opus-5", thinking: "off", mode: "auto", minorModes: [], strict: false, applies: [] } as unknown as SessionSummary["chat"];
  assert.doesNotMatch(drawRow(session({ jobsRunning: 1, chat: held })), /job running/);
  assert.equal(drawRow(session({ ...GIST, jobsRunning: 0 })), snapshot()["summary, nothing else"]);
});
