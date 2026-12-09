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
const { noteProfilesListing } = await import("./row-profile");
const { setRowHoverCard, noteHoverDevice } = await import("./row-hover-card");
const { RowCardScope } = await import("./row-card-scope");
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
type SessionProfileField = import("../../shared/protocol").SessionProfileField;
const CLAUDE: SessionProfileField = { id: "claude", label: "Claude", icon: "wrench", source: "user" };
const REVIEWER: SessionProfileField = { id: "reviewer", label: "Reviewer", icon: "eye", source: "user" };
/** The longest name a profile may have: 48 characters. */
const LONG: SessionProfileField = { id: "long", label: "Release manager for the quarterly train, big one", icon: "shield", source: "user" };
const PROJECT: SessionProfileField = { id: "rel", label: "Release", icon: "shield", source: "project", project: "/work/a", projectName: "sova" };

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
  "merged, open work named": session({
    readiness: { trees: [tree("feat/a", "merged", true), tree("feat/c", "stale", true)], badge: "merged", since: 0, followUps: 2, followUp: { weight: "small", cue: "tidy the docs" } },
    branches: [branch("feat/a"), branch("feat/c")],
  }),
  "merged, no follow-up": session({ readiness: { trees: [tree("feat/a", "merged", true)], badge: "merged", since: 0 }, branches: [branch("feat/a", { status: "merged" })] }),
  // Every branch landed, each its own way (through the queue, merged as git finds it, landed and its folder removed):
  // the double check alone, no ⑂.
  "all landed": session({
    branches: [branch("feat/a", { queue: { state: "landed", commit: SHA } }), branch("feat/b", { mergedInto: { target: "main", sha: SHA } }), branch("feat/c", { exists: false, queue: { state: "landed", commit: SHA } })],
  }),
  // Mixed: ⑂ counts only what hasn't landed, the double check the rest.
  "landed beside open work": session({
    branches: [branch("feat/a", { queue: { state: "needs-fix", commit: SHA } }), branch("feat/b"), branch("feat/c", { status: "merged" }), branch("feat/d", { queue: { state: "landed", commit: SHA } })],
  }),
  "archived, sent back": session({ archived: true, branches: [branch("feat/old", { queue: { state: "needs-fix", commit: SHA } })] }),
  remote: session({ id: "s-r", path: "/peer/sessions/r.jsonl", readiness: { trees: [tree("feat/r", "merged", true)], badge: "restart", since: 0 }, branches: [branch("feat/r", { status: "merged" })] }),
  "failed turn": session({ ...GIST, turnError: { message: "overloaded" }, unread: true }),
  tui: session({ ...GIST, live: LIVE, unread: true }),
  // Never also unread: the server doesn't mark a row unread while its chat replies.
  replying: session({ ...GIST, busy: true }),
  "subagents working": session({ ...GIST, workers: { working: 2, total: 3 }, unread: true }),
  "replying, subagents working": session({ ...GIST, busy: true, workers: { working: 3, total: 3 } }),
  "subagents working, asks you": session({ ...GIST, workers: { working: 1, total: 2 }, signals: SIG }),
  "tui, subagents working": session({ ...GIST, live: { ...LIVE!, workers: { working: 4, total: 4 } } as SessionSummary["live"] }),
  "asks you, with open questions": session({ ...GIST, signals: SIG, unread: true, align: { openDocs: 1, openQuestions: 3, questionDocs: 1 }, alignOpen: { questions: 3, alignments: 1 } }),
  unread: session({ ...GIST, unread: true }),
  "sigil: context and questions": session({ ...GIST, context: { tokens: 170_000, window: 200_000 }, alignOpen: { questions: 3, alignments: 2 } }),
  "sigil: questions, no reading": session({ ...GIST, alignOpen: { questions: 12, alignments: 1 } }),
  "sigil: all decided": session({ ...GIST, context: { tokens: 48_000, window: 200_000 }, alignOpen: { questions: 0, alignments: 1 } }),
  draft: session({ draftPreview: "Also check the lint step", branches: [branch("feat/a", { queue: { state: "queued", commit: SHA, position: 1 } })] }),
  "profile, not the default": session({ ...GIST, profile: REVIEWER }),
  "profile, the default": session({ ...GIST, profile: CLAUDE }),
  "profile, no summary yet": session({ outlineTopics: 2, profile: REVIEWER }),
  "profile, beside worktrees and restart pending": session({
    ...GIST,
    profile: REVIEWER,
    readiness: { trees: [tree("feat/a", "merged", true)], badge: "restart", since: 0, restartPending: true },
    branches: [branch("feat/a", { queue: { state: "landed", commit: SHA } })],
  }),
  "profile, a 48-character name": session({ ...GIST, profile: LONG }),
  "profile, a project's": session({ ...GIST, profile: PROJECT }),
};
mesh.noteHost("/peer/sessions/r.jsonl", "peer-1");
// This computer's default, as the rows' store holds it once read: Claude.
noteProfilesListing({ defaultProfile: { key: "user:claude", id: "claude", name: "Claude", chosen: true }, joined: [] });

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
/** Line 3's lead, the time, as every row draws it ("2h ago" in this file's clock). */
const TIME = '<span class="visually-hidden">, </span><span class="session-time">2h ago</span>';
const lines = (html: string) => [...html.matchAll(/<p class="list-title[^"]*"|<div class="list-line (list-summary-row|list-meta-row)">/g)].map((m) => (m[0].startsWith("<p") ? "title" : m[1] === "list-summary-row" ? "summary" : "meta"));
const leads = (html: string) => [...html.matchAll(/<span class="session-lead( [a-z-]+)*"/g)].map((m) => m[0]);

test("every row is exactly the snapshot's, the summary line on and off", () => {
  const drawn = drawAll();
  if (process.env.WRITE_ROW_SNAPSHOT) writeFileSync(SNAPSHOT, JSON.stringify(drawn, null, 2) + "\n");
  const snap = snapshot();
  assert.deepEqual(Object.keys(drawn), Object.keys(snap));
  for (const name of Object.keys(snap)) assert.equal(drawn[name], snap[name], name);
});

test("never on the row: the model, a profile's icon, the rail, the old question number, the 12px ring, a topic figure", () => {
  for (const [name, html] of Object.entries(snapshot())) {
    assert.doesNotMatch(html, /text-mono|Opus|claude-opus/, `${name}: no model`);
    assert.doesNotMatch(html, /session-rail"|session-rail-item|session-profile-badge|session-signal-count|context-ring|session-branch-status/, name);
    assert.doesNotMatch(html, /<button|tabindex/, `${name}: the link is the row's one keyboard stop`);
    assert.equal(html.match(/<a /g)?.length, 1, `${name}: one link`);
  }
  assert.equal(snapshot().plain, snapshot()["no model"], "a model or none: the same row");
});

test("every row has its facts line, led by the time: under a summary it is line 3; summary off (or none), it is line 2", () => {
  const snap = snapshot();
  for (const [name, html] of Object.entries(snap)) {
    const l = lines(html);
    assert.equal(l.filter((x) => x === "meta").length, 1, `${name}: one facts line`);
    assert.equal(l.at(-1), "meta", `${name}: the last line`);
    // Three lines exactly when something takes line 2 (a summary, a draft, a reason), else two.
    assert.equal(l.length, l.includes("summary") ? 3 : 2, `${name}: ${l.join(", ")}`);
    if (name.startsWith("summary off: ")) assert.doesNotMatch(html, /<p class="list-summary" title="[^"]*">Fixing the CI build/, `${name}: no summary`);
  }
  assert.deepEqual(lines(snap["summary, nothing else"]!), ["title", "summary", "meta"], "the time alone makes line 3");
  assert.ok(snap["summary, nothing else"]!.includes(`<p class="list-meta">${TIME}</p>`));
  assert.deepEqual(lines(snap["needs a fix"]!), ["title", "summary", "meta"]);
  assert.deepEqual(lines(snap["summary off: needs a fix"]!), ["title", "meta"], "summary off: the facts take line 2");
  assert.deepEqual(lines(snap["summary off: summary, nothing else"]!), ["title", "meta"]);
  // The time is always there, so the old stand-in for an empty line, the topic count, is gone.
  assert.ok(snap["topics, no summary"]!.includes(`<p class="list-meta">${TIME}</p>`), "no summary to show: the time on line 2");
  for (const [name, html] of Object.entries(snap)) assert.doesNotMatch(html, /session-topics|\d topics?</, `${name}: no topic count`);
  // A draft keeps line 2 in both states, its facts under it.
  for (const k of ["draft", "summary off: draft"]) {
    assert.deepEqual(lines(snap[k]!), ["title", "summary", "meta"], k);
    assert.match(snap[k]!, /Draft: <\/span>Also check the lint step/);
  }
});

test("line 3: worktrees not landed, a mark per branch state in its tone (its count past one worktree), landed last, the badge, then chips", () => {
  const snap = snapshot();
  const worktrees = (name: string) => {
    const html = snap[name]!;
    const count = /<span class="session-worktrees" title="([^"]*)">(?:<span class="session-worktrees-count" aria-hidden="true"><span class="icon icon-sm" style="--icon:url\(\/icons\/branch\.svg\)" aria-hidden="true"><\/span><span class="text-num">(\d+)<\/span><\/span>)?/.exec(html);
    const marks = [...html.matchAll(/<span class="session-branch-mark session-branch-mark-([a-z]+)" title="([^"]*)" aria-hidden="true"><span class="icon icon-sm" style="--icon:url\(\/icons\/([a-z-]+)\.svg\)" aria-hidden="true"><\/span>(?:<span class="text-num">(\d+)<\/span>)?<\/span>/g)].map((m) => [m[1], m[3], m[4] ?? null, m[2]]);
    const name_ = /<span class="visually-hidden">([^<]*)<\/span><\/span>/.exec(html.slice(html.indexOf("session-worktrees")))?.[1];
    return { n: count?.[2], title: count?.[1], marks, said: name_ };
  };
  assert.doesNotMatch(snap.plain!, /session-worktrees/, "no branches: nothing");
  const expect: Record<string, [n: string | undefined, marks: (string | null)[][], said: string]> = {
    "ready, beside one in progress": ["2", [["ready", "check-circle", "1", "1 branch ready"]], "2 worktrees: 1 branch ready. "],
    "needs a fix": ["1", [["fix", "alert-triangle", null, "1 branch needs a fix"]], "1 worktree: 1 branch needs a fix. "],
    "needs you": ["2", [["you", "alert-circle", "1", "1 branch needs you"], ["fix", "alert-triangle", "1", "1 branch needs a fix"]], "2 worktrees: 1 branch needs you, 1 branch needs a fix. "],
    checking: ["1", [["checking", "progress", null, "1 branch checking"]], "1 worktree: 1 branch checking. "],
    queued: ["2", [["queued", "clock", "2", "2 branches queued"]], "2 worktrees: 2 branches queued. "],
    "inherited, no reading": ["1", [], "1 worktree. "],
    // Landed (Landed, Merged, Landed · cleaned up): the double check, never counted under ⑂.
    "restart pending": [undefined, [["landed", "check-double", null, "1 branch landed"]], "1 branch landed. "],
    "merged, no follow-up": [undefined, [["landed", "check-double", null, "1 branch landed"]], "1 branch landed. "],
    // A stale branch (merged, changes on top) is not landed: it keeps its ⑂.
    "merged, open work named": ["1", [["landed", "check-double", "1", "1 branch landed"]], "1 worktree. 1 branch landed. "],
    "all landed": [undefined, [["landed", "check-double", "3", "3 branches landed"]], "3 branches landed. "],
    "landed beside open work": ["2", [["fix", "alert-triangle", "1", "1 branch needs a fix"], ["landed", "check-double", "2", "2 branches landed"]], "2 worktrees: 1 branch needs a fix. 2 branches landed. "],
    "archived, sent back": ["1", [["fix", "alert-triangle", null, "1 branch needs a fix"]], "1 worktree: 1 branch needs a fix. "],
  };
  for (const [name, [n, marks, said]] of Object.entries(expect)) {
    const w = worktrees(name);
    assert.equal(w.n, n, name);
    assert.deepEqual(w.marks, marks, name);
    assert.equal(w.said, said, `${name}: the row's name says them`);
  }
  assert.match(worktrees("needs a fix").title!, /^feat\/login: Needs a fix · Unit tests failed on the merge$/, "the count's title: each branch in the Worktrees window's words");
  assert.match(worktrees("all landed").title!, /^feat\/a: Landed\nfeat\/b: Merged\nfeat\/c: Landed · cleaned up$/, "the title still names every branch");
  assert.match(worktrees("restart pending").title!, /\nA merge changed the server since it started: restart it to run the new code\.$/, "then what follows a merge");
  // The facts' order: worktrees, then the badge.
  assert.match(snap["restart pending"]!, /<\/span><\/span> · <span class="session-readiness" title="[^"]*">restart pending<\/span><\/p>/);
  // A merge's follow-up is never a badge: no words on the row, the open work stays a line of the marks' title.
  assert.match(worktrees("merged, open work named").title!, /\nOpen work \(small\): tidy the docs$/);
  for (const [name, html] of Object.entries(snap)) assert.doesNotMatch(html, /follow-up/i, name);
  assert.match(snap["merged, open work named"]!, /<\/span><\/span><\/p>/, "the worktrees end the line");
  assert.doesNotMatch(snap["merged, open work named"]!, /session-readiness/);
  assert.doesNotMatch(snap["merged, no follow-up"]!, /session-readiness/);
});

test("line 1: ONE lead mark, failed > TUI > needs you > unread; replying and working leave it; the title bolder when unread", () => {
  const snap = snapshot();
  const expect: Record<string, string> = {
    "failed turn": '<span class="session-lead"',
    tui: '<span class="session-lead session-lead-tui"',
    "subagents working": '<span class="session-lead session-unread"',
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
  for (const name of ["tui", "subagents working", "asks you, with open questions", "unread"]) assert.equal(snap[name]!.match(/New activity\. /g)?.length, 1, name);
  assert.doesNotMatch(snap["failed turn"]!, /New activity/);
  assert.doesNotMatch(Object.values(snap).join(""), /session-lead-busy|session-lead-working|subagents\.svg/, "no replying or working lead mark, no subagents icon");
  // Subagents working beside the row's own lead mark: both show.
  assert.deepEqual(leads(snap["subagents working, asks you"]!), ['<span class="session-lead session-signal-wrap"']);
  assert.deepEqual(leads(snap["tui, subagents working"]!), ['<span class="session-lead session-lead-tui"']);
  assert.deepEqual(leads(snap.replying!), [], "replying, nothing new: no lead mark");
  assert.deepEqual(leads(snap["replying, subagents working"]!), []);
  assert.match(snap.tui!, /title="Open in a TUI · pid 4242 · idle" aria-hidden="true"><\/span><span class="visually-hidden">New activity\. <\/span>Fix the build<\/p>[^]*, open in a TUI<\/span>/, "the word is the stylesheet's: the title's text stays the title");
  assert.deepEqual(leads(snap.plain!), []);
  assert.doesNotMatch(snap.plain!, /session-row-unread/);
  // The open row: no failed, no needs you, no unread mark (you are looking at it).
  assert.deepEqual(leads(drawRow(ROWS["failed turn"]!, undefined, ROWS["failed turn"]!.path)), []);
  assert.deepEqual(leads(drawRow(ROWS["asks you, with open questions"]!, undefined, ROWS.unread!.path)), []);
});

test("the left column: the replying dot, the number of subagents working, or the dot over the number; nothing on an idle row", () => {
  const snap = snapshot();
  /** The column's marks in order: "dot" (its words), then the number (its words, whether it pulses). */
  const activity = (html: string) => {
    const col = /<span class="session-activity" aria-hidden="true">([^]*?)<\/span><div class="list-main">/.exec(html);
    if (!col) return null;
    return [...col[1]!.matchAll(/<span class="session-activity-dot" title="([^"]*)"><span class="session-rail-dot"><\/span>|<span class="session-activity-count text-num ?(session-activity-pulse)? ?(?:session-activity-count-wide)?" title="([^"]*)">([^<]*)/g)].map((m) =>
      m[1] !== undefined ? `dot: ${m[1]}` : `${m[4]}${m[2] ? " pulsing" : ""}: ${m[3]}`,
    );
  };
  assert.deepEqual(activity(snap.replying!), ["dot: pi is replying in this session"]);
  assert.deepEqual(activity(snap["subagents working"]!), ["2 pulsing: 2 subagents working now"], "the number alone pulses");
  assert.deepEqual(activity(snap["replying, subagents working"]!), ["dot: pi is replying in this session", "3: 3 subagents working now"], "the dot over the number: only the dot pulses");
  assert.deepEqual(activity(snap["subagents working, asks you"]!), ["1 pulsing: 1 subagent working now"]);
  assert.deepEqual(activity(snap["tui, subagents working"]!), ["4 pulsing: 4 subagents working now"], "a TUI row: its number, never the dot");
  // Before the text, inside the link, on every row that has it; drawn nowhere else.
  const shown = new Set(["replying", "subagents working", "replying, subagents working", "subagents working, asks you", "tui, subagents working"]);
  for (const [name, html] of Object.entries(snap)) {
    const bare = name.replace(/^summary off: /, "");
    assert.equal(activity(html) !== null, shown.has(bare), name);
    assert.equal(html.match(/session-activity"/g)?.length ?? 0, shown.has(bare) ? 1 : 0, name);
  }
  // The open row shows it too: it is what the chat is doing.
  assert.deepEqual(activity(drawRow(ROWS.replying!, undefined, ROWS.replying!.path)), ["dot: pi is replying in this session"]);
  // Past 99 the figure is capped; the words keep the count.
  assert.deepEqual(activity(drawRow(session({ workers: { working: 120, total: 120 } }))), ["99+ pulsing: 120 subagents working now"]);
  // The row's spoken name still says "replying" (before the time), the count a clause at the end.
  assert.match(snap["replying, subagents working"]!, /<span class="visually-hidden">, replying, <\/span><span class="session-time">2h ago<\/span>[^]*<span class="visually-hidden">, 3 subagents working now<\/span>/);
});

test("the time leads the facts line on every row, a time while it replies too (the dot says that); on the right only the sigil", () => {
  const snap = snapshot();
  for (const [name, html] of Object.entries(snap)) {
    assert.match(html, /<p class="list-meta"><span class="visually-hidden">, (?:replying, )?<\/span><span class="session-time">[^<]+<\/span>/, `${name}: the time first`);
    assert.equal(html.match(/session-time"/g)?.length, 1, `${name}: once`);
    assert.doesNotMatch(html, /<span class="session-time">replying<|session-time-replying/, `${name}: the time never reads "replying"`);
    // Right of the text, the sigil and nothing else: no time column.
    assert.match(html, /<\/div><\/div><span class="row-glyph[^"]*session-sigil" style="--sigil:18px"/, `${name}: the sigil straight after the text`);
    assert.doesNotMatch(html, /session-aside/, name);
  }
  assert.match(snap.plain!, /<span class="visually-hidden">, <\/span><span class="session-time">2h ago<\/span>/);
  assert.match(snap.replying!, /<span class="visually-hidden">, replying, <\/span><span class="session-time">2h ago<\/span>/, "the name says it");
  assert.match(snap.replying!, /<span class="session-activity-dot" title="pi is replying in this session">/, "the dot's hover says it");
});

test("the sigil: the composer's count on every row, open and replying too; dots per alignment; no ring without a reading", () => {
  const snap = snapshot();
  const sigil = (html: string) => /<span class="row-glyph session-sigil" style="--sigil:18px" aria-hidden="true" title="([^"]*)"><svg viewBox="-11 -11 22 22" aria-hidden="true">([^]*?)<\/svg><\/span>/.exec(html);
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
  assert.match(snap.plain!, /<span class="row-glyph row-glyph-empty session-sigil" style="--sigil:18px" aria-hidden="true"><\/span>/, "nothing to draw: its empty box");
  // Drawn at 18px, its number at the 22px glyph's size: 9.2px for one digit, 7.56 for two (in the 22-unit box × 22/18).
  const numberPx = (html: string) => Number(/<text class="row-glyph-count" y="[^"]*" style="font-size:([\d.]+)px">/.exec(sigil(html)![2]!)![1]) * (18 / 22);
  assert.ok(Math.abs(numberPx(snap["sigil: context and questions"]!) - 9.2) < 0.01, "one digit: 9.2px drawn");
  assert.ok(Math.abs(numberPx(snap["sigil: questions, no reading"]!) - 7.56) < 0.01, "two digits: 7.56px drawn");
  // On the open row and while it replies: still the count.
  for (const html of [drawRow(ROWS["sigil: context and questions"]!, undefined, ROWS.plain!.path), drawRow({ ...ROWS["sigil: context and questions"]!, busy: true })]) assert.match(sigil(html)![2]!, />3<\/text>/);
  // The sigil's count is `alignOpen`'s, never the gated `align`.
  assert.match(sigil(snap["asks you, with open questions"]!)![2]!, />3<\/text>/);
  assert.equal(sigil(drawRow(session({ align: { openDocs: 1, openQuestions: 4, questionDocs: 1 } }))), null);
});

test("what extensions add stands after the readiness badge, as plain text; after the time when nothing else is there", () => {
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
  // With no other facts, the chips follow the time (here on line 2: no summary).
  const alone = drawRow(ROWS.plain!, withChips);
  assert.ok(alone.includes(`<p class="list-meta">${TIME} · ${chipsHtml}</p>`), alone);
  // Another session in the same pane shows none.
  assert.equal(drawRow({ ...ROWS.plain!, id: "s-2" }, withChips), snapshot().plain);
});

test("a shut-down chat with a background job running shows `job running` on line 3; a running chat shows none", () => {
  const html = drawRow(session({ ...GIST, jobsRunning: 2 }));
  assert.ok(html.includes(`<p class="list-meta">${TIME} · <span class="session-job-running">job running</span></p>`), html);
  assert.equal(drawRow(session({ ...GIST, jobsRunning: 2, branches: [branch("feat/a")] })).match(/<\/span><\/span> · <span class="session-job-running">/)?.length, 1, "after the worktrees");
  // A chat with a process (its `chat` field) shows none, whatever the count says; so does an older server's row.
  const held = { model: "anthropic/claude-opus-5", thinking: "off", mode: "auto", minorModes: [], strict: false, applies: [] } as unknown as SessionSummary["chat"];
  assert.doesNotMatch(drawRow(session({ jobsRunning: 1, chat: held })), /job running/);
  assert.equal(drawRow(session({ ...GIST, jobsRunning: 0 })), snapshot()["summary, nothing else"]);
});

test("a profile that isn't the default: its name, muted, right after the worktrees; the default's, none", () => {
  const snap = snapshot();
  const shown = (name: string) => `<span class="session-profile" title="Profile: ${name}"><span class="visually-hidden">Profile </span><span class="session-profile-name">`;
  const reviewer = `${shown("Reviewer")}Reviewer</span></span>`;
  // After the time: on line 3 under a summary; with the summary line off, or none yet, on line 2.
  assert.deepEqual(lines(snap["profile, not the default"]!), ["title", "summary", "meta"]);
  assert.ok(snap["profile, not the default"]!.includes(`<p class="list-meta">${TIME} · ${reviewer}</p>`));
  assert.deepEqual(lines(snap["summary off: profile, not the default"]!), ["title", "meta"]);
  assert.ok(snap["summary off: profile, not the default"]!.includes(`<p class="list-meta">${TIME} · ${reviewer}</p>`));
  assert.deepEqual(lines(snap["profile, no summary yet"]!), ["title", "meta"]);
  // The default's: the row a chat with no profile draws.
  assert.equal(snap["profile, the default"], snap["summary, nothing else"]);
  assert.equal(snap["summary off: profile, the default"], snap["summary off: summary, nothing else"]);
  // Its place: after the worktrees, before the readiness badge.
  assert.ok(snap["profile, beside worktrees and restart pending"]!.includes(`</span></span> · ${reviewer} · <span class="session-readiness"`));
  // A long name whole in the markup (the stylesheet cuts it at about 16 characters), and on hover.
  assert.equal(LONG.label.length, 48);
  assert.ok(snap["profile, a 48-character name"]!.includes(`${shown(LONG.label)}${LONG.label}</span></span>`));
  assert.ok(snap["profile, a project's"]!.includes(`${shown("Release · sova")}Release</span></span>`), "a project's names its project on hover");
  // Nowhere else: no other row names a profile.
  for (const [name, html] of Object.entries(snap)) if (!/profile, (not|no summary|beside|a 48|a project)/.test(name)) assert.doesNotMatch(html, /session-profile/, name);
});

test("no profile name while the row's host's default is unknown: a peer's row by its own host's default", () => {
  const path = "/peer-2/sessions/p.jsonl";
  mesh.noteHost(path, "peer-2");
  const row = session({ ...GIST, id: "s-p", path, profile: REVIEWER });
  assert.doesNotMatch(drawRow(row), /session-profile/, "peer-2's default never read: none");
  noteProfilesListing({ defaultProfile: { key: "user:reviewer", id: "reviewer", name: "Reviewer", chosen: true }, joined: [] }, "peer-2");
  assert.doesNotMatch(drawRow(row), /session-profile/, "on peer-2's default");
  assert.match(drawRow({ ...row, profile: CLAUDE }), /<span class="session-profile-name">Claude<\/span>/, "this computer's default is not peer-2's");
});

test("Session details on hover: a sidebar row's small tooltips give way to the card only while it is on, with a mouse", () => {
  const inList = (children: () => unknown) => solid.createComponent(RowCardScope.Provider as never, { value: true, get children() { return children(); } } as never);
  const titles = (html: string) => html.match(/ title="/g)?.length ?? 0;
  // Every row with at least one title: each kind of mark, the summary, the sigil, the worktrees, the profile, a chip.
  const rows = Object.entries(ROWS).filter(([, s]) => titles(drawRow(s)) > 0);
  assert.ok(rows.length > 20);
  const draw = (card: boolean, hover: boolean, scoped: boolean) => {
    setRowHoverCard(card);
    noteHoverDevice(hover);
    try {
      return rows.map(([name, s]) => [name, drawRow(s, scoped ? inList : undefined)] as const);
    } finally {
      setRowHoverCard(false);
      noteHoverDevice(false);
    }
  };
  // Off (the default), on a touch-only device, or outside the sidebar's list: every title stays, the markup unchanged.
  const off = draw(false, true, true);
  for (const [card, hover, scoped] of [[true, false, true], [true, true, false]] as const) assert.deepEqual(draw(card, hover, scoped), off, `card ${card}, hover ${hover}, in the list ${scoped}`);
  // On, with a mouse, in the list: none left on any row, and nothing else changed.
  for (const [name, html] of draw(true, true, true)) {
    assert.equal(titles(html), 0, name);
    assert.equal(html, off.find(([n]) => n === name)![1].replace(/ title="[^"]*"/g, ""), name);
  }
});
