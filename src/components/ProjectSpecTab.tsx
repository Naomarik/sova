import { createEffect, createMemo, createSignal, ErrorBoundary, For, type JSX, Match, on, onCleanup, Show, Switch } from "solid-js";
import type { SpecActivityActor } from "../../shared/spec-activity";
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
  CHECKS_NOT_READ,
  checksNote,
  checksRead,
  codeMovedWord,
  completeMetric,
  completeView,
  countFigure,
  countOf,
  countRows,
  countWhy,
  decisionsWord,
  emptyState,
  groupLine,
  indexView,
  labelsLine,
  mappingGapLine,
  MISSING_NOTE,
  missingLine,
  missingRowsLine,
  periodDays,
  periodLabel,
  periodOf,
  periodRule,
  promiseMatches,
  shortRevision,
  SPEC_PERIOD_DAYS,
  type SpecCountRows,
  type SpecIndex,
  type SpecPeriodDays,
  testMark,
  unlinkedEmptyLine,
  unlinkedLine,
  unlinkedOutsideLine,
  unlinkedPart,
  unreadableState,
  unreadLine,
} from "../lib/spec-tab";
import { announce } from "../lib/ui-state";
import { ProjectSpecMetrics } from "./ProjectSpecMetrics";
import { ProjectSpecPromise } from "./ProjectSpecPromise";
import { ActivityTable, DecisionItem, MarkChip, PromiseLink, ResultsTable } from "./ProjectSpecParts";
import { Banner, Icon, Placeholder } from "./ui";
import "../spec-tab.css";

/** Promise rows drawn at a time; Show More draws the next ones. */
const PAGE = 50;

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

  // Which count's rows show under the counts (none: every promise), what was typed to find a promise, how many rows are drawn.
  const [open, setOpen] = createSignal<SpecCount["id"] | null>(null);
  const [typed, setTyped] = createSignal("");
  const [drawn, setDrawn] = createSignal(PAGE);
  const openCount = createMemo(() => {
    const v = view();
    return v ? [...v.snapshot, ...v.events].find((c) => c.id === open() && c.rows !== null) : undefined;
  });
  let rowsHead: HTMLHeadingElement | undefined;
  const rowLinks = new Map<string, HTMLAnchorElement>();
  const showRows = (c: SpecCount | null) => {
    setOpen(c?.id ?? null);
    setDrawn(PAGE);
    announce(c ? `${c.label}: ${countFigure(c)} ${countOf(c)}. Rows listed below.` : "All promises listed.");
    queueMicrotask(() => {
      rowsHead?.focus({ preventScroll: true });
      rowsHead?.scrollIntoView({ block: "nearest" });
    });
  };
  // Back from a promise: focus returns to the row that opened it, or to the rows' heading when it is no longer drawn.
  createEffect(
    on(promise, (now, before) => {
      if (now || !before) return;
      queueMicrotask(() => {
        // A link kept from an earlier draw may be off the page by now: only one still drawn takes focus.
        const link = rowLinks.get(before);
        (link?.isConnected ? link : rowsHead)?.focus();
      });
    }),
  );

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
                  <p class="spec-note">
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
                <Counts counts={v().snapshot} open={open()} onOpen={showRows} />
              </section>

              <section class="card orgs-section" aria-labelledby="spec-period" aria-busy={reading() ? "true" : undefined}>
                <div class="spec-head">
                  <div class="spec-head-text">
                    <h3 class="orgs-h2" id="spec-period">
                      In the period
                    </h3>
                    <p class="spec-note">
                      {periodDays(v().interval)}, in {periodRule(v().interval)}
                    </p>
                  </div>
                  {/* Labelled by `for`, not by wrapping: a label around a select takes the picked option into the control's name. */}
                  <div class="field spec-period">
                    <label class="field-label" for="spec-period-select">
                      Period
                    </label>
                    <span class="select-wrap">
                      <select class="select" id="spec-period-select" value={String(days())} onChange={(e) => setDays(Number(e.currentTarget.value) as SpecPeriodDays)}>
                        <For each={SPEC_PERIOD_DAYS}>
                          {(d) => (
                            <option value={String(d)} selected={d === days()}>
                              {periodLabel(d)}
                            </option>
                          )}
                        </For>
                      </select>
                      <span class="select-caret" aria-hidden="true">
                        <Icon name="chevron-down" small />
                      </span>
                    </span>
                  </div>
                </div>
                <Show when={reading()}>
                  <p class="spec-note" role="status">
                    Reading {periodLabel(days()).toLowerCase()}. What's below is the period above until it lands.
                  </p>
                </Show>
                <Counts counts={v().events} open={open()} onOpen={showRows} />
              </section>

              <ProjectSpecMetrics projectId={projectId} view={v()} index={index()!} updates={{ metric: updates, error: updatesError, unserved: updatesUnserved, retry: readUpdates }} />

              <section class="card orgs-section" aria-labelledby="spec-rows">
                <div class="spec-head">
                  <div class="spec-head-text spec-focus" tabindex="-1" ref={rowsHead}>
                    <h3 class="orgs-h2" id="spec-rows">
                      {openCount()?.label ?? "All promises"}
                    </h3>
                    <Show when={openCount()}>
                      {(c) => (
                        <p class="spec-note">
                          {countFigure(c())} {countOf(c())}. {c().definition}
                        </p>
                      )}
                    </Show>
                  </div>
                  <Show when={openCount()}>
                    <button type="button" class="button" onClick={() => showRows(null)}>
                      Show All Promises
                    </button>
                  </Show>
                </div>
                <Rows
                  projectId={projectId}
                  view={v()}
                  index={index()!}
                  count={openCount()}
                  typed={typed()}
                  onTyped={(t) => {
                    setTyped(t);
                    setDrawn(PAGE);
                  }}
                  drawn={drawn()}
                  onMore={() => setDrawn((n) => n + PAGE)}
                  rowRef={(id, el) => rowLinks.set(id, el)}
                />
              </section>

              <Unlinked view={v()} index={index()!} />
              <Sessions view={v()} />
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
function Counts(props: { counts: readonly SpecCount[]; open: SpecCount["id"] | null; onOpen(c: SpecCount | null): void }) {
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
              <button type="button" class="spec-count" aria-pressed={props.open === c.id ? "true" : "false"} onClick={() => props.onOpen(props.open === c.id ? null : c)}>
                {body(c, props.open === c.id)}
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
  rowRef(id: string, el: HTMLAnchorElement): void;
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
        <Match when={rows().of === "promises" && (rows().rows as SpecPromise[])}>{(list) => <PromiseRows projectId={props.projectId} rows={list()} checksRead={checksRead(props.view.checks)} typed={props.typed} onTyped={props.onTyped} drawn={props.drawn} onMore={props.onMore} rowRef={props.rowRef} />}</Match>
        <Match when={rows().of === "decisions" && rows()}>
          {(r) => {
            const list = r();
            return (
              <ul class="spec-items">
                <For each={list.of === "decisions" ? list.rows : []}>
                  {(d) => <DecisionItem d={d} outside={!d.inPeriod} lookup={props.index.decision} replacedBy={props.index.replacedBy(d.id)} where={d.promise ? <PromiseLink projectId={props.projectId} id={d.promise} title={titleOf(d.promise)} /> : undefined} />}
                </For>
              </ul>
            );
          }}
        </Match>
        <Match when={rows().of === "unlinked" && rows()}>
          {(r) => {
            const list = r();
            return (
              <ul class="spec-items">
                <For each={list.of === "unlinked" ? list.rows : []}>{(d) => <DecisionItem d={d} lookup={props.index.unlinked} why={unlinkedLine(d)} />}</For>
              </ul>
            );
          }}
        </Match>
        <Match when={rows().of === "results" && rows()}>
          {(r) => {
            const list = r();
            return <ResultsTable rows={list.of === "results" ? list.rows : []} revisionRead={props.view.revisionRead} withTest={{ projectId: props.projectId, titleOf }} caption={props.count?.label ?? "Test results"} />;
          }}
        </Match>
        <Match when={rows().of === "activity" && rows()}>
          {(r) => {
            const list = r();
            return <ActivityTable rows={list.of === "activity" ? list.rows : []} actorOf={(key) => actors().get(key)} withPromise={{ projectId: props.projectId, titleOf }} caption={props.count?.label ?? "Local activity"} />;
          }}
        </Match>
      </Switch>
      <Show when={missingRowsLine(rows().missing)}>{(line) => <p class="spec-line">{line()}</p>}</Show>
    </>
  );
}

/** Promises as a table that stacks on a phone: a row opens its promise. A find field narrows them; the line beside it says how many show. */
function PromiseRows(props: { projectId: string; rows: readonly SpecPromise[]; /** False: the checks weren't read, so no row shows a check or a test state. */ checksRead: boolean; typed: string; onTyped(t: string): void; drawn: number; onMore(): void; rowRef(id: string, el: HTMLAnchorElement): void }) {
  const found = createMemo(() => (props.typed.trim() ? props.rows.filter((p) => promiseMatches(p, props.typed)) : props.rows));
  const shown = createMemo(() => found().slice(0, props.drawn));
  return (
    <>
      <div class="spec-find">
        <label class="field">
          <span class="field-label">Find a promise</span>
          <input class="input" type="search" value={props.typed} autocomplete="off" spellcheck={false} onInput={(e) => props.onTyped(e.currentTarget.value)} />
        </label>
        <p class="spec-note" role="status">
          {shown().length === props.rows.length ? `All ${props.rows.length.toLocaleString("en-US")} shown` : `${shown().length.toLocaleString("en-US")} of ${props.rows.length.toLocaleString("en-US")} shown`}
          {props.typed.trim() ? `, ${found().length.toLocaleString("en-US")} matching` : ""}
        </p>
      </div>
      <Show when={found().length} fallback={<p class="orgs-empty">No promise here has "{props.typed.trim()}" in its title, id or file.</p>}>
        <div class="md md-table-wrap spec-table-wrap">
          <table class="spec-table">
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
              <For each={shown()}>
                {(p) => (
                  <tr class="spec-row-link">
                    <th scope="row">
                      <a class="spec-row-title" href={specPromiseHref(props.projectId, p.id)} ref={(el) => props.rowRef(p.id, el)}>
                        {p.title}
                      </a>
                      <span class="spec-row-meta spec-mono">{p.id}</span>
                      <span class="spec-row-meta">{labelsLine(p)}</span>
                    </th>
                    <td data-label="Check">
                      <Show when={props.checksRead} fallback={<span class="spec-cell-note">{CHECKS_NOT_READ}</span>}>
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
        <Show when={shown().length < found().length}>
          <div class="spec-more">
            <button type="button" class="button" onClick={props.onMore}>
              Show {Math.min(PAGE, found().length - shown().length)} More
            </button>
          </div>
        </Show>
      </Show>
    </>
  );
}

/** Decisions local sessions recorded that are on no current promise: listed apart, each with why, never under a promise. */
function Unlinked(props: { view: SpecView; index: SpecIndex }) {
  const part = createMemo(() => unlinkedPart(props.view));
  const rows = () => {
    const p = part();
    return p.read === "ok" ? p.rows : [];
  };
  return (
    <section class="card orgs-section" aria-labelledby="spec-unlinked">
      <div class="spec-head-text">
        <h3 class="orgs-h2" id="spec-unlinked">
          Unlinked decisions
        </h3>
        <p class="spec-note">Decisions this project's local sessions recorded, {periodDays(props.view.interval)}, that are on no current promise.</p>
      </div>
      <Show when={rows().length} fallback={<p class="orgs-empty">{unlinkedEmptyLine(part(), props.view.interval)}</p>}>
        <ul class="spec-items">
          <For each={rows()}>{(d) => <DecisionItem d={d} lookup={props.index.unlinked} why={unlinkedLine(d)} />}</For>
        </ul>
      </Show>
      <Show when={unlinkedOutsideLine(part())}>{(line) => <p class="spec-line">{line()}</p>}</Show>
    </section>
  );
}

/**
 * Local activity by session: the chat and each worker apart, with the figures the read counted for each, then the
 * sessions that mapped no promise and the ones whose record couldn't be read. An unread part says why and shows nothing under it.
 */
function Sessions(props: { view: SpecView }) {
  const a = () => props.view.activity;
  const actors = createMemo(() => actorsOf(props.view));
  const parentOf = (actor: SpecActivityActor) => (actor.parent ? actors().get(actor.parent) : undefined);
  const nothing = () => a().rows.length === 0 && a().mappingGaps.length === 0 && a().unread.length === 0;
  const Actor = (p: { actor: SpecActivityActor }) => (
    <span class="spec-cell">
      <span>{actorName(p.actor)}</span>
      <Show when={actorLine(p.actor, parentOf(p.actor))}>{(line) => <span class="spec-row-meta">{line()}</span>}</Show>
    </span>
  );
  return (
    <section class="card orgs-section" aria-labelledby="spec-sessions">
      <div class="spec-head-text">
        <h3 class="orgs-h2" id="spec-sessions">
          Local activity by session
        </h3>
        <p class="spec-note">Each local session's first edits, {periodDays(props.view.interval)}, of files a promise maps. The chat and each worker are kept apart.</p>
      </div>
      <Show when={a().read === "ok"} fallback={<p class="spec-line">{activityUnreadLine(props.view)}</p>}>
        <Show when={!nothing()} fallback={<p class="orgs-empty">No local session edited a file a promise maps {periodDays(props.view.interval)}.</p>}>
          <Show when={a().rows.length}>
            <Show when={a().actors.length ? a().actors : undefined} fallback={<p class="spec-line">The read lists rows and no figures by session.</p>}>
              {(list) => (
                <div class="md md-table-wrap spec-table-wrap">
                  <table class="spec-table">
                    <caption class="visually-hidden">Readings by session</caption>
                    <thead>
                      <tr>
                        <th scope="col">Session</th>
                        <th scope="col">Promises it mapped, by reading</th>
                      </tr>
                    </thead>
                    <tbody>
                      <For each={list()}>
                        {(g) => (
                          <tr>
                            <th scope="row">
                              <Actor actor={g.actor} />
                            </th>
                            <td data-label="By reading">{groupLine(g) || <span class="spec-cell-note">The read gave it no figures.</span>}</td>
                          </tr>
                        )}
                      </For>
                    </tbody>
                  </table>
                </div>
              )}
            </Show>
          </Show>
          <Show when={a().mappingGaps.length}>
            <h4 class="orgs-h3">Sessions that mapped no promise</h4>
            <ul class="spec-items">
              <For each={a().mappingGaps}>
                {(g) => (
                  <li class="spec-item">
                    <Actor actor={g.actor} />
                    <p class="spec-line">{mappingGapLine(g)}</p>
                  </li>
                )}
              </For>
            </ul>
          </Show>
          <Show when={a().unread.length}>
            <h4 class="orgs-h3">Sessions that couldn't be read</h4>
            <ul class="spec-items">
              <For each={a().unread}>
                {(u) => (
                  <li class="spec-item">
                    <Actor actor={u.actor} />
                    <p class="spec-line">{unreadLine(u)}</p>
                  </li>
                )}
              </For>
            </ul>
          </Show>
        </Show>
      </Show>
    </section>
  );
}
