// The owners' readers for this screen's settings.
import { fieldOf, parseAlignWorkerCard, parseTeamBriefing } from "../helpers.test.helper";
import type { Owner, SettingId } from "../helpers.test.helper";

export const OWNERS: Partial<Record<SettingId, Owner>> = {
  "experimental.antigravity": {
    store: "web",
    pick: (s) => s.experimental.antigravity,
    // server/web-settings.ts reads it through inForce (webInForce). By hand: off unless a version 1 file stores true.
    expect: (doc) => {
      const obj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
      return obj(doc) && doc.version === 1 && obj(doc.experimental) && doc.experimental.antigravity === true;
    },
  },
  "experimental.team-briefing": { store: "team-briefing", pick: (s) => s.on, parse: fieldOf(parseTeamBriefing, (v) => v.on) },
  "experimental.briefing-mode": { store: "team-briefing", pick: (s) => s.mode, parse: fieldOf(parseTeamBriefing, (v) => v.mode) },
  "experimental.plan-to-workers": { store: "align-worker-card", pick: (s) => s.on, parse: fieldOf(parseAlignWorkerCard, (v) => v.on) },
};
