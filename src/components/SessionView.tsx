import { createEffect, createMemo, createSignal, Match, on, onCleanup, Show, Switch, useContext, type JSX } from "solid-js";
import { focusHeadingOnArrival } from "../lib/screen-focus";
import { MovedPanel } from "./TransportDialog";
import { TransportHeadStatus } from "./TransportProgress";
import { openTransport } from "./SessionContextMenu";
import { liveTransportOf, lookForTransport } from "../lib/transport-follow";
import { sharingOffHere } from "../lib/public-links";
import { shareHref } from "../lib/share-slice";
import type { ChatClaudeLogin, SessionSummary, WorkerInfo } from "../../shared/protocol";
import { agentsFeed } from "../lib/agents-feed";
import { teamPulse } from "../lib/insights";
import { modelLabel, relativeTime } from "../lib/format";
import { createPaneInsight } from "../lib/pane-insight";
import { explanationsFeed } from "../lib/explanations-feed";
import { knownExplanations, knownOutline, knownWorkers } from "../lib/known-before-mount";
import { PaneScopeProvider, type PaneScope } from "../lib/pane-scope";
import { cwdLabel } from "../lib/remote-session";
import type { RewindControl } from "../lib/inputs";
import { activeTab, home } from "../lib/ui-state";
import { REGENERATING_LABEL, regeneratingTitle } from "../lib/auto-title";
import { regenerateSessionTitleNow } from "../lib/session-actions";
import { sessionWorking, tallyWorkers, workingSplit } from "../lib/workers";
import { sessionIdOfPath } from "../lib/links";
import { paneTitleCost } from "../lib/spend";
import { createSessionSpend } from "./SessionUsage";
import { ChatView, type ChatRefusal, type OverseerChat } from "./ChatView";
import { ContextGauge, contextDescribedBy } from "./ContextGauge";
import { MergeRunLogsChip } from "./MergeRunLogsChip";
import { ProfileChip } from "./ProfileChip";
import { CodeState } from "./CodeState";
import type { CodeControl } from "../lib/code-state";
import type { ChatProfileInfo } from "../../shared/protocol";
import { InsightStrip } from "./InsightStrip";
import { createProjectOverseerControl, ProjectOverseerHead } from "./ProjectOverseerHead";
import { HeadProjectLink } from "./SessionProjectLink";
import { createVerbsChatControl, VerbsChatFresh, VerbsChatNote } from "./VerbsChatFresh";
import { SetupOverviewLink } from "./pipeline/SetupOverviewLink";
import { RemoteChip, RemoteHeadChip } from "./RemoteStatus";
import type { PaneInsight, TabId } from "./SessionPane";
import { trackSessionView } from "../lib/time-spent";
import { reloadOnReadiness } from "../lib/worktree-looks";
import { WatchView } from "./WatchView";
import { withKey } from "../commands/keys";
import { Banner, Chip, Icon } from "./ui";
import { hostOf, sendingOff, updateNeededFor } from "../lib/mesh";
import { HostStateMark } from "./HostStateMark";
import { HeadLabels, headLabelItems, paneLabelsTitle } from "./ShownLabels";
import { LabelShowContext } from "../lib/label-show-page";
import { HostDisplayBar } from "./HostStateNotices";
import { HostUpdatePage } from "./HostUpdatePage";
import { HostScopeProvider } from "../lib/host-scope";
import { mergeChanged } from "../lib/merge-queue-client";

/**
 * An open session's Regenerate title (§app.session-list/auto-titles), at the start of the
 * single-session head's path line, under the title it changes (list rows reach it through their menus). It runs the
 * session menus' Regenerate Title (lib/auto-title `regenerateTitle`): the same busy state, keyed
 * toast and Undo, so a press here and a press in a menu can't both run.
 */
function RegenerateTitleButton(props: { session: SessionSummary; onDone(): void }) {
  const busy = () => regeneratingTitle(props.session.path);
  const label = () => (busy() ? REGENERATING_LABEL : "Regenerate title");
  const press = () => void regenerateSessionTitleNow(props.session, props.onDone);
  return (
    <button
      type="button"
      class="button button-icon button-ghost session-title-regenerate"
      aria-label={label()}
      title={label()}
      aria-busy={busy() ? "true" : undefined}
      disabled={busy()}
      onClick={press}
    >
      <Icon name="refresh" small />
    </button>
  );
}

/** Why a session is open read-only: a TUI has it, an unknown writer may, or it is a project
    overseer's earlier conversation. */
export type WatchWhy = "tui" | "recent" | "earlier";

/** How the open session is shown. Decided once when it's opened, then changed only by events. */
export type Decision =
  | { path: string; mode: "chat"; force: boolean; autofocus?: boolean }
  | { path: string; mode: "watch"; why: WatchWhy; listVersion: number };

/** While a session is watched, poll the list so live status (and TUI exit) shows up on its own. */
const WATCH_POLL_MS = 10_000;

/**
 * One session on screen: its head, its outline strip, and either the chat or the read-only watch
 * view — everything that used to live inline in App under the view key. App mounts exactly one of
 * these for `#/s/<path>`; a workspace (`#/g/<id>`) mounts one per pane, so everything that was
 * "the open session's" state is this component's: the read/write decision, the model the chat
 * switched to, and the session's insight (outline, teams, workers).
 *
 * `paneId` is what tells the two apart. Without it this is THE view: bare DOM ids, bare
 * announcements, the back link in the head. With it, every id inside carries the pane's id and
 * every sentence it announces is prefixed with the pane's model.
 */
export function SessionView(props: {
  path: string;
  /** The session-list row for this path; App keeps it non-null while this is mounted. */
  summary: () => SessionSummary;
  /** Bumped on every list load: what tells the watch view that a TUI has let go. */
  listVersion: number;
  now: number;
  /** A session this tab just created: open it for chat with the composer focused. */
  autofocus?: boolean;
  /** Set when this view is one pane of a workspace. */
  paneId?: string;
  /** Whether this view is on screen (absent: always): a workspace tab behind another isn't. */
  front?: () => boolean;
  /** The user's word for this member inside its group (`GroupMember.label`), when it has one:
      the pane head shows it in place of the title, and it is what the pane is called to AT. */
  label?: () => string | null;
  /** The pane's whole name, pre-assembled by the workspace: label, title or a
      repeat suffix (`claude-opus-5 #2`) — whatever tells this member apart — already joined with
      the model. Given, it overrides the label/title assembly, because the workspace is the only
      place that can see which members repeat: three `opus` members may share a title, and this
      view's own assembly would name all three identically. One rule (paneNames), one string,
      every surface — head, aria-label, live prefix. */
  name?: () => string;
  /** Leading control in the head (the single view's Back link, a pane's nothing). */
  lead?: JSX.Element;
  /** Trailing controls in the head: a pane's own menu. */
  actions?: JSX.Element;
  /** The head's title element, for the folded-width focus move. */
  titleRef?: (el: HTMLHeadingElement) => void;
  /** This view is the screen the route opened (not a workspace pane or another head's chat): its
      own title takes focus when it lands at folded width. */
  focusTitleOnArrival?: boolean;
  onRefresh(): void;
  onArchiveChanged(path: string, archived: boolean): void;
  /** This session's insight store, published for the session pane; null as it goes away. */
  onInsight(path: string, insight: PaneInsight | null): void;
  /** This chat's live subagents; null as the chat goes away. */
  onWorkers(path: string, workers: WorkerInfo[] | null): void;
  /** This chat's Claude login (ChatView's "claude_login"), keyed by path like onWorkers; null as
      the chat reconnects or goes away. */
  onClaudeLogin?(path: string, login: ChatClaudeLogin | null): void;
  /** This chat's turn-error state, keyed by path like onWorkers: the latest
   *  turn-error message, or null when there is none. State, not events — the workspace's roll-up
   *  pairs a word with colour without panning every pane, and without it a failed member reads
   *  exactly like a quiet one. */
  onTurnError?(path: string, message: string | null): void;
  onRewindControl(path: string, control: RewindControl | null): void;
  onRewound(info: { path: string; entryId: string }): void;
  /** Whether the session pane is open for this session on `tab`. */
  paneOn(path: string, tab: TabId): boolean;
  openPane(path: string, tab: TabId): void;
  toggleSubagents(path: string): void;
  showTimeline(path: string, inputsOnly?: boolean): void;
  /** The path whose pane has the Timeline's "Inputs Only" filter on, else null. */
  inputsOnly(): string | null;
  /** The session the pane is open for, else null. */
  subagentsPath(): string | null;
  /** A bare "/new" in the composer: start a new session in this folder. */
  onNewSession(path: string): Promise<string | null>;
  /** A head of the caller's own in place of the session head (the Overseer's page). */
  head?: () => JSX.Element;
  /** The Overseer's chat extras (ChatView `overseer`). */
  overseer?: OverseerChat;
}) {
  const path = props.path;
  trackSessionView(path, props.front);
  const s = () => props.summary();
  /** The labels its extensions ask Sova to show in the head (lib/label-show): a line under the folder, or a pane head's hover text. */
  const shownLabels = headLabelItems(useContext(LabelShowContext), s);
  let titleEl: HTMLHeadingElement | undefined;
  const titleRef = (el: HTMLHeadingElement) => {
    titleEl = el;
    props.titleRef?.(el);
  };
  if (props.focusTitleOnArrival) focusHeadingOnArrival(() => titleEl);

  /**
   * A project overseer's conversation, shown alone (a workspace pane keeps its pane head): its own
   * head and status strip (§app.project-overseer/page). A cleared one opens read-only under the
   * earlier-conversation head. Decided once, at mount, like the read/write decision below.
   */
  const po = !props.paneId && !props.head ? s().projectOverseer : undefined;
  const poEarlier = !!po && !!(s().project?.finished ?? s().org?.finished);
  const poControl = po ? createProjectOverseerControl({ projectId: po.projectId, path, summary: s, onRefresh: () => props.onRefresh() }) : null;
  /** A project's verb playbook run may be its standing Project verbs chat, whose head has Start Fresh… (§app.project-runtime/onboard).
      Decided at mount, read on open and as its turn starts and ends; this host's sessions only. Any other coding
      session never asks. */
  const verbsProject = !props.paneId && !props.head && !po && !hostOf(path) && s().project?.kind === "coding" && s().project?.onboard ? s().project!.projectId : undefined;
  const verbsControl = verbsProject ? createVerbsChatControl({ projectId: verbsProject, path, busy: () => !!s().busy }) : null;
  const verbsWhyId = `verbs-fresh-why-${sessionIdOfPath(path)}`;

  /** The model the chat switched to, this view's own: a workspace's panes each run their own. */
  const [chatModel, setChatModel] = createSignal<string | null>(null);
  /** The chat socket's profile message, for the head chip (§chat.profiles/after-first-message). */
  const [profileInfo, setProfileInfo] = createSignal<ChatProfileInfo | null>(null);
  /** The chat's code state and its Reload Now, from its chat view (§app.chat-processes/code-pickup). */
  const [codeControl, setCodeControl] = createSignal<CodeControl | null>(null);

  /**
   * Default for a freshly opened session: TUI-owned → read-only; else try chat without force.
   * The server is the authority on unknown writers: it refuses with code "recent" (before hello,
   * so nothing can be sent) and we fall back to read-only with Chat Anyway.
   */
  const initial = (): Decision =>
    poEarlier
      ? { path, mode: "watch", why: "earlier", listVersion: props.listVersion }
      : s().live
      ? { path, mode: "watch", why: "tui", listVersion: props.listVersion }
      : { path, mode: "chat", force: false, autofocus: props.autofocus };
  // Decided once, when this view mounts for this session: it is keyed on the path, so a new
  // session gets a new view and a new decision.
  const [decision, setDecision] = createSignal<Decision>(initial());

  /** "just now" / "2m ago": when the file last changed, live (the list refreshes, the clock ticks). */
  const changedWhen = () => relativeTime(s().lastActiveAt, props.now);
  const openChat = (force: boolean) => setDecision({ path, mode: "chat", force, autofocus: true });
  const onRefused = (kind: ChatRefusal) => {
    props.onRefresh();
    setDecision({ path, mode: "watch", why: kind === "busy" ? "tui" : "recent", listVersion: props.listVersion });
  };

  // Remount the view (and its socket) when the mode or force flag changes.
  const viewKey = createMemo(() => {
    const d = decision();
    return d.mode === "chat" ? `chat:${d.force}` : `watch:${d.why}`;
  });

  createEffect(() => {
    if (decision().mode !== "watch") return;
    const t = setInterval(props.onRefresh, WATCH_POLL_MS);
    onCleanup(() => clearInterval(t));
  });

  const model = () => (decision().mode === "chat" ? (chatModel() ?? s().model) : s().model);
  const author = () => modelLabel(model()) ?? "pi";
  /** This pane's scope: its id for every DOM id below, its model for what it announces. */
  const scope: PaneScope = { id: props.paneId ?? null, label: () => (props.paneId ? paneName() : null) };

  // Outline, teams and workers of this session; reloaded (debounced) when its file changes, and
  // polled while the session pane is open for it — the one poller of this endpoint. The pane
  // reads this same store.
  const { insight, load: loadInsight, reload: reloadInsight } = createPaneInsight(path, () => props.subagentsPath() === path);
  props.onInsight(path, insight);
  onCleanup(() => props.onInsight(path, null));
  // A team event (pause, resume, handover) or a working count can change with no turn of this
  // session's own and no pane open: follow the #/agents poll, so what this view says of its
  // teams and workers is never staler than that page. A memo, so only a changed value reloads (the feed's objects are rebuilt).
  // loadInsight, not reloadInsight: nothing here says the transcript moved (no `changed` bump).
  const pulse = createMemo(() => teamPulse(agentsFeed(), path));
  createEffect(on(pulse, () => void loadInsight(), { defer: true }));
  // A merge-queue action or event (Land, Cancel, a landing) changes the worktree rows the composer's
  // control and the pane draw: read them again.
  createEffect(on(mergeChanged, () => void loadInsight(), { defer: true }));
  // A new readiness answer for this chat (a look's re-read, a commit the feed's watch saw): the worktree rows read it.
  reloadOnReadiness(() => s()?.readiness, () => void loadInsight());

  const working = () => sessionWorking(s());
  /** What's working, by kind: team members and plain subagents are different things. */
  const split = () => workingSplit(working(), insight.data?.workers, insight.data?.teams);
  /** The insight's workers, live and ended; null until it lands (the trigger then counts the list's). */
  const tally = createMemo(() => {
    const d = insight.data;
    return d ? tallyWorkers(d.workers ?? [], d.workerTotal) : null;
  });

  /**
   * The name this pane is known by, in the head and to AT. In a workspace it is the pre-assembled
   * `name()` (repeat-suffix aware, see the prop); standalone it is "{label or title} · {model}".
   */
  const paneName = () => {
    if (props.name) return props.name();
    const name = props.label?.() || s().title;
    const m = modelLabel(model());
    return m ? `${name} · ${m}` : name;
  };

  /**
   * The pane name's `title`: the full string, then the cwd, then the member's session-lifetime
   * spend when the server reports one. "Which answer won" includes cost, and the spend already
   * lives in the member's Usage tab — this puts it one hover away from the comparison
   * itself instead of a tab deep in each pane. The cwd is the raw path (no tilde folding): a
   * tooltip is where the long form earns its place.
   *
   * The cost is the usage ledger's total for the session (`GET /api/usage/session`) — the SAME
   * answer the Usage tab headlines, not a second computation that could drift — and `total`
   * rather than `own` on purpose: a member that spawned workers to answer spent them as part of
   * its answer, and a comparison that hid subagent cost would tilt "which answer won" toward
   * exactly the members that delegated the most. Asked only for a workspace pane.
   */
  const memberSpend = props.paneId ? createSessionSpend(() => s()?.id ?? sessionIdOfPath(path)) : null;
  const paneTitle = () => {
    const cost = paneTitleCost(memberSpend?.data());
    return [paneName(), cwdLabel(s(), null), paneLabelsTitle(shownLabels()), ...(cost ? [cost] : [])].filter(Boolean).join(" · ");
  };

  // A transport of this chat under way from here (§app.transport/dialog): its line under the title, read from the
  // page's one follower of it, asked for once as the chat opens. Transport is this device's own, never a peer's.
  const transportChat = createMemo(() => (hostOf(path) ? null : (s()?.id ?? null)));
  createEffect(on(transportChat, (id) => void (id && lookForTransport(id, true))));
  const liveTransport = () => liveTransportOf(transportChat());

  /** The single-session view's head, unchanged: the whole width of the main column. The labels extensions show on
      sessions (lib/label-show) are its own last line, under the row and across the head's whole width: in the row,
      beside chips that never shrink, they got only what the title block had left. None, no line, today's head. */
  const FullHead = () => (
    <>
    <header class="session-head">
      {props.lead}
      <div class="session-head-main">
        <h1 class="session-head-title" tabindex="-1" ref={titleRef} title={s().title} aria-describedby={contextDescribedBy(path, scope)}>
          {s().title}
        </h1>
        <p class="session-head-meta">
          {/* First on the path line, so the title above keeps the head's whole width. */}
          {/* A chat Sova names itself keeps that name: nothing to regenerate. */}
          {/* Nor a compressed one: Sova never reads it again (§app.session-list/archive-compression). */}
          <Show when={s().checkChat}>
            {(check) => (
              <>
                <span class="session-head-check">Check by {check().title}</span>
                <span aria-hidden="true">·</span>
              </>
            )}
          </Show>
          <Show when={!s().fixedName && !s().compressed && !s().checkChat}>
            <RegenerateTitleButton session={s()} onDone={props.onRefresh} />
          </Show>
          {/* A peer's session names its host first: the folder and everything else are that host's. */}
          <Show when={hostOf(path)}>
            {(h) => (
              <>
                <HostStateMark host={h()} class="session-head-host" />
                <span aria-hidden="true">·</span>
              </>
            )}
          </Show>
          <span class="text-mono" title={cwdLabel(s(), null)}>
            {cwdLabel(s(), home())}
          </span>
          {/* Chat sessions show the model as the picker trigger instead. */}
          <Show when={model() && decision().mode !== "chat"}>
            <span aria-hidden="true">·</span>
            <span class="text-mono" title={model()!}>
              {modelLabel(model())}
            </span>
          </Show>
        </p>
        <TransportHeadStatus t={liveTransport()} onOpen={() => openTransport(path)} />
      </div>
      {/* The chat's project, first of the head's actions: its page, on the host that holds the chat. */}
      <HeadProjectLink project={s().project} host={hostOf(path)} />
      <ContextGauge path={path} />
      <ProfileChip summary={s()} info={profileInfo()} />
      {/* The merge thread's chat alone: its run logs' size and Clean Logs (§app.merge-queue/run-logs). */}
      <Show when={s().queueChat?.role === "thread" && !hostOf(path)}>
        <MergeRunLogsChip session={s().id} />
      </Show>
      {/* The project's Project verbs chat alone: Start Fresh…, where the Overseer's Clear sits in its own head. */}
      <Show when={verbsControl && verbsProject}>{(pid) => <VerbsChatFresh projectId={pid()} control={verbsControl!} describedBy={verbsWhyId} />}</Show>
      {/* The project's Setup chat alone: Queue Overview, the queue screen beside its proposal (§app.merge-queue/explainer). */}
      <Show when={verbsProject}>{(pid) => <SetupOverviewLink projectId={pid()} path={path} busy={() => !!s().busy} />}</Show>
      <CodeState control={codeControl()} />
      {/* The remote identity is always present; the connection chip reports liveness separately. */}
      <RemoteChip path={path} summary={s()} />
      <RemoteHeadChip path={path} onOpen={() => props.openPane(path, "session")} />
      {/* A scratch session (§app.session-list/scratch): a throwaway chat, deleted from the Session tab or its row. */}
      <Show when={s().scratch}>
        {/* A tag, not a status: the word alone, as on its row. */}
        <span class="chip session-head-scratch" title="A scratch session: delete it when you're done.">
          Scratch
        </span>
      </Show>
      <Show when={s().live}>
        <Chip tone="accent" title={`Open in pi in a terminal · pid ${s().live!.pid} · ${s().live!.status}`}>
          TUI
        </Chip>
      </Show>
      {/* The share page, where a slice of this session is picked and shared. */}
      <Show when={!sharingOffHere(hostOf(path)) && !s().compressed}>
        <a class="button button-icon button-ghost session-share-open" href={shareHref(s().id, { host: hostOf(path) })} aria-label="Share session" title="Share session">
          <Icon name="share" />
        </a>
      </Show>
      <button
        type="button"
        class="button button-icon button-ghost session-details-open"
        aria-label="Session details"
        title={withKey("Session details", "details.toggle")}
        aria-controls="session-pane"
        aria-expanded={props.paneOn(path, "session")}
        onClick={() => props.openPane(path, "session")}
      >
        <Icon name="info" />
      </button>
    </header>
    {/* Each label with its name, under the title, folder and chips; none, no line. */}
    <HeadLabels items={shownLabels()} />
    </>
  );

  return (
    <PaneScopeProvider value={scope}>
      {/* A peer's session: its composer's models, policy and mode defaults are that host's. */}
      <HostScopeProvider value={() => hostOf(path)}>
      <Show
        when={props.paneId}
        fallback={
          props.head ? (
            props.head()
          ) : poControl ? (
            <ProjectOverseerHead
              control={poControl}
              path={path}
              summary={s}
              now={props.now}
              earlier={poEarlier}
              titleRef={titleRef}
              detailsOpen={props.paneOn(path, "session")}
              onDetails={() => props.openPane(path, "session")}
            />
          ) : (
            <FullHead />
          )
        }
      >
        {/* One pane of a workspace: a 40px head under the
            workspace's own, carrying only what tells this member apart — its name, its context
            fill, its state chip, and its tools. The pane's accessible name IS this name. */}
        <header class="workspace-pane-head">
          <span class="workspace-pane-name" id={`pane-${props.paneId}-name`} title={paneTitle()}>
            {paneName()}
          </span>
          <Show when={hostOf(path)}>{(h) => <HostStateMark host={h()} class="workspace-pane-host" />}</Show>
          <ContextGauge path={path} />
          <ProfileChip summary={s()} info={profileInfo()} />
          {/* The merge thread's chat alone: its run logs' size and Clean Logs (§app.merge-queue/run-logs). */}
          <Show when={s().queueChat?.role === "thread" && !hostOf(path)}>
            <MergeRunLogsChip session={s().id} />
          </Show>
          <CodeState control={codeControl()} />
          {/* Mid-turn, said at workspace level: split mode has N panes and
              no single place that says who is still working — the tab strip's dot covers tabs
              mode only. The pulse is the sanctioned one: work in flight. */}
          <Show when={s().busy || working() > 0}>
            <Chip live title="This member is mid-turn. Its own composer can steer; the group composer waits.">
              Working
            </Chip>
          </Show>
          <RemoteChip path={path} summary={s()} />
          <Show when={s().archived}>
            <Chip title={s().checkChat ? "Archived when its check ended." : "Archived. Unarchive it to send."}>Archived</Chip>
          </Show>
          <Show when={s().live}>
            <Chip tone="accent" title={`Open in pi in a terminal · pid ${s().live!.pid} · ${s().live!.status}`}>
              TUI
            </Chip>
          </Show>
          <div class="workspace-pane-tools">
            <button
              type="button"
              class="button button-icon button-ghost session-details-open"
              aria-label={`Session details · ${paneName()}`}
              title={withKey("Session details", "details.toggle")}
              aria-controls="session-pane"
              aria-expanded={props.paneOn(path, "session")}
              onClick={() => props.openPane(path, "session")}
            >
              <Icon name="info" />
            </button>
            {props.actions}
          </div>
        </header>
      </Show>
      <Show when={verbsControl}>{(c) => <VerbsChatNote control={c()} id={verbsWhyId} />}</Show>
      <InsightStrip
        path={path}
        sessionId={s().id}
        outline={insight.data?.outline ?? null}
        known={insight.data ? null : knownOutline(s())}
        explanations={insight.data ? insight.data.explanations : knownExplanations(explanationsFeed(), s().id)}
        now={props.now}
        onOpenTimeline={() => props.showTimeline(path)}
      />

      {/* The host's state, whichever view is open (§mesh/compatibility). */}
      <Show when={sendingOff(path) === "display" && hostOf(path)}>{(h) => <HostDisplayBar host={h()} />}</Show>
      <Show when={updateNeededFor(path) && hostOf(path)}>{(h) => <HostUpdatePage host={h()} />}</Show>
      {/* A Moved row (§app.transport/moved-row): it runs on that device now; no transcript, no composer. */}
      <Show when={s().moved}>{(m) => <MovedPanel moved={m()} />}</Show>
      {/* A compressed chat opens as any archived chat (§app.session-list/archive-compression): its rows
          from the file, no socket, Unarchive in place of Send (it unpacks it). A Moved one's safety
          copy, compressed or not, shows the Moved panel. */}
      <Show when={!s().moved && (updateNeededFor(path) ? null : viewKey())} keyed>
        {(_key) => {
          const d = decision();
          return (
            <Switch>
              <Match when={d.mode === "watch" && d}>
                {(w) => (
                  <WatchView
                    path={path}
                    sessionId={s().id}
                    cwd={s().cwd}
                    author={author()}
                    streaming={!!s().live}
                    onAppend={reloadInsight}
                    workersWorking={working()}
                    workersTotal={tally()?.live ?? knownWorkers(s())}
                    workersTally={tally()}
                    workersSplit={split()}
                    onShowWorkers={() => props.toggleSubagents(path)}
                    workersOpen={props.paneOn(path, "agents")}
                    stateBanner={
                      <Switch>
                        <Match when={w().why === "recent"}>
                          <Banner
                            tone="warn"
                            title="Another pi process may be writing this session."
                            // The age is read live from the list row against App's clock: a number captured at
                            // connect time froze while the 120s it counts toward ran out.
                            body={`${changedWhen() ? `It changed ${changedWhen()}` : "It changed"} from a process we can't identify, and no TUI claims it, so we only read it. Chatting here would put 2 writers on one file.`}
                            action={
                              <button type="button" class="button button-sm" onClick={() => openChat(true)}>
                                Chat Anyway
                              </button>
                            }
                          />
                        </Match>
                        <Match when={!s().live && props.listVersion > w().listVersion}>
                          <Banner
                            tone="info"
                            title="The TUI closed this session."
                            body="You can chat in it here now."
                            action={
                              <button type="button" class="button button-sm" onClick={() => openChat(false)}>
                                Open for Chat
                              </button>
                            }
                          />
                        </Match>
                      </Switch>
                    }
                    readOnly={
                      w().why === "earlier"
                        ? { icon: "clock", text: "An earlier conversation. Read only." }
                        : w().why === "recent"
                        ? { icon: "attention", text: "Read only while another process may be writing this file." }
                        : { icon: "attention", text: "Read only while this session is open in the TUI." }
                    }
                  />
                )}
              </Match>
              <Match when={d.mode === "chat" && d}>
                {(c) => {
                  onCleanup(() => {
                    props.onWorkers(path, null);
                    props.onClaudeLogin?.(path, null);
                  });
                  return (
                    <ChatView
                      path={path}
                      summary={() => s()}
                      cwdLabel={cwdLabel(s(), home())}
                      author={author()}
                      force={c().force}
                      autofocus={c().autofocus}
                      front={props.front}
                      onModel={(m) => {
                        setChatModel(m);
                        // The sidebar row reads the list: re-read it after a switch.
                        if (m && m !== s().model) props.onRefresh();
                      }}
                      onRewindControl={(control) => props.onRewindControl(path, control)}
                      onRewound={props.onRewound}
                      inputsOpen={props.paneOn(path, "timeline") && props.inputsOnly() === path}
                      paneTab={props.subagentsPath() === path ? activeTab(path) : null}
                      onShowTimeline={(only) => props.showTimeline(path, only)}
                      onRefused={onRefused}
                      onStarted={props.onRefresh}
                      onArchiveChanged={props.onArchiveChanged}
                      onSettled={() => {
                        props.onRefresh();
                        reloadInsight();
                      }}
                      onWorkers={(w) => props.onWorkers(path, w)}
                      onClaudeLogin={props.onClaudeLogin ? (login) => props.onClaudeLogin!(path, login) : undefined}
                      onProfile={setProfileInfo}
                      onCode={(c) => setCodeControl(() => c)}
                      onTurnError={props.onTurnError ? (m) => props.onTurnError!(path, m) : undefined}
                      onShowWorkers={() => props.toggleSubagents(path)}
                      workersOpen={props.paneOn(path, "agents")}
                      onNewSession={() => props.onNewSession(path)}
                      overseer={props.overseer}
                      projectOverseer={poControl && !poEarlier && po ? { projectId: po.projectId, onClear: poControl.clear, onReloaded: poControl.onReloaded } : undefined}
                      teams={insight.data?.teams}
                      worktrees={insight.data?.worktrees}
                      worktreesTitle={s().title}
                      onWorktreesChanged={() => void loadInsight()}
                    />
                  );
                }}
              </Match>
            </Switch>
          );
        }}
      </Show>
      </HostScopeProvider>
    </PaneScopeProvider>
  );
}
