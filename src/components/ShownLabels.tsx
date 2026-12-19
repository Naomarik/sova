/**
 * The labels an extension asks Sova to show on sessions (src/lib/label-show.ts): one muted line under a
 * session row's other lines, and one under the open session's folder. Sova's own markup over values it
 * has checked: each value is a text node in a flex item of its own, so one long value can't push the
 * others off the line. Never the extension's markup, never a link or a button: the row is the link to its
 * session. Neither line is in the DOM while a session carries none of the named labels.
 */
import { createMemo, For, Show, type Accessor } from "solid-js";
import { labelsTitle, type LabelItem } from "../lib/label-show";
import type { LabelShow } from "../lib/label-show-page";
import type { SessionSummary } from "../../shared/protocol";

// Styles: src/extensions.css, loaded with the row place (src/components/RowPlace.tsx), the first load's.

/** Same items, field by field: a list poll that changes nothing redraws nothing. */
export const sameLabelItems = (a: readonly LabelItem[], b: readonly LabelItem[]): boolean =>
  a === b ||
  (a.length === b.length &&
    a.every((x, i) => {
      const y = b[i]!;
      return x.extension === y.extension && x.extensionTitle === y.extensionTitle && x.key === y.key && x.name === y.name && x.value === y.value;
    }));

/** A row's shown labels, memoised by value. */
export const rowLabelItems = (show: LabelShow, s: Accessor<SessionSummary>): Accessor<LabelItem[]> =>
  createMemo(() => show.rowItems(s()), [], { equals: sameLabelItems });

/** The open session's shown labels, memoised by value. */
export const headLabelItems = (show: LabelShow, s: Accessor<SessionSummary | undefined>): Accessor<LabelItem[]> =>
  createMemo(() => {
    const x = s();
    return x ? show.headItems(x) : [];
  }, [], { equals: sameLabelItems });

/** The words a pane head's hover text gains: each label's name and value, and whose they are. */
export const paneLabelsTitle = (items: readonly LabelItem[]): string => (items.length ? labelsTitle(items) : "");

/** Each item's share of the cutting: a later one gives way first, down to its least width (src/extensions.css), before
    an earlier one is cut, so the first label (the project, say) stays readable longest. */
const giveWay = (i: number) => ({ "flex-shrink": String(64 ** i) });

/**
 * A row's line: the values only, joined by a middle dot, in the facts' muted voice, one line cut with an
 * ellipsis. Hover gives each value with its name and its extension; so does the row link's name, through the
 * hidden words (the drawn values are hidden from AT, so they're never read twice).
 */
export function RowLabels(props: { items: readonly LabelItem[]; tip?: (text: string) => string | undefined }) {
  const title = () => labelsTitle(props.items);
  return (
    <Show when={props.items.length > 0}>
      <div class="list-line shown-labels shown-labels-row" title={props.tip ? props.tip(title()) : title()}>
        <span class="shown-labels-values" aria-hidden="true">
          <For each={props.items}>
            {(it, i) => (
              <>
                <Show when={i() > 0}>
                  <span class="shown-labels-sep">·</span>
                </Show>
                <span class="shown-labels-value" style={giveWay(i())}>
                  {it.value}
                </span>
              </>
            )}
          </For>
        </span>
        <span class="visually-hidden">, {title()}. </span>
      </div>
    </Show>
  );
}

/**
 * The open session's line under its folder: each value after its name ("Project web-shop · Branch
 * fix-rounding"), the names muted and the values one step stronger, one line cut with an ellipsis, the whole
 * text and whose they are on hover.
 */
export function HeadLabels(props: { items: readonly LabelItem[] }) {
  const title = () => labelsTitle(props.items);
  return (
    <Show when={props.items.length > 0}>
      <p class="shown-labels shown-labels-head" title={title()}>
        <span class="shown-labels-values" aria-hidden="true">
          <For each={props.items}>
            {(it, i) => (
              <>
                <Show when={i() > 0}>
                  <span class="shown-labels-sep">·</span>
                </Show>
                <span class="shown-labels-item" style={giveWay(i())}>
                  <span class="shown-labels-name">{it.name}</span> <span class="shown-labels-value">{it.value}</span>
                </span>
              </>
            )}
          </For>
        </span>
        <span class="visually-hidden">{title()}</span>
      </p>
    </Show>
  );
}
