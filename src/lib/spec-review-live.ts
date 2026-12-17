import { createEffect, createMemo, createSignal, on, onCleanup } from "solid-js";
import type { SpecReviewStatus } from "../../shared/session-spec";
import { getSpecReview } from "./api";
import { latestOnly } from "./latest-only";
import { hostOf } from "./mesh";
import { backgroundReads } from "./request-gate";
import { reviewing, reviewTrigger } from "./spec-review";

// A start or refresh in the pane may not write to the transcript. Wake only this chat's
// summary, even if the user has already closed the pane. Never retain the detailed answer.
const [changed, notify] = createSignal<string>("", { equals: false });

/** A session's read-only review projection. Only an active review gets a timer. */
export function reviewFeed(path: string, summary: boolean) {
  const [value, setValue] = createSignal<SpecReviewStatus>();
  const [failed, setFailed] = createSignal(false);
  let disposed = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const schedule = (s: SpecReviewStatus | undefined) => {
    clearTimeout(timer);
    if (!disposed && !document.hidden && s && (reviewing(s) || (!summary && s.advisory?.active)))
      timer = setTimeout(loader.trigger, 2500);
  };
  const apply = (s: SpecReviewStatus) => {
    setFailed(false);
    setValue(s);
    schedule(s);
  };
  const loader = latestOnly<SpecReviewStatus>({
    load: signal => backgroundReads.run(() => getSpecReview(path, signal, summary), signal),
    apply,
    fail() {
      setFailed(true);
      clearTimeout(timer);
    },
  });
  const refresh = () => {
    clearTimeout(timer);
    if (!disposed && !document.hidden) loader.trigger();
  };
  document.addEventListener("visibilitychange", refresh);
  onCleanup(() => {
    disposed = true;
    clearTimeout(timer);
    document.removeEventListener("visibilitychange", refresh);
    loader.abort();
  });
  return {
    value, failed, refresh,
    replace(s: SpecReviewStatus) {
      loader.abort();
      if (!disposed) apply(s);
      if (!summary) notify(path);
    },
  };
}

export function reviewSummary(path: string, activity: () => string | undefined) {
  if (hostOf(path) !== null) return () => undefined;
  const feed = reviewFeed(path, true);
  createEffect(on(createMemo(activity), feed.refresh));
  createEffect(on(changed, p => { if (p === path) feed.refresh(); }, { defer: true }));
  return createMemo(() => {
    const s = feed.value();
    if (!s) return;
    if (feed.failed()) return s.state === "idle" ? undefined : { text: "Spec · Not read", tone: "warn", changes: "" };
    return reviewTrigger(s);
  });
}
