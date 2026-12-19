// Run: pnpm test src/lib/row-card.test.ts
// What a session row's details card says (lib/row-card): everything the list knows about the chat, every state that
// holds (most urgent first), the after-merge lines with "Open work" set apart, the facts, and nothing for a fact that
// has nothing to say. The profile is always named, "your default" only when it is, decided by the row's own rule.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { DefaultProfileInfo, JoinedProfile, ListedProfile } from "../../shared/profiles";
import type { SessionBranchRow, SessionProfileField, SessionSummary } from "../../shared/protocol";
import { cardProfile, rowCardOf, type RowCard, type RowCardOptions } from "./row-card";
import type { DefaultListing } from "./profiles";

const NOW = Date.parse("2026-02-01T12:00:00.000Z");
const session = (over: Partial<SessionSummary> = {}): SessionSummary =>
  ({
    id: "s-1",
    path: "/state/sessions/a.jsonl",
    cwd: "/work/a",
    title: "Fix the login redirect loop",
    createdAt: "2026-02-01T09:00:00.000Z",
    lastActiveAt: "2026-02-01T10:00:00.000Z",
    model: null,
    live: null,
    origin: "web",
    archived: false,
    busy: false,
    ...over,
  }) as SessionSummary;
const opts = (over: Partial<RowCardOptions> = {}): RowCardOptions => ({ now: NOW, selected: null, busy: false, working: 0, home: null, ...over });
const SHA = "a".repeat(40);
const branch = (name: string, over: Partial<SessionBranchRow> = {}): SessionBranchRow => ({ path: `/work/${name}`, branch: name, status: "active", exists: true, mergeServed: true, mergeProject: { target: "main", checks: "declared" }, ...over });

const listed = (id: string, extra: Partial<ListedProfile> = {}): ListedProfile =>
  ({ id, label: id, icon: "wrench", description: "", remove: [], grant: [], singleton: false, limits: { hops: 3, perMessage: 10, perDay: 40, targetsPerRun: 5, perPair: 6 }, overseerMayStart: false, source: "user", key: `user:${id}`, ...extra }) as ListedProfile;
const row = (key: string, extra: Partial<JoinedProfile>): JoinedProfile => ({ key, id: key.split(":")[1]!, kind: "pair", group: "yours", name: key, footprint: "", providers: [], helperRoles: 0, ...extra });
const def = (key: string, name = key): DefaultProfileInfo => ({ key, id: key.split(":")[1]!, name, chosen: true });
const prof = (id: string, extra: Partial<SessionProfileField> = {}): SessionProfileField => ({ id, label: id, icon: "wrench", source: "user", ...extra });
// The default is a joined row ("Pair") whose session half has a key of its own (user:solo).
const PAIR = row("user:pair", { name: "Pair", session: listed("solo", { key: "user:solo", label: "Pair" }) });
const REVIEWER = row("user:reviewer", { name: "Reviewer", session: listed("reviewer", { label: "Reviewer" }) });
const LISTING: DefaultListing = { joined: [PAIR, REVIEWER], defaultProfile: def("user:pair", "Pair") };

/** Every text the card holds. */
const texts = (c: RowCard): string[] => [c.title, ...(c.summary !== null ? [c.summary] : []), ...(c.now !== null ? [c.now] : []), ...c.states, ...c.merge, ...(c.openWork !== null ? [c.openWork] : []), ...c.facts.flatMap((f) => [f.label, f.value, ...(f.marks ?? []).map((m) => m.words), ...(f.branches ?? [])])];
const labels = (c: RowCard) => c.facts.map((f) => f.label);
const fact = (c: RowCard, label: string) => c.facts.find((f) => f.label === label)?.value;

describe("a quiet chat", () => {
  test("its title, its folder and when it was last active; nothing else", () => {
    const c = rowCardOf(session(), opts());
    assert.equal(c.title, "Fix the login redirect loop");
    assert.equal(c.summary, null);
    assert.equal(c.now, null);
    assert.deepEqual(c.states, []);
    assert.deepEqual(c.merge, []);
    assert.equal(c.openWork, null);
    assert.deepEqual(labels(c), ["Folder", "Last active"]);
    assert.match(fact(c, "Last active")!, /^2h ago · .+/);
  });
});

describe("a busy chat", () => {
  const s = session({
    outlineGist: "Merge queue retries and holds",
    outlineNow: "Writing the hold banner's tests",
    outlineTopics: 4,
    alignOpen: { questions: 3, alignments: 1 },
    model: "anthropic/claude-opus-5-5",
    turnError: { at: 1, message: "overloaded" },
    unread: true,
    hasDraft: true,
    signals: { at: 100, turnId: "t1", provider: "jev", kinds: ["asks-you"] },
    branches: [branch("feat/a", { queue: { state: "needs-fix", commit: SHA, reason: "Unit tests failed" } }), branch("feat/b", { queue: { state: "queued", commit: SHA, position: 2 } })],
    profile: prof("reviewer"),
  } as Partial<SessionSummary>);
  const c = rowCardOf(s, opts({ working: 3, draft: true, context: { tokens: 24_000, window: 100_000 }, defaultListing: LISTING }));

  test("the summary and, apart from it, the latest activity, whatever Summary line says", () => {
    assert.equal(c.summary, "Merge queue retries and holds");
    assert.equal(c.now, "Writing the hold banner's tests");
    assert.equal(rowCardOf(session({ outlineNow: "Same" }), opts()).now, null, "a now line the summary already is");
  });

  test("every state that holds, most urgent first", () => {
    assert.deepEqual(c.states, ["The last turn failed: overloaded", "3 subagents working now.", "The last reply asks you something. Guessed by Jev.", "New activity since you last opened it.", "Has an unsent draft."]);
    const replying = rowCardOf(session({ live: { pid: 7, status: "idle" } }), opts({ busy: true, wait: "Waiting on the provider's limit." }));
    assert.deepEqual(replying.states, ["Open in a TUI (pid 7, idle).", "Waiting on the provider's limit."]);
    assert.deepEqual(rowCardOf(session(), opts({ busy: true })).states, ["Replying now."]);
  });

  test("the open chat keeps the row's own rules: no failed turn, ask or new activity on it", () => {
    assert.deepEqual(rowCardOf(s, opts({ selected: s.path, working: 3 })).states, ["3 subagents working now."]);
  });

  test("the facts, in order", () => {
    assert.deepEqual(labels(c), ["Context", "Open questions", "Topics", "Worktrees", "Model", "Profile", "Folder", "Last active"]);
    assert.equal(fact(c, "Context"), "24% used, as of the last reply");
    assert.equal(fact(c, "Open questions"), "3");
    assert.equal(fact(c, "Model"), "Opus 5.5");
    assert.equal(fact(c, "Profile"), "reviewer");
    const wt = c.facts.find((f) => f.label === "Worktrees")!;
    assert.equal(wt.value, "2");
    assert.deepEqual(wt.marks?.map((m) => [m.icon, m.words]), [["alert-triangle", "1 branch needs a fix"], ["clock", "1 branch queued"]]);
    assert.equal(wt.branches?.length, 2);
    assert.match(wt.branches![0]!, /^feat\/a: /);
  });

  test("the Worktrees figure stays every tracked worktree; landed ones get their mark, last, and their lines", () => {
    const c = rowCardOf(session({ branches: [branch("feat/a", { queue: { state: "needs-fix", commit: SHA } }), branch("feat/b", { status: "merged" }), branch("feat/c", { queue: { state: "landed", commit: SHA } })] }), opts());
    const wt = c.facts.find((f) => f.label === "Worktrees")!;
    assert.equal(wt.value, "3", "landed ones included, unlike the row's ⑂");
    assert.deepEqual(wt.marks?.map((m) => [m.kind, m.icon, m.words]), [["fix", "alert-triangle", "1 branch needs a fix"], ["landed", "check-double", "2 branches landed"]]);
    assert.equal(wt.branches?.length, 3);
  });
});

describe("after a merge", () => {
  test("open work is set apart, small and significant; the other lines stay together", () => {
    for (const weight of ["small", "significant"] as const) {
      const c = rowCardOf(
        session({
          readiness: { trees: [{ path: "/work/feat/a", branch: "feat/a", state: "merged", merged: true }], badge: "restart", since: 0, restartPending: true, pushPending: true, followUps: 1, followUp: { weight, cue: "the export still skips refunded invoices" } },
          branches: [branch("feat/a", { queue: { state: "landed", commit: SHA } })],
        } as Partial<SessionSummary>),
        opts(),
      );
      assert.equal(c.openWork, `Open work (${weight}): the export still skips refunded invoices`);
      assert.deepEqual(c.merge, ["A merge changed the server since it started: restart it to run the new code.", "The merge isn't pushed yet."]);
    }
  });

  test("an older server's row with no readiness or branches simply has none of it", () => {
    const c = rowCardOf(session({ readiness: undefined, branches: undefined }), opts());
    assert.equal(c.openWork, null);
    assert.deepEqual(c.merge, []);
    assert.equal(fact(c, "Worktrees"), undefined);
  });
});

describe("the worktrees", () => {
  test("up to 6 branches by name, then how many more", () => {
    const s = session({ branches: Array.from({ length: 8 }, (_, i) => branch(`feat/b${i}`)) });
    const wt = rowCardOf(s, opts()).facts.find((f) => f.label === "Worktrees")!;
    assert.equal(wt.branches?.length, 6);
    assert.equal(wt.more, 2);
    const strip = rowCardOf(s, opts({ branchesMax: 3 })).facts.find((f) => f.label === "Worktrees")!;
    assert.deepEqual([strip.branches?.length, strip.more], [3, 5]);
    assert.equal(rowCardOf(session({ branches: [branch("feat/one")] }), opts()).facts.find((f) => f.label === "Worktree")?.value, "1");
  });
});

describe("the profile", () => {
  test("always named; \"your default\" decided as the row decides it, over the joined row, never by key", () => {
    // The chat started on the default's session half, whose key (user:solo) is not the default's (user:pair).
    assert.equal(cardProfile(prof("solo", { label: "Pair" }), LISTING), "Pair, your default");
    assert.equal(cardProfile(prof("reviewer", { label: "Reviewer" }), LISTING), "Reviewer");
    assert.equal(cardProfile(prof("rel", { label: "Release", source: "project", project: "/w", projectName: "sova" }), LISTING), "Release · sova");
  });
  test("while the default is unknown, or there is none, never \"your default\"", () => {
    assert.equal(cardProfile(prof("solo", { label: "Pair" }), undefined), "Pair");
    assert.equal(cardProfile(prof("solo", { label: "Pair" }), { joined: [PAIR] }), "Pair");
  });
  test("no profile: no Profile fact", () => {
    assert.equal(fact(rowCardOf(session(), opts({ defaultListing: LISTING })), "Profile"), undefined);
  });
});

describe("where it runs", () => {
  test("another computer is named; a remote target's folder reads as the target's", () => {
    const peer = rowCardOf(session(), opts({ host: "studio, down" }));
    assert.equal(fact(peer, "Computer"), "studio, down");
    assert.equal(fact(rowCardOf(session(), opts()), "Computer"), undefined);
    assert.equal(fact(rowCardOf(session({ cwd: "/home/me/work/a" }), opts({ home: "/home/me" })), "Folder"), "~/work/a");
  });
  test("the labels an extension shows on the row are facts under their own names, after the computer, in the row's order", () => {
    const c = rowCardOf(session(), opts({ host: "studio", labels: [{ name: "Project", value: "web-shop" }, { name: "Branch", value: "fix-rounding" }] }));
    assert.deepEqual(labels(c), ["Folder", "Computer", "Project", "Branch", "Last active"]);
    assert.equal(fact(c, "Branch"), "fix-rounding");
    assert.deepEqual(labels(rowCardOf(session(), opts({ labels: [] }))), ["Folder", "Last active"]);
  });
});

test("a fact with nothing to say is left out: no empty text on any card", () => {
  const shapes: [SessionSummary, RowCardOptions][] = [
    [session(), opts()],
    [session({ outlineTopics: 0, alignOpen: { questions: 0, alignments: 2 }, model: "" }), opts({ context: null, working: 0, host: null })],
    [session({ outlineGist: " ", outlineNow: "" }), opts()],
  ];
  for (const [s, o] of shapes) {
    const c = rowCardOf(s, o);
    for (const t of texts(c)) assert.notEqual(t.trim(), "", `an empty text on a card: ${JSON.stringify(c)}`);
    assert.deepEqual(labels(c), ["Folder", "Last active"]);
    assert.equal(c.summary, null);
  }
});
