import { settingsPath } from "../../shared/settings-screen-names";
import { createUniqueId, For } from "solid-js";
import { Portal } from "solid-js/web";
import { KEYS, keyHint } from "../commands/keys";
import { editKey } from "../lib/keyboard-sets";
import { SHELL_KEYS } from "../lib/shell-mode";
import { trapFocus } from "./ui";
import "../command-palette.css";

/**
 * The message box's own keys: shell mode's ! and !!, then its two Esc rows. Esc in an empty
 * shell-mode box leaves shell mode first; only in a message box does Esc stop a running reply.
 */
const MESSAGE_BOX_KEYS: readonly { keys: string; does: string }[] = [
  ...SHELL_KEYS,
  { keys: "Esc", does: "In an empty ! or !! box: leaves shell mode for a message box." },
  { keys: "Esc", does: "In the composer while a reply runs: stops it." },
];

/**
 * The shortcut sheet (§app.command-palette/shortcut-sheet): every app-wide key in the one table
 * (commands/keys) with its effective chord (the active keyboard set's overrides; an unbound row is
 * left out), then the message box's own (shell mode's ! and !!, its Esc rows). Its foot's Edit Keys
 * opens Settings → Keyboard. Loaded on the first "?" (App's `lazy`).
 */
export default function ShortcutSheet(props: { onClose(): void }) {
  const uid = createUniqueId();
  return (
    <Portal>
      <div class="scrim" onClick={() => props.onClose()} />
      <div
        class="modal shortcut-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby={`shortcuts-title-${uid}`}
        ref={(el) => trapFocus(el)}
        onKeyDown={(e) => {
          if (e.key !== "Escape") return;
          e.preventDefault();
          e.stopPropagation();
          props.onClose();
        }}
      >
        <div class="sheet-grip" aria-hidden="true" />
        <div class="modal-head">
          <h2 class="modal-title" id={`shortcuts-title-${uid}`}>
            Keyboard Shortcuts
          </h2>
        </div>
        <div class="modal-body">
          <dl class="shortcut-list">
            <For each={[...KEYS.map((k) => ({ keys: keyHint(k.id), does: k.does })).filter((k) => k.keys), ...MESSAGE_BOX_KEYS]}>
              {(k) => (
                <div class="shortcut-row">
                  <dt>
                    <kbd class="palette-option-keys">{k.keys}</kbd>
                  </dt>
                  <dd>{k.does}</dd>
                </div>
              )}
            </For>
          </dl>
        </div>
        <div class="modal-foot">
          <button
            type="button"
            class="button button-ghost"
            title={`Change these keys in ${settingsPath("keyboard")}`}
            onClick={() => {
              props.onClose();
              editKey(); // Settings → Keyboard, no row recording
            }}
          >
            Edit Keys
          </button>
          <span class="modal-spacer" />
          <button type="button" class="button" title="Close this list (Esc)" onClick={() => props.onClose()}>
            Close
          </button>
        </div>
      </div>
    </Portal>
  );
}
