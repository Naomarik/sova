// The owners' readers for this screen's settings.
import { WORKERS, capOf, ovr, ovrStrict, parseSettings } from "../helpers.test.helper";
import type { Ovr, Owner, SettingId } from "../helpers.test.helper";

export const OWNERS: Partial<Record<SettingId, Owner>> = {
  "overseer.proactivity": ovr((s) => s.proactivity),
  "overseer.model": ovr((s) => s.model, { samples: ["prov/m", " prov/m ", "claude-code-cli/claude-sonnet-4-5", "no-slash"], parse: ovrStrict("model") }),
  "overseer.thinking": ovr((s) => s.thinking),
  "overseer.running-at-once": capOf("concurrentSessions"),
  "overseer.sessions-created": capOf("createPerTurn"),
  "overseer.prompts-sent": capOf("promptsPerTurn"),
  "overseer.sessions-archived": capOf("archivesPerTurn"),
  "overseer.ideas-explored": capOf("explorePerTurn"),
  "overseer.links-made": capOf("linksPerTurn"),
  "overseer.organization-changes": capOf("orgWritesPerTurn"),
  "overseer.gatherings-started": capOf("gatherPerTurn"),
  "overseer.extension-commands": capOf("extRunsPerTurn"),
  "overseer.pair-notes": ovr((s) => s.pairNotesEachWay),
  "overseer.quick-actions": ovr((s) => s.quickActions, {
    samples: [
      [{ id: "a", label: "A", description: "", prompt: "p" }],
      [{ label: " B ", description: "d", prompt: "q" }, { label: "", prompt: "dropped" }, "x"],
      [{ id: "same", label: "A", prompt: "p" }, { id: "same", label: "B", prompt: "q" }],
      Array.from({ length: 13 }, (_, i) => ({ label: `L${i}`, prompt: "p" })),
    ],
    // The tolerant read keeps every action that parses and drops the rest.
    parse: (raw) => (Array.isArray(raw) && raw.length <= 12 ? (parseSettings({ quickActions: raw }, false) as Ovr).quickActions : undefined),
  }),
  "overseer.notes": { store: "overseer-notes", pick: (s) => s },
  "overseer.explorer": ovr((s) => s.explorer, { samples: [...WORKERS, { backend: "claude-code", model: "claude-opus-5", effort: "medium" }], parse: ovrStrict("explorer") }),
  "overseer.extra-instructions": ovr((s) => s.extraSystemPrompt),
  "overseer.auto-resume": ovr((s) => s.autoResume !== false),
  "overseer.memory": ovr((s) => s.memory ?? null, { samples: [{ on: false, type: "zoomable" }, { on: true, type: "uniichat", size: 64 }, { on: true, type: "uniichat", size: 9999 }, { on: "yes", type: "uniichat" }] }),
};
