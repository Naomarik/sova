// An archived chat's place for the composer (§chat.transcript/instant-open, "An archived chat"): the
// one line that says so and Unarchive, nothing else: no message box, attachments, model or mode. It
// mounts no composer, so nothing reads the chat's draft or setup while it is archived (a compressed
// chat's would be refused). Unarchive brings the composer back, the draft in it.

import { usePaneId, usePaneScope } from "../lib/pane-scope";
import { focusView } from "../lib/ui-state";
import { Icon } from "./ui";

/** The line the bar says, the same as every disabled action's reason on an archived chat. */
export const ARCHIVED_WORDS = "This session is archived. Unarchive it to send.";

export function ArchivedBar(props: { busy: boolean; onUnarchive: () => void }) {
  const paneId = usePaneId();
  const scope = usePaneScope();
  return (
    // .composer: the composer's own band (its border, padding and safe area), and Focus hides it as it hides the composer.
    <footer class="composer archived-bar" data-testid="archived-bar" inert={focusView() && scope.id === null ? true : undefined}>
      <div class="composer-inner archived-bar-inner">
        <p class="composer-notice archived-bar-note" id={paneId("composer-reason")}>
          <Icon name="archive" small />
          <span class="composer-notice-text">{ARCHIVED_WORDS}</span>
        </p>
        <button
          type="button"
          class="button button-primary"
          aria-disabled={props.busy ? "true" : undefined}
          aria-describedby={paneId("composer-reason")}
          onClick={() => !props.busy && props.onUnarchive()}
        >
          <Icon name="undo" small />
          <span class="button-label">Unarchive</span>
        </button>
      </div>
    </footer>
  );
}
