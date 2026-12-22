/**
 * Settings kit: the status panel. One bordered block for a standing fact with something to do about it (General's
 * Updates, Server and Chats folder): its state in one line with a quieter line under it, its actions at the end of
 * that line, then what follows from it (progress, a warning, a note), then a foot for the plain facts.
 *
 * Its actions are the kit's own ButtonRows and buttons. A confirm or an error one of them opens takes the panel's full
 * width under the line, so no button moves when it opens. Own module: only screens that draw one carry it.
 */
import { Show, type JSX } from "solid-js";
import type { IconName } from "../../lib/icon-names";
import { Icon } from "../ui";
import "./status-panel.css";

export type StatusTone = "quiet" | "accent" | "success" | "warn" | "error";

export interface StatusPanelProps {
  /** The state's shape; its words are always in `title`, so it is hidden from readers. */
  icon: IconName;
  tone?: StatusTone;
  title: JSX.Element;
  /** The quieter line under the title. */
  meta?: JSX.Element;
  /** The state line's own mark (`data-item`). */
  mark?: string;
  /** Says a change of the title or meta politely. */
  live?: boolean;
  /** The main button first. Up to two stand at the line's end; with three, all go under the words. */
  actions?: JSX.Element;
  /** What follows from the state; an empty body takes no room. */
  children?: JSX.Element;
  /** Plain facts, under a hairline. */
  foot?: JSX.Element;
}

export function StatusPanel(props: StatusPanelProps): JSX.Element {
  return (
    <div class="status-panel">
      <div class="status-panel-head">
        <div class="status-panel-main">
          <Icon name={props.icon} class={`status-panel-icon${props.tone && props.tone !== "quiet" ? ` status-panel-${props.tone}` : ""}`} />
          <div class="status-panel-text" data-item={props.mark} aria-live={props.live ? "polite" : undefined}>
            <p class="status-panel-title">{props.title}</p>
            <Show when={props.meta}>
              <p class="status-panel-meta">{props.meta}</p>
            </Show>
          </div>
        </div>
        <div class="status-panel-actions">{props.actions}</div>
      </div>
      <div class="status-panel-body">{props.children}</div>
      <Show when={props.foot}>
        <div class="status-panel-foot">{props.foot}</div>
      </Show>
    </div>
  );
}
