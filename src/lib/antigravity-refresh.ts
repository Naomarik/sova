/**
 * Settings → Experimental's Antigravity switch and the model menu (§app.antigravity-provider/switch): after a save
 * that changes the switch, the browser reads the model list again at once, and again 5 seconds later when it was
 * turned on, once the server has asked the program its models (§app.antigravity-provider/catalog). The page's form
 * watches its saved value here; the timing and the two refreshes live in `antigravitySaved`, pure over the io.
 */
import { createComputed, createRoot } from "solid-js";

/** How long after turning Antigravity on the model list is read a second time. */
export const ANTIGRAVITY_RETRY_MS = 5_000;

export interface AntigravityRefreshIo {
  /** The switch as saved, for the browser's own Antigravity checks (src/lib/antigravity-switch.ts). */
  note(on: boolean): void;
  /** Read the model list again (src/lib/models.ts loadModels). */
  reload(): Promise<unknown>;
  /** Schedule one later read. */
  later(fn: () => void, ms: number): void;
}

/**
 * Follow one saved value of Antigravity: a first read (the form loading) only notes it; a later change reloads the
 * model list at once, and when the switch was turned on schedules one more read 5 seconds later. A failed read says
 * nothing here (the menu keeps its last list, as any failed load).
 */
export function antigravitySaved(was: boolean | undefined, on: boolean | undefined, io: AntigravityRefreshIo): void {
  if (on === undefined) return;
  io.note(on);
  if (was === undefined || was === on) return;
  void io.reload().catch(() => {});
  if (on) io.later(() => void io.reload().catch(() => {}), ANTIGRAVITY_RETRY_MS);
}

/** Watch a saved-value accessor (the page's live form field) and follow each change as `antigravitySaved` says. */
export function watchAntigravity(saved: () => boolean | undefined, io: AntigravityRefreshIo): void {
  let was: boolean | undefined;
  createRoot(() =>
    createComputed(() => {
      const on = saved();
      if (on === undefined) {
        was = undefined;
        return;
      }
      const prev = was;
      was = on;
      antigravitySaved(prev, on, io);
    }),
  );
}
