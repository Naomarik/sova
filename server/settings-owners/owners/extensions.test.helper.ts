// The owners' readers for this screen's settings.
import { extensionsOf, inState, readLinkTrustFile } from "../helpers.test.helper";
import type { Owner, SettingId } from "../helpers.test.helper";

export const OWNERS: Partial<Record<SettingId, Owner>> = {
  "extensions.installed": {
    store: "extensions",
    pick: (s) => s.extensions,
    samples: [[{ id: "notes", title: "Notes", dist: "/x/dist" }], [{ id: "notes", title: "Notes", dist: "/x/dist", off: true }], ["bad"]],
    parse: (_raw, doc) => extensionsOf(doc) ?? undefined,
  },
  "extensions.link-trust": {
    store: "extension-link-trust",
    pick: (s) => s.trusted,
    samples: [{ notes: { approval: "v1", at: "2026-12-01T00:00:00Z" } }, []],
    parse: (raw, doc) => {
      const r = inState("extension-link-trust.json", doc, readLinkTrustFile);
      // The owner keeps the trusts only from a version 1 file whose `trusted` is an object.
      const usable = raw !== null && typeof raw === "object" && !Array.isArray(raw) && (doc as { version?: unknown }).version === 1;
      return usable ? r.trusted : undefined;
    },
  },
};
