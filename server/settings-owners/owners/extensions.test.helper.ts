// The owners' readers for this screen's settings.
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
    // server/extension-link-trust.ts reads it through inForce (linkTrustInForce). By hand: a version 1 file's trusted
    // record when it is an object (not an array); anything else trusts none (the default, {}).
    expect: (doc) => {
      const obj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
      return obj(doc) && doc.version === 1 && obj(doc.trusted) ? doc.trusted : {};
    },
    parse: (raw) => (raw !== null && typeof raw === "object" && !Array.isArray(raw) ? raw : undefined),
    samples: [{ notes: { approval: "v1", at: "2026-12-01T00:00:00Z" } }, []],
  },
  "extensions.edits": {
    store: "extension-edits",
    pick: (s) => s.off,
    // By hand: a version 1 file's off record when it is an object (not an array); anything else switches none off ({}).
    expect: (doc) => {
      const obj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
      return obj(doc) && doc.version === 1 && obj(doc.off) ? doc.off : {};
    },
    parse: (raw) => (raw !== null && typeof raw === "object" && !Array.isArray(raw) ? raw : undefined),
    samples: [{ notes: { at: "2026-12-01T00:00:00Z" } }, []],
  },
  "extensions.dev-mode": {
    store: "extension-dev",
    pick: (s) => s.dev,
    // server/extension-dev.ts reads it through inForce (devModeInForce). By hand: a version 1 file's dev record when it
    // is an object (not an array); anything else has none in the mode (the default, {}).
    expect: (doc) => {
      const obj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
      return obj(doc) && doc.version === 1 && obj(doc.dev) ? doc.dev : {};
    },
    parse: (raw) => (raw !== null && typeof raw === "object" && !Array.isArray(raw) ? raw : undefined),
    samples: [{ notes: { folder: "/x/notes", title: "Notes", at: "2026-12-01T00:00:00Z", rev: 1 } }, []],
  },
};
