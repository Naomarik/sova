import { For, Show } from "solid-js";
import type { ContextInfo } from "../../shared/protocol";
import {
  arcStep,
  cardNumeral,
  contextArc,
  countSize,
  countText,
  countY,
  dash,
  dotXs,
  RING_ARC,
  RING_R,
  ROW_ARC,
  ROW_CIRCUMFERENCE,
  ROW_R,
  rowCountSize,
  rowGlyphLabel,
  type WaitingCounts,
  type WaitingLook,
} from "../lib/waiting";
import "../waiting-glyph.css";

/**
 * The composer badge's glyph, drawn around (0,0) in the agreed reference's units ("Orb on top"):
 * an open 270° ring whose accent arc is the context window used (warn from 80%, error from 95%),
 * the open questions' number in the middle, a dot per open alignment, the option cards' numeral
 * over the top. Each part is left out when it has nothing to say; 0 draws no number.
 */
export function WaitingGlyph(props: { counts: WaitingCounts; look: WaitingLook; context?: ContextInfo | null }) {
  const c = () => props.counts;
  const numeral = () => cardNumeral(c().cards);
  const withAlignments = () => props.look === "faded" || props.look === "full";
  const arc = () => contextArc(props.context);
  const step = () => arcStep(props.context);
  return (
    <svg class="waiting-badge-glyph" viewBox="-20 -22 40 42" aria-hidden="true">
      <circle r={RING_R} class="waiting-badge-track" stroke-dasharray={dash(RING_ARC)} transform="rotate(135)" />
      <Show when={arc() > 0}>
        <circle r={RING_R} class={`waiting-badge-progress${step() ? ` ${step()}` : ""}`} stroke-dasharray={dash(arc())} transform="rotate(135)" />
      </Show>
      <Show when={withAlignments() && countText(c().open)}>
        <text class="waiting-badge-count" y={countY(c().open)} style={{ "font-size": `${countSize(c().open)}px` }}>
          {countText(c().open)}
        </text>
      </Show>
      <Show when={withAlignments()}>
        <For each={dotXs(c().alignments)}>{(x) => <circle class="waiting-badge-dot" cx={x} cy="17" r="2" />}</For>
      </Show>
      <Show when={numeral()}>
        <text class="waiting-badge-cards" y="-9">
          {numeral()}
        </text>
      </Show>
    </svg>
  );
}

/**
 * A session row's glyph, in its title line before the title: the composer's ring at 22px, its arc
 * the context window used, the open questions' number in the middle (none: no number; 99+ past 99).
 * No dots and no numeral. With neither a reading nor a question it is an empty box of the same
 * size, so titles stay aligned down the list. Its words are its title and accessible name.
 */
export function RowGlyph(props: { context: ContextInfo | null | undefined; questions: number }) {
  const ctx = () => (props.context && props.context.window ? props.context : null);
  const label = () => rowGlyphLabel(ctx(), props.questions);
  const arc = () => contextArc(ctx(), ROW_ARC);
  const step = () => arcStep(ctx());
  const n = () => countText(props.questions);
  const size = () => rowCountSize(props.questions);
  return (
    <Show when={label()} fallback={<span class="row-glyph row-glyph-empty" aria-hidden="true" />}>
      <span class="row-glyph" role="img" aria-label={label()} title={label()}>
        <svg viewBox="-11 -11 22 22" aria-hidden="true">
          <circle r={ROW_R} class="row-glyph-track" stroke-dasharray={dash(ROW_ARC, ROW_CIRCUMFERENCE)} transform="rotate(135)" />
          <Show when={arc() > 0}>
            <circle r={ROW_R} class={`row-glyph-arc${step() ? ` ${step()}` : ""}`} stroke-dasharray={dash(arc(), ROW_CIRCUMFERENCE)} transform="rotate(135)" />
          </Show>
          <Show when={n()}>
            <text class="row-glyph-count" y={Math.round(size() * 3.6) / 10} style={{ "font-size": `${size()}px` }}>
              {n()}
            </text>
          </Show>
        </svg>
      </span>
    </Show>
  );
}
