// The owners' readers for this screen's settings.
import { inState, readLinkTrustFile } from "../helpers.test.helper";
import type { Owner, SettingId } from "../helpers.test.helper";

export const OWNERS: Partial<Record<SettingId, Owner>> = {
  "extensions.installed": {
    store: "extensions",
    pick: (s) => s.extensions,
    // server/extensions.ts reads it through inForce (extensionsInForce). By hand: a version 1 file's extensions array
    // when it is an array, as written; anything else (no file, unreadable, another shape) is none (the default, []).
    expect: (doc) => {
      const obj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
      return obj(doc) && doc.version === 1 && Array.isArray(doc.extensions) ? doc.extensions : [];
    },
    parse: (raw) => (Array.isArray(raw) ? raw : undefined),
    samples: [[{ id: "notes", title: "Notes", dist: "/x/dist" }], [{ id: "notes", title: "Notes", dist: "/x/dist", off: true }], ["bad"]],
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
