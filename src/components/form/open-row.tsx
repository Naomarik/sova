/**
 * The row that opens: folded, its label and what it holds now; open, an action on the same line and its content in the
 * same row. One child of a `.form-list`. The label is the button and its press area is the whole line, so the row is
 * named by its label and described by its chips, "Changed" and its summary. It keeps no state: the caller holds what is
 * open. Without `onToggle` it only reads: a label and a summary on the same lines, nothing to press.
 *
 * A row for a thing that has a state (a login, a server, a sender) has no summary: its chips follow its name (`tag`),
 * its facts are its `hint`, and `end` holds the controls that stay in reach, open or folded.
 */
import { Show, type JSX } from "solid-js";
import { Icon } from "../ui";

export interface OpenRowProps {
  /** The row's element id; its parts are `<id>-tag`, `<id>-value`, `<id>-body` and `<id>-changed`. */
  id: string;
  /** Its words; drawn once, so they may carry a place to break. */
  label: JSX.Element;
  /** The button's spoken name, starting with the label, where another row on the page has the same one. */
  name?: string;
  /** One or more chips right after the label, open or folded: what the thing is ("Default") and its state. */
  tag?: JSX.Element;
  /** A line under the label, open or folded. */
  hint?: JSX.Element;
  /** What the row holds now, in the control column while it is folded; left out, the words have that width too. */
  summary?: JSX.Element;
  open?: boolean;
  onToggle?(): void;
  /** Open, what stands at the end of its line beside the chevron: a button, or a word. */
  action?: JSX.Element;
  /** Controls only (buttons, a switch), at the end of the line open or folded; never a chip, which is a `tag`. */
  end?: JSX.Element;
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
  // Whether each slot is given, read without building it: a slot's JSX is a getter that draws it anew on every read.
  const tagged = () => "tag" in props;
  const valued = () => "summary" in props;
  const describedBy = () =>
    [props.describedBy, tagged() && `${props.id}-tag`, props.changed && `${props.id}-changed`, valued() && !open() && `${props.id}-value`].filter(Boolean).join(" ") || undefined;
  return (
    <div class="open-row" classList={{ "is-open": open() }} id={props.id}>
      <div class="form-row open-row-head" classList={{ "form-row-short": !valued() }}>
        <div class="form-row-text">
          <div class="cluster">
            <Show when={props.onToggle} fallback={<span class="form-row-label">{props.label}</span>}>
              <button
                type="button"
                class="form-row-label open-row-toggle"
                data-local="Open Row"
                aria-label={props.name}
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
            <Show when={tagged()}>
              <span class="cluster" id={`${props.id}-tag`}>
                {props.tag}
              </span>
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
              <Show when={valued()}>
                <div class="open-row-value" id={`${props.id}-value`}>
                  {props.summary}
                </div>
              </Show>
            }
          >
            <Show when={"action" in props}>
              <div class="open-row-action">{props.action}</div>
            </Show>
          </Show>
          <Show when={"end" in props}>
            <div class="form-row-end">{props.end}</div>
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
