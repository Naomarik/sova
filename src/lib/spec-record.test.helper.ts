// What the Spec tab's tests draw from: rows, works, differences and a review, as the server sends them from a work's record.
import type { SessionSpecGroup, SessionSpecRow, SessionSpecView, SpecDifferenceEntry, SpecDifferenceList, SpecDifferenceState, SpecDifferenceText, SpecDraftStatus, SpecMark, SpecReviewProgress, SpecSignOff, SpecWork } from "../../shared/session-spec";

export const DRAFT = "alerts", PLACE = { target: "main", commit: "9c41e07" };
let made = 0;
/** One promise the draft changes. `check` is an old field a server still sends for a while: nothing here reads it. */
export const row = (over: Partial<SpecDraftStatus> = {}, key = `r${++made}`): SessionSpecRow => ({ key, id: `§pantry.alerts/${key}`, title: `Promise ${key}`,
  drafts: [{ draft: DRAFT, change: "added", status: "pending", landing: "unknown", check: "never", review: "never", ...over }] });
export const rows = (n: number, over: Partial<SpecDraftStatus> = {}) => Array.from({ length: n }, () => row(over));
export const landed = { landing: "landed" } as const, matches = { review: "matches" } as const;

const NOT_PUT: readonly SpecDifferenceState[] = ["found", "dropped", "elsewhere", "settled-before"];
export const difference = (n: number, state: SpecDifferenceState = "asked", over: Partial<SpecDifferenceEntry> = {}): SpecDifferenceEntry =>
  ({ key: `d${n}`, q: `q${n}`, id: `§pantry.alerts/d${n}`, state, round: 1, ...(!NOT_PUT.includes(state) && { put: true as const }), ...over });
/** On a card. */
export const card = (...list: SpecDifferenceEntry[]): SpecDifferenceList => ({ cards: [{ card: "al_2", phase: "open", jump: { rowId: "card" } }], list, jump: { rowId: "card" } });
/** With alignment cards off: in the chat's reply. */
export const reply = (...list: SpecDifferenceEntry[]): SpecDifferenceList => ({ cards: [], list: list.map(({ q: _, ...d }) => d), jump: { rowId: "said" } });
export const words = (key: string, over: Partial<SpecDifferenceText> = {}): SpecDifferenceText => ({ key, topic: `Topic ${key}`, agreed: "One alert an hour.", built: "One alert a day.", why: "The phone groups them.", rounds: [{ n: 1 }], ...over });

/** Under review: 8 of 12 done, for 6 promises, 5 agreed lines and the journey. */
export const progress = (over: Partial<SpecReviewProgress> = {}): SpecReviewProgress => ({ state: "running", begun: true, done: 8, of: 12, promises: { matches: 4, differs: 1, unchecked: 0 }, again: 0,
  lines: { done: 3, of: 5, open: [] }, journey: { state: "never" }, ...over });
export const reviewed = (matches: number, differs = 0, unchecked = 0): SpecReviewProgress => progress({ state: "done", done: 12, promises: { matches, differs, unchecked }, lines: { done: 5, of: 5, open: [] }, journey: { state: "matches", key: "journey" } });
export const owed = progress({ state: "owed", begun: undefined, done: 0, promises: { matches: 0, differs: 0, unchecked: 0 }, lines: { done: 0, of: 5, open: [] } });
export const signOff = (over: Partial<SpecSignOff> = {}): SpecSignOff => ({ key: "s1", at: "2026-12-30T14:00:00Z", reviewer: "Reviewer 1", as: "team", verdict: "matches", words: "now", tried: [{ how: "read", what: "src/alerts.ts" }], found: [], ...over });

export const work = (over: Partial<SpecWork> = {}): SpecWork => ({ key: "w1", draft: DRAFT, source: "files", agreed: { state: "ok", lines: 7, replaced: 1, at: "2026-12-30T10:00:00Z" },
  firstWording: { state: "none" }, division: { state: "none" }, reports: [], check: { state: "none" }, ...over });
export const mark = (note?: string): SpecMark => ({ commit: "3f2a9c1", at: "2026-12-30T15:00:00Z", ...(note && { note }) });
export const group = (list: SessionSpecRow[], over: Partial<SessionSpecGroup> = {}): SessionSpecGroup => ({ projectKey: "p", project: "Pantry", key: "g", worktree: "pantry-alerts", branch: "feat/alerts", rows: list, ...over });
export const view = (groups: SessionSpecGroup[], over: Partial<Extract<SessionSpecView, { read: "ok" }>> = {}): Extract<SessionSpecView, { read: "ok" }> => ({ read: "ok", spec: "on", align: "on", needs: [], groups, gaps: [], ...over });
