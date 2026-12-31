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
}
/** The chat's own done mark, newest on its active branch and not taken back. */
export interface SpecMark {
  commit: string; // 7 characters
  at?: string;
  line?: string; // the line given with it, as written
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
  spec: 'on' | 'off' | 'unknown'; // unknown: the chat's record doesn't say; never shown as off
  // These three only with a work or a card of differences.
  align?: 'on' | 'off' | 'unknown'; // as `spec`
  endReview?: 'on' | 'off'; // the setting now, not when the work was done
  workers?: number; // worker records this chat links, running or not
  needs: SpecNeed[];
  groups: SessionSpecGroup[];
  cards?: SpecDifferences[]; // cards of differences whose block can't be told: shown at the top only
  gaps: string[];
  warnings?: SpecLookupWarning[];
} | NotRead;
/** Same endpoint with &detail=<row.key> */
export type SessionSpecDetail = { read: 'ok'; events: SpecActivity[]; drafts: SpecDraft[] } | NotRead;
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
export type SpecPartName = 'agreed' | 'division' | 'check' | 'report' | 'differences';
/** Same endpoint with &part=<SpecPartName>&work=<SpecWork.key>[&report=<SpecReport.key>] */
export type SpecPart =
  | { read: 'ok'; part: 'agreed'; blocks: SpecAgreedBlock[]; cut?: true }
  | { read: 'ok'; part: 'division' | 'check' | 'report'; text: string; at?: string }
  | { read: 'ok'; part: 'differences'; title: string; summary: string; questions: SpecDifferenceWords[] }
  | NotRead;
