// The merge queue's card in a branch's chat: its words, its actions, its rows and their folding.
import assert from "node:assert/strict";
import { test } from "node:test";
import { cardActionDone, cardActionLabel, cardActionRoute, cardActions, cardDecision, cardFacts, cardInfoRank, cardOrderLines, cardPill, foldedLine, isNewest, notPushed, queueCardRows, queueRowOf, cardNewer, cardPlaceRow, mergeQueueBatchLabel, type CardAction, type CardRoute, type QueueCard } from "./merge-queue-card";
import { MERGE_ANSWERS } from "../../shared/merge-queue";
import { DECISION_ACTION_LABEL, DECISION_LABEL } from "./merge-standing";
import { placeFold, placeLine } from "./branch-place";

const SHA = "a".repeat(40);
const card = (x: Partial<QueueCard> = {}): QueueCard => ({
  id: "me_1",
  entry: "me_1",
  session: "s1",
  project: "prj_1",
  root: "/w/sova",
  branch: "feat/x",
  target: "master",
  commit: SHA,
  approvedBy: "land-button",
  state: "queued",
  notes: [],
  revisions: [{ id: "me_1:1", kind: "approved", at: "2026-11-02T10:00:00Z", state: "queued", position: 2 }],
  updatedAt: "2026-11-02T10:00:00Z",
  ...x,
});

test("live facts: the estimate while queued, the steps while checking, numbers once frozen", () => {
  assert.deepEqual(cardFacts(card({ eta: { startsInMs: 4 * 60_000, takesMs: 9 * 60_000 } })).map((f) => f.text), ["starts in ~4 min · takes ~9 min"]);
  assert.deepEqual(cardFacts(card({ state: "checking", progress: { done: 4, total: 7 } })).map((f) => f.text), ["Checking · 4 of 7 steps"]);
  assert.deepEqual(cardFacts(card({ state: "landed", stats: { commits: 8, added: 970, removed: 45 } })).map((f) => f.text), ["8 commits", "+970 −45"]);
});

test("each state's actions: none of them writes into the chat, and none is a Send Back or a re-land (al_3)", () => {
  assert.deepEqual(cardActions(card()), ["remove"], "queued: Remove from Queue, the one name at every stage");
  assert.deepEqual(cardActions(card({ state: "checking" })), ["remove"], "Remove from Queue at every stage of an approval that stands");
  assert.deepEqual(cardActions(card({ state: "behaviour-differs" })), ["remove"], "no proposal: answered in the chat");
  assert.deepEqual(cardActions(card({ state: "behaviour-differs", conflict: { verdict: "behaviour-differs", ours: "a", theirs: "b", proposal: "c", at: "2026-11-02T10:00:00Z" } as QueueCard["conflict"] })), ["accept", "remove"]);
  assert.deepEqual(cardActions(card({ state: "review-flagged" })), ["remove"], "review findings go back to the chat by themselves");
  assert.deepEqual(cardActions(card({ state: "unattributed" })), ["land-anyway", "try-again", "remove"]);
  assert.deepEqual(cardActions(card({ state: "unattributed", waitingRuling: true })), ["remove"], "the merge thread rules first: nothing to answer yet");
  assert.deepEqual(cardPill(card({ state: "unattributed", waitingRuling: true })), { label: "Waiting for the merge thread", tone: "info" });
  assert.deepEqual(cardPill(card({ state: "unattributed" })), { label: "Can't tell whose failure", tone: "warn" });
  assert.deepEqual(cardActions(card({ state: "needs-fix" })), ["remove"], "every Needs a fix card: never left without a button");
  assert.deepEqual(cardActions(card({ state: "needs-fix", redrafted: true })), ["remove"], "its drafts fixed: it goes back in line by itself");
  assert.deepEqual(cardActions(card({ state: "with-chat", standing: { phase: "with-chat", try: 2, of: 3, why: "Unit tests failed" } })), ["remove"]);
  assert.deepEqual(cardActions(card({ state: "drafts-changed" })), ["land", "remove"]);
  assert.deepEqual(cardActions(card({ state: "cancelled", removed: true })), []);
  for (const settled of ["superseded", "merged", "gone"] as const)
    assert.deepEqual(cardActions(card({ state: "needs-fix", settled })), [], `settled ${settled}: nothing the queue would refuse`);
  assert.deepEqual(cardActions(card({ state: "landed" })), []);
  assert.deepEqual(cardActions(card({ state: "landed", newerCommits: 1 })), ["land-again"], "Land Again stays for work after landing");
  assert.deepEqual(cardActions(card({ state: "landed", newerCommits: 1, off: true })), [], "its queue switched off: no Land Again");
  // The retired words are on no card in any state.
  const all = (["queued", "checking", "conflict", "behaviour-differs", "review-flagged", "unattributed", "drafts-changed", "needs-fix", "with-chat", "needs-user", "landed", "cancelled"] as const).flatMap((state) => cardActions(card({ state, newerCommits: 2 })).map(cardActionLabel));
  for (const gone of ["Send Back", "Send Back to Chat", "Land This Commit Again", "Land Newest Commit"]) assert.ok(!all.includes(gone), gone);
});

test("a decision: its kind names the pill, its actions are the queue's answers plus Remove from Queue, and it never offers a text box", () => {
  const decision: NonNullable<QueueCard["decision"]> = {
    id: "dc_1",
    kind: "needs-you",
    question: "Keep the old button label or the new one?",
    choices: ["Keep the old label", "Use the new label"],
    heldNote: { request: "rq_000000000001", text: "Apply the user's choice of label, then answer Fixed." },
    raisedBy: "merge-thread",
    actions: [],
    at: "2026-11-02T10:00:00Z",
  };
  const c = card({ state: "needs-user", decision });
  assert.deepEqual(cardPill(c), { label: "Needs you", tone: "warn" });
  assert.deepEqual(cardActions(c), ["remove"]);
  assert.equal(cardDecision(c)?.heldNote?.text, decision.heldNote!.text);
  assert.deepEqual(cardActions(card({ state: "needs-user", decision: { ...decision, kind: "out-of-tries", actions: ["land", "remove"] } })), ["land", "remove"]);
  assert.equal(cardPill(card({ state: "needs-fix", decision: { ...decision, kind: "out-of-tries", actions: ["land"] } })).label, "Out of tries");
  assert.deepEqual(cardActions(card({ state: "needs-user", decision: { ...decision, kind: "unattributed", actions: ["land-anyway", "try-again"] } })), ["land-anyway", "try-again", "remove"]);
  // Answered: the card goes back to its in-place words.
  const answered = card({ state: "with-chat", decision: { ...decision, answered: { at: "2026-11-02T10:05:00Z", how: "message" } }, standing: { phase: "with-chat", try: 1, of: 3, why: "Your answer" } });
  assert.equal(cardDecision(answered), null);
  assert.equal(cardPill(answered).label, "Back with the chat");
  // A landed card is never a decision, whatever it held.
  assert.equal(cardPill(card({ state: "landed", decision })).label, "Landed");
});

test("in place while the chat fixes it: one card, its pill where the standing approval stands", () => {
  assert.equal(cardPill(card({ state: "with-chat", standing: { phase: "with-chat", try: 2, of: 3, why: "Unit tests failed" } })).label, "Back with the chat");
  assert.equal(cardPill(card({ state: "with-chat", standing: { phase: "waiting-thread" } })).label, "Waiting for the merge thread");
  assert.equal(cardPill(card({ state: "with-chat", standing: { phase: "paused" } })).label, "Paused: you stopped the chat");
  assert.equal(cardPill(card({ state: "with-chat", standing: { phase: "waiting-fix", why: "Conflicts with master" } })).label, "Approved · waiting for a fix");
  assert.equal(cardPill(card({ state: "with-chat" })).label, "Back with the chat", "no standing facts yet: still never Unknown");
});

test("landed: not pushed says why; newer commits are said", () => {
  const landed = { sha: "b".repeat(40), from: SHA, at: "2026-11-02T21:37:00Z", pushed: "not-pushed" as const, pushWhy: "push held: private names not set up yet" };
  // The why is said once, however it's phrased.
  assert.equal(notPushed(card({ state: "landed", landed })), "Push held: private names not set up yet.");
  assert.equal(notPushed(card({ state: "landed", landed: { ...landed, pushWhy: "Not pushed: origin is ahead" } })), "Not pushed: origin is ahead.");
  assert.equal(notPushed(card({ state: "landed", landed: { ...landed, pushWhy: "The leak scan found a name" } })), "Not pushed: the leak scan found a name.");
  assert.equal(notPushed(card({ state: "landed", landed: { ...landed, pushWhy: undefined } })), "Not pushed: this project doesn't push from the queue.");
  assert.equal(notPushed(card({ state: "landed", landed: { ...landed, pushed: "pushed" } })), null);
  assert.equal(cardNewer(card({ state: "landed", newerCommits: 1 })), "1 newer commit not included");
  assert.equal(cardPill(card({ state: "landed" })).label, "Landed");
});

test("one row per revision, keyed by the entry; only the newest is the card, the others fold to their frozen state", () => {
  const c = card({
    state: "landed",
    revisions: [
      { id: "me_1:1", kind: "approved", at: "2026-11-02T10:00:00Z", after: "e5", state: "queued", position: 2 },
      { id: "me_1:2", kind: "landed", at: "2026-11-02T10:20:00Z", after: "e9", state: "landed" },
    ],
  });
  const rows = queueCardRows([c, card({ id: "me_2", branch: "feat/y" })]);
  assert.deepEqual(rows.map((r) => r.id), ["mq:me_1:1", "mq:me_1:2", "mq:me_1:1"]);
  assert.deepEqual(rows.map((r) => [r.key, r.revision, r.after ?? null]), [["me_1", 1, "e5"], ["me_1", 2, "e9"], ["me_2", 1, null]]);
  const [first, second] = rows.map((r) => queueRowOf(r)!);
  assert.equal(isNewest(first!), false);
  assert.equal(isNewest(second!), true);
  assert.equal(foldedLine(c.branch, first!.revision), "feat/x · Queued 2nd");
  assert.equal(queueRowOf({ type: "project.other", data: {} }), null);
});

test("a request project's card: the pill follows the host's facts, the folded line its frozen state (al_3)", () => {
  const request = { how: "github-pr" as const, host: "github" as const, branch: "feat/x", base: "master", number: 123, url: "https://github.com/o/r/pull/123" };
  const facts = { state: "open" as const, checks: "pending" as const, review: "none" as const, mergeable: "mergeable" as const };
  assert.equal(cardPill(card({ state: "requested", request: { ...request, facts } })).label, "PR #123 open · checks running on GitHub");
  assert.equal(cardPill(card({ state: "requested", request: { ...request, facts: { ...facts, checks: "fail" } } })).label, "Host checks failed");
  assert.equal(cardPill(card({ state: "closed", request })).label, "Closed on GitHub");
  assert.equal(cardPill(card({ state: "pushed", request: { how: "push-branch", branch: "feat/x", base: "master" } })).label, "Pushed");
  assert.equal(cardPill(card({ state: "request-review", request })).label, "Review the request");
  assert.equal(foldedLine("feat/x", { state: "requested" }), "feat/x · Request opened");
  // Remove from Queue: the card and its revision say Removed, never Cancelled.
  assert.equal(cardPill(card({ state: "cancelled", removed: true })).label, "Removed");
  assert.equal(cardPill(card({ state: "cancelled" })).label, "Cancelled");
  assert.equal(foldedLine("feat/x", { state: "cancelled", kind: "removed" }), "feat/x · Removed");
  assert.deepEqual(cardActions(card({ state: "requested" })), [], "the request's own actions draw from its facts (MergeQueueRequests), not the card's list");
});

test("a host merge is never 'not pushed': nothing of Sova's was to push", () => {
  assert.equal(notPushed(card({ state: "landed", landed: { sha: SHA, from: SHA, at: "2026-11-02T10:00:00Z", pushed: "pending", via: "host" } })), null);
});

test("newer commits are said only on a landed card: while its chat fixes it, the user's Land carries the fixes", () => {
  assert.equal(cardNewer(card({ state: "needs-fix", newerCommits: 3 })), null);
  assert.equal(cardNewer(card({ state: "with-chat", newerCommits: 3 })), null);
  assert.equal(cardNewer(card({ state: "landed", newerCommits: 2 })), "2 newer commits not included", "a landed card keeps its words");
});

/** A button's word: Title Case words ("Remove from Queue", "Ask the Merge Thread"). */
const CARD_WORDS = /^[A-Z][a-z]*( [A-Za-z][a-z]*)*$/;
test("every action a card offers, in every state and every decision, has its word, and only a Land with no decision or Land Again ever lands", () => {
  // The rule: the three private-names answers (and every other decision answer) go to merge.answer as themselves;
  // merge.add only for Land with no decision and Land Again; the done words never blank.
  const lands = (r: CardRoute) => r.verb === "land";
  const ruleHolds = (a: CardAction, decided: boolean, r: CardRoute) =>
    lands(r) === ((a === "land" && !decided) || a === "land-again") && (a === "allow" || a === "send-back" || a === "ask-thread" ? r.verb === "answer" && r.answer === a : true);
  const offered: { a: CardAction; decided: boolean }[] = [];
  const states = ["queued", "checking", "conflict", "behaviour-differs", "review-flagged", "unattributed", "drafts-changed", "needs-fix", "with-chat", "needs-user", "landed", "cancelled"] as const;
  for (const state of states) for (const a of cardActions(card({ state, newerCommits: 2 }))) offered.push({ a, decided: false });
  // Every decision kind with every set of answers the queue may raise it with (private-names: Allow, Send Back, Ask the Merge Thread).
  const answers = [...MERGE_ANSWERS, "remove"] as const;
  for (const kind of Object.keys(DECISION_LABEL) as (keyof typeof DECISION_LABEL)[])
    for (let mask = 0; mask < 1 << answers.length; mask++) {
      const actions = answers.filter((_, i) => mask & (1 << i));
      const c = card({ state: "needs-user", decision: { id: "dc_1", kind, question: "?", choices: [], raisedBy: "queue", actions, at: "2026-11-02T10:00:00Z" } });
      for (const a of cardActions(c)) offered.push({ a, decided: true });
    }
  // The queue tab's waiting rows route by the same function, offering any decision answer, decided or not.
  for (const a of Object.keys(DECISION_ACTION_LABEL) as CardAction[]) for (const decided of [true, false]) offered.push({ a, decided });
  for (const { a, decided } of offered) {
    assert.ok(cardActionLabel(a).trim() && CARD_WORDS.test(cardActionLabel(a)), `${a}: a word on its button`);
    assert.ok(ruleHolds(a, decided, cardActionRoute(a, decided)), `${a} (decision: ${decided}) goes where it says`);
    assert.ok(cardActionDone(a, "feat/x").trim() && !cardActionDone(a, "feat/x").includes("undefined"), `${a}: its done words`);
  }
  assert.ok(["allow", "send-back", "ask-thread"].every((x) => offered.some((o) => o.a === x)), "the private names' answers are among those offered");
  // The rule catches the old routing, where any action it didn't know fell through to a Land.
  const old = (a: CardAction, decided: boolean): CardRoute =>
    a === "cancel" || a === "remove" ? { verb: "cancel" } : a === "accept" || a === "land-anyway" || a === "try-again" ? { verb: "answer", answer: a } : a === "land" && decided ? { verb: "answer", answer: "land" } : { verb: "land", commit: a === "land-again" ? "head" : "approved" };
  assert.ok(offered.some(({ a, decided }) => !ruleHolds(a, decided, old(a, decided))));
  // Anything the card doesn't know does nothing, and reads as itself.
  assert.equal(cardActionRoute("merge-it", true).verb, "none");
  assert.equal(cardActionRoute("merge-it", false).verb, "none");
  assert.equal(cardActionLabel("merge-it" as CardAction), "merge-it");
  // The scan's answers read as the queue's tab names them.
  assert.deepEqual(["allow", "send-back", "ask-thread"].map((a) => cardActionLabel(a as CardAction)), ["Allow", "Send Back", "Ask the Merge Thread"]);
});

test("Land Again only for real work the server counted, never once the entry settled", () => {
  assert.deepEqual(cardActions({ state: "landed", newerCommits: 1 }), ["land-again"]);
  assert.deepEqual(cardActions({ state: "landed" }), []);
  assert.deepEqual(cardActions({ state: "landed", newerCommits: 1, settled: "gone" as never }), []);
});

test("the card's place line: its target while in line, merged once landed, none on a card from before", () => {
  const place = { label: "AmalMoney", root: "/w/sova" };
  assert.equal(placeLine(cardPlaceRow(card({ place }))), "AmalMoney · merges into master");
  assert.equal(placeLine(cardPlaceRow(card({ place, state: "landed" }))), "AmalMoney · merged into master");
  assert.equal(placeLine(cardPlaceRow(card())), undefined);
  assert.deepEqual(placeFold(cardPlaceRow(card({ place, worktree: "/w/x" })), "/w").lines, [
    { label: "Branch folder", value: "~/x" },
    { label: "Merges into", value: "master of ~/sova" },
  ]);
});

test("the batch row names its one branch in its place, or counts several", () => {
  const note = (branch: string, place?: string) => ({ id: "qi", from: { sessionId: "merge-queue", title: "Merge queue" }, at: "", text: "t", request: { id: "rq", branch, ...(place ? { place } : {}) } });
  const label = (...notes: ReturnType<typeof note>[]) => mergeQueueBatchLabel({ topic: "t", batch: "b", notes, mergeQueue: true });
  assert.equal(label(note("feat/x", "AmalMoney")), "Merge queue · feat/x in AmalMoney · 1 request");
  assert.equal(label(note("feat/x"), note("feat/x", "~/code/tools")), "Merge queue · feat/x in ~/code/tools · 2 requests");
  assert.equal(label(note("feat/x")), "Merge queue · feat/x · 1 request");
  assert.equal(label(note("feat/x", "A"), note("feat/y", "B")), "Merge queue · 2 branches · 2 requests");
});

test("Check Again: offered once the chat answered Can't, on the card back with its chat and on the Can't-raised decision; answered on the queue", () => {
  const withChat = card({ state: "with-chat", standing: { phase: "waiting-thread", answer: { kind: "cant", why: "nothing to fix: flaky", at: "2026-11-02T10:00:00Z" } } });
  assert.deepEqual(cardActions(withChat), ["remove"], "the card carries no Check Again until the queue says it is offered");
  assert.deepEqual(cardActions({ ...withChat, checkAgain: true }), ["check-again", "remove"]);
  assert.deepEqual(cardActions(card({ state: "checking", checkAgain: true })), ["remove"], "only while back with its chat");
  const decision: NonNullable<QueueCard["decision"]> = { id: "dc_2", kind: "needs-you", question: "feat/x's chat can't fix it: flaky.", choices: [], raisedBy: "chat", cantSettle: true, actions: ["check-again"], at: "2026-11-02T10:00:00Z" };
  assert.deepEqual(cardActions(card({ state: "needs-user", decision })), ["check-again", "remove"]);
  assert.equal(cardActionLabel("check-again"), "Check Again");
  assert.deepEqual(cardActionRoute("check-again", false), { verb: "answer", answer: "check-again" }, "never a Land");
  assert.deepEqual(cardActionRoute("check-again", true), { verb: "answer", answer: "check-again" });
  assert.equal(cardActionDone("check-again", "feat/x", { used: 1, max: 3 }), "feat/x · Checking again · try 2 of 3.");
});

test("land order on the card: its place, its order mark, what holds it; never on a landed card or its folded copies", () => {
  const set = { id: "ls_1", order: "in-order" as const, place: 2, size: 3 };
  const queued = card({ state: "queued", position: 1, lands: { place: 2, after: "feat/a" }, set, eta: { startsInMs: 60_000, takesMs: 120_000 } });
  assert.deepEqual(cardOrderLines(queued), ["Lands 2nd · after feat/a · Strict order · In order · 2 of 3"]);
  assert.equal(cardPill(queued).label, "Queued", "the place is the order line's, counted from the checking one");
  assert.equal(cardPill(card({ state: "queued", position: 2 })).label, "Queued · 2nd", "an older server's card keeps its place in the pill");
  // Held behind a strict branch: what it waits for, and no estimate.
  const behind = card({ state: "queued", lands: { place: 3, after: "feat/b" }, heldBy: "feat/strict", eta: { startsInMs: 60_000, takesMs: 120_000 } });
  assert.deepEqual(cardOrderLines(behind), ["Lands 3rd · after feat/b · starts once feat/strict lands or you remove it"]);
  assert.ok(!cardFacts(behind).some((f) => f.text.startsWith("starts in")));
  // The strict branch holding the line.
  const holding = card({ state: "with-chat", order: "strict", holding: 2, lands: { place: 1 } });
  assert.deepEqual(cardOrderLines(holding), ["Lands 1st · Strict order", "Holding: 2 approved after it wait until it lands or you remove it."]);
  // Landed: no place, and its earlier queued copy drops the frozen one.
  const landed = card({ state: "landed", order: "strict" });
  assert.deepEqual(cardOrderLines(landed), []);
  assert.equal(foldedLine("feat/x", { state: "queued", position: 2 }, landed), "feat/x · Queued");
  assert.equal(foldedLine("feat/x", { state: "queued", position: 2 }, card({ state: "queued", position: 2 })), "feat/x · Queued 2nd", "still in line at that place on an older server");
});

test("a chat's cards rank by land order: only the newest revision, checking first, the holding one next", () => {
  const rows = queueCardRows([
    card({ id: "me_q", state: "queued", lands: { place: 3 } }),
    card({ id: "me_c", state: "checking", lands: { place: 1 } }),
    card({ id: "me_h", state: "with-chat", holding: 1 }),
    card({ id: "me_l", state: "landed" }),
  ]);
  assert.deepEqual(rows.map((r) => cardInfoRank(r)), [3, 0, 0.5, null]);
  assert.equal(cardInfoRank({ type: "project.other", data: {} }), null);
});
