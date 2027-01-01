/**
 * Settings → General: this browser's preferences (each one localStorage key, applied the moment it changes), and
 * this computer's: chat homes (Sova's settings.json), whether new context files and skills start on
 * (context-approval.json), the agents' CPU ceiling (agent-cpu.json) and how Sova updates (updates.json); and the
 * buttons that move the chats folder, restart Sova and upgrade it.
 */
import { agentCoresRule } from "../agent-cpu";
import { action, fact, screen, setting } from "./decl-runtime";

/** A browser switch kept as the text "true" or "false" (its parse also takes the value itself). */
const browserSwitch = (on: boolean) => (raw: unknown) => (raw === true || raw === "true" ? true : raw === false || raw === "false" ? false : on ? true : false);

/**
 * A niceness from anything: an integer 0..19, else undefined. The same rule as pi-config's `parseNice` (the
 * owner's parse), kept here because this file is in the browser bundle and pi-config's module imports node:os.
 */
function parseNice(raw: unknown): number | undefined {
  const n = typeof raw === "string" && raw.trim() !== "" ? Number(raw) : raw;
  return typeof n === "number" && Number.isInteger(n) && n >= 0 && n <= 19 ? n : undefined;
}

export const GENERAL = screen("general", {
  "general.recent-count": setting<number>({
    id: "general.recent-count",
    kind: "number",
    label: "Sessions in Recent",
    words: ["recent", "sidebar"],
    rule: { kind: "whole", label: "Sessions in Recent", min: 3, max: 20 },
    default: 5,
    // Its owner clamps what it reads (src/lib/recent.ts normalizeRecentCount): a number past either end is that end.
    ownerParse: true,
    store: "browser-recent-count",
    key: "",
    save: "immediate",
    followers: [{ context: "page", when: "at-once", note: "the sidebar's Recent region", by: ["src/components/Sidebar.tsx", "src/lib/recent-preload.ts"] }],
  }),
  "general.compress-work": setting<boolean>({
    id: "general.compress-work",
    kind: "switch",
    label: "Compress thinking & tool calls",
    words: ["timeline", "tool calls", "thinking"],
    default: true,
    parse: browserSwitch(true),
    store: "browser-compress-work",
    key: "",
    save: "immediate",
    followers: [{ context: "page", when: "at-once", note: "a chat's transcript", by: ["src/components/Thread.tsx"] }],
  }),
  "general.summary-line": setting<boolean>({
    id: "general.summary-line",
    kind: "switch",
    label: "Summary line",
    words: ["sidebar", "session row"],
    default: true,
    parse: browserSwitch(true),
    store: "browser-show-summaries",
    key: "",
    save: "immediate",
    followers: [{ context: "page", when: "at-once", note: "the sidebar's and the board's session rows", by: ["src/components/Sidebar.tsx", "src/components/SessionBoardRow.tsx"] }],
  }),
  "general.hover-details": setting<boolean>({
    id: "general.hover-details",
    kind: "switch",
    label: "Session details on hover",
    words: ["hover card", "sidebar"],
    default: false,
    parse: browserSwitch(false),
    store: "browser-row-hover-card",
    key: "",
    save: "immediate",
    followers: [{ context: "page", when: "at-once", note: "the sidebar's row card", by: ["src/components/Sidebar.tsx", "src/lib/row-card-scope.ts"] }],
  }),
  "general.chat-homes": setting<boolean>({
    id: "general.chat-homes",
    kind: "switch",
    label: "Chat homes",
    words: ["folder", "records", "helpers"],
    default: true,
    store: "web",
    key: "storage.chatHomes",
    save: "immediate",
    followers: [
      { context: "new-chats", when: "next-new-chat", note: "where a new chat's conversation, helpers and records are kept", by: ["server/app.ts", "server/chat-homes/place.ts"] },
      { context: "new-chats", when: "next-new-chat", note: "a project's coding-session build (New Coding Session, a to-do's coding session)", by: ["server/build-loadout.ts"] },
      { context: "new-chats", when: "next-new-chat", note: "a fork of a chat", by: ["server/session-fork-routes.ts"] },
      { context: "workers", when: "next-worker", note: "a worker's records beside its chat", by: ["server/chat-workers.ts"] },
    ],
  }),
  "general.worker-priority": setting<number>({
    id: "general.worker-priority",
    kind: "number",
    label: "Worker priority",
    words: ["workers", "niceness", "nice", "priority"],
    rule: { kind: "whole", label: "Worker priority", min: 0, max: 19 },
    default: 10,
    // Sova's settings.json keeps workerNice as a number 0..19 (a numeric text reads as one, as pi-config's parseNice does).
    parse: (raw) => parseNice(raw),
    store: "web",
    key: "workerNice",
    save: "staged",
    resolves: { overridden: "SOVA_WORKER_NICE in the server's environment" },
    setElsewhere: { where: "a Create chat's Sova settings card (workers.priority)", by: ["server/sova-settings.ts"] },
    followers: [
      {
        context: "workers",
        when: "next-worker",
        note: "the niceness a worker starts at, and its tool commands (0 turns the lowering off)",
        by: ["server/process-priority.ts", "server/chat-host.ts", "server/chat-handle.ts", "pi-config/extensions/subagents/priority.ts"],
      },
    ],
  }),
  "general.briefing-mode": setting<"all" | "one">({
    id: "general.briefing-mode",
    kind: "choice",
    label: "How the coordinator briefs",
    words: ["All at once", "One at a time", "team", "coordinator", "briefs", "team briefing"],
    choices: ["all", "one"],
    default: "all",
    ownerParse: true,
    store: "team-briefing-mode",
    key: "mode",
    save: "staged",
    resolves: { inherited: "the old team-briefing.json's One at a time, while its own file has no saved value" },
    followers: [
      {
        context: "teams",
        when: "next-worker",
        note: "a team created after the change: its coordinator briefs everyone in its first turn, except a member waiting for an answer that would change its work (All at once), or one at a time as work needs it; an existing team keeps the mode it started with",
        by: ["pi-config/extensions/subagents/index.ts"],
      },
    ],
  }),
  "general.end-review": setting<boolean>({
    id: "general.end-review",
    kind: "switch",
    label: "End review",
    words: ["end review", "end check", "differences card", "check report", "spec review", "independent worker"],
    default: true,
    ownerParse: true,
    store: "end-review",
    key: "on",
    save: "staged",
    followers: [
      {
        context: "open-chats",
        when: "at-once",
        note: "the chat's next hand-over, prompt and done mark read it afresh: on, the end check and differences card; off, no review is required and the chat is not told to run the end check or show a differences card",
        by: ["server/modes/engine.ts"],
      },
      {
        context: "open-chats",
        when: "at-once",
        note: "the done mark refuses only while End review is on: the chat's own mode has spec on and a draft holding both an agreed list and its first wording has something with no review that counts",
        by: ["server/spec-review-needed.ts"],
      },
      {
        context: "open-chats",
        when: "at-once",
        note: "the Spec tab reads it each time it is read: on, an end check that is owed says none is on record yet; off, with neither a check nor a card on record, one line says no end check is needed",
        by: ["server/session-spec.ts"],
      },
    ],
  }),
  "general.context-approval": setting<boolean>({
    id: "general.context-approval",
    kind: "switch",
    label: "New context files and skills start on",
    words: ["allow without asking", "approvals", "skills", "context files"],
    // No file: on. A file that can't be read, or holds no switch, asks first (off).
    default: true,
    failsClosed: false,
    store: "context-approval",
    key: "allowWithoutAsking",
    save: "immediate",
    followers: [
      { context: "new-chats", when: "first-message", note: "their context files and skills load, or ask first; one opened before the save follows it at its first message", by: ["server/chat-manager.ts", "server/projects/folder-rule.ts", "server/approvals.ts"] },
      { context: "project-sessions", when: "next-session", note: "a project folder's own files", by: ["server/projects/folder-rule.ts", "server/project-settings.ts"] },
      // The Overseer's loadout takes its folder's rule, asking or not, at each build (server/overseer.ts overseerFolderRule).
      { context: "overseer", when: "next-turn", note: "its context files and skills load, or what waits stays off (no one answers there)", by: ["server/overseer.ts", "server/projects/folder-rule.ts"] },
    ],
  }),
  "general.agent-cpu": setting<number | null>({
    id: "general.agent-cpu",
    kind: "number",
    label: "Limit agents' CPU",
    words: ["agents may use at most", "cores", "CPU"],
    // Whole cores, at least 1: the route's and the page's own rule (its words), which stops at this computer's own count;
    // the file doesn't bound it, so declared here at 4096.
    rule: { ...agentCoresRule(4096), optional: true },
    // No ceiling.
    default: null,
    ownerParse: true,
    available: { when: "agent-cpu", because: "This computer can't limit the agents' CPU." },
    store: "agent-cpu",
    key: "maxCores",
    save: "immediate",
    followers: [
      { context: "server", when: "at-once", note: "the ceiling on agents together, their background jobs and project services", by: ["server/agent-cpu.ts", "server/chat-host.ts", "server/resource-monitor.ts"] },
      // Before the queue's followers: its proof looks at the step running across a save before any new step starts.
      { context: "open-chats", when: "at-once", note: "a chat's slow-start note says the agents are held", by: ["server/ws.ts"] },
      // A step's place is fixed as it starts: one started while the limit was off runs on plainly, holding nothing.
      { context: "merge-queue", when: "next-step", note: "while the queue checks a branch, its checks go first: each step runs in the checks' slice under the limit, or plainly", by: ["server/merge-queue/cpu-limit.ts"] },
      { context: "merge-queue", when: "at-once", note: "the agents held to three quarters of the limit while a step runs under it: a new number, or Off, reaches a step already holding them", by: ["server/agent-cpu.ts", "server/merge-queue/queue.ts"] },
      { context: "server", when: "after-restart", note: "the saved ceiling applied again when Sova starts", by: ["server/index.ts", "server/agent-cpu-wiring.ts"] },
    ],
  }),
  "general.update-source": setting<{ kind: string; tag?: string; branch?: string }>({
    id: "general.update-source",
    kind: "composite",
    label: "Update from",
    words: ["stable releases", "latest changes", "master", "branch", "a specific release", "release"],
    default: { kind: "stable" },
    ownerParse: true,
    store: "updates",
    key: "source",
    save: "staged",
    followers: [{ context: "updates", when: "next-check", note: "what a check looks for and an upgrade installs", by: ["server/updates/manager.ts", "server/updates/check.ts"] }],
  }),
  "general.auto-check": setting<boolean>({
    id: "general.auto-check",
    kind: "switch",
    label: "Check for updates automatically",
    words: ["daily"],
    default: true,
    store: "updates",
    key: "autoCheck",
    save: "staged",
    followers: [{ context: "updates", when: "next-check", note: "the daily check, with no browser open", by: ["server/updates/manager.ts"] }],
  }),
  "general.auto-upgrade": setting<boolean>({
    id: "general.auto-upgrade",
    kind: "switch",
    label: "Upgrade automatically",
    words: ["install", "restart"],
    default: false,
    store: "updates",
    key: "autoUpgrade",
    save: "staged",
    followers: [{ context: "updates", when: "next-check", note: "a check that finds an update installs it and restarts", by: ["server/updates/manager.ts"] }],
  }),
  "general.move-chats": action({
    id: "general.move-chats",
    label: "Move Chats",
    words: ["chats folder", "Change…", "Resume Move", "Cancel Move"],
    confirm: "Move your chats to this folder?",
    effects: [{ context: "new-chats", when: "at-once", note: "chats are read from and kept in the new folder once the move switches", by: ["server/chat-homes/move-routes.ts"] }],
  }),
  "general.restart": action({
    id: "general.restart",
    label: "Restart Sova",
    words: ["Restart Now", "server"],
    confirm: "Sova restarts in a few seconds. Chats keep running; open tabs reconnect. (And, when newer code is on disk, how much newer.)",
    confirmName: "Confirm the restart",
    confirmBy: { module: "src/lib/restart.ts", name: "restartConfirmText" },
    effects: [{ context: "server", when: "at-once", note: "Sova's server restarts", by: ["server/updates/routes.ts"] }],
  }),
  "general.upgrade": action({
    id: "general.upgrade",
    label: "Upgrade Now",
    words: ["Go Back Now", "upgrade", "roll back"],
    confirm: "Sova restarts once <version> is built. Chats keep running and move to the new code when they're idle. (Go Back Now asks its own question first: src/lib/updates.ts goBackConfirm.)",
    confirmName: "Confirm the upgrade",
    confirmBy: { module: "src/lib/restart.ts", name: "upgradeConfirmText" },
    effects: [{ context: "updates", when: "at-once", note: "builds the chosen version, then restarts Sova", by: ["server/updates/manager.ts"] }],
  }),
  "general.check-now": action({
    id: "general.check-now",
    label: "Check Now",
    words: ["updates"],
    effects: [{ context: "updates", when: "at-once", note: "checks the saved source now", by: ["server/updates/manager.ts"] }],
  }),
  "general.chats-folder": fact({ id: "general.chats-folder", label: "Chats folder", words: ["moving", "missing"], source: "probe" }),
  "general.server": fact({ id: "general.server", label: "Server", words: ["started", "restart"], source: "probe" }),
  "general.version": fact({ id: "general.version", label: "Updates", words: ["version", "build", "release notes", "withdrawn"], source: "probe" }),
});
