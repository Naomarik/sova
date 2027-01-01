/**
 * The Scratch head's Delete All… (§app.session-list/scratch): an alertdialog like Clean Up's confirm, focus on Cancel,
 * that names how many scratch sessions go and says there is no undo. The server deletes each by Delete's rule and
 * answers what it deleted and what it left, with why; the toast says both (lib/session-actions).
 */
import { createSignal, onMount, Show } from "solid-js";
import { Portal } from "solid-js/web";
import type { SessionSummary } from "../../shared/protocol";
import { deleteAllConfirm, scratchDeleteBlock } from "../lib/scratch";
import { deleteAllScratch } from "../lib/session-actions";
import { localRunning } from "../lib/ui-state";
import { trapFocus } from "./ui";

export function ScratchDeleteAll(props: { rows: readonly SessionSummary[] }) {
  const [open, setOpen] = createSignal(false);
  let trigger!: HTMLButtonElement;
  const close = () => {
    setOpen(false);
    trigger.focus();
  };
  return (
    <>
      <button
        ref={trigger}
        type="button"
        class="button button-sm button-ghost scratch-delete-all"
        aria-haspopup="dialog"
        onClick={(e) => {
          // In the region's <summary>: the press is this button's, never the region's twist.
          e.stopPropagation();
          e.preventDefault();
          setOpen(true);
        }}
        onKeyDown={(e) => e.stopPropagation()}
      >
        Delete All…
      </button>
      {/* Portalled: the list is a query container, which a fixed overlay inside it would only cover. */}
      <Show when={open()}>
        <Portal>
          <ScratchDeleteAllDialog rows={props.rows} onClose={close} />
        </Portal>
      </Show>
    </>
  );
}

function ScratchDeleteAllDialog(props: { rows: readonly SessionSummary[]; onClose(): void }) {
  const [pending, setPending] = createSignal(false);
  // Counted once, as it opens: a poll under the dialog doesn't change what it asked.
  const count = props.rows.length;
  const going = props.rows.filter((s) => scratchDeleteBlock({ ...s, busy: localRunning()[s.path] ?? s.busy }) === null);
  const working = count - going.length;
  const copy = deleteAllConfirm(count, working, going.filter((s) => s.groupId).length);
  let cancelButton!: HTMLButtonElement;
  onMount(() => cancelButton.focus());
  const cancel = () => !pending() && props.onClose();
  const confirm = async () => {
    if (pending()) return;
    setPending(true);
    await deleteAllScratch();
    props.onClose();
  };
  return (
    <>
      <div class="scrim" onClick={cancel} />
      <div
        class="modal"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="scratch-delete-all-title"
        aria-describedby="scratch-delete-all-body"
        ref={(el) => trapFocus(el)}
        onKeyDown={(e) => {
          if (e.key === "Escape") cancel();
        }}
      >
        <div class="modal-head">
          <h2 class="modal-title" id="scratch-delete-all-title">
            {copy.title}
          </h2>
        </div>
        <div class="modal-body" id="scratch-delete-all-body">
          <p class="message-text">{copy.body}</p>
          <Show when={copy.groups}>{(g) => <p class="message-text">{g()}</p>}</Show>
          <Show when={copy.stays}>{(s) => <p class="text-caption text-muted">{s()}</p>}</Show>
        </div>
        <div class="modal-foot">
          {/* Every one working: nothing would go now, so the button can't run. */}
          <button
            type="button"
            class="button button-destructive"
            aria-disabled={pending() || count - working === 0 ? "true" : undefined}
            title={count - working === 0 ? copy.stays ?? undefined : undefined}
            onClick={() => count - working > 0 && void confirm()}
          >
            {pending() ? "Deleting…" : copy.button}
          </button>
          <span class="modal-spacer" />
          <button ref={cancelButton} type="button" class="button button-ghost" aria-disabled={pending() ? "true" : undefined} onClick={cancel}>
            Cancel
          </button>
        </div>
      </div>
    </>
  );
}
