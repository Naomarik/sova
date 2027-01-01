import { createEffect, createMemo, createSignal, For, on, onCleanup, onMount, Show } from "solid-js";
import type { SpecChecks, SpecPromise, SpecView } from "../../shared/spec-view";
import { ApiError, getProjectSpecPromise } from "../lib/api";
import {
  activityEmptyLine,
  actorsOf,
  changesOf,
  CHECK_CHANGE_NOT_READ,
  noChangesLine,
  checkMark,
  checkWasRead,
  checksNote,
  checksRead,
  codeMovedLine,
  EXCEPTIONS_LINE,
  EXCEPTIONS_UNREAD,
  labelsLine,
  HEADING_LINE,
  LOCAL_NOTE,
  localLine,
  noResultsLine,
  OPEN_WHERE,
  OUTSIDE_PERIOD,
  ownWords,
  periodDays,
  shortRevision,
  type SpecHeading,
  type SpecIndex,
  testLine,
  testMark,
  utcDay,
} from "../lib/spec-tab";
import { Markdown } from "./Markdown";
import { ActivityTable, DecisionItem, Gap, MarkChip, OpenMark, ResultsTable, Stamp } from "./ProjectSpecParts";
import { Icon, Placeholder } from "./ui";

/**
 * One promise on a project's Spec tab: its labels and check, its own words, the decisions on it in the order they were
 * made, what its records date, the tests named for it with every observed result, and its local activity in the
 * period. Everything but its words comes from the tab's own read (`view`); its words are read here.
 */
export function ProjectSpecPromise(props: { projectId: string; id: string; view: SpecView; index: SpecIndex; backHref: string }) {
  const promise = createMemo((): SpecPromise | undefined => props.index.promise(props.id));
  const heading = createMemo(() => (promise() ? undefined : props.index.heading(props.id)));
  let title: HTMLHeadingElement | undefined;
  onMount(() => title?.focus());

  return (
    <>
      <nav class="spec-crumbs" aria-label="Breadcrumb">
        <a class="button button-ghost button-icon spec-back" href={props.backHref} aria-label="Back to Spec" title="Back to Spec">
          <Icon name="chevron-left" small />
        </a>
        <a class="spec-page-link" href={props.backHref}>
          Spec
        </a>
        <span aria-hidden="true"> › </span>
        <span>{promise()?.title ?? heading()?.title ?? props.id}</span>
      </nav>
      <Show
        when={promise()}
        fallback={
          <Show when={heading()} fallback={
          <section class="card orgs-section" aria-labelledby="spec-promise-title">
            <h3 class="spec-title spec-focus" id="spec-promise-title" tabindex="-1" ref={title}>
              This promise isn't in the spec as read.
            </h3>
            <p class="spec-line">
              <span class="spec-mono">{props.id}</span> isn't one of its current promises. It may have been renamed or removed since the link was made.
            </p>
          </section>
          }>{(h) => <HeadingBody heading={h()} titleRef={(el) => (title = el)} />}</Show>
        }
      >
        {(p) => <PromiseBody projectId={props.projectId} promise={p()} view={props.view} index={props.index} titleRef={(el) => (title = el)} />}
      </Show>
    </>
  );
}

const Open = (props: { open: number | undefined }) => (
  <Show when={props.open}>
    <p class="spec-line">
      <OpenMark open={props.open} />
      <span class="spec-page-note">{OPEN_WHERE}</span>
    </p>
  </Show>
);

/** An area's heading while its record lists an open difference: its words, and nothing a promise has. */
function HeadingBody(props: { heading: SpecHeading; titleRef(el: HTMLHeadingElement): void }) {
  return (
    <section class="card orgs-section" aria-labelledby="spec-promise-title">
      <h3 class="spec-title spec-focus" id="spec-promise-title" tabindex="-1" ref={props.titleRef}>
        {props.heading.title}
      </h3>
      <p class="spec-page-note">
        <span class="spec-mono">{props.heading.id}</span>
      </p>
      <Open open={props.heading.open} />
      <p class="spec-line">{HEADING_LINE}</p>
      <Show when={ownWords(props.heading.text).trim()}>
        {(text) => (
          <div class="spec-text">
            <Markdown text={text()} />
          </div>
        )}
      </Show>
    </section>
  );
}

function PromiseBody(props: { projectId: string; promise: SpecPromise; view: SpecView; index: SpecIndex; titleRef(el: HTMLHeadingElement): void }) {
  const p = () => props.promise;
  // The id as a value: the promise object is a fresh one on every read, the id isn't.
  const id = createMemo(() => props.promise.id);
  const decisions = createMemo(() => props.index.decisionsOf(id()));
  const unlisted = () => p().decisionIds.filter((d) => !props.index.decision(d)).length;
  const tests = createMemo(() => props.index.testsOf(id()));
  const activity = createMemo(() => props.index.activityOf(id()));
  const actors = createMemo(() => actorsOf(props.view));

  // Its own words, read per promise; a read that failed says so and offers the read again.
  const [words, setWords] = createSignal<string | null>(null);
  // What this promise's own read says of its checks, once it lands; until then, what the tab's read says.
  const [ownChecks, setOwnChecks] = createSignal<SpecChecks | null>(null);
  // The tab's read not having them settles it: its reason is the one shown, whatever this promise's own read says.
  const checks = () => (checksRead(props.view.checks) ? (ownChecks() ?? props.view.checks) : props.view.checks);
  const read = () => checksRead(checks()) && checksRead(props.view.checks);
  // After `read`: a check that wasn't read dates nothing here.
  // Its own check file wasn't read, though the rest was: its check and its code line say so, never "No check is kept".
  const checkRead = () => read() && checkWasRead(p());
  const changes = createMemo(() => changesOf(p(), decisions(), checkRead()));
  const [failed, setFailed] = createSignal<string | null>(null);
  let run = 0;
  const readWords = () => {
    const mine = ++run;
    setFailed(null);
    setWords(null);
    setOwnChecks(null);
    getProjectSpecPromise(props.projectId, id(), props.view.interval)
      .then((d) => {
        if (mine !== run) return;
        // The promise's file couldn't be read: the read's own reason, shown where its words would be.
        if ("state" in d) return void setFailed(d.why);
        // An answer without its words (a host on older code) is a read that didn't bring them: said, never drawn as empty.
        if (typeof d.text !== "string") return void setFailed("This host's answer doesn't carry them.");
        setWords(d.text);
        // Its own word on its checks only when it gives one; silence leaves the tab's read standing.
        setOwnChecks(d.checks && typeof d.checks === "object" && Array.isArray(d.checks.problems) ? d.checks : null);
      })
      .catch((err) => mine === run && setFailed(err instanceof ApiError || err instanceof Error ? err.message : String(err)));
  };
  createEffect(on(id, readWords));
  onCleanup(() => run++);

  return (
    <>
      <section class="card orgs-section" aria-labelledby="spec-promise-title">
        <h3 class="spec-title spec-focus" id="spec-promise-title" tabindex="-1" ref={props.titleRef}>
          {p().title}
        </h3>
        <p class="spec-page-note">
          <span class="spec-mono">{p().id}</span>
          {" · "}
          <span class="spec-mono">{p().file}</span>
          {" · "}
          {p().kind}
        </p>
        <Open open={p().open} />
        <Show when={checkRead()}>
          <div class="spec-marks">
            <MarkChip mark={checkMark(p())} />
            <MarkChip mark={testMark(p().testState)} />
          </div>
        </Show>
        <Show when={checksNote(checks())}>
          {(n) => (
            <p class="spec-line">
              {n().title} {n().body}
            </p>
          )}
        </Show>
        <dl class="spec-page-facts">
          <dt>Labels</dt>
          <dd>{labelsLine(p())}</dd>
          <dt>Check</dt>
          <dd>
            <Show when={checkRead()} fallback={<Gap>Not read.</Gap>}>
            <Show when={p().check.binding !== "no-check"} fallback={<Gap>No check is kept for it.</Gap>}>
              {p().check.mark === "checked" ? "Checked" : "Unchecked: its last check no longer matches it"}
              <Show when={p().check.at} fallback=", at a time that wasn't recorded">
                {(at) => (
                  <>
                    {", "}
                    <Stamp at={at()} />
                  </>
                )}
              </Show>
              {p().check.by ? `, by ${p().check.by}` : ", by nobody recorded"}
              <Show when={p().check.revision} fallback=", at a revision that wasn't recorded">
                {(rev) => (
                  <>
                    {", at revision "}
                    <span class="spec-mono" title={rev()}>
                      {shortRevision(rev())}
                    </span>
                  </>
                )}
              </Show>
              .
            </Show>
            </Show>
          </dd>
          <dt>Code</dt>
          <dd>{checkRead() ? codeMovedLine(p()) : <Gap>Not read.</Gap>}</dd>
          <dt>Agreed</dt>
          <dd>
            <Show when={p().agreed} fallback={<Gap>No agreement is recorded.</Gap>}>
              {(a) => (
                <>
                  By {a().by}, <Stamp at={a().at} />
                  {a().older ? ", older than the text" : ""}
                </>
              )}
            </Show>
          </dd>
          <dt>Named tests</dt>
          <dd>{read() ? testLine(p().testState) : <Gap>Not read.</Gap>}</dd>
        </dl>
      </section>

      <section class="card orgs-section" aria-labelledby="spec-promise-words">
        <h4 class="orgs-h2" id="spec-promise-words">
          In its own words
        </h4>
        <Show
          when={words() !== null}
          fallback={
            <Show when={failed()} fallback={<Placeholder lines={4} label="Reading the promise's words" />}>
              {(e) => (
                <div class="spec-page-more">
                  <p class="field-error" role="alert">
                    Couldn't read this promise's words. {e()}
                  </p>
                  <button type="button" class="button" onClick={readWords}>
                    Read Again
                  </button>
                </div>
              )}
            </Show>
          }
        >
          <div class="spec-text">
            <Markdown text={ownWords(words()!)} />
          </div>
        </Show>
        {/* Said once the read has answered: while it is still reading, "weren't read" would be a claim it can't make yet. */}
        <Show when={words() !== null || failed()}>
          <h5 class="orgs-h3">Conditions and exclusions</h5>
          <p class="spec-line">{words() !== null ? EXCEPTIONS_LINE : EXCEPTIONS_UNREAD}</p>
        </Show>
      </section>

      <section class="card orgs-section" aria-labelledby="spec-promise-decisions">
        <h4 class="orgs-h2" id="spec-promise-decisions">
          Decisions
        </h4>
        <Show when={decisions().length} fallback={<p class="orgs-empty">No decision is recorded for this promise.</p>}>
          <p class="spec-page-note">Oldest first. A replaced decision stays in the list.</p>
          <ul class="spec-items">
            <For each={decisions()}>{(d) => <DecisionItem d={d} outside={!d.inPeriod} lookup={props.index.decision} replacedBy={props.index.replacedBy(d.id)} />}</For>
          </ul>
        </Show>
        <Show when={unlisted() > 0}>
          <p class="spec-line">
            {unlisted()} {unlisted() === 1 ? "decision this promise names isn't" : "decisions this promise names aren't"} in the read, so {unlisted() === 1 ? "it isn't" : "they aren't"} listed.
          </p>
        </Show>
      </section>

      <section class="card orgs-section" aria-labelledby="spec-promise-changes">
        <h4 class="orgs-h2" id="spec-promise-changes">
          Changes its records date
        </h4>
        <Show when={changes().length} fallback={<p class="orgs-empty">{noChangesLine(checkRead())}</p>}>
          <ul class="spec-items">
            <For each={changes()}>
              {(c) => (
                <li class="spec-item">
                  <p class="spec-line">
                    <Show when={c.at} fallback={<Gap>Undated</Gap>}>
                      {(at) => <Stamp at={at()} />}
                    </Show>
                    {" · "}
                    {c.text}
                    <Show when={c.outside}> {OUTSIDE_PERIOD}.</Show>
                  </p>
                </li>
              )}
            </For>
          </ul>
        </Show>
        <Show when={checkRead()} fallback={<p class="spec-line">{CHECK_CHANGE_NOT_READ}</p>}>
          <p class="spec-line">{codeMovedLine(p())}</p>
        </Show>
      </section>

      <section class="card orgs-section" aria-labelledby="spec-promise-tests">
        <h4 class="orgs-h2" id="spec-promise-tests">
          Named tests
        </h4>
        <Show when={read()} fallback={<p class="spec-line">Named tests and their results weren't read.</p>}>
        <Show when={tests().length} fallback={<p class="orgs-empty">{testLine(p().testState)}</p>}>
          <p class="spec-page-note">
            {testLine(p().testState)} <Show when={props.view.revisionRead} fallback="The revision this read was taken at is unknown.">{(rev) => <>This read is at revision <span class="spec-mono" title={rev()}>{shortRevision(rev())}</span>.</>}</Show>
          </p>
          <ul class="spec-items">
            <For each={tests()}>
              {(t) => (
                <li class="spec-item">
                  <div class="spec-item-head">
                    <span class="spec-mono">{t.name}</span>
                    <MarkChip mark={testMark(t.state)} />
                  </div>
                  <Show when={t.results.length} fallback={<p class="orgs-empty">{noResultsLine(t.state)}</p>}>
                    <ResultsTable rows={t.results.map((result) => ({ result, test: t }))} revisionRead={props.view.revisionRead} caption={`Shared results of ${t.name}`} />
                  </Show>
                  {/* Observations made on this computer: apart from the shared results, never a chip and never counted. */}
                  <Show when={t.local?.length ? t.local : undefined}>
                    {(local) => (
                      <>
                        <h5 class="orgs-h3">Local observations</h5>
                        <p class="spec-page-note">{LOCAL_NOTE}</p>
                        <ul class="spec-items">
                          <For each={local()}>
                            {(r) => (
                              <li class="spec-item">
                                <p class="spec-line">
                                  {localLine(r)}
                                  {" · revision "}
                                  <span class="spec-mono" title={r.revision}>
                                    {shortRevision(r.revision)}
                                  </span>
                                  {" · "}
                                  <time class="spec-mono" datetime={r.day}>
                                    {utcDay(r.day)}
                                  </time>
                                </p>
                              </li>
                            )}
                          </For>
                        </ul>
                      </>
                    )}
                  </Show>
                </li>
              )}
            </For>
          </ul>
        </Show>
        </Show>
      </section>

      <section class="card orgs-section" aria-labelledby="spec-promise-activity">
        <h4 class="orgs-h2" id="spec-promise-activity">
          Local activity
        </h4>
        <Show when={props.view.activity.read === "ok" && activity().length} fallback={<p class="orgs-empty">{activityEmptyLine(props.view)}</p>}>
          <p class="spec-page-note">Each session's first edit, {periodDays(props.view.interval)}, of a file this promise maps, and the passage its own spec read returned.</p>
          <ActivityTable rows={activity()} actorOf={(key) => actors().get(key)} caption="Local activity for this promise" />
        </Show>
        <Show when={props.view.activity.read === "ok" && props.view.activity.unread.length}>
          {(n) => (
            <p class="spec-line">
              {n()} {n() === 1 ? "session's record" : "sessions' records"} couldn't be read, so whether {n() === 1 ? "it" : "they"} edited this promise's files is unknown.
            </p>
          )}
        </Show>
      </section>
    </>
  );
}
