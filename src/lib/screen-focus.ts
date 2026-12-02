import { onMount } from "solid-js";

/** True at the folded width where a screen's own head is the only one on screen. */
export const foldedWidth = () => window.matchMedia("(max-width: 767px)").matches;

/**
 * A screen's heading takes focus when the screen itself lands, at folded width. A lazily loaded
 * screen mounts after the route moved, so the app shell's old route effect found no heading to
 * focus; the screen that draws the heading is the one that can move focus to it.
 */
export function focusHeadingOnArrival(heading: () => HTMLElement | undefined): void {
  onMount(() => {
    if (foldedWidth()) heading()?.focus();
  });
}
