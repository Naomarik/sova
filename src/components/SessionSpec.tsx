import { createEffect, createMemo, createSignal, For, on, onCleanup, Show, Switch, Match } from "solid-js";
import type { SessionSpecActor, SessionSpecEvent, SessionSpecView } from "../../shared/session-spec";
import { getSessionSpec } from "../lib/api";
import { stampTime } from "../lib/format";
import { hostOf } from "../lib/mesh";
import {
  commandAttemptsLine,
  draftAttemptsLine,
  eventWords,
  firstAnswerIndex,
  landedWords,
  lookedFirstLine,
  shownLine,
  SPEC_COMMAND_HINT,
  SPEC_EMPTY_EVENTS,
  SPEC_FOOT,
  SPEC_NO_PROJECT,
  SPEC_RECORD_CUT,
  toolCallsLine,
} from "../lib/session-spec";
import { Banner, Icon } from "./ui";
import "../session-spec.css";

const PAGE = 25;
const REMOTE_WHY = "This session's files are on another device.";

/**
 * The Spec tab: one session's own use and upkeep of the spec, read
 * from its saved record. It is this session only — never a worker's figures in a parent's tab, nor
 * a parent's in a worker's. The read runs when the tab opens and on Refresh, never on the pane's
 * 3-second insight poll. A remote session is not requested; the tab says Not read with its reason.
 */
export function SessionSpec(props: { path: string; now: number }) {
  const [view, setView] = createSignal<SessionSpecView | null>(null);
  const [error, setError] = createSignal<string | null>(null);
  const [pending, setPending] = createSignal(true);
  const [reading, setReading] = createSignal(false);
  let run = 0;
  const okView = createMemo(() => {
    const v = view();
    return v && v.read === "ok" ? v : null;
  });
  const notReadView = createMemo(() => {
    const v = view();
    return v && v.read === "not-read" ? v : null;
  });

  const load = async () => {
    const mine = ++run;
    setReading(true);
    if (hostOf(props.path) !== null) {
      setView({ read: "not-read", why: REMOTE_WHY });
      setError(null);
      setPending(false);
      setReading(false);
      return;
    }
    try {
      const next = await getSessionSpec(props.path);
      if (mine !== run) return;
      setView(next);
      setError(null);
    } catch (err) {
      if (mine !== run) return;
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      if (mine === run) {
        setPending(false);
        setReading(false);
      }
    }
  };
  // One read on opening the tab. The pane's insight poll is deliberately not a dependency: this
  // read covers a whole saved record, so Refresh is the reader's own gesture, not a 3-second cost.
  createEffect(on(() => props.path, () => {
    run++;
    setView(null);
    setError(null);
    setPending(true);
    void load();
  }, { defer: true }));
  void load();
  onCleanup(() => {
    run++;
  });

  return (
    <div class="session-panel-scroll" tabindex="0">
      <Show when={error()}>
        {(message) => (
          <Banner
            tone="error"
            title="Couldn't read this session's spec use."
            body={`Nothing was changed. ${message()}`}
            action={
              <button type="button" class="button" onClick={() => void load()}>
                Try Again
              </button>
            }
          />
        )}
      </Show>
      <Switch>
        <Match when={pending() && !view()}>
          <section id="session-spec" class="stack-2" aria-labelledby="sp-spec-label" aria-busy="true" data-spec-session-state="pending">
            <h3 class="text-eyebrow" id="sp-spec-label">
              Spec, this session
            </h3>
            <div class="stack-2" aria-hidden="true">
              <span class="skeleton skeleton-title" />
              <span class="skeleton skeleton-line" />
              <span class="skeleton skeleton-line" />
              <span class="skeleton skeleton-line" />
            </div>
          </section>
        </Match>
        <Match when={notReadView()}>
          {(v) => (
            <section id="session-spec" class="stack-2" aria-labelledby="sp-spec-label" data-spec-session-read="not-read" data-spec-session-state="not-read">
              <h3 class="text-eyebrow" id="sp-spec-label">
                Spec, this session
              </h3>
              <div class="empty subagents-empty">
                <p class="empty-title">Not read.</p>
                <p class="empty-body">{v().why}</p>
              </div>
              <button type="button" class="button button-ghost session-spec-retry" aria-disabled={reading() ? "true" : undefined} onClick={() => void load()}>
                <Icon name="refresh" small /> {reading() ? "Reading…" : "Read Again"}
              </button>
            </section>
          )}
        </Match>
        <Match when={okView()}>
          {(v) => <SpecBody actor={v().session} project={v().project} now={props.now} reading={reading()} onRefresh={() => void load()} />}
        </Match>
      </Switch>
      <Show when={!pending() && !view() && !error()}>
        <section id="session-spec" class="stack-2" aria-labelledby="sp-spec-label" data-spec-session-read="not-read" data-spec-session-state="not-read">
          <h3 class="text-eyebrow" id="sp-spec-label">
            Spec, this session
          </h3>
          <div class="empty subagents-empty">
            <p class="empty-title">Not read.</p>
            <p class="empty-body">The read didn't answer.</p>
          </div>
        </section>
      </Show>
    </div>
  );
}

function SpecBody(props: {
  actor: SessionSpecActor;
  project: { spec: "read" | "not-read" } | null;
  now: number;
  reading: boolean;
  onRefresh(): void;
}) {
  const actor = () => props.actor;
  const calls = () => actor().calls;
  const state = () => {
    if (actor().record === "incomplete") return "unknown";
    if (props.project === null) return "no-project";
    if (actor().lookedFirst === "no-edit") return "no-edit";
    return "ok";
  };
  const landed = () => landedWords(actor().landed);
  const events = () => actor().events;
  const firstAnswer = () => firstAnswerIndex(events());
  const [shown, setShown] = createSignal(PAGE);
  let status!: HTMLParagraphElement;
  const more = () => {
    const button = document.activeElement;
    setShown((n) => n + PAGE);
    // The last page removes the button; put focus on the updated count instead of the document.
    queueMicrotask(() => {
      if (button instanceof HTMLElement && !button.isConnected && status.isConnected && document.activeElement === document.body) status.focus();
    });
  };

  return (
    <section
      id="session-spec"
      class="session-spec"
      aria-labelledby="sp-spec-label"
      data-spec-session-read="ok"
      data-spec-session-state={state()}
      data-spec-session-tool-calls={calls().tool.attempted}
      data-spec-session-tool-answered={calls().tool.answered}
      data-spec-session-tool-failed={calls().tool.failed}
      data-spec-session-tool-unknown={calls().tool.unknown}
      data-spec-session-command-attempts={calls().command.attempted}
      data-spec-session-command-failed={calls().command.failed}
      data-spec-session-command-unknown={calls().command.unknown}
      data-spec-session-command-unconfirmed={calls().command.unconfirmed}
      data-spec-session-draft-attempts={actor().draftEdits}
      data-spec-session-zero-call={calls().tool.attempted + calls().command.attempted === 0 ? "true" : "false"}
      data-spec-session-looked-first={actor().lookedFirst}
      data-spec-session-landed={landed().state}
    >
      <div class="spread session-spec-head">
        <h3 class="text-eyebrow" id="sp-spec-label">
          Spec, this session
        </h3>
        <button
          type="button"
          class="button button-ghost"
          aria-label="Refresh Spec Use"
          title="Read this session's saved record again. Nothing is changed."
          aria-disabled={props.reading ? "true" : undefined}
          aria-busy={props.reading ? "true" : undefined}
          onClick={() => !props.reading && props.onRefresh()}
        >
          <Icon name="refresh" small /> {props.reading ? "Reading…" : "Refresh"}
        </button>
      </div>

      <Show when={actor().record === "incomplete"}>
        <p class="usage-note">{SPEC_RECORD_CUT}</p>
      </Show>
      <Show when={props.project === null}>
        <p class="usage-note">{SPEC_NO_PROJECT}</p>
      </Show>

      <div class="session-spec-status" id="session-spec-status" data-state={state()}>
        <p>{lookedFirstLine(actor(), props.now)}</p>
      </div>

      <div class="session-spec-figures" id="session-spec-figures">
        <div class="session-spec-figure">
          <p class="session-spec-figure-label">Spec tool calls</p>
          <p class="session-spec-figure-value" data-figure="tool-calls" data-value={calls().tool.attempted} aria-label={toolCallsLine(calls().tool)}>
            {calls().tool.attempted.toLocaleString("en-US")}
          </p>
          <p class="session-spec-outcomes">
            <span data-figure="tool-answered" data-value={calls().tool.answered}>
              {calls().tool.answered} answered
            </span>
            <span aria-hidden="true"> · </span>
            <span data-figure="tool-failed" data-value={calls().tool.failed}>
              {calls().tool.failed} failed
            </span>
            <span aria-hidden="true"> · </span>
            <span data-figure="tool-unknown" data-value={calls().tool.unknown}>
              {calls().tool.unknown} unknown
            </span>
          </p>
        </div>
        <div class="session-spec-figure">
          <p class="session-spec-figure-label">Command attempts</p>
          <p class="session-spec-figure-value" data-figure="command-attempts" data-value={calls().command.attempted} aria-label={commandAttemptsLine(calls().command)}>
            {calls().command.attempted.toLocaleString("en-US")}
          </p>
          <p class="session-spec-outcomes">
            <span data-figure="command-failed" data-value={calls().command.failed}>
              {calls().command.failed} failed
            </span>
            <span aria-hidden="true"> · </span>
            <span data-figure="command-unknown" data-value={calls().command.unknown}>
              {calls().command.unknown} unknown
            </span>
            <span aria-hidden="true"> · </span>
            <span data-figure="command-unconfirmed" data-value={calls().command.unconfirmed}>
              {calls().command.unconfirmed} unconfirmed
            </span>
          </p>
          <p class="session-spec-hint">{SPEC_COMMAND_HINT}</p>
        </div>
        <div class="session-spec-figure">
          <p class="session-spec-figure-label">Draft attempts</p>
          <p class="session-spec-figure-value" data-figure="draft-attempts" data-value={actor().draftEdits} aria-label={draftAttemptsLine(actor().draftEdits)}>
            {actor().draftEdits.toLocaleString("en-US")}
          </p>
          <p class="session-spec-outcomes">Attempts, not updates.</p>
        </div>
      </div>

      <p class="session-spec-landed" id="session-spec-landed" data-spec-session-landed={landed().state}>
        {landed().line}
      </p>
      <Show when={landed().sub}>{(sub) => <p class="session-spec-landed-sub">{sub()}</p>}</Show>

      <h4 class="session-spec-heading">What happened</h4>
      <Show
        when={events().length > 0}
        fallback={
          <p class="usage-note" id="session-spec-events-empty">
            {SPEC_EMPTY_EVENTS}
          </p>
        }
      >
        <ol class="session-spec-events" id="session-spec-events" data-spec-events>
          <For each={events().slice(0, shown())}>
            {(event, i) => <EventRow event={event} actorKind={actor().actor} firstAnswer={i() === firstAnswer()} now={props.now} />}
          </For>
        </ol>
        <div class="session-spec-more">
          <p id="session-spec-shown" role="status" tabindex="-1" ref={status}>
            {shownLine(Math.min(shown(), events().length), events().length)}
          </p>
          <Show when={shown() < events().length}>
            <button type="button" class="button" onClick={more}>
              Show {PAGE} More
            </button>
          </Show>
        </div>
      </Show>

      <p class="session-spec-foot">{SPEC_FOOT}</p>
    </section>
  );
}

function EventRow(props: { event: SessionSpecEvent; actorKind: "parent" | "worker"; firstAnswer: boolean; now: number }) {
  const words = () => eventWords(props.event, { firstAnswer: props.firstAnswer, actor: props.actorKind });
  const at = () => props.event.at;
  return (
    <li
      class="session-spec-event"
      data-spec-event={props.event.kind}
      data-spec-source={props.event.kind === "read" ? props.event.source : undefined}
      data-spec-outcome={props.event.kind === "read" ? props.event.outcome : undefined}
      data-spec-landing-updated={props.event.kind === "landing" ? props.event.wording : undefined}
      data-spec-first={words().first}
    >
      <time class="session-spec-time" datetime={at()} title={at() ? stampTime(at()!, props.now) : "Time not recorded"}>
        {at() ? stampTime(at()!, props.now) : "No time"}
      </time>
      <span class="session-spec-line" aria-hidden="true" />
      <div class="session-spec-event-main">
        <p class="session-spec-event-title">{words().title}</p>
        <p class="session-spec-event-meta">
          <Show when={words().first === "edit"}>
            <strong>First edit</strong> ·{" "}
          </Show>
          {words().meta}
          <Show when={words().first === "answer"}>
            {" · "}
            <strong>First answer</strong>
          </Show>
        </p>
      </div>
    </li>
  );
}
