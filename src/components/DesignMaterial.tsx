import { createSignal, For, onMount, Show, type JSX } from "solid-js";
import type { DesignMaterial, DesignRun } from "../../shared/design";
import { characterSize, materialTitle } from "../lib/design-material";
import "./DesignCard.css";

/** A run's written material, on the Setup card: one read-only row per file, its name and its size, each opening the
    text as Sova took it. Taking a file off is the chat's change, so the card draws no control for it. */
export function DesignSetupMaterial(props: { run: Pick<DesignRun, "material"> }) {
  const files = () => props.run.material ?? [];
  const [open, setOpen] = createSignal<DesignMaterial | null>(null);
  return (
    <section class="design-setup-material" aria-label="Material for this run">
      <Show when={files().length > 0}>
        <h4 class="design-setup-label">{materialTitle(files().length)}</h4>
        <ul class="list design-material-list">
          <For each={files()}>
            {(file) => (
              <li>
                <button
                  type="button"
                  class="list-row list-row-interactive design-material-row"
                  aria-label={`Read ${file.name}, ${characterSize(file.chars)}`}
                  onClick={() => setOpen(file)}
                >
                  <span class="list-main">
                    <p class="list-title design-material-name" title={file.name}>
                      {file.name}
                    </p>
                    <p class="list-meta">{characterSize(file.chars)}</p>
                  </span>
                </button>
              </li>
            )}
          </For>
        </ul>
      </Show>
      <Show when={open()}>
        {(file) => (
          <DesignReadDialog
            title={file().name}
            sub={`Written file · ${characterSize(file().chars)}`}
            text={file().text}
            onClose={() => setOpen(null)}
          />
        )}
      </Show>
    </section>
  );
}

/**
 * A read-only look at something a run carries: a dialog on a desktop, a sheet on a phone, the request editor's own
 * chrome with nothing to set and nothing to save. Escape, a tap outside and Close all shut it.
 */
export function DesignReadDialog(props: {
  title: string;
  sub?: string;
  /** The text as it was taken; shown exactly, never reflowed into paragraphs. */
  text?: string;
  /** Anything else to show above the text: a picture, a description. */
  children?: JSX.Element;
  onClose(): void;
}) {
  let dialog!: HTMLDialogElement;
  let close!: HTMLButtonElement;
  onMount(() => {
    dialog.showModal();
    close.focus();
  });
  return (
    <dialog
      ref={dialog}
      class="design-request-dialog design-read-dialog"
      aria-label={props.title}
      onCancel={(e) => {
        e.preventDefault();
        props.onClose();
      }}
      onClick={(e) => e.target === dialog && props.onClose()}
      onClose={() => props.onClose()}
    >
      <div class="sheet-grip" aria-hidden="true" />
      <div class="modal-head design-read-head">
        <div class="design-read-titles">
          <h2 class="modal-title design-read-title" title={props.title}>
            {props.title}
          </h2>
          <Show when={props.sub}>
            <p class="text-caption text-muted design-read-sub">{props.sub}</p>
          </Show>
        </div>
      </div>
      <div class="modal-body design-read-body">
        {props.children}
        <Show when={props.text}>
          <div class="design-read-text">{props.text}</div>
        </Show>
      </div>
      <div class="modal-foot">
        <span class="modal-spacer" />
        <button ref={close} type="button" class="button" onClick={() => dialog.close()}>
          Close
        </button>
      </div>
    </dialog>
  );
}
