// The page's one toast stack, its one polite status region and the Lightbox: what a drawing's or a code block's own
// buttons speak through. Mounted once per page: by the app (GlobalRegions.tsx) and by the drawing module on an
// extension's page (src/drawing/drawing.tsx).
import { createSignal, For, onCleanup, Show } from "solid-js";
import { Portal } from "solid-js/web";
import { pauseCountdown, remaining, resumeCountdown, startCountdown, type Toast } from "../lib/toast";
import { announcement, dismissToast, toasts } from "../lib/ui-state";
import { Lightbox } from "./Lightbox";
import { Icon } from "./ui";

/**
 * One toast, and its own clock. It goes by itself after `timeout` (lib/toast), except that the
 * countdown — and the bar along its foot that shows it — pauses while the pointer is over it or
 * focus is inside it, and resumes with the time that was left.
 */
function ToastItem(props: { toast: Toast }) {
  const t = props.toast;
  let clock = startCountdown(t.timeout, performance.now());
  let timer: ReturnType<typeof setTimeout> | undefined;
  const [hovered, setHovered] = createSignal(false);
  const [focused, setFocused] = createSignal(false);
  const paused = () => hovered() || focused();
  const arm = () => {
    clearTimeout(timer);
    if (paused()) clock = pauseCountdown(clock, performance.now());
    else {
      clock = resumeCountdown(clock, performance.now());
      timer = setTimeout(() => dismissToast(t.id), remaining(clock, performance.now()));
    }
  };
  arm();
  onCleanup(() => clearTimeout(timer));
  const hover = (on: boolean) => {
    setHovered(on);
    arm();
  };
  return (
    <div
      class="toast"
      onPointerEnter={() => hover(true)}
      onPointerLeave={() => hover(false)}
      onFocusIn={() => {
        setFocused(true);
        arm();
      }}
      onFocusOut={(e) => {
        // Moving between Undo and Dismiss is still inside.
        if (e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget)) return;
        setFocused(false);
        arm();
      }}
    >
      <span class="toast-body">{t.text}</span>
      {/* The toast goes first, so a second press can't run the action twice. */}
      <Show when={t.action}>
        {(action) => (
          <>
            <button
              type="button"
              class="button button-sm button-ghost toast-action"
              onClick={() => {
                dismissToast(t.id);
                void action().run();
              }}
            >
              {action().label}
            </button>
            <button type="button" class="button button-icon button-ghost" aria-label="Dismiss" title="Dismiss" onClick={() => dismissToast(t.id)}>
              <Icon name="close" small />
            </button>
          </>
        )}
      </Show>
      <span class="toast-timer" aria-hidden="true" data-paused={paused() ? "" : undefined} style={{ "--toast-ms": `${t.timeout}ms` }} />
    </div>
  );
}

/** The single toast stack and the single polite status region, portalled to `mount` (default <body>), and the image viewer. */
export function PageRegions(props: { mount?: Node }) {
  return (
    <>
    <Portal mount={props.mount}>
      <div class="toast-stack">
        <For each={toasts()}>{(t) => <ToastItem toast={t} />}</For>
      </div>
      <div class="visually-hidden" role="status" aria-live="polite">
        {announcement()}
      </div>
    </Portal>
    <Lightbox />
    </>
  );
}
