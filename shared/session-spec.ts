// Local-only, read in place. Keys are opaque; never paths, session IDs or tool call IDs. A tool call ID is in a SpecJump alone.
// The server sends facts. Words, a row's state, order and counts are derived once, in src/lib/session-spec.ts.

export type SpecChange = 'added' | 'removed' | 'rewritten' | 'details' | 'reverted' | 'unknown';
export type SpecOutcome = 'unchanged' | 'updated' | 'stale' | 'disagreement';
export type SpecRead = 'read' | 'partial' | 'match' | 'failed' | 'missing' | 'unreadable' | 'no-spec';
/** How the newest review stands against today's files. */
export type SpecCheck =
  | 'never' // nothing reviewed it
  | 'current' // it matches the promise and the implementation; `outcome` says what it found
  | 'words' // the promise's wording differs from what was reviewed, whether or not code moved too
  | 'code' // the same promise, but a reviewed file changed or was deleted
  | 'unreadable' // a reviewed code file can't be read, so nobody can say whether it changed
  | 'unknown'; // only the promise's record changed, what changed isn't on record, or the promise can't be compared (status unavailable; then never unreadable)
/** A promise's wording against its first wording, as the draft tool's `reworded` compares them. */
export type SpecFirst = 'same' | 'reworded' | 'added' | 'removed' | 'unknown';
/** What a worker's reports say of a promise. `yes`: a plain yes under its heading; `said`: anything else. Never a check. */
export type SpecMet = 'yes' | 'said';
export interface SpecDraftStatus {
  draft?: string; // absent for an official promise review
  change?: SpecChange; // with an agreed list: as the draft itself has it, on the chat's record or not
  status: 'pending' | 'conflict' | 'current' | 'unavailable';
  landing: 'landed' | 'unknown' | 'unreadable'; // landed: the queue's own proof for this version
  check: SpecCheck;
  outcome?: SpecOutcome; // only while check is current
  // Only with outcome disagreement or stale: it asks for no decision, for what it found is an optional difference (the
  // promise's words carry the fixed sentence, or for a disagreement a live question on this draft's card names it), or a
  // disagreement can still become one (End review on, this draft not marked done)
  optional?: true;
  updating?: boolean;
  workers?: string[]; // who changed it, else who reviewed it, in recorded order: Worker or Worker N, with an agreed list the name on the chat's record; the chat isn't listed
  // Only for a draft with an agreed list. Its difference, if any, is the SpecWork's question that names this row.
  first?: SpecFirst; // only when the first wording is saved
  reports?: { report: string; name: string; met: SpecMet }[]; // those the division's line names first, in its order. report: SpecReport.key. Absent: no report covers it
  who?: string; // the division's line for it, as written, cut at 200 characters with …
  nobody?: true; // that line says nobody has it
  // From the work's record; each takes the place of what is named beside its type below
  review?: SpecReviewState;
  settled?: true; // review differs: everything it found is settled since
  open?: SpecOpen;
  results?: SpecResultSaid[]; // those the division's line names first
}
export interface SpecDraft extends SpecDraftStatus {
  before?: string;
  after?: string;
  firstWords?: string; // its words when the first wording was saved; '' when it didn't exist then. Absent: not saved, or not known
  reason?: string;
}
export interface SpecActivity {
  actor: string; // as SpecDraftStatus.workers, or Chat. To show, never to compare: names aren't unique across promises
  at?: string; // ISO UTC
  draft?: string;
  kind: SpecRead | 'change' | 'review' | 'intent' | 'updating';
  frame?: boolean;
  wording?: string; // only what was delivered
  outcome?: SpecOutcome;
  optional?: true; // a review with outcome disagreement or stale, current or not: it asks for no decision, by what it was about when it was made (SpecDraftStatus.optional)
  verdict?: 'matches' | 'differs' | 'unchecked'; // a review
  older?: SpecOutcome; // a review from before the record: its own outcome, instead of `verdict`
  counts?: false; // a review that doesn't count for the done mark
  reason?: string;
  change?: SpecChange;
}
export interface SessionSpecRow {
  key: string;
  id: string;
  title?: string;
  projectId?: string; // linkable only when present
  read?: SpecRead;
  drafts: SpecDraftStatus[]; // recorded order
}
/** Why something on record can't be shown. Never cut silently: a file over 256 KB is `tooLong`. */
export interface SpecUnread { why: string; tooLong?: true }
type Unreadable = { state: 'unreadable' } & SpecUnread;
/** `none` is never said on screen; `not-kept` went with the draft, and only when the chat kept that it was there. */
export type SpecBeside = { state: 'present'; at?: string } | { state: 'none' | 'not-kept' } | Unreadable;
export type SpecAgreed =
  | { state: 'none' }
  | Unreadable
  | { state: 'ok'; lines: number; replaced: number; at?: string; cut?: true }; // lines: those that stand. cut: the kept copy stopped at 64 KB
export interface SpecReport {
  key: string;
  name: string; // whose it is: its first line, else the file's name
  promises: string[]; // the § ids it has a heading for; none: it is in another form, or empty
  empty?: true; // nothing in it but its title, or nothing at all
  blank?: true; // nothing at all, not even its title: with `empty`
  at?: string;
  unreadable?: SpecUnread;
}
export interface SpecDifference {
  q: string; // q3
  id?: string; // the promise it names
  row?: string; // that promise's row in this group, when it has one
  state: 'open' | 'answered' | 'dropped';
  at?: string; // when it was answered or dropped
  on?: true; // answered: the answer is on the promise's record
  unsettled?: true; // the promise's words carry "It was agreed that …; this is not settled yet." It may stand beside a `fix`, never one that `matches`
  // How far the change its current answer asks for got, as the chat recorded it on the card. Absent: nothing recorded for this answer.
  fix?: {
    step: 'sent' | 'fixed' | 'matches' | 'differs';
    at: string; // when that step was recorded
    fixedAt?: string;
    worker?: string; // only when it is exactly one linked worker's name
    checker?: string; // the same
    report?: 'after' | 'before'; // the check's report was last written at or after fixedAt, or before it. Absent: not known, never said as before
    over?: true; // differs, and a live question asked after that names the same promise: this one no longer counts
  };
}
/** A card of differences: counts and states. Its words are the `differences` part. */
export interface SpecDifferences {
  card: string; // al_4
  work?: string; // SpecWork.key. Only in `cards`, on an older card of a draft whose block shows a newer one; absent where its block can't be told
  phase: 'open' | 'implementing' | 'done' | 'dropped'; // done and dropped take no more answers
  questions: SpecDifference[];
  earlier?: true; // first made before this work's draft was: an earlier draft's card, taken over with its folder, so it says nothing of a check of this one. Only on a work's `differences`; absent where either time isn't known
  jump?: SpecJump;
  notApplied?: number; // answered with no `fix`, and the promise still carries the fixed sentence. Not settled: these, the open ones, and each `fix` that isn't `matches` or `over`
  sinceMark?: true; // the card, or a promise it names, moved on after the done mark: the mark's line and count no longer stand. Absent with no mark
}
/** What any copy the chat saved of this very draft says was there, whatever is there now: a step that happened stays
 * ticked by it, and its section says the same. Each only where one says so. No count and no sentence of the block goes by it. */
export interface SpecWas {
  promises?: true; // it changed a promise
  firstWording?: true;
  division?: true;
  reports?: number; // the most there were
  check?: true;
  checkAt?: string; // the newest time a copy has for the check's report
}
/** An earlier draft of the same folder and name, whose block a later one took over: its steps and its list, nothing else.
 * It asks for nothing and counts nowhere. */
export interface SpecEarlier {
  key: string; // for &part=agreed&work=<key>, and nothing else
  keptAt?: string;
  agreed: Extract<SpecAgreed, { state: 'ok' }>;
  promises?: number; // how many it changed, those not kept included. Absent: its copy doesn't say
  was: SpecWas;
  mark?: SpecMark; // the newest done mark from while this draft was the one there, unless taken back
  landed?: SpecWork['landed']; // its first landing, before the next draft of the name was made
  made?: string;
  differing?: SpecDifferenceList;
  review?: SpecReviewProgress;
  steps?: SpecOptionalSteps;
}
/** One draft of one worktree, with an agreed list, or with a card of differences whose list was never saved. */
export interface SpecWork {
  key: string;
  draft: string;
  source: 'files' | 'kept'; // kept: the draft is gone, this is what the chat's own record holds
  keptAt?: string; // when the chat's copy of the list was saved, where `agreed` is that copy: source kept, and files whose agreed.md is gone or blank
  agreed: SpecAgreed;
  was?: SpecWas; // absent: the chat saved no copy of this draft. Present, even empty: its list was kept too
  earlier?: SpecEarlier[]; // oldest first; absent with none
  firstWording: SpecBeside; // present: saved, and it can be compared
  firstUnread?: SpecUnread; // a file the comparison needs can't be read: its promises have no `first`
  division: SpecBeside;
  reports: SpecReport[];
  reportsNotKept?: number; // how many there were
  reportsUnread?: SpecUnread; // their folder, or those past the first 50
  check: SpecBeside | { state: 'empty'; at?: string };
  owed?: true; // a check: End review and Spec on, list and first wording there, no check on record, not marked done
  promisesUnread?: SpecUnread; // a file of the draft's spec can't be read: promises in it may be missing from the rows, so never say "all"
  promisesNotKept?: number; // source kept: how many changed promises past the first 500 the copy left out. Never "all" either
  differences?: SpecDifferences;
  // Align off: the chat's reply that has the differences. Its first after this draft's first done mark whose line has a
  // count; before such a mark, its first after the report's last write
  reply?: SpecJump;
  made?: string; // when the draft was made, when known
  earlierMark?: true; // the group's `mark` is from before this draft was made, so an earlier draft's: this one isn't marked done by it
  // The FIRST landing of this draft on record, whatever happened since: the first whose receipt names it, else the first
  // that names no draft, from `made` on. approvedAt: when the user approved that landing. The group's `landing` is the newest of the worktree
  landed?: { target?: string; commit?: string; at?: string; approvedAt?: string };
  // From the work's record
  differing?: SpecDifferenceList; // in place of `differences`
  review?: SpecReviewProgress;
  steps?: SpecOptionalSteps;
  results?: SpecResultCount;
  team?: SpecTeamLine[];
}
/** The chat's own done mark, newest on its active branch and not taken back. */
export interface SpecMark {
  commit: string; // 7 characters
  at?: string;
  line?: string; // the line given with it, as written
  note?: string; // the chat's own line, as written, in place of `line` and `left`: no count is read from it
  left?: number; // the count in a line that is exactly "checked; N differences not settled"
  jump?: SpecJump;
}
export interface SessionSpecGroup {
  projectKey: string;
  project: string;
  key: string;
  worktree: string; // the folder's name, never presented as a branch
  branch?: string; // checked out there now; once the folder is gone, the one this chat recorded
  detached?: true; // no branch is checked out
  gone?: true; // the worktree's folder was removed
  rows: SessionSpecRow[]; // recorded order, then those only the draft names, in its files' order. May be empty when there are works
  works?: SpecWork[]; // absent: no work here has an agreed list, and the block reads as it did before there were any
  mark?: SpecMark;
  // The newest landing the queue's history has for this chat in this worktree, only with an agreed list. It says where and
  // when, never that everything here has landed: newer work may stand on the branch. commit: 7 characters
  landing?: { target: string; commit: string; at?: string };
  landingUnread?: true; // the queue's history can't be read, so whether anything landed isn't known; only with an agreed list
}
/** A row of this chat's transcript, for jumpToTarget (src/lib/jump.ts). callId: the tool call it draws, for a card or a
 * review: a turn that has just ended knows its rows by their call, until they are read again with their ids. */
export interface SpecJump { rowId: string; callId?: string }
/** Something only the user can settle: one item per open question, or per promise and worktree. */
export interface SpecNeed {
  key: string;
  // A question wins; see `review`. A question on a card of differences is never here.
  // stopped: a worker waits for an answer. waiting: the agreed list's Needs you. nobody: no worker can take a promise.
  kind: 'stale' | 'disagreement' | 'question' | 'stopped' | 'waiting' | 'nobody';
  id?: string; // the promise. Absent: waiting, and a worker stopped on an agreed line
  title?: string;
  line?: string; // stopped only: the agreed line, A3, when it isn't a promise
  name?: string; // shown in place of `worker`: the team role that asked, or the name the chat's record gives a worker that stopped, or whose review has no `jump`
  text?: string; // waiting: the list's Needs you; nobody: the division's line. As written, cut at 300 characters with …
  work?: string; // SpecWork.key: waiting and nobody, and stopped when it is known
  row?: string; // absent when the question's promise has no single row here
  group?: string; // with `row`
  review?: 'stale' | 'disagreement'; // question only: the same promise's review also asks for a decision
  both?: true; // stale only: another difference on the promise says that what was built differs
  dropped?: true; // stale and disagreement: the chat dropped the question about it
  card?: string; // question only: al_1
  question?: string; // question only: q3. Never its wording
  worker?: string; // Worker or Worker N, when a worker filed the review or stopped
  jump?: SpecJump; // a worker's review: its finish message here. Absent: no such place in this chat; waiting and nobody never have one
}
export interface SpecLookupWarning {
  actor: string; // Chat, Worker or Worker N; never an id or a user-supplied name
  kind: 'mixed' | 'unconfirmed' | 'lookup-failed' | 'edit-failed';
  count: number;
}
type NotRead = { read: 'not-read' } & SpecUnread;
/** GET /api/sessions/spec?path=… */
export type SessionSpecView = {
  read: 'ok';
  revision?: string; // what it was made from: the records' last lines and the cards' revisions. A part with another one belongs to another moment: read again, never join them
  spec: 'on' | 'off' | 'unknown'; // unknown: the chat's record doesn't say; never shown as off
  // These three only with a work or a card of differences.
  align?: 'on' | 'off' | 'unknown'; // as `spec`
  endReview?: 'on' | 'off'; // the setting now, not when the work was done
  workers?: number; // worker records this chat links, running or not
  needs: SpecNeed[];
  groups: SessionSpecGroup[];
  cards?: SpecDifferences[]; // cards of differences whose block can't be told: shown at the top only
  loose?: SpecDifferenceList[]; // in place of `cards`
  gaps: string[];
  warnings?: SpecLookupWarning[];
} | NotRead;
/** Same endpoint with &detail=<row.key> */
export type SessionSpecDetail = { read: 'ok'; revision?: string; events: SpecActivity[]; drafts: SpecDraft[];
  reviews?: SpecSignOff[]; differences?: SpecDifferenceWhole[] } | NotRead; // the differences are those `reviews` names
/** An agreed list, whole and in the file's order. Text is as written, but for absolute paths and session ids. */
export type SpecAgreedBlock =
  // A header line: the lines below it are that chat's, until the next. `text`: what the line says beyond its fixed sentence
  | { kind: 'chat'; here: boolean; text?: string }
  // `jump`: the reply it cites, in this chat's transcript, found once
  | { kind: 'line'; id: string; said?: 'said' | 'accepted'; text: string; replaced: boolean; jump?: SpecJump }
  // `body`: `text` without the opening words that the small head says ("Left to us", "Needs you")
  | { kind: 'left' | 'needs'; text: string; body: string }
  | { kind: 'added' | 'text'; text: string };
export interface SpecDifferenceWords {
  q: string;
  topic: string;
  ask: string;
  context?: string;
  options: { label: string; tradeoff: string }[];
  recommended?: { choice: string; why: string };
  answer?: { text: string; option?: string; at?: string }; // option: the one picked, when one was
  dropped?: string; // why
}
export type SpecPartName = 'agreed' | 'division' | 'check' | 'report' | 'differences' | 'differing' | 'review' | 'summary';
/** Same endpoint with &part=<SpecPartName>&work=<SpecWork.key>[&report=<SpecReport.key>][&subject=<a key SpecReviewProgress gave>] */
export type SpecPart =
  | { read: 'ok'; part: 'agreed'; revision?: string; blocks: SpecAgreedBlock[]; cut?: true }
  | { read: 'ok'; part: 'division' | 'check' | 'report'; revision?: string; text: string; at?: string }
  | { read: 'ok'; part: 'differences'; revision?: string; title: string; summary: string; questions: SpecDifferenceWords[] }
  | SpecDifferingPart | SpecReviewPart | SpecSummaryPart
  | NotRead;

// ── From the work's record ───────────────────────────────────────────────────
// What the tab reads once the record (shared/spec-ledger.ts) is the source. Each replaces what is named in its comment;
// the types above go as their readers and their page move over.

/** Whether the version there now was reviewed, landing aside. Replaces `check`, `outcome` and `optional`. */
export type SpecReviewState =
  | 'review-unreadable' // the record, or an older review, can't be read
  | 'code-unreadable'
  | 'words' // reviewed once; the promise differs now
  | 'code' // reviewed once; only its code differs now
  | 'matches' | 'differs' | 'unchecked' // current
  | 'never'; // none yet, or out of date and the cause can't be told
/** How far one difference is: the same keys for a row, an entry and a count. Replaces SpecDifference.state and its fix. */
export type SpecDifferenceState =
  | 'dropped' // its question was dropped and no review settled it: it asks at once
  | 'found' // not put to the user
  | 'asked' // put to the user, no answer
  | 'left' // the same, and this work has landed
  | 'still' // reviewed again after a fix, and it still differs: its question is open for the new round
  | 'waiting' // answered, not released
  | 'to-change' // a change was asked for and nobody has it
  | 'changing' | 'changed' // given to someone; fixed, not reviewed again
  | 'accepted' // and released, not on the promise's record yet
  | 'elsewhere' // the promise lists it and nothing here has a record of it
  | 'settled-accepted' | 'settled-changed' | 'settled-before' // before: fixed before the user was asked
  | 'not-known'; // an older card's answer: whether it was applied isn't on record. Never counted as open
/** Every open state, the one that has got least far first. */
export const SPEC_LEAST_FAR = ['dropped', 'found', 'asked', 'left', 'still', 'waiting', 'to-change', 'changing', 'changed', 'accepted', 'elsewhere'] as const satisfies readonly SpecDifferenceState[];

/** SpecDraftStatus.open: the second fact. Absent: nothing is open on it. */
export interface SpecOpen {
  n: number;
  asks?: true; // one of them asks for a decision
  far: SpecDifferenceState; // the one that has got least far
  round?: number; // that one's, from the second on
  worker?: string; // that one's, while it is being changed
}
/** SpecDraftStatus.results: a builder's own word. Replaces a report's `met`. */
export interface SpecResultSaid {
  name: string;
  said: 'met' | 'partly' | 'not-met' | 'stopped';
  part?: string; // only for a part of the promise, and then which
  on?: string; // stopped: the agreed line or the promise
}
/** One review, as an opened row or an agreed line lists it: newest first. */
export interface SpecSignOff {
  key: string;
  at?: string;
  reviewer?: string; // absent: it can't be told
  as: 'team' | 'reviewer' | 'chat' | 'worker';
  verdict: 'matches' | 'differs' | 'unchecked';
  words?: 'now' | 'earlier'; // which wording it read. Absent: not recorded
  tried?: { how: 'test' | 'ran' | 'read'; what: string }[]; // absent: not recorded
  why?: string;
  counts?: false; // it doesn't count for the done mark
  older?: SpecOutcome; // from before the record: its own outcome
  found: string[]; // SpecDifferenceText.key, new and found again
}
/** One difference, in the view: states and places only. */
export interface SpecDifferenceEntry {
  key: string; // opaque, the same for as long as the difference is known
  q?: string; // its question on the card
  id?: string; // the promise, or the area's heading
  line?: string; // the agreed line
  row?: string;
  state: SpecDifferenceState;
  round: number; // from 1
  put?: true; // it was put to the user and its question wasn't dropped
  older?: true; // a question from before differences had an identity: never counted as open
  worker?: string; // who has the change, or fixed it
}
/** Replaces SpecDifferences. */
export interface SpecDifferenceList {
  cards: { card: string; phase: 'open' | 'implementing' | 'done' | 'dropped'; jump?: SpecJump }[]; // oldest first; [] with cards off
  work?: string;
  list: SpecDifferenceEntry[]; // the cards' order, then those not on one; those fixed before the user was asked last
  jump?: SpecJump; // the newest card, or with cards off the reply that showed them
}
/** One difference in words: the `differences` part, an opened row, an agreed line. Replaces SpecDifferenceWords. */
export interface SpecDifferenceText {
  key: string;
  topic?: string; // its question's. Absent without one
  choice?: true; // left to the chat, and it came out otherwise: never open, never asks, in its review alone
  agreed?: string;
  built?: string;
  why?: string;
  cost?: string;
  question?: { ask: string; context?: string; options: { label: string; tradeoff: string }[] };
  dropped?: string; // why; '' when none is on record
  jump?: SpecJump;
  rounds: {
    n: number;
    answer?: { text: string; option?: string; at?: string; choice?: 'accept' | 'change'; released?: boolean; from: 'card' | 'reply' };
    fixed?: { at: string; worker?: string };
    reviewed?: { at: string; reviewer?: string; settled: boolean; found?: string };
  }[]; // oldest first, at least one
}
/** An opened row's and an agreed line's: they stand where the view may have no entry for them. */
export type SpecDifferenceWhole = SpecDifferenceEntry & SpecDifferenceText;
/** &part=differing: every difference of a work in words. Replaces the `differences` part. */
export interface SpecDifferingPart { read: 'ok'; part: 'differing'; revision?: string; differences: SpecDifferenceText[] }
/** &part=review&work=…&subject=<a key of `lines.open` or `journey`> */
export interface SpecReviewPart { read: 'ok'; part: 'review'; revision?: string; reviews: SpecSignOff[]; differences: SpecDifferenceWhole[] }
/** &part=summary: what the review's coordinator wrote. Nothing is read from it. */
export interface SpecSummaryPart { read: 'ok'; part: 'summary'; revision?: string; text: string; at?: string }
type SpecReviewer = { name: string; state: 'running' | 'ended' };
/** SpecWork.review: the end check. Replaces `check` and `owed`. Absent: this work needs none and has none. */
export interface SpecReviewProgress {
  state: 'owed' | 'running' | 'done' | 'older' | 'unreadable'; // as it stands now, so it can go back. older: a report from before the record, and nothing else
  begun?: true; // owed: something is on record
  done: number; // promises, agreed lines and the journey: the bar, the step and the sentence
  of: number;
  promises: { matches: number; differs: number; unchecked: number }; // current ones; the mark's three counts
  again: number; // of `of`: reviewed once, out of date now
  groups?: { n: number; promises: number; reviewed: number; reviewers: SpecReviewer[]; area?: string; tooLarge?: string }[]; // absent: one reviewer. n: its own for good, so one that goes leaves a gap
  reviewer?: SpecReviewer;
  lines: { done: number; of: number; open: { line: string; key: string; state: 'differs' | 'unchecked' | 'never' | 'again' }[] };
  links?: { done: number; of: number };
  journey: { state: 'matches' | 'differs' | 'unchecked' | 'never' | 'again'; key?: string };
  summary?: true; // the coordinator wrote one: &part=summary
  report?: SpecBeside; // older only
  unread?: SpecUnread;
  at?: string; // the last result's
}
/** SpecWork.steps: ticked or not. */
export interface SpecOptionalSteps {
  differences: boolean;
  fixes?: boolean; // absent: that step isn't there
  first: boolean; // both stand in front of Landed
}
/** SpecWork.team: one for each worker that reported or recorded a result. */
export interface SpecTeamLine {
  name: string;
  report?: string; // SpecReport.key
  promises: number;
  met?: number; // promises it recorded as met as a whole. Absent: it recorded no result
}
/** SpecWork.results: of the changed promises. */
export interface SpecResultCount { whole: number; any: number; of: number }
