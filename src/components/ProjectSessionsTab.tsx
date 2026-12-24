import { createEffect, createMemo, createResource, createSignal, type JSX, on, onCleanup, Show, useContext } from "solid-js";
import type { CodingWorktree, ProjectWorktrees } from "../../shared/project-overseer";
import type { AttentionDigest, CodingWorktreeHold, SessionSummary } from "../../shared/protocol";
import { type AgentsAnswer, ApiError, codingWorktreeHold, getUsageSessions, getSessionSummaryById, mergeCodingWorktree, removeCodingWorktree, removeCodingWorktreeAnyway, startProjectCoding } from "../lib/api";
import { codingRows, onlyFollowed, rowGestures, type CodingRow } from "../lib/coding-worktrees";
import { pollReads } from "../lib/request-gate";
import { ForKey } from "../lib/for-key";
import { relativeTime, tildePath } from "../lib/format";
import { queueRow } from "../lib/merge-queue";
import { createProjectQueue } from "../lib/project-queue";
import { agentsFeed, wantAgentsTokens } from "../lib/agents-feed";
import { boardRows, rowRates, sessionSpends } from "../lib/agents-board";
import {
  groupName,
  groupCount,
  groupSessions,
  isFinished,
  isQuiet,
  landedFoldWords,
  needsYouIds,
  OLD_DAYS,
  sessionBranches,
  rowLand,
  waitsOnYou,
  type BranchState,
  type SessionFacts,
  type SessionGroupKey,
} from "../lib/project-sessions";
import { unchangedError } from "../lib/unchanged-error";
import { adoptSession, announce, home, toast } from "../lib/ui-state";
import { ActionMenu, type ActionMenuApi } from "./ActionMenu";
import {
  BranchLines,
  createRowLand,
  createSessionListState,
  LandedGroup,
  QUIET_TITLE,
  QuietMark,
  SessionActivity,
  SessionGroup,
  SessionLine,
  SessionRow,
  SessionRows,
  SessionTitle,
  TitleLine,
} from "./SessionList";
import { type BoardRowCtx, busyOf, type ProjectRowParts, SessionBoardRow } from "./SessionBoardRow";
import { rowMenuLabel } from "./SessionRowMenu";
import { RowGlyph } from "./WaitingGlyph";
import type { ProjectOverseer } from "./ProjectOverseerPanel";
import { RemoveAnywayListing } from "./RemoveAnywayListing";
import type { SessionRowActions } from "../lib/session-row-actions";
import { Icon, Placeholder } from "./ui";
import "../project-sessions.css";
import { LabelShowContext } from "../lib/label-show-page";
import { RowLabels, sameLabelItems } from "./ShownLabels";

/** Spend moves with every call; a minute is fresh enough for a row's spend line (the board's poll). */
const USAGE_POLL_MS = 60_000;
/** Tokens a minute show only for a session that wrote in the last 5 minutes (the board's rule). */
const RATE_WINDOW_MS = 5 * 60_000;
const errText = (err: unknown) => (err instanceof ApiError || err instanceof Error ? err.message : String(err));
const sessionHref = (path: string) => `#/s/${encodeURIComponent(path)}`;
/** A coding session nobody has written in yet (New Coding Session, before its first message). */
const UNTITLED_CODING = "Untitled coding session";

/** One row as the tab draws it: the session, what the list knows of it, and its branches in words. */
interface SessionView {
  row: CodingRow;
  s: SessionSummary | undefined;
  branches: BranchState[];
  facts: SessionFacts & { position?: number };
}

/**
 * The project page's Sessions tab (§app.project-overseer/coding-worktrees): every coding session the project started,
 * the overseer's and the operator's, in one list grouped by what needs you first. Each row is one link to its chat,
 * with its state, last activity, summary and branches with their landing state, Land on a ready one, and a ⋯ menu
 * for Remove Worktree (and Merge Branch where the project has no merge queue). New Coding Session sits top right.
 * Rows come from the overseer read (no git), else the session list; each row's branch facts from the branch read,
 * a moment later.
 */
export function SessionsTab(props: {
  po: ProjectOverseer;
  /** The project is archived: New Coding Session is disabled, "Archived". */
  archived?: boolean;
  /** The sidebar's session list: each row's activity, summary, branches and readiness, joined by session id. */
  sessions?: () => readonly SessionSummary[] | undefined;
  /** The attention digest App holds: Needs you is the sidebar's own rule over it. */
  attention?: () => AttentionDigest | undefined;
  /** The rows' controls App gives: Session details beside this page (the info button, the menu's Session Details,
      team chips), Open Subagents, and the list's refresh after a rename, archive or move. */
  rowActions?: SessionRowActions;
}) {
  const po = () => props.po;
  const labelShow = useContext(LabelShowContext);
  const wt = () => po().worktrees.data();
  const rows = createMemo(() => codingRows(po().info.data()?.coding, po().listed(), wt()?.sessions));
  const queue = createProjectQueue(() => po().projectId());
  const unknown = () => !rows().length && !po().info.data() && !wt();

  /** The project's coding sessions in the session list, by id. */
  const listed = createMemo(() => {
    const m = new Map<string, SessionSummary>();
    for (const s of props.sessions?.() ?? []) if (s.project?.kind === "coding" && s.project.projectId === po().projectId()) m.set(s.id, s);
    return m;
  });
  const needs = createMemo(() => {
    const list = [...listed().values()];
    const d = props.attention?.();
    return d ? needsYouIds(d, list) : new Set(list.filter(waitsOnYou).map((s) => s.id));
  });

  // A minute's clock for "active 4m ago" and the Old threshold; groups move only when a read or this changes them.
  const [now, setNow] = createSignal(Date.now());
  const tick = setInterval(() => setNow(Date.now()), 60_000);
  onCleanup(() => clearInterval(tick));

  const views = createMemo((): SessionView[] =>
    rows().map((row) => {
      const s = listed().get(row.sessionId);
      const branches = sessionBranches(row, s, (branch) => {
        const q = queue.info(branch);
        if (!q) return undefined;
        return {
          position: q.position,
          landedAt: q.landed?.at,
          row: queueRow({ status: "active", exists: true, readiness: undefined, branch, queue: q, ...(queue.served() ? { mergeServed: true as const } : {}) }),
        };
      });
      const lastActive = Date.parse(s?.lastActiveAt ?? row.createdAt) || 0;
      const positions = branches.map((b) => b.position).filter((p): p is number => p !== undefined);
      return {
        row,
        s,
        branches,
        facts: {
          needsYou: needs().has(row.sessionId),
          working: row.running || !!s?.busy,
          lastActive,
          stages: branches.map((b) => b.stage),
          ...(positions.length ? { position: Math.min(...positions) } : {}),
        },
      };
    }),
  );
  const groups = createMemo(() => groupSessions(views(), (v) => v.facts, now()));

  /** Which group each row is in: what a screen reader hears after its title. */
  const groupOfId = createMemo(() => new Map(groups().flatMap((g) => g.items.map((v) => [v.row.sessionId, g.key] as const))));
  const groupOf = (v: SessionView): SessionGroupKey => groupOfId().get(v.row.sessionId) ?? "idle";
  /** The Agents board's row for each listed session (state, why it needs you, workers, teams), by session id. */
  const boardOf = createMemo(() => new Map(boardRows([...listed().values()], agentsFeed(), busyOf).map((r) => [r.session.id, r])));

  // Tokens a minute (§app.insights/session-token-rate), the board's rule: a figure only while the session wrote in the
  // last 5 minutes. The app's one agents poll asks for each session's tokens while a row here works or did lately.
  const anyRecent = createMemo(() => views().some((v) => v.facts.working || now() - v.facts.lastActive < RATE_WINDOW_MS));
  createEffect(() => {
    if (anyRecent()) onCleanup(wantAgentsTokens());
  });
  const rates = createMemo(() => rowRates(agentsFeed()?.tokens, now()));

  // Spend (the usage ledger): each listed row's total, its own and its workers', read once a minute.
  const [spends, setSpends] = createSignal<ReadonlyMap<string, number>>(new Map());
  /** The listed rows' session ids, as one string: the poll restarts only when the SET changes. */
  const spendKey = createMemo(() => [...listed().keys()].filter((sid) => rows().some((r) => r.sessionId === sid)).join(","));
  const readSpends = async (key: string) => {
    if (!key || document.hidden) return;
    try {
      const res = await getUsageSessions(key.split(","));
      if (spendKey() !== key) return;
      setSpends(sessionSpends(res));
    } catch {
      // The helper starting or down: the spend lines stay as they were; the Agents page's Costs tab says why.
    }
  };
  createEffect(
    on(spendKey, (key) => {
      void readSpends(key);
      // The minute's re-read is a background read (one waiting at most); the effect's own first read is a click's.
      const reads = pollReads();
      const t = setInterval(() => void reads.run(() => readSpends(key)), USAGE_POLL_MS);
      onCleanup(() => {
        reads.stop();
        clearInterval(t);
      });
    }),
  );

  const [renaming, setRenaming] = createSignal<string | null>(null);
  const actions = () => props.rowActions;
  /** What a row needs from this page: App's gestures (Session details beside this page), and the page's own reads. */
  const rowCtx: BoardRowCtx = {
    get now() {
      return now();
    },
    get list() {
      return list;
    },
    renaming: (p) => renaming() === p,
    setRenaming,
    spendOf: (sid) => spends().get(sid) ?? null,
    rateOf: (sid) => rates().get(sid),
    get tokensReported() {
      const d = agentsFeed() as AgentsAnswer | undefined;
      return !d?.tokensAsked || d.tokens !== undefined;
    },
    get detailsPath() {
      return actions()?.detailsPath ?? null;
    },
    onOpenDetails: (p) => (actions() ? actions()!.onOpenDetails(p) : (location.hash = sessionHref(p))),
    onOpenAgents: (p) => (actions() ? actions()!.onOpenAgents(p) : (location.hash = sessionHref(p))),
    onOpenSubagents: (p) => (actions() ? actions()!.onOpenSubagents(p) : (location.hash = sessionHref(p))),
    onRefresh: () => {
      actions()?.onRefresh();
      po().info.refetch();
    },
    onArchiveChanged: (p, a) => actions()?.onArchiveChanged(p, a),
  };

  const [confirming, setConfirming] = createSignal<string | null>(null);
  const [working, setWorking] = createSignal<string | null>(null);
  const [starting, setStarting] = createSignal(false);
  const [startError, setStartError] = createSignal<string | null>(null);
  const [errors, setErrors] = createSignal<Record<string, string>>({});
  // Held here, above the rows: a refresh of the list rebuilds rows and their branch lines, and which rows show all their
  // branches, an open branch summary and the Landed group's paging must come through that.
  const list = createSessionListState();

  const start = async () => {
    if (starting() || props.archived) return;
    setStarting(true);
    try {
      const r = await startProjectCoding(po().projectId());
      po().info.refetch();
      po().worktrees.refetch();
      // Started, but its mode isn't set: it stays on this page, listed, to be opened and set by hand.
      if (r.modeNotSet) {
        setStartError(r.modeNotSet);
        return;
      }
      setStartError(null);
      toast(r.worktree ? `Coding session started on ${r.worktree.branch}.` : "Coding session started in the project root.");
      // Empty until the operator writes, so the list hides it: the app adopts it, as New Session's.
      const s = await getSessionSummaryById(r.sessionId).catch(() => null);
      if (!s || !adoptSession(s)) location.hash = sessionHref(r.path);
    } catch (x) {
      setStartError(unchangedError(errText(x), "No session was started."));
    } finally {
      setStarting(false);
    }
  };
  const clearError = (id: string) => setErrors(({ [id]: _, ...rest }) => rest);
  const act = async (w: CodingRow, fn: () => Promise<ProjectWorktrees>, done: string) => {
    if (working() || !po().worktrees.fresh()) return;
    setWorking(w.sessionId);
    try {
      po().worktrees.set(await fn());
      po().info.refetch();
      clearError(w.sessionId);
      toast(done);
      announce(done);
    } catch (x) {
      setErrors((e) => ({ ...e, [w.sessionId]: errText(x) }));
    } finally {
      setConfirming(null);
      setWorking(null);
    }
  };
  const retry = () => {
    po().info.refetch();
    po().worktrees.refetch();
  };

  const Row = (rp: { v: () => SessionView }) => {
    const v = rp.v;
    const row = () => v().row;
    const id = () => row().sessionId;
    const title = () => row().title || UNTITLED_CODING;
    const armed = () => confirming() === id();
    // Remove Worktree asks first what the folder holds that git can't bring back (§chat.worktrees/leftovers).
    const [hold] = createResource(
      () => (armed() ? id() : null),
      (sid) => codingWorktreeHold(po().projectId(), sid).catch((x): CodingWorktreeHold => ({ reason: errText(x) })),
    );
    const [listing, setListing] = createSignal(false);
    createEffect(on(armed, (a) => !a && setListing(false)));
    const folder = () => (row().worktree ? tildePath(row().worktree!, home()) : "");
    const gestures = () => rowGestures(row(), po().worktrees.fresh());
    const facts = () => (row().facts && row().state !== undefined ? (row() as CodingRow & CodingWorktree) : null);
    /** The project's own third line: who started it, never the project's name (this page is the project). */
    const by = () => (row().playbook ? "Project verbs playbook run" : row().startedBy === "overseer" ? "Started by the overseer" : null);
    const ByLine = () => (
      <>
        <SessionLine kind="by" text={by()} />
        <Show when={!row().branch && row().inRoot}>{(why) => <span class="psess-by">In the project root: {why()}</span>}</Show>
      </>
    );
    // Land asks first, with the Worktrees window's own confirm ("Land 2 Commits" / Not Yet): Land is your approval to
    // send the branch to its target, and one press in a dense list is easy to make by accident.
    const landOpts = {
      /** Its commits past its base, when the branch read has them for this branch. */
      ahead: (b: BranchState) => (row().branch === b.branch && row().facts ? row().ahead : undefined),
      target: () => row().target ?? undefined,
      busy: () => !!working(),
      onBusy: (on: boolean) => setWorking(on ? id() : null),
      onLanded: () => {
        po().worktrees.refetch();
        clearError(id());
      },
      onError: (message: string) => setErrors((e) => ({ ...e, [id()]: message })),
    };
    const merges = () => !queue.served() && gestures().merge !== false;
    const removes = () => gestures().remove !== false;
    /** The project's own ⋯ items: Merge Branch where the project has no merge queue, Remove Worktree…. */
    const items = (menu: ActionMenuApi) => (
      <>
        <Show when={merges()}>
          <menu.Item
            label="Merge Branch"
            aria={`Merge Branch: ${row().branch} into ${row().target}`}
            icon={<Icon name="branch" small />}
            description={`${row().branch} into ${row().target}`}
            disabled={(gestures().merge || undefined) ?? (working() ? "Working" : undefined)}
            onRun={() => void act(row(), () => mergeCodingWorktree(po().projectId(), id()), `Merged ${row().branch} into ${row().target}.`)}
          />
        </Show>
        <Show when={removes()}>
          <menu.Item
            label="Remove Worktree…"
            aria={`Remove Worktree: ${title()}`}
            icon={<Icon name="trash" small />}
            disabled={(gestures().remove || undefined) ?? (working() ? "Working" : undefined)}
            onRun={() => setConfirming(id())}
          />
        </Show>
      </>
    );
    const Notes = () => (
      <>
        <Show when={errors()[id()]}>{(e) => <p class="field-error psess-note">{e()}</p>}</Show>
        <Show when={armed() && facts() && po().worktrees.fresh()}>
          <div class="person-confirm psess-note" role="group" aria-label="Remove worktree">
            <Show
              when={listing() && hold()?.removeAnyway}
              fallback={
                <Show
                  when={hold()?.reason}
                  fallback={
                    <p class="orgs-line">
                      <Show
                        when={row().merged}
                        fallback={
                          <Show
                            when={onlyFollowed(row())}
                            fallback={
                              <>
                                The folder <span class="orgs-mono">{folder()}</span> goes away. The branch <span class="orgs-mono">{row().branch}</span> keeps its commits, and the session and its transcript stay.
                              </>
                            }
                          >
                            The folder <span class="orgs-mono">{folder()}</span> and the branch <span class="orgs-mono">{row().branch}</span>, which has no commits of its own, go away. The session and its transcript stay.
                          </Show>
                        }
                      >
                        The folder <span class="orgs-mono">{folder()}</span> and the merged branch <span class="orgs-mono">{row().branch}</span> go away. The session and its transcript stay.
                      </Show>
                    </p>
                  }
                >
                  {(r) => <p class="orgs-line">{r()}</p>}
                </Show>
              }
            >
              {(a) => <RemoveAnywayListing listing={a()} home={home()} />}
            </Show>
            <div class="button-row">
              <Show
                when={listing() && hold()?.removeAnyway}
                fallback={
                  <Show
                    when={!hold()?.reason}
                    fallback={
                      <Show when={hold()?.removeAnyway}>
                        <button type="button" class="button button-sm button-destructive" onClick={() => setListing(true)}>
                          Remove Anyway
                        </button>
                      </Show>
                    }
                  >
                    <button
                      type="button"
                      class="button button-sm button-destructive"
                      aria-disabled={working() || hold.loading ? "true" : undefined}
                      onClick={() => !hold.loading && void act(row(), () => removeCodingWorktree(po().projectId(), id()), "Worktree removed.")}
                    >
                      Remove Worktree
                    </button>
                  </Show>
                }
              >
                {(a) => (
                  <button
                    type="button"
                    class="button button-sm button-destructive"
                    aria-disabled={working() ? "true" : undefined}
                    onClick={() => void act(row(), () => removeCodingWorktreeAnyway(po().projectId(), id(), a().digest), "Worktree removed.")}
                  >
                    Delete and Remove Worktree
                  </button>
                )}
              </Show>
              <button type="button" class="button button-sm button-ghost" onClick={() => (listing() ? setListing(false) : setConfirming(null))}>
                {listing() ? "Back" : "Cancel"}
              </button>
            </div>
          </div>
        </Show>
      </>
    );
    /** The board's row for this session, with the project's own branches (its queue reading); none when this device's
        list doesn't hold the session. */
    const board = createMemo(() => {
      const b = boardOf().get(id());
      return b ? { ...b, branches: v().branches } : undefined;
    });
    const page: ProjectRowParts = {
      /** The group's name where it says more than the row's own word, or where the two pages group it differently. */
      get stateWord() {
        const g = groupOf(v());
        const b = board();
        return g !== "ready" && g !== "old" && g !== "landed" && b?.state === g ? b.word : groupName(g, queue.served());
      },
      get by() {
        return <ByLine />;
      },
      get needsYou() {
        return v().facts.needsYou;
      },
      get working() {
        return v().facts.working;
      },
      land: landOpts,
      get menu() {
        return merges() || removes() ? items : undefined;
      },
      get notes() {
        return <Notes />;
      },
      onBranchesChanged: () => po().worktrees.refetch(),
    };
    return (
      <Show when={board()} fallback={<ReducedRow v={v} title={title()} land={landOpts} items={merges() || removes() ? items : undefined} by={<ByLine />} notes={<Notes />} />}>
        {(b) => <SessionBoardRow row={b()} ctx={rowCtx} group={groupOf(v())} page={page} />}
      </Show>
    );
  };

  /**
   * A row for a session this device's list doesn't hold (run on another host, or not listed yet): its title, age and
   * branches, Land, and the project's own ⋯ items; no glyph, no summary, no session actions.
   */
  const ReducedRow = (rp: {
    v: () => SessionView;
    title: string;
    land: Omit<Parameters<typeof createRowLand>[0], "ready">;
    items?: (menu: ActionMenuApi) => JSX.Element;
    by: JSX.Element;
    notes: JSX.Element;
  }) => {
    const v = rp.v;
    const row = () => v().row;
    const landed = () => isFinished(v().facts.stages);
    const quiet = () => !v().facts.working && !landed() && isQuiet(v().facts.lastActive, now());
    const landing = createRowLand({ ready: () => (v().facts.working ? undefined : rowLand(v().branches)), ...rp.land });
    // The labels extensions show on sessions (lib/label-show), from the page's own row of this session on any computer,
    // else from the overseer's record of it (read with the page's label pairs).
    const labels = createMemo(() => labelShow.rowItemsFor(row().sessionId, row().labels), [], { equals: sameLabelItems });
    return (
      <SessionRow
        class="board-row"
        quiet={quiet()}
        ref={landing.rowRef}
        main={
          <>
            <TitleLine lead={<RowGlyph context={null} questions={0} />}>
              <SessionTitle title={rp.title} href={row().path ? sessionHref(row().path!) : undefined} onClick={(e) => !row().title && openUntitled(e, row().sessionId)} />
            </TitleLine>
            {rp.by}
            <RowLabels items={labels()} />
          </>
        }
        activityTitle={quiet() ? QUIET_TITLE : undefined}
        activity={<SessionActivity rate={null} quiet={quiet()} landed={landed()} lastActive={v().facts.lastActive} createdAt={row().createdAt} now={now()} />}
        branches={<BranchLines state={list} id={row().sessionId} branches={v().branches} now={now()} quietEmpty={labels().length > 0} />}
        actions={
          <>
            {landing.Button()}
            <Show when={rp.items}>
              {(items) => (
                <ActionMenu label={rowMenuLabel(rp.title)} title="Session actions" icon="more" class="board-more">
                  {(menu) => items()(menu)}
                </ActionMenu>
              )}
            </Show>
          </>
        }
        notes={
          <>
            {landing.Notes()}
            {rp.notes}
          </>
        }
      />
    );
  };

  const byId = (v: SessionView) => v.row.sessionId;
  const row = (v: () => SessionView) => <Row v={v} />;

  return (
    <section class="psess" aria-labelledby="project-coding">
      <div class="psess-head">
        <div class="psess-head-text">
          <h2 class="psess-h2" id="project-coding">
            Coding sessions
          </h2>
          <p class="psess-lede">
            Sorted by what needs you first. <QuietMark /> marks a session with no activity for {OLD_DAYS} days or more.
          </p>
        </div>
        <button
          type="button"
          class="button button-primary"
          aria-disabled={starting() || props.archived ? "true" : undefined}
          title={props.archived ? "Archived" : undefined}
          onClick={() => void start()}
        >
          <Icon name="plus" small /> New Coding Session
        </button>
      </div>
      <Show when={startError()}>{(e) => <p class="field-error">{e()}</p>}</Show>
      <Show when={!po().info.data() && po().info.error()}>
        <p class="field-error">
          Couldn't read the coding sessions.{" "}
          <button type="button" class="button button-sm" onClick={retry}>
            Retry
          </button>
        </p>
      </Show>
      <Show when={po().info.data() && !wt() && po().worktrees.error()}>
        <p class="field-error">
          Couldn't read the branches. {po().worktrees.error()}{" "}
          <button type="button" class="button button-sm" onClick={() => po().worktrees.refetch()}>
            Retry
          </button>
        </p>
      </Show>
      <Show when={wt() && !wt()!.available && wt()!.reason}>{(r) => <p class="orgs-line project-muted">Coding sessions run in the project root: {r()}</p>}</Show>
      <Show when={unknown() && !po().info.error()}>
        <Placeholder lines={3} label="Coding sessions" />
      </Show>
      <Show when={!rows().length && !unknown()}>
        <p class="orgs-empty">No coding sessions yet. Yours and the overseer's are listed here.</p>
      </Show>
      <ForKey each={groups()} by={(g) => g.key}>
        {(group) => {
          const g = { get key() { return group().key; }, get items() { return group().items; } };
          const counts = () => groupCount(g.key, g.items.map((v) => v.facts.stages));
          if (g.key !== "landed")
            return (
              <SessionGroup group={g.key} name={groupName(g.key, queue.served())} count={counts()}>
                <SessionRows items={g.items} by={byId}>
                  {row}
                </SessionRows>
              </SessionGroup>
            );
          const latest = () => {
            const v = g.items[0];
            const at = v?.branches.find((b) => b.landedAt)?.landedAt;
            return v ? { title: v.row.title || UNTITLED_CODING, when: at ? relativeTime(at, now()) : "" } : undefined;
          };
          return (
            <LandedGroup state={list} count={counts()} fold={landedFoldWords(latest(), g.items.length)} items={g.items} by={byId}>
              {row}
            </LandedGroup>
          );
        }}
      </ForKey>
    </section>
  );
}

/** Opens an untitled coding session: the list hides an empty one, so the app adopts it (else the plain link). */
function openUntitled(e: MouseEvent, sessionId: string): void {
  if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  e.preventDefault();
  const href = (e.currentTarget as HTMLAnchorElement).getAttribute("href") ?? "";
  void getSessionSummaryById(sessionId).then(
    (s) => adoptSession(s) || (location.hash = href),
    () => (location.hash = href),
  );
}
