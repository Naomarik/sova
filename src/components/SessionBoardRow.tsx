/**
 * One session's row, the same on the Agents board and a project's Sessions tab: its glyph and title (the row's link),
 * why it needs you or its summary, the third line; its activity (tokens a minute, else when it was last active), age
 * and spend; its branches in words, with Land on the one that reads Ready to land; Session details and the ⋯ menu; then
 * no facts line (workers and teams are in Session details). A page brings what is its own through `page`: the project page its third
 * line, its branches' queue reading, its Land, its ⋯ items and their notes. On the board, another host's session names
 * its host before the project and has no spend, no tokens a minute, no Land and no branch summary: those are this host's.
 */
import { createMemo, type JSX, Show, useContext } from "solid-js";
import type { WorktreeStatus } from "../../shared/protocol";
import {
  type BoardGroupKey,
  type BoardRow,
  rateCell,
  type RowRate,
  rowStateWord,
  sameRateCell,
  spendLine,
} from "../lib/agents-board";
import { archiveBlockReason } from "../lib/archive-block";
import { DELETE_LABEL, scratchDeleteBlock } from "../lib/scratch";
import { hostOf, sessionHrefOn } from "../lib/mesh";
import { isFinished, isQuiet, rowLand } from "../lib/project-sessions";
import { rowContext } from "../lib/row-context";
import { renameSession } from "../lib/session-actions";
import { quoted } from "../lib/session-groups";
import type { SessionRowActions } from "../lib/session-row-actions";
import { showSummaries } from "../lib/summary-line";
import { summaryLineOf, summaryTitleOf } from "../lib/summary-row";
import { localRunning } from "../lib/ui-state";
import type { ActionMenuApi } from "./ActionMenu";
import { BranchLines, createRowLand, QUIET_TITLE, SessionActivity, SessionLine, SessionRow, type SessionListState, SessionTitle, TitleLine } from "./SessionList";
import { HostMark, hostClause } from "./HostMark";
import { paneLabelsTitle, RowLabels, rowLabelItems } from "./ShownLabels";
import { LabelShowContext } from "../lib/label-show-page";
import { RowMenu } from "./SessionRowMenu";
import { TitleField } from "./TitleField";
import { Icon } from "./ui";
import { RowGlyph } from "./WaitingGlyph";

/** What a row needs from its page: the shell's gestures, and the page's own state and reads. */
export interface BoardRowCtx extends SessionRowActions {
  now: number;
  renaming(path: string): boolean;
  setRenaming(path: string | null): void;
  /** USD the session and its workers have spent (the usage ledger), when above zero; null before the answer. */
  spendOf(sessionId: string): number | null;
  /** Its tokens a minute (§app.insights/session-token-rate), by session id; none when idle. */
  rateOf(sessionId: string): RowRate | undefined;
  /** The server sends per-session tokens at all (an older one doesn't). */
  tokensReported: boolean;
  /** The list's own state: open branch lists, the open branch summary, Landed open. */
  list: SessionListState;
  /** The worktrees poll's reading of a session's trees (each branch's commits ahead, for Land's confirm). */
  treesOf?(path: string): WorktreeStatus[] | undefined;
}

/** What only a project's Sessions tab brings to a row. */
export interface ProjectRowParts {
  /** The third line, in place of where the session belongs (the project's own name left out). */
  by: JSX.Element;
  /** What a screen reader hears after the title: the page's own group, in its words. */
  stateWord: string;
  /** The page lists it under Needs you: the reason replaces the summary only then. */
  needsYou: boolean;
  /** The page's view of a turn in flight (the overseer's record, the list's). */
  working: boolean;
  /** Land's commits ahead, target and the page's one-thing-at-a-time. */
  land: Omit<Parameters<typeof createRowLand>[0], "ready">;
  /** The project's own ⋯ items, after the shared ones; none when the row has none. */
  menu?: (menu: ActionMenuApi) => JSX.Element;
  /** Its notes under the row: errors, the Remove Worktree question. */
  notes: JSX.Element;
  /** Something in a branch's summary changed the queue. */
  onBranchesChanged(): void;
}

/** A turn in flight as this tab knows it, newer than the list (the sidebar's rule). */
export const busyOf = (s: BoardRow["session"]) => !s.live && !!(localRunning()[s.path] ?? s.busy);

/** The board's third line, given whether the row shows an extension's labels (agents-board `whereLine`). */
export type WhereLineOf = (labels: boolean) => string;

export function SessionBoardRow(props: { row: BoardRow; ctx: BoardRowCtx; group: BoardGroupKey; page?: ProjectRowParts; whereLine?: WhereLineOf }) {
  const r = () => props.row;
  const s = () => r().session;
  const now = () => props.ctx.now;
  const detailsOpen = () => props.ctx.detailsPath === s().path;
  /** The host it lives on, when that is another one (the board's rows only: a project page brings its own). */
  const host = createMemo(() => (props.page ? null : hostOf(s().path)));
  /** Archive/Unarchive: only for what you started in Sova, or already archived; the reason when it can't. */
  const archive = () => {
    const x = s();
    // A scratch session is never archived: Delete in Archive's place, disabled with the server's words while it works.
    if (x.scratch) return { label: DELETE_LABEL, blocked: scratchDeleteBlock({ ...x, busy: busyOf(x) }) };
    if (!x.archived && x.origin !== "web") return null;
    const reason = archiveBlockReason({ ...x, busy: busyOf(x) });
    return { label: x.archived ? "Unarchive" : "Archive", blocked: reason ? `Can't archive: ${reason}.` : null };
  };
  const saveTitle = async (title: string | null) => {
    props.ctx.setRenaming(null);
    if (await renameSession(s(), title)) props.ctx.onRefresh(s().path);
  };
  /** Its tokens a minute: redrawn only when the words change. */
  const rate = createMemo(() => rateCell(s(), props.ctx.rateOf(s().id), { reported: props.ctx.tokensReported, remote: hostOf(s().path) !== null }), undefined, {
    equals: sameRateCell,
  });
  const working = () => props.page?.working ?? r().state === "working";
  /** Finished: every branch landed, removed or already in its target (the Landed group). */
  const landed = createMemo(() => isFinished(r().branches.map((b) => b.stage)));
  // The ring means idle and worth a look: a working or finished session never carries it.
  const quiet = () => !working() && !landed() && isQuiet(r().lastActive, now());
  /** The activity cell's title: the quiet words, and why no figure shows (no output lately, another host, a terminal pi). */
  const activityTitle = () => [quiet() ? QUIET_TITLE : "", rate().figure ? "" : rate().title, `Last active ${s().lastActiveAt}`].filter(Boolean).join("\n");
  // Land, driven by the branch's own facts, with its confirm; never while the session works. Its commits past its base
  // come from the worktrees poll on the board, from the branch read on the project page. Never on another host's row:
  // Land names a folder on disk, and this host's queue would act on its own folder of that name.
  const land = createRowLand({
    ready: () => (working() || host() ? undefined : rowLand(r().branches)),
    ...(props.page?.land ?? {
      ahead: (b) => props.ctx.treesOf?.(s().path)?.find((t) => t.exists && t.branch === b.branch)?.ahead,
      onLanded: () => props.ctx.onRefresh(),
    }),
  });
  /** The activity cell's third line: what the session and its workers have spent, "$0.29 spent". */
  const spent = () => (host() ? null : spendLine(props.ctx.spendOf(s().id)));
  /** Why it needs you: in place of the summary, where the page lists it under Needs you. */
  const why = () => ((props.page ? props.page.needsYou : r().state === "needs-you") ? r().reason : null);
  /** The labels its extensions ask Sova to show, any host's row (lib/label-show). */
  const shownLabels = rowLabelItems(useContext(LabelShowContext), s);
  /** The row shows a labels line: then Sova's own "No project" and "No branch" stay off it, decided from the very items
      the line draws, so they go the moment the labels arrive and come back when they go. */
  const labelled = () => shownLabels().length > 0;
  const where = () => props.whereLine?.(labelled()) ?? "";
  /** The title link covers the row, so its hover carries the labels' names and whose they are too. */
  const titleHover = () => {
    const base = s().originalTitle ? `${s().title}\nOriginally ${quoted(s().originalTitle!)}` : s().title;
    const labels = paneLabelsTitle(shownLabels());
    return labels ? `${base}\n${labels}` : base;
  };

  return (
    <SessionRow
      class="board-row"
      id={`board-row-${s().id}`}
      quiet={quiet()}
      ref={land.rowRef}
      main={
        <>
          <TitleLine lead={<RowGlyph context={landed() ? null : rowContext(s())} questions={landed() ? 0 : (s().align?.openQuestions ?? 0)} />}>
            <Show
              when={props.ctx.renaming(s().path)}
              fallback={
                <SessionTitle title={s().title} href={sessionHrefOn(hostOf(s().path), s().path)} hover={titleHover()}>
                  {s().title}
                  {/* The group's name shows the state; this says it to a screen reader. */}
                  <span class="visually-hidden">, {props.page ? props.page.stateWord : rowStateWord(r(), props.group)}</span>
                  <Show when={host()}>{(h) => <span class="visually-hidden">{hostClause(h())}</span>}</Show>
                </SessionTitle>
              }
            >
              <div class="board-rename">
                <TitleField
                  initial={s().title}
                  label={`Rename ${quoted(s().title)}`}
                  describedBy={`board-rename-hint-${s().id}`}
                  blurSaves
                  onDone={(t) => void saveTitle(t)}
                  onCancel={() => props.ctx.setRenaming(null)}
                />
                <p class="text-caption text-muted" id={`board-rename-hint-${s().id}`}>
                  Kept in Sova only. Empty restores {quoted(s().originalTitle ?? s().title)}.
                </p>
              </div>
            </Show>
          </TitleLine>
          {/* A session that needs you says why, in place of its summary. */}
          <Show
            when={why()}
            fallback={
              <Show when={showSummaries()}>
                <SessionLine text={summaryLineOf(s())} none="No summary yet" title={summaryTitleOf(s()) || undefined} />
              </Show>
            }
          >
            {(w) => <SessionLine text={w()} title={w()} class="board-reason" />}
          </Show>
          <Show
            when={props.page}
            fallback={
              <Show when={host()} fallback={<SessionLine kind="by" text={where()} title={s().cwd} class="board-where" />}>
                {/* Another host's session: its host first, drawn as the session list draws it, then where it belongs. */}
                {(h) => (
                  <span class="psess-by board-where board-where-host">
                    <HostMark host={h()} />
                    <span class="board-where-text" title={s().cwd}>
                      {where()}
                    </span>
                  </span>
                )}
              </Show>
            }
          >
            {(p) => p().by}
          </Show>
          {/* The labels extensions show on sessions (lib/label-show), as in the sessions pane; none, no line. */}
          <RowLabels items={shownLabels()} />
        </>
      }
      activity={
        <>
          <SessionActivity rate={rate().figure ? rate() : null} quiet={quiet()} landed={landed()} lastActive={r().lastActive} createdAt={s().createdAt} now={now()} />
          <Show when={spent()}>
            {(t) => (
              <span class="board-spend" title={`${t()}: this session and its workers at any depth, at API prices`}>
                {t()}
              </span>
            )}
          </Show>
        </>
      }
      activityTitle={activityTitle()}
      branches={
        <BranchLines
          state={props.ctx.list}
          id={s().id}
          branches={r().branches}
          now={now()}
          path={s().path}
          cwd={s().cwd}
          tracked={(b) => !host() && !!s().branches?.some((x) => x.branch === b && x.exists)}
          quietEmpty={labelled()}
          onChanged={() => (props.page ? props.page.onBranchesChanged() : props.ctx.onRefresh(s().path))}
        />
      }
      actions={
        <>
          {land.Button()}
          <button
            type="button"
            class="button button-icon button-ghost board-act-details"
            aria-label={`Session details of ${quoted(s().title)}`}
            aria-controls="session-pane"
            aria-expanded={detailsOpen() ? "true" : "false"}
            title="Session details"
            onClick={() => props.ctx.onOpenDetails(s().path)}
          >
            <Icon name="info" />
          </button>
          <RowMenu row={r()} ctx={props.ctx} archive={archive()} extra={props.page?.menu} />
        </>
      }
      notes={
        <>
          {land.Notes()}
          {props.page?.notes}
        </>
      }
    />
  );
}
