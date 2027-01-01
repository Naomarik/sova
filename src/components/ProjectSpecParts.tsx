import { createSignal, For, type JSX, Show } from "solid-js";
import type { SpecActivityActor, SpecActivityRow } from "../../shared/spec-activity";
import { namedIn } from "../lib/model-names";
import { specPromiseHref } from "../lib/projects-route";
import {
  activityLine,
  activityMark,
  actorLine,
  actorName,
  basisLine,
  handoffLine,
  type DecisionFacts,
  hasStatement,
  type Mark,
  openLine,
  OUTSIDE_PERIOD,
  passageLine,
  preExistingLine,
  resultLine,
  shortRevision,
  type SpecResultRow,
  statementLine,
  utcDay,
  utcStamp,
} from "../lib/spec-tab";
import { Chip, Icon } from "./ui";

/** A named section with a persistent disclosure row, but no mounted lists while closed. */
export function SpecFold(props: {
  id: string;
  title: string;
  summary: string;
  expanded: boolean;
  onToggle(): void;
  /** Data carried by the closed line, so a page can keep a stable reading of its figures. */
  summaryData?: Record<string, string | number | boolean | undefined>;
  /** Data carried by the fold itself (a filter's current kind, a test hook). */
  sectionData?: Record<string, string | number | boolean | undefined>;
  children: JSX.Element;
}) {
  return (
    <section class="card orgs-section spec-page-fold" aria-labelledby={props.id} {...(props.sectionData as JSX.HTMLAttributes<HTMLElement>)}>
      <h3 class="orgs-h2" id={props.id} tabindex="-1">
        <button
          class="spec-fold-toggle"
          type="button"
          aria-labelledby={`${props.id}-title`}
          aria-describedby={props.expanded ? undefined : `${props.id}-summary`}
          aria-expanded={props.expanded}
          aria-controls={`${props.id}-panel`}
          onClick={() => props.onToggle()}
        >
          <span id={`${props.id}-title`}>{props.title}</span>
          <Show when={!props.expanded}>
            <span class="spec-fold-summary" id={`${props.id}-summary`} {...(props.summaryData as JSX.HTMLAttributes<HTMLSpanElement>)}>{props.summary}</span>
          </Show>
          <Icon name={props.expanded ? "chevron-down" : "chevron-right"} small />
        </button>
      </h3>
      <div id={`${props.id}-panel`} class="spec-page-fold-body" hidden={!props.expanded}>
        <Show when={props.expanded}>{props.children}</Show>
      </div>
    </section>
  );
}

export const SPEC_PAGE_SIZE = 25;

/** The cap lives with the tab, not inside a fold or a list that can unmount. */
export function createSpecPageLimit() {
  const [limit, setLimit] = createSignal(SPEC_PAGE_SIZE);
  return { limit, more: () => setLimit((n) => n + SPEC_PAGE_SIZE), reset: () => setLimit(SPEC_PAGE_SIZE) };
}

export function SpecPager(props: { shown: number; total: number; onMore(): void; label?: string; matching?: number }) {
  let status!: HTMLParagraphElement;
  const more: JSX.EventHandler<HTMLButtonElement, MouseEvent> = (e) => {
    const button = e.currentTarget;
    const hadFocus = document.activeElement === button;
    props.onMore();
    // On the last page the pressed button disappears. Move focus to the updated count instead of the document.
    if (hadFocus) queueMicrotask(() => {
      if (!button.isConnected && status.isConnected && document.activeElement === document.body) status.focus();
    });
  };
  return (
    <div class="spec-page-more">
      <p class="spec-page-note spec-focus" role="status" tabindex="-1" ref={status}>
        {props.shown.toLocaleString("en-US")} of {props.total.toLocaleString("en-US")} shown
        <Show when={props.matching !== undefined}>{", "}{props.matching?.toLocaleString("en-US")} matching</Show>
      </p>
      <Show when={props.shown < (props.matching ?? props.total)}>
        <button type="button" class="button" onClick={more} title={props.label}>
          Show {SPEC_PAGE_SIZE} More
        </button>
      </Show>
    </div>
  );
}

/** A state as the app's chip: its dot and its word. */
export const MarkChip = (props: { mark: Mark }) => <Chip tone={props.mark.tone}>{props.mark.word}</Chip>;

/** That a difference from what was agreed is open on a promise or a heading: words first, the dot beside them. */
export const OpenMark = (props: { open: number | undefined }) => <Show when={openLine(props.open)}>{(line) => <span class="spec-open"><i class="chip-dot" aria-hidden="true" />{line()}</span>}</Show>;

/** A recorded instant in UTC, the record's own text as its title. */
export const Stamp = (props: { at: string }) => (
  <time class="spec-mono" datetime={props.at} title={props.at}>
    {utcStamp(props.at)}
  </time>
);

/** What a record doesn't carry, said in words where its value would be. */
export const Gap = (props: { children: JSX.Element }) => <span class="spec-gap">{props.children}</span>;

/**
 * The recommendation and the actual choice each have their own reason and source, even when they agree.
 * The local unlinked list isn't a complete history, so only decisions on promises get a status.
 */
export function DecisionItem(props: {
  d: DecisionFacts;
  /** Dated outside the selected period. */
  outside?: boolean;
  /** The decision an id names, in the list this one came from. */
  lookup(id: string): DecisionFacts | undefined;
  replacedBy?: DecisionFacts;
  /** Why it is on no promise (an unlinked decision's own line). */
  why?: string;
  /** The promise it is on, linked (where the row isn't already under its promise). */
  where?: JSX.Element;
}) {
  const d = () => props.d;
  const earlier = () => (d().supersedes ? props.lookup(d().supersedes!) : undefined);
  return (
    <li class="spec-item" data-spec-row={props.where ? d().id : undefined}>
      <p class="spec-statement" classList={{ "spec-statement-gap": !hasStatement(d()) }}>
        {statementLine(d())}
      </p>
      <Show when={props.why}>{(w) => <p class="spec-line">{w()}</p>}</Show>
      <dl class="spec-page-facts">
        <Show when={props.where}>
          <dt>Promise</dt>
          <dd>{props.where}</dd>
        </Show>
        <Show when={!props.why}>
          <dt>Status</dt>
          <dd>{props.replacedBy ? "Replaced" : "Current"}</dd>
        </Show>
        <Show when={d().ask}>
          {(ask) => (
            <>
              <dt>Asked</dt>
              <dd>{ask()}</dd>
            </>
          )}
        </Show>
        <Show when={d().chosenOption}>
          <dt>Choice</dt>
          <dd>{d().chosenOption}</dd>
        </Show>
        <dt>Basis</dt>
        <dd>{basisLine(d())}</dd>
        <dt>Decided by</dt>
        <dd title={d().decidedByModel}>{d().decidedByModel ? namedIn(d().decidedByModel!) : (d().by ?? <Gap>{d().basis === "delegated" ? "Agent, model not recorded" : "Not recorded"}</Gap>)}</dd>
        <dt>Why chosen</dt>
        <dd>{d().reason ?? <Gap>Not recorded</Gap>}</dd>
        <Show when={d().reason}>
          <dt>Reason from</dt>
          <dd>{d().reasonBy ?? <Gap>Not recorded</Gap>}</dd>
        </Show>
        <dt>Recommendation</dt>
        <dd>{d().recommendation ?? <Gap>Not recorded</Gap>}</dd>
        <Show when={d().recommendation}>
          <dt>Recommended by</dt>
          <dd>{d().recommendedBy ? namedIn(d().recommendedBy!) : <Gap>Not recorded</Gap>}</dd>
          <dt>Why recommended</dt>
          <dd>{d().rationale ?? <Gap>Not recorded</Gap>}</dd>
        </Show>
        <dt>Recorded by</dt>
        <dd>{d().recordedBy ?? <Gap>Not recorded</Gap>}</dd>
        <Show when={d().recordedByModel || d().recordedBy === "agent"}>
          <dt>Recorder model</dt>
          <dd title={d().recordedByModel}>{d().recordedByModel ? namedIn(d().recordedByModel!) : <Gap>Not recorded</Gap>}</dd>
        </Show>
        <dt>When</dt>
        <dd>
          <Stamp at={d().at} />
          <Show when={props.outside}>
            {" · "}
            {OUTSIDE_PERIOD}
          </Show>
        </dd>
        <Show when={d().supersedes}>
          <dt>Replaces</dt>
          <dd>
            <Show when={earlier()} fallback={<Gap>An earlier decision that isn't in this read</Gap>}>
              {(e) => (
                <>
                  {statementLine(e())} <Stamp at={e().at} />
                </>
              )}
            </Show>
          </dd>
        </Show>
        <Show when={props.replacedBy}>
          {(later) => (
            <>
              <dt>Replaced by</dt>
              <dd>
                {statementLine(later())} <Stamp at={later().at} />
              </dd>
            </>
          )}
        </Show>
      </dl>
    </li>
  );
}

/** A promise, linked to its page on the Spec tab; one the read doesn't hold is its id, as text. */
export function PromiseLink(props: { projectId: string; id: string; title?: string }) {
  return (
    <Show when={props.title} fallback={<span class="spec-mono">{props.id}</span>}>
      <a class="spec-page-link" href={specPromiseHref(props.projectId, props.id)}>
        {props.title}
      </a>
    </Show>
  );
}

/** Observed results, each at the revision it ran at; `withTest` adds the test's name and its promise (a list across promises). */
export function ResultsTable(props: { rows: readonly SpecResultRow[]; revisionRead: string | null; withTest?: { projectId: string; titleOf(promise: string): string | undefined }; caption: string }) {
  return (
    <div class="md md-table-wrap spec-table-wrap">
      <table class="spec-page-table">
        <caption class="visually-hidden">{props.caption}</caption>
        <thead>
          <tr>
            <Show when={props.withTest}>
              <th scope="col">Test</th>
            </Show>
            <th scope="col">Result</th>
            <th scope="col">Revision</th>
            <th scope="col">Day (UTC)</th>
            <Show when={props.withTest}>
              <th scope="col">Promise</th>
            </Show>
          </tr>
        </thead>
        <tbody>
          <For each={props.rows}>
            {(row) => (
              <tr data-spec-row={props.withTest ? row.result.id : undefined}>
                <Show when={props.withTest}>
                  <th scope="row">
                    <span class="spec-mono">{row.test.name}</span>
                  </th>
                </Show>
                <td data-label="Result">
                  <span class="spec-cell">
                    <MarkChip mark={row.result.outcome === "passing" ? { word: "Passed", tone: row.result.atRevisionRead ? "success" : undefined } : { word: "Failed", tone: "error" }} />
                    <span class="spec-cell-note">{resultLine(row.result, props.revisionRead)}</span>
                  </span>
                </td>
                <td data-label="Revision">
                  <span class="spec-mono" title={row.result.revision}>
                    {shortRevision(row.result.revision)}
                  </span>
                </td>
                <td data-label="Day (UTC)">
                  <span class="spec-cell">
                    <time class="spec-mono" datetime={row.result.day}>
                      {utcDay(row.result.day)}
                    </time>
                    <Show when={!row.result.inPeriod}>
                      <span class="spec-cell-note">{OUTSIDE_PERIOD}</span>
                    </Show>
                  </span>
                </td>
                <Show when={props.withTest}>
                  {(w) => (
                    <td data-label="Promise">
                      <PromiseLink projectId={w().projectId} id={row.test.promise} title={w().titleOf(row.test.promise)} />
                    </td>
                  )}
                </Show>
              </tr>
            )}
          </For>
        </tbody>
      </table>
    </div>
  );
}

/**
 * Local activity rows: one session and one promise it mapped. The first edit in the period of a file the promise
 * maps, the passage the session's own spec result returned, and the reading. `withPromise`: a list across promises.
 */
export function ActivityTable(props: { rows: readonly SpecActivityRow[]; actorOf(key: string): SpecActivityActor | undefined; withPromise?: { projectId: string; titleOf(promise: string): string | undefined }; caption: string }) {
  return (
    <div class="md md-table-wrap spec-table-wrap">
      <table class="spec-page-table">
        <caption class="visually-hidden">{props.caption}</caption>
        <thead>
          <tr>
            <th scope="col">Session</th>
            <Show when={props.withPromise}>
              <th scope="col">Promise it mapped</th>
            </Show>
            <th scope="col">First mapped edit</th>
            <th scope="col">Passage</th>
            <th scope="col">Reading</th>
          </tr>
        </thead>
        <tbody>
          <For each={props.rows}>
            {(row) => (
              <tr data-row={row.id}>
                <th scope="row">
                  <span class="spec-cell">
                    <span>{actorName(row.actor)}</span>
                    <Show when={actorLine(row.actor, row.actor.parent ? props.actorOf(row.actor.parent) : undefined)}>{(line) => <span class="spec-row-meta">{line()}</span>}</Show>
                  </span>
                </th>
                <Show when={props.withPromise}>
                  {(w) => (
                    <td data-label="Promise it mapped">
                      <PromiseLink projectId={w().projectId} id={row.promise} title={w().titleOf(row.promise)} />
                    </td>
                  )}
                </Show>
                <td data-label="First mapped edit">
                  <span class="spec-cell">
                    <Stamp at={row.edit.at} />
                    <span class="spec-mono">{row.edit.path}</span>
                  </span>
                </td>
                <td data-label="Passage">
                  <span class="spec-cell">
                    <span>{passageLine(row)}</span>
                    <Show when={row.passage && row.passage.id !== row.promise ? row.passage : undefined}>{(p) => <span class="spec-mono">{p().id}</span>}</Show>
                  </span>
                </td>
                <td data-label="Reading">
                  <span class="spec-cell">
                    <MarkChip mark={activityMark(row.classification)} />
                    <span class="spec-cell-note">{activityLine(row.classification)}</span>
                    <Show when={preExistingLine(row)}>{(line) => <span class="spec-cell-note">{line()}</span>}</Show>
                    <Show when={handoffLine(row)}>{(line) => <span class="spec-cell-note">{line()}</span>}</Show>
                    <Show when={row.why}>{(w) => <span class="spec-mono spec-cell-note">{w()}</span>}</Show>
                  </span>
                </td>
              </tr>
            )}
          </For>
        </tbody>
      </table>
    </div>
  );
}
