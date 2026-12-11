import { createMemo, createSignal, onCleanup, Show } from "solid-js";
import { keyChatPath } from "../commands/app-keys";
import { controlWords, queueRow, rowsSummary } from "../lib/merge-queue";
import { bindKey, withKey } from "../commands/keys";
import { openWorktreesWindow } from "../lib/worktree-looks";
import { Icon } from "./ui";
import { WorktreesModal, type QueueWorktree } from "./WorktreesModal";

/**
 * The composer status row's worktrees control, just left of "N inputs": a branch icon, a dot when
 * something is ready, needs a fix or waits for you, and the one most useful fact ("2 ready"). When every
 * branch has landed, the green double check in place of the branch icon and "N landed". It opens the
 * Worktrees modal. Hidden while the chat tracks none.
 */
export function WorktreesControl(props: { rows: QueueWorktree[]; title: string; class?: string; onChanged?(): void; sessionPath?: string; cwd?: string }) {
  const [open, setOpen] = createSignal(false);
  // Dropped worktrees are left out of the control and its modal (the pane still lists them).
  const shown = createMemo(() => props.rows.filter((w) => w.status !== "dropped"));
  const rows = createMemo(() => shown().map((w) => queueRow(w)));
  const words = createMemo(() => controlWords(rows()));
  const summary = () => rowsSummary(rows());
  // Alt+W: the modal of the chat the keys act on (commands/app-keys), when this control is that chat's.
  onCleanup(
    bindKey("chat.worktrees", () => {
      if (!props.sessionPath || props.sessionPath !== keyChatPath() || !words()) return false;
      openWorktreesWindow(setOpen, props.onChanged);
      return true;
    }),
  );
  /** Its name: its words, then the breakdown when it says more ("11 landed (8 landed · 3 merged)"). */
  const said = (text: string) => (summary() === text ? text : `${text} (${summary()})`);
  return (
    <Show when={words()}>
      {(c) => (
        <>
          <button
            type="button"
            class={`run-status-link run-status-worktrees${props.class ? ` ${props.class}` : ""}`}
            aria-haspopup="dialog"
            aria-expanded={open() ? "true" : "false"}
            aria-label={`Worktrees: ${c().landed ? said(c().text) : summary()}`}
            title={withKey(`This chat's worktrees: ${c().landed ? said(c().text) : summary()}`, "chat.worktrees")}
            onClick={() => openWorktreesWindow(setOpen, props.onChanged)}
          >
            <Show when={c().landed} fallback={<Icon name="branch" small />}>
              <Icon name="check-double" small class="wt-landed-mark" />
            </Show>
            <Show when={c().dot}>{(d) => <span class={`wt-dot wt-dot-${d()}`} aria-hidden="true" />}</Show>
            {/* Narrow, the count alone; the words stay in its name. */}
            <span class="text-num run-status-wide">{c().text}</span>
            <span class="text-num run-status-narrow" aria-hidden="true">
              {c().n}
            </span>
          </button>
          <Show when={open()}>
            <WorktreesModal
              title={props.title}
              rows={shown()}
              onClose={() => setOpen(false)}
              onChanged={props.onChanged}
              review={props.sessionPath ? { sessionPath: props.sessionPath, cwd: props.cwd } : undefined}
            />
          </Show>
        </>
      )}
    </Show>
  );
}
