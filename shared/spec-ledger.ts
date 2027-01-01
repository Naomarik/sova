// The record Sova's server keeps of one piece of work's review ("the ledger"): the shape of each line, what the
// review tool takes and answers, and what `standing` says of it. Types only. Local to this computer: nothing here is
// ever put in the repository, on a public share or in an answer to another computer, but for the finding ids a
// promise's record lists (`openFindings`).
//
// One file per piece of work, `<state root>/spec-work/<work>.jsonl`: a header, then one fact a line. The server is the
// only writer. A line's `seq` is its line in the file, the header being line 1, and the only order there is; `at` is to show, never to compare.

/** `wk_<uuid>`, made once with the draft (`work` in draft.json); `chat_<session id>`: a chat's reviews of the official promises. */
export type WorkId = string;
/** `find_<uuid>`, made by the server. The only id of this record that leaves the computer. */
export type FindingId = string;
/** What gets a review of its own: a promise ("§a.b/c"), an agreed line ("A3") or the whole ("journey"). */
export type Subject = string;
export const JOURNEY = "journey";

// ── Who calls ────────────────────────────────────────────────────────────────

/** Stamped by the server on a worker's own record before its process starts; never asked of the worker. */
export interface ReviewSeat {
  id: string;
  work: WorkId;
  /** The checkout under review: the canonical path of the folder that holds `.sova`. */
  root: string;
  draft: string;
  /** alone: a reviewer with no team, which may take any part. last: only the last part. coordinator: settles and hands on, reviews nothing. */
  duty: "alone" | "reviewer" | "last" | "coordinator";
  /** The seat it took over. */
  replaces?: string;
}
/** Who calls, from the server's own records. No argument of a call says any of this. */
export interface LedgerCaller {
  kind: "chat" | "worker";
  /** Its session id. */
  session: string;
  /** The chat it belongs to: its own session for a chat, its parent's for a worker. */
  chat: string;
  /** To show, as it was then: "Chat", a team role, or "Worker 2". */
  name: string;
  /** ag_NN. */
  worker?: string;
  /** Coordinator of a team that isn't a review team: it may record a promise nobody can take. */
  coordinator?: true;
  /** The sessions of the workers it took over from, newest first: what was given to them is its own. */
  took?: string[];
  seat?: ReviewSeat;
  /** The folders it may name in `root`, canonical: a chat's own and its tracked worktrees; a worker's own and its chat's. The first is the default. */
  roots: string[];
  /** The tool call, when the call came from one: to find its message. */
  call?: string;
}
/** As a line keeps it. */
export interface LineBy {
  role: "server" | "chat" | "worker";
  session?: string;
  chat?: string;
  name?: string;
  worker?: string;
  /** The seat's duty, when it had one. */
  duty?: ReviewSeat["duty"];
  call?: string;
}

// ── Pieces of a line ─────────────────────────────────────────────────────────

/** What a review was of. Two reviews of one subject are of the same version when `rev` and `files` are the same. */
export interface SubjectVersion {
  /** A promise: its id, words and record without `decisions`, `tests`, `openFindings`, `authority` and `evidence`. A line: its text. The journey: the plan's version and the seq of the counting review of every other subject. */
  rev: string;
  /** Promise only: a hash of its words alone, to say "words changed". */
  words?: string;
  /** Promise only: `files.fh` of the code read for it. Absent: it lists no code and none was named. */
  files?: string;
  /** The checkout's commit; null: not a Git folder. What couldn't-check speaks for. */
  commit: string | null;
  /** Set when the version can't be read: only couldn't-check may follow. */
  unreadable?: string;
}
/** stale: the promise's words are out of date. differs: what was built isn't what was agreed or promised, or the
 * promise's meaning moved unasked. choice: something left to the chat came out otherwise than the promise says. */
export type FindingKind = "stale" | "differs" | "choice";
export interface Finding {
  id: FindingId;
  kind: FindingKind;
  /** The agreed line it differs from. Rewording a promise never settles one with a line. */
  line?: string;
  /** On a line's or the journey's review: the promise it is about. Absent: no promise covers it. */
  about?: string;
  /** The other promise, where two contradict each other. */
  with?: string;
  /** The record whose `openFindings` lists it: the reviewed promise, else `about`, else the area's heading, which may have to
   * be added to the draft first (`noHeading`). Absent for a choice. */
  home?: string;
  /** Its home takes no decision (an area's heading, a section or a note): there a released accept settles it alone. */
  undecided?: true;
  agreed: string;
  built: string;
  why: string;
  cost?: string;
}
export type Verdict = "matches" | "differs" | "unchecked";
export interface Tried { how: "test" | "ran" | "read"; what: string }
/** One round of one difference. */
export interface FindingRound { find: FindingId; round: number }
export type ResultSaid = "met" | "partly" | "not-met" | "stopped";

/** How the review is divided. */
export interface PlanGroup {
  /** "g1": its own for good, never given to another. */
  g: string;
  promises: string[];
  lines: string[];
  weight: number;
  /** Groups with one area name are one area split between several reviewers. */
  area?: string;
  /** Flagged as too large for one reviewer, with why. */
  tooLarge?: string;
}
export interface PlanLine {
  kind: "plan";
  root: string;
  /** Hash of the promises, the agreed lines with their text, and the links between them: what "this division still covers the draft" compares. */
  version: string;
  /** Each agreed line that stands, with the hash of its text. */
  lines: Record<string, string>;
  /** Each `requires` between two changed promises: [the one that depends, the one it depends on]. "L3" is the third. */
  links: [string, string][];
  groups: PlanGroup[];
  /** What the last reviewer has beside the links that cross groups and the journey. */
  last: { lines: string[] };
  settled: boolean;
}
export interface SnapshotRow {
  id: string;
  title: string;
  change: "added" | "rewritten" | "removed" | "details" | "unknown";
  rev: string;
  words: string;
  /** The whole version with its baseline, as a landing's receipt names it. */
  pin?: string;
  /** Its words with their baseline (wordsPin). */
  wordsPin?: string;
  /** The ids of the decisions on its record: an accept is settled once its own was there. */
  decisions?: string[];
}
/** Which files sat beside the draft: what a step that happened goes by later. */
export interface SnapshotBeside { firstWording: boolean; division: boolean; reports: number; summary: boolean }

/** How a question about a difference, or its answer, moved.
 * asked: it was put to the user, or its question was reopened: an answer of the round is withdrawn by it, and one that
 * is settled begins its next round. given: answered. released: the user let it be acted on. replaced: `decision` gave
 * way to the answer given beside it. dropped: the question was dropped, and any answer with it. */
export type AnswerStep = "asked" | "given" | "released" | "replaced" | "dropped";
export type AnswerSource =
  /** `made`: the document's createdAt. A chat that went back to before a card can give its next one the same number. */
  | { from: "card"; session: string; card: string; made: string; rev: number; q: string }
  /** With cards off. asked: the reply that showed it (linked by a `reply` line). Otherwise the user's message. */
  | { from: "reply"; session: string; message?: string };
export interface AnswerItem extends FindingRound {
  step: AnswerStep;
  /** From `given` on. */
  choice?: "accept" | "change";
  /** The answer's decision id (`dec_…`): the one that has to stand on the record for an accept. */
  decision?: string;
  /** The answer as the user picked or said it, as the chat recorded it. */
  text?: string;
  /** dropped: why. */
  why?: string;
  /** asked, with cards off: the question as the chat put it to the user, in words that may be published. */
  ask?: string;
  source: AnswerSource;
}
/** What a review came to: the promises by their result, and how many differences are open. The rest only where so. */
export interface MarkCounts {
  matches: number;
  differs: number;
  unchecked: number;
  open: number;
  /** Differences of earlier work that are open and that the promises here still list: never among `open`. */
  earlier?: number;
  /** Every promise, every agreed line and the journey match, and nothing was ever different or is open from earlier work. */
  all?: true;
  /** A difference was there and is settled. */
  settled?: true;
  /** One that is open is only about wording that is out of date. */
  stale?: true;
  /** Choices left to the chat that came out otherwise than the promise says. */
  choices?: number;
  /** Agreed lines that couldn't be checked. */
  lines?: number;
  /** The journey as a whole couldn't be checked. */
  journey?: true;
}

// ── The lines ────────────────────────────────────────────────────────────────

export interface LedgerHeader { v: 1; work: WorkId; draft: string; at: string; made?: string }

export type LedgerFact =
  /** What the draft held: only the parts that changed since the last one. */
  | { kind: "snapshot"; root: string; list?: { hash: string; text: string }; rows?: SnapshotRow[]; beside?: SnapshotBeside }
  | PlanLine
  /** Work given to one reviewer. `why`: group, last, again (a second review) or look (whether one difference is one at all). */
  | { kind: "assign"; root: string; plan: number; to: string; seat: string; job: { why: "group" | "again"; g: string } | { why: "last" } | ({ why: "look" } & FindingRound); subjects: Subject[] }
  /** Taken back: unfinished begins under it can't be reported any more. What was reported stays. */
  | { kind: "release"; assign: number; why: "ended" | "handed-over" | "asked" }
  /** The chat said the fixes and rewording are in: these are to be reviewed again. */
  | { kind: "again"; root: string; subjects: Subject[] }
  /** The chat asked for another look at a difference it thinks is none. `subjects`: whose reviews name it, each to be given anew. */
  | ({ kind: "look"; root: string; subjects: Subject[] } & FindingRound)
  /** Once per set of files and contents. null: the file isn't there. */
  | { kind: "files"; fh: string; files: Record<string, string | null> }
  /** `saw`: the differences open on it then, each with its round and the fix it had by then (that fix's seq in the difference's own record). */
  | { kind: "begin"; root: string; subject: Subject; draft?: string; assign?: number; version: SubjectVersion; saw: (FindingRound & { fix?: number })[] }
  | {
      kind: "review"; begin: number; verdict: Verdict;
      /** The reviewer's summary; for unchecked, why it couldn't. */
      why?: string;
      tried: Tried[];
      found: Finding[];
      /** Still there: shown, or one from an agreed line that begin didn't show, which then had no fix in its round. With a fix in
       * that round: the round ends there and the next begins. */
      still: FindingRound[];
      /** Shown and found settled: that round ends. */
      settled: FindingRound[];
      /** Shown and never a difference, with why: that round ends, unless the user had answered it. */
      mistaken?: (FindingRound & { why: string })[];
      /** Whether its `still` and `settled` end rounds: it counted when it was made. Settled then, for good. */
      moves?: true;
      /** Journey only: the crossing links it checked. */
      links?: [string, string][];
    }
  /** One call of a builder; each item is one result. A `stopped` item is a question of its own, `<seq>.<index>`. */
  | { kind: "result"; root: string; items: ResultItem[] }
  /** A promise nobody can take. Its question's id is `<seq>.0`. */
  | { kind: "nobody"; root: string; promise: string; why: string }
  | { kind: "ask-end"; ask: string; how: "answered" | "withdrawn"; why?: string }
  | { kind: "intent"; root: string; promise: string; pin?: string; authored?: true; why: string }
  /** Which chat's card asks about this work now. */
  | { kind: "card"; session: string; card: string; made: string }
  | { kind: "answer"; items: AnswerItem[] }
  /** Who has the change. `to`: a session; a chat's own means the chat makes it. */
  | { kind: "sent"; items: (FindingRound & { to: string; name: string })[] }
  /** What another work's review, result or snapshot did to a difference of this one: that line is the fact, this one points
   * to it. accepted: the accepting decision is on a promise's record there. */
  | { kind: "from"; work: WorkId; line: number; root: string; fixed?: FindingRound[]; still?: FindingRound[]; settled?: FindingRound[]; accepted?: FindingRound[]; mistaken?: (FindingRound & { why: string })[] }
  /** Sova removed this worktree of the project at `main`, with the checkouts in it. One named by a later line is there again. */
  | { kind: "removed"; folder: string; main: string }
  | { kind: "open-written"; root: string; added: Record<string, FindingId[]>; removed: Record<string, FindingId[]> }
  | MarkLine
  | { kind: "unmark"; mark: string; why: "taken-back" | "new-commit" | "promise-changed" | "undone" }
  /** The message a mark or a reply's questions came with, once it was there. `of`: that line's seq. */
  | { kind: "reply"; of: number; session: string; entry: string }
  | LandedLine;

export interface ResultItem {
  /** Absent only for `stopped` on an agreed line no promise covers. */
  promise?: string;
  said: ResultSaid;
  /** Absent: the whole promise. Else which part. */
  part?: string;
  /** stopped only. */
  question?: string;
  /** stopped only, in place of question: the one it asked before, by its number. It is no new one. */
  asked?: string;
  /** stopped only: the agreed line, when it is about one. */
  line?: string;
  /** It is the fix of this difference, in this round. Only `met` makes it fixed. */
  fixes?: FindingRound;
}
/** One mark covers every listed draft of a worktree: one line in each one's record, under one id. Only a complete one counts. */
export interface MarkLine {
  kind: "mark";
  id: string;
  step: "prepared" | "complete";
  root: string;
  branch: string;
  commit: string;
  /** Every work it covers, this one included. */
  works: WorkId[];
  /** prepared only, one line for each folder it covers: that draft's folder, the plan's seq, the full pin of each promise, and Sova's own counts. */
  draft?: string;
  plan?: number;
  pins?: Record<string, string>;
  revs?: Record<string, string>;
  counts?: MarkCounts;
}
/** From the receipt of what landed: the merge queue's of a run, or the draft tool's where no queue serves. Nothing else certifies a promise. `run`: the run, or "land " and when the tool did it. */
export interface LandedLine {
  kind: "landed";
  root: string;
  run: string;
  target: string;
  commit: string;
  landedAt?: string;
  approvedAt?: string;
  pins: Record<string, string>;
  /** Each promise's list as it landed. */
  open: Record<string, FindingId[]>;
}
export type LedgerLine = LedgerFact & { seq: number; at: string; by: LineBy };
export type LineOf<K extends LedgerFact["kind"]> = Extract<LedgerLine, { kind: K }>;

// ── The review tool (`spec_review`) ──────────────────────────────────────────

/** Every op also takes `draft` and `root`. Left out: the only listed draft in the caller's folders; of
 * several, the only one that is this chat's (`ownDraft`). Else the call is refused and names them. `begin` and `intent` without `draft` are of the official promise.
 * A reviewer names neither (its seat does), nor does `report` (its version does). */
export type ReviewOp =
  // reading
  | { op: "status" }
  // the chat
  | { op: "plan" }
  | { op: "again" }
  | { op: "second_look"; difference: string }
  | { op: "write_open" }
  | { op: "sent"; differences: string[]; to: string }
  | { op: "shown"; questions: { difference: string; ask?: string }[] }
  | { op: "answer"; answers: { difference: string; choice: "accept" | "change"; text: string; released?: boolean }[]; message?: string }
  | { op: "question_answered"; question: string }
  // the chat or the review's coordinator
  | { op: "release"; reviewer: string }
  // the review's coordinator
  // `to`: a group ("g2"), "last" (agreed lines only) or a new name. What isn't named stays where the proposal has it.
  | { op: "settle"; move?: { ids: string[]; to: string }[]; tooLarge?: { group: string; why: string }[] }
  // a reviewer. The same assignment until it is done; `part` continues a long answer.
  | { op: "take"; part?: number }
  // anyone who may review
  | { op: "begin"; id: Subject; files?: string[] }
  | {
      op: "report"; version: string; result: Verdict; why?: string; tried: Tried[];
      found?: { kind: FindingKind; line?: string; about?: string; with?: string; agreed: string; built: string; why: string; cost?: string }[];
      still?: string[]; settled?: string[]; mistaken?: { difference: string; why: string }[];
      /** The journey: the crossing links it checked, as `take` numbered them ("L1"). */
      links?: string[];
    }
  // a builder, the chat for its own work, a building team's coordinator (nobody)
  | { op: "result"; results: { id: string; result: ResultSaid; part?: string; question?: string; line?: string; fixes?: string }[]; /** The same as it said before, meant anew. */ again?: boolean }
  | { op: "nobody"; id: string; why: string; again?: boolean }
  | { op: "withdraw"; question: string }
  | { op: "intent"; id: string; reason: string; authored?: boolean; again?: boolean };
export type ReviewOpName = ReviewOp["op"];
export type ReviewCall = ReviewOp & { root?: string; draft?: string };

// ── What `standing` says ─────────────────────────────────────────────────────

/** Whether the version there now was reviewed: the first that holds. */
export type ReviewState =
  | "code-unreadable" // a file read for its review can't be read now
  | "words" // the promise's words or record, the line's text, or what the journey was made on
  | "code"
  | "matches" | "differs" | "unchecked"
  | "never"; // no review that counts, or a couldn't-check of an earlier commit
/** How far a difference is, in the round it is in. */
export type FindingState =
  | "dropped" | "found" | "asked" | "still" | "waiting" | "to-change" | "changing" | "changed" | "accepted" // open
  | "settled-accepted" | "settled-changed" | "settled-before" | "settled-mistake"; // settled
export interface ReviewStanding {
  seq: number;
  /** The work whose record holds it, when it isn't this one. */
  work?: WorkId;
  at: string;
  by: LineBy;
  subject: Subject;
  /** Whether it counts for the done mark, or in work that needs no review, for the row. Only one that counts ends a round. */
  counts: boolean;
  verdict: Verdict;
  why?: string;
  tried: Tried[];
  version: SubjectVersion;
  found: FindingId[];
  still: FindingRound[];
  settled: FindingRound[];
  /** The journey's: the links between groups it checked. */
  links?: [string, string][];
}
export interface SubjectStanding {
  subject: Subject;
  kind: "promise" | "line" | "journey";
  state: ReviewState;
  /** state is a verdict, for the version there now. */
  current: boolean;
  /** It was reviewed once and has to be again: words, code, or a couldn't-check of an earlier commit. */
  outdated?: true;
  /** code, code-unreadable: which files. */
  files?: string[];
  /** Newest first, those that don't count included. */
  reviews: ReviewStanding[];
  /** state differs: everything that review found is settled since. A choice that stays keeps this absent. */
  settledSince?: true;
  /** Open differences kept on it or found on it; choices aside. */
  open: FindingId[];
  group?: string;
}
export interface RoundStanding {
  n: number;
  /** The review that found it, or after a settled one the question asked again. */
  began: { seq: number; at: string };
  /** It was put to the user. reply: with cards off, the message that showed it, once it is there. */
  asked?: { seq: number; at: string; source: AnswerSource; ask?: string; reply?: { session: string; entry: string } };
  dropped?: { seq: number; at: string; why?: string };
  answer?: { seq: number; at: string; choice: "accept" | "change"; text?: string; decision?: string; released: boolean; source: AnswerSource; releasedSeq?: number };
  sent?: { seq: number; at: string; to: string; name: string };
  /** work: the one it was mended in, when it isn't the one that found it. */
  fixed?: { seq: number; at: string; by: LineBy; work?: WorkId };
  /** The review that ended it. work: the one that review was made in, when it isn't the one that found it. */
  ended?: { seq: number; at: string; by: LineBy; work?: WorkId; settled: boolean; /** It never was a difference; `why` says so. */ mistaken?: true; why?: string };
}
export interface FindingStanding extends Finding {
  work: WorkId;
  subject: Subject;
  state: FindingState;
  open: boolean;
  /** open, or settled in another draft that hasn't landed: whether this draft's record has to list it. */
  listed: boolean;
  /** Later work settled it, and that hasn't landed: it stays settled only while that work's draft is there and carries it.
   * Never in the later work itself. */
  unlanded?: true;
  /** Its home is a heading the draft hasn't got yet. Until it is added the difference stands on no record. */
  noHeading?: true;
  /** Its question was dropped and it wasn't put to the user again since, whatever state it is in: it asks at once. */
  dropped?: true;
  round: number;
  rounds: RoundStanding[];
  at: string;
  by: LineBy;
}
export interface GroupStanding {
  g: string;
  /** Those the draft changes now: what landed and was refreshed since isn't among them. */
  promises: number;
  reviewed: number;
  area?: string;
  tooLarge?: string;
  /** Something in it has no result that stands, and nobody who is still there has it. */
  waits?: true;
  /** Everyone given any of it, the newest last. holds: it has work of it now. working: its turn is running; ended: it is no more. Both asked of the server, never read from the record. */
  reviewers: { session: string; name: string; holds: boolean; working: boolean; ended: boolean }[];
}
export interface QuestionStanding {
  id: string;
  kind: "stopped" | "nobody";
  promise?: string;
  line?: string;
  text: string;
  at: string;
  by: LineBy;
}
export interface ResultStanding extends ResultItem { seq: number; at: string; by: LineBy }
/** What the draft held, by the newest snapshots of it. */
export interface KeptDraft {
  list?: { hash: string; text: string; at: string };
  rows?: { rows: SnapshotRow[]; at: string };
  /** The most any snapshot says was there. */
  was: SnapshotBeside & { promises: boolean };
}
/** Everything, for one draft in one checkout. Reading writes nothing. */
export interface Standing {
  work: WorkId;
  root: string;
  draft: string;
  /** The last seq it was made from. */
  upto: number;
  /** It landed from here, and the done mark asks for nothing of it. */
  rests?: true;
  /** While it rests, what was reviewed and landed, in place of what is there now: that list, those promises and the results they
   * had then. Absent while it rests: that isn't on record, so nothing is counted. */
  landing?: { subjects: SubjectStanding[]; groups: GroupStanding[]; links: Standing["links"]; counts: Standing["counts"] };
  /** Whether the done mark asks for this work's review now. What is `missing` is said either way, and only then waited for. */
  needed: boolean;
  /** A newer Sova wrote in this record: there is more on it than is said here, and nothing can be written to it. */
  newer?: true;
  /** The newest division, and whether it covers what the draft has now. */
  plan?: PlanLine & { seq: number; covers: boolean };
  /** What landed from here and the draft, refreshed since, no longer changes, as it landed. None of `subjects`: it is given to nobody again. */
  still?: { row: SnapshotRow; standing: SubjectStanding }[];
  groups: GroupStanding[];
  /** Promises in the draft's order, then agreed lines, then the journey. Before a plan: the promises that have anything on record. */
  subjects: SubjectStanding[];
  /** The crossing links, and how many of them stand checked. */
  links: { of: [string, string][]; checked: number };
  /** This work's, then an earlier work's that its promises still list. */
  findings: FindingStanding[];
  /** For each worker and promise, what its newest call that named the promise said of it: more than one item only when that call gave several parts. */
  results: ResultStanding[];
  /** Asked and neither answered nor withdrawn. */
  questions: QuestionStanding[];
  /** The reasons given for a change, oldest first. pin: the version it was given for. */
  reasons: { promise: string; pin?: string; authored?: true; why: string; seq: number; at: string; by: LineBy }[];
  /** The open ones of earlier work that its promises still list, with those nobody here has a record of, on their areas' headings too. */
  earlier: FindingId[];
  counts: MarkCounts & { done: number; of: number; again: number };
  /** Every subject once had a result that counts: the step stays ticked. */
  completed?: { seq: number; at: string; counts: MarkCounts };
  /** The newest complete mark the chat didn't take back. `ended`: it was made, and no longer counts for the branch as it is. */
  mark?: MarkLine & { seq: number; at: string; by: LineBy; reply?: { session: string; entry: string }; ended?: "new-commit" | "promise-changed" };
  /** When the chat took its newest mark back; never beside `mark`. A chat's own word of a mark that isn't newer counts for nothing. */
  markTaken?: { at: string };
  /** Oldest first. */
  landed: (LandedLine & { seq: number })[];
  /** What the done mark still waits for, but for the lists on the records: [] when nothing. */
  missing: { subject?: Subject; why: string }[];
}
/** A work a session's tab may show. */
export interface WorkRef {
  work: WorkId;
  root: string;
  draft: string;
  made?: string;
  /** This chat, or only a worker of it, has something on record here. Absent: listed for its folder alone, so it may be another chat's. */
  wrote?: "chat" | "worker";
  /** Its header reads and the rest doesn't. */
  unread?: LedgerUnread;
}
/** A chat's own reviews of official promises, in one checkout: no draft, no division, no mark. */
export interface OfficialStanding { root: string; upto: number; subjects: SubjectStanding[]; findings: FindingStanding[] }
/** The record can't be used: said, never guessed around. newer: a newer Sova wrote in it. It is read all the same
 * (`Standing.newer`), so this comes only where something was to be written. */
export interface LedgerUnread { read: "damaged" | "unreadable" | "newer"; why: string }
