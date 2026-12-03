import { createEffect, createMemo, createSignal, For, on, onCleanup, Show, untrack } from "solid-js";
import type { ContextInfo, SessionSummary, WorktreeStatus } from "../../shared/protocol";
import { type AgentsAnswer, fetchWorktrees, getUsageSessions, getUsageToday } from "../lib/api";
import { wantAgentsTokens } from "../lib/agents-feed";
import {
  BOARD_FILTERS,
  BOARD_PAGE,
  type BoardFilter,
  boardGroups,
  type BoardGroupKey,
  type BoardRow,
  boardRows,
  boardTotals,
  contextPercent,
  drawnGroupKeys,
  filterCounts,
  inDefaultScope,
  latestLanded,
  pageGroups,
  rateCell,
  type RowRate,
  rateReader,
  rowStateWord,
  sameRateCell,
  sortRows,
  teamChips,
  teamForLink,
  totalsLine,
  visibleRows,
  whereLine,
  sessionSpends,
  spendLine,
  workersFact,
  WORKTREES_POLL_MS,
  worktreePathsKey,
} from "../lib/agents-board";
import { isFinished, isQuiet, landedFoldWords, rowLand } from "../lib/project-sessions";
import { compactModel, relativeTime, tildePath } from "../lib/format";
import { browserZone, costsHref, type CostsQuery, DEFAULT_COSTS_QUERY } from "../lib/cost-history";
import { agentsHref, teamKey } from "../lib/insights";
import { hostOf } from "../lib/mesh";
import { createPoll, type Poll } from "../lib/poll";
import { renameSession } from "../lib/session-actions";
import { archiveBlockReason } from "../lib/archive-block";
import { quoted } from "../lib/session-groups";
import { summaryLineOf, summaryTitleOf } from "../lib/summary-row";
import { home, localRunning, sessionContext } from "../lib/ui-state";
import { capTitle } from "../lib/workers";
import "../agents-board.css";
import { RowMenu } from "./SessionRowMenu";
import { CostsTab } from "./CostsTab";
import { PerformanceTab } from "./PerformanceTab";
import { TimeTab } from "./TimeTab";
import { DEFAULT_TIME_QUERY, type TimeQuery, timeHref } from "../lib/time-totals";
import { DEFAULT_PERF_QUERY, type PerfQuery, perfHref } from "../lib/perf";
import { InsightsPage, ListSkeleton } from "./InsightsPage";
import {
  BranchLines,
  ContextFact,
  CountFact,
  createRowLand,
  createSessionListState,
  Fact,
  FactsLine,
  LandedGroup,
  QUIET_TITLE,
  SessionActivity,
  SessionGroup,
  SessionLine,
  SessionRow,
  SessionRows,
  type SessionListState,
  SessionTitle,
} from "./SessionList";
import { TitleField } from "./TitleField";
import { sessionHref } from "./Sidebar";
import { Icon } from "./ui";

/** What a row needs from the page: the shared state and the gestures that reach past the board. */
interface BoardCtx {
  now: number;
  renaming(path: string): boolean;
  setRenaming(path: string | null): void;
  onRefresh(): void;
  onArchiveChanged(path: string, archived: boolean): void;
  onOpenSubagents(path: string): void;
  /** The session whose Session details pane is open beside the board, if any. */
  detailsPath: string | null;
  onOpenDetails(path: string): void;
  /** That session's Session details pane, on its Agents tab: a team chip's click. */
  onOpenAgents(path: string): void;
  /** USD its workers have spent (the usage ledger), when above zero; null before the answer. */
  spendOf(sessionId: string): number | null;
  /** Its tokens a minute (§app.insights/session-token-rate), by session id, read once per answer and 30 s step; none when idle. */
  rateOf(sessionId: string): RowRate | undefined;
  /** The server sends per-session tokens at all (an older one doesn't). */
  tokensReported: boolean;
  /** The list's own state: open branch lists, the open branch summary, Landed open. */
  list: SessionListState;
  /** The worktrees poll's reading of a session's trees (each branch's commits ahead, for Land's confirm). */
  treesOf(path: string): WorktreeStatus[] | undefined;
}

/** Spend moves with every call, but a minute is fresh enough for a head figure and a row's spend line. */
const USAGE_POLL_MS = 60_000;

/** A turn in flight as this tab knows it, newer than the list (the sidebar's rule). */
const busyOf = (s: SessionSummary) => !s.live && !!(localRunning()[s.path] ?? s.busy);

/** The row's context fill: the open session's live value wins over the list's tail value. */
function contextOf(s: SessionSummary): ContextInfo | null {
  const live = sessionContext()[s.path];
  if (live === "compacted") return null;
  if (live) return live;
  return s.context && s.context.window ? s.context : null;
}

/**
 * One session, drawn as a project's Sessions row: its title (the row's link), why it needs you or its summary, where
 * it belongs; its activity and age; its branches in words, with Land on the one that reads Ready to land; Session
 * details and the ⋯ menu; then its facts (context, model, open questions, workers, team chips). Its spend is the
 * activity cell's third line.
 */
function BoardRowView(props: { row: BoardRow; ctx: BoardCtx; group: BoardGroupKey }) {
  const r = () => props.row;
  const s = () => r().session;
  const now = () => props.ctx.now;
  const detailsOpen = () => props.ctx.detailsPath === s().path;
  /** Archive/Unarchive: only for what you started in Sova, or already archived; the reason when it can't. */
  const archive = () => {
    const x = s();
    if (!x.archived && x.origin !== "web") return null;
    const reason = archiveBlockReason({ ...x, busy: busyOf(x) });
    return { label: x.archived ? "Unarchive" : "Archive", blocked: reason ? `Can't archive: ${reason}.` : null };
  };
  const saveTitle = async (title: string | null) => {
    props.ctx.setRenaming(null);
    if (await renameSession(s(), title)) props.ctx.onRefresh();
  };
  const teams = createMemo(() => teamChips(r().teams));
  /** Its tokens a minute: redrawn only when the words change. */
  const rate = createMemo(() => rateCell(s(), props.ctx.rateOf(s().id), { reported: props.ctx.tokensReported, remote: hostOf(s().path) !== null }), undefined, {
    equals: sameRateCell,
  });
  const working = () => r().state === "working";
  /** Finished: every branch landed, removed or already in its target (the Landed group). */
  const landed = createMemo(() => isFinished(r().branches.map((b) => b.stage)));
  // The ring means idle and worth a look: a working or finished session never carries it.
  const quiet = () => !working() && !landed() && isQuiet(r().lastActive, now());
  /** The activity cell's title: the quiet words, and why no figure shows (no output lately, another host, a terminal pi). */
  const activityTitle = () => [quiet() ? QUIET_TITLE : "", rate().figure ? "" : rate().title, `Last active ${s().lastActiveAt}`].filter(Boolean).join("\n");
  // Land: the project row's, driven by the branch's own facts, with its confirm; never while the session works.
  // Its commits past its base come from the worktrees poll, so the confirm says "Land 2 Commits" as the project page's does.
  const land = createRowLand({
    ready: () => (working() ? undefined : rowLand(r().branches)),
    ahead: (b) => props.ctx.treesOf(s().path)?.find((t) => t.exists && t.branch === b.branch)?.ahead,
    onLanded: () => props.ctx.onRefresh(),
  });
  const where = () => whereLine(s(), (p) => tildePath(p, home()));
  const ctxPct = () => contextPercent(contextOf(s()));
  const model = () => compactModel(s().model);
  const questions = () => s().align?.openQuestions ?? 0;
  const workers = () => workersFact(r());
  /** The activity cell's third line: what the session and its workers have spent, "$0.29 spent". */
  const spent = () => spendLine(props.ctx.spendOf(s().id));
  /** A finished row keeps only what may still run: its workers and its teams (its spend stays in the activity cell). */
  const own = () => !landed() && (ctxPct() !== null || !!model() || questions() > 0);
  const hasFacts = () => own() || !!workers() || teams().shown.length > 0;

  return (
    <SessionRow
      class="board-row"
      id={`board-row-${s().id}`}
      quiet={quiet()}
      ref={land.rowRef}
      main={
        <>
          <Show
            when={props.ctx.renaming(s().path)}
            fallback={
              <SessionTitle title={s().title} href={sessionHref(s().path)} hover={s().originalTitle ? `${s().title}\nOriginally ${quoted(s().originalTitle!)}` : s().title}>
                {s().title}
                {/* The group's name shows the state; this says it to a screen reader. */}
                <span class="visually-hidden">, {rowStateWord(r(), props.group)}</span>
              </SessionTitle>
            }
          >
            <div class="board-rename">
              <TitleField
                initial={s().title}
                label={`Rename ${quoted(s().title)}`}
                describedBy={`board-rename-hint-${s().id}`}
                blurSaves
                onDone={(t) => void saveTitle(t)}
                onCancel={() => props.ctx.setRenaming(null)}
              />
              <p class="text-caption text-muted" id={`board-rename-hint-${s().id}`}>
                Kept in Sova only. Empty restores {quoted(s().originalTitle ?? s().title)}.
              </p>
            </div>
          </Show>
          {/* A session that needs you says why, in place of its summary. */}
          <Show when={r().state === "needs-you" && r().reason} fallback={<SessionLine text={summaryLineOf(s())} none="No summary yet" title={summaryTitleOf(s()) || undefined} />}>
            {(why) => <SessionLine text={why()} title={why()} class="board-reason" />}
          </Show>
          <SessionLine kind="by" text={where()} title={s().cwd} class="board-where" />
        </>
      }
      activity={
        <>
          <SessionActivity rate={rate().figure ? rate() : null} quiet={quiet()} landed={landed()} lastActive={r().lastActive} createdAt={s().createdAt} now={now()} />
          <Show when={spent()}>
            {(t) => (
              <span class="board-spend" title={`${t()}: this session and its workers at any depth, at API prices`}>
                {t()}
              </span>
            )}
          </Show>
        </>
      }
      activityTitle={activityTitle()}
      branches={
        <BranchLines
          state={props.ctx.list}
          id={s().id}
          branches={r().branches}
          now={now()}
          path={s().path}
          cwd={s().cwd}
          tracked={(b) => !!s().branches?.some((x) => x.branch === b && x.exists)}
          onChanged={() => props.ctx.onRefresh()}
        />
      }
      actions={
        <>
          {land.Button()}
          <button
            type="button"
            class="button button-icon button-ghost board-act-details"
            aria-label={`Session details of ${quoted(s().title)}`}
            aria-controls="session-pane"
            aria-expanded={detailsOpen() ? "true" : "false"}
            title="Session details"
            onClick={() => props.ctx.onOpenDetails(s().path)}
          >
            <Icon name="info" />
          </button>
          <RowMenu row={r()} ctx={props.ctx} archive={archive()} />
        </>
      }
      facts={
        <Show when={hasFacts()}>
          <FactsLine>
            <Show when={!landed() && contextOf(s())}>{(c) => <ContextFact info={c()} />}</Show>
            <Show when={!landed() && model()}>
              {(m) => (
                <Fact title={s().model ?? undefined} class="board-model">
                  {m()}
                </Fact>
              )}
            </Show>
            <Show when={!landed() && questions() > 0}>
              <CountFact n={questions()} label={`open ${questions() === 1 ? "question" : "questions"}`} />
            </Show>
            <Show when={workers()}>
              {(w) => (
                <Fact title="Workers working and workers in all, at any depth">
                  {w().figure} <i class="psess-fl">{w().word}</i>
                </Fact>
              )}
            </Show>
            <Show when={teams().shown.length > 0}>
              <Fact class="board-teams">
                <For each={teams().shown}>
                  {(t) => (
                    <a
                      class="chip chip-count board-team"
                      href={agentsHref(teamKey(t))}
                      title={t.objective ? capTitle(`${t.name}: ${t.objective}`) : t.name}
                      onClick={(e) => {
                        if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
                        e.preventDefault();
                        props.ctx.onOpenAgents(s().path);
                      }}
                    >
                      {t.name}
                    </a>
                  )}
                </For>
                <Show when={teams().rest > 0}>
                  <button
                    type="button"
                    class="chip chip-count board-team board-team-more"
                    aria-label={`${teams().rest} more ${teams().rest === 1 ? "team" : "teams"}: open the Agents tab of ${quoted(s().title)}`}
                    title={`${r().teams.length} teams`}
                    onClick={() => props.ctx.onOpenAgents(s().path)}
                  >
                    +{teams().rest}
                  </button>
                </Show>
              </Fact>
            </Show>
          </FactsLine>
        </Show>
      }
      notes={land.Notes()}
    />
  );
}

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
  sessions: SessionSummary[] | undefined;
  now: number;
  /** Team a `#/agents/<teamKey>` link names: its session stays on the board and its pane opens on Agents. */
  focusTeam: string | null;
  titleRef?(el: HTMLHeadingElement): void;
  onRefresh(): void;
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
    onCosts() ? "" : worktreePathsKey(filter() === "unmerged" ? sortRows(rows().filter(inDefaultScope)).slice(0, limit()) : drawn()),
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
      const t = setInterval(() => void readTrees(key), WORKTREES_POLL_MS);
      onCleanup(() => clearInterval(t));
    }),
  );

  // Spend, all of it from the usage ledger: today's for the head, and each shown row's total (its own and its workers').
  const today = createPoll(() => getUsageToday(browserZone()), USAGE_POLL_MS);
  const [spends, setSpends] = createSignal<ReadonlyMap<string, number>>(new Map());
  /** The rendered rows' session ids, as one string: the poll restarts only when the SET changes. */
  const spendKey = createMemo(() => (onCosts() ? "" : drawn().map((r) => r.session.id).join(",")));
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
      const t = setInterval(() => void readSpends(key), USAGE_POLL_MS);
      onCleanup(() => clearInterval(t));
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

  const ctx: BoardCtx = {
    get now() {
      return props.now;
    },
    list,
    treesOf,
    renaming: (p) => renaming() === p,
    setRenaming,
    onRefresh: () => props.onRefresh(),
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

  const meta = () => (props.sessions ? totalsLine(totals()) : undefined);
  const metaTitle = () =>
    "Sessions working, sessions live, what this device has spent since midnight at API prices (every call, subscriptions included), and unmerged branches in the worktrees read so far.";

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
      <Show when={props.costs}>{(q) => <CostsTab query={q()} sessions={props.sessions} now={props.now} tick={costsTick()} />}</Show>
      <Show when={props.performance}>{(q) => <PerformanceTab query={q()} now={props.now} tick={costsTick()} />}</Show>
      <Show when={props.time}>{(q) => <TimeTab query={q()} sessions={props.sessions} now={props.now} tick={costsTick()} />}</Show>
      <Show when={!onCosts()}>
      <div class="agents-tabpanel" id="agents-tabpanel" role="tabpanel" aria-labelledby="agents-tab-board">
      <Show when={props.sessions} fallback={<ListSkeleton groups={1} rows={3} />}>
        <div class="board-bar">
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
          <div class="board-filters" role="group" aria-label="Filter sessions">
            <For each={BOARD_FILTERS}>
              {(f) => (
                <button
                  type="button"
                  class="board-filter"
                  aria-pressed={filter() === f.id ? "true" : "false"}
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
              {filter() ? "" : query().trim() ? " across every session" : " live or open in Sova"}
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
                      {(r) => <BoardRowView row={r()} ctx={ctx} group={key} />}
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
                    {(r) => <BoardRowView row={r()} ctx={ctx} group="landed" />}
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
