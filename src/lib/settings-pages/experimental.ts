import type { Page } from "../../../shared/settings-kit";

/**
 * Settings → Experimental's page (shared/settings-kit/page.ts): one section, Features, with the tab's only control,
 * Antigravity (Google), as a `{ switch }` group whose switch row heads the group and whose body draws its account part
 * under it. Labels and defaults are the declaration's; every hint and note is today's wording. Team briefing and the
 * plan hand-off are standard now and have no switch here (§app/team-briefing, §chat.alignment/worker-handoff).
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
      ],
    },
  ],
} as const satisfies Page<"experimental">;
