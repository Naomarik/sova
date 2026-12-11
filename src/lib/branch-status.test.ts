// A session row's branch status says what its chat's composer status row says (WorktreesControl), for the same
// branch states: one table drives both sides, the chat's rows built as the Session tab's server builds them
// (worktrees-state.ts describeWorktrees + insights.ts: the session's readiness joined by path) and the list's as the
// session list carries them (SessionSummary.branches, its queue entry cut by branchQueueOf).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { branchQueueOf, type WorktreeMergeProject, type WorktreeQueueInfo } from "../../shared/merge-queue";
import type { SessionBranchRow, SessionReadiness, SessionWorktreeInfo, WorktreeReadiness } from "../../shared/protocol";
import { branchLine, branchMarkWords, rowBranchMarks, rowBranchStatus, STATUS_MARK } from "./branch-status";
import { controlWords, HEADLINE_KEYS, LANDED_KEYS, queueRow, type RowKey } from "./merge-queue";

const SHA = "a".repeat(40);
const FIX = "b".repeat(40);
const ME = "s_me";

/** One branch's state, as the table states it. */
interface Branch {
  branch: string;
  /** Inherited from the chat this one was forked from: the session's readiness holds none for it. */
  inherited?: true;
  status?: "active" | "merged" | "dropped";
  exists?: boolean;
  mergedInto?: true;
  readiness?: Omit<WorktreeReadiness, "path" | "branch">;
  queue?: Partial<WorktreeQueueInfo>;
  served?: boolean;
}

const project: WorktreeMergeProject = { id: "prj_1", root: "/r", target: "main", checks: "declared", review: false };
const pathOf = (b: Branch) => `/w/${b.branch}`;
const queueOf = (b: Branch): WorktreeQueueInfo | undefined => (b.queue ? ({ id: "me_1", project: "prj_1", state: "queued", commit: SHA, notes: [], ...b.queue } as WorktreeQueueInfo) : undefined);

/** The session's readiness: its own branches only (merge-readiness.ts computeReadiness), never an inherited one. */
const readinessOf = (bs: Branch[]): SessionReadiness | undefined => {
  const trees = bs.filter((b) => !b.inherited && b.readiness && b.status !== "dropped").map((b) => ({ path: pathOf(b), branch: b.branch, ...b.readiness! }));
  return trees.length ? { trees, since: 1 } : undefined;
};

/** The chat's rows, as insights.ts serves them: describeWorktrees' row, its readiness by path (treeReadinessOf). */
const chatRows = (bs: Branch[]): SessionWorktreeInfo[] => {
  const r = readinessOf(bs);
  return bs.map((b) => {
    const q = queueOf(b);
    const readiness = r?.trees.find((t) => t.path === pathOf(b));
    return {
      path: pathOf(b),
      branch: b.branch,
      status: b.status ?? "active",
      how: "created",
      ...(b.inherited ? { sharedWith: "s_parent" } : {}),
      exists: b.exists ?? true,
      hasAgentDir: false,
      runningWorkers: 0,
      ...(b.mergedInto ? { mergedInto: { target: "main", sha: SHA } } : {}),
      ...(readiness ? { readiness } : {}),
      ...(q ? { queue: q } : {}),
      mergeProject: project,
      ...(b.served !== false ? { mergeServed: true as const } : {}),
    };
  });
};

/** The chat's words: WorktreesControl's own derivation (dropped left out, queueRow, controlWords). */
const chatSays = (bs: Branch[]) => controlWords(chatRows(bs).filter((w) => w.status !== "dropped").map((w) => queueRow(w)));

/** The list's row, as the session list carries it (merge-readiness.ts computeBranches, dropped left out). */
const listRow = (bs: Branch[]) => {
  const branches: SessionBranchRow[] = bs
    .filter((b) => b.status !== "dropped")
    .map((b) => {
      const q = queueOf(b);
      return {
        path: pathOf(b),
        branch: b.branch,
        status: b.status === "merged" ? "merged" : "active",
        exists: b.exists ?? true,
        ...(b.inherited ? { sharedWith: "s_parent" } : {}),
        ...(b.mergedInto ? { mergedInto: { target: "main", sha: SHA } } : {}),
        ...(q ? { queue: branchQueueOf(q) } : {}),
        ...(b.served !== false ? { mergeServed: true as const } : {}),
        mergeProject: { target: project.target, checks: project.checks },
      };
    });
  return { branches, readiness: readinessOf(bs) };
};

const ready: Omit<WorktreeReadiness, "path" | "branch"> = { state: "ready", landing: { state: "ready", commit: SHA } };
const merged: Omit<WorktreeReadiness, "path" | "branch"> = { state: "merged", merged: true };
const host = (state: "open" | "merged") => ({ how: "github-pr" as const, host: "github" as const, branch: "feat/x", base: "main", facts: { state } as never });

/** Every state a branch reads, alone and together, inherited ones among them. `keys`: what its rows' keys are. */
const TABLE: { name: string; branches: Branch[]; says: string; keys: RowKey[] }[] = [
  { name: "a ready branch", branches: [{ branch: "a", readiness: ready }], says: "1 ready", keys: ["ready"] },
  { name: "a marked branch of a repo the queue doesn't serve", branches: [{ branch: "a", readiness: ready, served: false }], says: "1 done", keys: ["done"] },
  { name: "queued", branches: [{ branch: "a", readiness: ready, queue: { state: "queued", position: 2 } }], says: "1 queued", keys: ["queued"] },
  { name: "two queued", branches: [{ branch: "a", queue: { state: "queued", position: 1 } }, { branch: "b", queue: { state: "queued", position: 2 } }], says: "2 queued", keys: ["queued", "queued"] },
  { name: "checking", branches: [{ branch: "a", queue: { state: "checking" } }], says: "1 checking", keys: ["checking"] },
  { name: "checking beats queued", branches: [{ branch: "a", queue: { state: "checking" } }, { branch: "b", queue: { state: "queued" } }], says: "1 checking", keys: ["checking", "queued"] },
  { name: "ready beats checking", branches: [{ branch: "a", queue: { state: "checking" } }, { branch: "b", readiness: ready }], says: "1 ready", keys: ["checking", "ready"] },
  { name: "sent back", branches: [{ branch: "a", readiness: ready, queue: { state: "needs-fix", reason: "Unit tests failed" } }], says: "1 needs a fix", keys: ["needs-fix"] },
  { name: "sent back, fixed and finished at a newer commit", branches: [{ branch: "a", readiness: { state: "ready", landing: { state: "ready", commit: FIX } }, queue: { state: "needs-fix" } }], says: "1 ready", keys: ["ready"] },
  { name: "sent back, settled by the queue: the tree itself", branches: [{ branch: "a", readiness: ready, queue: { state: "needs-fix", settled: "superseded" } }], says: "1 ready", keys: ["ready"] },
  {
    name: "sent back on a merged or removed tree: the tree itself",
    branches: [
      { branch: "a", status: "merged", queue: { state: "needs-fix" } },
      { branch: "b", mergedInto: true, queue: { state: "needs-fix" } },
      { branch: "c", readiness: merged, queue: { state: "needs-fix" } },
      { branch: "d", exists: false, queue: { state: "needs-fix" } },
    ],
    says: "4 worktrees",
    keys: ["merged", "merged", "merged", "removed"],
  },
  { name: "needs a fix beats ready", branches: [{ branch: "a", queue: { state: "needs-fix" } }, { branch: "b", readiness: ready }], says: "1 needs a fix", keys: ["needs-fix", "ready"] },
  { name: "behaviour differs", branches: [{ branch: "a", queue: { state: "behaviour-differs" } }], says: "1 needs you", keys: ["behaviour-differs"] },
  // Review findings go back to the chat by themselves (al_3): nothing for the user to press.
  { name: "review flagged", branches: [{ branch: "a", queue: { state: "review-flagged" } }], says: "1 needs a fix", keys: ["review-flagged"] },
  { name: "back with the chat: the user's Land stands", branches: [{ branch: "a", queue: { state: "with-chat" } }, { branch: "b", readiness: ready }], says: "1 needs a fix", keys: ["with-chat", "ready"] },
  { name: "a decision waits for you", branches: [{ branch: "a", queue: { state: "needs-user" } }, { branch: "b", queue: { state: "with-chat" } }], says: "1 needs you", keys: ["needs-you", "with-chat"] },
  { name: "can't tell whose failure", branches: [{ branch: "a", queue: { state: "unattributed" } }], says: "1 needs you", keys: ["unattributed"] },
  // The merge thread rules on whose failure it is first: the row waits for it, never Ready with Land, and asks nothing of you.
  { name: "waiting for the merge thread's ruling", branches: [{ branch: "a", readiness: ready, queue: { state: "unattributed", waitingRuling: true } }], says: "1 waiting for the merge thread", keys: ["waiting-ruling"] },
  { name: "waiting for the thread's ruling ranks above ready", branches: [{ branch: "a", queue: { state: "unattributed", waitingRuling: true } }, { branch: "b", readiness: ready }], says: "1 waiting for the merge thread", keys: ["waiting-ruling", "ready"] },
  { name: "drafts changed", branches: [{ branch: "a", queue: { state: "drafts-changed" } }], says: "1 needs you", keys: ["drafts-changed"] },
  { name: "a request to review", branches: [{ branch: "a", queue: { state: "request-review", request: host("open") } }], says: "1 needs you", keys: ["request-review"] },
  {
    name: "needs you beats needs a fix, counted together",
    branches: [{ branch: "a", queue: { state: "needs-fix" } }, { branch: "b", queue: { state: "unattributed" } }, { branch: "c", queue: { state: "request-review", request: host("open") } }],
    says: "2 need you",
    keys: ["needs-fix", "unattributed", "request-review"],
  },
  { name: "a conflict being judged", branches: [{ branch: "a", queue: { state: "conflict" } }], says: "1 worktree", keys: ["conflict"] },
  { name: "landed", branches: [{ branch: "a", queue: { state: "landed" } }], says: "1 landed", keys: ["landed"] },
  { name: "waiting on the host", branches: [{ branch: "a", queue: { state: "requested", request: host("open") } }], says: "1 worktree", keys: ["requested"] },
  { name: "merged on the host, entry not moved yet", branches: [{ branch: "a", queue: { state: "requested", request: host("merged") } }], says: "1 landed", keys: ["landed"] },
  { name: "pushed and closed", branches: [{ branch: "a", queue: { state: "pushed" } }, { branch: "b", queue: { state: "closed" } }], says: "2 worktrees", keys: ["pushed", "closed"] },
  { name: "cancelled: the tree itself", branches: [{ branch: "a", readiness: ready, queue: { state: "cancelled" } }], says: "1 ready", keys: ["ready"] },
  { name: "uncommitted", branches: [{ branch: "a", readiness: { state: "in-progress", dirtyCount: 2 } }], says: "1 worktree", keys: ["uncommitted"] },
  { name: "no commits yet", branches: [{ branch: "a", readiness: { state: "in-progress", noCommits: true } }], says: "1 worktree", keys: ["no-commits"] },
  { name: "merged: recorded, by git, by readiness", branches: [{ branch: "a", status: "merged" }, { branch: "b", mergedInto: true }, { branch: "c", readiness: merged }], says: "3 landed", keys: ["merged", "merged", "merged"] },
  { name: "removed", branches: [{ branch: "a", exists: false }], says: "1 worktree", keys: ["removed"] },
  { name: "dropped ones are left out", branches: [{ branch: "a", status: "dropped" }, { branch: "b", readiness: ready }], says: "1 ready", keys: ["ready"] },
  // Inherited (a fork): the chat has no readiness for one, so it says it has no reading, never Ready.
  { name: "an inherited tree", branches: [{ branch: "a", inherited: true }], says: "1 worktree", keys: ["no-reading"] },
  { name: "an inherited tree, uncommitted in its own chat: no reading here", branches: [{ branch: "a", inherited: true, readiness: { state: "in-progress", dirtyCount: 3 } }], says: "1 worktree", keys: ["no-reading"] },
  // Real work that isn't ready: each its true state, none of them counted as ready.
  { name: "clean, not marked done", branches: [{ branch: "a", readiness: { state: "ready" } }], says: "1 worktree", keys: ["not-marked"] },
  { name: "clean, not marked done, the reply asking", branches: [{ branch: "a", readiness: { state: "waiting-approval" } }], says: "1 worktree", keys: ["not-marked"] },
  // Marked done, something real holds it: its own word, never In progress, Uncommitted or Not marked done.
  { name: "marked done, uncommitted files hold it", branches: [{ branch: "a", readiness: { state: "in-progress", dirtyCount: 2, mark: { commit: SHA, at: 1 }, markHeld: { kind: "uncommitted", why: "2 uncommitted files" } } }], says: "1 worktree", keys: ["marked-held"] },
  { name: "marked done, its docs being tried", branches: [{ branch: "a", readiness: { state: "ready", mark: { commit: SHA, at: 1 }, markHeld: { kind: "docs", why: "its spec drafts are being tried" } } }], says: "1 worktree", keys: ["checking-docs"] },
  { name: "its specs don't fit", branches: [{ branch: "a", readiness: { state: "ready", landing: { state: "specs", commit: SHA } } }], says: "1 worktree", keys: ["landing-specs"] },
  { name: "conflicts with its target", branches: [{ branch: "a", readiness: { state: "in-progress", conflicts: 2, reason: "Conflicts with main · 2 files" } }], says: "1 worktree", keys: ["conflicting"] },
  { name: "being worked on", branches: [{ branch: "a", readiness: { state: "in-progress", reason: "In progress · working now" } }], says: "1 worktree", keys: ["in-progress"] },
  { name: "waiting on answers", branches: [{ branch: "a", readiness: { state: "blocked", reason: "Blocked · 2 open questions" } }], says: "1 worktree", keys: ["blocked"] },
  { name: "merged, with uncommitted changes and no count", branches: [{ branch: "a", readiness: { state: "stale" } }], says: "1 worktree", keys: ["stale"] },
  { name: "only drafts left", branches: [{ branch: "a", readiness: { state: "merged", merged: true, left: "drafts", draftsLeft: 2 } }], says: "1 worktree", keys: ["drafts-to-land"] },
  { name: "landed and retired", branches: [{ branch: "a", exists: false, queue: { state: "landed" } }], says: "1 landed", keys: ["cleaned-up"] },
  // Every branch landed, each its own way: the control says how many landed, never "3 worktrees".
  { name: "landed three ways", branches: [{ branch: "a", queue: { state: "landed" } }, { branch: "b", mergedInto: true }, { branch: "c", exists: false, queue: { state: "landed" } }], says: "3 landed", keys: ["landed", "merged", "cleaned-up"] },
  // Mixed: some landed, some open. The control keeps its words; the row splits the count (see the marks test).
  { name: "landed beside one in progress", branches: [{ branch: "a", queue: { state: "landed" } }, { branch: "b", readiness: { state: "in-progress", dirtyCount: 1 } }], says: "2 worktrees", keys: ["landed", "uncommitted"] },
  { name: "landed beside one that needs a fix", branches: [{ branch: "a", mergedInto: true }, { branch: "b", queue: { state: "needs-fix" } }, { branch: "c", readiness: merged }], says: "1 needs a fix", keys: ["merged", "needs-fix", "merged"] },
  // Near-misses: merged with something left, or gone with nothing known, are not landed.
  { name: "landed beside the near-misses", branches: [{ branch: "a", readiness: merged }, { branch: "b", readiness: { state: "stale" } }, { branch: "c", readiness: { state: "merged", merged: true, left: "drafts", draftsLeft: 1 } }, { branch: "d", exists: false }, { branch: "e", queue: { state: "requested", request: host("open") } }], says: "5 worktrees", keys: ["merged", "stale", "drafts-to-land", "removed", "requested"] },
  { name: "an inherited tree being checked", branches: [{ branch: "a", inherited: true, queue: { state: "checking" } }, { branch: "b", readiness: { state: "in-progress", dirtyCount: 1 } }], says: "1 checking", keys: ["checking", "uncommitted"] },
  { name: "an inherited tree git finds merged", branches: [{ branch: "a", inherited: true, mergedInto: true }, { branch: "b", readiness: merged }], says: "2 landed", keys: ["merged", "merged"] },
  { name: "an inherited tree sent back, beside an own ready one", branches: [{ branch: "a", inherited: true, queue: { state: "needs-fix" } }, { branch: "b", readiness: ready }], says: "1 needs a fix", keys: ["needs-fix", "ready"] },
];

test("the row says what the chat says, for every branch state in the table", () => {
  for (const c of TABLE) {
    const chat = chatSays(c.branches);
    const list = rowBranchStatus(listRow(c.branches));
    assert.equal(chat?.text, c.says, `${c.name}: the chat`);
    assert.equal(list?.text, chat?.text, `${c.name}: the row says the chat's words`);
    assert.equal(list?.n, chat?.n, `${c.name}: the same number`);
    // Each branch's key, chat and list alike.
    const chatKeys = chatRows(c.branches).filter((w) => w.status !== "dropped").map((w) => queueRow(w).key);
    assert.deepEqual(chatKeys, c.keys, `${c.name}: the chat's keys`);
    assert.equal(list!.lines.length >= 1 + c.keys.length, true, `${c.name}: a line per branch`);
  }
});

test("the table reaches every key a row can have", () => {
  // A Record over RowKey: a key added to the ladder fails to compile here until the table covers it.
  const every: Record<Exclude<RowKey, "dropped">, true> = {
    uncommitted: true,
    "no-commits": true,
    ready: true,
    done: true,
    "not-marked": true,
    "marked-held": true,
    "checking-docs": true,
    "landing-specs": true,
    conflicting: true,
    "in-progress": true,
    blocked: true,
    stale: true,
    "no-reading": true,
    "drafts-to-land": true,
    "cleaned-up": true,
    queued: true,
    checking: true,
    conflict: true,
    "behaviour-differs": true,
    "review-flagged": true,
    unattributed: true,
    "waiting-ruling": true,
    "needs-fix": true,
    "with-chat": true,
    "needs-you": true,
    "drafts-changed": true,
    landed: true,
    "request-review": true,
    requested: true,
    pushed: true,
    closed: true,
    merged: true,
    removed: true,
  };
  const seen = new Set(TABLE.flatMap((c) => c.keys));
  assert.deepEqual(Object.keys(every).filter((k) => !seen.has(k as RowKey)), []);
});

test("each fact has its own mark and tone; the words are the title's first line, then each branch in the Worktrees window's words", () => {
  const icons = Object.values(STATUS_MARK).map((m) => m.icon);
  assert.equal(new Set(icons).size, icons.length, "a symbol of its own per fact: colour is never the only signal");
  assert.deepEqual(STATUS_MARK.fix, { icon: "alert-triangle", tone: "error" });
  assert.deepEqual(STATUS_MARK.you, { icon: "alert-circle", tone: "warn" });
  assert.deepEqual(STATUS_MARK.ready, { icon: "check-circle", tone: "success" });
  assert.deepEqual(STATUS_MARK.landed, { icon: "check-double", tone: "success" });
  assert.equal(STATUS_MARK.worktrees.icon, "branch");

  const s = listRow([
    { branch: "feat/login", queue: { state: "needs-fix", reason: "Unit tests failed on the merge" } },
    { branch: "feat/b", readiness: ready },
  ]);
  const st = rowBranchStatus({ ...s, readiness: { ...s.readiness!, restartPending: true, pushPending: true, status: { branch: "feat/old", commit: "1234567", pushed: false, live: false } } })!;
  assert.equal(st.kind, "fix");
  assert.equal(st.icon, "alert-triangle");
  assert.deepEqual(st.lines, [
    "1 needs a fix",
    "feat/login: Needs a fix · Unit tests failed on the merge",
    "feat/b: Ready to land",
    "feat/old: merged 1234567 · not pushed · restart owed",
    "A merge changed the server since it started: restart it to run the new code.",
    "The merge isn't pushed yet.",
  ]);
  // The same line the Worktrees window draws from the same row.
  const row = queueRow(chatRows([{ branch: "feat/login", queue: { state: "needs-fix", reason: "Unit tests failed on the merge" } }])[0]!);
  assert.equal(st.lines[1], branchLine("feat/login", row));
  // Each branch comes in its place, on the row's hover and hidden words alike; a row from before has none.
  const placed = rowBranchStatus({ branches: [{ path: "/w/x", branch: "feat/x", status: "active", exists: true, place: { label: "AmalMoney" }, queue: { state: "queued", position: 2 } } as never] })!;
  assert.match(placed.lines[1]!, /^feat\/x in AmalMoney: Queued/);
  // A reason over several lines (behaviour differs) stays one line per branch.
  assert.equal(branchLine("x", { label: "Behaviour differs", reason: "Target: a\nBranch: b" }), "x: Behaviour differs · Target: a · Branch: b");
});

test("a row with no branches shows nothing", () => {
  assert.equal(rowBranchStatus({}), null);
  assert.equal(rowBranchStatus({ branches: [] }), null);
  // Readiness alone (an older server, no branches) draws nothing rather than guess.
  assert.equal(rowBranchStatus({ readiness: { trees: [{ path: "/w/a", branch: "a", state: "ready" }], since: 1 } }), null);
});

test("each branch mark takes its state's tone on the row and the card's symbol, the worktree count stays muted, nothing moves", () => {
  const strip = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "");
  const css = strip(readFileSync(new URL("../design/base.css", import.meta.url), "utf8") + readFileSync(new URL("../app.css", import.meta.url), "utf8"));
  const card = strip(readFileSync(new URL("../components/row-hover-card.css", import.meta.url), "utf8"));
  const TONE: Record<string, string> = { success: "var(--status-success)", warn: "var(--status-warn)", error: "var(--status-error)", info: "var(--status-info)", accent: "var(--color-accent)" };
  const rulesOf = (text: string, re: RegExp) => [...text.matchAll(/([^{}]*)\{([^}]*)\}/g)].filter((m) => re.test(m[1]!)).map((m) => ({ sel: m[1]!.trim(), body: m[2]! }));
  const colourOf = (rules: { sel: string; body: string }[], sel: string) => {
    const hits = rules.filter((r) => r.sel.split(",").map((s) => s.trim()).includes(sel)).map((r) => /(?:^|;)\s*color:\s*([^;]+)/.exec(r.body)?.[1]?.trim()).filter(Boolean);
    return hits.at(-1);
  };
  const row = rulesOf(css, /session-(?:branch-mark|worktrees)/);
  const cardRules = rulesOf(card, /row-card-marks/);
  assert.ok(row.length >= 3 && cardRules.length >= 1, "the mark rules are found");
  for (const { sel, body } of [...row, ...cardRules]) assert.doesNotMatch(body, /animation|transition/, `${sel}: still`);
  const kinds = (Object.keys(STATUS_MARK) as (keyof typeof STATUS_MARK)[]).filter((k) => k !== "worktrees");
  for (const kind of kinds) {
    const want = TONE[STATUS_MARK[kind].tone];
    assert.ok(want, `${kind}: a tone the row can show`);
    // The row's mark (the glyph and its number), scoped to the row's own mark class.
    assert.equal(colourOf(row, `.session-branch-mark.session-branch-mark-${kind}`), want, `${kind}: the row's mark`);
    // The card's symbol only: its words keep the card's ink.
    assert.equal(colourOf(cardRules, `.row-card-marks > li.session-branch-mark-${kind} > .icon`), want, `${kind}: the card's symbol`);
  }
  // No tone on a bare kind class (the card's <li> carries it: its words would take the colour), nor on the count.
  for (const { sel, body } of [...rulesOf(css, /session-branch-mark-/), ...rulesOf(card, /session-branch-mark-/)]) {
    for (const s of sel.split(",").map((x) => x.trim()).filter((x) => /session-branch-mark-/.test(x)))
      if (/--status-|--color-accent/.test(body)) assert.match(s, /^\.session-branch-mark\.session-branch-mark-[a-z]+$|> \.icon$/, `${s}: the tone stays on the row's mark or the card's symbol`);
  }
  for (const { sel, body } of row.filter((r) => /session-worktrees/.test(r.sel))) assert.doesNotMatch(body, /--status-|--color-accent/, `${sel}: the count stays muted`);
  assert.equal(STATUS_MARK.worktrees.tone, "muted");
  assert.doesNotMatch(css, /session-branch-status/, "the old headline mark is gone");
});

test("the row's marks: one per state that holds, each counted over the headline's own keys, in its order, landed last", () => {
  // The landed keys are exactly what the Agents board groups as Landed: never stale, drafts to land, removed or a host's open request.
  assert.deepEqual([...LANDED_KEYS].sort(), ["cleaned-up", "landed", "merged"]);
  for (const c of TABLE) {
    const list = listRow(c.branches);
    const marks = rowBranchMarks(list)!;
    const head = rowBranchStatus(list)!;
    const landed = c.keys.filter((k) => LANDED_KEYS.includes(k)).length;
    assert.equal(marks.worktrees, c.keys.length, `${c.name}: every tracked worktree, for the card and the numbers rule`);
    // ⑂ counts only what hasn't landed; the two numbers add up to the chat's worktrees.
    assert.equal(marks.open, c.keys.length - landed, `${c.name}: the open count`);
    assert.equal(marks.words, marks.open ? `${marks.open} ${marks.open === 1 ? "worktree" : "worktrees"}` : "", `${c.name}: the open count's words`);
    // Each state's count is its keys' count, the very table the chat's headline counts over; then landed.
    const want = [
      ...(Object.keys(HEADLINE_KEYS) as (keyof typeof HEADLINE_KEYS)[]).map((kind) => ({ kind, n: c.keys.filter((k) => HEADLINE_KEYS[kind].includes(k)).length })),
      { kind: "landed", n: landed },
    ].filter((m) => m.n > 0);
    assert.deepEqual(marks.marks.map((m) => ({ kind: m.kind, n: m.n })), want, `${c.name}: the marks`);
    // The chat's headline is the first mark, never another one; with none of the states, the count alone (and the
    // landed mark after it); every branch landed, the landed mark alone, as the chat says.
    if (head.kind === "worktrees") assert.deepEqual(marks.marks.filter((m) => m.kind !== "landed"), [], `${c.name}: the count alone`);
    else if (head.kind === "landed") assert.deepEqual([marks.open, marks.marks.length, marks.marks[0]!.n], [0, 1, head.n], `${c.name}: the landed mark alone`);
    else {
      assert.equal(marks.marks[0]!.kind, head.kind, `${c.name}: the headline's fact comes first`);
      if (head.kind !== "checking") assert.equal(marks.marks[0]!.n, head.n, `${c.name}: and the chat's number`);
    }
    for (const m of marks.marks) {
      assert.equal(m.icon, STATUS_MARK[m.kind].icon);
      assert.equal(m.words, branchMarkWords(m.kind, m.n));
    }
    assert.deepEqual(marks.lines, head.lines.slice(1), `${c.name}: the title's lines are the status's, past its headline`);
  }
  assert.equal(rowBranchMarks({}), null);
  assert.equal(rowBranchMarks({ branches: [] }), null);
});

test("a mark's words say how many branches and what they are", () => {
  assert.equal(branchMarkWords("you", 2), "2 branches need you");
  assert.equal(branchMarkWords("you", 1), "1 branch needs you");
  assert.equal(branchMarkWords("fix", 1), "1 branch needs a fix");
  assert.equal(branchMarkWords("thread", 1), "1 branch waiting for the merge thread");
  assert.equal(branchMarkWords("queued", 3), "3 branches queued");
  assert.equal(branchMarkWords("landed", 1), "1 branch landed");
  assert.equal(branchMarkWords("landed", 8), "8 branches landed");
});

test("a branch's line says the chip's word once, whether or not its reason opens with it", () => {
  assert.equal(branchLine("a", { label: "Ready to merge", reason: "Ready to merge · checks passed" }), "a: Ready to merge · checks passed");
  assert.equal(branchLine("a", { label: "Blocked", reason: "Blocked" }), "a: Blocked");
  assert.equal(branchLine("a", { label: "Needs a fix", reason: "Unit tests failed" }), "a: Needs a fix · Unit tests failed");
});
