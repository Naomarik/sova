import type { Page } from "../../../shared/settings-kit";

/**
 * Settings → Experimental's page (shared/settings-kit/page.ts), as its brief places the 12 inventory items
 * (settings-parallel/briefs/experimental.md): one section, Features, with the four experimental controls in three
 * parts by store and timing — Antigravity (Google), Team briefing (with How the coordinator briefs while it is on),
 * and Hand a chat's plan to its workers. Each part is a `{ switch }` group: the switch's own row heads the group
 * (its label and control in the legend, copy hint and notes with it), its body draws under it, and the where tag
 * beside the legend is derived from the declarations. Labels, choices and defaults are the declarations'; every hint
 * and option description is today's wording. J's sample controls (Parallel tool calls, Parallel mode, Live canvas)
 * and its "Stored in" path are not built.
 */
export const PAGE = {
  screen: "experimental",
  intro: "Unfinished features, off until you turn them on.",
  sections: [
    {
      id: "features",
      title: "Features",
      items: [
        {
          group: { switch: "experimental.antigravity" },
          copy: {
            hint: "Run chats, workers and team members on your Google AI plan through Google's Antigravity program (agy), installed and signed in on this computer. Sova never reads the sign-in.",
            notes: {
              warning:
                "Google can suspend Antigravity access for uses its terms forbid. Sova keeps to them as it reads them, which Google hasn't confirmed: agy runs every reply itself and never retries one, and no background job runs on it.",
            },
          },
          items: [{ view: "antigravity-account", parts: [] }],
        },
        {
          group: { switch: "experimental.team-briefing" },
          copy: {
            hint: "A new team's members start with their role and nothing to do. Its coordinator writes each brief and starts it, instead of the chat writing every member's prompt. Off, a team is created as today: the chat writes each member's task. A team that builds from a list of what you agreed is always briefed by its coordinator.",
          },
          items: [
            {
              row: "experimental.briefing-mode",
              copy: {
                hint: "A team keeps the order it started with.",
                choices: {
                  all: {
                    label: "All at once",
                    hint: "The coordinator writes every member's brief in its first turn, so the team starts together.",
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
          group: { switch: "experimental.plan-to-workers" },
          copy: {
            hint: "A chat that is building a plan you agreed to hands it to each worker it starts, so the chat doesn't retype it. A worker's row says which plan it started from. Off, a worker gets its brief alone.",
          },
          items: [],
        },
      ],
    },
  ],
} as const satisfies Page<"experimental">;
