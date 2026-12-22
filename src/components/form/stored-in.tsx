/**
 * Settings kit: a screen's "Stored in <path>" line, the last thing on its page or section. One quiet caption line, the
 * path in it and Copy Path right after its last word, also when a long path wraps. Every
 * screen that names its file draws it here, so the line looks and sits the same on all of them.
 */
import { Show, type JSX } from "solid-js";
import { copyText } from "../../lib/ui-state";
import { CopyButton } from "../ui";
import "./stored-in.css";

export function StoredIn(props: {
  /** The page's screen: the line's mark is `frame:<screen>#stored-in`. */
  screen: string;
  /** The file, home shortened; "…" while it isn't read: then the line isn't drawn. */
  path: string;
  /** The rest of the sentence, straight after the path. Default: a full stop. */
  after?: string;
  /** Whether Copy Path is offered now: not while the form reads, failed to read, or saves. */
  canCopy: boolean;
  /** Copies the path and says so. Default: the clipboard and "Copied the path." */
  onCopy?(text: string): Promise<boolean>;
}): JSX.Element {
  return (
    <Show when={props.path !== "…"}>
      <p class="stored-in" data-item={`frame:${props.screen}#stored-in`}>
        <span>
          Stored in <code>{props.path}</code>
          {props.after ?? "."}
        </span>{" "}
        <Show when={props.canCopy}>
          <CopyButton label="Copy Path" text={() => props.path} onCopy={(t) => (props.onCopy ? props.onCopy(t) : copyText(t, "Copied the path."))} />
        </Show>
      </p>
    </Show>
  );
}
