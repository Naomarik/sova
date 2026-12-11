import assert from "node:assert/strict";
import { test } from "node:test";
import { type SessionSignals, type SessionSummary, TAG_TOPICS, type SignalKind } from "../../shared/protocol";
import {
  applyMarks,
  createNudgeThrottle,
  EMPTY_OVERLAY,
  overlaid,
  ROW_ACTIVITY_CAP,
  rowActivity,
  rowLead,
  rowLeadMark,
  rowLeadNeedsYou,
  rowNeedsYou,
  SIGNAL_CLASS,
  SIGNAL_ICON,
  SIGNAL_PRECEDENCE,
  signalTitle,
  signalTooltip,
  providerName,
  askKindWord,
  signalWords,
  stalledPaths,
  tagSearchText,
  turnErrorTitle,
} from "./signals";
import { reuseUnchanged } from "./summary-diff";
import { boardState } from "./agents-board";

const sig = (kinds: SignalKind[], at = 100): SessionSignals => ({ at, turnId: "t1", provider: "jev", kinds });
const row = (over: Partial<SessionSummary> = {}): SessionSummary =>
  ({ id: "a", path: "/s/a.jsonl", cwd: "/w", title: "T", createdAt: "", lastActiveAt: "", ...over }) as SessionSummary;
const open = { selected: null, busy: false };

const align = (openQuestions: number, questionDocs = 1) => ({ openDocs: 2, openQuestions, questionDocs, lead: { id: "al_3", title: "Autonomy" } });

test("the mark is the most urgent kind the server sent, never one it didn't", () => {
  assert.equal(rowNeedsYou(row(), open), null);
  assert.equal(rowNeedsYou(row({ signals: sig([]) }), open), null, "a classified turn with no kinds shows nothing");
  assert.deepEqual(rowNeedsYou(row({ signals: sig(["looping"]) }), open), { kind: "looping", worker: false, source: { provider: "jev" } });
  assert.deepEqual(rowNeedsYou(row({ signals: sig(["asks-you", "looping"]) }), open), { kind: "asks-you", worker: false, source: { provider: "jev" } }, "an ask outranks looping");
  assert.deepEqual(rowNeedsYou(row({ signals: sig(["asks-you"]), workerSignals: { stuck: 1 } }), open), { kind: "asks-you", worker: false, source: { provider: "jev" } });
  assert.equal(rowNeedsYou(row({ align: align(1), signals: sig(["asks-you"]) }), open)?.kind, "questions", "open questions outrank an ask");
  assert.equal(rowNeedsYou(row({ signals: sig(["asks-you", "looping"], 100), seenAt: 200 }), open)?.kind, "asks-you", "a look does not answer it; looping is gone once seen");
  assert.equal(rowNeedsYou(row({ signals: sig(["looping"], 100), seenAt: 200 }), open), null);
  assert.equal(signalWords({ kind: "asks-you", worker: false }), "Asks you something. ");
  assert.equal(signalTitle({ kind: "asks-you", worker: false }), "The last reply asks you something.");
  // Raw answers far past any threshold don't make a mark: the kinds are the server's word.
  const raw = { ...sig([]), stuck: { score: 2, confidence: 1 } };
  assert.equal(rowNeedsYou(row({ signals: raw }), open), null);
});

test("open alignment questions come first, carry the counts, and a visit never clears them", () => {
  const s = row({ align: align(3), signals: sig(["looping"], 100), workerSignals: { stuck: 1 } });
  assert.deepEqual(rowNeedsYou(s, open), { kind: "questions", worker: false, align: align(3), source: "code" });
  assert.deepEqual(rowNeedsYou({ ...s, seenAt: 500 }, open)?.kind, "questions", "a fact of the file, not news");
  assert.equal(rowNeedsYou(s, { selected: s.path, busy: false }), null, "never on the open session");
  assert.equal(rowNeedsYou(s, { selected: null, busy: true }), null, "never while this tab runs a turn there");
  assert.deepEqual(rowNeedsYou(row({ align: { openDocs: 1, openQuestions: 0, questionDocs: 0 } }), open), null, "open but asking nothing: no mark");
  const m = rowNeedsYou(s, open)!;
  assert.equal(signalWords(m), "3 open questions. ");
  assert.equal(signalTitle(m), "3 open questions in al_3 Autonomy");
  assert.equal(signalTitle({ kind: "questions", worker: false, align: align(1, 1) }), "1 open question in al_3 Autonomy");
  assert.equal(signalTitle({ kind: "questions", worker: false, align: align(4, 2) }), "4 open questions in 2 alignments");
  assert.equal(signalWords({ kind: "questions", worker: false, align: align(1) }), "1 open question. ");
});

test("hidden on the open session, while this tab runs a turn, and once seen after the turn", () => {
  const s = row({ signals: sig(["looping"], 100) });
  assert.equal(rowNeedsYou(s, { selected: s.path, busy: false }), null);
  assert.equal(rowNeedsYou(s, { selected: null, busy: true }), null);
  assert.equal(rowNeedsYou({ ...s, seenAt: 100 }, open), null);
  assert.notEqual(rowNeedsYou({ ...s, seenAt: 99 }, open), null, "seen before the turn: still shows");
  assert.notEqual(rowNeedsYou(s, { selected: "/s/other.jsonl", busy: false }), null);
});

test("subagent counts mark the parent row, below the session's own kind of the same urgency", () => {
  assert.deepEqual(rowNeedsYou(row({ workerSignals: { stuck: 1 } }), open), { kind: "looping", worker: true });
  assert.equal(rowNeedsYou(row({ workerSignals: { stuck: 0 } }), open), null);
  // At the same kind, the session's own wins over a worker's.
  assert.deepEqual(rowNeedsYou(row({ signals: sig(["looping"]), workerSignals: { stuck: 1 } }), open), { kind: "looping", worker: false, source: { provider: "jev" } });
  // Seen hides the session's own signal, not its workers' (the server sends those only while they apply).
  assert.deepEqual(rowNeedsYou(row({ signals: sig(["looping"], 5), seenAt: 9, workerSignals: { stuck: 1 } }), open), { kind: "looping", worker: true });
});

test("line 1 leads with ONE state mark: the turn error in the unread dot's place, else the dot", () => {
  assert.equal(rowLeadMark(row(), null), null);
  assert.equal(rowLeadMark(row({ unread: true }), null), "unread");
  assert.equal(rowLeadMark(row({ turnError: {} }), null), "error", "a never-stamped session has no unread, and still shows the error");
  assert.equal(rowLeadMark(row({ unread: true, turnError: { message: "overloaded" } }), null), "error", "the error wins the slot");
  assert.equal(rowLeadMark(row({ unread: true, turnError: {} }), "/s/a.jsonl"), null, "never on the open session");
  // The error is no needs-you kind: it never reaches the signal mark after it.
  assert.equal(rowNeedsYou(row({ turnError: {} }), open), null);
});

test("the turn-error tooltip says the fact, then pi's message when there is one", () => {
  assert.equal(turnErrorTitle({}), "The last turn stopped with an error.");
  assert.equal(turnErrorTitle({ message: "429 rate limited" }), "The last turn stopped with an error: 429 rate limited");
});

test("every kind has its own glyph, class and words", () => {
  assert.deepEqual([...SIGNAL_PRECEDENCE], ["questions", "asks-you", "team-stalled", "unverified", "looping"]);
  // Open questions show their count, no glyph: only the glyph kinds need distinct icons.
  const icons = SIGNAL_PRECEDENCE.filter((k) => k !== "questions").map((k) => SIGNAL_ICON[k]);
  const classes = SIGNAL_PRECEDENCE.map((k) => SIGNAL_CLASS[k]);
  const words = SIGNAL_PRECEDENCE.flatMap((k) => [signalWords({ kind: k, worker: false }), signalWords({ kind: k, worker: true })]);
  assert.equal(new Set(icons).size, icons.length);
  assert.equal(new Set(classes).size, SIGNAL_PRECEDENCE.length);
  // A worker only ever speaks for "looping"; open questions and asks are the session's own, whatever the flag.
  assert.equal(new Set(words).size, 6, "worker and session words differ except where one never applies");
  for (const w of words) assert.match(w, /\. $/, "hidden words end a sentence before the title");
});

test("search matches the user's own tags, never a topic (automatic tags are retired)", () => {
  const text = tagSearchText({ topic: "bugfix", user: ["release"] });
  assert.ok(text.includes("release"));
  assert.equal(text.includes("bug"), false);
  assert.equal(tagSearchText(undefined), "");
});


test("the feed: nothing applies before a full snapshot; then it is the whole truth for this host", () => {
  const listed = row({ signals: sig(["looping"]), tags: { topic: "docs" } });
  assert.equal(overlaid(listed, EMPTY_OVERLAY), listed, "no snapshot yet: the list's own fields");
  const full = applyMarks(EMPTY_OVERLAY, { full: true, sessions: [] });
  const bare = overlaid(listed, full);
  assert.equal(bare.signals, undefined, "a session the snapshot doesn't name has no marks");
  assert.equal(bare.tags, undefined);
  assert.equal(overlaid(listed, full, true), listed, "a peer's row keeps its list fields");
});

test("the feed: deltas set, clear with null, and leave absent fields alone", () => {
  let o = applyMarks(EMPTY_OVERLAY, { full: true, sessions: [{ id: "a", path: "/s/a.jsonl", signals: sig(["looping"]), tags: { topic: "docs" } }] });
  o = applyMarks(o, { sessions: [{ id: "a", path: "/s/a.jsonl", signals: null }] });
  const s = overlaid(row(), o);
  assert.equal(s.signals, undefined);
  assert.deepEqual(s.tags, { topic: "docs" });
  o = applyMarks(o, { sessions: [{ id: "a", path: "/s/a.jsonl", workerSignals: { stuck: 1 } }] });
  assert.deepEqual(overlaid(row(), o).workerSignals, { stuck: 1 });
  // The turn-error mark rides the same feed: it appears and clears without a list read.
  o = applyMarks(o, { sessions: [{ id: "a", path: "/s/a.jsonl", turnError: { message: "boom" } }] });
  assert.deepEqual(overlaid(row(), o).turnError, { message: "boom" });
  assert.equal(overlaid(row({ turnError: { message: "boom" } }), applyMarks(o, { sessions: [{ id: "a", path: "/s/a.jsonl", turnError: null }] })).turnError, undefined);
  assert.deepEqual(overlaid(row(), o).tags, { topic: "docs" });
  // A new full snapshot replaces everything the deltas built.
  o = applyMarks(o, { full: true, sessions: [] });
  assert.deepEqual(overlaid(row({ tags: { topic: "docs" } }), o).tags, undefined);
});

test("the feed keeps row identity: untouched rows are the same object, changed rows are new", () => {
  const a = row({ tags: { topic: "docs" } });
  const b = row({ id: "b", path: "/s/b.jsonl" });
  const o = applyMarks(EMPTY_OVERLAY, { full: true, sessions: [{ id: "a", path: a.path, tags: { topic: "docs" } }] });
  assert.equal(overlaid(a, o), a);
  assert.equal(overlaid(b, o), b);
  const o2 = applyMarks(o, { sessions: [{ id: "b", path: b.path, signals: sig(["looping"]) }] });
  const first = [a, b].map((s) => overlaid(s, o2));
  assert.equal(first[0], a);
  assert.notEqual(first[1], b);
  // Recomputed on a later, unrelated message: reuseUnchanged hands back the same objects.
  const o3 = applyMarks(o2, { sessions: [{ id: "c", path: "/s/c.jsonl", tags: { topic: "docs" } }] });
  const again = reuseUnchanged([a, b].map((s) => overlaid(s, o3)), first);
  assert.equal(again[1], first[1]);
});

/** A hand-cranked clock: timers fire only when the test advances time past them. */
function fakeTimers() {
  let t = 0;
  let seq = 0;
  const due = new Map<number, { at: number; fn: () => void }>();
  return {
    now: () => t,
    setTimeout: (fn: () => void, ms: number) => (due.set(++seq, { at: t + ms, fn }), seq),
    clearTimeout: (h: unknown) => void due.delete(h as number),
    advance(ms: number) {
      t += ms;
      for (const [h, d] of [...due].sort((a, b) => a[1].at - b[1].at)) if (d.at <= t) (due.delete(h), d.fn());
    },
    pending: () => due.size,
  };
}

test("list nudges: the first re-reads at once, a burst folds into one trailing read after the gap", () => {
  const clock = fakeTimers();
  let reads = 0;
  const n = createNudgeThrottle(() => reads++, 1000, clock);
  n.nudge();
  assert.equal(reads, 1, "an idle feed's nudge reads the list now");
  n.nudge();
  n.nudge();
  n.nudge();
  assert.equal(reads, 1, "nudges inside the gap wait");
  assert.equal(clock.pending(), 1, "and share one timer");
  clock.advance(999);
  assert.equal(reads, 1);
  clock.advance(1);
  assert.equal(reads, 2, "the burst ends in exactly one more read, so the last change is never missed");
  clock.advance(5000);
  assert.equal(reads, 2, "and nothing more without a new nudge");
  n.nudge();
  assert.equal(reads, 3, "after the gap a nudge reads at once again");
});

test("list nudges: cancel drops a waiting read (the sidebar going away)", () => {
  const clock = fakeTimers();
  let reads = 0;
  const n = createNudgeThrottle(() => reads++, 1000, clock);
  n.nudge();
  n.nudge();
  n.cancel();
  clock.advance(2000);
  assert.equal(reads, 1);
  n.nudge();
  assert.equal(reads, 2, "a cancelled throttle still works for the next nudge");
});

test("a team gone quiet: a quiet mark from the digest's decide item, after an ask and before looping", () => {
  const d = {
    items: [
      { id: "a", path: "/s/a.jsonl", title: "T", where: "~", tier: "decide", kind: "team-stalled", since: 1, href: "", kinds: [] },
      { id: "b", path: "/s/b.jsonl", title: "T", where: "~", tier: "decide", kind: "asks-you", since: 1, href: "", kinds: [] },
    ],
  } as unknown as Parameters<typeof stalledPaths>[0];
  assert.deepEqual([...stalledPaths(d)], ["/s/a.jsonl"]);
  assert.deepEqual([...stalledPaths(undefined)], []);
  assert.deepEqual(rowNeedsYou(row(), { ...open, stalled: true }), { kind: "team-stalled", worker: false, source: "code" });
  assert.equal(rowNeedsYou(row({ signals: sig(["asks-you", "looping"]) }), { ...open, stalled: true })?.kind, "asks-you");
  assert.equal(rowNeedsYou(row({ signals: sig(["looping"]) }), { ...open, stalled: true })?.kind, "team-stalled");
  assert.equal(rowNeedsYou(row(), { selected: "/s/a.jsonl", busy: false, stalled: true }), null, "never on the open session");
  assert.equal(signalWords({ kind: "team-stalled", worker: false }), "Waiting on a quiet team. ");
  assert.equal(signalTitle({ kind: "team-stalled", worker: false }), "Waiting on subagents that have gone quiet.");
  assert.equal(SIGNAL_ICON["team-stalled"], "clock");
  assert.match(SIGNAL_CLASS["team-stalled"], /session-signal-stalled/);
});

test("the mark's tooltip names its source: the provider that answered, or code", () => {
  const sig = (provider: SessionSignals["provider"], model?: string): SessionSignals => ({ at: 2, turnId: "t", provider, ...(model ? { model } : {}), kinds: ["asks-you"] });
  const row = (signals?: SessionSignals, align?: SessionSummary["align"]) => ({ path: "/p", signals, seenAt: undefined, workerSignals: undefined, align }) as never;
  const jev = rowNeedsYou(row(sig("jev", "jev-1.14.0")), { selected: null, busy: false })!;
  assert.equal(signalTooltip(jev), "The last reply asks you something. Guessed by Jev.");
  const model = rowNeedsYou(row(sig("pi", "zai/glm-5.3")), { selected: null, busy: false })!;
  assert.equal(signalTooltip(model), "The last reply asks you something. Guessed by glm-5.3.");
  const stalled = rowNeedsYou(row(), { selected: null, busy: false, stalled: true })!;
  assert.equal(signalTooltip(stalled), "Waiting on subagents that have gone quiet. From code.");
  assert.equal(providerName("claude-code"), "the configured model");
});

test("an unverified mark and an ask's kind: the words, the glyph, the sentence", () => {
  const row = (signals: SessionSignals) => ({ path: "/p", signals, seenAt: undefined, workerSignals: undefined, align: undefined }) as never;
  const unverified = rowNeedsYou(row({ at: 2, turnId: "t", provider: "jev", kinds: ["unverified"] }), { selected: null, busy: false })!;
  assert.equal(unverified.kind, "unverified");
  assert.equal(signalWords(unverified), "Done, not checked. ");
  assert.equal(SIGNAL_ICON.unverified, "check");
  assert.equal(signalTooltip(unverified), "The last reply says it's done, but names something it didn't run or check. Guessed by Jev.");
  const approval = rowNeedsYou(row({ at: 2, turnId: "t", provider: "jev", kinds: ["asks-you", "unverified"], card: { askKind: "approve-risky-action" } }), { selected: null, busy: false })!;
  assert.deepEqual([approval.kind, approval.askKind], ["asks-you", "approve-risky-action"], "an ask outranks unverified");
  assert.equal(signalTitle(approval), "The last reply waits on your approval.");
  assert.equal(askKindWord("needs-info"), "info");
  assert.equal(askKindWord("optional-offer"), null);
});

test("the sidebar row's lead needs-you kind skips open questions (the sigil counts them); the board's word doesn't", () => {
  // Open questions and an ask: the sigil says 1, the lead mark says the ask, the board still says decision.
  const s = row({ align: align(1), alignOpen: { questions: 1, alignments: 1 }, signals: sig(["asks-you"]) });
  assert.equal(s.alignOpen?.questions, 1, "the sigil's count");
  assert.equal(rowLeadNeedsYou(s, open)?.kind, "asks-you");
  assert.equal(rowLead(s, open)?.kind, "needs");
  assert.equal(rowNeedsYou(s, open)?.kind, "questions", "the board's mark keeps questions first");
  assert.equal(boardState(s, null, false).word, "Waiting on you: decision", "the Agents board's state word is unchanged");
  // Questions alone: no lead mark at all, where rowNeedsYou has one.
  const q = row({ align: align(2), alignOpen: { questions: 2, alignments: 1 } });
  assert.notEqual(rowNeedsYou(q, open), null);
  assert.equal(rowLeadNeedsYou(q, open), null);
  assert.equal(rowLead(q, open), null);
  // The same guards as rowNeedsYou: never on the open row, never while this tab runs a turn there.
  assert.equal(rowLeadNeedsYou(s, { selected: s.path, busy: false }), null);
  assert.equal(rowLeadNeedsYou(s, { selected: null, busy: true }), null);
  for (const kind of ["asks-you", "unverified", "looping"] as const) assert.equal(rowLeadNeedsYou(row({ signals: sig([kind]) }), open)?.kind, kind);
  assert.equal(rowLeadNeedsYou(row(), { ...open, stalled: true })?.kind, "team-stalled");
});

test("a row's ONE lead mark: failed > TUI > needs you > unread, each dropped in turn; replying and working are never one", () => {
  const live = { pid: 1, status: "idle" } as SessionSummary["live"];
  let s = row({ turnError: { message: "x" }, live, unread: true, signals: sig(["asks-you"]) });
  const at = (x: SessionSummary, o: { busy?: boolean; selected?: string | null } = {}) => rowLead(x, { selected: o.selected ?? null, busy: o.busy ?? false })?.kind ?? null;
  assert.equal(at(s, { busy: true }), "error");
  s = { ...s, turnError: undefined };
  assert.equal(at(s, { busy: true }), "tui");
  s = { ...s, live: null };
  assert.equal(at(s), "needs");
  // While this tab runs a turn there, a needs-you kind never shows: the unread dot does, if anything.
  assert.equal(at(s, { busy: true }), "unread");
  s = { ...s, signals: undefined };
  assert.equal(at(s), "unread");
  s = { ...s, unread: undefined };
  assert.equal(at(s), null);
  assert.equal(at(s, { busy: true }), null, "replying alone: no lead mark (the left column shows it)");
  // The open row: what it is doing still shows; what you'd learn by looking (failed, needs you, unread) doesn't.
  const both = row({ turnError: {}, unread: true, signals: sig(["asks-you"]) });
  assert.equal(at(both, { selected: both.path }), null);
  assert.equal(at({ ...both, live }, { selected: both.path }), "tui");
  assert.equal(at(both, { selected: both.path, busy: true }), null);
});

test("a row's left column: the dot while it replies, the number of subagents working, the dot over the number; one pulse", () => {
  assert.equal(rowActivity(false, 0), null, "idle: nothing drawn");
  assert.deepEqual(rowActivity(true, 0), { dot: true, count: null, pulse: "dot" });
  assert.deepEqual(rowActivity(false, 3), { dot: false, count: "3", pulse: "count" }, "the number alone pulses");
  assert.deepEqual(rowActivity(true, 2), { dot: true, count: "2", pulse: "dot" }, "both: only the dot pulses");
  // The figure fits the column: two digits, then capped.
  assert.equal(rowActivity(false, ROW_ACTIVITY_CAP)?.count, "99");
  assert.equal(rowActivity(false, ROW_ACTIVITY_CAP + 1)?.count, "99+");
  // Nothing that isn't a working subagent counts.
  assert.equal(rowActivity(false, -1), null);
  assert.equal(rowActivity(false, 0.5), null);
});
