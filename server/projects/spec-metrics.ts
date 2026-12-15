import type { SpecActivity, SpecActivityRow } from "../../shared/spec-activity";
import type { SpecAdoptionExclusion, SpecMetric, SpecMetricBucket, SpecMetricGroup } from "../../shared/spec-view";

type Fields = Pick<SpecMetric, "id" | "label" | "of" | "definition" | "denominatorLabel">;
const adoption: Fields = {
  id: "spec-adoption", label: "Spec adoption", of: "sessions",
  definition: "Spec on or off at the first user turn, including sessions with no edit. An unrecorded mode is unknown.",
  denominatorLabel: "project sessions known to have their first user turn in this period",
};
const use: Fields = {
  id: "rule-use", label: "Rule use", of: "activity",
  definition: "Delivery at each actor's first mapped edit in this period. Later mappings don't count; uncertain mappings are unknown.",
  denominatorLabel: "actor and promise pairs with a first mapped edit in this period, including unknowns",
};
const handoffs: Fields = {
  id: "worker-handoffs", label: "Worker handoffs", of: "activity",
  definition: "Whether the handoff attached the rule or the worker delivered it independently. Later mappings don't count; missing evidence is unknown.",
  denominatorLabel: "worker and promise pairs with a first mapped edit in this period, including unknowns",
};
export const updates: Fields = {
  id: "rule-updates", label: "Rule updates", of: "landings",
  definition: "Landings that also changed the matching promise's wording, one row per landing and touched promise. Unchanged wording is neutral; pending drafts don't count.",
  denominatorLabel: "landing and promise pairs with mapped code touched in this period",
};

/** Bucket ids point to exactly the rows counted. Rates are computed per actor. */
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
  const workerOnly = fields.id === "worker-handoffs";
  const classify = (r: SpecActivityRow) => {
    if (r.preExisting !== true) return "unknown";
    if (workerOnly) return r.handoff ?? "unknown";
    return r.classification === "incomplete-record" ? "unknown" : r.classification;
  };
  const bucketsFor = (members: SpecActivityRow[]) => bucketRows(members, workerOnly ? attachment : delivery, classify);
  const byActor = new Map<string, SpecActivityRow[]>();
  for (const r of rows) {
    const group = byActor.get(r.actor.key) ?? [];
    group.push(r);
    byActor.set(r.actor.key, group);
  }
  const groups: SpecMetricGroup[] = [];
  for (const members of byActor.values()) {
    const actor = members[0]!.actor;
    const buckets = workerOnly && actor.kind === "parent" ? [] : bucketsFor(members);
    groups.push({ actor, denominator: members.length, buckets,
      timely: members.filter((r) => r.classification === "before" && r.preExisting === true).map((r) => r.id) });
  }
  const population = workerOnly ? rows.filter((r) => r.actor.kind === "worker") : rows;
  return { ...fields, read: "ok", denominator: population.length, groups, buckets: bucketsFor(population), sessions: [], landings: [], pending: [] };
}

export function activityMetrics(activity: SpecActivity): SpecMetric[] {
  // A first turn with unknown mode belongs in adoption. A session with no observable first
  // turn or owner cannot be placed in this period at all, so disclose it beside that count.
  const excluded: SpecAdoptionExclusion[] = [];
  for (const { actor, why } of activity.unread) if (why !== "edit-unconfirmed") excluded.push({ actor, why });
  for (const actor of activity.unknownFirstTurn ?? []) excluded.push({ actor, why: "first-turn-unknown" });
  const adoptionFields = { ...adoption, excluded, ...(activity.unknownFirstTurn === undefined && {
    excludedWhy: "The session read didn't say how many sessions had no recorded first turn.",
  }) };
  if (activity.read === "not-read") return [adoptionFields, use, handoffs].map((m) => ({ ...m, read: "not-read", why: activity.why }));
  const sessions = activity.adoption;
  const eligible = activity.rows.filter((r) => r.preExisting !== false);
  const buckets = bucketRows(sessions, { on: "Spec on", off: "Spec off", unknown: "Unknown" }, (s) => s.mode ? (s.mode.spec ? "on" : "off") : "unknown");
  return [
    { ...adoptionFields, read: "ok", denominator: sessions.length, buckets, sessions, groups: [], landings: [], pending: [] },
    grouped(use, eligible),
    grouped(handoffs, eligible),
  ];
}
