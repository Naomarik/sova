import { type Accessor, createEffect, createMemo, createSignal, For, type JSX, lazy, on, onCleanup, onMount, Show, Suspense, untrack, useContext } from "solid-js";
import type { LightTranscript, SessionInsight, SessionSummary, TranscriptItem, WorkerInfo } from "../../shared/protocol";
import { fetchTranscriptLight } from "../lib/api";
import { lightAsk, mergeLight, type LightHeld } from "../lib/light-rows";
import { sessionIdOfPath } from "../lib/links";
import { absoluteTime, headChipSpend, headChipWords } from "../lib/spend";
import { activeTab, setActiveTab } from "../lib/ui-state";
import { capTitle, workerLabel, workerTeam } from "../lib/workers";
import { latestOnly } from "../lib/latest-only";
import type { RewindControl } from "../lib/inputs";
import { paneShares } from "../lib/pane-shares";
import { extTabId, isExtTabId, type ExtTabId } from "../lib/ext-tab-id";
import { hostOf } from "../lib/mesh";
import { extensionTabOpening, extensionTabTaken } from "../lib/open-extension-tab";
import { type BuiltInTabId, keptTab, openingTab, type PaneTab, TABS, type TabId, tabName } from "../lib/pane-tabs";
import { ExtensionsContext } from "../lib/reply-place";
import { createSessionExtTabs } from "../lib/session-ext-tab";
import { followSavedRows, savedRows } from "../lib/saved-rows";
import { RemotePaneStatus } from "./RemoteStatus";
import { ContextTab } from "./ContextTab";
import { SessionExtTabFrame } from "./SessionExtTab";
import { SessionDetails, SharingSection } from "./SessionDetails";
import { MemoryOutlineSection } from "./MemoryOutline";
import { SessionTimeline } from "./SessionTimeline";
import { createSessionSpend, SessionUsageTab } from "./SessionUsage";
import { type AgentsView, SubagentPane } from "./SubagentPane";
import { TimeSpentTab } from "./TimeSpent";
import { withKey, type DetailsTabKeyId } from "../commands/keys";
import { Icon } from "./ui";
import { trackSessionPane } from "../lib/time-spent";

const SessionSpec = lazy(() => import("./SessionSpec").then((m) => ({ default: m.SessionSpec })));
const SessionGallery = lazy(() => import("./SessionGallery").then((m) => ({ default: m.SessionGallery })));

/** The open session's insight, loaded once in App.tsx for the head, the strip and this pane. */
export interface PaneInsight {
  data: SessionInsight | null;
  /** Message of the latest failed load, cleared by the next success. */
  error: string | null;
  /** True until the first load settles (either way). */
  pending: boolean;
  /** Bumped when a load that followed a change to the session's file lands — never by the
      pane's own status poll — so the Session tab refetches the transcript only when it moved. */
  changed: number;
}

export type { TabId };

const sameIds = (a: readonly TabId[], b: readonly TabId[]) => a.length === b.length && a.every((x, i) => x === b[i]);
/** A tab's element id (`ext:notes` → `session-tab-ext-notes`). */
const elementId = (id: TabId): string => `session-tab-${id.replace(":", "-")}`;

/** A tab of the strip with what it draws: Sova's own and an extension's are the same thing to the pane. */
interface PaneEntry extends PaneTab {
  /** Its panel; `shown` false only for one that is kept. */
  draw(shown: Accessor<boolean>): JSX.Element;
  /** Once chosen, its panel stays while the pane is open, hidden behind the others; else it is drawn anew each time. */
  keep?: true;
}

/**
 * The session detail pane: a head, a tab strip, and one tab's panel. Session is what the session
 * is (SessionDetails), with its share links as its last section; Timeline is the session's one time
 * axis; Agents is the subagents pane it grew out of; Usage is what the session has spent
 * (SessionUsage); Time Spent is where your time and the agent's went (TimeSpent); Context is what
 * fills its window now (ContextTab); Spec is how this session used the spec (SessionSpec); Gallery
 * is what this chat showed or made, by kind (SessionGallery). After these eight come the tabs extensions
 * add for this session (lib/session-ext-tab), entries of the same list. The tab is kept per session path; with
 * none kept, it opens on Agents while a worker is working, else on Session — never on Usage, which
 * its tab and the head's token chip open, nor on Time Spent, Context, Spec or an extension's. Read-only throughout,
 * except the Timeline's rewind, which goes through the chat.
 */
export function SessionPane(props: {
  path: string;
  insight: PaneInsight;
  /** App-level session list row (undefined before the list loads), for Identity. */
  summary: SessionSummary | undefined;
  /** After Archive/Unarchive in the Session tab: re-read the session list, with the session's
      path and its new archived state (an archived one leaves the list). */
  onArchiveChanged(path: string, archived: boolean): void;
  /** After a group change in the Session tab: the same list, for the Groups region. */
  onGroupsChanged(): void;
  chatWorkers: WorkerInfo[] | null;
  selected: string | null;
  onSelect(id: string): void;
  onClose(): void;
  now: number;
  /** The open chat's rewind hook for the Timeline's input rows; absent while watching or before the
      chat opens. */
  rewind?: RewindControl;
  /** App's last successful rewind of this session, whoever started it: the pane re-reads the
      transcript on it, and the Timeline draws the boundary. Never set by a refusal. */
  rewound?: { path: string; entryId: string; changed: number } | null;
  /** The Timeline's "Inputs Only" filter. App holds it for as long as the pane is open, so /tree
      and the composer's inputs row can open the tab with it on; nothing is persisted. */
  inputsOnly?: boolean;
  onInputsOnly?(on: boolean): void;
  /** The tab actually showing, reported on open, on every change, and as null when the pane goes.
      The composer's triggers key `aria-expanded` off it: the kept tab alone can't answer, since a
      session nobody has tabbed shows the fallback while `activeTab` is still null. */
  onTab?(tab: TabId | null): void;
}) {
  // The transcript, read once for the whole pane: the Session tab and the Timeline both want
  // the same rows, and a fetch per tab meant a refetch on every tab switch. Light rows (no reply
  // text, tool output or image bytes): the pane reads every row but draws none of that, and a jump
  // from the Timeline mustn't wait behind the whole transcript downloading. It reloads when the
  // session's file moved (App's debounced insight reload) and after a rewind, whoever started it —
  // asking only for the rows after the last one held (src/lib/light-rows), with one read in flight at a
  // time (a change during it asks for one more); closing the pane aborts the one still on its way.
  const [items, setItems] = createSignal<TranscriptItem[] | null>(null);
  /** Why the first read failed; a later one that fails leaves the rows held as they are. */
  const [itemsFailed, setItemsFailed] = createSignal<string | null>(null);
  let held: LightHeld = { items: null };
  const itemReads = latestOnly<LightTranscript>({
    load: (signal) => fetchTranscriptLight(props.path, lightAsk(held) ?? undefined, signal),
    apply: (answer) => {
      held = mergeLight(held, answer);
      setItems(held.items);
      setItemsFailed(null);
    },
    fail: (error) => setItemsFailed(error instanceof Error ? error.message : String(error)),
  });
  const loadItems = () => {
    itemReads.trigger();
    saves.caughtUp();
  };
  createEffect(on(() => props.insight.changed, () => loadItems()));
  createEffect(on(() => props.rewound?.changed, (changed) => changed && props.rewound?.path === props.path && loadItems(), { defer: true }));
  onCleanup(() => itemReads.abort());

  const sharing = paneShares(() => props.summary);

  const workers = () => props.chatWorkers ?? props.insight.data?.workers ?? [];
  const working = () => workers().filter((w) => w.working).length;
  /** The session's spend from the usage ledger, for the head chip, the Usage tab and the Agents
      tab's worker rows: one poll while the pane is open. */
  const sid = createMemo(() => props.summary?.id ?? sessionIdOfPath(props.path));
  const spend = createSessionSpend(sid);
  /** The head chip's figure, the Usage tab's headline: nothing until the ledger has answered, and
      nothing when nothing was spent. */
  const total = () => headChipSpend(spend.data(), sid());
  // Settled once, on open: a default that followed the working count would move the tab under
  // the reader when the last worker finished.
  const fallback: BuiltInTabId = untrack(working) > 0 ? "agents" : "session";

  /** What each of Sova's own tabs draws. */
  const panels: Record<BuiltInTabId, () => JSX.Element> = {
    session: () => (
      <SessionTab
        path={props.path}
        insight={props.insight}
        summary={props.summary}
        items={items()}
        now={props.now}
        onArchiveChanged={props.onArchiveChanged}
        onGroupsChanged={props.onGroupsChanged}
        onClose={props.onClose}
        sharing={sharing}
      />
    ),
    timeline: () => (
      <SessionTimeline
        path={props.path}
        items={items()}
        outline={props.insight.data?.outline ?? null}
        outlines={props.insight.data?.outlines}
        rewinds={props.insight.data?.rewinds}
        workers={props.insight.data?.workerHistory}
        rewound={props.rewound}
        summary={props.summary}
        rewind={props.rewind}
        inputsOnly={props.inputsOnly ?? false}
        onInputsOnly={(on) => props.onInputsOnly?.(on)}
        pending={props.insight.pending}
        now={props.now}
        onReload={loadItems}
        onClose={props.onClose}
      />
    ),
    time: () => (
      <div class="session-panel-scroll" tabindex="0">
        <TimeSpentTab path={props.path} />
      </div>
    ),
    agents: () => (
      <SubagentPane
        path={props.path}
        chatWorkers={props.chatWorkers}
        insight={props.insight}
        selected={props.selected}
        onSelect={props.onSelect}
        view={agentsView()}
        onView={setAgentsView}
        overseer={!!props.summary?.overseer}
        spend={spend.data()}
      />
    ),
    usage: () => (
      <SessionUsageTab spend={spend} workers={workers()} />
    ),
    context: () => (
      <ContextTab path={props.path} workers={workers()} teams={props.insight.data?.teams} changed={props.insight.changed} skills={props.insight.data?.skills} workerSkills={props.insight.data?.workerSkills} />
    ),
    spec: () => (
      <Suspense fallback={null}>
        <SessionSpec
          path={props.path}
          now={props.now}
          changed={props.insight.changed}
          rewound={props.rewound?.path === props.path ? props.rewound.changed : undefined}
          workers={workers()}
          busy={!!props.summary?.busy}
          worktrees={props.insight.data?.worktrees ?? []}
          onClose={props.onClose}
        />
      </Suspense>
    ),
    gallery: () => (
      <Suspense fallback={null}>
        <SessionGallery
          path={props.path}
          items={items()}
          failed={itemsFailed()}
          explanations={props.insight.data?.explanations ?? []}
          pending={props.insight.pending}
          summary={props.summary}
          workers={workers().length > 0}
          now={props.now}
          onClose={props.onClose}
        />
      </Suspense>
    ),
  };
  const builtIns: readonly PaneEntry[] = TABS.map((t) => ({ ...t, draw: panels[t.id] }));

  /** The browser's tab is in sight. */
  const [pageSeen, setPageSeen] = createSignal(!document.hidden);
  const hearPage = () => setPageSeen(!document.hidden);
  document.addEventListener("visibilitychange", hearPage);
  onCleanup(() => document.removeEventListener("visibilitychange", hearPage));

  /** The tabs extensions add for this session, each as it answers: the pane never waits for one. */
  const extensions = useContext(ExtensionsContext);
  const extTabs = createSessionExtTabs({ session: sid, local: () => !hostOf(props.path), extensions });
  /** The strip, one list: Sova's eight, then the extensions'. */
  const strip = createMemo((): readonly PaneEntry[] => [
    ...builtIns,
    ...extTabs.tabs().map((t): PaneEntry => ({
      id: t.id,
      label: t.label,
      from: t.title,
      keep: true,
      draw: (shown) => {
        // The newest answer's name; the last one while the tab is on its way out.
        const now = createMemo((was: typeof t) => extTabs.tabs().find((x) => x.id === t.id) ?? was, t);
        return <SessionExtTabFrame tab={now()} path={props.path} session={sid()} summary={props.summary} shown={shown()} dev={!!extensions()?.find((e) => e.id === t.extension)?.dev} seen={pageSeen()} />;
      },
    })),
  ]);
  const entryOf = (id: TabId) => strip().find((t) => t.id === id);
  const nameOf = (id: TabId) => {
    const t = entryOf(id);
    return t && tabName(t);
  };
  const ids = createMemo(() => strip().map((t) => t.id), [], { equals: sameIds });
  const tab = createMemo((): TabId => openingTab(activeTab(props.path), fallback, strip()));
  /** The panels in the page: the shown tab's, and each kept one chosen since the pane opened, while the strip has it. */
  const drawn = createMemo<TabId[]>((before) => strip().filter((t) => t.id === tab() || (t.keep && before.includes(t.id))).map((t) => t.id), [], { equals: sameIds });

  /** The pane was showing this extension's tab. */
  let wasOn: ExtTabId | null = null;
  /** The last opening this pane asked the extension about, so it asks once for each. */
  let askedFor = untrack(extensionTabOpening);
  // A choice of an extension's tab stands while its answer may still come. Once there is no such tab, it is dropped: a
  // pane that was showing it goes to Session, one that never had it opens as if none were kept.
  createEffect(() => {
    const kept = keptTab(activeTab(props.path));
    if (kept === null || !isExtTabId(kept)) {
      wasOn = null;
      return;
    }
    if (extTabs.tabs().some((t) => t.id === kept)) {
      wasOn = kept;
      return;
    }
    if (extTabs.pending(kept)) return;
    const opening = extensionTabOpening();
    if (opening?.path === props.path) {
      // Asked for by a button beside the chat: the extension may have one to give by now.
      const again = opening !== askedFor && extTabId(opening.extension) === kept;
      askedFor = opening;
      if (again && extTabs.ask(opening.extension)) return;
      extensionTabTaken();
    }
    setActiveTab(props.path, wasOn === kept ? "session" : fallback);
    wasOn = null;
  });

  // The Gallery follows a run as it goes: while it is on screen, a reply or a tool finishing in the chat reads the
  // rows after the last one held. The other tabs wait for the run to settle (insight.changed), as they always have.
  const saves = followSavedRows({ saved: () => savedRows(props.path), watched: () => tab() === "gallery" && pageSeen(), read: () => itemReads.trigger() });

  /** The Agents tab's half in a narrow pane (list or one worker), kept across tab switches for
      as long as the pane is open. */
  const [agentsView, setAgentsView] = createSignal<AgentsView | null>(null);

  createEffect(() => props.onTab?.(tab()));
  onCleanup(() => props.onTab?.(null));

  /** Each tab's button, by its id: the strip grows as extensions answer. */
  const tabEls = new Map<TabId, HTMLButtonElement>();
  // The strip scrolls sideways in a narrow pane: keep the tab showing, on open and on every change,
  // so a tab a door opened (Gallery, Usage) is never off the end of the strip.
  createEffect(() => tabEls.get(tab())?.scrollIntoView({ inline: "nearest", block: "nearest" }));
  // An extension's tab comes and goes on its own: focus that stood on the tab before it, or in a panel that went with
  // it, follows to the tab showing now. Focus anywhere else stays.
  createEffect(
    on(tab, (now, before) => {
      if (before === undefined || !(isExtTabId(now) || isExtTabId(before))) return;
      const at = document.activeElement;
      if (!at || at === document.body || at === tabEls.get(before)) tabEls.get(now)?.focus();
    }),
  );
  let aside!: HTMLElement;
  onMount(() =>
    queueMicrotask(() => {
      // A narrow pane shows one half of the tab: the first of these it actually shows.
      const row =
        tab() === "agents"
          ? ['.subagent-row[aria-current="true"]', ".subagent-row", ".subagents-back"]
              .map((q) => aside.querySelector<HTMLElement>(q))
              .find((el) => el?.checkVisibility())
          : null;
      (row ?? tabEls.get(tab()))?.focus();
    }),
  );

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== "Escape" || e.defaultPrevented) return;
    e.preventDefault();
    props.onClose();
  };
  /** Left/Right move focus along the strip (wrapping), Home/End jump; Enter or Space selects. */
  const onTabKey = (e: KeyboardEvent, i: number) => {
    const last = ids().length - 1;
    const next =
      e.key === "ArrowRight" ? (i === last ? 0 : i + 1) : e.key === "ArrowLeft" ? (i === 0 ? last : i - 1) : e.key === "Home" ? 0 : e.key === "End" ? last : -1;
    if (next < 0) return;
    e.preventDefault();
    tabEls.get(ids()[next]!)?.focus();
  };

  trackSessionPane(props.path, () => aside);

  return (
    <aside class="app-subagents" id="session-pane" data-time-session={props.path} aria-label="Session detail" ref={aside} onKeyDown={onKeyDown}>
      <header class="subagents-head">
        <h2 class="subagents-title">Session detail</h2>
        <Show when={working() > 0}>
          <span class="chip chip-count">{working()} working</span>
        </Show>
        <Show when={total()}>
          {(t) => (
            <button
              type="button"
              class="chip chip-count subagents-usage"
              aria-label={headChipWords(t()).label}
              title={headChipWords(t()).title}
              onClick={() => setActiveTab(props.path, "usage")}
            >
              {headChipWords(t()).text}
            </button>
          )}
        </Show>
        <button type="button" class="button button-icon button-ghost subagents-close" title="Close session detail" aria-label="Close session detail" onClick={() => props.onClose()}>
          <Icon name="chevron-right" />
        </button>
      </header>
      {/* A remote session's identity, mount and connection, on every tab (the identity chip even
          before its chat reports one). */}
      <RemotePaneStatus path={props.path} summary={props.summary} />
      {/* Named apart from the landmark: both saying "Session detail" made a reader announce the
          same name twice, nesting into itself. */}
      <div class="tabs session-tabs" role="tablist" aria-label="Session detail tabs">
        <For each={ids()}>
          {(id, i) => (
            <button
              type="button"
              role="tab"
              class={tab() === id ? "tab tab-active" : "tab"}
              id={elementId(id)}
              aria-selected={tab() === id ? "true" : "false"}
              aria-controls={tab() === id ? "session-tabpanel" : undefined}
              aria-label={i() < TABS.length ? undefined : nameOf(id)}
              tabindex={tab() === id ? 0 : -1}
              ref={(el) => {
                tabEls.set(id, el);
                onCleanup(() => {
                  tabEls.delete(id);
                  // Its tab went while it held focus, chosen or not: to the tab showing, so the keys stay the pane's.
                  if (document.activeElement === el) queueMicrotask(() => aside.isConnected && document.activeElement === document.body && tabEls.get(tab())?.focus());
                });
              }}
              title={i() < TABS.length ? withKey(TABS[i()]!.label, `details.tab${i() + 1}` as DetailsTabKeyId) : nameOf(id)}
              onClick={() => setActiveTab(props.path, id)}
              onKeyDown={(e) => onTabKey(e, i())}
            >
              {entryOf(id)?.label}
            </button>
          )}
        </For>
      </div>
      <div class="session-panel" role="tabpanel" id="session-tabpanel" aria-labelledby={elementId(tab())}>
        <For each={drawn()}>{(id) => entryOf(id)!.draw(() => tab() === id)}</For>
      </div>
    </aside>
  );
}

// ---- Session ----------------------------------------------------------------------------------

/**
 * The Session tab, fed from App's shared insight and the pane's shared transcript read, which the
 * Changes list needs — no fetch of its own.
 */
function SessionTab(props: {
  path: string;
  insight: PaneInsight;
  summary: SessionSummary | undefined;
  items: TranscriptItem[] | null;
  now: number;
  onArchiveChanged(path: string, archived: boolean): void;
  onGroupsChanged(): void;
  /** Closes the pane: a memory line's jump from the drawer band would otherwise land behind it. */
  onClose?: () => void;
  /** The pane's one shares read, drawn as this tab's last section. */
  sharing: ReturnType<typeof paneShares>;
}) {
  /** The poller keeps the last insight through a failure, so only a first-load failure shows;
      it retries on its own, so the banner offers no Retry. */
  const failure = () => (props.insight.data ? null : props.insight.error);

  return (
    <div class="session-panel-scroll" tabindex="0">
      <SessionDetails
        path={props.path}
        insight={props.insight.data}
        error={failure()}
        pending={props.insight.pending}
        summary={props.summary}
        items={props.items ?? []}
        now={props.now}
        onArchiveChanged={props.onArchiveChanged}
        onGroupsChanged={props.onGroupsChanged}
        gitChanged={props.insight.changed}
      />
      <MemoryOutlineSection path={props.path} now={props.now} onClose={props.onClose} model={props.summary?.chat?.model ?? props.summary?.model ?? null} />
      <Show when={props.summary}>
        {(s) => (
          <SharingSection
            session={s()}
            shares={props.sharing.shares()}
            error={props.sharing.error()}
            viewing={props.sharing.viewing()}
            now={props.now}
            onChanged={props.sharing.reload}
          />
        )}
      </Show>
    </div>
  );
}
