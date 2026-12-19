// The owners' readers for this screen's settings.
import { eagernessOf, fieldOf, parseAlignSettings } from "../helpers.test.helper";
import type { Owner, SettingId } from "../helpers.test.helper";

export const OWNERS: Partial<Record<SettingId, Owner>> = {
  "alignment.eagerness": { store: "align", pick: (s) => eagernessOf(s), parse: fieldOf(parseAlignSettings, (v) => eagernessOf(v)) },
  "alignment.style": { store: "align", pick: (s) => s.style, parse: fieldOf(parseAlignSettings, (v) => v.style) },
  "alignment.visuals": { store: "align", pick: (s) => s.visuals, parse: fieldOf(parseAlignSettings, (v) => v.visuals) },
  "alignment.review": { store: "web", pick: (s) => s.alignment.review },
};
