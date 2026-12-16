import { createEffect, createMemo, createSignal, For, on, Show } from "solid-js";
import type { SpecReviewItem, SpecReviewStatus } from "../../shared/session-spec";
import { startSpecReview } from "../lib/api";
import { stampTime } from "../lib/format";
import { projectTabHref, specPromiseHref } from "../lib/projects-route";
import { openProfiles } from "../lib/settings-nav";
import { reviewBlocked, reviewChanges, reviewHeadline, reviewing, reviewProgress, reviewRowLabel } from "../lib/spec-review";
import { reviewFeed } from "../lib/spec-review-live";
import { Banner, Icon } from "./ui";

/** Only this session's accepted changes count. The activity below is history, not clearance. */
export function SpecReview(props: { path: string; initial: SpecReviewStatus; now: number }) {
  const feed = reviewFeed(props.path, false);
  const [sending, setSending] = createSignal(false);
  const [error, setError] = createSignal(false);
  createEffect(on(() => props.initial, feed.replace));
  const status = () => feed.value() ?? props.initial;
  const retry = () => status().state !== "idle";
  const submit = async () => {
    if (sending() || reviewing(status()) || status().canStart === false) return;
    setSending(true);
    setError(false);
    try {
      feed.replace(await startSpecReview(props.path, retry() ? "retry" : "start"));
    } catch {
      setError(true);
      feed.refresh();
    } finally {
      setSending(false);
    }
  };
  const headline = () => feed.failed() ? "Not read" : reviewHeadline(status());
  const blocked = () => feed.failed() || reviewBlocked(status());
  const totals = createMemo(() => {
    const s = status();
    if (s.incomplete || s.state === "idle" || s.state === "requested" || s.state === "capturing") return "";
    const passed = s.rows.filter(r => r.state === "passed");
    const missing = s.rows.filter(r => r.note === "missing").length;
    const count = (n: number, label: string) => n ? `${n} ${label}` : "";
    return [reviewChanges(s), s.state === "ready" && !blocked() && reviewProgress(s),
      count(passed.filter(r => r.reused === false).length, "fresh"),
      count(passed.filter(r => r.reused).length, "carried over"),
      count(missing, missing === 1 ? "missing note" : "missing notes"),
      s.batches?.total && `${s.batches.done}/${s.batches.total} ${s.batches.total === 1 ? "batch" : "batches"}`].filter(Boolean).join(" · ");
  });
  const message = () => {
    const s = status();
    if (feed.failed()) return "We couldn’t update the review. Refresh to check whether these results still apply.";
    if (s.state === "requested" || s.state === "capturing") return "";
    if (s.reason) return s.reason;
    if (s.needsDecision) return "Answer the open questions in Align or in this chat to continue.";
    if (s.incomplete) return "We couldn’t identify all of this session’s changes. Check the drafts and retry.";
    if (headline() === "Landed") return "These changes are now official.";
    if (headline() === "Done") return s.total ? "This version passed review and verification. Landing is separate." : "This session has no accepted promise changes to review.";
    if (s.state === "blocked") return "Resolve the outstanding items, then retry review.";
    return "";
  };
  return <section class="spec-review stack-2" aria-label="Independent Spec review">
    <div class="spread">
      <h4 class="text-num">Required · <span role="status" classList={{ "text-warn": blocked() }}>{headline()}</span></h4>
      <Show when={!reviewing(status()) && status().canStart !== false && !status().landed}>
        <button type="button" class="button" disabled={sending()} onClick={submit}>
          {sending() ? "Starting…" : retry() ? "Retry Review" : "Start Review"}
        </button>
      </Show>
    </div>
    <Show when={error()}>
      <Banner tone="error" title="Couldn't confirm the review started." body="Refresh to check its status before trying again." />
    </Show>
    <Show when={message()}><p>{message()}</p></Show>
    <p class="text-caption text-muted">Only accepted changes by this chat or its workers count toward Ready.</p>
    <Show when={totals()}><p class="text-caption text-num">{totals()}</p></Show>
    <For each={status().issues?.filter(issue => issue !== status().reason)}>{issue => <p class="text-caption text-warn">{issue}</p>}</For>
    <ReviewRows rows={status().rows} now={props.now} />
    <Show when={status().proposals?.length}>
      <details><summary><Icon name="chevron-right" small class="spec-chevron" />Proposals · {status().proposals!.length}</summary>
        <div class="stack-2 text-caption">
          <p class="text-muted">These proposals stay in draft and don’t need verification notes.</p>
          <For each={status().proposals}>{proposal => <p>{proposal}</p>}</For>
        </div>
      </details>
    </Show>
    <section class="spec-advisory stack-2" aria-label="Additional checks">
      <div class="spread">
        <h4>Additional checks</h4>
        <Show when={status().advisory}>{extra => <span class="text-caption text-num">
          {extra().active ? "Checking · " : ""}{extra().total ? `${extra().passed}/${extra().total} passed` : extra().reason ? "Not read" : "None selected"}
        </span>}</Show>
      </div>
      <p class="text-caption text-muted">We check up to 10 other promises per session for outdated wording. These checks don’t delay Ready.</p>
      <Show when={status().advisory}>{extra => <>
        <Show when={extra().reason}><p class="text-caption">{extra().reason}</p></Show>
        <ReviewRows rows={extra().rows} advisory projectId={status().projectId} now={props.now} />
      </>}</Show>
      <div class="spread">
        <span class="text-caption">Manual review</span>
        <Show when={status().projectId} fallback={<p class="text-caption text-muted">Ask this chat to check a promise by its § ID.</p>}>
          {id => <a class="button button-ghost" href={projectTabHref(id(), "spec")}>Open Project Spec <Icon name="chevron-right" small /></a>}
        </Show>
      </div>
    </section>
    <div class="spread">
      <span class="text-caption text-muted">Independent review</span>
      <button type="button" class="button button-ghost" onClick={() => openProfiles({ path: props.path, section: "spec" })}>
        Model Settings <Icon name="chevron-right" small />
      </button>
    </div>
  </section>;
}

type RowContext = { now: number; advisory?: boolean; projectId?: string };

function ReviewRows(props: RowContext & { rows: SpecReviewItem[] }) {
  // Key by promise, not by the response object: keep disclosures open across refreshes.
  const rows = createMemo(() => new Map(props.rows.map(row => [row.id, row])));
  return <Show when={rows().size}>
    <div class="spec-review-list">
      <For each={[...rows().keys()]}>{id =>
        <ReviewRow row={rows().get(id)!} now={props.now} advisory={props.advisory} projectId={props.projectId} />
      }</For>
    </div>
  </Show>;
}

function ReviewRow(props: RowContext & { row: SpecReviewItem }) {
  const r = () => props.row;
  const time = (at: string) => <time datetime={at} title={at}>{stampTime(at, props.now)}</time>;
  return <details data-review-promise={r().id}>
    <summary>
      <Icon name="chevron-right" small class="spec-chevron" />
      <span class="spec-main" title={r().title || r().id}>{r().title || r().id}</span>
      <Show when={!props.advisory}><span class="text-muted spec-review-change">{r().change}</span></Show>
      <span class="spec-review-state" classList={{ "text-warn": r().state === "blocked" || r().note === "missing" }}>{reviewRowLabel(r(), props.advisory)}</span>
    </summary>
    <div class="stack-2 text-caption">
      <Show when={r().title}><strong>{r().title}</strong></Show>
      <code>{r().id}</code>
      <Show when={props.advisory && props.projectId}>{project =>
        <div><a class="button" href={specPromiseHref(project(), r().id)}>Open Promise</a></div>
      }</Show>
      <Show when={r().reasons?.length}><p><strong>Why included</strong> · {r().reasons?.join(" · ")}</p></Show>
      <Show when={r().reason}><p>{r().reason}</p></Show>
      <Show when={r().evidence?.length}><strong>Evidence</strong>
        <For each={r().evidence}>{item => <code>{item}</code>}</For>
      </Show>
      <Show when={r().writerActor || r().writer || r().writerAt}>
        <p class="text-muted">Writer: {[r().writerActor, r().writer].filter(Boolean).join(" · ") || "Unknown"}
          <Show when={r().writerAt}>{at => <> · {time(at())}</>}</Show>
        </p>
      </Show>
      <Show when={r().reviewer || r().reviewedAt}>
        <p class="text-muted">Reviewer: {r().reviewer || "Unknown"}
          <Show when={r().reviewedAt}>{at => <> · {time(at())}</>}</Show>
        </p>
      </Show>
      <Show when={r().depth}><p>{r().depth === "full" ? "Full comparison" : "Focused comparison"}
        {r().state === "passed" && r().reused !== undefined && (r().reused ? " · Carried over" : " · Fresh review")}</p></Show>
      <Show when={r().note === "missing"}><p class="text-warn">The writer needs to verify this version.</p></Show>
      <Show when={r().note === "current" && !r().verification?.length}><p>Verification note recorded.</p></Show>
      <For each={r().verification}>{note => <p>
        <strong>{note.current ? "Writer verified" : "Earlier note"}</strong>
        <Show when={note.at} fallback=" · Time not recorded">{at => <> · {time(at())}</>}</Show>
        <br />{note.text}
      </p>}</For>
      <For each={r().history}>{earlier => <p class="text-muted">Earlier review · {earlier}</p>}</For>
    </div>
  </details>;
}
