/**
 * Settings → Experimental: unfinished features, off until turned on. Antigravity (Google) is kept in Sova's
 * `settings.json`; Team briefing and Hand a chat's plan to its workers each in a file of their own at the
 * agent dir's root, which pi-config's subagents extension and Sova's mode engine read at use.
 */
import { screen, setting } from "./decl-runtime";

export const EXPERIMENTAL = screen("experimental", {
  "experimental.antigravity": setting<boolean>({
    id: "experimental.antigravity",
    kind: "switch",
    label: "Antigravity (Google)",
    words: ["Google", "agy", "Gemini"],
    default: false,
    // Only a stored `true` is on.
    parse: (raw) => (raw === true ? true : raw === false ? false : undefined),
    store: "web",
    key: "experimental.antigravity",
    save: "staged",
    followers: [
      { context: "models", when: "at-once", note: "its models are listed and may run; off drops them from every list", by: ["server/models.ts", "server/harness/pi/antigravity.ts", "server/app.ts"] },
      { context: "accounts", when: "at-once", note: "the Antigravity tab and its status", by: ["server/antigravity/status.ts"] },
    ],
  }),
  "experimental.team-briefing": setting<boolean>({
    id: "experimental.team-briefing",
    kind: "switch",
    label: "Team briefing",
    words: ["teams", "coordinator", "briefs"],
    default: false,
    ownerParse: true,
    store: "team-briefing",
    key: "on",
    save: "staged",
    followers: [
      { context: "teams", when: "next-worker", note: "a team made after the change: its members wait for the coordinator's briefs", by: ["pi-config/extensions/subagents/index.ts"] },
      { context: "open-chats", when: "next-turn", note: "a Delegate chat's instructions: on, it writes no team member a prompt", by: ["pi-config/extensions/mode/prompt.ts"] },
    ],
  }),
  "experimental.briefing-mode": setting<"all" | "one">({
    id: "experimental.briefing-mode",
    kind: "choice",
    label: "How the coordinator briefs",
    words: ["All at once", "One at a time"],
    choices: ["all", "one"],
    default: "all",
    ownerParse: true,
    store: "team-briefing",
    key: "mode",
    save: "staged",
    visibleWhen: { setting: "experimental.team-briefing", equals: true, because: "Turn on Team briefing first." },
    followers: [{ context: "teams", when: "next-worker", note: "a team made after the change; an existing team keeps its order", by: ["pi-config/extensions/subagents/index.ts"] }],
  }),
  "experimental.plan-to-workers": setting<boolean>({
    id: "experimental.plan-to-workers",
    kind: "switch",
    label: "Hand a chat's plan to its workers",
    words: ["workers", "alignment", "plan"],
    default: false,
    ownerParse: true,
    store: "align-worker-card",
    key: "on",
    save: "staged",
    followers: [
      { context: "workers", when: "next-worker", note: "each worker starts with the agreed plan: the spawn asks the engine for it, which reads the switch then", by: ["pi-config/extensions/subagents/index.ts", "server/modes/engine.ts"] },
      { context: "open-chats", when: "next-turn", note: "the chat is told its workers are handed the plan, so it doesn't retype it", by: ["server/modes/engine.ts"] },
    ],
  }),
});
