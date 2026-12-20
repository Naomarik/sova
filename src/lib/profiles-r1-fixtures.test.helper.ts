// Settings → Profiles' test-only R1 fixture data (src/components/ProfilesSettings.r1.test.helper.tsx and the user-action
// world fixture src/lib/profiles-world.test.helper.ts). Pure data/builders, no .tsx imports: the world fixture is loaded
// directly by scripts/write-user-action-proofs.ts in Node, where a CSS import from the component graph would fail.
import type { ProfilesListing } from "../../shared/profiles";
import type { SubagentProfilesInfo, TeamsSetting } from "../../shared/subagent-profiles";
import type { DelegateOptions, DelegateSettingsInfo, ModelInfo } from "../../shared/protocol";
import type { TeamDefaultsInfo } from "../../shared/team-defaults";
import { plainStarts, type DraftRow, type Helpers } from "./profiles-settings";

export const HELPER = (over: Partial<Helpers> = {}): Helpers =>
  ({
    delegate: {
      planning: { primary: { backend: "claude-code", model: "claude-sonnet-5-5", effort: "low" }, fallback: null },
      investigation: { primary: { backend: "pi", model: "zai/glm-5.3", effort: "medium" }, fallback: null },
      routine: { primary: { backend: "pi", model: "zai/glm-5.3", effort: "low" }, fallback: { backend: "pi", model: "zai/glm-5.3", effort: "high" } },
      complex: { primary: { backend: "claude-code", model: "claude-opus-5-5", effort: "high" }, fallback: null },
    },
    teams: {
      coordinator: {
        primary: { backend: "claude-code", model: "claude-sonnet-5-5", effort: "low" },
        fallback: null,
        role: "Coordinator",
        instructions: "",
      },
      monitor: {
        primary: { backend: "claude-code", model: "claude-sonnet-5-5", effort: "low" },
        fallback: null,
        role: "Monitor",
        instructions: "",
        contextPct: 80,
        everyMinutes: 5,
        usage: { enabled: true, pausePct: 90, resumeMarginMinutes: 30 },
      },
      handover: { retireTimeoutMinutes: 10 },
    } as unknown as TeamsSetting,
    members: null,
    specWriter: { primary: { backend: "pi", model: "zai/glm-5.3", effort: "medium" }, fallback: null },
    reviewer: { primary: { backend: "pi", model: "zai/glm-5.3", effort: "medium" }, fallback: null },
    alignment: { eagerness: "eager", style: "simplified", visuals: true },
    ...over,
  }) as Helpers;

export const ROW = (over: Partial<DraftRow> = {}): DraftRow => ({
  key: "user:mine",
  name: "Mine",
  starts: { ...plainStarts(), mode: "normal", minorModes: ["align", "spec"], remove: ["web"], grant: ["sessions.read"], firstMessage: "Hello", overseerMayStart: true },
  model: "claude-code-cli/claude-sonnet-5-5",
  thinking: "low",
  lib: "mine",
  ...over,
});

export const USER_JOINED = {
  key: "user:mine",
  id: "mine",
  kind: "pair",
  group: "yours",
  name: "Mine",
  libraryId: "mine",
  session: { id: "mine", label: "Mine", icon: "grid", description: "", remove: [], grant: [], singleton: false, limits: { hops: 3, perMessage: 10, perDay: 40, targetsPerRun: 5, perPair: 6 }, overseerMayStart: false, source: "user", key: "user:mine" },
  footprint: "Sonnet 5.5 + glm-5.3",
  providers: ["claude", "pi"],
  helperRoles: 4,
};

export const BUILTIN_SESSION = {
  id: "balanced",
  label: "Balanced",
  icon: "grid",
  description: "",
  remove: [],
  grant: [],
  singleton: false,
  limits: { hops: 3, perMessage: 10, perDay: 40, targetsPerRun: 5, perPair: 6 },
  overseerMayStart: false,
  mode: "normal",
  minorModes: ["align"],
  model: "claude-code-cli/claude-sonnet-5-5",
  thinking: "low",
  source: "sova",
  key: "sova:balanced",
};

export const BUILTIN_JOINED = {
  key: "sova:balanced",
  id: "balanced",
  kind: "pair",
  group: "builtin",
  name: "Balanced",
  libraryId: "balanced",
  library: { id: "balanced", name: "Balanced", ...HELPER() },
  session: BUILTIN_SESSION,
  footprint: "Sonnet 5.5",
  providers: ["claude"],
  helperRoles: 3,
};

export const PROJECT_JOINED = {
  key: "project:/work#team",
  id: "team",
  kind: "pair",
  group: "project",
  name: "Team",
  footprint: "Opus 5.5",
  providers: ["claude"],
  helperRoles: 2,
  approval: "needed",
  session: { id: "team", label: "Team", icon: "grid", description: "", remove: [], grant: ["sessions.read", "sessions.message"], singleton: false, limits: { hops: 3, perMessage: 10, perDay: 40, targetsPerRun: 5, perPair: 6 }, overseerMayStart: true, source: "project", key: "project:/work#team" },
};

export function listingOf(over: Partial<ProfilesListing> = {}): ProfilesListing {
  return {
    builtins: [],
    yours: [],
    yoursFile: "/home/u/.pi/agent/sova/session-profiles.json",
    project: { state: "ok", name: "Work", root: "/work", dir: "/work/.sova/profiles", profiles: [] },
    problems: [],
    hidden: [],
    running: {},
    joined: [USER_JOINED, PROJECT_JOINED, BUILTIN_JOINED] as never,
    defaultProfile: { key: "user:mine", id: "mine", name: "Mine", chosen: true },
    library: { file: "/home/u/.pi/agent/subagent-profiles.json" },
    template: HELPER(),
    ...over,
  } as ProfilesListing;
}

export function libraryOf(over: Partial<SubagentProfilesInfo> = {}): SubagentProfilesInfo {
  return {
    settings: { version: 1, profiles: [] },
    default: "off",
    template: { ...HELPER(), id: "template", name: "Template" } as never,
    profiles: [],
    current: { id: null, name: "", source: "pick" },
    file: "/home/u/.pi/agent/subagent-profiles.json",
    ...over,
  } as SubagentProfilesInfo;
}

export const PROFILES_R1_OPTIONS = {
  backends: [
    { id: "claude-code", label: "Claude Code", efforts: ["low", "medium", "high"], models: [{ id: "claude-sonnet-5-5", name: "Sonnet 5.5", efforts: ["low", "medium", "high"] }, { id: "claude-opus-5-5", name: "Opus 5.5", efforts: ["high"], denied: "Turned off for workers" }] },
    { id: "pi", label: "pi", efforts: ["low", "medium", "high"], models: [{ id: "zai/glm-5.3", name: "glm-5.3", efforts: ["low", "medium", "high"] }] },
  ],
} as unknown as DelegateOptions;

export const PROFILES_R1_DELEGATE_SETTINGS = { backends: PROFILES_R1_OPTIONS.backends } as unknown as DelegateSettingsInfo;
export const PROFILES_R1_TEAM_DEFAULTS = {
  settings: { version: 1, coordinator: {}, monitor: {}, handover: { retireTimeoutMinutes: 10 } },
  defaults: { version: 1, coordinator: {}, monitor: {}, handover: { retireTimeoutMinutes: 10 } },
  stored: false,
  backends: PROFILES_R1_OPTIONS.backends,
  file: "/home/u/.pi/agent/team-defaults.json",
} as unknown as TeamDefaultsInfo;
export const PROFILES_R1_MODELS = [{ ref: "claude-code-cli/claude-sonnet-5-5", provider: "claude-code-cli", id: "claude-sonnet-5-5", name: "Sonnet 5.5", thinkingLevels: ["low", "medium", "high"] }] as unknown as ModelInfo[];

