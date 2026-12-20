// Test-side module for the R1 render check (src/lib/settings-kit-r1-profiles.test.ts): re-exports Profiles'
// words, views, editors and actions, and supplies the named states built on the screen's own parts and fixtures.
// Never shipped in the app chunk.
import type { FormBinding } from "../../shared/settings-kit";
import type { ProfilesListing } from "../../shared/profiles";
import type { SubagentProfilesInfo, TeamsSetting } from "../../shared/subagent-profiles";
import type { DelegateOptions, DelegateSettingsInfo, ModelInfo } from "../../shared/protocol";
import type { TeamDefaultsInfo } from "../../shared/team-defaults";
import type { R1State, R1States } from "../lib/settings-kit/r1.test.helper";
import { PROFILES_ACTIONS, PROFILES_EDITORS, PROFILES_VIEWS, PROFILES_WORDS } from "./ProfilesSettings";
import { chatModelPart, rowsPart, libraryPart, namePart } from "../lib/profiles-parts";
import { limitPart } from "../lib/profiles-starts-parts";
import { teamRolePart, teamInstructionsPart } from "../lib/profiles-worker-parts";
import { loadDelegateCatalog } from "./form/model-catalog";
import { loadModels } from "../lib/models";
import { registerProfilesMore, registerStartsBody, registerWorkerDetails } from "../lib/profiles-lazy";
import { StartsView } from "../lib/profiles-starts-body";
import { WorkerDetails } from "../lib/profiles-worker-details";
import { MoreMenu } from "../lib/profiles-more";
import { MODEL_REF_ROW_DRAWER } from "../components/form/model-ref";
import { MODEL_WORKER_ROW_DRAWER } from "../components/form/model-worker";
import { editableDraftOf, plainStarts, type DraftRow, type Helpers } from "../lib/profiles-settings";
import { setProfilesOverride, type ProfilesOverride } from "../lib/profiles-state";

export { PROFILES_ACTIONS, PROFILES_EDITORS, PROFILES_VIEWS, PROFILES_WORDS };
/** Drawers the screen names for its model rows: ref on open, worker in the lazy row details. */
export const PROFILES_ROW_DRAWERS = { model: MODEL_REF_ROW_DRAWER, modelWorker: MODEL_WORKER_ROW_DRAWER };

const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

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

const OPTIONS = {
  backends: [
    { id: "claude-code", label: "Claude Code", efforts: ["low", "medium", "high"], models: [{ id: "claude-sonnet-5-5", name: "Sonnet 5.5", efforts: ["low", "medium", "high"] }, { id: "claude-opus-5-5", name: "Opus 5.5", efforts: ["high"], denied: "Turned off for workers" }] },
    { id: "pi", label: "pi", efforts: ["low", "medium", "high"], models: [{ id: "zai/glm-5.3", name: "glm-5.3", efforts: ["low", "medium", "high"] }] },
  ],
} as unknown as DelegateOptions;

const DELEGATE_SETTINGS = { backends: OPTIONS.backends } as unknown as DelegateSettingsInfo;
const TEAM_DEFAULTS = {
  settings: { version: 1, coordinator: {}, monitor: {}, handover: { retireTimeoutMinutes: 10 } },
  defaults: { version: 1, coordinator: {}, monitor: {}, handover: { retireTimeoutMinutes: 10 } },
  stored: false,
  backends: OPTIONS.backends,
  file: "/home/u/.pi/agent/team-defaults.json",
} as unknown as TeamDefaultsInfo;
const MODELS = [{ ref: "claude-code-cli/claude-sonnet-5-5", provider: "claude-code-cli", id: "claude-sonnet-5-5", name: "Sonnet 5.5", thinkingLevels: ["low", "medium", "high"] }] as unknown as ModelInfo[];

const DEFAULTS: ProfilesOverride = {
  listing: listingOf(),
  library: libraryOf(),
  options: OPTIONS,
  optionsLoading: false,
  optionsError: false,
  delegateSettings: DELEGATE_SETTINGS,
  teamDefaults: TEAM_DEFAULTS,
  models: MODELS,
  claudeLastKnown: false,
  adversarialReview: false,
  picked: "user:mine",
  part: "models",
  copies: {},
  actionError: null,
  focusSpec: false,
  openRows: [],
  moreOpen: false,
};

function seed(form: FormBinding<any>, rows: DraftRow[], library: Record<string, Helpers>, defaultKey = "user:mine") {
  form.part("profiles.yours" as never, rowsPart() as never).pick(rows as never);
  form.part("profiles.helpers" as never, libraryPart() as never).pick(library as never);
  form.field("profiles.default" as never).pick(defaultKey as never);
}

/** Seeds the kit's model and Delegate catalogues so the model rows draw their real options in a string render. */
const seedCatalogs = async (): Promise<void> => {
  await loadModels(async () => MODELS);
  await loadDelegateCatalog(async () => OPTIONS, async () => ({ backends: DELEGATE_SETTINGS.backends } as never));
};

function state(shows: readonly string[], enter: (form: FormBinding<any>) => Partial<ProfilesOverride>): R1State {
  return {
    shows,
    async enter({ forms }) {
      registerStartsBody(StartsView);
      registerWorkerDetails(WorkerDetails);
      registerProfilesMore(MoreMenu);
      await seedCatalogs();
      const form = forms[0]!;
      const over = enter(form);
      setProfilesOverride({ ...DEFAULTS, ...over });
      return {};
    },
  };
}


const withRow = (form: FormBinding<any>, over: Partial<DraftRow> = {}, lib: Record<string, Helpers> = { mine: HELPER() }, extra: DraftRow[] = [], def = "user:mine") => {
  const row = ROW(over);
  seed(form, [row, ...extra], lib, def);
};

const PROJECT_ROW = { ...PROJECT_JOINED };
const BUILTIN_PLAIN = { ...BUILTIN_JOINED, key: "sova:plain", id: "plain", name: "Plain", providers: [] };
const COPY_JOINED = { ...USER_JOINED, key: "user:copy", id: "copy", name: "Balanced", replaces: "sova:balanced" };
const SOLO_JOINED = { ...USER_JOINED, key: "user:solo", id: "solo", name: "Solo", libraryId: undefined };
const DEFAULT_JOINED = { ...USER_JOINED, key: "user:def", id: "def", name: "Default one", libraryId: "def" };

export const PROFILES_STATES: R1States = {
  "profile: yours": state(
    [
      "profiles.list#layout",
      "profiles.list#row",
      "profiles.yours",
      "profiles.default#choose",
      "profiles.yours#new",
      "profiles.yours#part-keys",
      "frame:profiles#stored-in",
      "profiles.helpers",
      "profiles.helpers#intro",
      "profiles.helpers#jump-to",
      "profiles.helpers#delegate",
      "profiles.helpers#teams",
      "profiles.helpers#review",
      "profiles.helpers#alignment-note",
    ],
    (form) => {
      withRow(form);
      return { adversarialReview: true, openRows: ["planning", "investigation", "routine", "complex", "coordinator", "monitor", "spec", "reviewer"] };
    },
  ),
  "more-open": state(["profiles.hide", "profiles.yours#duplicate", "profiles.yours#delete"], (form) => {
    withRow(form);
    return { moreOpen: true };
  }),
  "profile: starts part": state(["profiles.yours", "profiles.yours#starts-intro", "profiles.yours#default-add-ons"], (form) => {
    withRow(form);
    return { part: "start" };
  }),
  "new profile created": state([], (form) => {
    seed(
      form,
      [ROW({ key: "new:1", name: "New profile", lib: "mine" }), ROW({ key: "new:2", name: "New profile 2", lib: "mine" })],
      { mine: HELPER() },
      "user:mine",
    );
    return { picked: "new:1" };
  }),
  "profile duplicated": state([], (form) => {
    seed(form, [ROW(), ROW({ key: "new:copy", name: "Mine copy", lib: "mine" })], { mine: HELPER() });
    return { picked: "new:copy" };
  }),
  "profile: this chat": state([], (form) => {
    withRow(form);
    return { listing: listingOf({ thisChat: "user:mine" }) };
  }),
  "profile: hidden": state([], (form) => {
    withRow(form);
    const hiddenUser = { ...USER_JOINED, hidden: true };
    return { listing: listingOf({ joined: [hiddenUser, PROJECT_ROW, BUILTIN_JOINED] as never }), moreOpen: true };
  }),
  "profile: builtin (account)": state([], (form) => {
    const listing = listingOf({ joined: [USER_JOINED, PROJECT_ROW, BUILTIN_JOINED] as never, defaultProfile: { key: "sova:balanced", id: "balanced", name: "Balanced", chosen: true } });
    const d = editableDraftOf(listing.joined ?? [], "sova:balanced");
    seed(form, d.rows, d.library, d.default);
    return { picked: "sova:balanced", listing };
  }),
  "profile: builtin (no account)": state([], (form) => {
    const listing = listingOf({ joined: [USER_JOINED, PROJECT_ROW, BUILTIN_PLAIN] as never, defaultProfile: { key: "sova:plain", id: "plain", name: "Plain", chosen: true } });
    const plain = editableDraftOf(listing.joined ?? [], "sova:plain");
    seed(form, plain.rows, plain.library, plain.default);
    return { picked: "sova:plain", listing };
  }),
  "profile: builtin copy": state([], (form) => {
    seed(form, [ROW({ key: "user:copy", name: "Balanced" })], { mine: HELPER() }, "user:copy");
    return {
      picked: "user:copy",
      listing: listingOf({ joined: [COPY_JOINED, PROJECT_ROW] as never, defaultProfile: { key: "user:copy", id: "copy", name: "Balanced", chosen: true } }),
      moreOpen: true,
    };
  }),
  "project open": state(
    ["profiles.approve", "profiles.approve#banner", "profiles.list#project-read-only"],
    (form) => {
      seed(form, [ROW()], { mine: HELPER() });
      return { picked: "project:/work#team", part: "start" };
    },
  ),
  "profile: missing helpers": state([], (form) => {
    withRow(form, { lib: null }, {});
    return {};
  }),
  "listing: unreadable": state([], (form) => {
    seed(form, [], {});
    return {
      picked: null,
      listing: listingOf({ joined: [], error: "Your profiles file isn't JSON.", project: { state: "ok", name: "Work", root: "/work", dir: "/work/.sova/profiles", profiles: [] } }),
    };
  }),
  "listing: project empty (ok)": state([], (form) => {
    withRow(form);
    return { listing: listingOf({ joined: [USER_JOINED] as never, project: { state: "ok", name: "Work", root: "/work", dir: "/work/.sova/profiles", profiles: [] } }) };
  }),
  "listing: project empty (none)": state([], (form) => {
    withRow(form);
    return { listing: listingOf({ joined: [USER_JOINED] as never, project: { state: "none", profiles: [] } }) };
  }),
  "listing: project empty (other)": state([], (form) => {
    withRow(form);
    return { listing: listingOf({ joined: [USER_JOINED] as never, project: { state: "remote", profiles: [] } }) };
  }),
  "listing: restored notice": state([], (form) => {
    withRow(form);
    return {
      listing: listingOf({
        defaultProfile: { key: "user:mine", id: "mine", name: "Mine", chosen: false, note: "The default profile names no profile here." },
        problems: [{ source: "project", file: "/work/.sova/profiles/team.json", error: "Bad JSON." }],
      }),
      library: libraryOf({ replaced: { file: "/home/u/.pi/agent/subagent-profiles.bak", at: Date.UTC(2026, 11, 1, 12, 0), by: "Zen", changes: { added: ["Fast"], changed: ["Mine"], removed: ["Old"] } } }),
    };
  }),
  "listing: added by computer": state([], (form) => {
    withRow(form);
    return {
      library: libraryOf({ replaced: { file: "/home/u/.pi/agent/subagent-profiles.bak", at: Date.UTC(2026, 11, 1, 12, 0), by: "Zen", changes: { added: ["Fast"], changed: [], removed: [] } } }),
    };
  }),
  "restore: error": state([], (form) => {
    withRow(form);
    return {
      library: libraryOf({ replaced: { file: "/home/u/.pi/agent/subagent-profiles.bak", at: Date.UTC(2026, 11, 1, 12, 0), by: "Zen", changes: { added: ["Fast"], changed: [], removed: [] } } }),
      restore: { error: "The kept copy is gone." },
    };
  }),
  "restore: restoring": state([], (form) => {
    withRow(form);
    return {
      library: libraryOf({ replaced: { file: "/home/u/.pi/agent/subagent-profiles.bak", at: Date.UTC(2026, 11, 1, 12, 0), by: "Zen", changes: { added: ["Fast"], changed: [], removed: [] } } }),
      restore: { restoring: true },
    };
  }),
  "restore: dirty": state([], (form) => {
    withRow(form);
    form.part("profiles.yours" as never, namePart("user:mine") as never).input("Mine 2");
    return {
      library: libraryOf({ replaced: { file: "/home/u/.pi/agent/subagent-profiles.bak", at: Date.UTC(2026, 11, 1, 12, 0), by: "Zen", changes: { added: ["Fast"], changed: [], removed: [] } } }),
    };
  }),
  "action refused": state([], (form) => {
    seed(form, [ROW()], { mine: HELPER() });
    return {
      picked: "project:/work#team",
      actionError: "Another profile has this name.",
      hideError: "Couldn't change Team. The disk is full.",
      approveError: "Couldn't approve Team. The folder isn't writable.",
      moreOpen: true,
    };
  }),
  "models: no helpers": state([], (form) => {
    seed(form, [ROW({ key: "user:solo", name: "Solo", lib: null })], {}, "user:def");
    return {
      picked: "user:solo",
      listing: listingOf({ joined: [SOLO_JOINED, DEFAULT_JOINED, PROJECT_ROW] as never, defaultProfile: { key: "user:def", id: "def", name: "Default one", chosen: true } }),
    };
  }),
  "models: options unchecked": state([], (form) => {
    withRow(form);
    return { optionsError: true };
  }),
  "models: options loading": state(["frame:profiles#loading"], (form) => {
    withRow(form);
    return { options: undefined, optionsLoading: true };
  }),
  "models: claude last known": state([], (form) => {
    withRow(form);
    return { claudeLastKnown: true };
  }),
  "models: shared one": state([], (form) => {
    withRow(form, {}, { mine: HELPER() }, [ROW({ key: "user:a", name: "Alpha", lib: "mine" })]);
    return {};
  }),
  "models: shared two": state([], (form) => {
    withRow(form, {}, { mine: HELPER() }, [ROW({ key: "user:a", name: "Alpha", lib: "mine" }), ROW({ key: "user:b", name: "Beta", lib: "mine" })]);
    return {};
  }),
  "models: shared three": state([], (form) => {
    withRow(form, {}, { mine: HELPER() }, [
      ROW({ key: "user:a", name: "Alpha", lib: "mine" }),
      ROW({ key: "user:b", name: "Beta", lib: "mine" }),
      ROW({ key: "user:c", name: "Gamma", lib: "mine" }),
    ]);
    return {};
  }),
  "models: configure spec": state([], (form) => {
    withRow(form);
    return { focusSpec: true, openRows: ["spec"] };
  }),
  "models: team role blank": state([], (form) => {
    withRow(form);
    form.part("profiles.helpers" as never, teamRolePart("mine", "coordinator") as never).input("   ");
    return { openRows: ["coordinator", "monitor"] };
  }),
  "models: team role no name, instructions set": state([], (form) => {
    withRow(form);
    form.part("profiles.helpers" as never, teamRolePart("mine", "coordinator") as never).input("");
    form.part("profiles.helpers" as never, teamInstructionsPart("mine", "coordinator") as never).input("Be terse.");
    return { openRows: ["coordinator", "monitor"] };
  }),
  "models: reviewer off": state([], (form) => {
    withRow(form, {}, { mine: HELPER({ reviewer: null, specWriter: null }) });
    return { adversarialReview: true, openRows: ["spec", "reviewer"] };
  }),
  "models: worker row problems": state([], (form) => {
    const h = HELPER({
      delegate: {
        planning: { primary: { backend: "pi", model: "", effort: "" }, fallback: null },
        investigation: { primary: { backend: "pi", model: "zai/glm-5.3", effort: "" }, fallback: null },
        routine: { primary: { backend: "pi", model: "zai/glm-5.3", effort: "low" }, fallback: { backend: "pi", model: "zai/glm-5.3", effort: "low" } },
        complex: { primary: { backend: "claude-code", model: "claude-opus-5-5", effort: "high" }, fallback: null },
      } as never,
    });
    withRow(form, {}, { mine: h });
    return { openRows: ["planning", "investigation", "routine", "complex"] };
  }),
  "models: team on default": state([], (form) => {
    withRow(form, {}, { mine: HELPER({ teams: null }) });
    return { openRows: ["coordinator", "monitor"] };
  }),
  "models: worker model not offered": state([], (form) => {
    const h = HELPER({
      delegate: {
        planning: { primary: { backend: "pi", model: "other/missing", effort: "low" }, fallback: null },
        investigation: { primary: { backend: "claude-code", model: "custom-alias", effort: "low" }, fallback: null },
        routine: { primary: { backend: "claude-code", model: "claude-sonnet-5-5", effort: "xhigh" }, fallback: null },
        complex: { primary: { backend: "claude-code", model: "claude-sonnet-5-5", effort: "low" }, fallback: null },
      } as never,
    });
    withRow(form, {}, { mine: h });
    return {
      openRows: ["planning", "investigation", "routine"],
      options: {
        backends: [
          { id: "claude-code", label: "Claude Code", efforts: ["low", "medium", "high"], models: [{ id: "claude-sonnet-5-5", name: "Sonnet 5.5", efforts: ["low", "medium", "high"] }, { id: "claude-opus-5-5", name: "Opus 5.5", efforts: ["high"], denied: "Turned off for workers" }] },
          { id: "pi", label: "pi", efforts: ["low", "medium", "high"], models: [{ id: "zai/glm-5.3", name: "glm-5.3", efforts: ["low", "medium", "high"] }], sessionScopedProviders: ["zai"] },
        ],
      } as never,
    };
  }),
  "models: session-scoped pick": state([], (form) => {
    const h = HELPER({
      delegate: {
        planning: { primary: { backend: "pi", model: "zai/session-only", effort: "low" }, fallback: null },
        investigation: { primary: { backend: "pi", model: "zai/glm-5.3", effort: "low" }, fallback: null },
        routine: { primary: { backend: "pi", model: "zai/glm-5.3", effort: "low" }, fallback: null },
        complex: { primary: { backend: "pi", model: "zai/glm-5.3", effort: "low" }, fallback: null },
      } as never,
    });
    withRow(form, {}, { mine: h });
    return {
      openRows: ["planning"],
      options: {
        backends: [
          { id: "pi", label: "pi", efforts: ["low"], models: [{ id: "zai/glm-5.3", name: "glm-5.3", efforts: ["low"] }], sessionScopedProviders: ["zai"] },
        ],
      } as never,
    };
  }),
  "models: worker models unverified": state([], (form) => {
    const h = HELPER({
      delegate: {
        planning: { primary: { backend: "pi", model: "zai/missing", effort: "low" }, fallback: null },
        investigation: { primary: { backend: "pi", model: "zai/glm-5.3", effort: "low" }, fallback: null },
        routine: { primary: { backend: "pi", model: "zai/glm-5.3", effort: "low" }, fallback: null },
        complex: { primary: { backend: "pi", model: "zai/glm-5.3", effort: "low" }, fallback: null },
      } as never,
    });
    withRow(form, {}, { mine: h });
    return {
      openRows: ["planning"],
      options: { backends: [{ id: "pi", label: "pi", efforts: ["low"], models: null }, { id: "claude-code", label: "Claude Code", efforts: ["low"], models: null }] } as never,
    };
  }),
  "models: worker options checking": {
    shows: [],
    async enter({ forms }) {
      const empty = HELPER({
        delegate: {
          planning: { primary: { backend: "pi", model: "", effort: "" }, fallback: null },
          investigation: { primary: { backend: "pi", model: "", effort: "" }, fallback: null },
          routine: { primary: { backend: "pi", model: "", effort: "" }, fallback: null },
          complex: { primary: { backend: "pi", model: "", effort: "" }, fallback: null },
        } as never,
      });
      withRow(forms[0]!, {}, { mine: empty });
      setProfilesOverride({ ...DEFAULTS, openRows: ["planning"] });
      await loadDelegateCatalog(async () => undefined as never, async () => ({ backends: DELEGATE_SETTINGS.backends } as never));
      return {};
    },
  },
  "models: this chat effort needed": state([], (form) => {
    withRow(form);
    form.part("profiles.yours" as never, chatModelPart("user:mine") as never).pick({ model: "claude-code-cli/claude-sonnet-5-5", thinking: "" } as never);
    return {};
  }),
  "starts: add-ons not set": state([], (form) => {
    withRow(form, { starts: plainStarts() });
    return { part: "start" };
  }),
  "starts: limit problem": state([], (form) => {
    withRow(form);
    form.part("profiles.yours" as never, limitPart("user:mine", "hops") as never).input("0");
    return { part: "start" };
  }),
  "name: off": state([], (form) => {
    withRow(form, { name: "Off" });
    return {};
  }),
  "name: duplicate": state([], (form) => {
    withRow(form, {}, { mine: HELPER() }, [ROW({ key: "user:other", name: "Mine", lib: "other" })], "user:other");
    return { picked: "user:other" };
  }),
  "name: spaces": state([], (form) => {
    withRow(form, { name: "  Mine  " });
    return {};
  }),
};
