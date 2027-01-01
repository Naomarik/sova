import { createEffect, createSignal, For, Match, on, onCleanup, onMount, Show, Switch, type JSX } from "solid-js";
import { Portal } from "solid-js/web";
import type { SessionWorktreeInfo } from "../../shared/protocol";
import { controlWords, landConfirmWords, modalHead, queueRow, rowButtons, rowsSummary, shownCommit, unclearLine, type MergeProjectInfo, type QueueRow, type WorktreeQueueInfo } from "../lib/merge-queue";
import type { MarkLines } from "../lib/ready-mark";
import { answerEntry, cancelEntry, land, refusal, type LandOptions } from "../lib/merge-queue-client";
import { answerDone, landDone } from "../lib/merge-answers";
import { mergeRunHref, projectSessionHref } from "../lib/projects-route";
import { announce, home, toast } from "../lib/ui-state";
import { removeWorktree } from "../lib/api";
import { tildePath } from "../lib/format";
import { removeConfirmLine } from "../lib/worktree-cleanup";
import { BranchSummaryView } from "./BranchSummary";
import { BranchCautions } from "./BranchCautions";
import { type BranchCaution, cautionsForLand } from "../../shared/ready-asks";
import { ActionMenu } from "./ActionMenu";
import type { LandHow, MergeUnclear } from "../../shared/merge-queue";
import { Icon, trapFocus } from "./ui";
import { canReviewChanges } from "../lib/worktrees";
import { placeOf, queueLinksOf } from "../lib/branch-place";
import { BranchPlaceLine } from "./BranchPlaceLine";
import { ReviewChangesButton } from "./ReviewChanges";
import { paneScopedId, usePaneScope } from "../lib/pane-scope";
import { DISCARD_LINE, discardMenuLine } from "../lib/discard-branch";
import { createDiscard, DiscardConfirm, type Discard } from "./DiscardBranch";
import { dryRunActions, dryRunChip, failureLine, landFirstLine, runsFirst, waitingIdOf, type BranchDryRun } from "../lib/dry-run";
import { DryRunButton, DryRunLines, DryRunWhat, FixSplit, runDryRunPress, usePress, type FixTarget } from "./DryRun";
import { landHowWords, orderConfirmLine, orderFactsOf, orderLine } from "../lib/land-order";
import { ForKey } from "../lib/for-key";
import { worktreeOrder, worktreeRowKey } from "../lib/land-all";
import { createLandAll, LandAllButton, LandAllConfirm } from "./LandAll";

/** A tracked worktree with the queue's facts (SessionWorktreeInfo.queue, filled by the server). */
export type QueueWorktree = SessionWorktreeInfo & { queue?: WorktreeQueueInfo; mergeProject?: MergeProjectInfo };

/** Where the row's owner chat opens: its own route when its file is known, else the id route the app resolves. */
const ownerHref = (o: NonNullable<SessionWorktreeInfo["mergeOwner"]>, projectId: string | undefined): string =>
  o.path ? (projectId ? projectSessionHref(projectId, o.path) : `#/s/${encodeURIComponent(o.path)}`) : `#/sid/${encodeURIComponent(o.session)}`;

/** The worktree's project id: its own facts, else its entry's. */
const projectIdOf = (w: QueueWorktree): string | undefined => w.mergeProject?.id ?? w.queue?.project;

const chipClass = (r: Pick<QueueRow, "tone" | "live">) => `chip${r.tone === "neutral" ? "" : ` chip-${r.tone}`}${r.live ? " chip-live" : ""}`;

/** The chip: a dot and the word, never hue alone. */
export function QueueChip(props: { row: Pick<QueueRow, "label" | "tone" | "live">; title?: string }) {
  return (
    <span class={chipClass(props.row)} title={props.title}>
      <span class="chip-dot" aria-hidden="true" />
      {props.row.label}
    </span>
  );
}

/** "Chat: marked done at abc1234", "Reviewed when marked: …", "Not checked: …", "Code: …": each a line, its label muted, so the chat's say-so reads
    apart from the code's facts (an older mark's "Checked; …" line has no label). The "Not ready" line is the row's reason, and the quiet note goes last; neither here. */
export function MarkLinesView(props: { mark: MarkLines; class?: string }) {
  // Read anew each time: a row can be given another branch's mark, or this one's next (the Merge Queue page's rows have no id).
  const Line = (line: { text: string }) => {
    const label = () => /^(Chat|Reviewed when marked|Not checked|Code):/.exec(line.text)?.[0] ?? "";
    return (
      <p class={props.class ?? "list-meta wt-queue-reason"}>
        <Show when={label()}>{(l) => <span class="text-muted">{l()}</span>}</Show>
        {line.text.slice(label().length)}
      </p>
    );
  };
  return (
    <>
      <Line text={props.mark.chat} />
      <Show when={props.mark.reviewed}>{(r) => <Line text={r()} />}</Show>
      <Show when={props.mark.unchecked}>{(u) => <Line text={u()} />}</Show>
      <Line text={props.mark.code} />
    </>
  );
}

/** Land and its ▾: Land asks first (onAsk opens the row's confirm); the ▾ holds Land in Strict Order, which asks first
    with the same confirm naming its order, Land Without Review (only with a review kit), which lands at once, and Land
    Without Its Specs…, which asks first. */
export function LandSplit(props: {
  branch: string;
  review: boolean;
  busy: boolean;
  onAsk(): void;
  onLand(o?: LandOptions): void;
  onWithoutSpecs(): void;
  /** Land in Strict Order: opens the row's confirm for a strict Land. Absent: the ▾ has no such item. */
  onStrict?(): void;
  draftsOnly?: boolean;
  /** Discard Branch…, last after a separator: it opens the row's confirm. With it the ▾ always shows. */
  onDiscard?(): void;
  /** Why Discard Branch… can't run (the dry run's reason), shown as its line. */
  discardWhy?: string | null;
  /** Discard Branch…'s line (what the dry run found); the decided line until it answers. */
  discardLine?: string;
  /** The ▾ opened: the row asks its dry run then. */
  onMenuOpen?(): void;
}) {
  return (
    <div class="button-split wt-queue-split">
      <button type="button" class="button button-sm wt-queue-land" data-land="" aria-label={`Land ${props.branch}`} disabled={props.busy} aria-busy={props.busy ? "true" : undefined} onClick={() => props.onAsk()}>
        Land
      </button>
      {/* Only drafts left: Land lands just them, so the ▾ has nothing to offer without a review kit. */}
      <Show when={props.review || !props.draftsOnly || props.onDiscard || props.onStrict}>
      <ActionMenu label={`More ways to land ${props.branch}`} title="More ways to land" icon="chevron-down" ghost={false} menuName={`Land ${props.branch}`} panelClass="wt-land-menu" returnFocus onToggle={(open) => open && props.onMenuOpen?.()}>
        {(menu) => (
          <>
            <Show when={props.onStrict}>
              {(strict) => <menu.Item label="Land in Strict Order" aria={`Land ${props.branch} in strict order`} description="Nothing approved after it starts until it lands or you remove it." onRun={() => strict()()} />}
            </Show>
            <Show when={props.review}>
              <menu.Item label="Land Without Review" aria={`Land ${props.branch} without review`} description="Skips the review step for this merge only." onRun={() => props.onLand({ withoutReview: true })} />
            </Show>
            <Show when={!props.draftsOnly}>
              <menu.Item label="Land Without Its Specs…" aria={`Land ${props.branch} without its specs`} description="Its spec drafts stay drafts." onRun={() => props.onWithoutSpecs()} />
            </Show>
            <Show when={props.onDiscard}>
              {(discard) => (
                <>
                  <Show when={props.review || !props.draftsOnly || props.onStrict}>
                    <div class="popover-sep" role="separator" />
                  </Show>
                  <menu.Item label="Discard Branch…" aria={`Discard ${props.branch}`} description={props.discardLine ?? DISCARD_LINE} disabled={props.discardWhy ?? undefined} onRun={() => discard()()} />
                </>
              )}
            </Show>
          </>
        )}
      </ActionMenu>
      </Show>
    </div>
  );
}

/** A row's confirm: it replaces the row's actions, right-aligned under the row. Its action takes focus when it opens;
    Escape is the same as its cancel, and never closes the dialog around it. */
export function LandConfirmBox(props: { label: string; title: string; line: string; confirm: string; cancel: string; busy: boolean; onConfirm(): void; onCancel(): void; destructive?: boolean; /** What is said beside the branch's word, said again before the Land: all but a passed line. */ cautions?: readonly BranchCaution[]; /** Which order this Land uses, in one line (strict, or let others pass). */ order?: string }) {
  let primary: HTMLButtonElement | undefined;
  onMount(() => primary?.focus());
  const onKey = (e: KeyboardEvent) => {
    if (e.key !== "Escape" || e.defaultPrevented) return;
    e.preventDefault();
    e.stopPropagation();
    props.onCancel();
  };
  return (
    <div class="wt-queue-confirm" role="group" aria-label={props.label} on:keydown={onKey}>
      <p class="wt-queue-confirm-title">{props.title}</p>
      <p class="text-caption wt-queue-confirm-line">{props.line}</p>
      <Show when={props.order}>{(o) => <p class="text-caption wt-queue-confirm-order" data-order="">{o()}</p>}</Show>
      <BranchCautions cautions={cautionsForLand(props.cautions ?? [])} class="text-caption wt-queue-confirm-line" />
      <div class="button-row wt-queue-confirm-act">
        {/* Destructive: focus starts on its cancel, and the action is outlined. */}
        <button type="button" class="button button-sm button-ghost" ref={(el) => { if (props.destructive) primary = el; }} onClick={() => props.onCancel()}>
          {props.cancel}
        </button>
        <button type="button" class={`button button-sm ${props.destructive ? "button-destructive" : "button-primary"}`} ref={(el) => { if (!props.destructive) primary = el; }} disabled={props.busy} onClick={() => props.onConfirm()}>
          {props.confirm}
        </button>
      </div>
    </div>
  );
}

/** Land Without Its Specs…: what stays behind, then the choice. */
export function LandSpecsConfirm(props: { branch: string; busy: boolean; onConfirm(): void; onCancel(): void }) {
  return (
    <LandConfirmBox
      label={`Land ${props.branch} without its specs`}
      title={`Land ${props.branch} without its specs?`}
      line="Its spec drafts stay drafts in this worktree. Only the code lands."
      cancel="Cancel"
      confirm="Land Without Specs"
      busy={props.busy}
      onConfirm={props.onConfirm}
      onCancel={props.onCancel}
    />
  );
}

/** Which confirm a row has open: Land's or Land Without Its Specs…'s. Closing one by its cancel puts focus back on
    what opened it (Land, or the ▾ for the specs one). */
export function createLandConfirm() {
  const [ask, setAsk] = createSignal<LandConfirmKind | null>(null);
  let row: HTMLElement | undefined;
  const close = (back: boolean) => {
    const was = ask();
    setAsk(null);
    if (!back || !row) return;
    const to = row.querySelector<HTMLElement>(was === "specs" || was === "discard" || was === "strict" ? '.wt-queue-split > [aria-haspopup="menu"]' : was === "remove" ? "[data-remove]" : "[data-land]");
    to?.focus();
  };
  return { ask, open: (k: LandConfirmKind) => setAsk(k), close, rowRef: (el: HTMLElement) => (row = el) };
}
/** The ▾'s confirms (Land in Strict Order, Land Without Its Specs… and Discard Branch…) give focus back to the ▾. */
export type LandConfirmKind = "land" | "strict" | "specs" | "remove" | "discard";
export type LandConfirm = ReturnType<typeof createLandConfirm>;

/** The open confirm, if any, for a row whose Land runs `onLand`. */
export function LandConfirms(props: { confirm: LandConfirm; branch: string; ahead?: number; target?: string; how?: LandHow; place?: string; drafts?: number; busy: boolean; onLand(o?: LandOptions): void; discard?: Discard; /** A setup branch whose head has no passing dry run: the line says it runs first (§app.project-setup/land-gate). */ firstLine?: string; /** The promises its changed files carry, checked before this branch (§chat.composer/land-confirm): one line more, a caution that holds nothing. */ specLine?: string; /** What is said beside the branch's word: Land's confirm says it again. */ cautions?: readonly BranchCaution[]; /** A decision's Land: it keeps the order and place it had (`strict`: its approval's). */ decided?: { strict: boolean } }) {
  const words = () => {
    const w = landConfirmWords(props.branch, props.ahead, props.target, props.how, props.place, props.drafts);
    return { ...w, line: [props.firstLine ?? w.line, props.specLine].filter(Boolean).join(" ") };
  };
  return (
    <Switch>
      <Match when={props.confirm.ask() === "land"}>
        <LandConfirmBox
          label={`Land ${props.branch}`}
          title={words().title}
          line={words().line}
          cancel="Not Yet"
          confirm={words().confirm}
          cautions={props.cautions}
          order={props.decided ? orderConfirmLine(props.decided.strict, true) : orderConfirmLine(false)}
          busy={props.busy}
          onConfirm={() => {
            props.confirm.close(false);
            props.onLand();
          }}
          onCancel={() => props.confirm.close(true)}
        />
      </Match>
      <Match when={props.confirm.ask() === "strict"}>
        <LandConfirmBox
          label={`Land ${props.branch} in strict order`}
          title={`Land ${props.branch} in strict order?`}
          line={words().line}
          cancel="Not Yet"
          confirm={words().confirm}
          cautions={props.cautions}
          order={orderConfirmLine(true)}
          busy={props.busy}
          onConfirm={() => {
            props.confirm.close(false);
            props.onLand({ strict: true });
          }}
          onCancel={() => props.confirm.close(true)}
        />
      </Match>
      <Match when={props.confirm.ask() === "specs"}>
        <LandSpecsConfirm
          branch={props.branch}
          busy={props.busy}
          onConfirm={() => {
            props.confirm.close(false);
            props.onLand({ withoutSpecs: true });
          }}
          onCancel={() => props.confirm.close(true)}
        />
      </Match>
      <Match when={props.confirm.ask() === "discard" && props.discard}>
        {(d) => <DiscardConfirm discard={d()} branch={props.branch} onClose={(back) => props.confirm.close(back)} />}
      </Match>
    </Switch>
  );
}

/** Can't tell whose failure: each check that failed on both sides, with a link to its run's logs. */
export function UnclearChecks(props: { projectId?: string; unclear?: MergeUnclear[]; target?: string; class?: string }) {
  return (
    <Show when={props.unclear?.length}>
      <ul class={`mq-unclear text-caption${props.class ? ` ${props.class}` : ""}`} aria-label="Checks that failed on both sides">
        <For each={props.unclear}>
          {(u) => (
            <li>
              {unclearLine(u, props.target)}
              <Show when={props.projectId}>
                {(pid) => (
                  <>
                    {" "}
                    <a href={mergeRunHref(pid(), u.run)} aria-label={`Log of ${u.label}`}>
                      Log
                    </a>
                  </>
                )}
              </Show>
            </li>
          )}
        </For>
      </ul>
    </Show>
  );
}

/**
 * One worktree in the queue's words, with its one action (§ the composer modal and the session pane
 * draw the same rows from the same state, so they always agree): Land on a ready one, which asks first (its ▾
 * holds Land Without Review and Land Without Its Specs…), Cancel on a queued one, a decision's answers (Accept,
 * Land Anyway, Try Again, Answer in Chat) where one waits for you, Remove from Queue on every stage of an
 * approval that stands; nothing where the queue doesn't serve the repo. Nothing sends it back or lands it again: the user's
 * Land stands while its chat fixes it.
 */
export function WorktreeQueueRow(props: {
  worktree: QueueWorktree;
  onChanged?(): void;
  /** More chips after the state (the pane's: workers, .agent). */
  chips?: JSX.Element;
  /** More actions after the row's own. */
  extra?: JSX.Element;
  /** The chat whose worktree it is: the row gets Review Changes (an active worktree with commits of its own), the
      branch against where it lands with its uncommitted files marked (§chat.changes/entry). */
  review?: { sessionPath: string; cwd?: string };
  /** Answer in Chat: before focus goes to the chat's message box (the modal closes). */
  onAnswerInChat?(): void;
  /** Details opened the session pane on an extension's tab (the modal closes: the pane is under it). */
  onDetailsOpened?(): void;
}) {
  const w = () => props.worktree;
  const scope = usePaneScope();
  const answerInChat = () => {
    props.onAnswerInChat?.();
    queueMicrotask(() => document.getElementById(paneScopedId(scope, "composer-input"))?.focus());
  };
  const row = () => queueRow(w());
  /** Only spec drafts left: Land lands just them. */
  const onlyDrafts = () => (row().key === "drafts-to-land" ? (w().readiness?.draftsLeft ?? 1) : undefined);
  const projectId = () => projectIdOf(w());
  const buttons = () => rowButtons(row());
  const entry = () => w().queue;
  /** The menu's Land Without Review: only where the project has a review kit. */
  const review = () => w().mergeProject?.review ?? w().queue?.reviewKit ?? false;
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal<string | null>(null);
  const confirm = createLandConfirm();
  const discard = createDiscard(() => {
    const project = projectId();
    const commit = shownCommit(w());
    return project && commit ? { project, branch: w().branch, commit, here: props.review?.sessionPath } : undefined;
  }, () => props.onChanged?.());
  const openDiscard = () => {
    discard.opened();
    confirm.open("discard");
  };

  /** `done`: the words once it went through, or how to read them off the queue's answer (what it really did). */
  const run = async <R extends { ok: boolean; error?: { message: string } }>(what: string, call: () => Promise<R>, done: string | ((r: R) => string)) => {
    if (busy()) return;
    setBusy(true);
    setError(null);
    try {
      const r = await call();
      const no = refusal(r);
      if (no) {
        setError(no);
        announce(`${what} refused: ${no}`);
      } else {
        const words = typeof done === "string" ? done : done(r);
        toast(words);
        announce(words);
        props.onChanged?.();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };
  // A decision's Land (out of tries, a fix that needs your OK, drafts changed) is its answer on the queue, after the
  // same confirmation as every Land.
  const doLand = (o: LandOptions = {}) =>
    row().decision
      ? void run("Land", () => answerEntry(e(), "land"), (r) => answerDone("land", w().branch, r.merge?.entry))
      : void run("Land", () => land(w().path, { ...o, commit: shownCommit(w()) }), (r) => landDone(w().branch, r.merge?.entry, landHowWords(o)));
  const e = () => entry()!;
  // A refusal belongs to the commit it was said for: a newer head reads afresh, never an older one's words
  // (§chat.worktrees/newest-commit).
  createEffect(on(() => shownCommit(w()), () => setError(null), { defer: true }));
  /** The branch's dry run at its newest commit (the entry's, at the commit it pins, else the reading's at the head);
      an older commit's is never the branch's current one. */
  // The merge thread rules on whose failure it is first: the row says only that (no dry run, failure line or Fix yet).
  const ruling = () => row().key === "waiting-ruling";
  const dry = (): BranchDryRun | undefined => {
    if (ruling()) return undefined;
    const q = w().queue;
    if (q?.dryRun && q.dryRun.commit === q.commit && q.state !== "landed" && q.state !== "cancelled") return q.dryRun;
    const r = w().readiness?.dryRun;
    const head = shownCommit(w());
    return r && (!head || r.commit === head) ? r : undefined;
  };
  const target = () => w().mergeProject?.target ?? w().queue?.target ?? "the target";
  const failure = () => (ruling() ? undefined : w().queue?.failure && w().queue!.failure!.commit === w().queue!.commit ? w().queue!.failure : dry()?.failure);
  const fixOffer = () => w().queue?.fixOffer ?? dry()?.fixOffer;
  /** Land's place: Fix while a failure holds the branch up; else the dry run's own buttons beside the row's. */
  const landsHere = () => buttons().includes("Land") && !row().decision;
  const dryActs = () => (dry() ? dryRunActions(dry()!, landsHere()) : undefined);
  const fixing = () => !!projectId() && (dryActs()?.primary === "fix" || (!!failure() && !dry()));
  const press = usePress(() => props.onChanged?.());
  const fixTarget = (): FixTarget => ({ projectId: projectId()!, target: target(), branch: w().branch, commit: w().queue?.commit ?? shownCommit(w()), failure: failure(), offer: fixOffer(), chatTitle: () => w().mergeOwner?.title });
  const commitOf = () => w().queue?.commit ?? shownCommit(w()) ?? "";

  return (
    <li class="list-row wt-queue-row" classList={{ "wt-queue-asking": !!confirm.ask() }} data-branch={w().branch} data-state={row().key} ref={confirm.rowRef}>
      <div class="list-main">
        {/* The chat that owns the branch first (a link), then the branch in small mono, then "archived"; no folder. */}
        <Show
          when={w().mergeOwner}
          fallback={
            <p class="list-title text-mono wt-queue-branch" title={w().path}>
              {w().branch}
            </p>
          }
        >
          {(o) => (
            <p class="list-title mq-head-line wt-queue-head-line" title={w().path}>
              <a class="mq-chat-link" href={ownerHref(o(), projectId())}>
                {o().title ?? "its chat"}
              </a>
              <span class="mq-branch text-mono wt-queue-branch">{w().branch}</span>
              <Show when={o().archived}>
                <span class="chip mq-archived">archived</span>
              </Show>
            </p>
          )}
        </Show>
        <BranchPlaceLine row={w()} />
        <div class="wt-queue-facts">
          <QueueChip row={row()} />
          <Show when={dry() && dryRunChip(dry()!).label !== row().label ? dry() : undefined}>{(d) => <QueueChip row={dryRunChip(d())} />}</Show>
          <Show when={row().detail}>{(d) => <span class="text-caption text-mono">{d()}</span>}</Show>
          {/* "3 commits · +40 −2 · 2d ago": the date is when the branch last changed, in full on hover. */}
          <Show when={row().size || row().when}>
            <span class="text-caption text-mono wt-queue-size">
              {row().size}
              <Show when={row().when}>
                {(t) => (
                  <>
                    {row().size ? " · " : ""}
                    <time class="wt-queue-when" dateTime={t().iso} title={t().full} aria-label={`last commit ${t().full}`}>
                      {t().text}
                    </time>
                  </>
                )}
              </Show>
            </span>
          </Show>
          {props.chips}
        </div>
        {/* A registered project's branch carries its summary whether its queue is on, off or never set up. */}
        <Show when={w().mergeServed || w().mergeSummary}>
          <BranchSummaryView summary={w().mergeSummary} projectId={projectId()} branch={w().branch} onRetried={props.onChanged} />
        </Show>
        {/* Its place in land order, what it holds, its order (§chat.composer/worktrees-control). */}
        <Show when={w().queue ? orderLine(orderFactsOf({ ...w().queue!, heldBy: undefined })) : null}>{(o) => <p class="list-meta wt-queue-reason wt-queue-order">{o()}</p>}</Show>
        <Show when={row().newer}>{(n) => <p class="list-meta wt-queue-reason">{n()}</p>}</Show>
        {/* The chat's say-so apart from the code's facts (§chat.worktrees/ready-to-land). */}
        <Show when={row().mark}>{(m) => <MarkLinesView mark={m()} />}</Show>
        <Show when={row().reason}>
          {(why) => (
            <p class="list-meta wt-queue-reason">
              {why()}
              <Show when={row().run && projectId() && row().key !== "queued"}>
                {" "}
                <a href={mergeRunHref(projectId()!, row().run!)}>See Why</a>
              </Show>
            </p>
          )}
        </Show>
        {/* The chat's own failing check reading, then what extensions say: cautions, never what holds it. */}
        <BranchCautions cautions={row().mark?.cautions} details onOpened={props.onDetailsOpened} />
        <Show when={dry()}>
          {(d) => <DryRunLines dryRun={d()} target={target()} seeChecks={d().run && projectId() ? mergeRunHref(projectId()!, d().run!) : undefined} class="list-meta wt-queue-reason" />}
        </Show>
        <Show when={!dry() && failure()}>
          {(f) => (
            <>
              <p class="list-meta wt-queue-reason mq-failure">{failureLine(f(), target())}</p>
              <Show when={f().kind === "dry-run"}>
                <DryRunWhat target={target()} class="list-meta wt-queue-reason" />
              </Show>
            </>
          )}
        </Show>
        <Show when={row().decision?.choices.length}>
          <p class="list-meta wt-queue-reason">
            <span class="text-muted">Choices:</span> {row().decision!.choices.join(" · ")}
          </p>
        </Show>
        <Show when={row().answer}>
          {(a) => (
            <p class="list-meta wt-queue-reason">
              <span class="text-muted">Chat:</span> {a()}
            </p>
          )}
        </Show>
        <Show when={row().key === "unattributed"}>
          <UnclearChecks projectId={projectId()} unclear={w().queue?.unclear} target={w().mergeProject?.target} />
        </Show>
        <Show when={w().queue?.reviewer}>
          {(rv) => (
            <p class="list-meta wt-queue-reviewer">
              <span class="text-muted">{rv().state === "running" ? "Review running" : `Review: ${rv().state === "failed" ? "no verdict" : rv().state}`}</span>
              <Show when={!rv().cleared} fallback={<span class="text-muted"> · Reviewer chat cleared</span>}>
                {" · "}
                <a href={projectId() ? projectSessionHref(projectId()!, rv().path) : `#/s/${encodeURIComponent(rv().path)}`}>Open Reviewer Chat</a>
              </Show>
            </p>
          )}
        </Show>
        <For each={row().notes}>
          {(n) => (
            <p class="list-meta wt-queue-note">
              <span class="text-muted">{n.label}:</span> {n.text}
            </p>
          )}
        </For>
        {/* The chat's other work: a quiet note, never a blocker. */}
        <Show when={row().mark?.note}>{(n) => <p class="list-meta text-muted wt-queue-note">{n()}</p>}</Show>
        <Show when={error()}>{(m) => <p class="list-meta wt-queue-error" role="alert">{m()}</p>}</Show>
        <Show when={press.error()}>{(m) => <p class="list-meta wt-queue-error" role="alert">{m()}</p>}</Show>
        <Show when={discard.partial()}>{(m) => <p class="list-meta wt-queue-error" role="alert">{m()}</p>}</Show>
      </div>
      {/* A confirm replaces the row's actions while it is open. */}
      <LandConfirms confirm={confirm} branch={w().branch} ahead={w().mergeStats?.ahead} target={w().mergeProject?.target} how={w().mergeProject?.how} place={placeOf(w())} drafts={onlyDrafts()} busy={busy()} onLand={doLand} discard={discard} cautions={row().mark?.cautions} decided={row().decision ? { strict: w().queue?.order === "strict" } : undefined} firstLine={dry() && runsFirst(dry()) && !row().decision ? landFirstLine(dry()!.commit, dry()!.why) : undefined} specLine={row().mark?.spec} />
      <Show when={confirm.ask() === "remove"}>
        <LandConfirmBox
          label={`Remove ${w().branch}`}
          title={`Remove ${w().branch}?`}
          line={removeConfirmLine(tildePath(w().path, home()), !!row().removeKeepsBranch)}
          cancel="Cancel"
          confirm="Remove Worktree"
          destructive
          busy={busy()}
          onConfirm={() => {
            confirm.close(false);
            void run("Remove Worktree", () => removeWorktree(w().path), `Removed ${w().branch}.`);
          }}
          onCancel={() => confirm.close(true)}
        />
      </Show>
      <Show when={!confirm.ask()}>
      <div class="wt-queue-act">
        <Show when={props.review && canReviewChanges(w())}>
          <ReviewChangesButton
            branch={w().branch}
            class="wt-queue-review"
            scope={() => ({ kind: "worktree", sessionPath: props.review!.sessionPath, worktreePath: w().path, uncommitted: true })}
            cwd={props.review!.cwd}
          />
        </Show>
        {/* The dry run's own buttons: Stop while it runs or waits, Run Dry Run (Again) beside Land (§app.merge-queue/dry-runs). */}
        <Show when={projectId() && dryActs()?.stop}>
          <DryRunButton projectId={projectId()!} branch={w().branch} commit={commitOf()} kind="stop" run={dry()?.state === "running" ? dry()?.run : undefined} waiting={waitingIdOf(dry())} press={press} />
        </Show>
        <Show when={projectId() ? dryActs()?.run : undefined}>{(k) => <DryRunButton projectId={projectId()!} branch={w().branch} commit={commitOf()} kind={k()} press={press} />}</Show>
        {/* A failure holds it up: Fix takes Land's place, Fix in New Chat first in its menu, then what it replaced
            (§app.merge-queue/fix). */}
        <Show when={fixing()}>
          <FixSplit
            fix={fixTarget()}
            press={press}
            items={(Item) => (
              <>
                <Show when={dry() && (dryActs()?.menu.includes("again") || dry()!.state === "failed") && !dryActs()?.run}>
                  <Item label="Run Dry Run Again" aria={`Run the dry run of ${w().branch} again`} description="Runs its new or changed checks on this commit again." onRun={() => runDryRunPress(press, projectId()!, w().branch, commitOf())} />
                </Show>
                <Show when={buttons().includes("Land")}>
                  <Item label="Land" aria={`Land ${w().branch}`} description="Asks first." onRun={() => confirm.open("land")} />
                </Show>
                <Show when={dryActs()?.menu.includes("land-anyway") && w().queue}>
                  <Item label="Land Anyway" aria={`Land ${w().branch} anyway`} description={`The landing still runs ${target()}'s checks.`} onRun={() => void run("Land Anyway", () => answerEntry(e(), "land-anyway"), `Landing ${w().branch} anyway.`)} />
                </Show>
              </>
            )}
          />
        </Show>
        {/* A decision's Land is its answer on the queue (out of tries, a fix that needs your OK, drafts changed). */}
        <Show when={buttons().includes("Land") && row().decision && !fixing()}>
          <button type="button" class="button button-sm button-primary" aria-label={`Land ${w().branch}`} disabled={busy()} onClick={() => confirm.open("land")}>
            Land
          </button>
        </Show>
        <Show when={buttons().includes("Land") && !row().decision && !fixing()}>
          <LandSplit branch={w().branch} review={review()} busy={busy()} onAsk={() => confirm.open("land")} onLand={doLand} onWithoutSpecs={() => confirm.open("specs")} onStrict={() => confirm.open("strict")} draftsOnly={!!onlyDrafts()} onDiscard={discard.target() ? openDiscard : undefined} discardWhy={discard.refused()} discardLine={discardMenuLine(discard.preview())} onMenuOpen={() => void discard.check()} />
        </Show>
        <Show when={buttons().includes("Accept")}>
          <button type="button" class="button button-sm button-primary" aria-label={`Accept the resolution for ${w().branch}`} disabled={busy()} onClick={() => void run("Accept", () => answerEntry(e(), "accept"), `Accepted the resolution for ${w().branch}.`)}>
            Accept
          </button>
        </Show>
        <Show when={buttons().includes("Land Anyway")}>
          <button type="button" class="button button-sm button-primary" aria-label={`Land ${w().branch} anyway`} disabled={busy()} onClick={() => void run("Land Anyway", () => answerEntry(e(), "land-anyway"), `Landing ${w().branch} anyway.`)}>
            Land Anyway
          </button>
        </Show>
        <Show when={buttons().includes("Try Again")}>
          <button type="button" class="button button-sm" aria-label={`Try ${w().branch} again`} title="Checks it afresh; it uses no try." disabled={busy()} onClick={() => void run("Try Again", () => answerEntry(e(), "try-again"), `Checking ${w().branch} again.`)}>
            Try Again
          </button>
        </Show>
        <Show when={buttons().includes("Answer in Chat")}>
          <button type="button" class="button button-sm" aria-label={`Answer about ${w().branch} in the chat`} title="Your answer goes in the chat's message box." onClick={answerInChat}>
            Answer in Chat
          </button>
        </Show>
        <Show when={buttons().includes("Remove from Queue")}>
          <button
            type="button"
            class="button button-sm"
            aria-label={`Remove ${w().branch} from the merge queue`}
            title="Takes it off the queue. Its branch, folder, commits and drafts stay."
            disabled={busy()}
            onClick={() => void run("Remove from Queue", () => cancelEntry(e()), `Removed ${w().branch} from the merge queue.`)}
          >
            Remove from Queue
          </button>
        </Show>
        <Show when={buttons().includes("Remove Worktree")}>
          <button type="button" class="button button-sm button-destructive" data-remove="" aria-label={`Remove worktree ${w().branch}`} disabled={busy()} onClick={() => confirm.open("remove")}>
            Remove Worktree
          </button>
        </Show>
        {props.extra}
      </div>
      </Show>
    </li>
  );
}

/** The rows in land order: the checking one, the held one, then each place in line; then the ones Ready to land in the
    order Land All would land them; the rest after, in the order the chat tracks them (lib/land-all). */
export function WorktreeQueueList(props: { rows: QueueWorktree[]; onChanged?(): void; review?: { sessionPath: string; cwd?: string }; onAnswerInChat?(): void; onDetailsOpened?(): void }) {
  const rows = () => worktreeOrder(props.rows);
  return (
    <ul class="list wt-queue-list">
      <ForKey each={rows()} by={worktreeRowKey}>{(w) => <WorktreeQueueRow worktree={w()} onChanged={props.onChanged} review={props.review} onAnswerInChat={props.onAnswerInChat} onDetailsOpened={props.onDetailsOpened} />}</ForKey>
    </ul>
  );
}

/** The composer control's modal: this chat's worktrees, each with its one action, and View Merge Queue. */
export function WorktreesModal(props: { title: string; rows: QueueWorktree[]; onClose(): void; onChanged?(): void; review?: { sessionPath: string; cwd?: string } }) {
  const summary = () => rowsSummary(props.rows.map((w) => queueRow(w)));
  /** "11 landed" when every branch has landed (the control's own words), else null: the heading says that, with the double check. */
  const allLanded = () => {
    const c = controlWords(props.rows.map((w) => queueRow(w)));
    return c?.landed ? c.text : null;
  };
  /** The queue's intro and paused line: only where some row's repo is one the queue serves. */
  const head = () => modalHead(props.rows);
  const links = () => queueLinksOf(props.rows);
  const landAll = createLandAll(() => props.rows, () => props.onChanged?.());
  // Escape closes it wherever focus is (an action's button goes busy and can drop focus to the page),
  // unless a menu inside is open (the key is that menu's: it closes itself) or the changes viewer is open over it
  // (the key closes the viewer, and this stays).
  const onKey = (e: KeyboardEvent) => {
    if (e.key === "Escape" && !e.defaultPrevented && !document.querySelector(":popover-open") && !document.querySelector(".changes-dialog")) props.onClose();
  };
  document.addEventListener("keydown", onKey);
  onCleanup(() => document.removeEventListener("keydown", onKey));
  return (
    <Portal>
      <div class="scrim" onClick={() => props.onClose()} />
      <div
        class="modal wt-queue-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="wt-queue-title"
        ref={(el) => trapFocus(el)}
      >
        <div class="modal-head wt-queue-head">
          <div>
            <h2 class="modal-title" id="wt-queue-title">
              Worktrees
            </h2>
            <p class="text-caption text-muted">
              {props.title} ·{" "}
              <Show when={allLanded()} fallback={summary()}>
                {(t) => (
                  <>
                    <Icon name="check-double" small class="wt-landed-mark" />
                    {t()}
                  </>
                )}
              </Show>
            </p>
          </div>
          <button type="button" class="button button-ghost button-icon" title="Close" aria-label="Close" onClick={() => props.onClose()}>
            <Icon name="close" />
          </button>
        </div>
        <div class="modal-body">
          <For each={head().paused}>{(t) => <p class="text-caption wt-queue-paused">{t}</p>}</For>
          <WorktreeQueueList rows={props.rows} onChanged={props.onChanged} review={props.review} onAnswerInChat={props.onClose} onDetailsOpened={props.onClose} />
          <LandAllConfirm state={landAll} />
        </div>
        {/* The queue's one line on the left, its link and Land All on the right; the head's ✕ closes. */}
        <Show when={head().intro || links().length || landAll.shown()}>
          <div class="modal-foot wt-queue-foot">
            <Show when={head().intro}>{(t) => <p class="text-caption wt-queue-intro">{t()}</p>}</Show>
            <Show when={links().length}>
              <div class="wt-queue-foot-links">
                <For each={links()}>
                  {(l) => (
                    <a class="wt-queue-foot-link text-caption" href={l.href} onClick={() => props.onClose()}>
                      {l.label}
                    </a>
                  )}
                </For>
              </div>
            </Show>
            <LandAllButton state={landAll} />
          </div>
        </Show>
      </div>
    </Portal>
  );
}
