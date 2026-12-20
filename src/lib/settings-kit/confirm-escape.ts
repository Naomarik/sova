/**
 * Settings kit (item 187): the one Escape rule for every drawn confirm. Escape closes ONLY the open confirm (as its
 * Cancel; no action fires), stops the event so the Settings dialog stays open, and returns focus to the button that
 * opened it; with no confirm open a second Escape reaches Settings as today.
 *
 * The decision itself is DOM-free, so R1 drives it over string renders with an event stub: `escapeDecision` answers,
 * given the open-confirm stack (oldest first, innermost/latest last) and a key, which confirm cancels and whether the
 * event stops; `takeConfirmEscape` applies that decision to an event-like. `registerConfirmEscape` is what the kit's
 * confirm components call while they are mounted: any open confirm adds a keydown listener on the WINDOW in the
 * CAPTURE phase (focus may sit on its opener, outside the confirm), removed on close or unmount; the stack makes only
 * the innermost/latest open confirm handle the key.
 */

/** One open confirm's cancel: what Escape does, as its Cancel button does (false when it didn't close, e.g. busy). */
export interface EscapeConfirm {
  cancel(): boolean | void;
}

/** An event-like keydown: the shape the kit's listener reads and the stub tests and R1 drive. */
export interface EscapeEvent {
  key: string;
  defaultPrevented?: boolean;
  preventDefault?(): void;
  stopPropagation?(): void;
}

/** What Escape decides over the open-confirm stack: which confirm cancels, and whether the event stops. */
export interface EscapeDecision<T> {
  confirm: T | null;
  stop: boolean;
}

/**
 * The pure escape decision: given the open-confirm stack (oldest first, innermost/latest open last) and a key, which
 * confirm cancels and whether the event stops. Escape with an open confirm picks the latest one and stops the event;
 * any other key or an empty stack leaves the event alone (a second Escape reaches Settings as today).
 */
export function escapeDecision<T extends EscapeConfirm>(open: readonly T[], key: string): EscapeDecision<T> {
  if (key !== "Escape" || open.length === 0) return { confirm: null, stop: false };
  return { confirm: open[open.length - 1] ?? null, stop: true };
}

/**
 * Applies the decision to one event-like: stops it (preventDefault and stopPropagation) and answers the confirm that
 * cancels (without calling it), or null when the event isn't a confirm's Escape. DOM-free: R1 and unit tests hand it
 * a stub event and read what it was asked to do.
 */
export function takeConfirmEscape<T extends EscapeConfirm>(open: readonly T[], event: EscapeEvent): T | null {
  if (event.defaultPrevented) return null;
  const decision = escapeDecision(open, event.key);
  if (!decision.confirm || !decision.stop) return null;
  event.preventDefault?.();
  event.stopPropagation?.();
  return decision.confirm;
}

/** What one open confirm registers while it is mounted. */
export interface OpenConfirm extends EscapeConfirm {
  /** The button that opened it: focus returns there when Escape cancels it. */
  opener?: unknown;
}

/** The open confirms now, in open order (innermost/latest last). */
const openConfirms: OpenConfirm[] = [];

/** The open-confirm stack now, oldest first (tests and the pure decision read it). */
export function openConfirmStack(): readonly OpenConfirm[] {
  return openConfirms;
}

/** Focuses the opener a microtask after the cancel (the close may settle in one), as Accounts' old handler did. */
function focusOpener(opener: unknown): void {
  if (!opener) return;
  const run = (): void => {
    const el = opener as { focus?: () => void; isConnected?: boolean } | null;
    if (el && el.isConnected !== false && typeof el.focus === "function") el.focus();
  };
  if (typeof queueMicrotask === "function") queueMicrotask(run);
  else setTimeout(run, 0);
}

/**
 * Registers one open confirm for Escape while it is mounted: pushes it on the stack and adds a window keydown
 * listener in the CAPTURE phase (focus may sit on the opener, outside the confirm), removed by the returned cleanup
 * on close or unmount. Only the innermost/latest open confirm handles the key: it stops the event, cancels itself
 * (never firing its action), and returns focus to its opener when the cancel closes it. No window (SSR, Node)
 * registers nothing.
 */
export function registerConfirmEscape(entry: OpenConfirm): () => void {
  openConfirms.push(entry);
  const onKey = (event: KeyboardEvent): void => {
    if (openConfirms[openConfirms.length - 1] !== entry) return; // only the innermost/latest open confirm handles the key
    const taken = takeConfirmEscape(openConfirms, event);
    if (taken !== entry) return;
    const closed = entry.cancel();
    if (closed !== false) focusOpener(entry.opener);
  };
  const win = typeof window !== "undefined" ? window : undefined;
  if (win && typeof win.addEventListener === "function") win.addEventListener("keydown", onKey, true);
  return () => {
    if (win && typeof win.removeEventListener === "function") win.removeEventListener("keydown", onKey, true);
    const at = openConfirms.indexOf(entry);
    if (at >= 0) openConfirms.splice(at, 1);
  };
}
