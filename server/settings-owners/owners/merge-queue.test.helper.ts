// The owners' readers for this screen's settings.
import { inQueueDir, mergeOwner, push, readModels } from "../helpers.test.helper";
import type { Owner, SettingId } from "../helpers.test.helper";

export const OWNERS: Partial<Record<SettingId, Owner>> = {
  "merge-queue.on": { store: "merge-queue-switch", pick: (s) => s.on },
  "merge-queue.land": mergeOwner((m) => m.land ?? "local"),
  "merge-queue.land-here": { store: "merge-queue-strategy", pick: (s) => s.how },
  "merge-queue.squash": mergeOwner((m) => m.squash === true),
  "merge-queue.push": mergeOwner((m) => m.push ?? null),
  "merge-queue.delete-branches": mergeOwner((m) => m.deleteBranches === true),
  "merge-queue.scan": mergeOwner((m) => m.scan ?? "names-and-secrets"),
  "merge-queue.scan-here": { store: "merge-queue-scan", pick: (s) => s.level },
  "merge-queue.checks": mergeOwner((m) => m.checks ?? null, {
    samples: [[{ id: "unit", run: ["bun", "test"], timeout: 600, rerun: true }], [{ id: "a", run: ["x"], optional: true }, { id: "b", run: ["y"], timeout: 1801 }], "none", [{ id: "bad id!", run: ["x"] }]],
  }),
  "merge-queue.reuse": mergeOwner((m) => m.reuse !== false),
  "merge-queue.review": mergeOwner((m) => m.review !== undefined, { samples: [".sova/playbook-config/review", "../outside", ""] }),
  "merge-queue.review-model": {
    store: "merge-queue-models",
    pick: (s) => s.review ?? null,
    samples: [{ model: "prov/m", thinking: "high" }, { model: "prov/m" }, { model: "no-slash" }, { model: "prov/m", thinking: "nope" }],
    parse: (_raw, doc) => readModels(inQueueDir("models.json", doc)).review,
  },
  "merge-queue.thread-model": {
    store: "merge-queue-models",
    pick: (s) => s.thread ?? null,
    samples: [{ model: "prov/m", thinking: "low" }, { model: "prov/m" }, { model: "x" }],
    parse: (_raw, doc) => readModels(inQueueDir("models.json", doc)).thread,
  },
};
