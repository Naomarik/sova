import { OverseerApprovalsButton } from "./OverseerApprovalsButton";
import { createEffect, createMemo, createResource, createSignal, For, Match, on, Show, Switch } from "solid-js";
import type { OverseerInfo, OverseerProactivity, SessionSummary } from "../../shared/protocol";
import { clearOverseer, getOverseer, getOverseerIdeas, getOverseerSettings, getOverseerTodos, putOverseerSettings } from "../lib/api";
import { modelLabel, relativeTime } from "../lib/format";
import { focusHeadingOnArrival } from "../lib/screen-focus";
import { historyRows, nextProactivity, OVERSEER_HASH, overseerHistoryHref, PROACTIVITY, PROACTIVITY_HINT, PROACTIVITY_LABEL } from "../lib/overseer";
import { headIdeasCount } from "../lib/ideas";
import { isMainThread } from "../lib/regions";
import { settingsOpenAt } from "../lib/settings-nav";
import { announce, toast } from "../lib/ui-state";
import { sessionWorking } from "../lib/workers";
import { approvalsNote, overseerActionsLabel, schedulesMenuLabel, waitingSchedules } from "../lib/overseer-approvals";
import { ActionMenu, type ActionMenuApi } from "./ActionMenu";
import { type OverseerApprovals, OverseerApprovalsBody } from "./OverseerApprovalsPanel";
import type { OverseerChat, OverseerSender } from "./ChatView";
import { ContextGauge } from "./ContextGauge";
import { OverseerAbout } from "./OverseerAbout";
import { OverseerIdeas } from "./OverseerIdeas";
import { OverseerTodos } from "./OverseerTodos";
import type { PaneWiring } from "./GroupView";
import { SessionView } from "./SessionView";
import { Icon } from "./ui";
import { WatchView } from "./WatchView";

const sentenceOf = (m: string) => (/[.!?]$/.test(m) ? m : `${m}.`);

/** Words for a count of sessions: "1 session", "3 sessions". */
const sessions = (n: number) => `${n} ${n === 1 ? "session" : "sessions"}`;

/**
 * The Overseer's page (`#/overseer`): the ordinary chat on its current file, plus what no other
 * chat has — its own head (proactivity, History, Clear), `/clear`, quick actions, confirm cards
 * and navigation. The view is keyed on the file's path, so a clear (here or in another tab)
 * mounts a fresh chat on the new file. `#/overseer/h/<id>` shows an earlier file, read only.
 */
export function OverseerView(props: {
  info: OverseerInfo | undefined;
  /** Why the last read of the Overseer failed, while it has never been read. */
  error?: string | null;
  /** The info a request just returned (a clear): adopt it as the latest. */
  onInfo(info: OverseerInfo): void;
  refetch(): void;
  /** An earlier Overseer file to read, from `#/overseer/h/<id>`. */
  historyId: string | null;
  sessions: SessionSummary[];
  wiring: PaneWiring;
  titleRef?: (el: HTMLHeadingElement) => void;
}) {
  // Quick actions and proactivity come from the settings file. Re-read whenever the Settings
  // dialog closes: that is the one place they are edited besides the head's own control.
  const [settings, { refetch: refetchSettings, mutate: setSettings }] = createResource(getOverseerSettings);
  createEffect(on(settingsOpenAt, (open) => open === null && void refetchSettings(), { defer: true }));
  const quickActions = () => (settings.error ? [] : (settings()?.settings.quickActions ?? []));

  /** A reload of the runtime (another tab cleared) remounts the chat even when the path is the same. */
  const [mount, setMount] = createSignal(0);
  const viewKey = createMemo(() => (props.info ? `${props.info.path}#${mount()}` : null));

  const main = createMemo(() => props.sessions.filter(isMainThread));
  const working = () => main().filter((s) => s.busy || sessionWorking(s) > 0 || s.activity?.state === "working").length;
  // The sessions Needs you lists, blockers and guesses alike (shared/needs-you.ts): one rule, so the counts agree.
  const act = () => props.info?.badge.needsYou ?? props.info?.badge.act ?? 0;
  /** The head's one line: what the Overseer is watching, as counts. */
  const facts = () => {
    const parts = [`${sessions(main().length)}`];
    if (working()) parts.push(`${working()} working`);
    if (act()) parts.push(`${act()} ${act() === 1 ? "needs" : "need"} you`);
    return parts.join(" · ");
  };

  // ---- Ideas: the backlog the Overseer files, in a panel over the chat's right side -----------
  const [ideasOpen, setIdeasOpen] = createSignal(false);
  const [ideas, { refetch: refetchIdeas }] = createResource(getOverseerIdeas);
  const ideasInfo = () => (ideas.error ? undefined : ideas());
  const ideasError = () => (ideas.error ? ((ideas.error as Error).message ?? String(ideas.error)) : null);
  /** Bumps when the backlog may have changed: an Overseer turn ended, or (panel open) the list refreshed. */
  const [ideasVersion, setIdeasVersion] = createSignal(0);
  const bumpIdeas = () => {
    setIdeasVersion((v) => v + 1);
    void refetchIdeas();
  };
  createEffect(on(() => !!props.info?.busy, (busy, was) => was && !busy && bumpIdeas(), { defer: true }));
  createEffect(on(() => props.wiring.listVersion, () => ideasOpen() && bumpIdeas(), { defer: true }));
  createEffect(on(ideasOpen, (open) => open && void refetchIdeas(), { defer: true }));
  const [sender, setSender] = createSignal<OverseerSender | null>(null);
  /** The mounted chat's autonomy reading and acts (§app.overseer/approvals): the head reads none itself. */
  const [approvals, setApprovals] = createSignal<OverseerApprovals | null>(null);
  const autonomy = () => approvals()?.autonomy();
  /** Schedules waiting for approval: the dot on ⋯ and Schedules ▾. */
  const waiting = () => waitingSchedules(autonomy()?.schedules);
  const dot = () => (
    <Show when={waiting() > 0}>
      <span class="overseer-attention-dot" aria-hidden="true" />
    </Show>
  );
  let ideasButton: HTMLButtonElement | undefined;
  const closeIdeas = () => {
    setIdeasOpen(false);
    queueMicrotask(() => ideasButton?.focus());
  };

  // ---- Todos: the user's checklist, in the same place as Ideas (one of the two open at a time) --
  const [todosOpen, setTodosOpen] = createSignal(false);
  /** The head's count. The open panel polls and reports it; closed, it is read on mount and after each turn. */
  const [openTodos, setOpenTodos] = createSignal<number | null>(null);
  const readTodosCount = () => void getOverseerTodos().then((t) => setOpenTodos(t.open), () => undefined);
  readTodosCount();
  const [todosVersion, setTodosVersion] = createSignal(0);
  createEffect(on(() => !!props.info?.busy, (busy, was) => was && !busy && (todosOpen() ? setTodosVersion((v) => v + 1) : readTodosCount()), { defer: true }));
  createEffect(on(ideasOpen, (open) => open && (setTodosOpen(false), setAboutOpen(false)), { defer: true }));
  createEffect(on(todosOpen, (open) => open && (setIdeasOpen(false), setAboutOpen(false)), { defer: true }));
  let todosButton: HTMLButtonElement | undefined;
  const closeTodos = () => {
    setTodosOpen(false);
    queueMicrotask(() => todosButton?.focus());
  };

  // ---- About: what the Overseer can do (§app.overseer/about), in the same place as Ideas and Todos --
  const [aboutOpen, setAboutOpen] = createSignal(false);
  createEffect(on(aboutOpen, (open) => open && (setIdeasOpen(false), setTodosOpen(false)), { defer: true }));
  let aboutButton: HTMLButtonElement | undefined;
  const closeAbout = () => {
    setAboutOpen(false);
    queueMicrotask(() => aboutButton?.focus());
  };

  const [clearing, setClearing] = createSignal(false);
  const clear = async (): Promise<boolean> => {
    if (clearing()) return false;
    setClearing(true);
    try {
      const next = await clearOverseer();
      props.onInfo(next);
      return true;
    } catch (err) {
      toast(`Couldn't clear the Overseer. ${(err as Error).message}`);
      return false;
    } finally {
      setClearing(false);
    }
  };

  // ---- Proactivity: Off → List Only → Brief Me, one button that says where it is ----------------
  const [proactivity, setProactivity] = createSignal<OverseerProactivity | null>(null);
  createEffect(() => {
    const p = settings.error ? undefined : settings()?.settings.proactivity;
    if (p) setProactivity(p);
  });
  const shownProactivity = (): OverseerProactivity => proactivity() ?? props.info?.proactivity ?? "badge";
  const [savingProactivity, setSavingProactivity] = createSignal(false);
  /** The head's cycle and ⋯'s rows both save through here. */
  const saveProactivity = async (next: OverseerProactivity) => {
    const before = shownProactivity();
    if (savingProactivity() || next === before) return;
    setProactivity(next);
    setSavingProactivity(true);
    try {
      // The whole file goes back: read it fresh so a save elsewhere isn't undone.
      const current = await getOverseerSettings();
      const saved = await putOverseerSettings({ ...current.settings, proactivity: next });
      setSettings(saved);
      announce(`Proactivity: ${PROACTIVITY_LABEL[next]}. ${PROACTIVITY_HINT[next]}`);
      props.refetch();
    } catch (err) {
      setProactivity(before);
      toast(`Proactivity unchanged. ${(err as Error).message}`);
    } finally {
      setSavingProactivity(false);
    }
  };

  const overseer: OverseerChat = {
    quickActions,
    // A remount can bind the new chat before the old one unbinds: only the bound one clears.
    bindSender: (s) => {
      setSender(() => s);
      return () => setSender((cur) => (cur === s ? null : cur));
    },
    bindApprovals: (a) => {
      setApprovals(() => a);
      return () => setApprovals((cur) => (cur === a ? null : cur));
    },
    onClear: clear,
    // Read the route afresh BEFORE remounting: a remount on the old path would reopen a file the
    // clear just retired. A new path remounts through the key; the same path needs the bump.
    onReloaded: () => {
      const was = props.info?.path;
      void getOverseer()
        .then((info) => {
          props.onInfo(info);
          if (info.path === was) setMount((n) => n + 1);
        })
        .catch(() => setMount((n) => n + 1));
    },
    empty: () => (
      <div class="empty overseer-empty">
        <Icon name="eye" class="empty-mark" />
        <p class="empty-title">
          {working() ? `${sessions(working())} working` : `${sessions(main().length)}, none working`}
          {act() ? `, ${act()} ${act() === 1 ? "needs" : "need"} you.` : "."}
        </p>
        <p class="empty-body">Ask below, or pick a quick action.</p>
      </div>
    ),
  };

  /** Each earlier conversation by what it was about (never the name they all share), "No messages" for an empty one. */
  const history = () => historyRows(props.info?.history ?? []);
  const age = (at: string) => relativeTime(at, props.wiring.now);
  const clearNow = () => void clear().then((ok) => ok && announce("Cleared. The previous conversation is in History."));
  /** A screen swap moves focus to its first row, as opening the menu does; with no row, to the trigger. */
  const showScreen = (menu: ActionMenuApi, name: string) => {
    menu.show(name);
    queueMicrotask(() => {
      const row = document.querySelector<HTMLElement>(".action-menu:popover-open [role=menuitem]");
      if (row) row.focus();
      else menu.focusTrigger();
    });
  };
  /** The ⋯ row's note: "1 needs approval", else the counts, else "None"; none until the first read. */
  const approvalsNote_ = () => {
    const a = autonomy();
    return a ? approvalsNote(a.permits, a.schedules ?? []) : undefined;
  };
  const earlierWords = (n: number) => `${n} earlier ${n === 1 ? "conversation" : "conversations"}`;
  const HistoryRows = (p: { menu: ActionMenuApi; fallback?: boolean }) => (
    <For each={history()} fallback={p.fallback ? <p class="mode-option-note overseer-count-state">No earlier conversations yet.</p> : undefined}>
      {(h) => <p.menu.Item label={h.title} title={h.title} aria={`${h.title}, ${age(h.lastActiveAt)}`} description={age(h.lastActiveAt)} href={overseerHistoryHref(h.id)} />}
    </For>
  );
  const ProactivityRows = (p: { menu: ActionMenuApi }) => (
    <For each={PROACTIVITY}>
      {(mode) => {
        const chosen = () => shownProactivity() === mode;
        return (
          <p.menu.Item
            label={PROACTIVITY_LABEL[mode]}
            icon={chosen() ? <Icon name="check" small /> : <span class="overseer-mode-spacer" aria-hidden="true" />}
            aria={`${PROACTIVITY_LABEL[mode]}, ${PROACTIVITY_HINT[mode]}${chosen() ? " Chosen." : ""}`}
            description={PROACTIVITY_HINT[mode]}
            onRun={() => void saveProactivity(mode)}
          />
        );
      }}
    </For>
  );
  /** ⋯: the same rows at every width it shows (below a 900px head); the row's copies go by container query. */
  const More = (p: { earlier: boolean }) => (
    <ActionMenu label={p.earlier ? "Overseer actions" : overseerActionsLabel(waiting())} title="Overseer actions" icon="more" class="overseer-more" badge={p.earlier ? undefined : dot()}>
      {(menu) => (
        <Show
          when={menu.screen() === null}
          fallback={
            <Switch fallback={<ProactivityRows menu={menu} />}>
              <Match when={menu.screen() === "history"}>
                <HistoryRows menu={menu} fallback />
              </Match>
              <Match when={menu.screen() === "approvals" && approvals()}>
                {(a) => <OverseerApprovalsBody approvals={a()} close={menu.close} />}
              </Match>
            </Switch>
          }
        >
          <Show when={!p.earlier}>
            <menu.Item
              label="Approvals & Schedules…"
              aria={approvalsNote_() ? `Approvals & Schedules: ${approvalsNote_()}` : "Approvals & Schedules"}
              description={approvalsNote_()}
              disabled={approvals() ? undefined : "Starting the Overseer"}
              stayOpen
              onRun={() => showScreen(menu, "approvals")}
            />
            <menu.Item
              label="Proactivity…"
              aria={`Proactivity: ${PROACTIVITY_LABEL[shownProactivity()]}. Change it.`}
              description={PROACTIVITY_LABEL[shownProactivity()]}
              disabled={props.info ? undefined : "Starting the Overseer"}
              stayOpen
              onRun={() => showScreen(menu, "proactivity")}
            />
          </Show>
          <menu.Item
            label="History…"
            aria={`History, ${earlierWords(history().length)}`}
            description={history().length ? `${history().length} earlier` : undefined}
            stayOpen
            onRun={() => showScreen(menu, "history")}
          />
          <Show when={!p.earlier}>
            <menu.Item
              label="Clear"
              aria="Clear: start a new conversation"
              description="Start a new conversation. This one moves to History."
              disabled={clearing() ? "Clearing" : props.info ? undefined : "Starting the Overseer"}
              onRun={clearNow}
            />
          </Show>
        </Show>
      )}
    </ActionMenu>
  );
  // One row in three tiers of the head's own width (base.css, OVERSEER): `overseer-mid` leaves the
  // row below a 640px head, `overseer-wide` below 900px, and ⋯ shows only below 900px.
  const Head = (p: { earlier?: { title: string; lastActiveAt: string } }) => {
    let titleEl: HTMLHeadingElement | undefined;
    const titleRef = (el: HTMLHeadingElement) => {
      titleEl = el;
      props.titleRef?.(el);
    };
    focusHeadingOnArrival(() => titleEl);
    return (
    <header class="session-head overseer-head overseer-page-head">
      <a class="button button-icon button-ghost app-back" href={p.earlier ? OVERSEER_HASH : "#/"} title={p.earlier ? "Back to the Overseer" : "Back to Sessions"} aria-label={p.earlier ? "Back to the Overseer" : "Back to Sessions"}>
        <Icon name="chevron-left" />
      </a>
      <div class="session-head-main">
        <h1 class="session-head-title" tabindex="-1" ref={titleRef}>
          {p.earlier ? "Earlier Overseer Conversation" : "Overseer"}
        </h1>
        <p class="session-head-meta">
          <Show
            when={p.earlier}
            fallback={<span title={facts()}>{facts()}</span>}
          >
            {(e) => (
              <span title={e().title}>
                {e().title} · {age(e().lastActiveAt)}
              </span>
            )}
          </Show>
        </p>
      </div>
      <Show when={!p.earlier && props.info}>
        {(info) => (
          <>
            <ContextGauge path={info().path} />
            <OverseerApprovalsButton path={info().path} />
            <button
              type="button"
              class="button button-sm button-ghost overseer-proactivity overseer-mid"
              aria-label={`Proactivity: ${PROACTIVITY_LABEL[shownProactivity()]}. Change to ${PROACTIVITY_LABEL[nextProactivity(shownProactivity())]}.`}
              title={`${PROACTIVITY_HINT[shownProactivity()]} Press to change.`}
              aria-disabled={savingProactivity() ? "true" : undefined}
              onClick={() => void saveProactivity(nextProactivity(shownProactivity()))}
            >
              <Icon name="bell" small />
              {PROACTIVITY_LABEL[shownProactivity()]}
            </button>
          </>
        )}
      </Show>
      <Show when={!p.earlier && props.info}>
        <button
          type="button"
          class="button button-sm button-ghost overseer-ideas-toggle"
          ref={ideasButton}
          aria-expanded={ideasOpen()}
          aria-controls="overseer-ideas"
          aria-label={ideasInfo() ? `Ideas, ${headIdeasCount(ideasInfo()!.toc)}` : "Ideas"}
          title="The ideas the Overseer has filed for later."
          onClick={() => (ideasOpen() ? closeIdeas() : setIdeasOpen(true))}
        >
          <Icon name="star" small />
          <span class="overseer-ideas-word">Ideas</span>
          <Show when={ideasInfo()}>{(i) => <span class="chip chip-count">{headIdeasCount(i().toc)}</span>}</Show>
        </button>
        <button
          type="button"
          class="button button-sm button-ghost overseer-todos-toggle"
          ref={todosButton}
          aria-expanded={todosOpen()}
          aria-controls="overseer-todos"
          aria-label={openTodos() === null ? "Todos" : `Todos, ${openTodos()} open`}
          title="Your todos: small tasks you or the Overseer noted."
          onClick={() => (todosOpen() ? closeTodos() : setTodosOpen(true))}
        >
          <Icon name="check" small />
          <span class="overseer-todos-word">Todos</span>
          <Show when={openTodos() !== null}>
            <span class="chip chip-count">{openTodos()}</span>
          </Show>
        </button>
        <button
          type="button"
          class="button button-icon button-ghost overseer-about-toggle"
          ref={aboutButton}
          aria-expanded={aboutOpen()}
          aria-controls="overseer-about"
          aria-label="About the Overseer"
          title="What the Overseer can do: built in, its limits, and what your extensions give it."
          onClick={() => (aboutOpen() ? closeAbout() : setAboutOpen(true))}
        >
          <Icon name="info" small />
        </button>
      </Show>
      <Show when={!p.earlier && approvals()}>
        {(a) => (
          <ActionMenu
            label={schedulesMenuLabel(waiting())}
            title="What the Overseer and your schedules may do without you"
            icon="shield"
            text="Schedules"
            class="button-sm overseer-wide overseer-schedules"
            badge={dot()}
          >
            {(menu) => <OverseerApprovalsBody approvals={a()} close={menu.close} />}
          </ActionMenu>
        )}
      </Show>
      <Show when={history().length > 0}>
        <ActionMenu label="Earlier Overseer conversations" title="Earlier conversations" icon="clock" text="History" class="button-sm overseer-wide">
          {(menu) => <HistoryRows menu={menu} />}
        </ActionMenu>
      </Show>
      <Show when={!p.earlier}>
        <button
          type="button"
          class="button button-sm overseer-wide"
          title="Start a new conversation. This one moves to History. Same as /clear."
          aria-disabled={clearing() || !props.info ? "true" : undefined}
          onClick={clearNow}
        >
          Clear
        </button>
      </Show>
      <More earlier={!!p.earlier} />
    </header>
    );
  };

  /** The list's row for a path, else one built from what the Overseer route knows. */
  const summaryFor = (path: string, id: string, title: string): SessionSummary =>
    props.sessions.find((s) => s.path === path) ?? {
      id,
      path,
      cwd: "",
      title,
      createdAt: "",
      lastActiveAt: "",
      model: null,
      live: null,
      busy: !!props.info?.busy,
      origin: "web",
      archived: false,
    };

  const earlier = () => {
    const id = props.historyId;
    return id ? (history().find((h) => h.id === id) ?? null) : null;
  };

  return (
    <Show
      when={!props.historyId}
      fallback={
        <Show
          when={earlier()}
          fallback={
            <div class="center-fill">
              <div class="empty">
                <p class="empty-title">
                  <Show when={props.info} fallback="Loading the Overseer.">
                    That conversation isn't in the Overseer's history anymore.
                  </Show>
                </p>
                <p class="empty-body">It keeps the last 20.</p>
                <a class="button empty-action" href={OVERSEER_HASH}>
                  Back to the Overseer
                </a>
              </div>
            </div>
          }
        >
          {(e) => (
            <Show when={e().path} keyed>
              {(path) => (
                <>
                  <Head earlier={e()} />
                  <WatchView
                    path={path}
                    author={modelLabel(summaryFor(path, e().id, e().title).model) ?? "pi"}
                    streaming={false}
                    stateBanner={<></>}
                    readOnly={{ icon: "clock", text: "An earlier conversation. Read only." }}
                    prefetch={false}
                  />
                </>
              )}
            </Show>
          )}
        </Show>
      }
    >
      <Show
        when={viewKey()}
        keyed
        fallback={
          <div class="center-fill">
            <div class="empty">
              <Show when={props.error} fallback={<p class="empty-title">Starting the Overseer.</p>}>
                {(e) => (
                  <>
                    <p class="empty-title">Couldn't open the Overseer.</p>
                    <p class="empty-body">{sentenceOf(e())} Nothing was changed.</p>
                    <button type="button" class="button empty-action" onClick={() => props.refetch()}>
                      Try Again
                    </button>
                  </>
                )}
              </Show>
            </div>
          </div>
        }
      >
        {(_key) => {
          const info = props.info!;
          const path = info.path;
          const summary = () => summaryFor(path, info.id, "Overseer");
          const w = props.wiring;
          return (
            <>
            <SessionView
              path={path}
              summary={summary}
              head={() => <Head />}
              overseer={overseer}
              listVersion={w.listVersion}
              now={w.now}
              onRefresh={w.onRefresh}
              onArchiveChanged={w.onArchiveChanged}
              onInsight={w.onInsight}
              onWorkers={w.onWorkers}
              onRewindControl={w.onRewindControl}
              onRewound={w.onRewound}
              paneOn={w.paneOn}
              openPane={w.openPane}
              toggleSubagents={w.toggleSubagents}
              showTimeline={w.showTimeline}
              inputsOnly={w.inputsOnly}
              subagentsPath={w.subagentsPath}
              onNewSession={w.onNewSession}
            />
            <Show when={ideasOpen()}>
              <OverseerIdeas
                ideas={ideasInfo()}
                error={ideasError()}
                refetch={bumpIdeas}
                version={ideasVersion()}
                sender={sender}
                now={w.now}
                onClose={closeIdeas}
                onSent={() => {
                  // Folded, the panel covers the chat: step aside so the Overseer's answer shows.
                  if (!window.matchMedia("(min-width: 768px)").matches) closeIdeas();
                }}
              />
            </Show>
            <Show when={todosOpen()}>
              <OverseerTodos version={todosVersion()} onCount={setOpenTodos} onClose={closeTodos} />
            </Show>
            <Show when={aboutOpen()}>
              <OverseerAbout onClose={closeAbout} />
            </Show>
            </>
          );
        }}
      </Show>
    </Show>
  );
}
