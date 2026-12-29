// The Spec tab's words, a row's state, the order, the counts and the paging (§app.subagents-pane/spec-tab; its copy is
// §design.copy-deck/spec-tab). The server sends facts only. Pure: no Solid, no DOM.
import type { SessionWorktreeInfo } from "../../shared/protocol";
import type { SessionSpecDetail, SessionSpecGroup, SessionSpecRow, SpecActivity, SpecChange, SpecDraft, SpecDraftStatus, SpecNeed, SpecOutcome, SpecRead } from "../../shared/session-spec";
import { type QueueRow, queueRow } from "./merge-queue";
import { withoutHeading } from "./spec-prose";

export const SPEC_ROWS = 25;
export const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export const readLabel: Record<SpecRead, string> = {
  read: "Read", partial: "Partial", match: "Match", failed: "Failed", missing: "Missing result", unreadable: "Unreadable", "no-spec": "No spec",
};
const outcomeLabel: Record<SpecOutcome, string> = {
  unchanged: "No wording change needed", updated: "Reviewed update", stale: "Stale wording, decision needed", disagreement: "Implementation differs, decision needed",
};
export const asksDecision = (o: SpecOutcome | undefined) => o === "stale" || o === "disagreement";

export interface ChangeChip { key: SpecChange | "review"; label: string; tone?: "success" | "info" }
/** New, Changed and Removed each look different; the rest are quiet. */
const CHANGES: Record<ChangeChip["key"], Omit<ChangeChip, "key">> = {
  added: { label: "New", tone: "success" }, rewritten: { label: "Changed", tone: "info" }, removed: { label: "Removed" },
  details: { label: "Details only" }, reverted: { label: "Reverted" }, unknown: { label: "Change unknown" }, review: { label: "Review" },
};
/** None while the first edit still runs: what it changes isn't known yet. */
export function changeChip(d: SpecDraftStatus): ChangeChip | undefined {
  const key = d.change ?? (d.updating ? undefined : "review");
  return key && { key, ...CHANGES[key] };
}

/* ---- A row's state ---- */

export type StateKey = "decision" | "never" | "words" | "code" | "unreadable" | "unavailable" | "unknown" | "checked" | "landed" | "none";
export interface RowState { key: StateKey; label: string; tone: "warn" | "ok" | "muted" | "plain"; note?: string }
const STATES: Record<StateKey, Pick<RowState, "label" | "tone">> = {
  decision: { label: "Decision needed", tone: "warn" },
  never: { label: "Needs checking", tone: "plain" },
  unknown: { label: "Needs checking", tone: "plain" },
  words: { label: "Words changed since its check", tone: "plain" },
  code: { label: "Code changed since its check", tone: "plain" },
  unreadable: { label: "Couldn't read its code", tone: "plain" },
  unavailable: { label: "Draft unavailable", tone: "plain" },
  checked: { label: "Checked", tone: "ok" },
  landed: { label: "Landed", tone: "ok" },
  // Put back as it was: nothing to check, and nothing to call finished.
  none: { label: "", tone: "muted" },
};

/** How the check stands, landing aside: what an opened row still says of a landed draft. */
function checkKey(d: SpecDraftStatus): StateKey {
  if (d.check === "current") return asksDecision(d.outcome) ? "decision" : d.status === "unavailable" ? "unknown" : "checked";
  if (d.check === "unreadable" && d.status === "unavailable") return d.draft ? "unavailable" : "unknown";
  return d.check;
}
export function stateKey(d: SpecDraftStatus): StateKey {
  const check = checkKey(d);
  if (check === "decision") return check;
  if (d.landing === "landed") return "landed";
  if (d.draft && d.status === "unavailable") return "unavailable";
  return d.change === "reverted" && check === "never" ? "none" : check;
}
const stateNote = (d: SpecDraftStatus): string | undefined =>
  d.updating ? "Updating" : d.landing === "landed" ? undefined : d.status === "conflict" ? "Draft conflict" : d.draft && d.status === "current" ? "Already current" : undefined;
export const draftState = (d: SpecDraftStatus): RowState => {
  const key = stateKey(d);
  return { key, ...STATES[key], note: stateNote(d) };
};
/** Decision needed, then conflicts, then whatever needs checking, then Checked, then Landed. */
function urgency(d: SpecDraftStatus): number {
  const key = stateKey(d);
  if (key === "decision") return 0;
  if (key === "landed") return 4;
  if (d.status === "conflict") return 1;
  return key === "checked" ? 3 : key === "none" ? 5 : 2;
}
/** The draft the closed row speaks for: the one that needs most. */
export const leadDraft = (row: Pick<SessionSpecRow, "drafts">): SpecDraftStatus | undefined =>
  row.drafts.reduce<SpecDraftStatus | undefined>((best, d) => (!best || urgency(d) < urgency(best) ? d : best), undefined);

export const workersOf = (row: Pick<SessionSpecRow, "drafts">): string[] => [...new Set(row.drafts.flatMap(d => d.workers ?? []))];
export const byLine = (workers: readonly string[]) => (workers.length ? `By ${workers.join(", ")}` : "");
export const rowTitle = (row: { title?: string }) => row.title || "Title unavailable";

/** The state in words, for "Also in" and for a reader that hears the row. */
export function rowWords(row: SessionSpecRow): string {
  const lead = leadDraft(row);
  if (!lead) return row.read ? readLabel[row.read] : "";
  const state = draftState(lead);
  return [state.label, state.note].filter(Boolean).join(", ") || changeChip(lead)?.label || "";
}
export function rowName(row: SessionSpecRow): string {
  const chips = [...new Set(row.drafts.map(d => changeChip(d)?.label))];
  return [rowTitle(row), row.id, ...chips, rowWords(row), byLine(workersOf(row))].filter((w, i, all) => w && all.indexOf(w) === i).join(", ");
}

/* ---- A block of work ---- */

const COUNTED: readonly (SpecChange | undefined)[] = ["added", "rewritten", "removed", "details", "unknown"];
const isChanged = (row: SessionSpecRow) => row.drafts.some(d => COUNTED.includes(d.change));

/** Where the block's promises stand, from counts alone. "All" is never said while something in it wasn't read. */
export function blockSentence(rows: readonly SessionSpecRow[]): string {
  const work = rows.filter(r => r.drafts.length);
  const stands = (r: SessionSpecRow) => stateKey(leadDraft(r)!);
  const tally = (list: readonly SessionSpecRow[], ...keys: StateKey[]) => list.filter(r => keys.includes(stands(r))).length;
  const unread = tally(work, "unreadable", "unavailable");
  const whole = !unread && !work.some(r => r.drafts.some(d => d.landing === "unreadable"));
  const changed = work.filter(isChanged);
  const n = changed.length, landed = tally(changed, "landed"), checked = tally(changed, "checked"), others = n - landed;
  const out: string[] = [];
  if (!n) {
    const reviewed = tally(work, "checked", "landed");
    // Only put back, never reviewed: there is no check to be out of date.
    const unreviewed = work.every(r => r.drafts.every(d => d.check === "never"));
    out.push(reviewed ? `No wording changed. ${count(reviewed, "promise")} checked.` : unreviewed ? "No wording changed." : "No wording changed, and no check is current.");
  } else if (n === 1) {
    out.push(landed ? "1 promise changed and landed." : checked ? "1 promise changed and checked." : "1 promise changed, not checked yet.");
  } else if (!landed) {
    out.push(`${n} promises changed, ${!checked ? "none checked yet" : checked === n && whole ? "all checked" : `${checked} checked`}.`);
  } else if (!others) {
    out.push(whole ? `All ${n} promises landed.` : `${n} of ${n} promises landed.`);
  } else {
    out.push(`${landed} of ${n} promises landed.`);
    if (others === 1) out.push(checked ? "The other is checked." : "The other isn't checked yet.");
    else out.push(!checked ? `None of the other ${others} are checked.` : checked === others && whole ? `The other ${others} are checked.` : `${checked} of the other ${others} ${checked === 1 ? "is" : "are"} checked.`);
  }
  const decide = tally(work, "decision");
  if (decide) out.push(`${decide} ${decide === 1 ? "needs" : "need"} a decision.`);
  if (unread) out.push(`${unread} couldn't be read.`);
  return out.join(" ");
}

/** The branch's name. With none to give it says why; a folder whose branch can't be known is called a folder, and a root
    the chat had no business in keeps the server's words for it. */
export function placeOf(g: Pick<SessionSpecGroup, "branch" | "detached" | "gone" | "worktree">): { icon: "branch" | "folder" | "info"; name: string } {
  if (g.gone) return { icon: "branch", name: [g.branch, "Worktree removed"].filter(Boolean).join(" · ") };
  if (g.branch || g.detached) return { icon: "branch", name: g.branch ?? "No branch" };
  return g.worktree === "Source unavailable" ? { icon: "info", name: g.worktree } : { icon: "folder", name: `Folder ${g.worktree}` };
}
export const branchName = (g: Parameters<typeof placeOf>[0]): string => placeOf(g).name;

/** The word the chat's own row for this worktree has (§chat.worktrees/readiness), from the rows the pane holds. No one
    row, or one nobody has read yet: no chip. Nor one that only says Removed on a block that says so itself. */
export function workChip(g: Pick<SessionSpecGroup, "branch" | "worktree" | "gone">, trees: readonly SessionWorktreeInfo[]): Pick<QueueRow, "key" | "label" | "tone" | "live"> | undefined {
  const mine = trees.filter(t => g.branch && t.branch === g.branch && t.path.split("/").at(-1) === g.worktree);
  const row = mine.length === 1 ? queueRow(mine[0]!) : undefined;
  return row && row.key !== "no-reading" && !(g.gone && row.key === "removed") ? row : undefined;
}

/* ---- The page ---- */

export interface SpecBlock { group: SessionSpecGroup; rows: SessionSpecRow[] }
export interface ReadRow { group: SessionSpecGroup; row: SessionSpecRow }
export interface SpecPage {
  projects: { key: string; name: string; blocks: string[] }[];
  blocks: Map<string, SpecBlock>;
  rows: Map<string, ReadRow>;
  reads: string[];
  matches: string[];
  /** The same promise in another worktree of the same project. */
  elsewhere(key: string): ReadRow[];
}
export function specPage(groups: readonly SessionSpecGroup[]): SpecPage {
  const projects = new Map<string, SpecPage["projects"][number]>();
  const blocks = new Map<string, SpecBlock>();
  const rows = new Map<string, ReadRow>();
  const reads: string[] = [], matches: string[] = [];
  for (const group of groups) {
    const work: SessionSpecRow[] = [];
    for (const row of group.rows) {
      rows.set(row.key, { group, row });
      if (row.drafts.length) work.push(row);
      else (row.read === "match" ? matches : reads).push(row.key);
    }
    if (!work.length) continue;
    // Array sort keeps recorded order within one rank.
    blocks.set(group.key, { group, rows: work.sort((a, b) => urgency(leadDraft(a)!) - urgency(leadDraft(b)!)) });
    const project = projects.get(group.projectKey) ?? { key: group.projectKey, name: group.project, blocks: [] };
    project.blocks.push(group.key);
    projects.set(group.projectKey, project);
  }
  return { projects: [...projects.values()], blocks, rows, reads, matches,
    elsewhere(key) {
      const mine = rows.get(key);
      return mine ? [...rows.values()].filter(r => r.row.id === mine.row.id && r.group.projectKey === mine.group.projectKey && r.group.key !== mine.group.key) : [];
    } };
}

export type FilterKey = "all" | "decision" | "added" | "rewritten" | "removed";
export interface SpecFilter { key: FilterKey; label: string; count: number }
const FILTERS: readonly [FilterKey, string][] = [["all", "All"], ["decision", "Decision needed"], ["added", "New"], ["rewritten", "Changed"], ["removed", "Removed"]];
const passes = (row: SessionSpecRow, filter: FilterKey) =>
  filter === "all" || (filter === "decision" ? stateKey(leadDraft(row)!) === "decision" : row.drafts.some(d => d.change === filter));

/** One block's rows as chosen: a filter that isn't offered any more reads as All. */
export function pageRows(rows: readonly SessionSpecRow[], chosen: FilterKey, limit: number) {
  const filters: SpecFilter[] = rows.length > SPEC_ROWS
    ? FILTERS.map(([key, label]) => ({ key, label, count: rows.filter(r => passes(r, key)).length })).filter(f => f.count) : [];
  const filter: FilterKey = filters.some(f => f.key === chosen) ? chosen : "all";
  const matching = rows.filter(r => passes(r, filter));
  const shown = matching.slice(0, limit);
  return { filters, filter, shown, next: Math.min(SPEC_ROWS, matching.length - shown.length) };
}

/* ---- Needs you ---- */

export const needTitle = (n: SpecNeed) => n.title || n.id;
export const needLine = (n: SpecNeed): string => ({
  stale: "The promise's words were already out of date.",
  disagreement: "What was built differs from the promise.",
  question: "A question in the chat is waiting for your answer",
})[n.kind];
export const needPlace = (n: SpecNeed): string => (n.kind === "question" ? [n.card, n.question].filter(Boolean).join(" · ") : "");

/* ---- An opened row ---- */

/** What an opened row says of one draft: its check, its draft, its landing. A row's only draft leaves out what the
    row's head says already; several each say all of theirs. */
export function draftFacts(d: SpecDraftStatus, only = false): string[] {
  const head = only ? draftState(d) : undefined;
  const check = checkKey(d);
  const draft = d.draft && { pending: "Draft · pending", conflict: "Draft conflict", current: "Already current", unavailable: "Draft unavailable" }[d.status];
  const checked = d.change === "reverted" && check === "never" ? "" : STATES[check].label;
  const landing = d.draft && { landed: "Landed", unknown: "No landing on record", unreadable: "Landing history not read" }[d.landing];
  return [checked, draft, landing].filter((w): w is string => !!w && w !== head?.label && w !== head?.note);
}

export interface HistoryLine { event: SpecActivity; label: string; mark: "check" | "warn" | "none"; reason?: string; wording?: string; missing?: true }
const squash = (s: string) => s.replace(/\s+/g, " ").trim();
function eventLabel(e: SpecActivity): string {
  switch (e.kind) {
    case "review": return e.outcome ? outcomeLabel[e.outcome] : "Review";
    case "change": return CHANGES[e.change ?? "unknown"].label;
    case "intent": return "Reason";
    case "updating": return "Updating";
    case "read": case "partial": return `${readLabel[e.kind]} · ${e.frame ? "in the frame" : "requested"}`;
    case "match": return "Search match · title only";
    default: return readLabel[e.kind];
  }
}
/** What happened, in recorded order, each text once: not what the wording and Why above already show, nor a passage an
    earlier line gave. Only a review that still stands has a tick; one that asks for a decision always has the warning. */
export function history(detail: Extract<SessionSpecDetail, { read: "ok" }>, row: Pick<SessionSpecRow, "id" | "title">): HistoryLine[] {
  const plain = (text: string) => squash(withoutHeading(text, row.id, [row.title]));
  const seen = detail.drafts.flatMap((d: SpecDraft) => [d.before, d.after, d.reason]).flatMap(t => (t ? [plain(t)] : []));
  const fresh = (text: string | undefined) => {
    if (!text) return;
    const body = plain(text);
    if (seen.some(s => s === body || (body.length > 40 && s.includes(body)))) return;
    seen.push(body);
    return text;
  };
  const newest = new Map<string | undefined, SpecActivity>();
  for (const e of detail.events) if (e.kind === "review") newest.set(e.draft, e);
  return detail.events.flatMap((event): HistoryLine[] => {
    const reason = fresh(event.reason), wording = fresh(event.wording);
    // A stated reason is its own words: with those already above, the line would say nothing.
    if (event.kind === "intent" && !reason) return [];
    const stands = newest.get(event.draft) === event && detail.drafts.some(d => d.draft === event.draft && d.check === "current");
    const mark = event.kind !== "review" ? "none" : asksDecision(event.outcome) ? "warn" : stands ? "check" : "none";
    return [{ event, label: eventLabel(event), mark, reason, wording, ...((event.kind === "read" || event.kind === "partial") && !event.wording && { missing: true as const }) }];
  });
}
