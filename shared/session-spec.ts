// Local-only, read in place. Keys are opaque; never paths, session IDs or tool call IDs.
export type SpecChange = 'added' | 'removed' | 'rewritten' | 'details' | 'reverted' | 'unknown';
export type SpecOutcome = 'unchanged' | 'updated' | 'stale' | 'disagreement';
export type SpecRead = 'read' | 'partial' | 'match' | 'failed' | 'missing' | 'unreadable' | 'no-spec';
export interface SpecDraftStatus {
  draft?: string; // absent for an official promise review
  change?: SpecChange;
  status: 'pending' | 'conflict' | 'current' | 'unavailable';
  landing: 'landed' | 'unknown' | 'unreadable';
  checked: boolean;
  outcome?: SpecOutcome; // only for a current review
  updating?: boolean;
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
  drafts: SpecDraftStatus[];
}
export interface SessionSpecGroup {
  projectKey: string;
  project: string;
  key: string;
  worktree: string;
  rows: SessionSpecRow[];
}
export interface SpecLookupWarning {
  actor: string; // Chat, Worker or Worker N; never an id or a user-supplied name
  kind: 'mixed' | 'unconfirmed' | 'lookup-failed' | 'edit-failed';
  count: number;
}
type NotRead = { read: 'not-read'; why: string };
/** GET /api/sessions/spec?path=… */
export type SessionSpecView = { read: 'ok'; groups: SessionSpecGroup[]; gaps: string[]; warnings?: SpecLookupWarning[] } | NotRead;
/** Same endpoint with &detail=<row.key> */
export type SessionSpecDetail = { read: 'ok'; events: SpecActivity[]; drafts: SpecDraft[] } | NotRead;
