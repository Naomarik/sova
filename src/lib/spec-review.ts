import type { SpecReviewItem, SpecReviewStatus } from "../../shared/session-spec";

/** The count is independent passes, not draft edits, notes or a past generation's findings. */
export function reviewProgress(s: SpecReviewStatus): string | undefined {
  if (s.incomplete || s.state === "idle" || s.state === "requested" || s.state === "capturing") return;
  if (Number.isSafeInteger(s.total) && s.total > 0 && Number.isSafeInteger(s.passed) && s.passed >= 0 && s.passed <= s.total)
    return `${s.passed}/${s.total} reviewed`;
}

export function reviewChanges(s: SpecReviewStatus): string {
  if (s.incomplete) return "";
  return [s.added && `${s.added} new`, s.edited && `${s.edited} edited`, s.removed && `${s.removed} removed`].filter(Boolean).join(" · ");
}

export const reviewing = (s: SpecReviewStatus) => s.state === "requested" || s.state === "capturing" || s.state === "reviewing";

/** Only the server can report completion, including for an empty comparison. */
export function reviewHeadline(s: SpecReviewStatus): string {
  if (s.state === "requested") return "Starting review";
  if (s.state === "capturing") return "Finding changes";
  if (s.incomplete) return s.needsDecision ? "Coverage unknown · Needs you" : "Coverage unknown";
  const count = reviewProgress(s);
  if (s.needsDecision) return [count, "Needs you"].filter(Boolean).join(" · ");
  if (s.state === "blocked") return [count, "Paused"].filter(Boolean).join(" · ");
  if (s.state === "ready" && s.passed === s.total && Number.isSafeInteger(s.total) && s.total >= 0 && !s.issues?.length)
    return s.landed && s.total > 0 ? "Landed" : "Done";
  if (s.state === "idle") return reviewChanges(s) || "Not started";
  return count ?? (s.state === "reviewing" ? "Reviewing" : "Not confirmed");
}

export function reviewBlocked(s: SpecReviewStatus) {
  return s.state !== "requested" && s.state !== "capturing" && (!!s.incomplete || !!s.needsDecision || s.state === "blocked");
}

export function reviewTrigger(s: SpecReviewStatus) {
  if (s.state === "idle" && !s.incomplete && !reviewChanges(s) && !s.needsDecision && !s.issues?.length) return;
  const headline = reviewHeadline(s);
  const tone = reviewBlocked(s) ? "warn" : headline === "Done" || headline === "Landed" ? "success" : "";
  const text = headline === "Done" ? "Spec done" : `Spec · ${headline}`;
  const changes = reviewChanges(s);
  return { text, tone, changes: changes === headline ? "" : changes };
}

export function reviewRowLabel(r: SpecReviewItem, advisory = false): string {
  if (advisory && r.state === "blocked") return "See finding";
  if (r.landed && !advisory) return "Landed";
  if (r.state === "blocked") return "Needs attention";
  if (r.state === "expired") return "Recheck";
  if (r.state === "reviewing") return "Reviewing";
  if (r.state !== "passed") return "Pending";
  if (r.note === "missing") return "Note due";
  return r.reused ? "Carried over" : "Reviewed";
}
