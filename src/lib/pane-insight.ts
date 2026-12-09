import { batch, createEffect, onCleanup } from "solid-js";
import { createStore, reconcile } from "solid-js/store";
import type { SessionInsight } from "../../shared/protocol";
import type { PaneInsight } from "../components/SessionPane";
import { fetchSessionInsight } from "./api";
import { latestOnly } from "./latest-only";

/** Session insight (outline, teams) reloads this long after the session's file last changed. */
const SESSION_INSIGHT_DEBOUNCE_MS = 1500;
/** While the session pane is open, its worker status and file paths refresh this often. */
const PANE_INSIGHT_POLL_MS = 3000;

/**
 * One session's insight store: loaded at once, `load` now, `reload` debounced after its file
 * changed (the next load to land bumps `changed`), and polled while `polling()` holds. One request is in
 * flight at a time, asks during it become one more after it (src/lib/latest-only), and closing the pane
 * aborts the one in flight. Owned by the caller's reactive scope: its cleanup drops the timers and the
 * request still in flight.
 */
export function createPaneInsight(path: string, polling: () => boolean) {
  const [insight, setInsight] = createStore<PaneInsight>({ data: null, error: null, pending: true, changed: 0 });
  /** Set when the file changed; the next load to land says so through `changed`. */
  let fileMoved = false;
  /** What both a settled load and a failed one say: nothing is pending, and a change that prompted it
      moved the transcript even if this read failed. */
  const settle = () =>
    batch(() => {
      setInsight("pending", false);
      if (fileMoved) setInsight("changed", (n) => n + 1);
      fileMoved = false;
    });
  const reads = latestOnly<SessionInsight>({
    load: (signal) => fetchSessionInsight(path, signal),
    apply: (next) => {
      // Keyed by id so open topics stay open when a newer outline lands.
      batch(() => {
        setInsight("data", reconcile(next, { key: "id" }));
        setInsight("error", null);
      });
      settle();
    },
    // Secondary to the transcript: keep the last outline, the next change retries.
    fail: (err) => {
      setInsight("error", (err as Error).message);
      settle();
    },
  });
  let timer: ReturnType<typeof setTimeout> | undefined;
  const reload = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      fileMoved = true;
      reads.trigger();
    }, SESSION_INSIGHT_DEBOUNCE_MS);
  };
  onCleanup(() => {
    clearTimeout(timer);
    reads.abort();
  });
  const load = () => reads.trigger();
  load();
  createEffect(() => {
    if (!polling()) return;
    load();
    const t = setInterval(() => document.hidden || load(), PANE_INSIGHT_POLL_MS);
    onCleanup(() => {
      clearInterval(t);
      // Closing the pane stops the read it started; the kept outline stays on screen.
      reads.abort();
    });
  });
  return { insight, load, reload };
}
