// The Spec tab's words, a row's state, the order, the counts and the paging (§app.subagents-pane/spec-tab; its copy is
// §design.copy-deck/spec-tab). The server sends facts only. Pure: no Solid, no DOM.
import type { SessionWorktreeInfo } from "../../shared/protocol";
import type { SessionSpecDetail, SessionSpecGroup, SessionSpecRow, SpecActivity, SpecChange, SpecDifference, SpecDraft, SpecDraftStatus, SpecNeed, SpecOutcome, SpecRead, SpecWork } from "../../shared/session-spec";
import { type QueueRow, queueRow } from "./merge-queue";
import { titleText, withoutHeading } from "./spec-prose";

export const SPEC_ROWS = 25;
export const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export const readLabel: Record<SpecRead, string> = {
  read: "Read", partial: "Partial", match: "Match", failed: "Failed", missing: "Missing result", unreadable: "Unreadable", "no-spec": "No spec",
};
const outcomeLabel: Record<SpecOutcome, string> = {
  unchanged: "No wording change needed", updated: "Reviewed update", stale: "Stale wording, decision needed", disagreement: "Implementation differs, decision needed",
};
/** A review that found the promise and what was built apart. */
const foundApart = (o: SpecOutcome | undefined) => o === "stale" || o === "disagreement";
/** Whether that leaves something only the user can settle. What the server says is an optional difference doesn't: the
    row's own difference line says what differs. */
const asksDecision = ({ outcome, optional }: Pick<SpecDraftStatus, "outcome" | "optional">) => foundApart(outcome) && !optional;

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
  if (d.check === "current") return asksDecision(d) ? "decision" : d.status === "unavailable" ? "unknown" : "checked";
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
/** How far a difference has got, the least far first. A change under way comes before one settled as it was built.
    `said`: the chat says it was checked again, and the check's report is known to be older than the fix. */
const DIFFER = ["open", "unapplied", "differs", "sent", "fixed", "said", "answered", "matches"] as const;
export type DifferKey = (typeof DIFFER)[number];
/** The card's own record of a change wins over what the promise still says: it keeps that until the change matches. */
export function differKey({ state, fix, unsettled }: SpecDifference): DifferKey {
  if (state === "open") return "open";
  if (fix) return fix.step === "matches" && fix.report === "before" ? "said" : fix.step;
  return unsettled ? "unapplied" : "answered";
}
/** How a row differs from what was agreed, by draft: from the questions of that draft's card of differences. */
export type RowDiffers = ReadonlyMap<string, DifferKey>;
/** Decision needed, nobody can take it, a conflict, a difference not answered, one answered, whatever needs checking,
    Checked, Landed. */
function urgency(d: SpecDraftStatus, differs?: RowDiffers): number {
  const key = stateKey(d), landed = key === "landed", difference = differs?.get(d.draft ?? "");
  if (key === "decision") return 0;
  if (d.nobody && !landed) return 1;
  if (d.status === "conflict" && !landed) return 2;
  if (difference) return difference === "open" ? 3 : 4;
  return landed ? 7 : key === "checked" ? 6 : key === "none" ? 8 : 5;
}
/** The draft the closed row speaks for: the one that needs most. */
export const leadDraft = (row: Pick<SessionSpecRow, "drafts">, differs?: RowDiffers): SpecDraftStatus | undefined =>
  row.drafts.reduce<SpecDraftStatus | undefined>((best, d) => (!best || urgency(d, differs) < urgency(best, differs) ? d : best), undefined);

export const workersOf = (row: Pick<SessionSpecRow, "drafts">): string[] => [...new Set(row.drafts.flatMap(d => d.workers ?? []))];
export const byLine = (workers: readonly string[]) => (workers.length ? `By ${workers.join(", ")}` : "");
export const rowTitle = (row: { title?: string }) => row.title || "Title unavailable";

/** The state in words, for "Also in" and for a reader that hears the row. */
export function rowWords(row: SessionSpecRow, differs?: RowDiffers): string {
  const lead = leadDraft(row, differs);
  if (!lead) return row.read ? readLabel[row.read] : "";
  const state = draftState(lead);
  return [state.label, state.note].filter(Boolean).join(", ") || changeChip(lead)?.label || "";
}
export function rowName(row: SessionSpecRow, differs?: RowDiffers, facts: readonly string[] = []): string {
  const chips = [...new Set(row.drafts.map(d => changeChip(d)?.label))];
  return [titleText(rowTitle(row)), row.id, ...chips, rowWords(row, differs), byLine(workersOf(row)), ...facts].filter((w, i, all) => w && all.indexOf(w) === i).join(", ");
}

/* ---- A block of work ---- */

const COUNTED: readonly (SpecChange | undefined)[] = ["added", "rewritten", "removed", "details", "unknown"];
export const isChanged = (row: SessionSpecRow) => row.drafts.some(d => COUNTED.includes(d.change));

const tally = (list: readonly SessionSpecRow[], ...keys: StateKey[]) => list.filter(r => keys.includes(stateKey(leadDraft(r)!))).length;
/** Some promises its draft changes may not be among the rows: "all" is never said of them. */
export const rowsMissing = (works: readonly SpecWork[] | undefined): boolean => !!works?.some(w => w.promisesUnread || w.promisesNotKept);
/** `whole`: everything in the block could be read, its landing history included. */
function standing(rows: readonly SessionSpecRow[]) {
  const work = rows.filter(r => r.drafts.length), changed = work.filter(isChanged);
  const unread = tally(work, "unreadable", "unavailable");
  return { work, changed, unread, whole: !unread && !work.some(r => r.drafts.some(d => d.landing === "unreadable")), landed: tally(changed, "landed") };
}
/** Every changed promise here has landed, and nothing here was left unread. */
export function allLanded(rows: readonly SessionSpecRow[]): boolean {
  const { changed, landed, whole } = standing(rows);
  return whole && !!landed && landed === changed.length;
}
/** Where the block's promises stand, from counts alone. "All" is never said while something in it wasn't read. */
export function blockSentence(rows: readonly SessionSpecRow[], works?: readonly SpecWork[], landingUnread?: boolean): string {
  const { work, changed, unread, landed, ...read } = standing(rows), whole = read.whole && !landingUnread && !rowsMissing(works);
  const n = changed.length, checked = tally(changed, "checked"), others = n - landed;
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

/** The chat's own row for this worktree, when exactly one is. */
export function treeOf(g: Pick<SessionSpecGroup, "branch" | "worktree">, trees: readonly SessionWorktreeInfo[]): SessionWorktreeInfo | undefined {
  const mine = trees.filter(t => g.branch && t.branch === g.branch && t.path.split("/").at(-1) === g.worktree);
  return mine.length === 1 ? mine[0] : undefined;
}
/** The word the chat's own row for this worktree has (§chat.worktrees/readiness), from the rows the pane holds. No one
    row, or one nobody has read yet: no chip. Nor one that only says Removed on a block that says so itself. The queue
    drops its oldest entries, and the row then only knows it is merged: a promise the queue proves landed says Landed. */
export function workChip(g: Pick<SessionSpecGroup, "branch" | "worktree" | "gone" | "rows">, trees: readonly SessionWorktreeInfo[]): Pick<QueueRow, "key" | "label" | "tone" | "live"> | undefined {
  const tree = treeOf(g, trees), row = tree && queueRow(tree);
  if (row?.key === "merged" && g.rows.some(r => r.drafts.some(d => d.landing === "landed"))) return { ...row, key: "landed", label: "Landed" };
  return row && row.key !== "no-reading" && !(g.gone && row.key === "removed") ? row : undefined;
}

/* ---- The page ---- */

/** One draft's part of a block: its work, and the rows that are its own. */
export interface SpecPiece { list: string; work: SpecWork; rows: SessionSpecRow[] }
export interface SpecBlock {
  group: SessionSpecGroup;
  rows: SessionSpecRow[];
  /** The work here with an agreed list, one per draft. None: the block reads by its counts alone. */
  listed: SpecPiece[];
  /** Cards of differences whose list was never saved. */
  unlisted: SpecWork[];
  /** The rows no listed work holds. */
  rest: SessionSpecRow[];
}
/** `list`: the list of rows it stands in, when it was worked on. */
export interface ReadRow { group: SessionSpecGroup; row: SessionSpecRow; differs?: RowDiffers; list?: string }
export interface SpecPage {
  projects: { key: string; name: string; blocks: string[] }[];
  blocks: Map<string, SpecBlock>;
  /** Each list of rows with its own filter and pages: a block's, or one of its works'. */
  lists: Map<string, { block: string; rows: SessionSpecRow[] }>;
  rows: Map<string, ReadRow>;
  reads: string[];
  matches: string[];
  /** The same promise in another worktree of the same project. */
  elsewhere(key: string): ReadRow[];
}
/** Each row's difference, by draft: the one that got least far. A dropped one is none, nor one a later question took over. */
function differences(group: SessionSpecGroup): Map<string, Map<string, DifferKey>> {
  const out = new Map<string, Map<string, DifferKey>>();
  for (const work of group.works ?? []) {
    if (work.differences?.phase === "dropped") continue;
    for (const q of work.differences?.questions ?? []) {
      if (!q.row || q.state === "dropped" || q.fix?.over) continue;
      const mine = out.get(q.row) ?? new Map<string, DifferKey>(), key = differKey(q), other = mine.get(work.draft);
      if (!other || DIFFER.indexOf(key) < DIFFER.indexOf(other)) mine.set(work.draft, key);
      out.set(q.row, mine);
    }
  }
  return out;
}
export function specPage(groups: readonly SessionSpecGroup[]): SpecPage {
  const projects = new Map<string, SpecPage["projects"][number]>();
  const blocks = new Map<string, SpecBlock>();
  const lists: SpecPage["lists"] = new Map();
  const rows = new Map<string, ReadRow>();
  const reads: string[] = [], matches: string[] = [];
  for (const group of groups) {
    const work: SessionSpecRow[] = [];
    const differs = differences(group);
    for (const row of group.rows) {
      rows.set(row.key, { group, row, differs: differs.get(row.key) });
      if (row.drafts.length) work.push(row);
      else (row.read === "match" ? matches : reads).push(row.key);
    }
    const listed = (group.works ?? []).filter(w => w.agreed.state !== "none"), unlisted = (group.works ?? []).filter(w => w.agreed.state === "none" && w.differences);
    if (!work.length && !listed.length && !unlisted.length) continue;
    // Array sort keeps recorded order within one rank.
    const rank = (r: SessionSpecRow) => urgency(leadDraft(r, differs.get(r.key))!, differs.get(r.key));
    work.sort((a, b) => rank(a) - rank(b));
    // One listed draft speaks for the whole block. Several each hold their own rows, a shared one in the first.
    const held = new Set<string>();
    const pieces = listed.map((w): SpecPiece => {
      const own = listed.length === 1 ? work : work.filter(r => !held.has(r.key) && r.drafts.some(d => d.draft === w.draft));
      for (const r of own) held.add(r.key);
      return { list: `${group.key}:${w.key}`, work: w, rows: own };
    });
    const rest = work.filter(r => !held.has(r.key));
    blocks.set(group.key, { group, rows: work, listed: pieces, unlisted, rest });
    for (const { list, rows: own } of [...pieces, { list: group.key, rows: rest }]) {
      lists.set(list, { block: group.key, rows: own });
      for (const r of own) rows.get(r.key)!.list = list;
    }
    const project = projects.get(group.projectKey) ?? { key: group.projectKey, name: group.project, blocks: [] };
    project.blocks.push(group.key);
    projects.set(group.projectKey, project);
  }
  return { projects: [...projects.values()], blocks, lists, rows, reads, matches,
    elsewhere(key) {
      const mine = rows.get(key);
      return mine ? [...rows.values()].filter(r => r.row.id === mine.row.id && r.group.projectKey === mine.group.projectKey && r.group.key !== mine.group.key) : [];
    } };
}

export type FilterKey = "all" | "decision" | "differs" | "reworded" | "added" | "rewritten" | "removed";
export interface SpecFilter { key: FilterKey; label: string; count: number }
const FILTERS: readonly [FilterKey, string][] = [["all", "All"], ["decision", "Decision needed"], ["differs", "Differs"], ["reworded", "Reworded"], ["added", "New"], ["rewritten", "Changed"], ["removed", "Removed"]];
export const firstMoved = (d: SpecDraftStatus) => d.first === "reworded" || d.first === "added" || d.first === "removed";
const passes = (row: SessionSpecRow, filter: FilterKey, differs?: RowDiffers) => {
  switch (filter) {
    case "all": return true;
    case "decision": return stateKey(leadDraft(row)!) === "decision";
    case "differs": return !!differs?.size;
    case "reworded": return row.drafts.some(firstMoved);
    default: return row.drafts.some(d => d.change === filter);
  }
};

/** One block's rows as chosen: a filter that isn't offered any more reads as All. */
export function pageRows(rows: readonly SessionSpecRow[], chosen: FilterKey, limit: number, differs: (key: string) => RowDiffers | undefined = () => undefined) {
  const filters: SpecFilter[] = rows.length > SPEC_ROWS
    ? FILTERS.map(([key, label]) => ({ key, label, count: rows.filter(r => passes(r, key, differs(r.key))).length })).filter(f => f.count) : [];
  const filter: FilterKey = filters.some(f => f.key === chosen) ? chosen : "all";
  const matching = rows.filter(r => passes(r, filter, differs(r.key)));
  const shown = matching.slice(0, limit);
  return { filters, filter, shown, next: Math.min(SPEC_ROWS, matching.length - shown.length) };
}

/* ---- Needs you ---- */

export function needTitle(n: SpecNeed): string {
  const promise = n.title || n.id || "";
  if (n.kind === "stopped") return `${n.name ?? n.worker ?? "Worker"} stopped on ${n.line ?? promise}`;
  if (n.kind === "waiting") return "What you agreed has a line waiting for you";
  return n.kind === "nobody" ? `Nobody can take ${promise}` : promise;
}
/** These two have no recorded place in the chat: they are answered at its end. */
export const needsAnswer = (n: SpecNeed): boolean => n.kind === "waiting" || n.kind === "nobody";
export const needLine = (n: SpecNeed): string => ({
  stale: "The promise's words were already out of date.",
  disagreement: "What was built differs from the promise.",
  question: "A question in the chat is waiting for your answer",
  stopped: "That part waits for your answer.",
  waiting: n.text ?? "",
  nobody: n.text ?? "",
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
    case "review": return e.outcome ? (e.optional ? outcomeLabel[e.outcome].replace(", decision needed", "") : outcomeLabel[e.outcome]) : "Review";
    case "change": return CHANGES[e.change ?? "unknown"].label;
    case "intent": return "Reason";
    case "updating": return "Updating";
    case "read": case "partial": return `${readLabel[e.kind]} · ${e.frame ? "in the frame" : "requested"}`;
    case "match": return "Search match · title only";
    default: return readLabel[e.kind];
  }
}
/** What happened, in recorded order, each text once: not what the wording and Why above already show, nor a passage an
    earlier line gave. Only a review that still stands and settled it has a tick; one that asks for a decision always has the
    warning, and one that found only an optional difference neither. */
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
    const mark = event.kind !== "review" ? "none" : asksDecision(event) ? "warn" : stands && !foundApart(event.outcome) ? "check" : "none";
    return [{ event, label: eventLabel(event), mark, reason, wording, ...((event.kind === "read" || event.kind === "partial") && !event.wording && { missing: true as const }) }];
  });
}
