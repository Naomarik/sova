// The look the project page's Sessions tab and the Agents board share: groups (their name and count beside a rounded
// card on a wide list, above it on a narrow one; Landed folded to one line, with its own pages), a row frame with its
// slots (main text, activity, branches, actions, facts, notes), the branch column in words, the facts line, and Land
// with its confirm. Presentational: each page brings its own rows, rules and reads; nothing here knows a project.
// The rules are in session-list.css, under the `psess` container: wrap the groups in an element of class `psess`.

import { createSignal, onCleanup, Show, type JSX } from "solid-js";
import type { ContextInfo } from "../../shared/protocol";
import { formatPercent } from "../lib/context";
import { ForKey } from "../lib/for-key";
import { relativeTime, shortDate } from "../lib/format";
import { land, refusal } from "../lib/merge-queue-client";
import type { RateCell } from "../lib/agents-board";
import { ageWords, branchLines, opensSummary, OLD_DAYS, startedWords, type BranchState } from "../lib/project-sessions";
import { announce, toast } from "../lib/ui-state";
import { BranchPopover } from "./BranchPopover";
import { ContextRing } from "./ContextRing";
import { createLandConfirm, LandConfirms } from "./WorktreesModal";
import { Icon } from "./ui";
import "./session-list.css";

const errText = (err: unknown) => (err instanceof Error ? err.message : String(err));
/** Landed rows shown at a time once the group is open. */
export const LANDED_PAGE = 50;

// ---- the page's state ------------------------------------------------------------------------------------------------

/**
 * What a list holds above its rows, so it comes through a refresh that rebuilds them or moves a row to another group:
 * which rows show all their branches, which branch's summary card is open, and whether Landed is open and how much of it.
 */
export function createSessionListState() {
  const [openBranches, setOpenBranches] = createSignal<ReadonlySet<string>>(new Set());
  const [landedOpen, setLandedOpen] = createSignal(false);
  const [landedShown, setLandedShown] = createSignal(LANDED_PAGE);
  // Which branch's summary is open (its session and branch). Only the user closes it (Escape, its ×, the name again, a
  // press outside); it also goes once nothing on the page shows that branch's name any more.
  const [summaryOpen, setSummaryOpen] = createSignal<string | null>(null);
  const summariesShown = new Map<string, number>();
  return {
    branchesOpen: (id: string) => openBranches().has(id),
    toggleBranches: (id: string) =>
      setOpenBranches((s) => {
        const n = new Set(s);
        if (!n.delete(id)) n.add(id);
        return n;
      }),
    landedOpen,
    setLandedOpen,
    landedShown,
    showMoreLanded: () => setLandedShown((n) => n + LANDED_PAGE),
    summaryOpen,
    setSummaryOpen,
    /** Called as a branch's summary button is drawn, under its owner: an open one whose button is rebuilt at once (the
        row moved to another group) stays open; one whose button is gone for good is closed. Its cleanup runs with the
        button's owner. */
    summaryDrawn(key: string) {
      summariesShown.set(key, (summariesShown.get(key) ?? 0) + 1);
      onCleanup(() => {
        const n = (summariesShown.get(key) ?? 1) - 1;
        if (n > 0) summariesShown.set(key, n);
        else summariesShown.delete(key);
        queueMicrotask(() => !summariesShown.has(key) && summaryOpen() === key && setSummaryOpen(null));
      });
    },
  };
}
export type SessionListState = ReturnType<typeof createSessionListState>;

// ---- groups ----------------------------------------------------------------------------------------------------------

/** A group: its name and count, then its card. `group` names it for the stylesheet (needs-you reads amber). */
export function SessionGroup(props: { group: string; name: string; count: string; children: JSX.Element }) {
  return (
    <section class="psess-group" data-group={props.group} aria-label={props.name}>
      <div class="psess-gside">
        <h3 class="psess-gname">{props.name}</h3>
        <span class="psess-gcount">{props.count}</span>
      </div>
      {props.children}
    </section>
  );
}

/** A group's card: one row per item, each built once by its key. */
export function SessionRows<T>(props: { items: readonly T[]; by: (t: T) => string; children: (t: () => T) => JSX.Element }) {
  return (
    <ul class="psess-list" role="list">
      <ForKey each={props.items} by={props.by}>
        {(t) => props.children(t)}
      </ForKey>
    </ul>
  );
}

/** Landed: folded to its latest in one line with Show Landed; open, its rows a page at a time. */
export function LandedGroup<T>(props: { state: SessionListState; count: string; fold: string; items: readonly T[]; by: (t: T) => string; children: (t: () => T) => JSX.Element }) {
  const st = () => props.state;
  return (
    <section class="psess-group" data-group="landed" aria-label="Landed">
      <div class="psess-gside">
        <button type="button" class="psess-twist" aria-expanded={st().landedOpen() ? "true" : "false"} onClick={() => st().setLandedOpen((o) => !o)}>
          <Icon name={st().landedOpen() ? "chevron-down" : "chevron-right"} small />
          <span class="psess-gname">Landed</span>
        </button>
        <span class="psess-gcount">{props.count}</span>
      </div>
      <div class="psess-gbody">
        <Show
          when={st().landedOpen()}
          fallback={
            <div class="psess-list psess-folded">
              <span>{props.fold}</span>
              <button type="button" class="button button-sm button-ghost" onClick={() => st().setLandedOpen(true)}>
                Show Landed
              </button>
            </div>
          }
        >
          <SessionRows items={props.items.slice(0, st().landedShown())} by={props.by}>
            {props.children}
          </SessionRows>
          <Show when={props.items.length > st().landedShown()}>
            <div class="psess-more-landed">
              <button type="button" class="button button-sm button-ghost" onClick={() => st().showMoreLanded()}>
                Show {Math.min(LANDED_PAGE, props.items.length - st().landedShown())} More
              </button>
            </div>
          </Show>
        </Show>
      </div>
    </section>
  );
}

// ---- a row -----------------------------------------------------------------------------------------------------------

/**
 * One session's row: its main text, its activity, its branches and its actions on one line from 720px of list (stacked
 * under it), then its facts line and any notes across its whole width. A `SessionTitle` link covers the whole row.
 */
export function SessionRow(props: {
  quiet?: boolean;
  ref?: (el: HTMLElement) => void;
  id?: string;
  class?: string;
  onClick?: (e: MouseEvent) => void;
  main: JSX.Element;
  activity: JSX.Element;
  /** The activity cell's title. */
  activityTitle?: string;
  branches: JSX.Element;
  actions?: JSX.Element;
  /** A `FactsLine`, or nothing. */
  facts?: JSX.Element;
  /** Under the row, its whole width: `RowNote`s, a Land confirm. */
  notes?: JSX.Element;
}) {
  return (
    <li
      class={props.class ? `psess-row ${props.class}` : "psess-row"}
      classList={{ "psess-row-quiet": !!props.quiet }}
      id={props.id}
      ref={(el) => props.ref?.(el)}
      onClick={(e) => props.onClick?.(e)}
    >
      <div class="psess-main">{props.main}</div>
      <div class="psess-age" title={props.activityTitle}>
        {props.activity}
      </div>
      <div class="psess-branches">{props.branches}</div>
      <div class="psess-acts">{props.actions}</div>
      {props.facts}
      {props.notes}
    </li>
  );
}

/** The row's title: a link that covers the whole row (one tab stop), or plain words where there is nothing to open. */
export function SessionTitle(props: { title: string; href?: string; hover?: string; onClick?: (e: MouseEvent) => void; children?: JSX.Element }) {
  return (
    <Show when={props.href} fallback={<span class="psess-title" title={props.hover ?? props.title}>{props.children ?? props.title}</span>}>
      {(href) => (
        <a class="psess-title psess-link" href={href()} title={props.hover ?? props.title} onClick={(e) => props.onClick?.(e)}>
          {props.children ?? props.title}
        </a>
      )}
    </Show>
  );
}

/** A line under the title: the summary (ink, one line; `none` in italics when empty), or a muted note (`by`). */
export function SessionLine(props: { text?: string | null; none?: string; kind?: "summary" | "by"; title?: string; class?: string }) {
  const cls = (base: string) => (props.class ? `${base} ${props.class}` : base);
  return (
    <Show when={props.text} fallback={<Show when={props.none}>{(n) => <span class={cls("psess-summary psess-summary-none")} title={props.title}>{n()}</span>}</Show>}>
      {(t) => (
        <span class={cls(props.kind === "by" ? "psess-by" : "psess-summary")} title={props.title}>
          {t()}
        </span>
      )}
    </Show>
  );
}

/** The no-activity mark (an open ring), as the list's lede and the activity cell draw it. */
export const QuietMark = () => <span class="psess-quiet-mark" aria-hidden="true" />;
/** The quiet row's activity title. */
export const QUIET_TITLE = `No activity for ${OLD_DAYS} days or more`;

/**
 * The activity cell: with `rate`, the live dot and its tokens a minute ("working" with no figure); else when it was last
 * active (a finished row: when it started), with the quiet ring. Under it, how old it is.
 */
export function SessionActivity(props: { rate: RateCell | null; quiet: boolean; landed: boolean; lastActive: number; createdAt: string; now: number }) {
  const date = (t: number) => shortDate(t, props.now);
  const started = () => startedWords(props.createdAt, props.now, date);
  return (
    <>
      <Show
        when={props.rate}
        fallback={
          <span class="psess-age-1">
            <Show when={props.quiet}>
              <QuietMark />
            </Show>
            <Show when={props.landed} fallback={<>active {relativeTime(props.lastActive, props.now)}</>}>
              {started().started}
            </Show>
          </span>
        }
      >
        {(r) => (
          <span class="psess-age-1 psess-rate" title={r().title}>
            <span class="live-dot" role="img" aria-label="Working" />
            <Show when={r().figure} fallback={<span>working</span>}>
              {(f) => (
                <>
                  <b class="text-num">{f().replace(/ tok\/min$/, "")}</b> <span class="psess-unit">tok/min</span>
                </>
              )}
            </Show>
          </span>
        )}
      </Show>
      {/* A finished row's first line already says when it started: its second is the age alone. */}
      <span class="psess-age-2">{props.landed ? started().age : ageWords(props.createdAt, props.now, date)}</span>
    </>
  );
}

// ---- the branch column -----------------------------------------------------------------------------------------------

/**
 * A row's branches in words: each branch's landing state over its name, up to 3, then "+N more" / "Show fewer"; "No
 * branch" when it has none. Where the chat that tracks a branch is known (`path`, and `tracked` says it holds that
 * branch), a ready branch's name is the button that opens its summary (BranchPopover).
 */
export function BranchLines(props: {
  state: SessionListState;
  /** The session's id: what the page's state keys this row by. */
  id: string;
  branches: readonly BranchState[];
  now: number;
  /** The chat's session file, and the folder it runs in. */
  path?: string;
  cwd?: string;
  tracked?: (branch: string) => boolean;
  /** Something in a summary card changed the queue (Land, Remove from Queue). */
  onChanged?: () => void;
}) {
  const st = () => props.state;
  const open = () => st().branchesOpen(props.id);
  const column = () => branchLines(props.branches, open());
  /** A branch's name. Ready to land, it leads with the READY chip's green dot; where its chat tracks the branch it is
      a button that opens the branch's summary. A summary that is open keeps its button whatever the branch becomes. */
  const BranchName = (np: { b: BranchState; of?: boolean }) => {
    const ready = () => np.b.stage === "ready";
    const key = () => `${props.id}\n${np.b.branch}`;
    const isOpen = () => st().summaryOpen() === key();
    const opens = () => !!props.path && opensSummary(np.b, { tracked: !!props.tracked?.(np.b.branch), open: isOpen() });
    // A component of its own: its body runs once, when the button is drawn, and reads nothing the <Show> around it
    // would then follow (a read of the row there would rebuild the button, and its open card, on every refresh).
    const Button = () => {
      st().summaryDrawn(key());
      return (
        <BranchPopover
          class={np.of ? "psess-of-open" : "psess-branch-open"}
          branch={np.b.branch}
          ready={ready()}
          open={isOpen()}
          onOpen={(o) => st().setSummaryOpen(o ? key() : st().summaryOpen() === key() ? null : st().summaryOpen())}
          sessionPath={props.path!}
          cwd={props.cwd}
          onChanged={() => props.onChanged?.()}
        />
      );
    };
    return (
      <Show
        when={opens()}
        fallback={
          <span class={`${np.of ? "psess-of" : "psess-branch"} text-mono`} classList={{ "psess-ready-name": ready() }} title={np.b.branch}>
            <Show when={ready()}>
              <span class="branch-pop-dot" aria-hidden="true" />
            </Show>
            {np.b.branch}
          </span>
        }
      >
        <Button />
      </Show>
    );
  };
  return (
    <Show when={props.branches.length} fallback={<span class="psess-nobranch">No branch</span>}>
      {/* Keyed by its branch: every refresh of the list makes each line a new object, and a line rebuilt for that
          would take its open summary with it. */}
      <ForKey each={column().lines} by={(l) => l.b.branch}>
        {(l) => (
          <Show when={l().said} fallback={<BranchName b={l().b} />}>
            <span class="psess-state" title={l().b.why ? `${l().b.word} · ${l().b.why}` : undefined}>
              <span class={`psess-word psess-tone-${l().b.tone} psess-stage-${l().b.stage}`}>
                {l().b.stage === "landed" && l().b.landedAt ? `Landed ${relativeTime(l().b.landedAt!, props.now)}` : l().b.word}
              </span>
              <Show when={props.branches.length > 1}>
                <BranchName b={l().b} of />
              </Show>
              <Show when={l().b.why}>{(w) => <span class="psess-why">{w()}</span>}</Show>
            </span>
            <Show when={props.branches.length === 1}>
              <BranchName b={l().b} />
            </Show>
          </Show>
        )}
      </ForKey>
      <Show when={props.branches.length > 3}>
        <button type="button" class="psess-more" aria-expanded={open() ? "true" : "false"} onClick={() => st().toggleBranches(props.id)}>
          {open() ? "Show fewer" : `+${column().more} more`}
        </button>
      </Show>
    </Show>
  );
}

// ---- the facts line --------------------------------------------------------------------------------------------------

/** The session's own facts, one quiet line under the row. Links and buttons in it sit above the row's link. */
export function FactsLine(props: { children: JSX.Element }) {
  return (
    <div class="psess-facts text-mono" aria-label="Session facts">
      {props.children}
    </div>
  );
}

/** One fact on the line. */
export function Fact(props: { title?: string; class?: string; children: JSX.Element }) {
  return (
    <span class={props.class ? `psess-fact ${props.class}` : "psess-fact"} title={props.title}>
      {props.children}
    </span>
  );
}

/** Context used as the sidebar row's ring: its fill, steps and hover sentence, no number on the line; a screen reader
    hears "Context N% used". Never without a window: the caller guarantees one, as the sidebar's does. */
export function ContextFact(props: { info: ContextInfo }) {
  return (
    <Fact>
      <ContextRing info={props.info} />
      <span class="visually-hidden">Context {formatPercent(props.info.tokens, props.info.window!)}% used</span>
    </Fact>
  );
}

/** A figure then its muted words: "3 open questions", "2/5 workers active". */
export function CountFact(props: { n: number | string; label: string; title?: string }) {
  return (
    <Fact title={props.title}>
      {props.n} <i class="psess-fl">{props.label}</i>
    </Fact>
  );
}

/** A note under the row, its whole width: a refusal, a question. */
export function RowNote(props: { class?: string; children: JSX.Element }) {
  return <div class={props.class ? `psess-note ${props.class}` : "psess-note"}>{props.children}</div>;
}

// ---- Land ------------------------------------------------------------------------------------------------------------

/**
 * A row's Land, driven by the branch's own facts (its folder and the commit the read saw), not by a project: a press asks
 * first with the Worktrees window's own confirm ("Land feat/x? … Not Yet / Land 2 Commits"), and only its confirm sends
 * the branch to its target's merge queue. Land is your approval; one press in a dense list is easy to make by accident.
 * `rowRef` goes on the row (the confirm gives focus back to Land), `Button` in its actions, `Notes` under it.
 */
export function createRowLand(o: {
  /** The branch Land is for: `rowLand` of the row's branches while the session isn't working, else undefined. */
  ready: () => BranchState | undefined;
  /** Its commits past its base, when known. */
  ahead?: (b: BranchState) => number | undefined;
  /** Its target, where the branch's own read names none. */
  target?: (b: BranchState) => string | undefined;
  /** The page does one thing at a time: Land waits while it is busy, and marks it busy while it runs. */
  busy?: () => boolean;
  onBusy?: (on: boolean) => void;
  /** Queued: the page reads its branches again. */
  onLanded?: (b: BranchState) => void;
  /** The page shows the row's errors itself (with its other actions'): a refusal goes there, not under the confirm. */
  onError?: (message: string) => void;
}) {
  const confirm = createLandConfirm();
  const [running, setRunning] = createSignal(false);
  const [error, setError] = createSignal<string | null>(null);
  const busy = () => running() || !!o.busy?.();
  const targetOf = (b: BranchState) => b.land?.target ?? o.target?.(b);
  const go = async (b: BranchState) => {
    if (busy() || !b.land) return;
    setRunning(true);
    o.onBusy?.(true);
    try {
      const no = refusal(await land(b.land.worktree, b.land.commit ? { commit: b.land.commit } : {}));
      if (no) throw new Error(no);
      setError(null);
      o.onLanded?.(b);
      const target = targetOf(b);
      const done = `Queued ${b.branch} to land${target ? ` on ${target}` : ""}.`;
      toast(done);
      announce(done);
    } catch (x) {
      if (o.onError) o.onError(errText(x));
      else setError(errText(x));
    } finally {
      setRunning(false);
      o.onBusy?.(false);
    }
  };
  return {
    rowRef: confirm.rowRef,
    /** Land, while one branch reads Ready to land and its confirm isn't open. */
    Button: () => (
      <Show when={!confirm.ask() && o.ready()}>
        {(b) => (
          <button
            type="button"
            class="button button-sm button-primary"
            data-land
            aria-label={`Land ${b().branch}`}
            aria-disabled={busy() ? "true" : undefined}
            onClick={() => !busy() && confirm.open("land")}
          >
            Land
          </button>
        )}
      </Show>
    ),
    /** The open confirm, then a refusal (unless the page shows it, `onError`). */
    Notes: () => (
      <>
        <Show when={confirm.ask() && o.ready()}>
          {(b) => (
            <RowNote>
              <LandConfirms
                confirm={confirm}
                branch={b().branch}
                ahead={o.ahead?.(b())}
                target={targetOf(b())}
                busy={busy()}
                onLand={() => {
                  // The confirm closes before this runs, which ends this Show: read the branch again.
                  const r = o.ready();
                  if (r) void go(r);
                }}
              />
            </RowNote>
          )}
        </Show>
        <Show when={error()}>{(e) => <p class="field-error psess-note">{e()}</p>}</Show>
      </>
    ),
  };
}
