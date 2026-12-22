/**
 * The row that opens: folded, its label and what it holds now; open, an action on the same line and its content in the
 * same row. One child of a `.form-list`. The label is the button and its press area is the whole line, so the row is
 * named by its label and described by its summary (and by "Changed"). It keeps no state: the caller holds what is open.
 * Without `onToggle` it only reads: a label and a summary on the same lines, nothing to press.
 */
import { Show, type JSX } from "solid-js";
import { Icon } from "../ui";
import "./open-row.css";

export interface OpenRowProps {
  /** The row's element id; its parts are `<id>-value`, `<id>-body` and `<id>-changed`. */
  id: string;
  label: string;
  /** A line under the label, open or folded. */
  hint?: JSX.Element;
  /** What the row holds now, shown while it is folded. */
  summary: JSX.Element;
  open?: boolean;
  onToggle?(): void;
  /** Open, what stands at the end of its line beside the chevron: a button, or a word. */
  action?: JSX.Element;
  /** Something inside differs from what is saved. */
  changed?: boolean;
  /** Presses do nothing now (a save runs); the button keeps its focus. */
  busy?: boolean;
  /** Another element that describes the button (a page's reading line). */
  describedBy?: string;
  /** What it holds; built on opening. */
  children?: JSX.Element;
}

export function OpenRow(props: OpenRowProps): JSX.Element {
  const open = () => props.open === true && props.onToggle !== undefined;
  const describedBy = () =>
    [props.describedBy, props.changed && `${props.id}-changed`, !open() && `${props.id}-value`].filter(Boolean).join(" ") || undefined;
  return (
    <div class="open-row" classList={{ "is-open": open() }} id={props.id}>
      <div class="form-row open-row-head">
        <div class="form-row-text">
          <div class="cluster">
            <Show when={props.onToggle} fallback={<span class="form-row-label">{props.label}</span>}>
              <button
                type="button"
                class="form-row-label open-row-toggle"
                data-local="Open Row"
                aria-expanded={open()}
                aria-controls={open() ? `${props.id}-body` : undefined}
                aria-disabled={props.busy ? "true" : undefined}
                aria-describedby={describedBy()}
                onClick={() => {
                  if (!props.busy) props.onToggle!();
                }}
              >
                {props.label}
              </button>
            </Show>
            <Show when={props.changed}>
              <span class="chip row-changed" id={`${props.id}-changed`}>
                <i class="chip-dot" aria-hidden="true" />
                Changed
              </span>
            </Show>
          </div>
          <Show when={props.hint}>
            <span class="form-row-hint">{props.hint}</span>
          </Show>
        </div>
        <div class="form-row-control open-row-control">
          <Show
            when={open()}
            fallback={
              <div class="open-row-value" id={`${props.id}-value`}>
                {props.summary}
              </div>
            }
          >
            <div class="open-row-action">{props.action}</div>
          </Show>
          <Show when={props.onToggle}>
            <Icon name="chevron-right" small class="open-row-chevron" />
          </Show>
        </div>
      </div>
      <Show when={open()}>
        <div class="open-row-body" id={`${props.id}-body`}>
          {props.children}
        </div>
      </Show>
    </div>
  );
}
