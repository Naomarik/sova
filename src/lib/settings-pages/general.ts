import type { Page } from "../../../shared/settings-kit";

/**
 * Settings → General's page (shared/settings-kit/page.ts; tab id `general`), as its brief places the 81 inventory
 * items (settings-parallel/briefs/general.md) in design J's order: Sidebar and transcript → New chats (Chat homes,
 * Context files and skills) → Chats folder → Agents' CPU → Server → Updates. Labels, rules and defaults are the
 * declarations' (shared/settings/general.ts); every hint, warning and the intro are today's wording (the old
 * src/components/GeneralSettings.tsx, ChatStorageSetting.tsx, ContextApprovalSetting.tsx, ChatsFolderSetting.tsx,
 * AgentCpuSettings.tsx, ServerSettings.tsx, UpdatesSettings.tsx); J gives the six section headings and the order.
 *
 * The screen mixes save kinds per control: the four browser preferences, Chat homes, Context files and skills and
 * Agents' CPU save immediately (never staged); Updates (Update from, Check for updates automatically, Upgrade
 * automatically) is the one staged form, named "Updates" in the footer. The Chats folder, Server and Updates
 * statuses are facts and actions drawn by the screen's own views over the kit's fact/button rows and rows; the
 * move dialog is the existing picker and preview flow. The when-line prints nothing (ruling 8).
 */
export const PAGE = {
  screen: "general",
  intro: "How this browser draws Sova. The first settings stay in this browser; another device keeps its own. The server and its updates, below, are this machine's.",
  sections: [
    {
      id: "sidebar-transcript",
      title: "Sidebar and transcript",
      items: [
        {
          row: "general.recent-count",
          copy: {
            hint: "The top of the sidebar lists this many sessions, the ones that moved last. They stay in Folders, your projects, and the Archive too. 3–20, 5 by default.",
            repairOnBlur: { announce: "Recent shows {n} sessions." },
          },
        },
        {
          row: "general.compress-work",
          copy: { hint: "Show the working as a compact timeline. Off, thinking and tool calls use their original cards." },
        },
        {
          row: "general.summary-line",
          copy: { hint: "Under each title in the sidebar, what the session is for. Off, a row is its title and when it was last active. A draft's first line still shows." },
        },
        {
          row: "general.hover-details",
          copy: {
            hint: "Rest the pointer on a session in the sidebar, or Tab to it, and a card beside the list shows its full title, summary, status and facts. Needs a mouse or a keyboard.",
          },
        },
      ],
    },
    {
      id: "new-chats",
      title: "New chats",
      items: [
        {
          row: "general.chat-homes",
          copy: {
            hint: "Each new chat keeps its conversation, its helpers' conversations and its records together in a folder of its own. Off, new chats are stored as before. Chats that already have a home stay listed either way.",
          },
        },
        {
          row: "general.context-approval",
          copy: { hint: "On, a context file or skill you haven't set loads in new chats. Off, it stays off, marked New, until you turn it on. Kept on this computer." },
        },
      ],
    },
    {
      id: "chats-folder",
      title: "Chats folder",
      items: [
        {
          view: "chats-folder",
          facts: ["general.chats-folder"],
          actions: ["general.move-chats"],
          parts: [
            "general.chats-folder#path",
            "general.chats-folder#missing",
            "general.chats-folder#unknown",
            "general.chats-folder#moved-from",
            "general.move-chats#change",
            "general.move-chats#progress",
            "general.move-chats#stopped",
            "general.move-chats#resume",
            "general.move-chats#error",
            "general.move-chats#confirm",
            "general.move-chats#escape",
            "general.move-chats#choose-another",
            "general.move-chats#preview",
            "general.move-chats#sync-warning",
            "general.move-chats#copying",
            "general.move-chats#cancel",
            "general.move-chats#done",
            "general.move-chats#cancelled",
            "general.move-chats#refused",
            "general.move-chats#cancel-preview",
          ],
        },
      ],
    },
    {
      id: "teams",
      title: "Teams",
      items: [
        {
          row: "general.briefing-mode",
          copy: {
            hint: "A team keeps the order it started with.",
            choices: {
              all: {
                label: "All at once",
                hint: "The coordinator briefs everyone in its first turn, except a member waiting for an answer that would change its work.",
              },
              one: {
                label: "One at a time",
                hint: "It writes a member's brief when the work needs one, so a later member can wait a while.",
              },
            },
          },
        },
      ],
    },
    {
      id: "end-review",
      title: "Spec",
      items: [
        {
          row: "general.end-review",
          copy: {
            hint: "Before the branch is marked done, reviewers who built none of it check each changed promise against what you agreed. You get a card of the differences.",
            byState: {
              off: "Off, the branch is marked done without the end check or differences card; the agreed list, first wording, worker hand-out and worker reports still run.",
            },
          },
        },
      ],
    },
    {
      id: "agents-cpu",
      title: "Agents' CPU",
      items: [
        {
          editor: "agent-cpu",
          settings: ["general.agent-cpu"],
        },
      ],
    },
    {
      id: "server",
      title: "Server",
      items: [
        {
          view: "server",
          facts: ["general.server"],
          actions: ["general.restart"],
          parts: [
            "general.server#line",
            "general.restart#action",
            "general.restart#confirm",
            "general.restart#now",
            "general.restart#cancel",
            "general.restart#error",
            "general.restart#waiting",
            "general.restart#not-back",
            "general.restart#unavailable",
            "general.restart#wait-rule",
          ],
        },
      ],
    },
    {
      id: "updates",
      title: "Updates",
      suffix: "updates-dot",
      items: [
        {
          view: "updates",
          facts: ["general.version"],
          actions: ["general.check-now", "general.upgrade"],
          parts: [
            "general.version#line",
            "general.upgrade#offer",
            "general.check-now#action",
            "general.check-now#status",
            "general.version#withdrawn",
            "general.version#held-withdrawn",
            "general.version#last-upgrade",
            "general.auto-upgrade#refused",
            "general.version#release-notes",
            "general.upgrade#confirm",
            "general.upgrade#now",
            "general.upgrade#confirm-back",
            "general.upgrade#back-now",
            "general.version#read-notes",
            "general.upgrade#progress",
            "general.upgrade#failed",
            "general.version#built-in-notes",
            "general.check-now#error",
            "general.version#upgrade-notice",
          ],
        },
        { editor: "updates", settings: ["general.update-source", "general.auto-check", "general.auto-upgrade"] },
      ],
    },
  ],
} as const satisfies Page<"general">;
