// The owners' readers for this screen's settings.
import { outreached } from "../helpers.test.helper";
import type { Owner, SettingId } from "../helpers.test.helper";

export const OWNERS: Partial<Record<SettingId, Owner>> = {
  "outreach.sender": { store: "outreach", pick: (s) => s.sender, samples: [{ local: {} }, "nope"], parse: outreached((f) => f.sender) },
  "outreach.numbers": { store: "outreach", pick: (s) => s.numbers ?? [], samples: [[{ id: "office", socket: "/run/office.sock" }], [{ id: "-bad", socket: "/x" }]], parse: outreached((f) => f.numbers ?? []) },
  "outreach.labels": { store: "outreach", pick: (s) => s.labels ?? {}, samples: [{ local: "Office" }, { local: 5 }], parse: outreached((f) => f.labels ?? {}) },
  "outreach.accept-from": { store: "outreach", pick: (s) => s.acceptFrom, samples: ["all", ["peer-a"], "some"], parse: outreached((f) => f.acceptFrom) },
  "outreach.paused": { store: "outreach", pick: (s) => s.paused, parse: outreached((f) => f.paused) },
  "outreach.org-senders": { store: "outreach", pick: (s) => s.orgs ?? {}, samples: [{ nOrg1: "local" }, { nOrg1: 5 }], parse: outreached((f) => f.orgs ?? {}) },
};
