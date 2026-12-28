import { createEffect, on, type Accessor } from "solid-js";

/**
 * A message box (`.composer-input`) grows with its text, from one line up to its CSS max-height, then
 * scrolls. The browser does it with `field-sizing: content`; this is the fallback where that isn't
 * supported. It follows the text, so typed, dictated, returned and sent words all resize the box.
 */
export function createAutoGrow(input: () => HTMLTextAreaElement | undefined, text: Accessor<string>): void {
  const grow = () => {
    const el = input();
    if (!el || CSS.supports("field-sizing", "content")) return;
    el.style.height = "auto";
    // scrollHeight leaves out the borders that the box's own height includes.
    el.style.height = `${el.scrollHeight + el.offsetHeight - el.clientHeight}px`;
  };
  createEffect(on(text, () => queueMicrotask(grow)));
}
