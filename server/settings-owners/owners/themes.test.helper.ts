// The owners' readers for this screen's settings.
import { MONO_FONTS, OLD_THEMES, TEXT_FONTS, faces, themesOf } from "../helpers.test.helper";
import type { Owner, SettingId } from "../helpers.test.helper";

export const OWNERS: Partial<Record<SettingId, Owner>> = {
  "themes.mode": { store: "browser-theme", pick: (s) => s.mode, parse: (_raw, doc) => themesOf(doc).mode, docs: OLD_THEMES },
  "themes.light": {
    store: "browser-theme",
    pick: (s) => s.light,
    samples: [{ id: "solar", base: "light", tokens: { bg: "#fff" } }, { id: "nord", base: "dark", tokens: {} }, { id: "" }],
    parse: (_raw, doc) => themesOf(doc).light,
    docs: OLD_THEMES,
  },
  "themes.dark": {
    store: "browser-theme",
    pick: (s) => s.dark,
    samples: [{ id: "nord", base: "dark", tokens: {} }, { id: "solar", base: "light", tokens: {} }, { id: "x", tokens: "no" }],
    parse: (_raw, doc) => themesOf(doc).dark,
    docs: OLD_THEMES,
  },
  "themes.text-font": { store: "browser-typography", pick: (s) => s.text, docs: faces("text", TEXT_FONTS) },
  "themes.code-font": { store: "browser-typography", pick: (s) => s.mono, docs: faces("mono", MONO_FONTS) },
  "themes.text-size": { store: "browser-text-size", pick: (s) => s },
};
