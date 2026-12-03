import { type JSX, Show } from "solid-js";
import type { NeedsRow } from "../lib/needs-you-row";
import { Icon } from "./ui";

/**
 * One Needs you row (§app.session-list/needs-you): one slim line, what first (the chat's or item's title, cut short with
 * an ellipsis) and where at its end, muted. No chip: the kind is said only to a screen reader, after the line's words,
 * and kept on `data-kind-word`, a proposal's state (Running, Ready, Blocked…) included. The link is stretched over the whole row, so the row is its target; why is its hover
 * text, and no word says what it opens. What acts is a real button, a sibling of the link and above it, its own tab stop:
 * Dismiss on a chat's row (`onDismiss`, §app.session-list/needs-you-dismiss), and `children` (Merge Branch, Cancel) on a
 * line of their own under the title.
 */
export function NeedsYouRowView(props: { row: NeedsRow; label?: string; current?: boolean; onDismiss?: (button: HTMLButtonElement) => void; children?: JSX.Element }) {
  const r = () => props.row;
  return (
    <li class="ny-row" classList={{ "ny-row-current": props.current, "ny-row-dismissable": !!props.onDismiss }} data-kind-word={r().chip.word}>
      <a class="ny-link" href={r().href} title={r().tip} aria-current={props.current ? "page" : undefined}>
        <span class="ny-title" classList={{ "ny-title-muted": r().titleMuted }}>
          {r().title}
        </span>
        <span class="ny-name" title={r().place ?? undefined}>
          {props.label ?? r().name}
        </span>
        <span class="visually-hidden">, {r().chip.word}</span>
      </a>
      <Show when={props.onDismiss}>
        <button
          class="button button-icon button-ghost ny-dismiss"
          type="button"
          aria-label={`Dismiss ${r().title}`}
          title="Dismiss"
          onClick={(e) => props.onDismiss!(e.currentTarget)}
        >
          <Icon name="close" small />
        </button>
      </Show>
      <div class="ny-acts">{props.children}</div>
    </li>
  );
}
