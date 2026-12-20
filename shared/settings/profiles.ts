/**
 * Settings → Profiles: your profiles, each a pair of halves kept in two files and edited as one form.
 * - The session half ("When a Chat Starts", the chat's own model and effort, the name), in Sova's
 *   `session-profiles.json` (server/profiles-store.ts). A chat keeps the profile it starts on as a
 *   snapshot, so a change reaches chats started on it, or picking it, after the save.
 * - The helper half ("Models": Delegate's routes, the team roles, the spec writer, the reviewer and the
 *   alignment overrides), in pi-config's `subagent-profiles.json`, the helper library. Every chat and
 *   worker reads it again at its next use, so a chat on the profile follows a change from its next turn.
 * - This computer's default, `default-profile.json` (server/default-profile.ts): what a new chat with no
 *   profile named starts on.
 * A profile's halves are edited by bespoke editors over many values (a list of profiles, each a set of
 * routes and switches), so each file is one composite setting; its controls are its parts. Hide From
 * Picker and Approve Profile save at once, each to a file of its own. Built-in and project profiles are
 * shown, never kept here: editing a built-in one makes a profile of yours in its place, and a project's
 * is its own file, read-only.
 */
import { action, fact, screen, setting } from "./decl-runtime";
import type { Followers } from "./declare";

/** Where a profile's session half takes effect: a chat started on it, or picking it before its first message. */
const STARTS: Followers = [
  {
    context: "new-chats",
    when: "next-new-chat",
    note: "a chat started on it, or picking it: its mode and add-ons, model and effort, tools, session powers and their limits, One at a time, first message",
    by: ["server/session-profile-routes.ts", "server/session-profile.ts", "server/default-start.ts", "server/default-profile.ts"],
  },
  { context: "new-chats", when: "next-new-chat", note: "a scheduled playbook run's chat started on it", by: ["server/schedule-routes.ts", "server/schedules.ts"] },
  { context: "open-chats", when: "next-turn", note: "a chat switching to it mid-chat (its Models part)", by: ["server/profile-switch.ts"] },
  { context: "overseer", when: "at-once", note: "whether the Overseer may start a chat on it, and the profiles it may name", by: ["server/overseer-tools.ts"] },
  { context: "overseer", when: "at-once", note: "the profile it names for a project's coding session it starts", by: ["server/overseer-org-tools.ts"] },
  { context: "project-sessions", when: "next-session", note: "a project's coding session the project overseer starts on the default, or on a profile named", by: ["server/project-overseer.ts", "server/coding-default-profile.ts", "server/project-coding-mode.ts"] },
  { context: "project-overseer", when: "next-turn", note: "the profiles it may start a coding session on, and a project's settings list of its profile files", by: ["server/project-overseer.ts", "server/project-settings.ts"] },
  { context: "mesh", when: "at-once", note: "carried whole to linked computers granted sessions, checked with the owner's strict parse", by: ["server/sync/docs.ts"] },
];

/** Where the helper half is read again at each use. */
const HELPERS: Followers = [
  {
    context: "workers",
    when: "next-worker",
    note: "Delegate's four routes and their fallbacks, by the work a worker is given",
    // A worker reaches the helper profile only through its chat being told the routes (server/modes/engine.ts
    // recomputeRoutes); the subagents extension reads the profile only on team paths (the teams follower below).
    by: ["server/modes/engine.ts", "server/playbook-runs/env.ts"],
  },
  {
    context: "teams",
    when: "next-worker",
    note: "the coordinator's and monitor's models, role names and instructions, the monitor's checks and pause, the handover timeout",
    by: ["pi-config/extensions/subagents/index.ts", "server/playbook-runs/env.ts"],
  },
  {
    context: "open-chats",
    when: "next-message",
    note: "the spec writer, the reviewer, and the alignment overrides of a chat on it",
    by: ["server/modes/engine.ts", "server/align-settings.ts", "server/chat-manager.ts"],
  },
  // A chat started on a profile holds its helper profile's id as its pick and reads the library at each message,
  // so one started before a save follows it from its next message.
  {
    context: "new-chats",
    when: "next-message",
    note: "a chat started on a profile takes its helpers as its pick, read again at each message; with no default chosen, the default follows the library's",
    by: ["server/session-profile-routes.ts", "server/session-profile.ts", "server/default-profile.ts"],
  },
  { context: "project-sessions", when: "next-message", note: "the helpers a project's coding session the project overseer starts follows, read again at each message", by: ["server/project-overseer.ts", "server/coding-default-profile.ts", "server/project-coding-mode.ts"] },
  { context: "project-overseer", when: "next-turn", note: "the helpers it names for a coding session it starts", by: ["server/project-overseer.ts"] },
  { context: "open-chats", when: "next-turn", note: "a chat switching to a profile mid-chat takes its helpers", by: ["server/profile-switch.ts"] },
  { context: "overseer", when: "at-once", note: "the helpers of a chat it starts on a profile, and the helper profile it names when it starts a project's coding session", by: ["server/overseer-tools.ts", "server/overseer-org-tools.ts"] },
  { context: "mesh", when: "at-once", note: "merged profile by profile with linked computers', each checked with the owner's strict parse", by: ["server/sync/docs.ts"] },
];

export const PROFILES = screen("profiles", {
  "profiles.yours": setting<unknown[]>({
    id: "profiles.yours",
    kind: "composite",
    label: "Your profiles",
    words: ["profile", "name", "when a chat starts", "mode", "add-ons", "tools", "session powers", "hops", "one at a time", "first message", "Overseer may start it", "this chat model", "effort"],
    aliases: ["session profiles"],
    // None of yours: the built-in profiles alone are listed.
    default: [],
    ownerParse: true,
    store: "session-profiles",
    key: "profiles",
    save: "staged",
    // Item 156: the composite editor's edit actions, declared parts (staged through the field binding; the form saves).
    parts: [
      { key: "new", label: "New Profile", find: false, edit: { stages: ["rows", "library"] } },
      { key: "duplicate", label: "Duplicate", find: false, edit: { stages: ["rows", "library"] } },
      {
        key: "reset",
        label: "Reset to Defaults",
        find: false,
        edit: {
          stages: ["rows", "library"],
          effect: { route: "/api/profiles/mine/delete", body: { key: "{key}", reset: true } },
        },
      },
      { key: "delete", label: "Delete", look: "destructive", find: false, edit: { stages: ["rows", "library"] } },
    ],
    followers: STARTS,
  }),
  "profiles.helpers": setting<unknown[]>({
    id: "profiles.helpers",
    kind: "composite",
    label: "Models",
    words: ["helpers", "delegate", "planning", "investigation", "routine", "complex", "teams", "coordinator", "monitor", "spec writer", "reviewer", "eagerness", "writing style", "visuals", "fallback", "set all to"],
    aliases: ["subagents", "subagent profiles", "helper library"],
    // An empty library: the built-in helper profiles apply (loadSubagentProfiles).
    default: [],
    ownerParse: true,
    // A library that can't be read: chats resolve their helpers from the older files instead (resolveSubagents).
    resolves: { inherited: "a library that can't be read: the older helper files (mode-delegate.json, team-defaults.json, mode-spec.json), as one profile" },
    store: "subagent-profiles",
    key: "profiles",
    save: "staged",
    // Item 156: the composite editor's edit actions, declared parts (staged through the field binding; the form saves).
    parts: [
      // Item 160: the flip between adding a fallback and removing it declares both variants, each with its own
      // label and declared staged change (both stage the library key).
      {
        key: "fallback",
        label: "Add Fallback",
        find: false,
        edit: { stages: ["library"] },
        editVariants: [
          { id: "add", label: "Add Fallback", edit: { stages: ["library"] } },
          { id: "remove", label: "Remove Fallback", edit: { stages: ["library"] } },
        ],
      },
      { key: "choose-helpers", label: "Choose Helpers", find: false, edit: { stages: ["rows", "library"] } },
      { key: "choose-models", label: "Choose Models", find: false, edit: { stages: ["library"] } },
    ],
    followers: HELPERS,
  }),
  "profiles.default": setting<string | null>({
    id: "profiles.default",
    kind: "text",
    label: "Make Default",
    words: ["default profile", "new chats start on"],
    // None chosen: the older default helpers' file, else the built-in profile the connected accounts give, else none.
    default: null,
    // Master can't unset the default profile: the box offers only Make Default, never an empty value (item 159).
    empty: false,
    ownerParse: true,
    resolves: { inherited: "none chosen, or one that names no profile here: the older default helpers' file, else the built-in profile the connected accounts give" },
    store: "default-profile",
    key: "profile",
    save: "staged",
    followers: [
      { context: "new-chats", when: "next-new-chat", note: "a new chat with no profile named", by: ["server/default-start.ts", "server/session-profile-routes.ts"] },
      // Choosing a default also writes its modes into mode.json (the store mode-default, a mirror of this setting).
      { context: "new-chats", when: "next-new-chat", note: "the modes a new chat starts in where nothing names them (mode.json, written to match)", by: ["server/modes/engine.ts"] },
      { context: "new-chats", when: "next-new-chat", note: "an automation's session nobody sits at: the saved modes for each field it leaves unnamed", by: ["server/automation-session.ts"] },
      // And its model and effort into defaults.json, its helpers into subagent-profiles-default.json (mirrors too).
      { context: "new-chats", when: "next-new-chat", note: "the model and effort a new chat with no messages opens on (defaults.json, written to match)", by: ["server/chat-manager.ts"] },
      { context: "gathering-sessions", when: "next-session", note: "the model a gathering session with none of its own opens on, and the one its photos are checked against", by: ["server/baton-loadout.ts", "server/baton-images.ts"] },
      { context: "merge-queue", when: "next-review", note: "the model the review and the merge thread fall back to when none is picked", by: ["server/merge-queue/models.ts"] },
      // The alignment overrides of a chat with no helper pick come from the default helper profile (subagent-profiles-default.json,
      // written to match): its Visuals are taken at the chat's first build and kept, its Eagerness and style read at each turn.
      { context: "new-chats", when: "next-new-chat", note: "the Visuals a new chat with no helper pick starts with, from the default helper profile (subagent-profiles-default.json, written to match)", by: ["server/align-settings.ts"] },
      { context: "open-chats", when: "next-message", note: "the Eagerness and writing style a chat with no helper pick runs each turn with, from the default helper profile", by: ["server/modes/engine.ts"] },
      // The helpers of a chat with no helper pick, and of a playbook run, come from the default helper profile too
      // (pi-config/extensions/subagents/subagent-profiles.ts resolveSubagents over subagent-profiles-default.json).
      // The subagents extension resolves it afresh at each team action (team_create, team_add, a successor): the
      // coordinator's and monitor's models from its team roles, each member's from its routes by kind of work.
      { context: "teams", when: "next-worker", note: "a team a chat with no helper pick creates or adds to: the coordinator's and monitor's models from the default helper profile's team roles, each member's from its routes by kind of work", by: ["pi-config/extensions/subagents/index.ts"] },
      // The mode engine re-reads it when the chat next starts a turn (agentStart), and tells the chat Delegate's routes.
      { context: "workers", when: "next-message", note: "the routes a chat with no helper pick is told to start each kind of worker on, from the default helper profile", by: ["server/modes/engine.ts"] },
      // A playbook run's card resolves the default helper profile alone (never the accounts' built-in) when its run starts.
      { context: "workers", when: "next-session", note: "a playbook run started after: its helpers' models by kind of work, from the default helper profile", by: ["server/playbook-runs/env.ts"] },
      { context: "teams", when: "next-session", note: "a playbook run started after: its teams' coordinator and monitor models, from the default helper profile", by: ["server/playbook-runs/env.ts"] },
      // Each start path of a project's coding sessions on its own: the default's modes once missed one (al_1's history).
      { context: "project-sessions", when: "next-session", note: "a coding session the project overseer starts, and the mode its project page says they start in", by: ["server/project-overseer.ts", "server/project-coding-mode.ts", "server/coding-default-profile.ts"] },
      // A verb playbook run takes the default's modes, with align, when it starts, and pins them in its build; a carry-on
      // chat starts in what its run pinned, so it reaches the default itself only for a build that recorded none (an older one).
      { context: "project-sessions", when: "next-session", note: "a verb playbook run's first chat: the default's modes with align, pinned for the run", by: ["server/projects/runtime.ts"] },
      { context: "project-sessions", when: "next-session", note: "a verb run's carry-on chat whose build recorded no mode (an older build): the default's modes with align", by: ["server/projects/runtime-routes.ts"] },
      { context: "overseer", when: "at-once", note: "a project's coding session the Overseer starts, and the default's name in what it reports", by: ["server/overseer-org-tools.ts"] },
      { context: "open-chats", when: "next-turn", note: "picking no profile picks the default", by: ["server/profile-switch.ts"] },
    ],
  }),
  "profiles.hide": action({
    id: "profiles.hide",
    label: "Hide From Picker",
    words: ["Show In Picker", "hidden"],
    store: "profile-hidden",
    effects: [{ context: "new-chats", when: "at-once", note: "the profile picker leaves it out", by: ["server/joined-profiles.ts", "server/session-profile-routes.ts"] }],
  }),
  "profiles.approve": action({
    id: "profiles.approve",
    label: "Approve Profile",
    words: ["project profile", "needs approval", "trust"],
    store: "profile-trust",
    effects: [
      { context: "new-chats", when: "at-once", note: "a chat may start on the project's profile with the powers approved; the picker stops saying it needs approval", by: ["server/session-profile.ts", "server/profile-sources.ts", "server/session-profile-routes.ts"] },
      { context: "project-overseer", when: "at-once", note: "a settings change card that gives a project's profile powers asks for approval only while they aren't approved", by: ["server/project-settings.ts"] },
    ],
  }),
  "profiles.restore-library": action({
    id: "profiles.restore-library",
    label: "Restore Previous Library",
    words: ["replaced", "another computer", "library"],
    store: "subagent-profiles",
    effects: [{ context: "workers", when: "at-once", note: "the helper library kept before another computer's copy replaced it", by: ["server/subagent-profiles.ts"] }],
  }),
  "profiles.list": fact({ id: "profiles.list", label: "Profiles", words: ["yours", "this project", "built in", "can't be read"], source: "probe" }),
  "profiles.this-chat": fact({ id: "profiles.this-chat", label: "This chat", words: ["this chat's helpers run on this profile"], source: "probe" }),
});
