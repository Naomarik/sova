// Local-only, read in place. Keys are opaque; never paths, session IDs or tool call IDs.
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
export interface SpecDraftStatus {
  draft?: string; // absent for an official promise review
  change?: SpecChange;
  status: 'pending' | 'conflict' | 'current' | 'unavailable';
  landing: 'landed' | 'unknown' | 'unreadable'; // landed: the queue's own proof for this version
  check: SpecCheck;
  outcome?: SpecOutcome; // only while check is current
  updating?: boolean;
  workers?: string[]; // who changed it, else who reviewed it: Worker or Worker N, in recorded order; the chat isn't listed
}
export interface SpecDraft extends SpecDraftStatus {
  before?: string;
  after?: string;
  reason?: string;
}
export interface SpecActivity {
  actor: string;
  at?: string; // ISO UTC
  draft?: string;
  kind: SpecRead | 'change' | 'review' | 'intent' | 'updating';
  frame?: boolean;
  wording?: string; // only what was delivered
  outcome?: SpecOutcome;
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
export interface SessionSpecGroup {
  projectKey: string;
  project: string;
  key: string;
  worktree: string; // the folder's name, never presented as a branch
  branch?: string; // checked out there now; once the folder is gone, the one this chat recorded
  detached?: true; // no branch is checked out
  gone?: true; // the worktree's folder was removed
  rows: SessionSpecRow[]; // recorded order
}
/** A row of this chat's transcript, for jumpToTarget (src/lib/jump.ts). */
export interface SpecJump { rowId: string }
/** Something only the user can settle: one item per open question, or per promise and worktree. */
export interface SpecNeed {
  key: string;
  kind: 'stale' | 'disagreement' | 'question'; // a question wins; see `review`
  id: string; // the promise
  title?: string;
  row?: string; // absent when the question's promise has no single row here
  group?: string; // with `row`
  review?: 'stale' | 'disagreement'; // question only: the same promise's review also asks for a decision
  card?: string; // question only: al_1
  question?: string; // question only: q3. Never its wording
  worker?: string; // Worker or Worker N, when a worker filed the review
  jump?: SpecJump; // a worker's review: its finish message here. Absent: no such place in this chat
}
export interface SpecLookupWarning {
  actor: string; // Chat, Worker or Worker N; never an id or a user-supplied name
  kind: 'mixed' | 'unconfirmed' | 'lookup-failed' | 'edit-failed';
  count: number;
}
type NotRead = { read: 'not-read'; why: string };
/** GET /api/sessions/spec?path=… */
export type SessionSpecView = {
  read: 'ok';
  spec: 'on' | 'off' | 'unknown'; // unknown: the chat's record doesn't say; never shown as off
  needs: SpecNeed[];
  groups: SessionSpecGroup[];
  gaps: string[];
  warnings?: SpecLookupWarning[];
} | NotRead;
/** Same endpoint with &detail=<row.key> */
export type SessionSpecDetail = { read: 'ok'; events: SpecActivity[]; drafts: SpecDraft[] } | NotRead;
