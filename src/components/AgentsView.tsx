import { createEffect, createMemo, createSignal, For, on, onCleanup, Show, untrack } from "solid-js";
import type { SessionSummary, WorktreeStatus } from "../../shared/protocol";
import { type AgentsAnswer, fetchWorktrees, getUsageSessions, getUsageToday } from "../lib/api";
import { pollReads } from "../lib/request-gate";
import { wantAgentsTokens } from "../lib/agents-feed";
import {
  BOARD_FILTERS,
  BOARD_PAGE,
  type BoardFilter,
  boardGroups,
  type BoardRow,
  boardRows,
  boardTotals,
  drawnGroupKeys,
  filterCounts,
  inDefaultScope,
  latestLanded,
  pageGroups,
  hereRows,
  rateReader,
  sortRows,
  spendIdsKey,
  teamForLink,
  totalsLine,
  visibleRows,
  whereLine,
  sessionSpends,
  WORKTREES_POLL_MS,
  worktreePathsKey,
} from "../lib/agents-board";
import { landedFoldWords } from "../lib/project-sessions";
import { relativeTime } from "../lib/format";
import { cwdLabel } from "../lib/remote-session";
import { browserZone, costsHref, type CostsQuery, DEFAULT_COSTS_QUERY } from "../lib/cost-history";
import { agentsHref, teamKey } from "../lib/insights";
import { activeHostFilter, chooseHostFilter, hostFilterLabel, hostFilterShown, hostOf, SELF_FILTER, selfLabel } from "../lib/mesh";
import { createPoll, type Poll } from "../lib/poll";
import { quoted } from "../lib/session-groups";
import { home } from "../lib/ui-state";
import "../agents-board.css";
import { CostsTab } from "./CostsTab";
import { PerformanceTab } from "./PerformanceTab";
import { TimeTab } from "./TimeTab";
import { DEFAULT_TIME_QUERY, type TimeQuery, timeHref } from "../lib/time-totals";
import { DEFAULT_PERF_QUERY, type PerfQuery, perfHref } from "../lib/perf";
import { InsightsPage, ListSkeleton } from "./InsightsPage";
import { createSessionListState, LandedGroup, SessionGroup, SessionRows } from "./SessionList";
import { type BoardRowCtx, busyOf, SessionBoardRow } from "./SessionBoardRow";
import { MeshHostMenu } from "./MeshHostMenu";
import { Icon } from "./ui";

/** A session on another host: this host reads no worktrees, spend or tokens for it. */
const remote = (path: string) => hostOf(path) !== null;

/** Spend moves with every call, but a minute is fresh enough for a head figure and a row's spend line. */
const USAGE_POLL_MS = 60_000;

/** The Costs, Performance and Time Spent tabs' filters (and Performance's sort) when you last left them, for this tab's life: Board → Costs brings it back. */
let lastCosts: CostsQuery = DEFAULT_COSTS_QUERY;
let lastPerf: PerfQuery = DEFAULT_PERF_QUERY;
let lastTime: TimeQuery = DEFAULT_TIME_QUERY;

type AgentsTab = "board" | "costs" | "performance" | "time";

/** Board, Costs, Performance and Time Spent. Tabs switch views and the address says which; the tab bar is the
    skill's (Left/Right move along it and wrap, Home/End jump, Enter or Space selects). */
function AgentsTabs(props: { tab: AgentsTab }) {
  const tabs = [
    { id: "board", label: "Board", href: () => agentsHref() },
    { id: "costs", label: "Costs", href: () => costsHref(lastCosts) },
    { id: "performance", label: "Performance", href: () => perfHref(lastPerf) },
    { id: "time", label: "Time Spent", href: () => timeHref(lastTime) },
  ] as const;
  const els: HTMLButtonElement[] = [];
  const selected = (id: string) => id === props.tab;
  // A narrow strip scrolls sideways: the selected tab is brought fully into it (Time Spent, the
  // last, would sit half cut off on a phone), moving the strip only, never the page.
  createEffect(() => {
    const el = els[tabs.findIndex((t) => t.id === props.tab)];
    const bar = el?.parentElement;
    if (!el || !bar) return;
    const b = bar.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    if (r.right > b.right) bar.scrollLeft += r.right - b.right;
    else if (r.left < b.left) bar.scrollLeft -= b.left - r.left;
  });
  const onKey = (e: KeyboardEvent, i: number) => {
    const last = tabs.length - 1;
    const next = e.key === "ArrowRight" ? (i === last ? 0 : i + 1) : e.key === "ArrowLeft" ? (i === 0 ? last : i - 1) : e.key === "Home" ? 0 : e.key === "End" ? last : -1;
    if (next < 0) return;
    e.preventDefault();
    els[next]?.focus();
  };
  return (
    <div class="tabs agents-tabs" role="tablist" aria-label="Agents">
      <For each={tabs}>
        {(t, i) => (
          <button
            type="button"
            role="tab"
            class="tab"
            id={`agents-tab-${t.id}`}
            aria-selected={selected(t.id) ? "true" : "false"}
            aria-controls={selected(t.id) ? "agents-tabpanel" : undefined}
            tabindex={selected(t.id) ? 0 : -1}
            ref={(el) => (els[i()] = el)}
            onClick={() => {
              if (!selected(t.id)) location.hash = t.href();
            }}
            onKeyDown={(e) => onKey(e, i())}
          >
            {t.label}
          </button>
        )}
      </For>
    </div>
  );
}

/** `#/agents`: every session on one board; what it's about, where it stands and its worktrees folded inside. */
export function AgentsView(props: {
  agents: Poll<AgentsAnswer>;
  /** The board's sessions: this host's and every connected host's, under the host filter (App). */
  sessions: SessionSummary[] | undefined;
  /** This host's sessions only: what the Costs and Time Spent tabs name their rows from (this host's ledger). */
  hereSessions: SessionSummary[] | undefined;
  now: number;
  /** Team a `#/agents/<teamKey>` link names: its session stays on the board and its pane opens on Agents. */
  focusTeam: string | null;
  titleRef?(el: HTMLHeadingElement): void;
  onRefresh(): void;
  /** Read the other hosts' session lists again now, not at the next poll. */
  onReadPeers(): void;
  onArchiveChanged(path: string, archived: boolean): void;
  onOpenSubagents(path: string): void;
  detailsPath: string | null;
  onOpenDetails(path: string): void;
  onOpenAgents(path: string): void;
  /** The Costs tab's query, when `#/agents/costs` is the address; null elsewhere. */
  costs: CostsQuery | null;
  /** The Performance tab's query, when `#/agents/performance` is the address; null elsewhere. */
  performance: PerfQuery | null;
  /** The Time Spent tab's query, when `#/agents/time` is the address; null elsewhere. */
  time: TimeQuery | null;
}) {
  /** Off the board: Costs, Performance or Time Spent. The board's polls and its head line rest there. */
  const onCosts = () => props.costs !== null || props.performance !== null || props.time !== null;
  const tab = (): AgentsTab => (props.costs ? "costs" : props.performance ? "performance" : props.time ? "time" : "board");
  // Back on a tab from the board, the filter you left it with.
  createEffect(() => props.costs && (lastCosts = props.costs));
  createEffect(() => props.performance && (lastPerf = props.performance));
  createEffect(() => props.time && (lastTime = props.time));
  const [costsTick, setCostsTick] = createSignal(0);
  const [filter, setFilter] = createSignal<BoardFilter | null>(null);
  const [query, setQuery] = createSignal("");
  const [limit, setLimit] = createSignal(BOARD_PAGE);
  const list = createSessionListState();
  const [renaming, setRenaming] = createSignal<string | null>(null);
  const [trees, setTrees] = createSignal<ReadonlyMap<string, WorktreeStatus[]>>(new Map());
  const treesOf = (path: string) => trees().get(path);

  // A new chip or search starts at the top of the list again.
  createEffect(on([filter, query], () => setLimit(BOARD_PAGE), { defer: true }));

  const rows = createMemo(() => boardRows(props.sessions ?? [], props.agents.data(), busyOf));

  /** The linked team's key and parent session, as one string so the effect below fires on a change of VALUE. */
  const linked = createMemo(() => {
    const key = props.focusTeam;
    const t = key ? teamForLink(props.agents.data(), key) : null;
    return t ? `${teamKey(t)}\n${t.parentPath}` : null;
  });
  const pinned = () => linked()?.split("\n")[1] ?? null;

  const shown = createMemo(() => visibleRows(rows(), { filter: filter(), query: query(), treesOf, pinned: pinned() }));
  /** Every shown row in the project page's groups; each group's count covers all its rows, drawn or not. */
  const groups = createMemo(() => boardGroups(shown(), props.now));
  /** What draws: the open groups a page at a time over all of them, Landed its own pages once opened, and the
      linked team's session wherever it groups. */
  const paged = createMemo(() => pageGroups(groups(), { limit: limit(), landed: list.landedOpen() ? list.landedShown() : 0, pinned: pinned() }));
  /** The drawn rows, in order: what the worktrees and spend polls name. */
  const drawn = createMemo(() => paged().groups.flatMap((g) => g.shown));
  const byPath = createMemo(() => new Map(drawn().map((r) => [r.session.path, r])));
  /** Keys, not groups: a poll hands back fresh row objects, and a group keyed by its key keeps its DOM (and a rename field's focus). */
  const groupKeys = createMemo(() => drawnGroupKeys(paged().groups), undefined, { equals: sameList });

  /**
   * Which sessions the worktrees request names. The rendered rows — except under Unmerged, which
   * needs a reading to decide what renders at all, so it asks for the default scope instead.
   * A string, so the poll below restarts only when the SET changes, never on a fresh list.
   */
  const treesKey = createMemo(() =>
    onCosts() ? "" : worktreePathsKey(filter() === "unmerged" ? sortRows(hereRows(rows().filter(inDefaultScope), remote)).slice(0, limit()) : drawn(), remote),
  );
  const readTrees = async (key: string) => {
    if (!key || document.hidden) return;
    try {
      const res = await fetchWorktrees(key.split(","));
      if (treesKey() !== key) return; // the rows moved on while this was in flight
      setTrees((prev) => {
        const next = new Map(prev);
        for (const s of res.sessions) next.set(s.sessionPath, s.trees);
        return next;
      });
    } catch {
      // No route yet (an older server), or git trouble: the readings stay unread, nothing says so.
    }
  };
  createEffect(
    on(treesKey, (key) => {
      void readTrees(key);
      const reads = pollReads();
      const t = setInterval(() => void reads.run(() => readTrees(key)), WORKTREES_POLL_MS);
      onCleanup(() => {
        reads.stop();
        clearInterval(t);
      });
    }),
  );

  // Spend, all of it from the usage ledger: today's for the head, and each shown row's total (its own and its workers').
  const today = createPoll(() => getUsageToday(browserZone()), USAGE_POLL_MS);
  const [spends, setSpends] = createSignal<ReadonlyMap<string, number>>(new Map());
  /** The rendered rows' session ids, as one string: the poll restarts only when the SET changes. */
  const spendKey = createMemo(() => (onCosts() ? "" : spendIdsKey(drawn(), remote)));
  const readSpends = async (key: string) => {
    if (!key || document.hidden) return;
    try {
      const res = await getUsageSessions(key.split(","));
      if (spendKey() !== key) return;
      setSpends(sessionSpends(res));
    } catch {
      // The helper starting or down: the chips stay as they were; the Costs tab says why.
    }
  };
  createEffect(
    on(spendKey, (key) => {
      void readSpends(key);
      const reads = pollReads();
      const t = setInterval(() => void reads.run(() => readSpends(key)), USAGE_POLL_MS);
      onCleanup(() => {
        reads.stop();
        clearInterval(t);
      });
    }),
  );

  // Tokens a minute (§app.insights/session-token-rate): the app's agents poll asks for them only while
  // the board is shown (the poll itself pauses while the tab is hidden); entering the board asks at once.
  createEffect(() => {
    if (onCosts()) return;
    onCleanup(wantAgentsTokens());
    if (!untrack(() => props.agents.data()?.tokensAsked)) props.agents.refetch();
  });
  // Every row's means at once, worked out again only when the answer's tokens read differently and on
  // one 30 s tick, the sidebar's rule: only while a shown row has tokens and the tab is visible.
  const [tabVisible, setTabVisible] = createSignal(!document.hidden);
  const onVisibility = () => setTabVisible(!document.hidden);
  document.addEventListener("visibilitychange", onVisibility);
  onCleanup(() => document.removeEventListener("visibilitychange", onVisibility));
  const [rateClock, setRateClock] = createSignal(0);
  const readRates = rateReader();
  /** The same Map while the tokens read the same within a step: an identical poll redraws nothing. */
  const rates = createMemo(() => readRates(props.agents.data()?.tokens, rateClock(), Date.now()));
  const rateTicking = createMemo(() => {
    if (onCosts() || !tabVisible()) return false;
    const t = props.agents.data()?.tokens;
    return !!t && drawn().some((r) => t[r.session.id] !== undefined);
  });
  createEffect(() => {
    if (!rateTicking()) return;
    const t = setInterval(() => setRateClock((n) => n + 1), 30_000);
    onCleanup(() => clearInterval(t));
  });

  const totals = createMemo(() => boardTotals(rows().filter(inDefaultScope), trees().values(), today.data()));
  const counts = createMemo(() => filterCounts(rows(), treesOf));

  /** The link, once its session's row is on the board: a team found before the list loads waits for it. */
  const linkReady = createMemo(() => {
    const v = linked();
    return v && byPath().has(v.split("\n")[1]!) ? v : null;
  });
  // A linked session in the folded Landed group: Landed opens, so its row is there to bring into view.
  createEffect(() => {
    const p = pinned();
    if (p && groups().find((g) => g.key === "landed")?.items.some((r) => r.session.path === p)) list.setLandedOpen(true);
  });
  // Open the linked team's session's pane on Agents and bring its row into view, once per link:
  // polls don't open it again.
  let focused: string | null = null;
  createEffect(
    on(linkReady, (v) => {
      const key = props.focusTeam;
      if (!v || !key || key === focused) return;
      focused = key;
      const row = byPath().get(v.split("\n")[1]!);
      if (!row) return;
      props.onOpenAgents(row.session.path);
      requestAnimationFrame(() => document.getElementById(`board-row-${row.session.id}`)?.scrollIntoView({ block: "nearest" }));
    }),
  );

  const ctx: BoardRowCtx = {
    get now() {
      return props.now;
    },
    list,
    treesOf,
    renaming: (p) => renaming() === p,
    setRenaming,
    onRefresh: (p) => {
      props.onRefresh();
      if (p && remote(p)) props.onReadPeers();
    },
    onArchiveChanged: (p, a) => props.onArchiveChanged(p, a),
    onOpenSubagents: (p) => props.onOpenSubagents(p),
    get detailsPath() {
      return props.detailsPath;
    },
    onOpenDetails: (p) => props.onOpenDetails(p),
    onOpenAgents: (p) => props.onOpenAgents(p),
    spendOf: (sid) => spends().get(sid) ?? null,
    rateOf: (id) => rates().get(id),
    /** A missing `tokens` means an older server only on an answer that asked for them. */
    get tokensReported() {
      const d = props.agents.data();
      return !d?.tokensAsked || d.tokens !== undefined;
    },
  };

  /** Where a session belongs, its row's third line; the row says whether it shows an extension's labels. */
  const where = (s: SessionSummary) => (labels: boolean) => whereLine(s, (x) => cwdLabel(x, home()), labels);

  /** The host the host filter narrows the board (and the session list) to, by name; null for All. */
  const narrowedTo = createMemo(() => {
    const f = activeHostFilter();
    return f === null ? null : hostFilterLabel(f);
  });
  /** Whose spend and unmerged the totals name: this host's alone as ever, named beside other hosts' rows under All
      hosts, none when the board is narrowed to another host. */
  const totalsHere = (): string | false | undefined => {
    if (!hostFilterShown()) return undefined;
    const f = activeHostFilter();
    return f === null ? selfLabel() : f === SELF_FILTER ? undefined : false;
  };
  const meta = () => (props.sessions ? totalsLine(totals(), totalsHere()) : undefined);
  const metaTitle = () =>
    hostFilterShown()
      ? `Sessions working and sessions live on the board, whichever host they're on; what ${selfLabel()} has spent since midnight at API prices (every call, subscriptions included); and unmerged branches in ${selfLabel()}'s worktrees read so far.`
      : "Sessions working, sessions live, what this device has spent since midnight at API prices (every call, subscriptions included), and unmerged branches in the worktrees read so far.";

  const emptyLine = () => {
    const t = totals();
    const f = filter();
    const live = t.live === 0 ? "No session is live right now." : `${t.live} ${t.live === 1 ? "session" : "sessions"} live.`;
    if (query().trim()) return { title: `${live} Nothing matches ${quoted(query().trim())}.`, body: f ? "Clear the search or the filter to see more." : "Clear the search to see the board again." };
    if (f === "live") return { title: live, body: "Sessions show up here while a pi runs them." };
    if (f) return { title: `${live} ${BOARD_EMPTY[f]}`, body: "Clear the filter to see the board again." };
    return { title: `${live} Nothing started in Sova is open.`, body: "Sessions that run, and the ones you start here, show up until you archive them." };
  };

  return (
    <InsightsPage
      title="Agents"
      meta={onCosts() && meta() ? <span title={metaTitle()}>{meta()}</span> : undefined}
      refreshLabel="Refresh Agents"
      onRefresh={() => {
        props.agents.refetch();
        props.onRefresh();
        props.onReadPeers();
        today.refetch();
        if (onCosts()) setCostsTick((n) => n + 1);
        else {
          void readTrees(treesKey());
          void readSpends(spendKey());
        }
      }}
      error={props.agents.error()}
      errorTitle="Couldn't load agents."
      busy={!props.sessions && props.agents.pending()}
      titleRef={props.titleRef}
      class="agents-page"
    >
      <AgentsTabs tab={tab()} />
      <Show when={props.costs}>{(q) => <CostsTab query={q()} sessions={props.hereSessions} now={props.now} tick={costsTick()} />}</Show>
      <Show when={props.performance}>{(q) => <PerformanceTab query={q()} now={props.now} tick={costsTick()} />}</Show>
      <Show when={props.time}>{(q) => <TimeTab query={q()} sessions={props.hereSessions} now={props.now} tick={costsTick()} />}</Show>
      <Show when={!onCosts()}>
      <div class="agents-tabpanel" id="agents-tabpanel" role="tabpanel" aria-labelledby="agents-tab-board">
      <Show when={props.sessions} fallback={<ListSkeleton groups={1} rows={3} />}>
        <div class="board-bar">
          <div class="board-bar-top">
            <label class="search board-search">
              <Icon name="search" small />
              <span class="visually-hidden">Search sessions</span>
              <input
                class="input"
                type="search"
                placeholder="Search title, gist, path, branch"
                value={query()}
                onInput={(e) => setQuery(e.currentTarget.value)}
                onKeyDown={(e) => {
                  if (e.key !== "Escape" || !query()) return;
                  e.preventDefault();
                  setQuery("");
                }}
              />
            </label>
            {/* The session list's host menu, the same choice: it narrows both lists, and shows here at every width. */}
            <Show when={hostFilterShown()}>
              <MeshHostMenu value={activeHostFilter()} onChange={chooseHostFilter} bar />
            </Show>
          </div>
          <div class="board-filters" role="group" aria-label="Filter sessions">
            <For each={BOARD_FILTERS}>
              {(f) => (
                <button
                  type="button"
                  class="board-filter"
                  aria-pressed={filter() === f.id ? "true" : "false"}
                  title={f.id === "unmerged" && hostFilterShown() ? "This host's worktrees only" : undefined}
                  onClick={() => setFilter((cur) => (cur === f.id ? null : f.id))}
                >
                  <Show when={filter() === f.id}>
                    <Icon name="check" small />
                  </Show>
                  {f.label}
                  <span class="board-filter-count text-num">{counts()[f.id]}</span>
                </button>
              )}
            </For>
          </div>
          {/* The count and the totals, directly above the board: on this tab the totals are never in the head. */}
          <div class="board-caption">
            <p class="board-count-line" aria-live="polite">
              {shown().length} {shown().length === 1 ? "session" : "sessions"}
              {narrowedTo() ? ` on ${narrowedTo()}` : ""}
              {filter() ? "" : query().trim() ? (narrowedTo() ? "" : " across every session") : " live or open in Sova"}
            </p>
            <Show when={meta()}>
              <p class="board-totals" title={metaTitle()}>
                {meta()}
              </p>
            </Show>
          </div>
        </div>

        <Show
          when={drawn().length > 0 || groups().length > 0}
          fallback={
            <div class="card">
              <div class="empty">
                <Icon name="worker" class="empty-mark" />
                <p class="empty-title">{emptyLine().title}</p>
                <p class="empty-body">{emptyLine().body}</p>
              </div>
            </div>
          }
        >
          {/* The project page's groups and rows (components/SessionList.tsx): each group's name and count beside its
              card on a wide board, above it on a narrow one; Landed folded to one line. */}
          <div class="psess board-groups">
            <For each={groupKeys().filter((k) => k !== "landed")}>
              {(key) => {
                const group = () => paged().groups.find((g) => g.key === key);
                return (
                  <SessionGroup group={key} name={group()?.name ?? ""} count={group()?.count ?? ""}>
                    <SessionRows items={group()?.shown ?? []} by={byKey}>
                      {(r) => <SessionBoardRow row={r()} ctx={ctx} group={key} whereLine={where(r().session)} />}
                    </SessionRows>
                  </SessionGroup>
                );
              }}
            </For>
            {/* Before Landed: the rows it brings in list in the groups above. */}
            <Show when={paged().more > 0}>
              <button type="button" class="button board-more-rows" onClick={() => setLimit((n) => n + BOARD_PAGE)}>
                Show {Math.min(BOARD_PAGE, paged().more)} More
              </button>
            </Show>
            <Show when={paged().groups.find((g) => g.key === "landed")}>
              {(landed) => {
                const fold = () => {
                  const l = latestLanded(landed());
                  return landedFoldWords(l ? { title: l.title, when: l.landedAt ? relativeTime(l.landedAt, props.now) : "" } : undefined, landed().items.length);
                };
                return (
                  <LandedGroup state={list} count={landed().count} fold={fold()} items={landed().items} by={byKey}>
                    {(r) => <SessionBoardRow row={r()} ctx={ctx} group="landed" whereLine={where(r().session)} />}
                  </LandedGroup>
                );
              }}
            </Show>
          </div>
        </Show>
      </Show>
      </div>
      </Show>
    </InsightsPage>
  );
}

/** A row's key in its group: its path, so a poll's fresh row object keeps its DOM. */
const byKey = (r: BoardRow) => r.session.path;

const sameList = <T,>(a: readonly T[], b: readonly T[]) => a.length === b.length && a.every((x, i) => x === b[i]);

/** Each chip's absence, in words, after the live fact. */
const BOARD_EMPTY: Record<Exclude<BoardFilter, "live">, string> = {
  "needs-you": "Nothing is waiting on you.",
  "has-workers": "No session has workers.",
  unmerged: "No unmerged branch in the worktrees read so far.",
  archived: "Nothing is archived.",
};
