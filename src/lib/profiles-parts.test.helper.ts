// Fixtures and part builders for the Profiles unit tests (never shipped).
export { libraryPart, namePart, rowsPart } from "./profiles-parts";
export { limitPart, noteProfileName } from "./profiles-starts-parts";
export { teamNumberPart, teamRolePart } from "./profiles-worker-parts";
import type { DraftRow, Helpers } from "./profiles-settings";
import { plainStarts } from "./profiles-settings";

export const HELPER = (): Helpers =>
  ({
    delegate: {
      planning: { primary: { backend: "claude-code", model: "claude-sonnet-5-5", effort: "low" }, fallback: null },
      investigation: { primary: { backend: "pi", model: "zai/glm-5.3", effort: "medium" }, fallback: null },
      routine: { primary: { backend: "pi", model: "zai/glm-5.3", effort: "low" }, fallback: null },
      complex: { primary: { backend: "claude-code", model: "claude-opus-5-5", effort: "high" }, fallback: null },
    },
    teams: {
      coordinator: { primary: { backend: "claude-code", model: "claude-sonnet-5-5", effort: "low" }, fallback: null, role: "Coordinator", instructions: "" },
      monitor: { primary: { backend: "claude-code", model: "claude-sonnet-5-5", effort: "low" }, fallback: null, role: "Monitor", instructions: "", contextPct: 80, everyMinutes: 5, usage: { enabled: false, pausePct: 90, resumeMarginMinutes: 30 } },
      handover: { retireTimeoutMinutes: 10 },
    },
    members: null,
    specWriter: null,
    reviewer: null,
  }) as unknown as Helpers;

export const ROW = (over: Partial<DraftRow> = {}): DraftRow => ({
  key: "user:mine",
  name: "Mine",
  starts: { ...plainStarts(), mode: "normal", minorModes: ["align"], remove: [], grant: ["sessions.read"], firstMessage: "Hello" },
  model: null,
  thinking: null,
  lib: "mine",
  ...over,
});
