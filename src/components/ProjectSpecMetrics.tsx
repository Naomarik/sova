import { createMemo, createSignal, For, Match, Show, Switch } from "solid-js";
import type { SpecActivityActor } from "../../shared/spec-activity";
import type { SpecMetric } from "../../shared/spec-view";
import {
  actorLine,
  actorName,
  actorsOf,
  adoptionLine,
  bucketFigure,
  EXCLUDED_NOTE,
  excludedHead,
  excludedLine,
  excludedUnknownLine,
  groupBucketsLine,
  groupRowIds,
  landingLine,
  metricOf,
  metricRows,
  metricsInOrder,
  missingRowsLine,
  periodDays,
  shortRevision,
  type SpecIndex,
  type SpecPage,
  type SpecMetricRead,
  TIMELY_ONLY_NOTE,
  timelyLine,
  utcDay,
} from "../lib/spec-tab";
import { ActivityTable, PromiseLink, Stamp } from "./ProjectSpecParts";
import { Icon, Placeholder } from "./ui";

/**
 * The period's measures, apart from the snapshot counts and the period events: each with its definition and what it is
 * out of, its buckets (unknown a bucket of its own), and each session's figures apart from every other's. A figure is
 * the number of rows a bucket names; the page adds none up and works out no rate. A bucket opens the rows it counted.
 */
export function ProjectSpecMetrics(props: { projectId: string; view: SpecPage; index: SpecIndex; /** Rule updates, read on their own: the measure once it lands, why its read failed, or that this host doesn't serve it. */ updates: { metric(): SpecMetric | undefined; error(): string | null; unserved(): boolean; retry(): void }; /** Rows on show when the section is first drawn, per measure: `b:<bucket id>` or `g:<session key>`. */ opened?: Partial<Record<SpecMetric["id"], string>> }) {
  return (
    <section class="card orgs-section" aria-labelledby="spec-measures">
      <div class="spec-head-text">
        <h3 class="orgs-h2" id="spec-measures">
          Measures in the period
        </h3>
        <p class="spec-note">{periodDays(props.view.interval)}. Each figure is a count of rows, shown with what it's out of. Unknown is a bucket of its own.</p>
      </div>
      <Show when={props.view.measured} fallback={<p class="spec-line">This host doesn't report these measures.</p>}>
      <ul class="spec-items">
        <For each={metricsInOrder(props.view, props.updates.metric())}>
          {(slot) => (
            <Show
              when={slot.metric}
              fallback={
                <li class="spec-item" data-measure="rule-updates">
                  <h4 class="orgs-h3">Rule updates</h4>
                  <Show when={!props.updates.unserved()} fallback={<p class="spec-line">This host doesn't report rule updates.</p>}>
                  <Show when={props.updates.error()} fallback={<Placeholder lines={2} label="Reading rule updates from landed history" />}>
                    {(e) => (
                      <div class="spec-more">
                        <p class="field-error" role="alert">
                          Couldn't read rule updates. {e()}
                        </p>
                        <button type="button" class="button" onClick={() => props.updates.retry()}>
                          Read Again
                        </button>
                      </div>
                    )}
                  </Show>
                  </Show>
                </li>
              }
            >
              {(m) => <Metric projectId={props.projectId} metric={m()} view={props.view} index={props.index} opened={props.opened?.[m().id]} />}
            </Show>
          )}
        </For>
      </ul>
      </Show>
    </section>
  );
}

function Metric(props: { projectId: string; metric: SpecMetric; view: SpecPage; index: SpecIndex; opened?: string }) {
  const m = () => props.metric;
  const read = (): SpecMetricRead | undefined => {
    const metric = m();
    return metric.read === "ok" ? metric : undefined;
  };
  const pending = () => m().pending ?? [];
  const excluded = () => m().excluded ?? [];
  return (
    <li class="spec-item" data-measure={m().id}>
      <h4 class="orgs-h3">{m().label}</h4>
      <p class="spec-note">{m().definition}</p>
      <Show when={read()} fallback={<p class="spec-line">Not read. {(m() as Extract<SpecMetric, { read: "not-read" }>).why}</p>}>
        {(r) => <MetricBody projectId={props.projectId} metric={r()} view={props.view} index={props.index} opened={props.opened} />}
      </Show>
      {/* Candidate sessions the read couldn't place in the period: said on the measure itself, whichever way it read,
          apart from every bucket and from what it is out of. */}
      <Show when={excluded().length}>
        <h5 class="orgs-h3">{excludedHead(excluded().length)}</h5>
        <p class="spec-note">{EXCLUDED_NOTE}</p>
        <ul class="spec-items" data-excluded>
          <For each={excluded()}>
            {(x) => (
              <li class="spec-item" data-excluded-actor={x.actor.key}>
                <span class="spec-cell">
                  <span>{actorName(x.actor)}</span>
                  <span class="spec-row-meta">{excludedLine(x)}</span>
                </span>
              </li>
            )}
          </For>
        </ul>
      </Show>
      {/* How many more it couldn't place is itself unknown: said here even when none is listed above. */}
      <Show when={m().excludedWhy}>{(w) => <p class="spec-line" data-excluded-unknown>{excludedUnknownLine(w())}</p>}</Show>
      {/* A draft's pending wording: apart from every bucket, and shown whether or not the landed history was read. */}
      <Show when={m().pendingWhy}>{(w) => <p class="spec-line">Pending draft wording wasn't read. {w()}</p>}</Show>
      <Show when={pending().length}>
        <h5 class="orgs-h3">Pending draft wording</h5>
        <p class="spec-note">Wording a draft proposes that hasn't landed. It's shown apart and counted in no bucket.</p>
        <ul class="spec-items" data-pending>
          <For each={pending()}>
            {(p) => (
              <li class="spec-item">
                <PromiseLink projectId={props.projectId} id={p.promise} title={props.index.promise(p.promise)?.title ?? p.promiseTitle} />
              </li>
            )}
          </For>
        </ul>
      </Show>
    </li>
  );
}

function MetricBody(props: { projectId: string; metric: SpecMetricRead; view: SpecPage; index: SpecIndex; opened?: string }) {
  const m = () => props.metric;
  // The rows on show: one bucket's, or one session's (every bucket of its group), by its key in this measure.
  const [open, setOpen] = createSignal<string | null>(props.opened ?? null);
  const actors = createMemo(() => actorsOf(props.view));
  const parentOf = (actor: SpecActivityActor) => (actor.parent ? actors().get(actor.parent) : undefined);
  const shown = createMemo(() => {
    const key = open();
    if (!key) return undefined;
    const bucket = m().buckets.find((b) => `b:${b.id}` === key);
    if (bucket) return { label: bucket.label, rows: metricRows(m(), bucket.rows, props.index), note: undefined };
    const group = m().groups.find((g) => `g:${g.actor.key}` === key);
    if (!group) return undefined;
    // A session in no bucket lists its timely rows: all this measure names for it, and said as that.
    const named = groupRowIds(group);
    return { label: named.timelyOnly ? `${actorName(group.actor)}, timely` : actorName(group.actor), rows: metricRows(m(), named.ids, props.index), note: named.timelyOnly ? TIMELY_ONLY_NOTE : undefined };
  });
  const titleOf = (id: string) => props.index.promise(id)?.title;
  return (
    <>
      <p class="spec-line" data-out-of>{metricOf(m())}.</p>
      <Show when={m().buckets.length}>
        <ul class="spec-counts">
          <For each={m().buckets}>
            {(b) => {
              const pressed = () => open() === `b:${b.id}`;
              return (
                <li>
                  <button type="button" class="spec-count" data-bucket={b.id} data-unknown={b.unknown ? "" : undefined} data-rows={b.rows.join(" ")} aria-pressed={pressed() ? "true" : "false"} onClick={() => setOpen(pressed() ? null : `b:${b.id}`)}>
                    <span class="spec-count-label">
                      <Show when={pressed()}>
                        <Icon name="check" small />
                      </Show>
                      {b.label}
                    </span>
                    <span class="spec-count-figure">{bucketFigure(b)}</span>
                    <span class="spec-count-of">of {m().denominator.toLocaleString("en-US")}</span>
                    <Show when={b.unknown}>
                      <span class="spec-count-def">Kept in what it's out of, and in no other bucket.</span>
                    </Show>
                    <Show when={pressed()}>
                      <span class="spec-count-open">Its rows are listed below.</span>
                    </Show>
                  </button>
                </li>
              );
            }}
          </For>
        </ul>
      </Show>
      <Show when={m().groups.length}>
        <div class="md md-table-wrap spec-table-wrap">
          <table class="spec-table">
            <caption class="visually-hidden">{m().label}, by session</caption>
            <thead>
              <tr>
                <th scope="col">Session</th>
                <th scope="col">Rows, by bucket</th>
                <th scope="col">Timely</th>
                <th scope="col">Rows</th>
              </tr>
            </thead>
            <tbody>
              <For each={m().groups}>
                {(g) => {
                  const pressed = () => open() === `g:${g.actor.key}`;
                  const named = () => groupRowIds(g);
                  const what = () => (named().timelyOnly ? "Timely Rows" : "Rows");
                  return (
                    <tr data-group={g.actor.key}>
                      <th scope="row">
                        <span class="spec-cell">
                          <span>{actorName(g.actor)}</span>
                          <Show when={actorLine(g.actor, parentOf(g.actor))}>{(line) => <span class="spec-row-meta">{line()}</span>}</Show>
                        </span>
                      </th>
                      <td data-label="By bucket">{groupBucketsLine(g) || <span class="spec-cell-note">In no bucket: counted for timely delivery only.</span>}</td>
                      <td data-label="Timely">{timelyLine(g)}</td>
                      <td data-label="Rows">
                        <Show when={named().ids.length} fallback={<span class="spec-cell-note">None listed</span>}>
                          <button type="button" class="button" aria-pressed={pressed() ? "true" : "false"} aria-label={`${pressed() ? "Hide" : "Show"} ${what().toLowerCase()} of ${actorName(g.actor)}`} onClick={() => setOpen(pressed() ? null : `g:${g.actor.key}`)}>
                            {pressed() ? `Hide ${what()}` : `Show ${what()}`}
                          </button>
                        </Show>
                      </td>
                    </tr>
                  );
                }}
              </For>
            </tbody>
          </table>
        </div>
      </Show>
      <Show when={shown()}>
        {(s) => (
          <div role="region" data-shown aria-label={`${m().label}: ${s().label}`}>
            <p class="spec-note" role="status">
              {s().label}: {s().rows.rows.length.toLocaleString("en-US")} {s().rows.rows.length === 1 ? "row" : "rows"}.{s().note ? ` ${s().note}` : ""}
            </p>
            <Switch>
              <Match when={s().rows.rows.length === 0}>
                <p class="orgs-empty">It names no rows.</p>
              </Match>
              <Match when={s().rows.of === "sessions" && s().rows}>
                {(r) => {
                  const list = r();
                  return (
                    <div class="md md-table-wrap spec-table-wrap">
                      <table class="spec-table">
                        <caption class="visually-hidden">Sessions</caption>
                        <thead>
                          <tr>
                            <th scope="col">Session</th>
                            <th scope="col">First user turn</th>
                            <th scope="col">Mode at that turn</th>
                          </tr>
                        </thead>
                        <tbody>
                          <For each={list.of === "sessions" ? list.rows : []}>
                            {(row) => (
                              <tr data-row={row.id}>
                                <th scope="row">{actorName(row.actor)}</th>
                                <td data-label="First user turn">
                                  <Stamp at={row.firstTurnAt} />
                                </td>
                                <td data-label="Mode">{adoptionLine(row)}</td>
                              </tr>
                            )}
                          </For>
                        </tbody>
                      </table>
                    </div>
                  );
                }}
              </Match>
              <Match when={s().rows.of === "landings" && s().rows}>
                {(r) => {
                  const list = r();
                  return (
                    <div class="md md-table-wrap spec-table-wrap">
                      <table class="spec-table">
                        <caption class="visually-hidden">Landed changes</caption>
                        <thead>
                          <tr>
                            <th scope="col">Landed change</th>
                            <th scope="col">Day (UTC)</th>
                            <th scope="col">Wording</th>
                            <th scope="col">Promise whose code it touched</th>
                          </tr>
                        </thead>
                        <tbody>
                          <For each={list.of === "landings" ? list.rows : []}>
                            {(row) => (
                              <tr data-row={row.id}>
                                <th scope="row">
                                  <Show when={row.revision} fallback={<span class="spec-cell-note">Revision not recorded</span>}>
                                    {(rev) => (
                                      <span class="spec-mono" title={rev()}>
                                        {shortRevision(rev())}
                                      </span>
                                    )}
                                  </Show>
                                </th>
                                <td data-label="Day (UTC)">
                                  <time class="spec-mono" datetime={row.day}>
                                    {utcDay(row.day)}
                                  </time>
                                </td>
                                <td data-label="Wording">
                                  <span class="spec-cell">
                                    <span>{landingLine(row.state)}</span>
                                    <Show when={row.why}>{(w) => <span class="spec-cell-note">{w()}</span>}</Show>
                                  </span>
                                </td>
                                <td data-label="Promise">
                                  <Show when={row.promise} fallback={<span class="spec-cell-note">No promise named</span>}>
                                    {(id) => <PromiseLink projectId={props.projectId} id={id()} title={titleOf(id()) ?? row.promiseTitle} />}
                                  </Show>
                                </td>
                              </tr>
                            )}
                          </For>
                        </tbody>
                      </table>
                    </div>
                  );
                }}
              </Match>
              <Match when={s().rows.of === "activity" && s().rows}>
                {(r) => {
                  const list = r();
                  return <ActivityTable rows={list.of === "activity" ? list.rows : []} actorOf={(key) => actors().get(key)} withPromise={{ projectId: props.projectId, titleOf }} caption={`${m().label}: ${s().label}`} />;
                }}
              </Match>
            </Switch>
            <Show when={missingRowsLine(s().rows.missing)}>{(line) => <p class="spec-line">{line()}</p>}</Show>
          </div>
        )}
      </Show>
    </>
  );
}
