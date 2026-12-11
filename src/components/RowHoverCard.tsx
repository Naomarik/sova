// A session row's details card (Settings → General's "Session details on hover"): ONE card for the whole sidebar,
// beside the list (a strip along the bottom or top edge in a folded window), opened by a mouse pointer or keyboard
// focus resting on a row (lib/row-card-control), saying what the list knows about the chat (lib/row-card). It holds
// no controls and never takes the pointer or the focus; it is aria-hidden, since the row's name already speaks for
// the row. Nothing is mounted and no listener runs while the switch is off.

import { createEffect, createMemo, createSignal, For, on, onCleanup, Show } from "solid-js";
import { Portal } from "solid-js/web";
import type { SessionSummary } from "../../shared/protocol";
import { rowCardOf, type RowCardOptions } from "../lib/row-card";
import { createRowCardControl } from "../lib/row-card-control";
import { placeRowCard, UNFOLDED_MIN } from "../lib/row-card-place";
import { spine } from "../lib/spine";
import { home } from "../lib/ui-state";
import { draggingPath } from "./DropOverlay";
import { Icon, type IconName } from "./ui";
import "./row-hover-card.css";

/** What a row hands the card: its session and its own readings, read as the row reads them. */
export type RowCardRead = () => { session: SessionSummary } & Omit<RowCardOptions, "home" | "branchesMax">;

/** The rows that can anchor a card, by their shell. A clone (the drop ghost) is never in it. */
const sources = new WeakMap<Element, RowCardRead>();

/** The open card's row, set by the one mounted card. */
const [anchor, setAnchor] = createSignal<HTMLElement | null>(null);
let closeFor: ((el: Element) => void) | null = null;

/** A sidebar row takes part in the card: SessionRow calls this with its shell while in RowCardScope. */
export function registerRowCard(shell: HTMLElement, read: RowCardRead): void {
  sources.set(shell, read);
  onCleanup(() => {
    sources.delete(shell);
    // The anchored row went away (a refresh, a section closing): its card goes with it.
    closeFor?.(shell);
  });
}

const shellOf = (t: EventTarget | null): HTMLElement | null => {
  const el = t instanceof Element ? t.closest<HTMLElement>(".sidebar-list .session-row-shell") : null;
  return el && sources.has(el) ? el : null;
};

/** Keys that never close the card: modifiers, and Tab, whose focus move the card follows itself. */
const QUIET_KEYS = new Set(["Shift", "Control", "Alt", "Meta", "Tab", "CapsLock", "Fn"]);

const narrowNow = () => typeof matchMedia === "function" && matchMedia(`(max-width: ${UNFOLDED_MIN - 0.02}px)`).matches;

/** The card itself, mounted once by the sidebar while the switch is on. */
export function RowHoverCard() {
  const ctl = createRowCardControl<HTMLElement>((row) => setAnchor(row));
  closeFor = (el) => {
    if (ctl.open() === el) ctl.close();
  };
  /** Where the mouse is, by row, so moving inside one row is not a new arrival. */
  let pointerRow: HTMLElement | null = null;

  const onPointerOver = (e: PointerEvent) => {
    if (e.pointerType !== "mouse") return;
    const row = shellOf(e.target);
    if (!row || row === pointerRow) return;
    pointerRow = row;
    ctl.enter(row);
  };
  const onPointerOut = (e: PointerEvent) => {
    if (e.pointerType !== "mouse") return;
    const from = shellOf(e.target);
    const to = shellOf(e.relatedTarget);
    if (!from || from === to) return;
    // Straight onto another row: swap first, so the open card is never taken down and drawn again.
    if (to) {
      pointerRow = to;
      ctl.enter(to);
    } else pointerRow = null;
    ctl.leave(from, true);
  };
  const onFocusIn = (e: FocusEvent) => {
    const row = shellOf(e.target);
    // Only keyboard focus: a click's focus is the press, which closed the card.
    if (row && e.target instanceof Element && e.target.matches(":focus-visible")) ctl.enter(row);
  };
  const onFocusOut = (e: FocusEvent) => {
    const from = shellOf(e.target);
    if (!from || from === shellOf(e.relatedTarget)) return;
    ctl.leave(from, false);
  };
  const onPointerDown = (e: PointerEvent) => {
    const row = shellOf(e.target);
    if (row) ctl.press(row);
    else ctl.close();
  };
  const onKeyDown = (e: KeyboardEvent) => {
    // Close only: never stopPropagation, so every other Escape (and key) handler still runs.
    if (!QUIET_KEYS.has(e.key)) ctl.close();
  };
  const close = () => ctl.close();
  const onScroll = (e: Event) => {
    // The list (or anything) moving under a still pointer; the card's own box never scrolls.
    if (e.target !== card) ctl.close();
  };

  addEventListener("pointerover", onPointerOver, true);
  addEventListener("pointerout", onPointerOut, true);
  addEventListener("focusin", onFocusIn, true);
  addEventListener("focusout", onFocusOut, true);
  addEventListener("pointerdown", onPointerDown, true);
  addEventListener("keydown", onKeyDown, true);
  addEventListener("scroll", onScroll, { capture: true, passive: true });
  addEventListener("blur", close);
  addEventListener("resize", close);
  addEventListener("hashchange", close);
  // The sidebar collapsing to its spine, or a row lifted into a drag.
  createEffect(on([spine, draggingPath], close, { defer: true }));
  onCleanup(() => {
    removeEventListener("pointerover", onPointerOver, true);
    removeEventListener("pointerout", onPointerOut, true);
    removeEventListener("focusin", onFocusIn, true);
    removeEventListener("focusout", onFocusOut, true);
    removeEventListener("pointerdown", onPointerDown, true);
    removeEventListener("keydown", onKeyDown, true);
    removeEventListener("scroll", onScroll, true);
    removeEventListener("blur", close);
    removeEventListener("resize", close);
    removeEventListener("hashchange", close);
    ctl.dispose();
    closeFor = null;
    setAnchor(null);
  });

  let card: HTMLDivElement | undefined;
  /** The band, decided as a card opens or swaps (a resize closes it anyway). */
  const narrow = createMemo(() => !!anchor() && narrowNow());
  const content = createMemo(() => {
    const row = anchor();
    const read = row ? sources.get(row) : undefined;
    if (!read) return null;
    const { session, ...o } = read();
    return rowCardOf(session, { ...o, home: home(), branchesMax: narrow() ? 3 : undefined });
  });
  /** Placed after every draw (a swap, a reading that changed), before the frame is painted. */
  createEffect(() => {
    const row = anchor();
    content();
    if (!row || !card) return;
    // Measured as it will be drawn: a strip's width is the window's, never the card's beside the list.
    if (!narrow()) card.dataset.place = "beside";
    const place = placeRowCard(
      row.getBoundingClientRect(),
      (row.closest(".app-sidebar") ?? row.closest(".sidebar-list") ?? row).getBoundingClientRect().right,
      { width: card.offsetWidth, height: card.offsetHeight },
      { width: innerWidth, height: innerHeight },
      narrow(),
    );
    if (place.kind === "beside") {
      card.dataset.place = "beside";
      card.style.top = `${place.top}px`;
      card.style.left = `${place.left}px`;
    } else {
      card.dataset.place = place.edge;
      card.style.top = "";
      card.style.left = "";
    }
  });

  return (
    <Show when={content()}>
      {(c) => (
        <Portal>
          <div ref={card} class="row-card" aria-hidden="true" data-testid="row-card">
            <p class="row-card-title">{c().title}</p>
            <Show when={c().summary}>{(t) => <p class="row-card-summary">{t()}</p>}</Show>
            <Show when={c().now}>{(t) => <p class="row-card-now">Now: {t()}</p>}</Show>
            <Show when={c().states.length > 0}>
              <ul class="row-card-states">
                <For each={c().states}>{(t) => <li>{t}</li>}</For>
              </ul>
            </Show>
            <Show when={c().merge.length > 0}>
              <ul class="row-card-merge">
                <For each={c().merge}>{(t) => <li>{t}</li>}</For>
              </ul>
            </Show>
            <Show when={c().openWork}>{(t) => <p class="row-card-open-work">{t()}</p>}</Show>
            <Show when={c().facts.length > 0}>
              <dl class="row-card-facts">
                <For each={c().facts}>
                  {(f) => (
                    <div class="row-card-fact">
                      <dt>{f.label}</dt>
                      <dd>
                        <span class="text-num">{f.value}</span>
                      </dd>
                      {/* The worktrees' marks and branches, under the fact across the card's width. */}
                      <Show when={f.marks?.length || f.branches?.length}>
                        <dd class="row-card-fact-more">
                          <Show when={f.marks?.length}>
                            <ul class="row-card-marks">
                              <For each={f.marks}>
                                {(m) => (
                                  <li class={`session-branch-mark-${m.kind}`}>
                                    <Icon name={m.icon as IconName} small />
                                    {m.words}
                                  </li>
                                )}
                              </For>
                            </ul>
                          </Show>
                          <Show when={f.branches?.length}>
                            <ul class="row-card-branches">
                              <For each={f.branches}>{(b) => <li>{b}</li>}</For>
                              <Show when={f.more}>{(n) => <li class="row-card-more">and {n()} more</li>}</Show>
                            </ul>
                          </Show>
                        </dd>
                      </Show>
                    </div>
                  )}
                </For>
              </dl>
            </Show>
          </div>
        </Portal>
      )}
    </Show>
  );
}
