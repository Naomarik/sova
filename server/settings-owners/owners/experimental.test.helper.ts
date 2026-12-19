// The owners' readers for this screen's settings.
import { fieldOf, parseAlignWorkerCard, parseTeamBriefing } from "../helpers.test.helper";
import type { Owner, SettingId } from "../helpers.test.helper";

export const OWNERS: Partial<Record<SettingId, Owner>> = {
  "experimental.antigravity": { store: "web", pick: (s) => s.experimental.antigravity },
  "experimental.team-briefing": { store: "team-briefing", pick: (s) => s.on, parse: fieldOf(parseTeamBriefing, (v) => v.on) },
  "experimental.briefing-mode": { store: "team-briefing", pick: (s) => s.mode, parse: fieldOf(parseTeamBriefing, (v) => v.mode) },
  "experimental.plan-to-workers": { store: "align-worker-card", pick: (s) => s.on, parse: fieldOf(parseAlignWorkerCard, (v) => v.on) },
};
