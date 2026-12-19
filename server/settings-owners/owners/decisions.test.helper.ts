// The owners' readers for this screen's settings.
import { RECONCILE_DEFAULT, choiceOf, dec, reconcileOn } from "../helpers.test.helper";
import type { Owner, SettingId } from "../helpers.test.helper";

export const OWNERS: Partial<Record<SettingId, Owner>> = {
  "decisions.jev": dec((s) => s.jev.enabled),
  "decisions.fallback": dec((s) => s.fallback, {
    samples: [{ backend: "pi", model: "prov/m", effort: "off" }, { backend: "claude-code", model: "claude-sonnet-4-5", effort: "low" }, { backend: "pi", model: "m", effort: "nope" }],
    parse: choiceOf,
  }),
  "decisions.attention": dec((s) => s.features.attention),
// What the server acts on (server/reconcile.ts) and what the row shows (src/lib/decision-form.ts) must be one value.
  "decisions.reconcile": dec((s) => {
    const server = s.features.reconcile ?? RECONCILE_DEFAULT;
    if (server !== reconcileOn(s.features)) throw new Error("reconcile: the row and the server disagree");
    return server;
  }),
  "decisions.message-labels": dec((s) => s.features.messageLabels === true),
  "decisions.never-send-tui": dec((s) => s.neverSendTui),
  "decisions.exclusions": dec((s) => s.exclusions, { samples: [["/a", "~/b"], ["~"], ["/a", "x"], ["/a/", "/a", " ~/c "], Array.from({ length: 120 }, (_, i) => `/f${i}`)] }),
};
