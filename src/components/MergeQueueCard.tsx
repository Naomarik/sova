import { createSignal, For, Show, useContext } from "solid-js";
import type { CardInfo } from "../../shared/transcript-cards";
import { clockTime, tildePath } from "../lib/format";
import { cardActionDone, cardActionLabel, cardActionRoute, cardActions, cardDecision, cardDraftsLeftOut, cardFacts, cardLabel, cardOrderLines, cardNewer, cardNotes, cardPill, cardPlaceRow, cardSha, foldedLine, isNewest, notPushed, queueRowOf, reviewNotes, reviewPointer, type CardAction, type QueueCard, type QueueCardRow } from "../lib/merge-queue-card";
import { findingPlace, kindWord, reviewRowCardId } from "../lib/merge-review-card";
import { ensureRendered, transcriptRoot } from "../lib/jump";
import { leaveReviewJump } from "../lib/review-jump";
import { outsideCardRowId } from "../lib/transcript-placement";
import { HELD_NOTE_LINE, STANDING_LINE, standingWords } from "../lib/merge-standing";
import { checkAgainTitle } from "../lib/merge-answers";
import { CardContext } from "../lib/card-controls";
import { pickDecision } from "../lib/merge-decision-pick";
import { paneScopedId, usePaneScope } from "../lib/pane-scope";
import { answerEntry, cancelEntry, landBranch, readQueue, refusal } from "../lib/merge-queue-client";
import { mergeRunHref, projectSessionHref, projectTabHref } from "../lib/projects-route";
import { announce, home, toast } from "../lib/ui-state";
import { ChangesDialog, useChangesSession } from "./ChangesViewer";
import { CardErrorBox } from "./TranscriptKind";
import { Icon } from "./ui";
import { BranchPlaceLine } from "./BranchPlaceLine";
import { UnclearChecks } from "./WorktreesModal";
import { unattributedWhy, WAITING_RULING_LINE } from "../lib/merge-queue";
import { isRequestState } from "../lib/merge-queue-requests";
import { RequestReview, RequestStatus, type RequestEntry } from "./MergeQueueRequests";

/**
 * The merge queue's card for one branch, in the chat that built it: its state pill, "feat/x into
 * master <sha>", what lands, its notes, and the action its state offers. The Landed card reads as the
 * Merged card does. Every button calls a merge verb; nothing is typed into the chat. An earlier revision
 * is one line ("feat/x · Queued 2nd") that opens in place.
 */
export function MergeQueueCard(props: { card: CardInfo; onReload?(): void }) {
  const row = () => queueRowOf(props.card);
  return (
    <Show when={row()} fallback={<CardErrorBox why="This merge queue card couldn't be read" reload={() => props.onReload?.()} />}>
      {(r) => (
        <Show when={isNewest(r())} fallback={<Folded row={r()} />}>
          <Body data={r().card} />
        </Show>
      )}
    </Show>
  );
}

/** An earlier copy: one line from its own frozen state, that opens to the card as it is now, read-only. */
function Folded(props: { row: QueueCardRow }) {
  return (
    <details class="disclosure transcript-card-revision mq-card-folded" data-branch={props.row.card.branch}>
      <summary class="disclosure-summary">
        <Icon name="chevron-right" small class="icon-twist" />
        <span class="disclosure-label text-mono">{foldedLine(props.row.card.branch, props.row.revision, props.row.card)}</span>
        <span class="disclosure-preview">· earlier copy</span>
      </summary>
      <div class="disclosure-body">
        <Body data={props.row.card} readOnly />
      </div>
    </details>
  );
}


function Body(props: { data: QueueCard; readOnly?: boolean }) {
  const d = () => props.data;
  const pill = () => cardPill(d());
  const session = useChangesSession();
  const [reviewing, setReviewing] = createSignal(false);
  const [busy, setBusy] = createSignal<CardAction | null>(null);
  const [error, setError] = createSignal<string | null>(null);
  const facts = () => cardFacts(d());
  const runHref = () => (d().run ? mergeRunHref(d().project, d().run!) : null);
  /** Past Sova's checks on a request or push project: the host's states and Open on the host. */
  const onRequest = () => isRequestState(d().state) || (d().state === "landed" && !!d().request);
  const reqEntry = (): RequestEntry => ({ id: d().entry, branch: d().branch, state: d().state as RequestEntry["state"], reason: d().reason, newerCommits: d().newerCommits, request: d().request });
  const [reviewingRequest, setReviewingRequest] = createSignal(false);
  const decision = () => cardDecision(d());
  const standing = () => (decision() || d().state === "landed" || d().state === "cancelled" ? null : standingWords(d()));
  /** A blocking review: "Review found 3 issues", which jumps to its card, instead of the reason and the Review check. */
  const pointer = () => reviewPointer(d());
  const notesList = () => reviewNotes(d());
  const toReview = (e: MouseEvent) => {
    const p = pointer();
    if (!p) return;
    // Its card stands in this chat: land on it; in another chat (a worker's branch), the link opens that chat.
    if (p.session !== d().session && p.path) return leaveReviewJump(p.id);
    e.preventDefault();
    // By the card's own id: an outside card's row id shares its "card:" prefix with every other outside card's.
    const root = transcriptRoot(session?.path);
    ensureRendered(outsideCardRowId(reviewRowCardId(p.id)), root);
    const el = root?.querySelector<HTMLElement>(`[data-card-id="${CSS.escape(reviewRowCardId(p.id))}"] .mq-review-card`);
    // Its top, not its middle: a long report is taller than the screen. Focus follows, for keyboard and screen readers.
    if (el) {
      el.scrollIntoView({ block: "start", behavior: "instant" });
      el.focus({ preventScroll: true });
    }
    else toast("That card isn't in the transcript on screen.");
  };
  const reviewHref = () => {
    const p = pointer();
    return p && p.session !== d().session && p.path ? projectSessionHref(d().project, p.path) : "#";
  };
  // A choice fills the chat's message box (the chat's card controls stage it at the draft's end); nothing is sent.
  const cards = useContext(CardContext);
  const scope = usePaneScope();
  const fill = (text: string) => {
    if (!cards) return;
    cards.stage(text);
    // The send names this decision, not the newest one in the chat.
    const dec = decision();
    if (dec) pickDecision(d().session, dec.id);
    announce(`Put in the message box: ${text}`);
    queueMicrotask(() => document.getElementById(paneScopedId(scope, "composer-input"))?.focus());
  };

  const act = async (a: CardAction) => {
    if (busy()) return;
    setBusy(a);
    setError(null);
    // The entry the card follows now (a re-approval after a hand-back moves the same card on).
    const e = { id: d().entry };
    try {
      const route = cardActionRoute(a, !!decision());
      if (route.verb === "none") {
        setError(route.why);
        announce(route.why);
        return;
      }
      // Allow with no list of matches marks every place the scan still holds open, the ones the question names.
      const r =
        route.verb === "cancel"
          ? await cancelEntry(e)
          : route.verb === "answer"
            ? await answerEntry(e, route.answer)
            : // Land: the commit the card was approved at; Land Again: the branch's head.
              await landBranch(d().root, d().branch, { commit: route.commit === "head" ? d().head : d().commit });
      const no = refusal(r);
      if (no) {
        setError(no);
        announce(no);
      } else {
        const done = cardActionDone(a, d().branch, d().tries);
        toast(done);
        announce(done);
        // Ask the Merge Thread: open its chat, where the queue's own view records it.
        if (a === "ask-thread") {
          const project = d().project;
          const path = await readQueue(d().root).then((v) => v.thread?.path, () => undefined);
          if (path) location.hash = projectSessionHref(project, path);
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
    }
  };

  return (
    <div class="card worktree-merge mq-chat-card" role="group" aria-label={cardLabel(d())} data-state={d().state} data-branch={d().branch} data-mq-entry={props.readOnly ? undefined : d().entry}>
      <div class="worktree-merge-head">
        <span class="worktree-merge-text">
          <span class="icon icon-sm" style={{ "--icon": "url(/icons/branch.svg)" }} aria-hidden="true" />
          <span class={`chip chip-${pill().tone === "neutral" ? "" : pill().tone}${pill().live ? " chip-live" : ""}`}>
            <span class="chip-dot" aria-hidden="true" />
            {pill().label}
          </span>
          <span class="worktree-merge-title">
            <span class="text-mono">{d().branch}</span> into <span class="text-mono">{d().target}</span>
          </span>
          <span class="text-mono text-caption" title={d().landed?.sha ?? d().commit}>
            {cardSha(d())}
          </span>
        </span>
        <Show when={d().state === "landed" && d().landed && d().landed!.via !== "host" && session}>
          <button
            type="button"
            class="button button-sm worktree-merge-review"
            aria-label={`Review Changes from ${d().branch}`}
            title="Review exactly what this landing brought in"
            onClick={() => setReviewing(true)}
          >
            Review Changes
          </button>
        </Show>
      </div>
      <BranchPlaceLine row={cardPlaceRow(d())} />
      <Show when={facts().length || d().landed}>
        <p class="worktree-merge-numbers text-caption">
          <For each={facts()}>
            {(f, i) => (
              <>
                <Show when={i() > 0}>
                  <span class="text-muted"> · </span>
                </Show>
                <Show when={f.lines} fallback={<span class="text-num">{f.text}</span>}>
                  {(l) => (
                    <span class="text-mono text-num" aria-label={`${l().added} added, ${l().removed} removed`}>
                      <span class="git-add">+{l().added}</span> <span class="git-del">−{l().removed}</span>
                    </span>
                  )}
                </Show>
              </>
            )}
          </For>
          <Show when={d().landed}>
            {(l) => (
              <span class="text-muted">
                {facts().length ? " · " : ""}
                {clockTime(l().at)}
              </span>
            )}
          </Show>
        </p>
      </Show>
      {/* Its place in land order and its order; the strict branch holding the line says so (live, in place). */}
      <Show when={!props.readOnly}>
        <For each={cardOrderLines(d())}>{(l) => <p class="text-caption mq-card-line mq-card-order">{l}</p>}</For>
      </Show>
      <Show when={d().state === "unattributed" && d().waitingRuling}>
        <p class="text-caption mq-card-line">{WAITING_RULING_LINE}</p>
      </Show>
      <Show when={d().state === "unattributed" && !d().waitingRuling}>
        <p class="text-caption mq-card-line">{unattributedWhy(d().reason, d().target)} Nobody is blamed: Land Anyway lands the commit it tested, Try Again checks it afresh.</p>
        <UnclearChecks projectId={d().project} unclear={d().unclear} target={d().target} />
      </Show>
      <Show when={onRequest()}>
        <Show
          when={reviewingRequest() && d().state === "request-review" && !props.readOnly}
          fallback={<RequestStatus entry={reqEntry()} root={d().root} target={d().target} head={d().head} readOnly={props.readOnly} noChip onReview={() => setReviewingRequest(true)} />}
        >
          <RequestReview entry={reqEntry()} target={d().target} onDone={() => setReviewingRequest(false)} onCancel={() => setReviewingRequest(false)} />
        </Show>
      </Show>
      <Show when={d().reason && d().state !== "landed" && d().state !== "unattributed" && !onRequest() && !pointer()}>
        <p class="text-caption mq-card-line">
          {d().reason}
          <Show when={runHref()}>
            {(h) => (
              <>
                {" "}
                <a href={h()}>See Why</a>
              </>
            )}
          </Show>
        </p>
      </Show>
      <Show when={decision()?.sides ?? (d().state === "behaviour-differs" ? d().conflict : undefined)}>
        {(c) => (
          <dl class="mq-sides mq-card-sides">
            <div>
              <dt class="text-eyebrow">{d().target}</dt>
              <dd>{c().ours}</dd>
            </div>
            <div>
              <dt class="text-eyebrow">This branch</dt>
              <dd>{c().theirs}</dd>
            </div>
            <div>
              <dt class="text-eyebrow">Merge thread proposes</dt>
              <dd>{c().proposal}</dd>
            </div>
          </dl>
        )}
      </Show>
      <Show when={d().review?.text && d().state === "review-flagged" && !pointer()}>
        <p class="text-caption mq-card-line">
          <span class="text-muted">Review:</span> {d().review!.text}
        </p>
      </Show>
      <Show when={standing()}>
        {(w) => (
          <div class="mq-card-standing">
            <Show when={pointer()} fallback={<Show when={w().detail}>{(x) => <p class="text-caption mq-card-line mq-card-standing-detail">{x()}</p>}</Show>}>
              {(p) => (
                <p class="text-caption mq-card-line mq-card-standing-detail">
                  {[p().tries ?? w().detail].filter(Boolean).map((t) => `${t} · `)}
                  <ReviewLink words={p().words} href={reviewHref()} onClick={toReview} />
                </p>
              )}
            </Show>
            <Show when={w().answer}>{(x) => <p class="text-caption mq-card-line mq-card-answer"><span class="text-muted">Chat:</span> {x()}</p>}</Show>
            <p class="text-caption mq-card-line text-muted">{STANDING_LINE}</p>
          </div>
        )}
      </Show>
      <Show when={standing() ? null : pointer()}>
        {(p) => (
          <p class="text-caption mq-card-line">
            <ReviewLink words={p().words} href={reviewHref()} onClick={toReview} />
          </p>
        )}
      </Show>
      <Show when={decision()}>
        {(x) => (
          <div class="mq-card-decision" role="group" aria-label={`Decision for ${d().branch}`}>
            <p class="mq-card-question">
              {x().question}
              <Show when={x().cantSettle}>
                <span class="text-muted"> · can't be settled without you</span>
              </Show>
            </p>
            <Show when={x().choices.length && !props.readOnly && cards}>
              <div class="button-row mq-card-choices" role="group" aria-label="Choices: each fills the message box">
                <For each={x().choices}>
                  {(c) => (
                    <button type="button" class="button button-sm" title="Puts these words in the message box; nothing is sent until you send" onClick={() => fill(c)}>
                      {c}
                    </button>
                  )}
                </For>
              </div>
            </Show>
            <Show when={x().choices.length && (props.readOnly || !cards)}>
              <ul class="mq-card-choices-list text-caption">
                <For each={x().choices}>{(c) => <li>{c}</li>}</For>
              </ul>
            </Show>
            <Show when={x().heldNote}>
              {(n) => (
                <div class="mq-card-held">
                  <p class="text-caption mq-card-line">
                    <span class="text-muted">Merge queue:</span> {n().text}
                  </p>
                  <p class="text-caption mq-card-held-mark">
                    <span class="chip chip-warn">
                      <span class="chip-dot" aria-hidden="true" />
                      Not sent yet
                    </span>{" "}
                    {HELD_NOTE_LINE.replace(/^Not sent yet: /, "")}
                  </p>
                </div>
              )}
            </Show>
          </div>
        )}
      </Show>
      <Show when={d().state === "landed" && d().fixesLanded?.length}>
        <div class="mq-card-fixes">
          <p class="text-caption mq-card-line text-muted">Fixes that landed with your Land:</p>
          <ul class="text-caption">
            <For each={d().fixesLanded}>
              {(f) => (
                <li>
                  <span class="text-mono">{f.sha.slice(0, 7)}</span> {f.subject}
                </li>
              )}
            </For>
          </ul>
        </div>
      </Show>
      <Show when={d().failures?.length}>
        <ul class="mq-card-failures text-caption" aria-label="Failing checks">
          <For each={d().failures}>
            {(f) => (
              <li>
                <span class="mq-fail-line">{f.label}</span>
                <Show when={f.detail}>
                  <span class="text-muted"> · {f.detail}</span>
                </Show>{" "}
                <a href={mergeRunHref(d().project, f.run)} aria-label={`Log of ${f.label}`}>
                  Log
                </a>
                <Show when={f.tests?.length}>
                  <ul class="mq-card-tests text-mono">
                    <For each={f.tests}>{(t) => <li>{t}</li>}</For>
                  </ul>
                </Show>
              </li>
            )}
          </For>
        </ul>
      </Show>
      <Show when={d().explanation}>
        {(x) => (
          <p class="text-caption mq-card-line mq-card-explain">
            <span class="text-muted">Merge thread:</span> {x().text}
          </p>
        )}
      </Show>
      <Show when={notesList()}>
        {(n) => (
          <details class="disclosure mq-card-review-notes">
            <summary class="disclosure-summary">
              <Icon name="chevron-right" small class="icon-twist" />
              <span class="disclosure-label text-caption">
                <span class="text-muted">Review:</span> {n().summary}
              </span>
            </summary>
            <div class="disclosure-body">
              <ol class="mq-review-findings" aria-label="Review notes">
                <For each={n().findings}>
                  {(f) => (
                    <li class="mq-review-finding">
                      <span class="chip mq-review-kind">{kindWord(f.kind)}</span>
                      <Show when={findingPlace(f)}>{(pl) => <span class="text-mono text-caption mq-review-place">{pl()}</span>}</Show>
                      <span class="mq-review-text text-caption">{f.text}</span>
                    </li>
                  )}
                </For>
              </ol>
            </div>
          </details>
        )}
      </Show>
      <For each={cardNotes(d())}>
        {(n) => (
          <p class="text-caption mq-card-line mq-card-note">
            <span class="text-muted">{n.label}:</span> {n.text}
          </p>
        )}
      </For>
      <Show when={notPushed(d())}>{(w) => <p class="text-caption mq-card-line mq-card-warn">{w()}</p>}</Show>
      <Show when={cardDraftsLeftOut(d())}>{(w) => <p class="text-caption mq-card-line">{w()}</p>}</Show>
      <Show when={cardNewer(d())}>{(n) => <p class="text-caption mq-card-line">{n()}</p>}</Show>
      <Show when={d().worktree}>
        {(p) => (
          <p class="worktree-merge-path text-caption text-mono text-muted" title={p()}>
            {tildePath(p(), home())}
          </p>
        )}
      </Show>
      <Show when={error()}>{(m) => <p class="text-caption mq-error" role="alert">{m()}</p>}</Show>
      <div class="button-row mq-card-actions">
        <Show when={!props.readOnly}>
          <For each={cardActions(d())}>
            {(a) => (
              <button
                type="button"
                class={`button button-sm${a === "accept" || a === "land-anyway" || a === "land" ? " button-primary" : ""}`}
                aria-label={`${cardActionLabel(a)} ${d().branch}`}
                title={a === "check-again" ? checkAgainTitle(d().branch) : undefined}
                disabled={!!busy()}
                aria-busy={busy() === a ? "true" : undefined}
                onClick={() => void act(a)}
              >
                {cardActionLabel(a)}
              </button>
            )}
          </For>
        </Show>
        {/* Its project's queue switched off: no way into the queue from the chat. */}
        <Show when={!d().off}>
          <a class="button button-sm button-ghost" href={projectTabHref(d().project, "merge-queue")}>
            View Merge Queue
          </a>
        </Show>
      </div>
      <Show when={reviewing() && session && d().landed}>
        <ChangesDialog scope={{ kind: "merge", sessionPath: session!.path, repoPath: d().root, sha: d().landed!.sha }} cwd={session!.cwd} onClose={() => setReviewing(false)} />
      </Show>
    </div>
  );
}

/** The pointer to a blocking review's own card: a link when it stands in another chat, else a jump in this one. */
function ReviewLink(props: { words: string; href: string; onClick(e: MouseEvent): void }) {
  return (
    <a class="mq-card-pointer" href={props.href} title="Go to the review's card, with every finding" onClick={(e) => props.onClick(e)}>
      {props.words}
    </a>
  );
}
