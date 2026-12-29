import { createResource, createSignal, onCleanup, Show } from "solid-js";
import { Portal } from "solid-js/web";
import { fetchSessionInsight } from "../lib/api";
import { placeHelpCard } from "../lib/help-popover";
import { Icon, Placeholder, trapFocus } from "./ui";
import { WorktreeQueueRow, type QueueWorktree } from "./WorktreesModal";
import "./branch-popover.css";
import { pollEvery } from "../lib/request-gate";

const errText = (err: unknown) => (err instanceof Error ? err.message : String(err));
/** While the card is open it reads its branch again this often: a Land moves it to In line, then Checking. */
const REREAD_MS = 5000;
/** And this often while its summary is being written, and for a while after something on the row changed it. */
const REREAD_FAST_MS = 1500;
const FAST_FOR_MS = 20_000;
let seq = 0;

/**
 * A ready branch's name on the project page's Sessions tab: a button that opens that branch's own row from its chat's
 * Worktrees window (WorktreeQueueRow: the chip, its commits, lines and age, what the branch does, Review Changes, and
 * Land with its confirm) in a card beside the name. The row is read from the chat's own worktrees when the card opens,
 * so the card and the chat's window always agree.
 *
 * The card is a non-modal dialog under the name (above it when only that side has room), a bottom sheet at folded
 * width. It is not in the top layer: the changes viewer its Review Changes opens is a modal of the page's, and covers
 * it. It closes on Escape, its ×, the name again, or a press outside it, and gives focus back to the name. Nothing
 * pressed inside it closes it: whether it is open is the caller's to hold (`open`, `onOpen`), so it stays open through
 * a re-render of the row around it and through whatever its own buttons do to the branch (Land, Try Again).
 */
export function BranchPopover(props: {
  branch: string;
  /** The card is open. Held by the caller, outside anything a refresh of the list rebuilds. */
  open: boolean;
  onOpen(open: boolean): void;
  /** The branch reads Ready to land now: the name leads with the green dot. An open card's branch may have moved on. */
  ready: boolean;
  /** The chat that tracks the branch: its session file, and the folder it runs in (Review Changes reads there). */
  sessionPath: string;
  cwd?: string;
  /** More classes on the name's button. */
  class?: string;
  /** Something on the row changed the queue (Land, Remove from Queue): the page reads its branches again. */
  onChanged?(): void;
}) {
  const id = `branch-pop-${++seq}`;
  let button!: HTMLButtonElement;
  const open = () => props.open;
  const setOpen = (o: boolean) => props.onOpen(o);
  /** Until when the card reads fast: something on its row just changed the branch. */
  const [fastUntil, setFastUntil] = createSignal(0);
  const [rows, { refetch }] = createResource(
    () => (open() ? props.sessionPath : null),
    // A failed read is an answer, not a throw: the card says so and offers Retry.
    (path) =>
      fetchSessionInsight(path).then(
        (i): { list: QueueWorktree[] } | { error: string } => ({ list: (i.worktrees ?? []) as QueueWorktree[] }),
        (x) => ({ error: errText(x) }),
      ),
  );
  const read = () => rows.latest;
  const failed = () => {
    const r = read();
    return r && "error" in r ? r.error : null;
  };
  /** The branch's row; null once its chat no longer tracks it; undefined until it is read. */
  const tree = (): QueueWorktree | null | undefined => {
    const r = read();
    return r && "list" in r ? (r.list.find((w) => w.branch === props.branch && w.status !== "dropped") ?? null) : undefined;
  };
  const close = (refocus: boolean) => {
    if (!open()) return;
    setOpen(false);
    if (refocus) queueMicrotask(() => button.isConnected && button.focus());
  };
  const changed = () => {
    setFastUntil(Date.now() + FAST_FOR_MS);
    void refetch();
    props.onChanged?.();
  };

  /** The open card: placed against the name, kept in the window, and re-read while it shows. */
  const Card = () => {
    let card!: HTMLDivElement;
    const place = () => {
      if (!card.isConnected) return;
      const at = placeHelpCard(button.getBoundingClientRect(), card.getBoundingClientRect(), { width: innerWidth, height: innerHeight });
      card.style.setProperty("--branch-pop-top", `${at.top}px`);
      card.style.setProperty("--branch-pop-left", `${at.left}px`);
    };
    // What is layered over the card is not "outside" it: the changes viewer and any modal (the page's scrim), a menu
    // or sheet in the top layer.
    const above = (t: Element) => !!t.closest(".modal, .scrim:not(.branch-pop-scrim), :popover-open");
    const onPointerDown = (e: PointerEvent) => {
      const t = e.target as Element | null;
      if (!t || card.contains(t) || button.contains(t) || above(t)) return;
      close(false);
    };
    // Escape, heard on the card itself (focus stays inside it, below): no page-wide key listener. A menu or the
    // changes viewer above the card takes the key first; the row's own confirm stops it itself.
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || document.querySelector(":popover-open, .changes-dialog")) return;
      e.preventDefault();
      e.stopPropagation();
      close(true);
    };
    // A control that goes away under the focus (a button turning busy) would drop focus to the page, where Escape no
    // longer reaches the card: the card takes it back.
    const onFocusOut = (e: FocusEvent) => {
      if (e.relatedTarget) return;
      queueMicrotask(() => card.isConnected && (!document.activeElement || document.activeElement === document.body) && card.focus());
    };
    const grown = new ResizeObserver(place);
    let lastRead = Date.now();
    const reread = pollEvery(() => {
      const fast = tree()?.mergeSummary?.state === "writing" || Date.now() < fastUntil();
      if (rows.loading || Date.now() - lastRead < (fast ? REREAD_FAST_MS : REREAD_MS) - 50) return;
      lastRead = Date.now();
      return refetch();
    }, REREAD_FAST_MS);
    addEventListener("pointerdown", onPointerDown, true);
    addEventListener("resize", place);
    addEventListener("scroll", place, true);
    onCleanup(() => {
      grown.disconnect();
      reread();
      removeEventListener("pointerdown", onPointerDown, true);
      removeEventListener("resize", place);
      removeEventListener("scroll", place, true);
    });
    return (
      <Portal>
        <div class="scrim branch-pop-scrim" onClick={() => close(false)} />
        <div
          class="branch-pop"
          id={id}
          role="dialog"
          aria-labelledby={`${id}-title`}
          tabindex="-1"
          on:keydown={onKey}
          on:focusout={onFocusOut}
          ref={(el) => {
            card = el;
            // Focus starts on the card itself (its name is read), not on its ×; Tab then walks its controls.
            queueMicrotask(() => el.isConnected && el.focus());
            trapFocus(el);
            grown.observe(el);
            queueMicrotask(place);
          }}
        >
          <div class="sheet-grip" aria-hidden="true" />
          <div class="branch-pop-head">
            <h4 class="branch-pop-title" id={`${id}-title`}>
              Worktree
            </h4>
            <button type="button" class="button button-icon button-ghost" title="Close" aria-label="Close" onClick={() => close(true)}>
              <Icon name="close" small />
            </button>
          </div>
          <div class="branch-pop-body">
            <Show
              when={tree()}
              fallback={
                <Show
                  when={tree() === null}
                  fallback={
                    <Show when={failed()} fallback={<Placeholder lines={3} label={`Reading ${props.branch}`} />}>
                      <p class="field-error">
                        Couldn't read this branch. {failed()}{" "}
                        <button type="button" class="button button-sm" onClick={() => void refetch()}>
                          Retry
                        </button>
                      </p>
                    </Show>
                  }
                >
                  <p class="text-caption text-muted branch-pop-gone">Its chat no longer tracks {props.branch}. Open the chat to see where it went.</p>
                </Show>
              }
            >
              {(w) => (
                <ul class="list wt-queue-list branch-pop-list">
                  <WorktreeQueueRow worktree={w()} onChanged={changed} review={{ sessionPath: props.sessionPath, cwd: props.cwd }} onAnswerInChat={() => close(false)} onDetailsOpened={() => close(false)} />
                </ul>
              )}
            </Show>
          </div>
        </div>
      </Portal>
    );
  };

  return (
    <>
      <button
        ref={button}
        type="button"
        class={`branch-pop-open text-mono${props.class ? ` ${props.class}` : ""}`}
        aria-haspopup="dialog"
        aria-expanded={open() ? "true" : "false"}
        aria-controls={open() ? id : undefined}
        aria-label={props.ready ? `${props.branch}: ready to land. Show its summary` : `${props.branch}. Show its summary`}
        title={props.branch}
        onClick={() => (open() ? close(false) : setOpen(true))}
      >
        <Show when={props.ready}>
          <span class="branch-pop-dot" aria-hidden="true" />
        </Show>
        <span class="branch-pop-name">{props.branch}</span>
        <Icon name="chevron-down" small />
      </button>
      <Show when={open()}>
        <Card />
      </Show>
    </>
  );
}
