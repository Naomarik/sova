/**
 * The dialog focus trap (src/components/ui.tsx re-exports it): Tab and Shift+Tab stay inside `root`, and focus
 * returns to the opener on cleanup. From a focused element inside the trap that it doesn't tab to (a heading or a
 * row made focusable with tabindex -1), Tab goes to the next tabbable control after it in document order and
 * Shift+Tab to the one before, wrapping at the ends; outside the trap, or on the root itself, it goes to the first
 * or last control. Pure DOM, no app state, so a unit test can drive it with fake elements.
 */
import { onCleanup } from "solid-js";

/** DOM's compareDocumentPosition bits (Node's constants without needing the Node global). */
const DOCUMENT_POSITION_PRECEDING = 2;
const DOCUMENT_POSITION_FOLLOWING = 4;

export function trapFocus(root: HTMLElement, opts: { focus?: "first" | "root" } = {}) {
  const opener = document.activeElement as HTMLElement | null;
  const focusables = () =>
    [...root.querySelectorAll<HTMLElement>("button, input, textarea, select, [href], [tabindex]:not([tabindex='-1'])")].filter(
      (el) => !el.hasAttribute("disabled") && el.tabIndex >= 0 && el.offsetParent !== null,
    );
  const previousTabIndex = root.getAttribute("tabindex");
  if (previousTabIndex === null) root.tabIndex = -1;
  queueMicrotask(() => {
    if (root.isConnected && !root.contains(document.activeElement)) ((opts.focus === "root" ? null : focusables()[0]) ?? root).focus();
  });
  const onKey = (e: KeyboardEvent) => {
    if (e.key !== "Tab") return;
    const focusable = focusables();
    if (focusable.length === 0) {
      e.preventDefault();
      root.focus();
      return;
    }
    const first = focusable[0]!;
    const last = focusable[focusable.length - 1]!;
    const active = document.activeElement as HTMLElement | null;
    if (!active || !focusable.includes(active)) {
      e.preventDefault();
      if (active && active !== root && root.contains(active)) {
        const after = focusable.find((el) => !!(active.compareDocumentPosition(el) & DOCUMENT_POSITION_FOLLOWING));
        const before = [...focusable].reverse().find((el) => !!(active.compareDocumentPosition(el) & DOCUMENT_POSITION_PRECEDING));
        (e.shiftKey ? before ?? last : after ?? first).focus();
      } else {
        (e.shiftKey ? last : first).focus();
      }
    } else if (e.shiftKey && active === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && active === last) {
      e.preventDefault();
      first.focus();
    }
  };
  root.addEventListener("keydown", onKey);
  onCleanup(() => {
    root.removeEventListener("keydown", onKey);
    if (previousTabIndex === null) root.removeAttribute("tabindex");
    // Give focus back only if nothing else claimed it (e.g. a composer that just mounted).
    const active = document.activeElement;
    if (opener?.isConnected && (!active || active === document.body || root.contains(active))) opener.focus();
  });
}
