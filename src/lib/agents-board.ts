// The Agents board (#/agents): one row per session, drawn like a project's Sessions tab (grouped cards, the
// session's project and its branches' landing state on each row), with its workers, spend and teams on the
// row's facts line. Everything here is pure — which rows a scope or filter shows, which group each lands in,
// what the where and facts lines say, what the head totals say and a row's tokens a minute — so it runs
// under the unit runner.

import type { AgentsInsight, LiveAgentSession, LlmInflight, SessionSummary, TeamInfo, WorktreeStatus } from "../../shared/protocol";
import { SESSION_TITLE_MAX } from "../../shared/protocol";
import type { UsageSessionsTotals, UsageToday } from "../../shared/usage/wire";
import { teamKey } from "./insights";
import { denseCount, tokenVelocityView } from "./llm-inflight";
import { decodeSessionTokens } from "../../shared/session-tokens-wire";
import { isMainThread, isTopSession } from "./regions";
import { askKindWord, type NeedsYouMark, rowNeedsYou, signalTitle, signalTooltip } from "./signals";
import { summaryLineOf } from "./summary-row";
import { type BranchState, GROUP_NAME, groupCount, groupSessions, type SessionGroupKey, sessionBranches } from "./project-sessions";
import { isHostSession, sessionWorking } from "./workers";

/** A row's one state, which is what its rail and chip say. */
export type BoardState = "working" | "needs-you" | "idle" | "archived";

/** The filter chips, in bar order. No chip is the default scope. */
export type BoardFilter = "live" | "needs-you" | "has-workers" | "unmerged" | "archived";
export const BOARD_FILTERS: readonly { id: BoardFilter; label: string }[] = [
  { id: "live", label: "Live" },
  { id: "needs-you", label: "Needs you" },
  { id: "has-workers", label: "Has workers" },
  { id: "unmerged", label: "Unmerged" },
  { id: "archived", label: "Archived" },
];

export const STATE_WORD: Record<BoardState, string> = { working: "Working", "needs-you": "Needs you", idle: "Idle", archived: "Archived" };

/** How many rows render before "Show more": the worktrees request names every rendered row. */
export const BOARD_PAGE = 50;
/** The worktrees poll, and how long the board waits after the visible rows change. */
export const WORKTREES_POLL_MS = 15_000;

export interface BoardRow {
  session: SessionSummary;
  /** Its live record in GET /api/insights/agents, when it has one (a host session, by path). */
  agent: LiveAgentSession | null;
  state: BoardState;
  /** Why it needs you, one short sentence; null unless `state` is "needs-you". */
  reason: string | null;
  /** The state's one word ("Waiting on you: approval", "Done, unverified", "Working (team)", "Broken"):
      what a screen reader hears after the title. */
  word: string;
  /** A TUI has it open, or a runtime (this server's or a TUI's) reports on it. */
  live: boolean;
  working: number;
  total: number;
  teams: TeamInfo[];
  /** ms epoch. */
  lastActive: number;
  /** Its branches' landing state, from the session list (the project rows' rule); empty when it has none. */
  branches: BranchState[];
}

/** The session's live record in the agents poll: host sessions only, matched by path. */
export function agentIndex(a: Pick<AgentsInsight, "sessions"> | undefined): Map<string, LiveAgentSession> {
  const out = new Map<string, LiveAgentSession>();
  for (const s of a?.sessions ?? []) if (s.path && isHostSession(s)) out.set(s.path, s);
  return out;
}

type StateInput = Pick<
  SessionSummary,
  "path" | "live" | "activity" | "busy" | "archived" | "pendingDialogs" | "turnError" | "signals" | "workerSignals" | "seenAt" | "workers"
>;

/**
 * One state per row. A question the session is blocked on (an input request, an open dialog) wins
 * over work, because nothing moves until you answer; then work (its own turn, or a worker's);
 * then what the last finished turn left for you (a failure, a question, a reply that waits on you
 * or says it's done without checking); then idle, or archived for a session you archived that
 * nothing runs in. The word says which: Broken, Working and Working (team) are counted in code; the
 * kind of waiting and the done words come from the turn card (§app.insights/team-cards).
 */
export function boardState(
  s: StateInput,
  agent: Pick<LiveAgentSession, "state" | "workerCounts"> | null,
  busy: boolean,
): { state: BoardState; reason: string | null; word: string } {
  const activity = s.activity?.state ?? agent?.state;
  // An archived session is Working while something runs in it, else Archived: never Needs you,
  // whatever it waits on or last left (§app.insights/team-cards).
  if (s.archived) {
    const team = agent ? agent.workerCounts.working : sessionWorking(s);
    if (busy || activity === "working") return { state: "working", reason: null, word: "Working" };
    if (team > 0) return { state: "working", reason: null, word: "Working (team)" };
    return { state: "archived", reason: null, word: "Archived" };
  }
  if (activity === "needs-input") return { state: "needs-you", reason: "Waiting on your input.", word: "Waiting on you" };
  if ((s.pendingDialogs ?? 0) > 0)
    return { state: "needs-you", reason: s.pendingDialogs === 1 ? "A dialog is waiting on you." : `${s.pendingDialogs} dialogs are waiting on you.`, word: "Waiting on you" };
  const workersWorking = agent ? agent.workerCounts.working : sessionWorking(s);
  if (busy || activity === "working") return { state: "working", reason: null, word: "Working" };
  if (workersWorking > 0) return { state: "working", reason: null, word: "Working (team)" };
  if (activity === "error") return { state: "needs-you", reason: s.activity?.error ? `Stopped on an error: ${s.activity.error}` : "Stopped on an error.", word: "Broken" };
  if (s.turnError) return { state: "needs-you", reason: s.turnError.message ? `Last turn failed: ${s.turnError.message}` : "Last turn failed.", word: "Broken" };
  const mark = rowNeedsYou(s, { selected: null, busy: false });
  if (mark && mark.kind !== "looping") return { state: "needs-you", reason: signalTooltip(mark), word: markWord(mark) };
  return { state: "idle", reason: null, word: s.signals?.card?.outcome === "did-what-was-asked" ? "Done" : "Idle" };
}

/** A needs-you mark's word on the board. */
function markWord(m: NeedsYouMark): string {
  if (m.kind === "questions") return "Waiting on you: decision";
  if (m.kind === "unverified") return "Done, unverified";
  if (m.kind === "asks-you") {
    const w = askKindWord(m.askKind);
    return w ? `Waiting on you: ${w}` : "Waiting on you";
  }
  return "Needs you";
}

/**
 * The board's rows: every main thread (never a worker's own session or an Overseer file), each with
 * its live record. `busyOf` is the tab's own view of a turn in flight, newer than the list.
 */
export function boardRows(sessions: readonly SessionSummary[], agents: Pick<AgentsInsight, "sessions"> | undefined, busyOf: (s: SessionSummary) => boolean): BoardRow[] {
  const index = agentIndex(agents);
  return sessions.filter(isMainThread).map((s) => {
    const agent = index.get(s.path) ?? null;
    const { state, reason, word } = boardState(s, agent, busyOf(s));
    const counts = s.workers ?? s.live?.workers;
    const t = Date.parse(s.lastActiveAt);
    return {
      session: s,
      agent,
      state,
      reason,
      word,
      live: s.live !== null || s.activity !== undefined || agent !== null,
      working: agent ? agent.workerCounts.working : (counts?.working ?? 0),
      total: agent ? Math.max(agent.workerCounts.total, agent.workers.length) : (counts?.total ?? 0),
      teams: agent?.teams ?? [],
      lastActive: Number.isNaN(t) ? 0 : t,
      branches: boardBranches(s),
    };
  });
}

/** A session's branches as a project row says them, from the session list alone: no per-project queue read (its
    place in line comes from the list's queue facts, a landing time from its readiness). */
export const boardBranches = (s: Pick<SessionSummary, "branches" | "readiness">): BranchState[] => sessionBranches({ branch: null }, s, () => undefined);

/** The default scope, with no chip: what runs, and what you started in Sova and haven't archived. An
    archived session only while a TUI has it open or it works (§app.insights/team-cards). */
export const inDefaultScope = (r: Pick<BoardRow, "live" | "session" | "state">): boolean =>
  r.session.archived ? r.session.live != null || r.state === "working" : r.live || isTopSession(r.session);

/** What a tree's merge reading says, in words: merged (either way), unmerged, or nothing known. The Unmerged chip
    and the totals read it (and the nothing-left agreement test holds it to the other readers). */
export type TreeMerge = { kind: "merged"; text: "merged"; title: string } | { kind: "unmerged"; text: "unmerged"; title: string } | { kind: "unknown"; text: string };

export function treeMerge(t: WorktreeStatus): TreeMerge {
  if (!t.exists) return { kind: "unknown", text: "gone" };
  if (t.error && t.merged === undefined) return { kind: "unknown", text: "unreadable" };
  if (t.merged === "ancestor") return { kind: "merged", text: "merged", title: `Its tip is in ${t.base ?? "the base"}.` };
  if (t.merged === "content") return { kind: "merged", text: "merged", title: `Merging into ${t.base ?? "the base"} would change nothing (a squash or rebase merge).` };
  if (t.merged === "catch-up") return { kind: "merged", text: "merged", title: `Nothing of its own left to land: every commit past ${t.base ?? "the base"} is a merge or already landed.` };
  if (t.merged === "no") return { kind: "unmerged", text: "unmerged", title: `Not merged into ${t.base ?? "the base"}.` };
  return { kind: "unknown", text: "no base" };
}

/** A row has a tree whose branch isn't in its base. Unknown (not read yet) is not unmerged. */
export const hasUnmerged = (trees: readonly WorktreeStatus[] | undefined): boolean => !!trees?.some((t) => treeMerge(t).kind === "unmerged");

/**
 * Whether a row passes a chip. Chips narrow what the board is for (the default scope), except
 * Needs you, which reaches any unarchived session that asks, and Archived, which is only what you archived.
 */
export function passesFilter(r: BoardRow, filter: BoardFilter | null, trees: readonly WorktreeStatus[] | undefined): boolean {
  switch (filter) {
    case null:
      return inDefaultScope(r);
    case "live":
      return r.live;
    case "needs-you":
      return !r.session.archived && r.state === "needs-you";
    case "has-workers":
      return r.total > 0;
    case "unmerged":
      return inDefaultScope(r) && hasUnmerged(trees);
    case "archived":
      return r.session.archived === true;
  }
}

/** Case-insensitive, every word somewhere in the title, gist, path, cwd, its project's (or org's) name, or a branch
    (the session list's, or a tree's). */
export function matchesSearch(r: Pick<BoardRow, "session">, query: string, trees: readonly WorktreeStatus[] | undefined): boolean {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  const s = r.session;
  const org = s.org ?? s.folderOrg;
  const hay = [
    s.title,
    s.originalTitle ?? "",
    summaryLineOf(s),
    s.path,
    s.cwd,
    s.project?.projectName ?? "",
    org?.orgName ?? "",
    org?.projectName ?? "",
    ...(s.branches ?? []).map((b) => b.branch),
    ...(trees ?? []).flatMap((t) => [t.branch ?? "", t.path]),
  ]
    .join("\n")
    .toLowerCase();
  return words.every((w) => hay.includes(w));
}

const RANK: Record<BoardState, number> = { "needs-you": 0, working: 1, idle: 2, archived: 2 };

/** Needs-you first, then working, then by last active, newest first. A new array. */
export function sortRows<R extends Pick<BoardRow, "state" | "lastActive">>(rows: readonly R[]): R[] {
  return [...rows].sort((a, b) => RANK[a.state] - RANK[b.state] || b.lastActive - a.lastActive);
}

// ---------------------------------------------------------------------------
// Groups: the project page's (§app.project-overseer/sessions-list), with the board's own Needs you rule

/** A group on the board: the project page's six, and Archived for the rows a chip or a search reaches. */
export type BoardGroupKey = SessionGroupKey | "archived";

export interface BoardGroup<R> {
  key: BoardGroupKey;
  /** "Needs you", "Working", "Ready to land", "Idle", "Old", "Landed", "Archived". */
  name: string;
  /** The words under its name: "3 waiting on you", "1 ready · 2 in line", "12 sessions". */
  count: string;
  items: R[];
}

/** What the project page's grouping reads of a board row: the board decides Needs you and Working itself. */
export const rowFacts = (r: Pick<BoardRow, "state" | "lastActive" | "branches">) => {
  const positions = r.branches.map((b) => b.position).filter((p): p is number => p !== undefined);
  return {
    needsYou: r.state === "needs-you",
    working: r.state === "working",
    lastActive: r.lastActive,
    stages: r.branches.map((b) => b.stage),
    ...(positions.length ? { position: Math.min(...positions) } : {}),
  };
};

/**
 * The rows in the project page's groups and order (Needs you, Working, Ready to land, Idle, Old, Landed), each
 * ordered as there; an archived row that nothing runs in lists under Archived, newest first, before Landed, so the
 * paged groups come first and the folded Landed, with its own pages, is always last. Empty groups are left out. Ready to land keeps its name on a board that mixes projects: each row's own words say "Done" where
 * its queue doesn't serve it.
 */
export function boardGroups<R extends Pick<BoardRow, "state" | "lastActive" | "branches">>(rows: readonly R[], now: number): BoardGroup<R>[] {
  const archived = rows.filter((r) => r.state === "archived").sort((a, b) => b.lastActive - a.lastActive);
  const out: BoardGroup<R>[] = groupSessions(
    rows.filter((r) => r.state !== "archived"),
    rowFacts,
    now,
  ).map((g) => ({ key: g.key, name: GROUP_NAME[g.key], count: groupCount(g.key, g.items.map((r) => r.branches.map((b) => b.stage))), items: g.items }));
  if (archived.length) {
    const at = out.findIndex((g) => g.key === "landed");
    out.splice(at < 0 ? out.length : at, 0, { key: "archived", name: STATE_WORD.archived, count: sessionsWord(archived.length), items: archived });
  }
  return out;
}

const sessionsWord = (n: number) => `${n} ${n === 1 ? "session" : "sessions"}`;

/** The groups as drawn: the open groups a page at a time (`limit` rows over all of them, in order), Landed its own
    pages (`landed` rows, 0 while folded); `pinned` (a team link's session) always drawn wherever it groups. Each
    group keeps its name and count; `more` is how many open rows the page leaves out. */
export function pageGroups<R extends { session: Pick<SessionSummary, "path"> }>(
  groups: readonly BoardGroup<R>[],
  opts: { limit: number; landed: number; pinned?: string | null },
): { groups: (BoardGroup<R> & { shown: R[] })[]; more: number } {
  let left = opts.limit;
  let more = 0;
  const shown = groups.map((g) => {
    const cap = g.key === "landed" ? opts.landed : left;
    const take = g.items.filter((r, i) => i < cap || r.session.path === opts.pinned);
    if (g.key !== "landed") {
      more += Math.max(0, g.items.length - left);
      left = Math.max(0, left - g.items.length);
    }
    return { ...g, shown: take };
  });
  return { groups: shown, more };
}

/** The groups that draw on this page: each with rows on it, and Landed always (its fold line stands for its rows), so
    a group the page cuts off entirely never draws as an empty card above Show N More. */
export const drawnGroupKeys = (groups: readonly { key: BoardGroupKey; shown: readonly unknown[] }[]): BoardGroupKey[] =>
  groups.filter((g) => g.key === "landed" || g.shown.length > 0).map((g) => g.key);

/** The state word a screen reader hears after a row's title: its group's name where the group says more than the
    row's own state (Ready to land, Old, Landed), else the row's own word ("Waiting on you: decision", "Working
    (team)", "Done", "Idle"). */
export const rowStateWord = (r: Pick<BoardRow, "word">, group: BoardGroupKey): string =>
  group === "ready" || group === "old" || group === "landed" ? GROUP_NAME[group] : r.word;

/** The folded Landed line's latest: the newest finished session, and when it landed if it did. */
export function latestLanded<R extends Pick<BoardRow, "session" | "branches">>(g: Pick<BoardGroup<R>, "items"> | undefined): { title: string; landedAt?: string } | undefined {
  const r = g?.items[0];
  if (!r) return undefined;
  const at = r.branches.find((b) => b.landedAt)?.landedAt;
  return { title: r.session.title, ...(at ? { landedAt: at } : {}) };
}

// ---------------------------------------------------------------------------
// A row's where and facts lines

/**
 * Where a session belongs, the row's third line: its project ("Sova"), with an organization before it
 * ("Acme · Website"), and who started it when it isn't you ("Sova · started by the overseer", "Sova · overseer" for
 * the overseer's own conversation, "Sova · Project verbs playbook run"); an org session no project claims, its org
 * alone; else "No project · ~/folder", or the folder alone on a row that shows an extension's labels (`labels`), whose
 * own project would read beside Sova's "No project" as a contradiction. `folder` says where the session runs as the
 * head does (home as ~, a remote one as target:folder).
 */
export function whereLine<S extends Pick<SessionSummary, "project" | "org" | "folderOrg" | "cwd">>(s: S, folder: (s: S) => string, labels = false): string {
  const org = s.org ?? s.folderOrg;
  const project = s.project?.projectName ?? org?.projectName;
  if (!project && !org) return labels ? folder(s) : `No project · ${folder(s)}`;
  const name = org && project ? `${org.orgName} · ${project}` : (project ?? org!.orgName);
  const p = s.project;
  if (p?.kind === "overseer" || (!p && s.org?.kind === "overseer")) return `${name} · overseer`;
  if (p?.kind === "coding" && p.onboard) return `${name} · Project verbs playbook run`;
  if ((p?.kind === "coding" && !p.operator) || (!p && s.org?.kind === "coding")) return `${name} · started by the overseer`;
  return name;
}

/** Context used, whole percent, when the window is known. */
export const contextPercent = (c: { tokens: number; window: number | null } | null | undefined): number | null =>
  c && c.window ? Math.min(100, Math.round((c.tokens / c.window) * 100)) : null;

/** The activity cell's third line: what the session and its workers have spent, "$0.29 spent"; null with nothing spent. */
export const spendLine = (usd: number | null | undefined): string | null => (usd && usd > 0 ? `${money(usd)} spent` : null);

/**
 * The rows on screen: the chip (or the default scope), then the search. A search with no chip
 * looks through every session, not only the default scope — the one you're looking for is often
 * an old one. `pinned` keeps a team link's parent session, except archived rows under Needs you.
 */
export function visibleRows(
  rows: readonly BoardRow[],
  opts: { filter: BoardFilter | null; query: string; treesOf(path: string): WorktreeStatus[] | undefined; pinned?: string | null },
): BoardRow[] {
  const searching = opts.query.trim() !== "";
  return sortRows(
    rows.filter((r) => {
      const trees = opts.treesOf(r.session.path);
      if (opts.filter === "needs-you" && r.session.archived) return false;
      if (r.session.path === opts.pinned) return true;
      const inScope = opts.filter === null && searching ? true : passesFilter(r, opts.filter, trees);
      return inScope && matchesSearch(r, opts.query, trees);
    }),
  );
}

/** How many rows each chip would show now, for the counts in the bar. */
export function filterCounts(rows: readonly BoardRow[], treesOf: (path: string) => WorktreeStatus[] | undefined): Record<BoardFilter, number> {
  const out: Record<BoardFilter, number> = { live: 0, "needs-you": 0, "has-workers": 0, unmerged: 0, archived: 0 };
  for (const r of rows) for (const f of BOARD_FILTERS) if (passesFilter(r, f.id, treesOf(r.session.path))) out[f.id]++;
  return out;
}

export interface BoardTotals {
  working: number;
  live: number;
  /** This device's USD since local midnight, every call of every kind (the usage ledger's
      `GET /api/usage/today`); null before its first answer and while nothing was spent today. */
  spendToday: number | null;
  /** Distinct unmerged branches across the trees read so far; null before any reading. */
  unmerged: number | null;
}

/** The board rows' spend, off the ledger's many-sessions answer: each session's total (its own calls, its one-shots and
    its workers' at any depth), only when above zero (a session with no record, or none spent, shows none). */
export function sessionSpends(res: Pick<UsageSessionsTotals, "sessions">): ReadonlyMap<string, number> {
  return new Map(Object.entries(res.sessions).flatMap(([sid, s]) => (s.total.usd > 0 ? [[sid, s.total.usd] as const] : [])));
}

/** The head's totals. Trees are counted once each, however many sessions touch them. `today` is
    the ledger's answer for today, undefined until it arrives. */
export function boardTotals(rows: readonly BoardRow[], trees: Iterable<readonly WorktreeStatus[]>, today: Pick<UsageToday, "usd"> | undefined): BoardTotals {
  const spend = today && today.usd > 0 ? today.usd : null;
  let read = false;
  const unmerged = new Set<string>();
  for (const list of trees) {
    read = true;
    for (const t of list) if (treeMerge(t).kind === "unmerged") unmerged.add(t.path);
  }
  return {
    working: rows.filter((r) => r.state === "working").length,
    live: rows.filter((r) => r.live).length,
    spendToday: spend,
    unmerged: read ? unmerged.size : null,
  };
}

/**
 * "2 working · 5 live · $3.40 today · 3 unmerged": the head's line; the spend only when reported. Working and live
 * count every row on the board; the spend and unmerged are this host's only. `here` says so: left out, the board shows
 * this host's rows alone and the line reads as ever; a name, the board mixes in other hosts' rows and this host's part
 * is named ("2 working · 3 live · on flow: $3.40 today · 3 unmerged"); `false`, the board is narrowed to another host
 * and this host's part is left out.
 */
export function totalsLine(t: BoardTotals, here?: string | false): string {
  const parts = [`${t.working} working`, `${t.live} live`];
  if (here === false) return parts.join(" · ");
  const own: string[] = [];
  if (t.spendToday !== null) own.push(`${money(t.spendToday)} today`);
  if (t.unmerged !== null) own.push(`${t.unmerged} unmerged`);
  if (own.length && here) own[0] = `on ${here}: ${own[0]}`;
  return [...parts, ...own].join(" · ");
}

/** `$1,240.00`; under a cent reads `<$0.01` rather than a zero that isn't one. */
export function money(usd: number): string {
  if (usd > 0 && usd < 0.005) return "<$0.01";
  return `$${usd.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

// ---------------------------------------------------------------------------
// Worktrees

/** The rows this host reads worktrees and spend for: never another host's (`remote`), whose readings this host
    doesn't have. */
export const hereRows = <R extends Pick<BoardRow, "session">>(rows: readonly R[], remote: (path: string) => boolean): R[] =>
  rows.filter((r) => !remote(r.session.path));

/** The comma-joined `paths` the worktrees request names: the rendered rows on this host, in order. "" = none. */
export const worktreePathsKey = (rows: readonly Pick<BoardRow, "session">[], remote: (path: string) => boolean): string =>
  hereRows(rows, remote).map((r) => r.session.path).join(",");

/** The comma-joined session ids the spend request names: the rendered rows on this host. "" = none. */
export const spendIdsKey = (rows: readonly Pick<BoardRow, "session">[], remote: (path: string) => boolean): string =>
  hereRows(rows, remote).map((r) => r.session.id).join(",");

// ---------------------------------------------------------------------------
// Tokens a minute (§app.insights/session-token-rate)

/** A row's output-token means, read once per answer and per 30 s step, never per redraw. */
export interface RowRate {
  /** Tokens a minute over 5 and 30 minutes, own and workers together. */
  five: number;
  thirty: number;
  /** The 5-minute figure's split. */
  own5: number;
  workers5: number;
  partial: boolean;
}

/** A list (newest last at `end`) as the ring `tokenVelocityView` reads; null when absent. */
const ringOf = (end: number, out: number[] | undefined): LlmInflight | null =>
  out ? { count: 0, approximate: 0, partial: false, gaps: [], tokens: { bucketMs: TOKEN_SLOT_MS, end, out, partial: false } } : null;

/** The slot width of the board's token lists (the sidebar's ring's). */
export const TOKEN_SLOT_MS = 30_000;

/** Every row's means at `now`, by session id, from the agents answer's `tokens`: the 5-minute one slides with the
    clock (the sidebar's `tokenVelocityView`), the 30-minute one is the answer's total over 30. */
export function rowRates(tokens: Readonly<Record<string, string>> | undefined, now: number): Map<string, RowRate> {
  const out = new Map<string, RowRate>();
  for (const [path, line] of Object.entries(tokens ?? {})) {
    const t = decodeSessionTokens(line);
    if (!t) continue;
    const own = ringOf(t.end, t.own);
    const workers = ringOf(t.end, t.workers);
    const o = own ? tokenVelocityView(own, now).perMinute![0]! : 0;
    const w = workers ? tokenVelocityView(workers, now).perMinute![0]! : 0;
    out.set(path, { five: o + w, thirty: ((t.own30 ?? 0) + (t.workers30 ?? 0)) / 30, own5: o, workers5: w, partial: t.partial === true });
  }
  return out;
}

/** The tokens record's content as one string: equal answers give equal keys, whatever their objects. */
export function tokensKey(tokens: Readonly<Record<string, string>> | undefined): string {
  if (!tokens) return "";
  let k = "";
  for (const id in tokens) k += `${id}=${tokens[id]}\n`;
  return k;
}

/**
 * `rowRates`, worked out once per content and 30 s step: a poll whose tokens read the same as the
 * last (most polls) gets the last Map back, the same object, so nothing downstream redraws.
 * `step` is the board's 30 s clock. `compute` is for tests.
 */
export function rateReader(compute: typeof rowRates = rowRates): (tokens: Readonly<Record<string, string>> | undefined, step: number, now: number) => Map<string, RowRate> {
  let last: { key: string; step: number; rates: Map<string, RowRate> } | null = null;
  return (tokens, step, now) => {
    const key = tokensKey(tokens);
    if (last && last.key === key && last.step === step) return last.rates;
    last = { key, step, rates: compute(tokens, now) };
    return last.rates;
  };
}

/** What a row's Tokens/min cell says: a figure with its sentence, or a muted dash with why. */
export interface RateCell {
  /** `48k tok/min`; null for a dash. */
  figure: string | null;
  /** The `title` and the words for AT. */
  title: string;
}

/**
 * A row's cell. `rate` is its entry in `rowRates` (none: nothing in the window), `reported` whether
 * the server sends tokens at all, `remote` a session on another host. A session open in a terminal
 * pi has its own calls unseen: a worker's tokens show, as a floor.
 */
export function rateCell(s: Pick<SessionSummary, "live">, rate: RowRate | undefined, opts: { reported: boolean; remote: boolean }): RateCell {
  const tui = s.live !== null && s.live !== undefined;
  if (opts.remote) return { figure: null, title: "On another host: its tokens and spend aren't counted here." };
  if (rate && rate.five > 0) {
    const partial = rate.partial || tui;
    const d = denseCount;
    const title =
      `Output tokens a minute: ${partial ? "at least " : ""}${d(rate.five)} over the last 5 minutes, ${d(rate.thirty)} over 30 ` +
      `(this session ${d(rate.own5)}, its workers ${d(rate.workers5)}).${partial ? " Some calls' tokens can't be seen." : ""} Replies still being written aren't counted yet.`;
    return { figure: `${d(rate.five)} tok/min`, title };
  }
  if (tui) return { figure: null, title: "Open in a terminal pi: Sova can't see its tokens." };
  if (!opts.reported) return { figure: null, title: "This server doesn't report tokens per session." };
  return { figure: null, title: "No output in the last 5 minutes." };
}

/** Whether two rows' cells read the same, so a step that changes nothing redraws nothing. */
export const sameRateCell = (a: RateCell, b: RateCell): boolean => a.figure === b.figure && a.title === b.title;

// ---------------------------------------------------------------------------
// Titles, teams

/**
 * The team a `#/agents/<key>` link names: its exact key, or, for a bare team id from an older
 * link, the newest team with that id. Null when no live session has it.
 */
export function teamForLink(a: Pick<AgentsInsight, "sessions"> | undefined, key: string): TeamInfo | null {
  const teams = (a?.sessions ?? []).filter(isHostSession).flatMap((s) => s.teams);
  const exact = teams.find((t) => teamKey(t) === key);
  if (exact || key.includes(".")) return exact ?? null;
  return teams.filter((t) => t.id === key).sort((x, y) => y.createdAt - x.createdAt)[0] ?? null;
}
