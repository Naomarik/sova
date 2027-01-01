import { createEffect, createMemo, createSignal, ErrorBoundary, For, type JSX, Match, on, onCleanup, Show, Switch } from "solid-js";
import type { SpecActivityActor, SpecActivityUse } from "../../shared/spec-activity";
import type { SpecCount, SpecMetric, SpecPromise, SpecView } from "../../shared/spec-view";
import { ApiError, getProjectSpec, getProjectSpecUpdates } from "../lib/api";
import { hostLabel, projectHostOf } from "../lib/mesh";
import { createPoll } from "../lib/poll";
import { projectTabHref, specPromiseHref } from "../lib/projects-route";
import {
  activityUnreadLine,
  actorLine,
  actorName,
  actorsOf,
  checkMark,
  checkWasRead,
  CHECKS_NOT_READ,
  checksNote,
  checksRead,
  codeMovedWord,
  commandAttemptsLine,
  commandCallsOf,
  completeMetric,
  completeView,
  countFigure,
  countOf,
  countRows,
  countWhy,
  decisionsWord,
  distinctLandingsLine,
  draftAttemptsLine,
  emptyState,
  groupLine,
  indexView,
  HEADING_LINE,
  labelsLine,
  lookedFirstLine,
  lookedFirstWhy,
  lookedFirstWhyLine,
  mappingGapLine,
  MISSING_NOTE,
  missingLine,
  missingRowsLine,
  modeLine,
  periodDays,
  periodLabel,
  periodOf,
  periodRule,
  ruleBeforeLine,
  shortRevision,
  SPEC_PERIOD_DAYS,
  type SpecCountRows,
  type SpecIndex,
  type SpecPage,
  type SpecPeriodDays,
  type UnlinkedPart,
  testMark,
  toolCallsLine,
  toolCallsOf,
  unlinkedEmptyLine,
  unlinkedLine,
  unlinkedOutsideLine,
  unlinkedPart,
  unreadableState,
  unreadLine,
  USE_NOT_REPORTED,
  useFilterCounts,
  type UseKind,
  useKindWord,
  useSharesLine,
  useSummaryData,
  useSummaryLine,
  type SpecHeading,
} from "../lib/spec-tab";
import { announce } from "../lib/ui-state";
import { createSpecMetricsState, ProjectSpecMetrics } from "./ProjectSpecMetrics";
import { ProjectSpecPromise } from "./ProjectSpecPromise";
import { SearchField, Select } from "./form";
import { ActivityTable, createSpecPageLimit, DecisionItem, MarkChip, OpenMark, PromiseLink, ResultsTable, SpecFold, SpecPager } from "./ProjectSpecParts";
import { Banner, Icon, Placeholder } from "./ui";
import "../spec-tab.css";

const figure = (n: number, unit: string, plural = `${unit}s`) => `${n.toLocaleString("en-US")} ${n === 1 ? unit : plural}`;
const promiseLinks = (scope: HTMLElement, href: string) => Array.from(scope.querySelectorAll<HTMLAnchorElement>("a[href]")).filter((a) => a.getAttribute("href") === href);

/** The landed-wording read the tab already makes: the distinct figure is additive on its answer. */
type UpdatesState = { metric(): SpecMetric | undefined; error(): string | null; unserved(): boolean; retry(): void };

/**
 * A project's Spec tab: what its spec says now (snapshot counts), what was dated in the selected UTC period (period
 * events), the rows a count counted, the decisions on no promise, and its local sessions' activity. A row opens its
 * promise (`promise`, from the address). Everything shown is the read's: a figure is the number of rows a count names,
 * a part that wasn't read says so with its reason, and a field a record doesn't carry is said in words.
 */
export function ProjectSpecTab(props: { projectId: string; name: string; /** The promise the address has open. */ promise?: string; /** Bumped by Refresh Project. */ refreshed(): number }) {
  const projectId = props.projectId;
  const [days, setDays] = createSignal<SpecPeriodDays>(SPEC_PERIOD_DAYS[0]);
  const [reading, setReading] = createSignal(false);
  const poll = createPoll(
    async () => {
      setReading(true);
      try {
        // Made whole at the boundary: a host on older code answers without parts this page reads, and each is then
        // named on the page rather than met as a missing list halfway through drawing.
        const period = periodOf(days());
        return completeView(await getProjectSpec(projectId, period), period);
      } finally {
        setReading(false);
      }
    },
    null,
    { cacheKey: `project:${projectId}:spec` },
  );
  createEffect(on(days, () => poll.refetch(), { defer: true }));
  createEffect(on(props.refreshed, () => poll.refetch(), { defer: true }));

  const view = poll.data;
  // Rule updates come from landed history, on their own read: the records paint first, this lands when it lands. Read
  // again for each period the view answers, and with Refresh Project.
  const [updates, setUpdates] = createSignal<SpecMetric | undefined>();
  const [updatesError, setUpdatesError] = createSignal<string | null>(null);
  // The host doesn't serve that read at all (older code): a state of its own, never a read still pending or one that failed.
  const [updatesUnserved, setUpdatesUnserved] = createSignal(false);
  const answered = createMemo(() => (view() && view()!.state === "ok" && view()!.measured ? `${view()!.interval.since}\n${view()!.interval.until}` : null));
  let updatesRun = 0;
  const readUpdates = () => {
    const key = answered();
    const mine = ++updatesRun;
    setUpdates(undefined);
    setUpdatesError(null);
    setUpdatesUnserved(false);
    if (!key) return;
    const [since, until] = key.split("\n") as [string, string];
    getProjectSpecUpdates(projectId, { since, until })
      .then((answer) => {
        if (mine !== updatesRun) return;
        const metric = completeMetric(answer);
        if (metric) setUpdates(metric);
        else setUpdatesError("Its answer isn't one this page can read.");
      })
      .catch((err) => {
        if (mine !== updatesRun) return;
        if (err instanceof ApiError && err.status === 404) setUpdatesUnserved(true);
        else setUpdatesError(err instanceof ApiError || err instanceof Error ? err.message : String(err));
      });
  };
  createEffect(on([answered, props.refreshed], readUpdates));
  onCleanup(() => updatesRun++);
  const index = createMemo(() => {
    const v = view();
    if (!v) return undefined;
    try {
      return indexView(v);
    } catch {
      // Never a throw from here: it would end in the read's own catch and leave the placeholder up with no word said.
      return undefined;
    }
  });
  const host = () => projectHostOf(projectId);
  const promise = createMemo(() => props.promise);

  // Fold, count, search and page state must outlive their DOM when a promise detail takes its place.
  const [measuresOpen, setMeasuresOpen] = createSignal(false);
  const [rowsOpen, setRowsOpen] = createSignal(false);
  const [unlinkedOpen, setUnlinkedOpen] = createSignal(false);
  const [sessionsOpen, setSessionsOpen] = createSignal(false);
  const [useKind, setUseKind] = createSignal<UseKind>("worker");
  const [open, setOpen] = createSignal<SpecCount["id"] | null>(null);
  const [typed, setTyped] = createSignal("");
  const rowsPage = createSpecPageLimit();
  const unlinkedPage = createSpecPageLimit();
  const actorsPage = createSpecPageLimit();
  const gapsPage = createSpecPageLimit();
  const unreadPage = createSpecPageLimit();
  const metricsState = createSpecMetricsState();
  const unlinked = createMemo(() => {
    const v = view();
    return v ? unlinkedPart(v) : undefined;
  });
  const unlinkedSummary = () => {
    const part = unlinked();
    return part?.read === "ok" ? figure(part.rows.length, "decision") : "Decisions not read";
  };
  const changePeriod = (value: string) => {
    if (String(days()) === value) return;
    setMeasuresOpen(false);
    setRowsOpen(false);
    setUnlinkedOpen(false);
    setSessionsOpen(false);
    setUseKind("worker");
    setOpen(null);
    [rowsPage, unlinkedPage, actorsPage, gapsPage, unreadPage].forEach((page) => page.reset());
    metricsState.reset();
    setDays(Number(value) as SpecPeriodDays);
  };
  const changeUseKind = (kind: UseKind) => {
    if (kind === useKind()) return;
    setUseKind(kind);
    [actorsPage, gapsPage, unreadPage].forEach((page) => page.reset());
  };
  const openCount = createMemo(() => {
    const v = view();
    return v ? [...v.snapshot, ...v.events].find((c) => c.id === open() && c.rows !== null) : undefined;
  });
  let folds: HTMLDivElement | undefined;
  const focusInView = (el: HTMLElement | null | undefined) => {
    el?.focus({ preventScroll: true });
    el?.scrollIntoView({ block: "nearest" });
  };
  const showRows = (c: SpecCount | null) => {
    const id = c?.id ?? null;
    if (id !== open()) rowsPage.reset();
    setOpen(id);
    setRowsOpen(true);
    announce(c ? `${c.label}: ${countFigure(c)} ${countOf(c)}. Rows listed below.` : "All promises listed.");
    queueMicrotask(() => focusInView(folds?.querySelector<HTMLElement>("#spec-rows")));
  };
  // Remember the specific link, including when several rows link to the same promise.
  let opener: { href: string; panel: string; measure?: string; group?: string; row?: string; occurrence: number } | undefined;
  const rememberOpener: JSX.EventHandler<HTMLDivElement, MouseEvent> = (e) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey || !(e.target instanceof Element)) return;
    const link = e.target.closest<HTMLAnchorElement>("a[href]");
    const panel = link?.closest<HTMLElement>(".spec-page-fold-body");
    const href = link?.getAttribute("href");
    if (!link || !panel || !href?.startsWith(`${projectTabHref(projectId, "spec").split("?")[0]}/`)) return;
    const measure = link.closest<HTMLElement>("[data-measure]");
    const group = link.closest<HTMLElement>("[data-shown], [data-pending]");
    const row = link.closest<HTMLElement>("[data-spec-row], [data-row]");
    const candidates = promiseLinks(row ?? group ?? measure ?? panel, href);
    opener = { href, panel: panel.id, measure: measure?.dataset.measure, group: group?.hasAttribute("data-pending") ? "data-pending" : group ? "data-shown" : undefined, row: row?.dataset.specRow ?? row?.dataset.row, occurrence: candidates.indexOf(link) };
  };
  // Look only at mounted links after Back; no detached DOM is retained in tab state.
  createEffect(on(promise, (now, before) => {
    if (now || !before) return;
    const source = opener?.href === specPromiseHref(projectId, before) ? opener : undefined;
    opener = undefined;
    if (!source || source.panel === "spec-rows-panel") setRowsOpen(true);
    if (source?.measure) setMeasuresOpen(true);
    queueMicrotask(() => {
      if (!folds?.isConnected || promise()) return;
      if (!source) {
        focusInView(folds.querySelector<HTMLElement>("#spec-rows"));
        return;
      }
      const panel = folds.querySelector<HTMLElement>(`#${source.panel}`);
      const measure = source.measure ? Array.from(panel?.querySelectorAll<HTMLElement>("[data-measure]") ?? []).find((el) => el.dataset.measure === source.measure) : panel;
      const group = source.group ? measure?.querySelector<HTMLElement>(`[${source.group}]`) : measure;
      const row = source.row ? Array.from(group?.querySelectorAll<HTMLElement>("[data-spec-row], [data-row]") ?? []).find((el) => (el.dataset.specRow ?? el.dataset.row) === source.row) : group;
      const link = row && promiseLinks(row, source.href)[source.occurrence];
      const heading = group?.querySelector<HTMLElement>("[data-measure-rows-head]") ?? (source.group === "data-pending" ? measure?.querySelector<HTMLElement>("[data-measure-pending-head]") : undefined);
      focusInView(link ?? heading ?? panel?.closest(".spec-page-fold")?.querySelector<HTMLElement>("h3"));
    });
  }));

  return (
    // The last resort: whatever fails while drawing an answer is said here, in the tab, and never leaves it blank.
    <ErrorBoundary
      fallback={(err) => (
        <Banner
          tone="error"
          title="This tab couldn't draw what it read."
          body={`${err instanceof Error ? err.message : String(err)} Nothing was changed.`}
          action={
            <button type="button" class="button button-sm" onClick={() => location.reload()}>
              Reload
            </button>
          }
        />
      )}
    >
    <Show
      when={!promise()}
      fallback={
        <Show when={view() && index() && !unreadableState(view()!)} fallback={<Show when={view() && unreadableState(view()!)} fallback={<ReadState poll={poll} host={host()} />}>{(u) => <Unreadable state={u()} onRead={() => poll.refetch()} />}</Show>}>
          <ProjectSpecPromise projectId={projectId} id={promise()!} view={view()!} index={index()!} backHref={projectTabHref(projectId, "spec")} />
        </Show>
      }
    >
      <div class="project-tab-head">
        <div class="project-tab-head-text">
          <h2 class="project-tab-h2">Spec</h2>
          <p class="project-tab-lede">What this project promises, the decisions behind it, and the tests named for it. Read from its own spec and local sessions.</p>
        </div>
      </div>
      <Show when={view()} fallback={<ReadState poll={poll} host={host()} />}>
        {(v) => (
          <>
            <Show when={poll.error()}>
              {(e) => (
                <Banner
                  tone="warn"
                  title="Couldn't read the spec again."
                  body={`${e()} What's below is the last read.`}
                  action={
                    <button type="button" class="button button-sm" onClick={() => poll.refetch()}>
                      Read Again
                    </button>
                  }
                />
              )}
            </Show>
            <Show when={missingLine(v().missing)}>{(line) => <Banner tone="warn" title={line()} body={MISSING_NOTE} />}</Show>
            <Show when={unreadableState(v())}>{(u) => <Unreadable state={u()} onRead={() => poll.refetch()} />}</Show>
            <Show when={!unreadableState(v())}>
            <Show
              when={!emptyState(v(), props.name)}
              fallback={
                <section class="card" aria-label="Spec">
                  <div class="empty">
                    <p class="empty-title">{emptyState(v(), props.name)!.title}</p>
                    <p class="empty-body">{emptyState(v(), props.name)!.body}</p>
                  </div>
                </section>
              }
            >
              <Show when={checksNote(v().checks)}>{(n) => <Banner tone="warn" title={n().title} body={n().body} />}</Show>
              <section class="card orgs-section" aria-labelledby="spec-now">
                <div class="spec-head-text">
                  <h3 class="orgs-h2" id="spec-now">
                    Now
                  </h3>
                  <p class="spec-page-note">
                    What the spec says as read
                    <Show when={v().revisionRead} fallback=", at a revision that couldn't be told">
                      {(rev) => (
                        <>
                          {" at revision "}
                          <span class="spec-mono" title={rev()}>
                            {shortRevision(rev())}
                          </span>
                        </>
                      )}
                    </Show>
                    . The period doesn't change these.
                  </p>
                </div>
                <Counts counts={v().snapshot} open={open()} expanded={rowsOpen()} onOpen={showRows} />
              </section>

              <section class="card orgs-section" aria-labelledby="spec-period" aria-busy={reading() ? "true" : undefined}>
                <div class="spec-head">
                  <div class="spec-head-text">
                    <h3 class="orgs-h2" id="spec-period">
                      In the period
                    </h3>
                    <p class="spec-page-note">
                      {periodDays(v().interval)}, in {periodRule(v().interval)}
                    </p>
                  </div>
                  {/* The kit labels it by `for`, not by wrapping: a label around a select takes the picked option into the control's name. */}
                  <Select
                    id="spec-period-select"
                    class="spec-period"
                    label="Period"
                    value={String(days())}
                    onChange={changePeriod}
                    options={SPEC_PERIOD_DAYS.map((d) => ({ value: String(d), label: periodLabel(d) }))}
                  />
                </div>
                <Show when={reading()}>
                  <p class="spec-page-note" role="status">
                    Reading {periodLabel(days()).toLowerCase()}. What's below is the period above until it lands.
                  </p>
                </Show>
                <Counts counts={v().events} open={open()} expanded={rowsOpen()} onOpen={showRows} />
              </section>

              <div class="spec-folds" ref={folds} onClick={rememberOpener}>
                <ProjectSpecMetrics projectId={projectId} view={v()} index={index()!} updates={{ metric: updates, error: updatesError, unserved: updatesUnserved, retry: readUpdates }} state={metricsState} expanded={measuresOpen()} onToggle={() => setMeasuresOpen((open) => !open)} />
                <SpecFold
                  id="spec-rows"
                  title={openCount()?.label ?? "All promises"}
                  summary={openCount() ? `${countFigure(openCount()!)} ${countOf(openCount()!)}` : figure(v().promises.length, "promise")}
                  expanded={rowsOpen()}
                  onToggle={() => setRowsOpen((open) => !open)}
                >
                  <Show when={openCount()}>
                    {(c) => (
                      <div class="spec-head">
                        <p class="spec-page-note spec-head-text">{countFigure(c())} {countOf(c())}. {c().definition}</p>
                        <button type="button" class="button" onClick={() => showRows(null)}>Show All Promises</button>
                      </div>
                    )}
                  </Show>
                  <Rows
                    projectId={projectId}
                    view={v()}
                    index={index()!}
                    count={openCount()}
                    typed={typed()}
                    onTyped={(t) => {
                      setTyped(t);
                      rowsPage.reset();
                    }}
                    drawn={rowsPage.limit()}
                    onMore={rowsPage.more}
                  />
                </SpecFold>
                <SpecFold
                  id="spec-unlinked"
                  title="Unlinked decisions"
                  summary={unlinkedSummary()}
                  expanded={unlinkedOpen()}
                  onToggle={() => setUnlinkedOpen((open) => !open)}
                >
                  <Unlinked interval={v().interval} part={unlinked()!} index={index()!} page={unlinkedPage} />
                </SpecFold>
                <SpecFold
                  id="spec-sessions"
                  title="Local activity by session"
                  summary={useSummaryLine(v())}
                  summaryData={useSummaryData(v(), useKind(), updates())}
                  sectionData={{ "data-spec-use": "true", "data-spec-kind": useKind() === "worker" ? "workers" : "chats" }}
                  expanded={sessionsOpen()}
                  onToggle={() => setSessionsOpen((open) => !open)}
                >
                  <Sessions view={v()} kind={useKind()} onKind={changeUseKind} actorsPage={actorsPage} gapsPage={gapsPage} unreadPage={unreadPage} updates={{ metric: updates, error: updatesError, unserved: updatesUnserved, retry: readUpdates }} />
                </SpecFold>
              </div>
            </Show>
            </Show>
          </>
        )}
      </Show>
    </Show>
    </ErrorBoundary>
  );
}

/** The spec is there and couldn't be read: the reason, and the read again. Nothing is listed or counted under it. */
function Unreadable(props: { state: { title: string; body: string }; onRead(): void }) {
  return (
    <Banner
      tone="error"
      title={props.state.title}
      body={props.state.body}
      action={
        <button type="button" class="button button-sm" onClick={props.onRead}>
          Read Again
        </button>
      }
    />
  );
}

/** Before the first read lands: what is happening, or what failed and where. Never an empty page. */
function ReadState(props: { poll: { error(): string | null; refetch(): void }; host: string | null }) {
  return (
    <Show when={props.poll.error()} fallback={<Placeholder lines={5} label="Reading this project's spec" />}>
      {(e) => (
        <Banner
          tone="error"
          title={props.host ? `This project's spec isn't available from ${hostLabel(props.host)}.` : "Couldn't read this project's spec."}
          body={`${e()} Nothing was changed.`}
          action={
            <button type="button" class="button button-sm" onClick={() => props.poll.refetch()}>
              Read Again
            </button>
          }
        />
      )}
    </Show>
  );
}

/** A group of counts. One that was read is a button: pressing it lists the rows it counted. One that wasn't read says so, with why. */
function Counts(props: { counts: readonly SpecCount[]; open: SpecCount["id"] | null; expanded: boolean; onOpen(c: SpecCount | null): void }) {
  const body = (c: SpecCount, pressed: boolean): JSX.Element => (
    <>
      <span class="spec-count-label">
        <Show when={pressed}>
          <Icon name="check" small />
        </Show>
        {c.label}
      </span>
      <span class="spec-count-figure">{countFigure(c)}</span>
      <span class="spec-count-of">{countOf(c)}</span>
      <span class="spec-count-def">{c.definition}</span>
      <Show when={countWhy(c)}>{(w) => <span class="spec-count-why">{w()}</span>}</Show>
      <Show when={pressed}>
        <span class="spec-count-open">Its rows are listed below.</span>
      </Show>
    </>
  );
  return (
    <ul class="spec-counts">
      <For each={props.counts}>
        {(c) => (
          <li>
            <Show when={c.rows !== null} fallback={<div class="spec-count spec-count-unread">{body(c, false)}</div>}>
              <button type="button" class="spec-count" aria-pressed={props.expanded && props.open === c.id} onClick={() => props.onOpen(props.expanded && props.open === c.id ? null : c)}>
                {body(c, props.expanded && props.open === c.id)}
              </button>
            </Show>
          </li>
        )}
      </For>
    </ul>
  );
}

/** The rows under the counts: every promise, or the rows the open count counted, in the list it keys into. */
function Rows(props: {
  projectId: string;
  view: SpecView;
  index: SpecIndex;
  count: SpecCount | undefined;
  typed: string;
  onTyped(t: string): void;
  drawn: number;
  onMore(): void;
}) {
  const rows = createMemo((): SpecCountRows => (props.count ? countRows(props.count, props.index) : null) ?? { of: "promises", rows: props.view.promises, missing: 0 });
  const titleOf = (id: string) => props.index.promise(id)?.title;
  const actors = createMemo(() => actorsOf(props.view));
  return (
    <>
      <Switch>
        <Match when={rows().rows.length === 0}>
          <p class="orgs-empty">{(props.count && countWhy(props.count)) ?? "This count names no rows."}</p>
        </Match>
        <Match when={rows().of === "promises" && (rows().rows as SpecPromise[])}>{(list) => <PromiseRows projectId={props.projectId} rows={list()} headings={props.count ? [] : props.index.findHeadings(props.typed)} index={props.index} checksRead={checksRead(props.view.checks)} typed={props.typed} onTyped={props.onTyped} drawn={props.drawn} onMore={props.onMore} />}</Match>
        <Match when={rows().of === "decisions" && rows() as Extract<SpecCountRows, { of: "decisions" }>}>
          {(r) => (
            <ul class="spec-items">
              <For each={r().rows.slice(0, props.drawn)}>
                {(d) => <DecisionItem d={d} outside={!d.inPeriod} lookup={props.index.decision} replacedBy={props.index.replacedBy(d.id)} where={d.promise ? <PromiseLink projectId={props.projectId} id={d.promise} title={titleOf(d.promise)} /> : undefined} />}
              </For>
            </ul>
          )}
        </Match>
        <Match when={rows().of === "unlinked" && rows() as Extract<SpecCountRows, { of: "unlinked" }>}>
          {(r) => (
            <ul class="spec-items">
              <For each={r().rows.slice(0, props.drawn)}>{(d) => <DecisionItem d={d} lookup={props.index.unlinked} why={unlinkedLine(d)} />}</For>
            </ul>
          )}
        </Match>
        <Match when={rows().of === "results" && rows() as Extract<SpecCountRows, { of: "results" }>}>
          {(r) => <ResultsTable rows={r().rows.slice(0, props.drawn)} revisionRead={props.view.revisionRead} withTest={{ projectId: props.projectId, titleOf }} caption={props.count?.label ?? "Test results"} />}
        </Match>
        <Match when={rows().of === "activity" && rows() as Extract<SpecCountRows, { of: "activity" }>}>
          {(r) => <ActivityTable rows={r().rows.slice(0, props.drawn)} actorOf={(key) => actors().get(key)} withPromise={{ projectId: props.projectId, titleOf }} caption={props.count?.label ?? "Local activity"} />}
        </Match>
      </Switch>
      <Show when={rows().of !== "promises"}>
        <SpecPager total={rows().rows.length} shown={Math.min(rows().rows.length, props.drawn)} onMore={props.onMore} />
      </Show>
      <Show when={missingRowsLine(rows().missing)}>{(line) => <p class="spec-line">{line()}</p>}</Show>
    </>
  );
}

/** Promises as a table that stacks on a phone: a row opens its promise. A find field narrows them; the line beside it says how many show. */
export function PromiseRows(props: { projectId: string; rows: readonly SpecPromise[]; /** With an open difference: first, and in no count. */ headings: readonly SpecHeading[]; index: SpecIndex; /** False: the checks weren't read, so no row shows a check or a test state. */ checksRead: boolean; typed: string; onTyped(t: string): void; drawn: number; onMore(): void }) {
  const found = createMemo(() => props.index.find(props.rows, props.typed));
  const incomplete = createMemo(() => props.rows.some((p) => typeof p.text !== "string"));
  const shown = createMemo(() => found().rows.slice(0, props.drawn));
  return (
    <>
      <div class="spec-find">
        <SearchField
          label="Find a promise"
          placeholder="Find a promise"
          hint={<>Search words, titles, IDs, files, tests, decisions, and reasons.<Show when={incomplete()}> Some promises' words aren't available to search.</Show></>}
          spellcheck={false}
          value={props.typed}
          onInput={props.onTyped}
        />
      </div>
      <Show when={found().rows.length || props.headings.length} fallback={<p class="orgs-empty">{figure(props.rows.length, "promise")} searched. No match here.</p>}>
        <div class="md md-table-wrap spec-table-wrap">
          <table class="spec-page-table">
            <caption class="visually-hidden">Promises</caption>
            <thead>
              <tr>
                <th scope="col">Promise</th>
                <th scope="col">Check</th>
                <th scope="col">Named tests</th>
                <th scope="col">Decisions</th>
              </tr>
            </thead>
            <tbody>
              <For each={props.headings}>
                {(h) => (
                  <tr class="spec-row-link" data-heading={h.id}>
                    <th scope="row">
                      <a class="spec-row-title" href={specPromiseHref(props.projectId, h.id)}>
                        {h.title}
                      </a>
                      <span class="spec-row-meta spec-mono">{h.id}</span>
                      <OpenMark open={h.open} />
                    </th>
                    <td colSpan={3} data-label="Kind">
                      <span class="spec-cell-note">{HEADING_LINE}</span>
                    </td>
                  </tr>
                )}
              </For>
              <For each={shown()}>
                {(p) => (
                  <tr class="spec-row-link">
                    <th scope="row">
                      <a class="spec-row-title" href={specPromiseHref(props.projectId, p.id)}>
                        {p.title}
                      </a>
                      <span class="spec-row-meta spec-mono">{p.id}</span>
                      <span class="spec-row-meta">{labelsLine(p)}</span>
                      <OpenMark open={p.open} />
                      <Show when={found().matches.get(p.id)}>{(label) => <span class="spec-row-meta">Matched: {label()}</span>}</Show>
                    </th>
                    <td data-label="Check">
                      <Show when={props.checksRead && checkWasRead(p)} fallback={<span class="spec-cell-note">{CHECKS_NOT_READ}</span>}>
                        <span class="spec-cell">
                          <MarkChip mark={checkMark(p)} />
                          <span class="spec-cell-note">{codeMovedWord(p)}</span>
                        </span>
                      </Show>
                    </td>
                    <td data-label="Named tests">
                      <Show when={props.checksRead} fallback={<span class="spec-cell-note">{CHECKS_NOT_READ}</span>}>
                        <Show when={p.testState !== "none-linked" && p.testState !== "not-read"} fallback={<span class="spec-cell-note">{testMark(p.testState).word}</span>}>
                          <MarkChip mark={testMark(p.testState)} />
                        </Show>
                      </Show>
                    </td>
                    <td data-label="Decisions">
                      <span classList={{ "spec-cell-note": p.decisionIds.length === 0 }}>{decisionsWord(p.decisionIds.length)}</span>
                    </td>
                  </tr>
                )}
              </For>
            </tbody>
          </table>
        </div>
      </Show>
      <SpecPager total={props.rows.length} shown={shown().length} matching={props.typed.trim() ? found().rows.length : undefined} onMore={props.onMore} />
    </>
  );
}

type Page = ReturnType<typeof createSpecPageLimit>;

/** Decisions local sessions recorded that are on no current promise: listed apart, each with why, never under a promise. */
function Unlinked(props: { interval: SpecView["interval"]; part: UnlinkedPart; index: SpecIndex; page: Page }) {
  const rows = () => props.part.read === "ok" ? props.part.rows : [];
  const shown = createMemo(() => rows().slice(0, props.page.limit()));
  return (
    <>
      <p class="spec-page-note">Decisions this project's local sessions recorded, {periodDays(props.interval)}, that are on no current promise.</p>
      <Show when={rows().length} fallback={<p class="orgs-empty">{unlinkedEmptyLine(props.part, props.interval)}</p>}>
        <ul class="spec-items">
          <For each={shown()}>{(d) => <DecisionItem d={d} lookup={props.index.unlinked} why={unlinkedLine(d)} />}</For>
        </ul>
        <SpecPager total={rows().length} shown={shown().length} onMore={props.page.more} />
      </Show>
      <Show when={unlinkedOutsideLine(props.part)}>{(line) => <p class="spec-line">{line()}</p>}</Show>
    </>
  );
}

/**
 * Local activity by session: the period's project-wide Spec use figures, then the editing sessions of the selected
 * kind (Workers by default) with their calls, timing, rule delivery and draft attempts. Mapping gaps and sessions
 * that couldn't be read are listed apart. The workers/chats choice narrows only these lists: the figures and every
 * metric stay project-wide. Tool calls and command attempts are counted apart, and a command answer is never
 * confirmed.
 */
function Sessions(props: {
  view: SpecPage;
  kind: UseKind;
  onKind(kind: UseKind): void;
  actorsPage: Page;
  gapsPage: Page;
  unreadPage: Page;
  updates: UpdatesState;
}) {
  const a = () => props.view.activity;
  const reported = () => props.view.useReported && a().use.read === "ok";
  const useOk = () => {
    const u = a().use;
    return u.read === "ok" ? u : undefined;
  };
  const useNotRead = () => {
    const u = a().use;
    return u.read === "not-read" ? u : undefined;
  };
  const counts = createMemo(() => useFilterCounts(a().use));
  const sessions = createMemo(() => useOk()?.sessions ?? []);
  const useByKey = createMemo(() => new Map(sessions().map((s) => [s.actor.key, s] as const)));
  const useOf = (key: string) => useByKey().get(key);
  const useSessions = createMemo(() => sessions().filter((s) => s.actor.kind === props.kind));
  const groups = createMemo(() => new Map(a().actors.map((g) => [g.actor.key, g] as const)));
  // One row per editing session that mapped a promise; a session that mapped none is in the gap list below.
  // A host without Spec use keeps its old actor groups, with no use column.
  const rows = createMemo(() => {
    if (!reported()) return a().actors.map((g) => ({ actor: g.actor, use: undefined as SpecActivityUse | undefined, group: g }));
    return useSessions()
      .filter((s) => s.mappedPromises > 0)
      .map((s) => ({ actor: s.actor, use: s, group: groups().get(s.actor.key) }));
  });
  const shownRows = createMemo(() => rows().slice(0, props.actorsPage.limit()));
  const gapsList = createMemo(() => a().mappingGaps.filter((g) => !reported() || g.actor.kind === props.kind));
  const unreadList = createMemo(() => a().unread.filter((u) => !reported() || u.actor.kind === props.kind));
  const shownGaps = createMemo(() => gapsList().slice(0, props.gapsPage.limit()));
  const shownUnread = createMemo(() => unreadList().slice(0, props.unreadPage.limit()));
  const actors = createMemo(() => {
    const out = actorsOf(props.view);
    for (const s of sessions()) out.set(s.actor.key, s.actor);
    for (const g of a().actors) out.set(g.actor.key, g.actor);
    return out;
  });
  const parentOf = (actor: SpecActivityActor) => (actor.parent ? actors().get(actor.parent) : undefined);
  const excludedByKey = createMemo(() => {
    const u = a().use;
    return new Map((u.read === "ok" ? u.excluded : []).map((e) => [e.actor.key, e] as const));
  });
  const excludedOf = (key: string) => excludedByKey().get(key);
  const editingOfKind = createMemo(() => useSessions().length);
  const nothing = () => rows().length === 0 && gapsList().length === 0 && unreadList().length === 0;
  const emptyLine = () => reported()
    ? editingOfKind() === 0
      ? `No ${useKindWord(props.kind)} edited code in this period.`
      : `No ${useKindWord(props.kind)} edited a file a promise maps ${periodDays(props.view.interval)}.`
    : `No local session edited a file a promise maps ${periodDays(props.view.interval)}.`;
  const Actor = (p: { actor: SpecActivityActor }) => (
    <span class="spec-cell">
      <span>{actorName(p.actor)}</span>
      <Show when={actorLine(p.actor, parentOf(p.actor))}>{(line) => <span class="spec-row-meta">{line()}</span>}</Show>
    </span>
  );
  return (
    <>
      <p class="spec-page-note">The period selects sessions and mapped edits. Lookup timing uses each session's first recorded edit, even if it was earlier. Chats and workers are separate, as are tool calls and command attempts.</p>
      <Show when={reported()}>
        <div class="spec-use-filter">
          <div class="spec-use-kinds" role="group" aria-label="Sessions counted">
            <button id="spec-sessions-workers" type="button" class="button" aria-pressed={props.kind === "worker" ? "true" : "false"} onClick={() => props.onKind("worker")}>
              Workers <span class="chip chip-count">{counts().workers}</span>
            </button>
            <button id="spec-sessions-chats" type="button" class="button" aria-pressed={props.kind === "parent" ? "true" : "false"} onClick={() => props.onKind("parent")}>
              Chats <span class="chip chip-count">{counts().chats}</span>
            </button>
          </div>
        </div>
        <Show when={useSharesLine(props.view)}>{(line) => <p class="spec-page-note spec-use-shares" id="spec-sessions-shares">{line()}</p>}</Show>
      </Show>
      <LandingsLine updates={props.updates} measured={props.view.measured} />
      <Show when={!props.view.useReported && a().read === "ok"}>
        <p class="spec-line" data-spec-use-unreported="true">{USE_NOT_REPORTED} The rows below are the ones this host can still read.</p>
      </Show>
      <Show when={props.view.useReported && a().read === "ok" ? useNotRead() : undefined}>
        {(u) => <p class="spec-line">Spec use wasn't read. {u().why}</p>}
      </Show>
      <Show when={a().read === "ok"} fallback={<p class="spec-line">{activityUnreadLine(props.view)}</p>}>
        <Show when={!nothing()} fallback={<p class="orgs-empty">{emptyLine()}</p>}>
          <Show when={rows().length}>
            <div class="md md-table-wrap spec-table-wrap">
              <table class="spec-page-table">
                <caption class="visually-hidden">Readings by session</caption>
                <thead>
                  <tr>
                    <th scope="col">Session</th>
                    <Show when={reported()}><th scope="col">Spec use</th></Show>
                    <th scope="col">Promises it mapped, by reading</th>
                  </tr>
                </thead>
                <tbody>
                  <For each={shownRows()}>
                    {(row) => (
                      <tr data-actor={row.actor.key} data-session={row.actor.key} data-spec-kind={row.actor.kind === "worker" ? "worker" : "chat"}>
                        <th scope="row">
                          <Actor actor={row.actor} />
                        </th>
                        <Show when={reported()}><td data-label="Spec use"><UseCell use={row.use} /></td></Show>
                        <td data-label="By reading">{row.group ? groupLine(row.group) || <span class="spec-cell-note">The read gave it no figures.</span> : <span class="spec-cell-note">The read gave it no figures.</span>}</td>
                      </tr>
                    )}
                  </For>
                </tbody>
              </table>
            </div>
            <SpecPager total={rows().length} shown={shownRows().length} onMore={props.actorsPage.more} label="Show more readings by session" />
          </Show>
          <Show when={gapsList().length}>
            <h4 class="orgs-h3">Sessions that mapped no promise</h4>
            <ul class="spec-items">
              <For each={shownGaps()}>
                {(g) => (
                  <li class="spec-item" data-actor={g.actor.key} data-session={g.actor.key} data-spec-kind={g.actor.kind === "worker" ? "worker" : "chat"}>
                    <Actor actor={g.actor} />
                    <Show when={reported()}>
                      <Show when={useOf(g.actor.key)} fallback={<span class="spec-cell spec-use"><span class="spec-cell-note">{excludedOf(g.actor.key) ? "Spec use not counted." : "No confirmed edit in this period."}</span></span>}>
                        {(s) => <UseCell use={s()} />}
                      </Show>
                    </Show>
                    <p class="spec-line">{mappingGapLine(g)}</p>
                  </li>
                )}
              </For>
            </ul>
            <SpecPager total={gapsList().length} shown={shownGaps().length} onMore={props.gapsPage.more} label="Show more sessions that mapped no promise" />
          </Show>
          <Show when={unreadList().length}>
            <h4 class="orgs-h3">Sessions that couldn't be read</h4>
            <ul class="spec-items">
              <For each={shownUnread()}>
                {(u) => (
                  <li class="spec-item" data-actor={u.actor.key} data-session={u.actor.key} data-spec-kind={u.actor.kind === "worker" ? "worker" : "chat"}>
                    <Actor actor={u.actor} />
                    <Show when={reported()}><span class="spec-cell spec-use"><span class="spec-cell-note">Spec use not read.</span></span></Show>
                    <p class="spec-line">{unreadLine(u)}</p>
                  </li>
                )}
              </For>
            </ul>
            <SpecPager total={unreadList().length} shown={shownUnread().length} onMore={props.unreadPage.more} label="Show more sessions that couldn't be read" />
          </Show>
        </Show>
      </Show>
    </>
  );
}

/** One editing session's use figures, with every source and outcome on its own line. No file path, promise id or draft name. */
function UseCell(props: { use: SpecActivityUse | undefined }) {
  const whyOf = (session: SpecActivityUse): string | undefined => lookedFirstWhyLine(session.lookedFirstWhy) ?? lookedFirstWhy(session);
  return (
    <Show when={props.use} fallback={<span class="spec-cell-note">Spec use not reported.</span>}>
      {(s) => (
        <span
          class="spec-cell spec-use"
          data-spec-tool-calls={s().toolCalls}
          data-spec-tool-answers={s().toolAnswered}
          data-spec-tool-failures={s().toolFailed}
          data-spec-tool-unknowns={s().toolUnknown}
          data-spec-command-attempts={s().commandAttempts}
          data-spec-command-failures={s().commandFailed}
          data-spec-command-unknown={s().commandUnknown}
          data-spec-command-unconfirmed={s().commandUnconfirmed}
          data-spec-looked-first={s().lookedFirst}
          data-spec-rule-before={s().rulesBeforeEditing}
          data-spec-mapped-promises={s().mappedPromises}
          data-spec-draft-attempts={s().draftEdits}
          data-spec-mode={s().mode ? (s().mode!.spec ? "on" : "off") : "unknown"}
          {...((s().resumed ? { "data-spec-resumed": "true" } : {}) as JSX.HTMLAttributes<HTMLSpanElement>)}
        >
          <span>{toolCallsLine(toolCallsOf(s()))}</span>
          <span title="A command's answer is never confirmed.">{commandAttemptsLine(commandCallsOf(s()))}</span>
          <span>{lookedFirstLine(s().lookedFirst, whyOf(s()))}</span>
          <span>{ruleBeforeLine(s().mappedPromises, s().rulesBeforeEditing)}</span>
          <span>{draftAttemptsLine(s().draftEdits)}</span>
          <span>{modeLine(s().mode)}</span>
          <Show when={s().resumed}><span class="spec-row-meta">Started before this period.</span></Show>
        </span>
      )}
    </Show>
  );
}

/** The period's distinct landings, outside the workers/chats filter; its own read lands when it lands. */
function LandingsLine(props: { updates: UpdatesState; measured: boolean }) {
  const metric = () => props.updates.metric();
  const distinct = () => {
    const m = metric();
    return m && m.read === "ok" ? m.distinctLandings : undefined;
  };
  const data = () => {
    const d = distinct();
    return d ? { "data-spec-landings-updated": d.updated, "data-spec-landings-total": d.total } : {};
  };
  const words = () => {
    if (!props.measured) return "This host doesn't report the period's measures, so landed wording isn't read.";
    const error = props.updates.error();
    if (error) return `Couldn't read landed wording. ${error}`;
    if (props.updates.unserved()) return "This host doesn't report landed wording.";
    const m = metric();
    if (!m) return "Reading landed wording…";
    if (m.read !== "ok") return `Landed wording wasn't read. ${m.why}`;
    const d = m.distinctLandings;
    if (!d) return "This host doesn't report landings counted once.";
    return distinctLandingsLine(d);
  };
  return (
    <div class="spec-use-landings">
      <p class="spec-line" id="spec-sessions-landings" role="status" {...(data() as JSX.HTMLAttributes<HTMLParagraphElement>)}>{words()}</p>
      <Show when={distinct()?.definition}>{(definition) => <p class="spec-page-note">{definition()}</p>}</Show>
      <Show when={props.updates.error()}>
        <button type="button" class="button button-sm" onClick={() => props.updates.retry()}>Read Again</button>
      </Show>
    </div>
  );
}
