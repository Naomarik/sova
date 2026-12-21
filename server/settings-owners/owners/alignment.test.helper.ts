// The owners' readers for this screen's settings.
import { eagernessOf, fieldOf, parseAlignSettings } from "../helpers.test.helper";
import type { Owner, SettingId } from "../helpers.test.helper";

export const OWNERS: Partial<Record<SettingId, Owner>> = {
  "alignment.eagerness": { store: "align", pick: (s) => eagernessOf(s), parse: fieldOf(parseAlignSettings, (v) => eagernessOf(v)) },
  "alignment.style": { store: "align", pick: (s) => s.style, parse: fieldOf(parseAlignSettings, (v) => v.style) },
  "alignment.visuals": { store: "align", pick: (s) => s.visuals, parse: fieldOf(parseAlignSettings, (v) => v.visuals) },
  "alignment.review": {
    store: "web",
    pick: (s) => s.alignment.review,
    // server/web-settings.ts reads it through inForce (reviewInForce). By hand: a version 1 file's alignment.review
    // when a boolean, else the older experimental.adversarialReview when true, else off.
    expect: (doc) => {
      const obj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
      if (!obj(doc) || doc.version !== 1) return false;
      if (obj(doc.alignment) && typeof doc.alignment.review === "boolean") return doc.alignment.review;
      return obj(doc.experimental) && doc.experimental.adversarialReview === true;
    },
    // Written out here, not generated from the declaration's oldKeys, so a declaration that loses the old key fails.
    docs: [
      { version: 1, experimental: { adversarialReview: true } },
      { version: 1, experimental: { adversarialReview: true }, alignment: { review: false } },
      { version: 1, experimental: { adversarialReview: true }, alignment: { review: "yes" } },
      { version: 1, experimental: { adversarialReview: "yes" } },
      { version: 2, alignment: { review: true } },
    ],
  },
};
