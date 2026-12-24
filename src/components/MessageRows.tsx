import { For, Show } from "solid-js";
import { isCardSender, isSessionlessSender, mergeQueueBody } from "../../shared/senders";
import type { TmpAttachment } from "../../shared/protocol";
import { stripSessionHeader } from "../../shared/profiles";
import type { ReplyTiming } from "../../shared/usage/perf";
import type { LiveUserState } from "../lib/live";
import { agoTime, stampTime } from "../lib/format";
import { useMinuteNow } from "../lib/minute-clock";
import { ImageStrip } from "./ImageStrip";
import { Markdown } from "./Markdown";
import { PathAttachment } from "./PathAttachment";
import { ReplyTimingHead } from "./ReplyTiming";
import { Banner, Icon } from "./ui";
import { splitHeldNote } from "../../shared/topic-message";
import { LOOKBOOK_WHERE_LINE, type LookbookRow } from "../../shared/lookbook-words";

/**
 * The message rows of a transcript (a user's turn, a reply's text, its thinking, a turn's error), drawn
 * the same by the settled list (as Sova's own kinds on the card toolkit, components/BuiltinKinds.tsx)
 * and by the running turn (components/LiveKinds.tsx).
 */

/** "The turn stopped with an error." Kept in the thread, in flow, so it stays in the record. */
export function TurnError(props: { message: string }) {
  return (
    <Banner
      tone="error"
      title="The turn stopped with an error."
      body={`${props.message.replace(/\.$/, "")}. Your messages are kept. Send again to retry.`}
    />
  );
}

/** "1:43 PM · 5m ago": the clock in mono, then its age, kept current by the one minute clock
    every head shares. The age drops once it would only repeat the date (past 7 days). */
export function Stamp(props: { iso?: string }) {
  const now = useMinuteNow();
  return (
    <Show when={props.iso}>
      {(iso) => (
        <span class="message-stamp" title={iso()}>
          <span class="message-time">{stampTime(iso(), now())}</span>
          <Show when={agoTime(iso(), now())}>{(ago) => <span class="message-ago"> · {ago()}</span>}</Show>
        </span>
      )}
    </Show>
  );
}

/** The head label for a message that hasn't been delivered yet. "Sending…" is only true while
    nothing has acknowledged it; once the server says it holds the message, the truth is "Queued"
    — it may sit there for minutes, until the agent next polls its queue. */
const PENDING_LABEL: Partial<Record<LiveUserState, string>> = { sending: "Sending…", queued: "Queued" };

/** A message Sova queued for itself (a group send from another surface, a remote status probe)
    is still a message to this session, but it is not one you typed here — and a row that says
    "You" over a message you never wrote is the kind of small lie that makes the rest suspect. */
const AUTHOR = { client: "You", server: "Sent by Sova" } as const;

export function UserTurn(props: {
  text: string;
  time?: string;
  state?: LiveUserState;
  origin?: "client" | "server";
  /** The Overseer sent this message (its `sova-overseer-sent` marker names this row). */
  overseer?: boolean;
  /** A baton participant's name (its `sova-baton-sent` marker names this row, §app.baton/attribution). */
  sender?: string;
  /** Another session sent this message (its `sova-session-sent` marker, §chat.profiles/delivery). */
  fromSession?: { sessionId: string; title: string; hop?: number };
  /** Another computer's person typed it (its `sova-member-sent` marker, §app.extensions/senders): their name. */
  fromMember?: string;
  /** The merge queue started this turn (Needs a fix, Send Back): its prefix is dropped, never drawn as yours. */
  mergeQueue?: boolean;
  images?: string[];
  attachments?: TmpAttachment[];
}) {
  const fromExtension = () => (props.fromSession ? isSessionlessSender(props.fromSession.sessionId) : false);
  const author = () =>
    fromExtension() ? (isCardSender(props.fromSession!.sessionId) ? "From a card" : "From an extension") : props.fromSession ? "From a session" : props.overseer ? "Overseer" : props.mergeQueue ? "Merge queue" : props.fromMember ? `From ${props.fromMember}` : (props.sender ?? AUTHOR[props.origin ?? "client"]);
  // A decision's answer (§chat.merge-queue/decision): the user's own words, and the merge queue's held note that went
  // with them in the same turn, folded under them, never drawn as the user's.
  const held = () => (props.fromSession || props.mergeQueue ? null : splitHeldNote(props.text));
  // The model reads the header line; the row shows it as the sender header instead.
  const text = () => (props.fromSession ? stripSessionHeader(props.text) : props.mergeQueue ? mergeQueueBody(props.text) : (held()?.user ?? props.text));
  return (
    <>
    <Show when={props.fromSession}>
      {(from) => (
        <p class="session-sender">
          <Show
            when={!fromExtension()}
            fallback={
              <>
                <Icon name="sliders" small />
                <span>From {from().title || "an extension"}</span>
              </>
            }
          >
            <Icon name="network" small />
            <span>
              From <a href={`#/sid/${encodeURIComponent(from().sessionId)}`}>{from().title || "another session"}</a>
            </span>
            <Show when={from().hop !== undefined}>
              <span class="text-muted">· hop {from().hop}</span>
            </Show>
          </Show>
        </p>
      )}
    </Show>
    <article
      class="message message-user"
      classList={{ "message-from-session": !!props.fromSession }}
      // An attribute, absent unless set: every other row's markup stays exactly as it was.
      data-from-queue={props.mergeQueue ? "" : undefined}
      aria-label={props.time ? `${author()}, ${stampTime(props.time)}` : author()}
    >
      <div class="message-head">
        <Show
          when={props.overseer}
          fallback={
            <Show when={props.mergeQueue} fallback={<span class="message-author">{author()}</span>}>
              <span class="message-author overseer-author" title="Sent by the merge queue">
                <Icon name="branch" small />
                Merge queue
              </span>
            </Show>
          }
        >
          <span class="message-author overseer-author" title="Sent by the Overseer">
            <Icon name="eye" small />
            Overseer
          </span>
        </Show>
        <Stamp iso={props.time} />
        <Show when={props.state && PENDING_LABEL[props.state]}>
          {(label) => <span class="message-pending">{label()}</span>}
        </Show>
      </div>
      <ImageStrip images={props.images} where="in your message" />
      <For each={props.attachments}>{(a) => <PathAttachment attachment={a} where="in your message" />}</For>
      <Show when={text()}>
        <div class="message-body message-text">{text()}</div>
      </Show>
      <Show when={held()}>
        {(h) => (
          <details class="disclosure mq-held-sent">
            <summary class="disclosure-summary">
              <Icon name="chevron-right" small class="icon-twist" />
              <Icon name="branch" small />
              <span class="disclosure-label">{["Merge queue", h().note.branch, "sent with your answer"].filter(Boolean).join(" · ")}</span>
            </summary>
            <div class="disclosure-body message-text">{h().note.text}</div>
          </details>
        )}
      </Show>
    </article>
    </>
  );
}

export function AssistantText(props: {
  text: string;
  author: string;
  /** Full "provider/model" behind `author` (its short form), for hover. */
  model?: string;
  time?: string;
  streaming?: boolean;
  showHead: boolean;
  attachments?: TmpAttachment[];
  /** The reply's own measurement (its entry's `reply` fact): the head's time shows it. Absent: the
      head is as it always was. */
  timing?: ReplyTiming;
}) {
  const author = () => <span class="message-author text-mono" title={props.model}>{props.author}</span>;
  return (
    <article
      class="message"
      classList={{ "message-streaming": !!props.streaming }}
      aria-label={props.time ? `${props.author}, ${stampTime(props.time)}` : props.author}
    >
      <Show when={props.showHead || props.streaming}>
        <Show
          when={!props.streaming && !!props.time && props.timing}
          fallback={
            <div class="message-head">
              {author()}
              <Show when={props.streaming}>
                <span class="live-dot" />
              </Show>
              <Stamp iso={props.time} />
            </div>
          }
        >
          {(t) => <ReplyTimingHead timing={t()} author={author()} stamp={<Stamp iso={props.time} />} />}
        </Show>
      </Show>
      <Markdown text={props.text} streaming={props.streaming} attachments={props.attachments} />
    </article>
  );
}

export function Thinking(props: { text: string; streaming?: boolean }) {
  const preview = () => {
    const first = props.text.trim().split("\n")[0] ?? "";
    return first.length > 80 ? `${first.slice(0, 80)}…` : first;
  };
  return (
    <details class="disclosure">
      <summary class="disclosure-summary">
        <Icon name="chevron-right" small class="icon-twist" />
        <span class="disclosure-label">Thinking</span>
        <Show when={props.streaming}>
          <span class="live-dot" />
        </Show>
        <Show when={preview()}>
          <span class="disclosure-preview">· {preview()}</span>
        </Show>
      </summary>
      <div class="disclosure-body thinking-body">{props.text}</div>
    </details>
  );
}

/**
 * A message in a Lookbook helper's chat (the Creative Director's or a design's), as the server read it
 * (TranscriptItem.lookbook): a person's words as theirs, with where they wrote them; the Creative
 * Director's words to a design under its name; whatever Sova added folded under one closed "Sova's
 * note"; a designer's first message folded as "The brief". The model read the whole message.
 */
export function LookbookMessage(props: {
  row: LookbookRow;
  time?: string;
  images?: string[];
  attachments?: TmpAttachment[];
  /** A message its session hasn't taken yet: where it stands, and why it couldn't be delivered. */
  state?: LiveUserState | "undelivered";
  error?: string;
}) {
  const noteLabel = () => (props.row.from === "brief" ? "The brief" : props.row.fix ? "Sova's note · asked it to fix its page" : "Sova's note");
  const note = () => (
    <Show when={props.row.note}>
      {(text) => (
        <details class="disclosure lookbook-note">
          <summary class="disclosure-summary">
            <Icon name="chevron-right" small class="icon-twist" />
            <span class="disclosure-label">{noteLabel()}</span>
            <Show when={props.row.from === "sova" || props.row.from === "brief"}>
              <Stamp iso={props.time} />
            </Show>
          </summary>
          <div class="disclosure-body message-text">{text()}</div>
        </details>
      )}
    </Show>
  );
  return (
    <Show when={props.row.from === "you" || props.row.from === "coordinator"} fallback={<div class="lookbook-sova" role="note">{note()}</div>}>
      <article
        class="message message-user"
        classList={{ "message-from-session": props.row.from === "coordinator" }}
        aria-label={`${props.row.from === "you" ? "You" : "Creative Director"}${props.time ? `, ${stampTime(props.time)}` : ""}`}
      >
        <div class="message-head">
          <span class="message-author">{props.row.from === "you" ? "You" : "Creative Director"}</span>
          <Show when={props.row.where}>{(w) => <span class="message-where">{LOOKBOOK_WHERE_LINE[w()]}</span>}</Show>
          <Stamp iso={props.time} />
          <Show when={props.state === "undelivered" ? "Not delivered" : props.state && PENDING_LABEL[props.state]}>{(label) => <span class="message-pending">{label()}</span>}</Show>
        </div>
        <ImageStrip images={props.images} where="in your message" />
        <For each={props.attachments}>{(a) => <PathAttachment attachment={a} where="in your message" />}</For>
        <Show when={props.row.words}>
          <div class="message-body message-text">{props.row.words}</div>
        </Show>
        <Show when={props.state === "undelivered" && props.error}>
          <p class="field-error">{props.error}</p>
        </Show>
        {note()}
      </article>
    </Show>
  );
}
