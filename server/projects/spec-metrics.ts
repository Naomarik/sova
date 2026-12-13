import type { SpecActivity, SpecActivityRow } from "../../shared/spec-activity";
import type { SpecMetric, SpecMetricBucket, SpecMetricGroup } from "../../shared/spec-view";

type Fields = Pick<SpecMetric, "id" | "label" | "of" | "definition" | "denominatorLabel">;
const adoption: Fields = {
  id: "spec-adoption", label: "Spec adoption", of: "sessions",
  definition: "Spec on or off at the first user turn, including sessions with no edit. An unrecorded mode is unknown.",
  denominatorLabel: "project sessions with their first user turn in this period",
};
const use: Fields = {
  id: "rule-use", label: "Rule use", of: "activity",
  definition: "Delivery at each actor's first mapped edit in this period, only for promises that already existed.",
  denominatorLabel: "actor and pre-existing promise pairs with a first mapped edit in this period",
};
const handoffs: Fields = {
  id: "worker-handoffs", label: "Worker handoffs", of: "activity",
  definition: "Whether the handoff attached the rule or the worker delivered it independently. Missing evidence is unknown.",
  denominatorLabel: "worker and promise pairs with a first mapped edit in this period, including unknowns",
};
export const updates: Fields = {
  id: "rule-updates", label: "Rule updates", of: "landings",
  definition: "Landings that also changed the matching promise's wording. Unchanged wording is neutral; pending drafts don't count.",
  denominatorLabel: "landing and promise pairs with mapped code touched in this period",
};

/** Bucket ids point to exactly the rows counted. Never total a parent's rows with a worker's. */
export function bucketRows<T extends { id: string }>(rows: T[], labels: Record<string, string>, key: (row: T) => string): SpecMetricBucket[] {
  return Object.entries(labels).map(([id, label]) => ({
    id, label, rows: rows.filter((r) => key(r) === id).map((r) => r.id),
    ...(id === "unknown" && { unknown: true as const }),
  }));
}

const delivery = {
  before: "Full before", after: "Late", partial: "Partial", "title-only": "Title only",
  "none-full-capture": "None with full capture", unknown: "Unknown",
};
const attachment = { attached: "Attached by handoff", independent: "Delivered independently", unknown: "Unknown" };

function grouped(fields: Fields, rows: SpecActivityRow[]): SpecMetric {
  const byActor = new Map<string, SpecActivityRow[]>();
  for (const r of rows) {
    const group = byActor.get(r.actor.key) ?? [];
    group.push(r);
    byActor.set(r.actor.key, group);
  }
  const groups: SpecMetricGroup[] = [];
  for (const members of byActor.values()) {
    const buckets = fields.id === "rule-use"
      ? bucketRows(members, delivery, (r) => r.preExisting !== true || r.classification === "incomplete-record" ? "unknown" : r.classification)
      : members[0]!.actor.kind === "parent" ? [] : bucketRows(members, attachment, (r) => r.handoff ?? "unknown");
    groups.push({ actor: members[0]!.actor, denominator: members.length, buckets,
      timely: members.filter((r) => r.classification === "before" && (fields.id !== "rule-use" || r.preExisting === true)).map((r) => r.id) });
  }
  const denominator = fields.id === "worker-handoffs" ? rows.filter((r) => r.actor.kind === "worker").length : rows.length;
  return { ...fields, read: "ok", denominator, groups, buckets: [], sessions: [], landings: [], pending: [] };
}

export function activityMetrics(activity: SpecActivity): SpecMetric[] {
  if (activity.read === "not-read") return [adoption, use, handoffs].map((m) => ({ ...m, read: "not-read", why: activity.why }));
  const sessions = activity.adoption;
  const buckets = bucketRows(sessions, { on: "Spec on", off: "Spec off", unknown: "Unknown" }, (s) => s.mode ? (s.mode.spec ? "on" : "off") : "unknown");
  return [
    { ...adoption, read: "ok", denominator: sessions.length, buckets, sessions, groups: [], landings: [], pending: [] },
    grouped(use, activity.rows.filter((r) => r.preExisting !== false)),
    grouped(handoffs, activity.rows),
  ];
}
